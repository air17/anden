"""Public planned timetables, entirely separate from predictions and their clients.

Use the existing atomically replaced, read-only Madrid GTFS index. Decode one
civil day's bounded, language-neutral facts per revision, not one GTFS fetch or
SQL scan per URL. Sorting by epoch also handles a service day extending past
midnight. Never substitute an older date's timetable when a day isn't covered.
"""
from collections import defaultdict, OrderedDict
from contextlib import closing
from datetime import date as Date, datetime, time as Time, timedelta
from html import escape
from itertools import groupby
import json
from pathlib import Path
import re
import sqlite3
from threading import RLock
import time
from zoneinfo import ZoneInfo

from guide_pages import LANGS, NATIVE, ORIGIN, STYLE, THEME_SCRIPT, a
from renfe_directions import INDEX

MADRID = ZoneInfo('Europe/Madrid')
STATIONS = {r['id']:r for r in json.loads((Path(__file__).parent/'data/renfe-stations.json').read_bytes())['stations']}
LINES = sorted({line for s in STATIONS.values() for line in s['lines']},key=lambda l:(int(re.search(r'\d+',l)[0]),l))
# The city catalogue uses renamed Vallecas' legacy id, while the official
# Renfe static GTFS publishes stop 70005, also named Vallecas. Never fuzzy
# match arbitrary stations or send the GTFS id to the application board.
ALIASES = {'70005':'70001'}
SOURCE = 'https://data.renfe.com/es/dataset/horarios-cercanias'
MAX_ROWS = 150_000
CSS = '.times{font-variant-numeric:tabular-nums;word-spacing:.25em}.entry{margin-block:1.2rem}.nums{font-variant-numeric:tabular-nums}form{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center}select,button{font:inherit;padding:.45rem;color:var(--ink);background:var(--surface);border:1px solid var(--edge);border-radius:.5rem}'
# Terms retained in rendered HTML, including the no-JavaScript version.
TEXT = {
 'es':('Horarios de Cercanías Madrid','Estaciones','Líneas','Salidas programadas','Abrir Andén: próximas salidas','Fecha','Ver','Fuente: Renfe · GTFS','Horarios previstos, no datos en tiempo real. Consulta el panel de Andén para ver las últimas previsiones y avisos.','Horas locales de Madrid. Se aplica el calendario de servicio de Renfe para esta fecha.','Salidas desde el origen de cada recorrido. Selecciona tu estación para ver a qué hora pasa el tren por ella.','Los destinos corresponden al tramo publicado; algunos trenes continúan con otra línea.','Sin salidas programadas en los datos publicados para esta fecha.','El horario de esta fecha no está disponible. Consulta el panel principal o el planificador de Renfe.','Hacia','Horario de servicio','Incidencias','Abre el horario de una línea o estación para consultar las salidas previstas de la fecha elegida.'),
 'en':('Madrid Cercanías train timetables','Stations','Lines','Scheduled departures','Open Andén: next departures','Date','Show','Source: Renfe · GTFS','Planned times, not live predictions. Open Andén for the latest departures and service alerts.','Local Madrid time. Renfe’s service calendar for this date is applied.','Departures from each service’s starting station. Choose your station for departure times there.','Destinations refer to the published segment; some trains continue on another line.','No scheduled departures in the published data for this date.','The timetable for this date is unavailable. Check the main board or the Renfe journey planner.','Towards','Operating hours','Service alerts','Choose a line or station to see the scheduled departures for the selected date.'),
 'fr':('Horaires des trains Cercanías de Madrid','Gares','Lignes','Départs prévus','Ouvrir Andén : prochains départs','Date','Afficher','Source : Renfe · GTFS','Horaires théoriques, pas de prévisions en temps réel. Ouvrez Andén pour connaître les prochains départs et les perturbations.','Heure locale de Madrid. Le calendrier de service de Renfe pour cette date est pris en compte.','Départs depuis la gare de départ de chaque parcours. Choisissez votre gare pour consulter ses horaires.','Les destinations correspondent au tronçon publié ; certains trains continuent sur une autre ligne.','Aucun départ prévu dans les données publiées pour cette date.','Les horaires de cette date sont indisponibles. Consultez le tableau principal ou le calculateur de Renfe.','Vers','Horaires de service','Perturbations','Choisissez une ligne ou une gare pour consulter les départs prévus à la date sélectionnée.'),
 'ru':('Расписание электричек Cercanías в Мадриде','Станции','Линии','Отправления по расписанию','Открыть Andén: ближайшие отправления','Дата','Показать','Источник: Renfe · GTFS','Это плановое расписание, а не прогноз прибытия. Ближайшие отправления и изменения движения смотри в Andén.','Показано местное время Мадрида с учётом календаря движения Renfe на эту дату.','Время отправления с начальных станций рейсов. Выбери свою станцию, чтобы увидеть время отправления с неё.','Указана конечная станция опубликованного участка; некоторые поезда продолжают путь по другой линии.','В опубликованных данных на эту дату нет запланированных отправлений.','Расписание на эту дату недоступно. Проверь основное табло или планировщик поездок Renfe.','В сторону','Часы работы','Изменения движения','Выбери линию или станцию, чтобы посмотреть плановые отправления на выбранную дату.'),
 'uk':('Розклад електричок Cercanías у Мадриді','Станції','Лінії','Відправлення за розкладом','Відкрити Andén: найближчі відправлення','Дата','Показати','Джерело: Renfe · GTFS','Це плановий розклад, а не прогноз прибуття. Найближчі відправлення та зміни руху дивись в Andén.','Місцевий час Мадрида з урахуванням календаря руху Renfe на цю дату.','Час відправлення з початкових станцій рейсів. Обери свою станцію, щоб побачити час відправлення з неї.','Вказано кінцеву станцію опублікованої ділянки; деякі поїзди продовжують рух іншою лінією.','В опублікованих даних на цю дату немає запланованих відправлень.','Розклад на цю дату недоступний. Перевір основне табло або планувальник поїздок Renfe.','У напрямку','Години роботи','Зміни руху','Обери лінію або станцію, щоб переглянути планові відправлення на вибрану дату.'),
 'zh':('马德里 Cercanías 近郊列车时刻表','车站','线路','计划发车时间','打开 Andén 查看下一班列车','日期','查看','来源：Renfe · GTFS','以下是计划时刻，并非实时预测。请在 Andén 中查看最新发车信息和运营变更。','时间均为马德里当地时间，并已采用 Renfe 当日运营日历。','以下为各班次在始发站的发车时间。请选择您的车站查看该站的时刻表。','终点站是指所公布区段的终点，部分列车会转入其他线路继续运行。','公布的数据中没有该日期的计划发车记录。','暂无该日期的时刻表。请查看主面板或 Renfe 行程规划器。','开往','运营时间','运营变更','选择线路或车站，查看所选日期的计划发车时间。')
}
DAYS = {
 'es':'lunes martes miércoles jueves viernes sábado domingo','en':'Monday Tuesday Wednesday Thursday Friday Saturday Sunday',
 'fr':'lundi mardi mercredi jeudi vendredi samedi dimanche','ru':'понедельник вторник среда четверг пятница суббота воскресенье',
 'uk':'понеділок вівторок середа четвер п’ятниця субота неділя','zh':'星期一 星期二 星期三 星期四 星期五 星期六 星期日'
}


def path(lang, kind='index', obj=''):
    base = f'/api/guide/{lang}/renfe/timetable/'
    return base if kind=='index' else f'{base}{kind}/{obj.lower()}/'


PATHS = {path(lang,kind,obj):(lang,kind,obj)
         for lang in LANGS for kind,objects in [('index',['']),('station',STATIONS),('line',LINES)] for obj in objects}
ALL_PATHS = frozenset(PATHS)


def _civil_start(day):
    return int(datetime.combine(day,Time.min,MADRID).timestamp())


def _day_text(d,lang):
    return f'{d.isoformat()} · {DAYS[lang].split()[d.weekday()]}'


def _read(index, day):
    """Build bounded representation from local SQLite only. Group by published
    GTFS trip and use its actual service-day calendar/sequence, not badges from
    the website. Include after-midnight departures from the previous GTFS day."""
    key=day.strftime('%Y%m%d')
    prev=(day-timedelta(days=1)).strftime('%Y%m%d')
    low,high=_civil_start(day),_civil_start(day+timedelta(days=1))
    station,origins,served=defaultdict(lambda:defaultdict(list)),defaultdict(lambda:defaultdict(list)),defaultdict(set)
    deadline=time.monotonic()+3
    with closing(sqlite3.connect(index.resolve().as_uri()+'?mode=ro',uri=True,timeout=.1)) as db:
        db.execute('PRAGMA query_only=ON')
        db.set_progress_handler(lambda:int(time.monotonic()>deadline),2500)
        dates={r[0] for r in db.execute('SELECT DISTINCT day FROM timetable LIMIT 10')}
        if key not in dates: return None
        sql=('SELECT trip,day,line,station,departure,boarding FROM timetable '
             'WHERE day IN (?,?) ORDER BY trip,day,seq LIMIT ?')
        total=0
        for (_,service), group in groupby(db.execute(sql,(prev,key,MAX_ROWS+1)),lambda row:row[:2]):
            stops=list(group)
            total+=len(stops)
            if total>MAX_ROWS or len(stops)>250:raise ValueError('schedule exceeds bounds')
            if len(stops)<2:continue
            line=stops[0][2]
            if not isinstance(line,str) or not re.fullmatch(r'C[1-9][0-9]?[a-z]?',line):continue
            ids=[ALIASES.get(r[3],r[3]) for r in stops]
            dest=ids[-1]
            for i,(_,_,_,_,dep,boarding) in enumerate(stops):
                if not low<=dep<high:continue
                served[line].add(ids[i])
                if not boarding:continue
                station[ids[i]][(line,dest)].append(dep)
                if i==0:origins[line][(ids[0],dest)].append(dep)
    return station,origins,served,dates


def _family(line,available):
    # C4/C8 aggregate their explicitly named branches; do not infer a branch
    # for trips the operator identifies only by the family number.
    return sorted(l for l in available if l==line or (line[-1].isdigit() and re.fullmatch(re.escape(line)+'[a-z]',l)))


def _clock(stamps):
    return ' · '.join(datetime.fromtimestamp(n,MADRID).strftime('%H:%M') for n in sorted(stamps))


def _name(sid):
    return STATIONS.get(sid,{}).get('name') or sid


class ScheduledBoards:
    """Atomic index fingerprint and Madrid date key. Bounded language-neutral
    day snapshots, small HTML LRU and a negative cache for unavailable indexes."""
    def __init__(self,index=None,clock=None):
        self.index=Path(INDEX if index is None else index);self.clock=clock or (lambda:datetime.now(MADRID))
        from renfe_planned_cache import PlannedCache
        self.fallback=PlannedCache() if index is None else None
        self.lock=RLock();self.version=None;self.days=OrderedDict();self.html=OrderedDict();self.nbytes=0

    def get(self,url,date=None):
        match=PATHS.get(url)
        if not match:return 404,b''
        today=self.clock().astimezone(MADRID).date()
        if date is not None:
            try:day=Date.fromisoformat(date)
            except (TypeError,ValueError):return 400,b''
            if day.isoformat()!=date or not today<=day<=today+timedelta(days=3):
                return 400,b''
        else:day=today
        with self.lock:
            try:
                st=self.index.stat();sig=st.st_dev,st.st_ino,st.st_mtime_ns,st.st_size
            except OSError:sig=None
            revision=(sig,today,self.fallback.signature() if self.fallback is not None else None)
            if revision!=self.version:
                self.version=revision;self.days.clear();self.html.clear();self.nbytes=0
            key=(url,day,date is not None)
            now=time.monotonic()
            if key in self.html:
                expiry,value=self.html[key]
                if expiry>now:
                    self.html.move_to_end(key);return value
                self.nbytes-=len(value[1]);del self.html[key]
            if day not in self.days or self.days[day][0]<=now:
                try:facts=_read(self.index,day) if sig else None
                except (sqlite3.Error,OSError,ValueError,TypeError,OverflowError):facts=None
                if facts is None and self.fallback is not None:facts=self.fallback.facts(day)
                self.days[day]=(float('inf') if facts else now+45,facts)
                self.days.move_to_end(day)
                if len(self.days)>4:self.days.popitem(last=False)
            facts=self.days[day][1]
            lang,kind,obj=match
            status=503 if facts is None and kind!='index' else 200
            value=(status,self._render(lang,kind,obj,day,today,date is not None,facts).encode())
            self.html[key]=(float('inf') if facts else now+45,value)
            self.nbytes+=len(value[1])
            while len(self.html)>64 or self.nbytes>2*1024*1024:
                self.nbytes-=len(self.html.popitem(last=False)[1][1][1])
            return value

    def _render(self,lang,kind,obj,day,today,explicit,facts):
        (titlebase,stations,lines,scheduled,open_app,date_label,show,source,note,local,origins_note,
         dest_note,empty,unavailable,toward,hours,incidents,intro)=TEXT[lang]
        here=path(lang,kind,obj);site=f'/{lang}/renfe/'
        name=_name(obj) if kind=='station' else obj
        title=titlebase+(' · '+name if name else '')
        desc=title+'. '+(intro if kind=='index' else note)
        alts=''.join(f'<link rel="alternate" hreflang="{("zh-Hans" if l=="zh" else l)}" href="{ORIGIN}{path(l,kind,obj)}">' for l in LANGS)
        alts+=f'<link rel="alternate" hreflang="x-default" href="{ORIGIN}{path("es",kind,obj)}">'
        noindex='<meta name="robots" content="noindex,follow">' if explicit or (not facts and kind!='index') else ''
        nav=''.join(a(path(l,kind,obj),NATIVE[l]) for l in LANGS if l!=lang)
        cta=a(site+(f'?station={obj}' if kind=='station' else ''),open_app,'jump')
        board=a(site,'Andén Madrid')
        def entity_link(k,id,label):
            target=path(lang,k,id)
            return a(target+(('?date='+day.isoformat()) if explicit else ''),label)
        def slist(sids):
            return '<ul>'+''.join('<li>'+entity_link('station',sid,_name(sid))+'</li>' for sid in sorted(sids,key=_name) if sid in STATIONS)+'</ul>'
        content=f'<h1>{escape(title)}</h1>{cta}<p>{escape(note)}</p>'
        if facts or kind!='index':
            content+=f'<p class="nums"><strong>{escape(_day_text(day,lang))}</strong> · {escape(local)}</p>'
        if facts:
            station,origins,served,dates=facts
            options=''.join(f'<option value="{d}"'+(' selected' if d==day else '')+'>'+escape(_day_text(d,lang))+'</option>' for d in (today+timedelta(days=i) for i in range(4)) if d.strftime('%Y%m%d') in dates)
            if options:content+=f'<form method="get" action="{here}"><label for="d">{escape(date_label)}</label><select name="date" id="d">{options}</select><button>{escape(show)}</button></form>'
        if kind=='index':
            content+='<p>'+escape(intro)+'</p><h2>'+escape(lines)+'</h2><nav>'+''.join(entity_link('line',line,line) for line in LINES)+'</nav><h2>'+escape(stations)+'</h2>'+slist(STATIONS)
        elif not facts:
            content+='<p>'+escape(unavailable)+'</p>'
        elif kind=='station':
            groups=station.get(obj,{})
            content+='<h2>'+escape(scheduled)+'</h2>'
            for (line,dst),times in sorted(groups.items(),key=lambda g:(g[0][0],_name(g[0][1]))):
                label=entity_link('line',line,line) if line in LINES else escape(line)
                content+=f'<section class="entry"><h3>{label} · {escape(toward)} {escape(_name(dst))}</h3><p class="times">{_clock(times)}</p></section>'
            if not groups:content+='<p>'+escape(empty)+'</p>'
            content+='<p><small>'+escape(dest_note)+'</small></p>'
        else:
            families=_family(obj,served)
            content+='<h2>'+escape(scheduled)+'</h2><p>'+escape(origins_note)+'</p>'
            n=0
            for line in families:
                for (src,dst),times in sorted(origins.get(line,{}).items(),key=lambda g:(_name(g[0][0]),_name(g[0][1]))):
                    n+=1
                    content+=f'<section class="entry"><h3>{escape(line)} · {escape(_name(src))} → {escape(_name(dst))}</h3><p class="times">{_clock(times)}</p></section>'
            if not n:content+='<p>'+escape(empty)+'</p>'
            ids=set().union(*(served[l] for l in families))
            content+='<h2>'+escape(stations)+'</h2>'+slist(ids)+'<p><small>'+escape(dest_note)+'</small></p>'
        links=' · '.join([a(path(lang),titlebase),a(site+'hours/',hours),a('/api/guide/'+lang+'/renfe/incidents/',incidents),a(SOURCE,source),a('https://creativecommons.org/licenses/by/4.0/','CC BY 4.0')])
        return (f'<!doctype html><html lang="{"zh-Hans" if lang=="zh" else lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
                f'<title>{escape(title)} | Andén</title><meta name="description" content="{escape(desc)}">{noindex}<link rel="canonical" href="{ORIGIN}{here}">{alts}'
                f'<link rel="icon" href="{ORIGIN}/icon-train-board-192.png"><script>{THEME_SCRIPT}</script><style>{STYLE}{CSS}</style></head>'
                f'<body><main><header>{board}</header><article>{content}</article><footer><p>{links}</p><nav>{nav}</nav></footer></main></body></html>')
