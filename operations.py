"""Hot-swap validated catalogues; only fixed, isolated systemd jobs may be triggered."""
import json, os, threading, time
from pathlib import Path
from datetime import datetime, timezone
from admin_control import Device
from emt_provider import Settings as EmtSettings
from bus_service import BusStatus
from map_settings import MapSettings
from arrival_cache_settings import ArrivalCacheSettings
from incident_analysis import Analysis, presenter


def mtime(path):
    try:
        return path.stat().st_mtime
    except OSError:
        return 0


def iso(ts):
    return datetime.fromtimestamp(ts,timezone.utc).isoformat() if ts else None


class Control:
    def __init__(self, http, state, origin):
        self.http = http
        if not hasattr(http,'monitor'):
            from monitoring import Monitor
            http.monitor = Monitor()
        self.directory = Path(state)
        self.device = Device(self.directory)
        self.emt = EmtSettings(self.directory)
        self.bus_status = BusStatus()
        self.map_settings = MapSettings(self.directory)
        self.arrival_cache = ArrivalCacheSettings(self.directory)
        for service in (http.arrival_service, http.renfe_service):
            service.cache_settings = self.arrival_cache
        self.analysis = Analysis(self.directory)
        self.origin = origin
        self.catalogues = Path(os.getenv('ANDEN_CATALOGUES','/var/cache/anden-catalogues/catalogues.json'))
        self.gtfs = Path(os.getenv('ANDEN_GTFS_INDEX','/var/cache/anden-gtfs/legs.db'))
        self.version = 0
        self.snapshot = {}
        self.lock = threading.RLock()
        self.jobs = {}
        self.loaded = time.time()
        self.reload()

    def reload(self):
        with self.lock:
            version = mtime(self.catalogues)
            if not version or version==self.version:
                return
            try:
                bundle = json.loads(self.catalogues.read_bytes())
                metro,renfe = bundle['metro'],bundle['renfe']
                ids = {x['id'] for x in metro}
                if (not isinstance(bundle.get('updatedAt'),str) or len(ids)<250 or len(renfe)<80 or '410' not in ids or not any(x['id']=='35702' for x in renfe)
                        or len(bundle['lines'])<16 or not isinstance(bundle['colors'],dict)
                        or any(not set(order)<=ids for order in bundle['lines'].values())):
                    return
                services = self.http.arrival_service,self.http.renfe_service
                updated = [type(service)(rows,fetcher=service.fetcher,cache_settings=self.arrival_cache) for service,rows in zip(services,(metro,renfe))]
                self.http.arrival_service,self.http.renfe_service = updated
                self.snapshot = bundle
                self.version = version
            except (OSError,ValueError,TypeError,KeyError):
                return

    def stations(self,network):
        with self.lock:
            service = self.http.renfe_service if network=='renfe' else self.http.arrival_service
            result = {'stations':list(service.stations.values())}
            if self.snapshot:
                result.update(colors=self.snapshot['colors'],updatedAt=self.snapshot['updatedAt'])
                if network=='metro':
                    result['lines'] = self.snapshot['lines']
            return result

    def request(self,name):
        now = time.time()
        job = self.jobs.get(name,{})
        if job.get('state')=='running' or now-job.get('started',0)<30:
            return
        job = self.jobs[name] = dict(started=now,state='running')
        if name=='board':
            for service in (self.http.arrival_service,self.http.renfe_service):
                with service.lock:
                    service.cache.clear()
            self.loaded = now
            job['state']='success'
        elif name in ('catalogues','bus_catalogues','gtfs'):
            try:
                folder = Path(os.environ.get('ANDEN_REQUESTS', self.directory))
                tmp = folder/('.refresh-'+name)
                tmp.write_text(str(now))
                tmp.replace(folder/('refresh-'+name))
            except OSError:
                job['state']='error'

    def run(self,action,value=''):
        if action=='monitor':
            return dict(self.http.monitor.snapshot(self.http.usage_log),bus=self.bus_status.snapshot())
        with self.lock:
            self.reload()
            if action in ('saveKey','deleteKey'):
                self.analysis.configure(action,value)
            elif action in ('saveEmt','deleteEmt'):
                self.emt.configure(action,value)
            elif action=='setArrivalCache':
                self.arrival_cache.configure(value)
            elif action=='setMapVersion':
                self.map_settings.configure(value)
            elif action=='analyze':
                self.analysis.start(self.http.incidents)
            bus_catalogue=self.bus_status.catalogues.status()
            times={'catalogues':self.version,'bus_catalogues':mtime(self.bus_status.catalogues.report),'gtfs':mtime(self.gtfs),'board':self.loaded}
            for name,job in self.jobs.items():
                if job['state']=='running':
                    if times.get(name,0)>job['started']:
                        job['state']='error' if name=='bus_catalogues' and bus_catalogue['state']=='error' else 'success'
                    elif time.time()-job['started']>330:
                        job['state']='error'
            for name in ('catalogues','bus_catalogues','gtfs','board'):
                if action in ('all',name):
                    self.request(name)
            times['board'] = self.loaded
            view=presenter({n:self.stations(n)['stations'] for n in ('metro','renfe')})
            with self.analysis.lock:
                alerts={n:self.analysis.snapshot(n) for n in ('metro','renfe')}
                ai=self.analysis.status()
                ai['current']=[dict(view(dict(network=n,alert=a)),stale=feed['stale'])
                               for n,feed in alerts.items() for a in feed['alerts']]
            return {'ai':ai,'emt':self.emt.public_status(),'bus':self.bus_status.snapshot(),'busCatalogue':bus_catalogue,'mapVersion':self.map_settings.current(),'refreshOverride':self.device.refresh_override(),'arrivalCacheSeconds':self.arrival_cache.current(),'catalogueReport':self.snapshot.get('catalogueReport'),'jobs':{k:v['state'] for k,v in self.jobs.items()},'updated':{k:iso(v) for k,v in times.items()},
                    'networks':{n:{'updated':d.get('updatedAt'),'count':len(d['alerts']),'stale':d['stale'],
                                  'stations':len(self.stations(n)['stations'])} for n,d in alerts.items()}}
