"""Small public station guide. Offline publication, separately rate-limited HTML reads."""
import argparse
import hashlib
from html import escape
import json
from pathlib import Path
from threading import RLock

from bus_catalogue import atomic_write, cache_dir, decode

ROOT = Path(__file__).resolve().parent
DATA = ROOT / 'data'
ORIGIN = 'https://anden.air17.eu.org'
GUIDES = json.loads((DATA / 'guide-places.json').read_text())
LANGS = ('es','en','fr','ru','uk','zh')
TAG = {'zh':'zh-Hans'}
NETWORK = {'metro':'Metro de Madrid','renfe':'Cercanías Madrid','bus':'Bus · Madrid'}
# Explicitly verified interchanges with an entry in each catalogue (not inferred by proximity).
CONNECTIONS = {'627':'18101','432':'18000','461':'17000','562':'18002','406':'98305'}
# Labels: index, lines, stops, directions, live board, timing intent, stop,
# transfer, nearby stations on each line, note, line, index introduction, operator.
COPY = {
'es': ('Estaciones y paradas','Líneas','Estaciones','Líneas y destinos','Ver próximas llegadas','Horarios y próximas llegadas','Parada','Conexiones','Estaciones contiguas','Los tiempos de espera cambian. Abre el panel para consultar la previsión más reciente.','Línea','Elige una estación, una línea o una parada para consultar sus conexiones y abrir el panel de llegadas.','Autobuses interurbanos'),
'en': ('Stations and bus stops','Lines','Stations','Routes and destinations','See next arrivals','Timetables and next arrivals','Stop','Connections','Adjacent stations','Waiting times change. Open the board for the latest available arrival times.','Line','Choose a station, line or bus stop to explore connections and open its arrivals board.','Interurban buses'),
'fr': ('Stations, gares et arrêts','Lignes','Stations','Lignes et destinations','Voir les prochains passages','Horaires et prochains passages','Arrêt','Correspondances','Stations voisines','Les temps d’attente évoluent. Ouvrez le tableau pour consulter les dernières prévisions disponibles.','Ligne','Choisissez une station, une ligne ou un arrêt pour voir les correspondances et les prochains passages.','Bus interurbains'),
'ru': ('Станции и остановки','Линии','Станции','Маршруты и направления','Открыть табло прибытия','Расписание и ближайшие прибытия','Остановка','Пересадки','Соседние станции','Время ожидания меняется. Откройте табло, чтобы увидеть последние доступные прогнозы.','Линия','Выберите станцию, линию или остановку, чтобы посмотреть пересадки и открыть табло прибытия.','Пригородные автобусы'),
'uk': ('Станції та зупинки','Лінії','Станції','Маршрути й напрямки','Відкрити табло прибуття','Розклад і найближчі прибуття','Зупинка','Пересадки','Сусідні станції','Час очікування змінюється. Відкрийте табло, щоб побачити останні доступні прогнози.','Лінія','Виберіть станцію, лінію чи зупинку, щоб переглянути пересадки й відкрити табло прибуття.','Приміські автобуси'),
'zh': ('车站与公交站','线路','车站','线路及终点站','查看下一班到站时间','时刻表与下一班到站时间','公交站','换乘','相邻车站','等候时间随时变化。打开到站信息面板，查看最新可用的预测。','线路','选择车站、线路或公交站，查看换乘信息和最新到站时间。','城际公交'),
}
NATIVE = {'es':'Español','en':'English','fr':'Français','ru':'Русский','uk':'Українська','zh':'简体中文'}
PREFIX='/api/guide/'
INFO_LINKS={'es':('Horario de servicio','Incidencias','Horarios','Frecuencias'),'en':('Operating hours','Service alerts','Timetables','Frequencies'),'fr':('Horaires de service','Perturbations','Horaires','Fréquences'),'ru':('Часы работы','Изменения движения','Расписание','Интервалы'),'uk':('Години роботи','Зміни руху','Розклад','Інтервали'),'zh':('运营时间','运营变更','时刻表','发车间隔')}
ABOUT = dict(es='Acerca de Andén y sus datos',en='About Andén and its data',fr='À propos d’Andén et de ses données',ru='Об Andén и источниках данных',uk='Про Andén та джерела даних',zh='关于 Andén 及其数据来源')
# Same canvas, ink, surface and orange accent as the live boards. No framework, map or analytics.
DARK='--canvas:#101b25;--surface:#1a2a37;--ink:#edf4f8;--edge:#354959;--accent:#ff906c;--button:#ff906c;--on:#101b25;color-scheme:dark'
STYLE=""":root{--canvas:#f6f5f1;--surface:#fff;--ink:#192f34;--edge:#d8dfdc;--accent:#9c381d;--button:#273c40;--on:white;color-scheme:light}*{box-sizing:border-box}html{font-family:system-ui,-apple-system,sans-serif}body{margin:0;background:var(--canvas);color:var(--ink)}main{max-width:48rem;margin:auto;padding:1.2rem}header,section,footer{margin:1rem 0}article{padding:clamp(1rem,4vw,2rem);background:var(--surface);border:1px solid var(--edge);border-radius:1rem}a{color:var(--accent);text-underline-offset:.18em}p,li{line-height:1.55}.jump{display:inline-block;background:var(--button);color:var(--on);font-weight:650;padding:.55rem .9rem;border-radius:.65rem;text-decoration:none}h1{font-size:clamp(1.6rem,4vw,2.4rem);line-height:1.15;margin:.3rem 0 1rem}h2{font-size:1.12rem;margin:1.3rem 0 .4rem}ul,ol{padding-left:1.4rem}nav{display:flex;flex-wrap:wrap;gap:.45rem 1rem}header a{font-weight:650}small{font-size:.875rem}"""+':root[data-theme=dark]{'+DARK+'}@media(prefers-color-scheme:dark){:root:not([data-theme=light]){'+DARK+'}}'
THEME_SCRIPT="""try{const t=localStorage.getItem('anden-theme');if(t==='dark'||t==='light')document.documentElement.dataset.theme=t}catch{}"""
def path(lang,net=None,slug=None):
    return PREFIX+lang+'/'+(f'{net}/{slug}/' if net else '')
def board(lang,net,sid=None):
    return f'/{lang}/{net}/'+(f'?{"stop" if net=="bus" else "station"}={sid}' if sid else '')
def a(url,label,cls=''):
    return '<a href="'+escape(url,quote=True)+'"'+(f' class="{cls}"' if cls else '')+'>'+escape(str(label))+'</a>'
def section(title,html):
    return '<section><h2>'+escape(title)+'</h2>'+html+'</section>' if html else ''
def listing(entries,ordered=False):
    entries=list(entries)
    tag='ol' if ordered else 'ul'
    return f'<{tag}>'+''.join('<li>'+item+'</li>' for item in entries)+f'</{tag}>' if entries else ''
def read_catalogues(directory=None):
    live=directory and (directory/'catalogues.json').is_file()
    if live:
        rail=json.loads((directory/'catalogues.json').read_bytes())
        orders=rail['lines']
    else:
        rail={net:json.loads((DATA/f).read_bytes())['stations'] for net,f in [('metro','stations.json'),('renfe','renfe-stations.json')]}
        # The Metro app uses this same ordered, bundled official line diagram.
        source=(ROOT/'public/metro-lines.mjs').read_text()
        orders=json.loads(source.split('export const lines=',1)[1].split('};',1)[0]+'}')
    bus=(directory/'bus-catalogue.json.gz') if directory and (directory/'bus-catalogue.json.gz').is_file() else DATA/'bus-catalogue.json.gz'
    active={row[0]:row for row in decode(bus.read_bytes())['stops'] if row[0] in GUIDES['bus'].values()}
    return {net:{str(x['id']):x for x in rail[net]} for net in ('metro','renfe')}, orders, active

def render(rail,orders,bus):
    pages={}
    slugs={n:{v:k for k,v in m.items()} for n,m in GUIDES.items()}
    for lang in LANGS:
        home,lines,stations,dests,go,intent,stop,transfer,adjacent,note,line,intro,regional=COPY[lang]
        def extra(net,slug=None):
            labels=INFO_LINKS[lang]
            links=[a(f'/{lang}/{net}/hours/',labels[0]),a(path(lang,net,'incidents'),labels[1])]
            if net=='renfe':
                target=path(lang,net,'timetable')
                if slug and slug in GUIDES['renfe']:target+='station/'+GUIDES['renfe'][slug]+'/'
                links.append(a(target,labels[2]))
            if net=='bus':links.append(a(path(lang,net,'intervals'),labels[3]))
            if net=='metro':
                target=f'/{lang}/metro/intervals/'
                if slug in ('linea-3','linea-6'):target+=slug+'/'
                links.append(a(target,labels[3]))
            return '<p>'+' · '.join(links)+'</p>'
        def frame(net,slug,title,desc,body):
            here=path(lang,net,slug)
            alternatives=''.join(f'<link rel="alternate" hreflang="{TAG.get(l,l)}" href="{ORIGIN}{path(l,net,slug)}">' for l in LANGS)
            alternatives+=f'<link rel="alternate" hreflang="x-default" href="{ORIGIN}{path("es",net,slug)}">'
            nav=''.join(a(path(l,net,slug),NATIVE[l]) for l in LANGS if l!=lang)
            bread=a(board(lang,net or 'metro'),'Andén Madrid')+(' / '+a(path(lang),home) if net else '')
            brand=escape(title+(' · '+intent if net else '')+' | Andén Madrid')
            about=a(f'/{lang}/about/',ABOUT[lang])
            if net:body+=extra(net,slug)
            pages[here]=f'<!doctype html><html lang="{TAG.get(lang,lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{brand}</title><meta name="description" content="{escape(desc)}"><link rel="canonical" href="{ORIGIN}{here}">{alternatives}<link rel="icon" href="{ORIGIN}/icon-train-board-192.png"><script>{THEME_SCRIPT}</script><style>{STYLE}</style></head><body><main><header>{bread}</header><article>{body}</article><footer><p>{about}</p><nav>{nav}</nav></footer></main></body></html>'
        indices=[]
        for net,mapping in GUIDES.items():
            items=[]
            def rail_link(n,i,label=None):
                key=slugs[n].get(i)
                return a(path(lang,n,key) if key else board(lang,n,i),label or rail[n][i]['name'])
            for slug,sid in mapping.items():
                sections=''
                line_page=net=='metro' and sid.startswith('L')
                missing=(sid[1:] not in orders if line_page else
                         sid not in (bus if net=='bus' else rail[net]))
                if missing:
                    # An operator may retire a stop. Remove it from the index and serve 410
                    # rather than republishing an old destination list as current.
                    pages[path(lang,net,slug)]=None
                    continue
                if line_page:
                    ids=orders[sid[1:]]
                    names=[rail[net][i]['name'] for i in ids]
                    name=f'{line} {sid[1:]}'
                    title=f'{name} · {NETWORK[net]}'
                    desc=f'{title}: '+', '.join(names[:3])+f'… {names[-1]}. {intent}.'
                    sections=section(stations,listing([rail_link(net,i) for i in ids],ordered=True))
                    action=a(board(lang,net),go,'jump')
                elif net=='bus':
                    row=bus[sid]
                    operator='EMT' if sid.startswith('6_') else regional
                    name=f'{stop} {row[1]} · {row[2]}'
                    title=f'{name} · {operator}'
                    routes=list(dict.fromkeys(tuple(x) for x in row[6]))
                    desc=f'{title}. {lines}: '+', '.join(dict.fromkeys(x[0] for x in routes))+f'. {intent}.'
                    sections=section(dests,listing([escape(n)+(f' → {escape(dest)}' if dest else '') for n,dest in routes]))
                    action=a(board(lang,net,sid),go,'jump')
                else:
                    row=rail[net][sid]
                    name=row['name']
                    title=f'{name} · {NETWORK[net]}'
                    badges=list(dict.fromkeys(row['lines']))
                    desc=f'{title}. {lines}: '+', '.join(badges)+f'. {intent}.'
                    def badge(n):
                        ref=slugs[net].get('L'+n)
                        return a(path(lang,net,ref),n) if ref else escape(n)
                    sections=section(lines,'<p>'+' · '.join(badge(n) for n in badges)+'</p>')
                    if net=='metro':
                        def neighbors(n):
                            ids=orders.get(n,[])
                            if sid not in ids:return ''
                            i=ids.index(sid)
                            near=([ids[i-1]] if i else [ids[-1]] if n=='6' else [])+([ids[i+1]] if i+1<len(ids) else [ids[0]] if n=='6' else [])
                            return badge(n)+': '+' / '.join(rail_link(net,j) for j in near if j!=sid)
                        sections+=section(adjacent,listing(filter(None,(neighbors(n) for n in badges))))
                    other='renfe' if net=='metro' else 'metro'
                    oid=(CONNECTIONS if net=='metro' else {v:k for k,v in CONNECTIONS.items()}).get(sid)
                    if oid and oid in rail[other]:
                        sections+=section(transfer,rail_link(other,oid,NETWORK[other]+' · '+rail[other][oid]['name']))
                    action=a(board(lang,net,sid),go,'jump')
                items.append(a(path(lang,net,slug),name))
                body=f'<p>{escape(NETWORK[net])}</p><h1>{escape(name)}</h1>'
                if action:body+=action+f'<p><small>{escape(note)}</small></p>'
                frame(net,slug,title,desc,body+sections)
            indices.append(section(NETWORK[net],a(board(lang,net),go,'jump')+extra(net)+listing(items)))
        frame(None,None,home+' · Madrid',intro,'<h1>'+escape(home)+'</h1><p>'+escape(intro)+'</p>'+''.join(indices))
    return pages

ALL_PATHS={path(l) for l in LANGS}|{path(l,n,s) for l in LANGS for n,g in GUIDES.items() for s in g}
VERSION=hashlib.sha256(Path(__file__).read_bytes()+(DATA/'guide-places.json').read_bytes()).hexdigest()[:20]
SEED=DATA/'guide-seed.json'
FILE='guide-pages.json'
def encode(pages):
    if pages.keys()!=ALL_PATHS:raise ValueError('Incomplete guide')
    return json.dumps({'version':VERSION,'pages':pages},ensure_ascii=False,separators=(',',':')).encode()
def publish(directory=None):
    directory=cache_dir() if directory is None else Path(directory)
    content=encode(render(*read_catalogues(directory)))
    target=directory/FILE
    if not target.is_file() or target.read_bytes()!=content:
        atomic_write(target,content)
    return len(content)

class GuideStore:
    """Only allowlisted HTML from one atomic read-only cache, never an operator request."""
    def __init__(self,directory=None):
        self.target=(cache_dir() if directory is None else Path(directory))/FILE
        self.lock=RLock()
        self.sig=None
        self.pages=None
        self.seed=None
    def load(self,file):
        if file.stat().st_size>4_000_000:raise ValueError('Oversized guides')
        payload=json.loads(file.read_bytes())
        pages=payload['pages']
        if payload['version']!=VERSION or pages.keys()!=ALL_PATHS or any(s is not None and (not isinstance(s,str) or not s.startswith('<!doctype html>')) for s in pages.values()):raise ValueError('Incomplete or incompatible guides')
        return {p:s.encode() if s is not None else None for p,s in pages.items()}
    def prepare(self):
        # Production always ships the prebuilt seed; source-only development initialises it once.
        self.seed=self.load(SEED) if SEED.exists() else {p:s.encode() if s is not None else None for p,s in render(*read_catalogues()).items()}
        self.pages=self.seed
    def get(self,key):
        if key not in ALL_PATHS:return None
        with self.lock:
            if self.pages is None:self.prepare()
            try:
                st=self.target.stat()
                sig=(st.st_ino,st.st_size,st.st_mtime_ns)
                if self.sig!=sig:
                    try:self.pages=self.load(self.target)
                    except (OSError,ValueError,TypeError,KeyError,AttributeError):pass # last known good
                    self.sig=sig
            except OSError:pass
            return self.pages[key]

if __name__=='__main__':
    args=argparse.ArgumentParser()
    args.add_argument('--seed',action='store_true')
    if args.parse_args().seed:
        SEED.write_bytes(encode(render(*read_catalogues())))
    else:
        publish()
