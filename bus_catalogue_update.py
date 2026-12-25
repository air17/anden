"""Weekly bus catalogue update. Keep the last known good snapshot on any failure."""
import argparse
import gzip
import json
import logging

from bus_catalogue import CatalogueStore, atomic_write, iso_now, validate
from scripts.build_bus_catalogue import build


def download():
    sources, rows = {}, []
    for mode in (6,8):
        stamp,items=build(mode)
        sources[str(mode)]=stamp
        for row in items:
            row[6]=[list(r) for r in row[6]]
        rows.extend(items)
    return {'version':1,'sources':sources,'stops':rows}


def compare(previous,new):
    # Compare actual rows by stable GIS ID; ignore report/source timestamps and order.
    old={x[0]:x for x in previous['stops']}
    current={x[0]:x for x in new['stops']}
    changes={}
    for net in ('6','8'):
        a={k for k in old if k[0]==net};b={k for k in current if k[0]==net}
        # A partial but superficially large snapshot must not wipe a network.
        if len(a-b)>max(25,len(a)//10):
            raise ValueError('Excessive stop removals')
        for field in (1,6):
            if sum(bool(current[k][field]) for k in b)<0.85*sum(bool(old[k][field]) for k in a):
                raise ValueError('Incomplete stop details')
        changes[net]={'added':len(b-a),'removed':len(a-b),'modified':sum(old[k]!=current[k] for k in a&b)}
    return changes


def write_report(store,report):
    atomic_write(store.report,json.dumps(report,ensure_ascii=False,separators=(',',':')).encode())


def failure(store):
    previous=store.read_report()
    write_report(store,dict(previous,state='error',checkedAt=iso_now()))


def refresh(store,publish=False):
    old=store.current()
    previous=store.read_report()
    try:
        candidate=download()
        validate(candidate)
        if any(candidate['sources'][k]<old.data['sources'][k] for k in ('6','8')):
            raise ValueError('Refusing older source snapshot')
        changes=compare(old.data,candidate)
    except (OSError,ValueError,TypeError,KeyError,AttributeError):
        if publish:failure(store)
        raise
    changed=any(any(x.values()) for x in changes.values())
    now=iso_now()
    report={'state':'updated' if changed else 'unchanged','checkedAt':now,
            'changedAt':now if changed else previous.get('changedAt'),
            'observedSources':candidate['sources'],'changes':changes}
    if publish:
        if changed:
            candidate['stops'].sort(key=lambda row:row[0])
            raw=json.dumps(candidate,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode()
            atomic_write(store.path,gzip.compress(raw,compresslevel=9,mtime=0))
        write_report(store,report)
    return report


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--publish',action='store_true')
    args=parser.parse_args()
    store=CatalogueStore()
    try:
        result=refresh(store,args.publish)
    except (OSError,ValueError,TypeError,KeyError,AttributeError) as exc:
        logging.warning('Bus catalogue check failed: %s',type(exc).__name__)
        return 1
    print(result['state'],result['changes'])
    return 0


if __name__=='__main__':
    raise SystemExit(main())
