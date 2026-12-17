"""Validate explicitly dated service-hour changes from operator announcements."""
from datetime import datetime,timedelta
import re
from incidents import MADRID,MONTHS,normalize
from extra_sources import _lines

HOURS=re.compile(r'horario|finaliza|cierre|cierra|cerrara|apertura|abre |abrira|comenzara|inicio del servicio|ultimo tren|terminara')


def hours(raw,item,cats,now):
    from incident_analysis import materialize,Failure
    text=normalize(raw['text'])
    if not HOURS.search(text):
        return []
    net=raw['network']
    result=[]
    for spec in (item.get('hours') or [])[:12]:
        try:
            day=datetime.strptime(spec['day'],'%Y-%m-%d').replace(tzinfo=MADRID)
            if abs((day-datetime.fromisoformat(now)).days)>365:
                continue
            date=rf'(?<!\d)0?{day.day}(?: de {MONTHS[day.month-1]}\b|[/.]0?{day.month}(?!\d))'
            if not re.search(date,text):
                continue
            ids=spec.get('stationIds',[])
            available=raw['lines'] or _lines(raw['text'],net)
            requested=spec.get('lines') or available
            if not isinstance(ids,list) or not isinstance(requested,list) or not set(requested)<=set(available):
                continue
            wide=spec.get('networkWide') is True and not available and not ids
            if not ids and re.search(r'\bestacion (?:de |del )?',text):
                continue
            if wide and not re.search(r'metro de madrid|toda la red|red de metro|suburbano|cercanias madrid|servicio de metro',text):
                continue
            lines=sorted({l for s in cats[net] for l in s['lines'] if net!='metro' or not l.startswith('ML')}) if wide else requested
            if ids and not lines:
                lines=sorted({l for s in cats[net] if s['id'] in ids for l in s['lines']})
            if not lines:
                continue
            for key,field in [('close','closing'),('open','opening')]:
                value=spec.get(key)
                if not value or not re.fullmatch(r'(?:[01]\d|2[0-3]):[0-5]\d',value):
                    continue
                h,m=map(int,value.split(':'))
                clock=rf'(?<!\d)0?{h}[:.]{m:02d}(?!\d)'
                if not re.search(date+r'.{0,180}?'+clock+'|'+clock+r'.{0,100}?'+date,text):
                    continue
                boundary=day.replace(hour=h,minute=m)
                if key=='close' and h<5:
                    boundary+=timedelta(days=1)
                end=max(boundary,day+timedelta(days=1,hours=1,minutes=30)) if key=='close' else boundary
                if end<=day:
                    continue
                row=dict(raw,id=raw['id']+':'+spec['day']+key+':'+','.join(lines)+':'+','.join(ids),lines=lines,networkWide=wide,
                         start=day.isoformat(),end=end.isoformat(),kind='change',stations=[],segment=[],affected=[],bus=False)
                row[field]=value
                answer=dict(item,kind='change',stations=[],segment=[],affected=ids,bus=False)
                result.append(materialize(row,answer,cats,now))
        except (ValueError,TypeError,KeyError,Failure):
            continue
    return result