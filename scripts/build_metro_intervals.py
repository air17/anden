"""Generate offline HTML from a manually verified edition of the official CRTM interval poster.

The PDF is a raster document. Do not infer minute-by-minute departures from headways.
Numbers are a structured transcription of averages, not an operator's live feed.
"""
import argparse
from html import escape
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = 'https://anden.air17.eu.org'
DATA = json.loads((ROOT/'scripts/metro-headways-26-27a.json').read_text())
NATIVE = {'es':'Español','en':'English','fr':'Français','ru':'Русский','uk':'Українська','zh':'中文'}
SECTIONS = {
 'linea-1': ('L1', [('1','Pinar de Chamartín – Valdecarros')]),
 'linea-2': ('L2', [('2','Las Rosas – Cuatro Caminos')]),
 'linea-3': ('L3', [('3','El Casar – Moncloa')]),
 'linea-4': ('L4', [('4','Argüelles – Pinar de Chamartín')]),
 'linea-5': ('L5', [('5','Alameda de Osuna – Casa de Campo')]),
 'linea-6': ('L6', [('6-1','1'),('6-2','2')]),
 'linea-7': ('L7', [('7a','Estadio Metropolitano – Pitis'),('7b','Hospital del Henares – Estadio Metropolitano')]),
 'linea-8': ('L8', [('8','Nuevos Ministerios – Aeropuerto T4')]),
 'linea-9': ('L9', [('9a','Paco de Lucía – Puerta de Arganda'),('9b','Puerta de Arganda – Arganda del Rey')]),
 'linea-10': ('L10',[('10a','Tres Olivos – Puerta del Sur'),('10b','Hospital Infanta Sofía – Tres Olivos')]),
 'linea-11': ('L11',[('11','Plaza Elíptica – La Fortuna')]),
 'linea-12': ('L12',[('12','MetroSur')]),
 'ramal': ('R',[('R','Ópera – Príncipe Pío')]),
 'ml1': ('ML1',[('ML1','Las Tablas – Pinar de Chamartín')])
}
# The assigned scope is the lines in this edition, not every light rail network.
DAYS = ('mon-thu','fri','sat','sun-holiday')
WORDS = {
 'es':('¿Cada cuánto pasa el Metro de Madrid?','Frecuencia de {code} en Madrid','Intervalos medios previstos en invierno de 2026/27. Elige la línea y el tipo de día; no son tiempos de espera en directo.','Consulta cuánto tiempo suele pasar entre trenes de {code} ({section}) en invierno de 2026/27, por franja horaria y tipo de día.','Lunes a jueves','Viernes','Sábados','Domingos y festivos','Andén','Franja horaria','Intervalo medio (min)','* Consulta el horario de trenes del andén. Las franjas posteriores a medianoche pertenecen al día de servicio anterior: no indican que puedas entrar en el metro hasta las 02:00. Las obras y los horarios especiales pueden modificar los intervalos.','Abrir el Metro en Andén','Incidencias actuales','Datos adaptados del cuadro de Metro de Madrid, edición 26-27.A (octubre de 2026).','Cuadro oficial (PDF)','Horarios vigentes del CRTM','Todas las líneas','Idioma','Horas de apertura y cierre'),
 'en':('How often does the Madrid Metro run?','Madrid {code} train frequency','Typical intervals for winter 2026/27. Choose a line and day type. These are planned frequencies, not live waiting times.','See how often {code} trains run on {section} in winter 2026/27, by time of day and day type.','Monday to Thursday','Friday','Saturday','Sunday and public holidays','Platform','Time period','Mean interval (min)','* Check the train timetable on the platform. Periods after midnight belong to the previous service day; they do not mean you can enter the Metro until 02:00. Engineering work or special timetables may change these intervals.','Open the Metro board in Andén','Current disruptions','Adapted from the Metro de Madrid interval chart, edition 26-27.A (October 2026).','Official chart (PDF)','Current CRTM timetables','All lines','Language','Opening and closing times'),
 'fr':('À quelle fréquence passe le métro de Madrid ?','Fréquence de la ligne {code} à Madrid','Intervalles moyens prévus en hiver 2026/27. Sélectionnez une ligne et un type de jour. Ce ne sont pas des temps d’attente en direct.','Consultez les intervalles moyens entre les trains de la ligne {code} ({section}) en hiver 2026/27, par tranche horaire et type de jour.','Du lundi au jeudi','Vendredi','Samedi','Dimanches et jours fériés','Quai','Tranche horaire','Intervalle moyen (min)','* Consultez les horaires sur le quai. Les tranches après minuit se rattachent à la journée de service précédente : elles ne garantissent pas l’accès au métro jusqu’à 02:00. Des travaux ou des horaires spéciaux peuvent modifier ces intervalles.','Ouvrir le métro dans Andén','Perturbations en cours','Données adaptées du tableau de Metro de Madrid, édition 26-27.A (octobre 2026).','Tableau officiel (PDF)','Horaires en vigueur du CRTM','Toutes les lignes','Langue','Heures d’ouverture et de fermeture'),
 'ru':('Как часто ходят поезда метро Мадрида?','Интервалы поездов на линии {code} в Мадриде','Средние плановые интервалы на зиму 2026/27. Выбери линию и день недели. Это не прогноз прибытия ближайшего поезда.','Как часто ходят поезда {code} на участке {section} зимой 2026/27: средний интервал по времени суток и дням недели.','Понедельник — четверг','Пятница','Суббота','Воскресенье и праздники','Платформа','Время','Средний интервал, мин','* Сверяйся с расписанием поездов на платформе. Периоды после полуночи относятся к предыдущему дню работы метро и не означают, что вход открыт до 02:00. Из-за работ или особого расписания интервалы могут меняться.','Открыть табло метро в Andén','Изменения движения сейчас','По таблице Metro de Madrid, выпуск 26-27.A (октябрь 2026 года). Данные адаптированы.','Официальная таблица (PDF)','Актуальные расписания CRTM','Все линии','Язык','Часы работы'),
 'uk':('Як часто курсують поїзди метро Мадрида?','Інтервали руху на лінії {code} у Мадриді','Середні планові інтервали на зиму 2026/27. Вибери лінію та тип дня. Це не прогноз прибуття найближчого поїзда.','Як часто курсують поїзди {code} на ділянці {section} взимку 2026/27: середні інтервали за часом доби й днями тижня.','Понеділок — четвер','П’ятниця','Субота','Неділя та святкові дні','Платформа','Час','Середній інтервал, хв','* Звіряйся з розкладом поїздів на платформі. Періоди після півночі належать до попереднього дня роботи метро й не означають, що вхід відкритий до 02:00. Ремонт або спеціальний розклад можуть змінювати ці інтервали.','Відкрити табло метро в Andén','Поточні зміни руху','За таблицею Metro de Madrid, випуск 26-27.A (жовтень 2026 року). Дані адаптовано.','Офіційна таблиця (PDF)','Актуальні розклади CRTM','Усі лінії','Мова','Години роботи'),
 'zh':('马德里地铁多久一班？','马德里 {code} 线发车间隔','2026/27 年冬季计划平均行车间隔。请选择线路和日期类型。这不是实时到站预测。','查看 2026/27 年冬季 {code} 线（{section}）在不同日期和时段的计划平均行车间隔。','周一至周四','周五','周六','周日及节假日','站台','时段','平均间隔（分钟）','* 请以站台列车时刻表为准。午夜后的时段归入前一个运营日，并不代表可在凌晨 02:00 前进站。施工或特殊时刻表可能改变行车间隔。','在 Andén 中打开地铁到站信息','当前运营变更','数据整理自马德里地铁 26-27.A 版间隔表（2026 年 10 月）。','官方间隔表（PDF）','CRTM 当前时刻表','所有线路','语言','运营时间')
}


def url(lang, slug=None):
    return f'/{lang}/metro/intervals/' + (slug+'/' if slug else '')


def tag(lang):
    return 'zh-Hans' if lang=='zh' else lang


def clock(t):
    return f'{(t//100)%24:02}:{t%100:02}'


def number(token, lang):
    return escape(token.replace('-', '–').replace('.', ',' if lang in ('es','fr','ru','uk') else '.'))


def link(target, label, cls=''):
    c = f' class="{cls}"' if cls else ''
    return f'<a{c} href="{escape(target)}">{escape(label)}</a>'


def section_label(key, label, lang):
    return (WORDS[lang][8]+' '+label) if key in ('6-1','6-2') else label


def render(lang, slug=None):
    head, linehead, intro, lineintro, *rest = WORDS[lang]
    *days, platform, when, mean, caveat, cta, disruptions, credit, pdf, current, all_lines, language, hours = rest
    title, summary = head, intro
    if slug:
        code, sections = SECTIONS[slug]
        labels = [section_label(key, name, lang) for key,name in sections]
        title,summary = linehead.format(code=code),lineintro.format(code=code,section=' / '.join(labels))
        body=[]
        for (key,_),label in zip(sections,labels):
            body.append(f'<section class="source-card"><h2>{escape(label)}</h2>')
            for di, day in enumerate(DAYS):
                rows=DATA['sections'][key][day]
                body.append('<details'+(' open' if di==0 else '')+'><summary>'+escape(days[di])+'</summary>')
                body.append(f'<table><thead><tr><th scope="col">{escape(when)}</th><th scope="col">{escape(mean)}</th></tr></thead><tbody>')
                body.extend(f'<tr><td>{clock(start)}–{clock(end)}</td><td>{number(value,lang)}</td></tr>' for start,end,value in rows)
                body.append('</tbody></table></details>')
            body.append('</section>')
        body=''.join(body)
    else:
        body='<section class="source-card"><h2>'+escape(all_lines)+'</h2><ul class="interval-list">'+''.join(
            '<li>'+link(url(lang,s),code+' · '+(' / '.join(section_label(k,n,lang) for k,n in sec)))+'</li>' for s,(code,sec) in SECTIONS.items())+'</ul></section>'
    board=f'/{lang}/metro/'
    canonical=ORIGIN+url(lang,slug)
    alternatives='\n'.join(f'<link rel="alternate" hreflang="{tag(l)}" href="{ORIGIN}{url(l,slug)}">' for l in NATIVE)
    langnav=' '.join(f'<a lang="{tag(l)}" hreflang="{tag(l)}" href="{url(l,slug)}"'+(' aria-current="page"' if l==lang else '')+'>'+name+'</a>' for l,name in NATIVE.items())
    secondary=link(url(lang),all_lines) if slug else link(board+'hours/',hours)
    return f'''<!doctype html>
<html lang="{tag(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="theme-color" content="#f6f5f1">
<title>{escape(title)} | Andén Madrid</title><meta name="description" content="{escape(summary)}">
<link rel="canonical" href="{canonical}">{alternatives}<link rel="alternate" hreflang="x-default" href="{ORIGIN}{url('es',slug)}">
<meta property="og:type" content="article"><meta property="og:site_name" content="Andén Madrid"><meta property="og:url" content="{canonical}"><meta property="og:title" content="{escape(title)}"><meta property="og:description" content="{escape(summary)}">
<link rel="icon" type="image/png" sizes="192x192" href="{ORIGIN}/icon-train-board-192.png"><script src="/theme.js?v=98"></script><link rel="stylesheet" href="/style.css?v=99"><link rel="stylesheet" href="/theme.css?v=98"><link rel="stylesheet" href="/about/sources.css"><link rel="stylesheet" href="/about/metro-intervals.css"></head>
<body><main class="shell about-page interval-page"><header class="topbar"><a class="brand" href="{board}"><img class="brand-mark" src="/icon-train-board.svg" width="36" height="36" alt="">andén</a><span class="city">MADRID</span></header>
<section class="about-intro"><h1>{escape(title)}</h1><p>{escape(summary)}</p>
<nav class="interval-links">{link(board,cta,'interval-cta')} {link(f'/api/guide/{lang}/metro/incidents/',disruptions)} {secondary}</nav></section>
<div class="source-list">{body}</div><aside class="source-note"><p>{escape(caveat)}</p><p>{escape(credit)}</p>
<div class="source-links">{link(DATA['sourcePDF'],pdf)} {link(DATA['sourcePage'],current)} {link('https://www.crtm.es/','Powered by CRTM')} {link('https://www.crtm.es/licencia-de-uso/','LDA · CRTM')}</div></aside>
<nav class="language-control about-langs" aria-label="{escape(language)}">{langnav}</nav></main></body></html>
'''


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--check',action='store_true')
    args=parser.parse_args()
    for lang in NATIVE:
        for slug in [None,*SECTIONS]:
            dest=ROOT/'public'/url(lang,slug).strip('/')/'index.html'
            result=render(lang,slug)
            if args.check:
                if not dest.is_file() or dest.read_text(encoding='utf-8')!=result:raise SystemExit(f'Outdated {dest}')
            else:
                dest.parent.mkdir(parents=True,exist_ok=True)
                dest.write_text(result,encoding='utf-8')


if __name__=='__main__':
    main()
