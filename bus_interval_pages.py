"""Public cached, multilingual route headway HTML. No network I/O in this module."""
from datetime import date, datetime, timedelta
from html import escape as e
import gzip
import json
from pathlib import Path
import re
from threading import RLock
from bus_catalogue import cache_dir
from bus_intervals import BANDS, CODE, DAYS, FILE, MADRID, MAX_SNAPSHOT, SEED, SOURCES
from guide_pages import LANGS, NATIVE, ORIGIN, STYLE, TAG, THEME_SCRIPT, a

SITEMAP='/api/guide/bus-intervals-sitemap.xml'
ROUTE=re.compile(r'^/api/guide/(es|en|fr|ru|uk|zh)/bus/intervals/(?:(emt|regional)/([a-z0-9][a-z0-9._-]{0,32})/)?$')
# Explicit labels per language. Original route/terminus names are never translated.
COPY={
'es':('Frecuencia de los autobuses de Madrid','Intervalos por línea y sentido','Abrir el panel de autobuses','Autobuses interurbanos','Línea','Consulta el intervalo previsto para tu línea. Para saber cuándo llega el próximo autobús, abre el panel en directo.','EMT: frecuencias publicadas por el operador. Interurbanos: intervalos entre las salidas programadas del mismo recorrido desde su cabecera. Los ramales se separan; no son tiempos de espera en una parada.','Fechas de servicio','Intervalo publicado','Intervalo entre salidas','Durante el día','variante','No hay salidas previstas en estas fechas','Sin intervalo publicado','Una sola salida: no hay intervalo','salidas','min','Fuente','Datos consultados el','Calendario consultado hasta','Sin datos vigentes. Consulta la fuente oficial.','Otras líneas','Los horarios después de medianoche pertenecen al día de servicio anterior (+1).','Destino','Servicio previsto; el tiempo real puede variar.'),
'en':('Madrid bus frequencies','Headways by line and direction','Open the live bus board','Interurban buses','Line','Check how often your bus is scheduled to run. For your next actual arrival, open the live board.','EMT: operator-published frequencies. Interurban: gaps between scheduled departures of the same route variant from its origin. Branches are kept separate; these are not waiting times at a stop.','Service dates','Published headway','Scheduled departure gap','Across the service day','variant','No departures scheduled on these dates','No published headway','Only one departure: no interval','departures','min','Source','Data checked on','Calendar checked through','No current data. Check the official source.','Other lines','After-midnight times refer to the previous service day (+1).','Towards','Planned service; actual waiting times vary.'),
'fr':('Fréquences des bus de Madrid','Intervalles par ligne et par sens','Ouvrir les prochains bus','Bus interurbains','Ligne','Consultez la fréquence prévue de votre ligne. Pour connaître le prochain passage, ouvrez le tableau des arrivées.','EMT : fréquences publiées par l’opérateur. Bus interurbains : écarts entre les départs prévus d’une même variante depuis son terminus de départ. Les branches sont séparées ; il ne s’agit pas du temps d’attente à un arrêt.','Dates de circulation','Intervalle publié','Écart entre les départs','Sur la journée de service','variante','Aucun départ prévu à ces dates','Aucun intervalle publié','Un seul départ : pas d’intervalle','départs','min','Source','Données consultées le','Calendrier consulté jusqu’au','Pas de données à jour. Consultez la source officielle.','Autres lignes','Après minuit, les horaires se rattachent à la journée de service précédente (+1).','Direction','Service prévu ; le temps d’attente réel peut varier.'),
'ru':('Интервалы автобусов Мадрида','Интервалы по линиям и направлениям','Открыть табло автобусов','Пригородные автобусы','Линия','Посмотри, с каким интервалом должен ходить автобус. Ближайшее прибытие к твоей остановке показано на основном табло.','Для EMT приведены интервалы перевозчика. Для пригородных линий рассчитаны промежутки между плановыми отправлениями с конечной по одному варианту маршрута. Ответвления показаны отдельно. Это не время ожидания на остановке.','Даты движения','Интервал перевозчика','Интервал между отправлениями','За весь день движения','вариант','В эти даты рейсов по расписанию нет','Интервал не опубликован','Одно отправление: интервал не определяется','отправлений','мин','Источник','Дата проверки данных','Календарь проверен по','Актуальных данных нет. Проверь официальный источник.','Другие линии','Время после полуночи относится к предыдущему дню движения (+1).','В сторону','Плановое движение; фактическое ожидание может отличаться.'),
'uk':('Інтервали автобусів Мадрида','Інтервали за лініями та напрямками','Відкрити табло автобусів','Приміські автобуси','Лінія','Переглянь, як часто має ходити автобус. Найближче прибуття на твою зупинку показане на основному табло.','Для EMT наведено інтервали перевізника. Для приміських ліній обчислено проміжки між плановими відправленнями з кінцевої за одним варіантом маршруту. Відгалуження показано окремо. Це не час очікування на зупинці.','Дати руху','Інтервал перевізника','Інтервал між відправленнями','За весь день руху','варіант','У ці дати рейсів за розкладом немає','Інтервал не опубліковано','Одне відправлення: інтервал не визначається','відправлень','хв','Джерело','Дата перевірки даних','Календар перевірено до','Актуальних даних немає. Перевір офіційне джерело.','Інші лінії','Час після опівночі належить до попереднього дня руху (+1).','У напрямку','Плановий рух; фактичний час очікування може відрізнятися.'),
'zh':('马德里公交发车间隔','按线路和方向查看发车间隔','打开公交实时到站看板','城际公交','线路','查看各线路的计划发车间隔。要了解下一班车何时到站，请打开实时看板。','EMT 显示运营方公布的发车间隔。城际公交显示同一线路分支从始发站出发的相邻计划班次间隔。不同分支分别列出；这不代表某一站的实际等候时间。','运营日期','公布的发车间隔','计划发车间隔','运营日全天','分支','这些日期没有计划班次','尚无公布的发车间隔','只有一班，无法计算间隔','班次','分钟','来源','数据核对日期','运营日历核对至','暂无有效数据。请查看官方来源。','其他线路','午夜过后的时间仍计入前一个运营日（+1）。','开往','这是计划间隔，实际等候时间可能不同。')
}
WEEK={'es':'lun mar mié jue vie sáb dom','en':'Mon Tue Wed Thu Fri Sat Sun','fr':'lun mar mer jeu ven sam dim','ru':'пн вт ср чт пт сб вс','uk':'пн вт ср чт пт сб нд','zh':'周一 周二 周三 周四 周五 周六 周日'}
ARCHIVE={'es':'Fecha de los archivos GTFS','en':'GTFS file date','fr':'Date des fichiers GTFS','ru':'Дата файлов GTFS','uk':'Дата файлів GTFS','zh':'GTFS 文件日期'}
LIC={'es':'Condiciones de uso','en':'Terms of use','fr':'Conditions d’utilisation','ru':'Условия использования','uk':'Умови використання','zh':'使用条款'}
EXTRA='details{margin:.65rem 0;border-top:1px solid var(--edge);padding:.65rem 0}summary{cursor:pointer;font-weight:650}h3{font-size:1rem;margin:1.1rem 0 .4rem}li,p,summary,h1,h2,h3{overflow-wrap:anywhere}.periods{margin:.3rem 0 .6rem}small{display:block;color:var(--ink)}'


def is_interval_path(path):
    return path==SITEMAP or bool(ROUTE.fullmatch(path))


def address(lang,key=None,slug=None):
    return f'/api/guide/{lang}/bus/intervals/'+(f'{key}/{slug}/' if key and slug else '')


def hm(seconds):
    if seconds<0 or seconds>48*3600:raise ValueError('bad time')
    return '%02d:%02d'%((seconds//3600)%24,seconds//60%60)+(' +'+str(seconds//86400) if seconds>=86400 else '')


def fmt_day(d,l):
    return WEEK[l].split()[d.weekday()]+' '+d.isoformat()


def number(s,l):
    n=f'{s/60:.1f}'.removesuffix('.0')
    return n.replace('.',',') if l in ('es','fr','ru','uk') else n


def gap(a_,b_,l):
    return number(a_,l)+(('–'+number(b_,l)) if b_!=a_ else '')+' '+COPY[l][16]


def frame(l,pathfn,title,desc,inner,unavailable=False):
    refs=''.join(f'<link rel="alternate" hreflang="{TAG.get(t,t)}" href="{ORIGIN}{pathfn(t)}">' for t in LANGS)
    refs+=f'<link rel="alternate" hreflang="x-default" href="{ORIGIN}{pathfn("es")}">'
    nav=' '.join(a(pathfn(t),NATIVE[t]) for t in LANGS if t!=l)
    tag=TAG.get(l,l); title=e(title)+' | Andén Madrid'; img=ORIGIN+'/icon-train-board-192.png'
    robots='<meta name="robots" content="noindex,follow">' if unavailable else ''
    return (f'<!doctype html><html lang="{tag}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
            f'<title>{title}</title><meta name="description" content="{e(desc)}"><link rel="canonical" href="{ORIGIN}{pathfn(l)}">{refs}{robots}'
            f'<link rel="icon" href="{img}"><script>{THEME_SCRIPT}</script><style>{STYLE}{EXTRA}</style></head>'
            f'<body><main><header>{a("/"+l+"/bus/","Andén Madrid · Bus")}</header><article>{inner}</article>'
            f'<footer><p>{a("/"+l+"/bus/",COPY[l][2])}</p><nav>{nav}</nav></footer></main></body></html>').encode()


def read_snapshot(path):
    if path.stat().st_size>MAX_SNAPSHOT:raise ValueError('oversized interval data')
    with gzip.open(path,'rb') as f:raw=f.read(MAX_SNAPSHOT+1)
    if len(raw)>MAX_SNAPSHOT:raise ValueError('oversized interval data')
    x=json.loads(raw)
    if x['schema']!=1 or x['days']!=DAYS or set(x['networks'])!=set(SOURCES):raise ValueError('bad interval data')
    base=date.fromisoformat(x['base'])
    for net in x['networks'].values():
        r=net['routes']
        if not isinstance(r,dict) or not 1<=len(r)<=4000:raise ValueError('bad line list')
        for slug,(code,name,profiles) in r.items():
            if (not CODE.fullmatch(code) or not re.fullmatch(re.escape(code.lower())+r'(?:-[a-f0-9]{10})?',slug)
                    or not isinstance(name,str) or not isinstance(profiles,list)):raise ValueError('bad line')
            for mask,parts in profiles:
                if not 0<int(mask,16)<1<<DAYS or not isinstance(parts,list):raise ValueError('bad profile')
                for origin,dest,variant,windows,scheduled in parts:
                    if not all(isinstance(s,str) for s in (origin,dest)) or not isinstance(variant,int):raise ValueError('bad variant')
                    if not all(isinstance(v,list) and len(v)==3 and 0<=v[0]<v[1]<=48*3600 and v[2]>0 for v in windows):raise ValueError('bad headway')
                    for i,row in enumerate(scheduled):
                        if len(row)!=(6 if i else 5) or any(type(n) is not int or n<0 for n in row):raise ValueError('bad gap')
                        if i and row[0]>=len(BANDS)-1:raise ValueError('bad band')
    return base,x['networks']


class IntervalStore:
    """Immutable generation; cache only derived data. No operator fetch or GTFS parse."""
    def __init__(self,directory=None,bundled=SEED):
        self.target=(Path(directory) if directory is not None else cache_dir())/FILE
        self.bundled=Path(bundled);self.lock=RLock();self.sig=None;self.loaded=None;self.xml=None

    def snapshot(self):
        def signature(p):
            try:s=p.stat();return s.st_ino,s.st_mtime_ns,s.st_size
            except OSError:return None
        with self.lock:
            sig=signature(self.target),signature(self.bundled)
            if sig==self.sig and self.loaded is not None:return self.loaded
            best=self.loaded
            for file in (self.target,self.bundled):
                try:
                    candidate=read_snapshot(file)
                    if best is None or candidate[0]>=best[0]:best=candidate
                    if file==self.target and best==candidate:break
                except (OSError,ValueError,TypeError,KeyError,AttributeError,EOFError,OverflowError):pass
            self.loaded=best; self.sig=sig; self.xml=None
            return self.loaded

    @staticmethod
    def available(profiles,offset):
        return any(int(mask,16)>>offset for mask,_ in profiles)

    def sitemap(self,base,nets,off):
        key=base,off,id(nets)
        with self.lock:
            if self.xml and self.xml[0]==key:return self.xml[1]
            paths=[address(l) for l in LANGS]
            for net,model in nets.items():
                for slug,(_,_,profiles) in model['routes'].items():
                    if self.available(profiles,off):paths.extend(address(l,net,slug) for l in LANGS)
            result=('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+''.join('<url><loc>'+ORIGIN+p+'</loc></url>' for p in paths)+'</urlset>').encode()
            self.xml=key,result
            return result

    def response(self,path,today=None):
        match=ROUTE.fullmatch(path)
        if path!=SITEMAP and not match:return 404,'text/plain',b'Not found'
        snap=self.snapshot(); today=today or datetime.now(MADRID).date()
        if path==SITEMAP:
            if snap is None or not 0<=(today-snap[0]).days<DAYS:return 503,'text/plain',b'No current schedule'
            return 200,'application/xml',self.sitemap(*snap,(today-snap[0]).days)
        l,key,slug=match.groups(); c=COPY[l];pf=lambda t:address(t,key,slug)
        cta=a('/'+l+'/bus/',c[2],'jump')
        if snap is None or not 0<=(today-snap[0]).days<DAYS:
            src=SOURCES.get(key,SOURCES['regional'])[1]
            return 503,'text/html',frame(l,pf,c[0],c[20],f'<h1>{e(c[0])}</h1><p>{e(c[20])}</p>{cta}<p>{a(src,c[17])}</p>',True)
        base,nets=snap;offset=(today-base).days
        end=base+timedelta(days=DAYS-1)
        footer=f'<p><small>{e(c[18])}: {base.isoformat()} · {e(c[19])}: {end.isoformat()}</small></p>'
        def source(n):
            op='EMT Madrid' if n=='emt' else 'CRTM'
            md=nets[n]
            stamp=md.get('sourceDate','')
            version=md.get('version','')
            suffix=(' · '+e(ARCHIVE[l])+': '+e(stamp) if stamp else '')+(' · GTFS '+e(version) if version else '')
            legal='https://mobilitylabs.emtmadrid.es/sip/terms-of-use' if n=='emt' else 'https://www.crtm.es/licencia-de-uso/'
            return '<p><small>'+a(SOURCES[n][1],c[17]+' · '+op+' GTFS')+' · '+a(('https://www.emtmadrid.es/' if n=='emt' else 'https://www.crtm.es/'),('Powered by EMT de Madrid' if n=='emt' else 'Powered by CRTM'))+' · '+a(legal,LIC[l])+suffix+'</small></p>'
        if not key:
            parts=[]
            for net,model in nets.items():
                items=[]
                for sd,(code,name,groups) in sorted(model['routes'].items(),key=lambda x:tuple((0,int(q)) if q.isdigit() else (1,q) for q in re.split('(\\d+)',x[0]))):
                    name=code+(' · '+name if name else '')
                    items.append('<li>'+(a(address(l,net,sd),name) if self.available(groups,offset) else e(name)+' · '+e(c[13]))+'</li>')
                parts.append('<section><h2>'+e('EMT Madrid' if net=='emt' else c[3])+'</h2><ul>'+''.join(items)+'</ul>'+source(net)+'</section>')
            body=f'<h1>{e(c[0])}</h1><p>{e(c[5])}</p>{cta}<p>{e(c[6])}</p>'+''.join(parts)+footer
            return 200,'text/html',frame(l,pf,c[0],c[5],body)
        model=nets[key]; row=model['routes'].get(slug)
        if not row or not self.available(row[2],offset):return 404,'text/plain',b'Not found'
        code,name,profiles=row;network='EMT Madrid' if key=='emt' else c[3]+' · Madrid'
        title=f'{c[4]} {code} · {network} · {c[0]}'
        body=f'<p>{e(network)} · {a(address(l),c[21])}</p><h1>{e(c[4])} {e(code)}: {e(name)}</h1><p>{e(c[1])}. {e(c[24])}</p>{cta}<p>{e(c[6])}</p>'
        indices=list(range(offset,min(DAYS,offset+7)))
        if not any((int(mask,16)>>i)&1 for i in indices for mask,_ in profiles):
            indices.extend(i for i in range(indices[-1]+1,DAYS) if any((int(m,16)>>i)&1 for m,_ in profiles))
        missed=set(indices);visible=0
        for mask,variants in sorted(profiles,key=lambda x:next((i for i in indices if int(x[0],16)&1<<i),DAYS)):
            days=[i for i in indices if int(mask,16)&1<<i]
            if not days:continue
            visible+=1;missed.difference_update(days)
            desc=', '.join(fmt_day(base+timedelta(days=i),l) for i in days)
            body+=f'<details{" open" if visible==1 else ""}><summary>{e(c[7])}: {e(desc)}</summary>'
            for origin,dest,var,wins,plan in variants:
                direction=(origin+' → '+dest) if dest and origin else c[23]+' '+(dest or origin)
                if var:direction+=f' · {c[11]} {var}'
                body+='<h3>'+e(direction)+'</h3>'
                if wins:
                    body+='<p>'+e(c[8])+'</p><ul class="periods">'+''.join(f'<li>{hm(s)}–{hm(b+(b%60==59))}: <strong>{e(gap(h,h,l))}</strong></li>' for s,b,h in wins)+'</ul>'
                if plan:
                    body+='<p>'+e(c[9])+'</p><ul class="periods">'
                    for i,r in enumerate(plan):
                        if i:band,*r=r;part=hm(BANDS[band])+'–'+hm(BANDS[band+1])
                        else:part=c[10]
                        _,_,n,lo,hi=r
                        val=gap(lo,hi,l)+f' ({c[15]}: {n})' if n>1 else c[14]
                        body+=f'<li>{e(part)}: <strong>{e(val)}</strong></li>'
                    body+='</ul>'
            body+='</details>'
        if missed:body+='<p>'+e(c[12])+': '+e(', '.join(fmt_day(base+timedelta(days=i),l) for i in sorted(missed)))+'</p>'
        body+='<p><small>'+e(c[22])+'</small></p>'+source(key)+footer
        return 200,'text/html',frame(l,pf,title,f'{c[4]} {code} · {name}. {c[1]}. {c[24]}',body)
