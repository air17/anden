"""Official Metro app XML, preserving provider times and missing predictions."""
from datetime import datetime, timezone
from zoneinfo import ZoneInfo
import re
import unicodedata
from xml.etree import ElementTree as ET
import requests
from metro_platform import line6_platform, clean_line6_destination

APP_ORIGIN='https://serviciosapp.metromadrid.es/servicios/rest/teleindicadores/'

def normal_name(value):
    return ''.join(c for c in unicodedata.normalize('NFD',value.casefold().replace('´',"'").replace('-', ' ')) if not unicodedata.combining(c))

def timestamp(value):
    try:
        parsed=datetime.fromisoformat(value.strip().replace('Z','+00:00'))
        return parsed.isoformat(timespec='seconds') if parsed.tzinfo else None
    except (ValueError,AttributeError):
        return None

def prediction(value):
    value=(value or '').strip()
    return int(value) if re.fullmatch(r'\d{1,4}',value) else None

def parse_app_arrivals(text,station):
    if len(text)>2_000_000 or '<!DOCTYPE' in text.upper() or '<!ENTITY' in text.upper():
        raise ValueError('Unsafe XML')
    try:
        root=ET.fromstring(text)
    except ET.ParseError as exc:
        raise ValueError('Malformed Metro XML') from exc
    if root.tag!='VtelindicadoresCollection':raise ValueError('Unexpected Metro app response')
    arrivals=[]
    for node in root.findall('Vtelindicadores'):
        get=lambda name:(node.findtext(name) or '').strip()
        if get('idnumerica')!=str(station['appId']) or normal_name(get('nombreest'))!=normal_name(station['name']):
            raise ValueError('Metro app station mismatch')
        arrivals.append({'line':get('linea'),'destination':get('sentido'),
                         'minutes':prediction(get('proximo')),'nextMinutes':prediction(get('siguiente')),
                         'platform':get('anden') or None,'generatedAt':timestamp(get('fechaHoraEmisionPrevision')),
                         'registeredAt':timestamp(get('fechaHoraRegistro')),'label':'Ближайший поезд'})
        if arrivals[-1]['line'] == '6':
            row = arrivals[-1]
            if not row['platform']:
                row['platform'] = line6_platform(row['destination'])
            if row['platform']:
                row['destination'] = clean_line6_destination(row['destination'])
    if not arrivals:raise ValueError('No Metro app forecasts')
    dates=[a['registeredAt'] or a['generatedAt'] for a in arrivals if a['registeredAt'] or a['generatedAt']]
    latest=max((datetime.fromisoformat(d) for d in dates),default=None)
    return {'station':{'id':str(station['id']),'name':station['name']},'arrivals':arrivals,
            'updatedAt':latest.astimezone(ZoneInfo('Europe/Madrid')).strftime('%H:%M:%S') if latest else '',
            'fetchedAt':datetime.now(timezone.utc).isoformat(timespec='seconds').replace('+00:00','Z'),
            'source':APP_ORIGIN+str(station['appId'])}

def fetch_app_arrivals(station):
    app_id=str(station.get('appId',''))
    if not re.fullmatch(r'\d{1,8}',app_id):raise ValueError('Missing app station ID')
    response=requests.get(APP_ORIGIN+app_id,timeout=(3,7),allow_redirects=False)
    response.raise_for_status()
    if response.status_code!=200:raise ValueError('Unexpected Metro app status')
    return parse_app_arrivals(response.text,station)
