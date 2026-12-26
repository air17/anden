"""Indexable service notices. Only read already collected public snapshots; never poll operators."""
from collections import namedtuple
from datetime import datetime
from html import escape
from threading import RLock
import time
from urllib.parse import urlsplit

from guide_pages import LANGS, TAG, NATIVE, ORIGIN, STYLE, THEME_SCRIPT, ABOUT, a, board, path
from incidents import MADRID, normalize
from incident_analysis import active_only

PATHS = {path(lang, net, 'incidents'): (lang, net) for lang in LANGS for net in ('metro', 'renfe', 'bus')}
NETWORKS = {'metro':'Metro de Madrid', 'renfe':'Cercanías Madrid'}
OFFICIAL = {'metro':'https://www.metromadrid.es/es', 'renfe':'https://www.renfe.com/es/es/cercanias/cercanias-madrid',
            'emt':'https://www.emtmadrid.es/EMTBUS/Incidencias?lang=es-ES', 'regional':'https://www.crtm.es/informacion-actualizada'}
# Titles and actionable labels; placeholders take the actual network name, never an inferred incident count.
# Named fields keep renderers independent of the order of the translated strings.
Copy=namedtuple('Copy','title description app hours buses regional summary operator current planned '
                      'last_known checked empty unavailable stale partial official original since until '
                      'lines stations uncertain local_time')
COPY = {
'es': ('Incidencias y avisos: {}','Consulta los avisos disponibles de {}, las líneas afectadas y cuándo se comprobó la información.','Abrir el panel en Andén','Horario de servicio','Autobuses de Madrid','Autobuses interurbanos · CRTM','Avisos del último resumen','Otros avisos del operador','En curso según la última comprobación','Previstos','Últimos avisos (sin confirmar)','Última comprobación','No hay avisos vigentes en esta información.','No hay información actualizada. Consulta al operador antes de viajar.','Los datos no están actualizados; estos avisos podrían haber cambiado.','La cobertura es parcial: puede haber otros avisos no incluidos.','Fuente oficial','Texto original en español','Desde','Hasta','Líneas','Estaciones','Avisos publicados sin horario confirmado','Horarios en Madrid. Los cambios más recientes pueden tardar en aparecer.'),
'en': ('Service alerts: {}','Check available service notices for {}, affected lines and when the information was last checked.','Open the board in Andén','Operating hours','Madrid buses','Interurban buses · CRTM','Latest service summary','Other operator notices','In effect at the last check','Planned','Last known notices (unconfirmed)','Last checked','No current alerts in this information.','Current information is unavailable. Check with the operator before travelling.','This information is out of date; the notices may have changed.','Coverage is partial: other notices may not be included.','Official source','Original notice in Spanish','From','Until','Lines','Stations','Published notices with unconfirmed timing','Times are local to Madrid. Recent changes may not appear immediately.'),
'fr': ('Infos trafic : {}','Consultez les avis disponibles pour {}, les lignes concernées et la date de la dernière vérification.','Ouvrir le tableau dans Andén','Heures de service','Bus de Madrid','Bus interurbains · CRTM','Dernier bilan du trafic','Autres avis de l’opérateur','En cours lors de la dernière vérification','À venir','Derniers avis connus (non confirmés)','Dernière vérification','Aucun avis en cours dans ces données.','Les informations actuelles sont indisponibles. Vérifiez auprès de l’opérateur avant votre trajet.','Ces données ne sont pas à jour ; les avis peuvent avoir changé.','Couverture partielle : d’autres avis peuvent manquer.','Source officielle','Avis original en espagnol','Du','Au','Lignes','Stations','Avis publiés sans horaires confirmés','Heure de Madrid. Les changements récents peuvent apparaître avec un décalage.'),
'ru': ('Изменения движения: {}','{}: последние сообщения о работе транспорта, затронутые линии и время проверки.','Открыть табло в Andén','Часы работы','Автобусы Мадрида','Пригородные автобусы · CRTM','Последняя сводка','Другие сообщения перевозчика','Действовали на момент проверки','Запланировано','Последние известные сообщения (не подтверждены)','Последняя проверка','В этих данных действующих сообщений нет.','Актуальных данных нет. Перед поездкой проверь информацию у перевозчика.','Данные устарели: сообщения могли измениться.','Данные неполные: могут быть другие сообщения.','Официальный источник','Оригинал на испанском','С','До','Линии','Станции','Опубликованные сообщения без подтверждённого времени','Время мадридское. Последние изменения могут появляться с задержкой.'),
'uk': ('Зміни руху: {}','{}: останні повідомлення про роботу транспорту, відповідні лінії та час перевірки.','Відкрити табло в Andén','Години роботи','Автобуси Мадрида','Приміські автобуси · CRTM','Останнє зведення','Інші повідомлення перевізника','Діяли на момент перевірки','Заплановано','Останні відомі повідомлення (не підтверджено)','Остання перевірка','У цих даних немає чинних повідомлень.','Актуальних даних немає. Перед поїздкою перевір інформацію у перевізника.','Дані застаріли: повідомлення могли змінитися.','Дані неповні: можуть бути інші повідомлення.','Офіційне джерело','Оригінал іспанською','З','До','Лінії','Станції','Опубліковані повідомлення без підтвердженого часу','Час за Мадридом. Останні зміни можуть з’явитися із затримкою.'),
'zh': ('{}：运营通知','查看{}的运营通知、受影响的线路和上次核实时间。','打开 Andén 到站信息','运营时间','马德里公交','城际公交 · CRTM','最新运营摘要','运营方其他通知','上次核实时仍有效','计划变更','最近已知通知（未经确认）','上次核实','当前数据中没有生效的通知。','暂无最新数据，出行前请向运营方确认。','数据已过时，通知可能已变更。','数据不完整：可能还有其他通知。','官方来源','西班牙语原文','开始','结束','线路','车站','已发布但生效时间未确认的通知','时间均为马德里当地时间。最新变更可能延迟显示。'),
}
COPY={lang:Copy(*labels) for lang,labels in COPY.items()}


def instant(value):
    if not isinstance(value, str):return None
    try:
        t=datetime.fromisoformat(value.replace('Z','+00:00'))
        return t.astimezone(MADRID) if t.tzinfo else None
    except (ValueError, OverflowError):return None


def stamp(value):
    t=instant(value)
    return f'<time datetime="{t.isoformat()}">{t:%Y-%m-%d %H:%M} {t.tzname()}</time>' if t else ''


def safe_url(value):
    if not isinstance(value,str):return None
    try:p=urlsplit(value)
    except ValueError:return None
    hosts=('metromadrid.es','renfe.com','crtm.es','emtmadrid.es')
    host=p.hostname or ''
    return value if p.scheme=='https' and not p.username and not p.password and any(host==d or host.endswith('.'+d) for d in hosts) else None


def unknown():return dict(alerts=[],updatedAt=None,stale=True)


def original_key(row):
    return (row.get('url'),normalize(str(row.get('text',''))))


def read_rail(http,net):
    control=getattr(http,'control',None)
    feed=getattr(http,'incidents',None)
    # snapshot() preserves partial coverage; public() intentionally drops it for the old API.
    checked=control.analysis.snapshot(net) if control else unknown()
    raw=feed.get(net) if feed else unknown()
    rows=checked.get('alerts',[])
    # Do not bring back a planned or expired validated notice as an undated raw notice.
    seen={original_key(x) for x in rows}
    seen.update(original_key(s) for x in rows for s in x.get('sources',[]) if isinstance(s,dict))
    remaining=[x for x in raw.get('alerts',[]) if original_key(x) not in seen]
    current=active_only(checked)
    service=getattr(http,'renfe_service' if net=='renfe' else 'arrival_service',None)
    stations=getattr(service,'stations',{})
    return current, dict(raw,alerts=remaining), stations


def row_html(row,lang,c,stations):
    summary=(row.get('summary') or {}).get(lang) if isinstance(row.get('summary'),dict) else None
    lines=row.get('lines') or []
    linked=[]
    for key in ('segment','stations','affected'):
        for sid in row.get(key) or []:
            station=stations.get(str(sid),{}).get('name')
            if station and station not in linked:linked.append(station)
    parts=['<li class="notice">']
    if lines:parts+=['<b>'+escape(c.lines+': '+', '.join(map(str,lines)))+'</b>']
    if summary:parts+=['<p>'+escape(str(summary))+'</p>']
    if linked:parts+=['<p>'+escape(c.stations+': '+', '.join(linked))+'</p>']
    dates=[escape(label)+': '+stamp(row.get(k)) for label,k in [(c.since,'start'),(c.until,'end')] if stamp(row.get(k))]
    if dates:parts+=['<small>'+' · '.join(dates)+'</small>']
    for s in [row]+list(row.get('sources') or []):
        text=str(s.get('text') or '').strip()
        if text and (lang!='es' or text!=summary):
            label='<small>'+escape(c.original)+'</small> ' if lang!='es' else ''
            parts+=['<p>'+label+'<span lang="es">'+escape(text)+'</span></p>']
        url=safe_url(s.get('url'))
        if url:parts+=['<p>'+a(url,c.official)+'</p>']
    return ''.join(parts)+'</li>'


def panel(name,feed,lang,c,stations,raw=False):
    checked=stamp(feed.get('updatedAt'))
    stale=bool(feed.get('stale')) or not checked
    parts=['<section><h2>'+escape(name)+'</h2>']
    if checked:parts+=['<p><small>'+escape(c.checked)+': '+checked+'</small></p>']
    if stale:parts+=['<p class="warning">'+escape(c.stale if checked else c.unavailable)+'</p>']
    partial=bool(feed.get('partial'))
    if partial:parts+=['<p class="warning">'+escape(c.partial)+'</p>']
    current,planned,uncertain=[],[],[]
    now=datetime.now(MADRID).timestamp()
    for row in feed.get('alerts',[]):
        if not isinstance(row,dict):continue
        start,end=instant(row.get('previewAt') or row.get('start')),instant(row.get('end'))
        if end and end.timestamp()<=now:continue
        target=planned if (start and start.timestamp()>now) or row.get('planned') else uncertain if raw and not start else current
        target.append(row)
    if stale:
        groups=[(c.last_known,current+planned+uncertain)]
    else:groups=[(c.current,current),(c.planned,planned),(c.uncertain,uncertain)]
    count=0
    for label,rows in groups:
        if rows:
            count+=len(rows)
            parts+=['<h3>'+escape(label)+'</h3><ul>'+''.join(row_html(x,lang,c,stations) for x in rows)+'</ul>']
    if not count and not stale and not partial:parts+=['<p>'+escape(c.empty)+'</p>']
    return ''.join(parts)+'</section>'


def page(lang,net,panels,stations):
    c=COPY[lang];name=NETWORKS.get(net,c.buses);title=c.title.format(name);description=c.description.format(name)
    uri=path(lang,net,'incidents');board_url=board(lang,net)
    alternate=''.join(f'<link rel="alternate" hreflang="{TAG.get(l,l)}" href="{ORIGIN}{path(l,net,"incidents")}">' for l in LANGS)
    alternate+=f'<link rel="alternate" hreflang="x-default" href="{ORIGIN}{path("es",net,"incidents")}">'
    nav=' '.join(a(path(l,net,'incidents'),NATIVE[l]) for l in LANGS if l!=lang)
    official=('emt','regional') if net=='bus' else (net,)
    refs=' · '.join(a(OFFICIAL[k],{'emt':'EMT Madrid','regional':'CRTM'}.get(k,name)) for k in official)
    if net=='bus':
        refs+=' · '+a('https://datos.emtmadrid.es/dataset/incidencias-o-alteraciones-del-servicio-de-emt','Powered by EMT de Madrid · ODbL')
    notes=''.join(panel(label,feed,lang,c,stations,raw) for label,feed,raw in panels)
    style=STYLE+'article{overflow-wrap:anywhere}.notice{margin:1rem 0}.notice p{margin:.4rem 0}.notice>small{display:block}.warning{font-weight:600}'
    return f'''<!doctype html><html lang="{TAG.get(lang,lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{escape(title)} | Andén Madrid</title><meta name="description" content="{escape(description)}"><link rel="canonical" href="{ORIGIN}{uri}">{alternate}<link rel="icon" href="{ORIGIN}/icon-train-board-192.png"><script>{THEME_SCRIPT}</script><style>{style}</style></head><body><main><header>{a(board_url,'Andén Madrid')}</header><article><h1>{escape(title)}</h1><p>{a(board_url,c.app,'jump')}</p><p>{escape(c.local_time)}</p><div data-nosnippet>{notes}</div><p>{escape(c.official)}: {refs}</p><p>{a(f'/{lang}/{net}/hours/',c.hours)} · {a(f'/{lang}/about/',ABOUT[lang])}</p></article><footer><nav>{nav}</nav></footer></main></body></html>'''.encode()


class IncidentGuides:
    """Bounded memoization (one revision per allowlisted HTML); no network or disk on warm reads."""
    def __init__(self,http):
        self.http=http
        self.cache={}
        self.lock=RLock()

    def get(self,key):
        if key not in PATHS:return None
        with self.lock:
            now=time.monotonic()
            cached=self.cache.get(key)
            if cached and cached[0]>now:return cached[1]
            lang,net=PATHS[key];c=COPY[lang];stations={}
            if net=='bus':
                try:
                    from bus_incident_feed import public_bus_incidents
                    sources=public_bus_incidents()
                except (ImportError,OSError,ValueError,TypeError,KeyError):sources={}
                panels=[('EMT Madrid',sources.get('emt') or unknown(),True),(c.regional,sources.get('regional') or unknown(),True)]
            else:
                analysis,raw,stations=read_rail(self.http,net)
                panels=[(c.summary,analysis,False)]
                if raw['alerts'] or not analysis.get('updatedAt'):
                    panels.append((c.operator,raw,True))
            rendered=page(lang,net,panels,stations)
            self.cache[key]=(now+15,rendered)
            return rendered
