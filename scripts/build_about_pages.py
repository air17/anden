"""Build six static, localized source guides. No transport/API requests."""
import argparse
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "public"
ORIGIN = "https://anden.air17.eu.org"
LANGS = {"es": "Español", "en": "English", "fr": "Français", "ru": "Русский",
         "uk": "Українська", "zh": "中文"}
TAG = {k: ("zh-Hans" if k == "zh" else k) for k in LANGS}
COPY = {
    "es": (
        "Sobre Andén Madrid", "De dónde salen los horarios de Metro, Cercanías y autobuses de Madrid y cómo leer los tiempos que ves en Andén.",
        "Andén es una guía independiente para moverte por Madrid. Reúne los próximos trenes y autobuses en un mismo lugar; no es una aplicación oficial de los operadores.",
        "Metro de Madrid", "Las próximas llegadas proceden de los paneles de Metro de Madrid. Si la consulta falla, Andén también puede recurrir a CRTM u OKTransit. La cuenta atrás es una previsión: «Llegando» no confirma que las puertas estén abiertas.",
        "Cercanías Madrid", "Las salidas proceden del panel de Renfe para la estación. Si no está disponible o está desactualizado, Andén combina el horario de Renfe con sus avisos de tiempo real cuando los hay. Sin una previsión válida se indica el horario previsto. La posición GPS no confirma la vía ni que el tren haya salido.",
        "Autobuses de Madrid", "Para los autobuses azules, Andén consulta EMT MobilityLabs si está disponible; después busca una previsión en tiempo real de OKTransit y, como alternativa, la hora de CRTM. La señal tachada indica que el tiempo real no está confirmado. Para los interurbanos verdes se muestran las horas de CRTM; no implican que el autobús se haya localizado por GPS.",
        "Paradas y BiciMAD", "Los datos de paradas y recorridos proceden del catálogo de CRTM. Una flecha indica el sentido calculado hacia la siguiente parada, no la orientación de la marquesina. La disponibilidad de bicicletas y anclajes procede del servicio BiciMAD de EMT y puede cambiar antes de que llegues.",
        "¿Ves algo que no cuadra?", "Comprueba la hora de actualización del tablero. Una vista guardada sin conexión no es información en directo; si no aparecen llegadas, no significa necesariamente que el servicio esté cancelado. Para tomar una decisión, comprueba los avisos del operador o el panel de la estación.",
        "Avisar de un error", "Idioma", "Abrir un tablero"),
    "en": (
        "About Andén Madrid", "Where Madrid Metro, Cercanías and bus times come from and how to read the information on an Andén departure board.",
        "Andén is an independent guide to getting around Madrid. It brings upcoming trains and buses together in one place. It is not an official operator app.",
        "Madrid Metro", "Upcoming arrivals come from Metro de Madrid’s boards. If a request fails, Andén can also use CRTM or OKTransit. The countdown is a forecast: “Arriving” does not mean the doors are open.",
        "Cercanías Madrid", "Departures come from Renfe’s board for the station. If it is unavailable or out of date, Andén combines the Renfe timetable with its real-time updates when available. Without a usable prediction, the scheduled time is labelled as such. GPS does not confirm a platform or prove that a train has departed.",
        "Madrid buses", "For blue EMT buses, Andén checks EMT MobilityLabs when available, then looks for a real-time prediction from OKTransit, with CRTM times as a fallback. A crossed-out signal means real time is unconfirmed. Green interurban bus times come from CRTM; a time does not prove that the bus was located by GPS.",
        "Stops and BiciMAD", "Stop and route details come from the CRTM catalogue. An arrow shows the calculated direction towards the next stop, not the orientation of the shelter. Bicycle and dock availability comes from EMT’s BiciMAD service and can change before you arrive.",
        "Something looks wrong?", "Check when the board was last updated. A saved offline board is not live; an empty board does not necessarily mean a service is cancelled. For travel decisions, check the operator’s notices or the display at the station.",
        "Report a problem", "Language", "Open a departure board"),
    "fr": (
        "À propos d’Andén Madrid", "D’où viennent les horaires du métro, des Cercanías et des bus de Madrid, et comment lire les temps affichés sur Andén.",
        "Andén est un guide indépendant pour se déplacer à Madrid. Il réunit les prochains trains et bus sur un même site. Ce n’est pas une application officielle des opérateurs.",
        "Métro de Madrid", "Les prochains passages proviennent des tableaux de Metro de Madrid. Si la requête échoue, Andén peut aussi utiliser CRTM ou OKTransit. Le décompte est une prévision : « En approche » ne signifie pas que les portes sont ouvertes.",
        "Cercanías Madrid", "Les départs proviennent du tableau de Renfe pour la gare choisie. S’il est indisponible ou périmé, Andén utilise les horaires de Renfe et ses mises à jour en temps réel, lorsqu’elles existent. Sans prévision valable, l’heure théorique est signalée. La position GPS ne confirme ni la voie ni le départ du train.",
        "Bus de Madrid", "Pour les bus bleus, Andén consulte EMT MobilityLabs si le service est disponible, puis cherche une prévision en temps réel auprès d’OKTransit. À défaut, il affiche l’heure de CRTM. Le signal barré indique que le temps réel n’est pas confirmé. Les horaires des bus interurbains verts proviennent de CRTM ; ils ne prouvent pas que le bus a été localisé par GPS.",
        "Arrêts et BiciMAD", "Les arrêts et les itinéraires proviennent du catalogue de CRTM. Une flèche indique la direction calculée vers l’arrêt suivant, et non l’orientation de l’abribus. Les disponibilités des vélos et des bornes proviennent du service BiciMAD d’EMT et peuvent changer avant votre arrivée.",
        "Une information semble erronée ?", "Vérifiez l’heure de mise à jour. Un tableau enregistré hors ligne n’est pas en direct, et l’absence de départ affiché ne signifie pas forcément que le service est annulé. En cas de doute, consultez les avis de l’opérateur ou le panneau en gare.",
        "Signaler un problème", "Langue", "Ouvrir un tableau de départs"),
    "ru": (
        "Об Andén Madrid", "Откуда берутся данные о метро, электричках Cercanías и автобусах Мадрида и как читать время на табло Andén.",
        "Andén — независимый сервис для поездок по Мадриду. Он собирает ближайшие поезда и автобусы на одном сайте. Это не официальное приложение перевозчиков.",
        "Метро Мадрида", "Время прибытия берётся с табло Metro de Madrid. Если запрос не удался, Andén также может обратиться к CRTM или OKTransit. Обратный отсчёт — прогноз: «Прибывает» ещё не значит, что двери открыты.",
        "Cercanías Madrid", "Отправления берутся с табло Renfe для выбранной станции. Если оно недоступно или устарело, Andén использует расписание Renfe и оперативные изменения, когда они есть. Если подходящего прогноза нет, время помечено как плановое. GPS не подтверждает номер пути или факт отправления.",
        "Автобусы Мадрида", "Для синих автобусов Andén сначала проверяет EMT MobilityLabs, если сервис доступен, затем ищет прогноз реального времени у OKTransit. Запасной источник — время CRTM. Зачёркнутый сигнал означает, что прогноз не подтверждён. Для зелёных пригородных автобусов время приходит от CRTM; это не обязательно означает, что положение автобуса подтверждено GPS.",
        "Остановки и BiciMAD", "Остановки и маршруты взяты из каталога CRTM. Стрелка показывает расчётное направление к следующей остановке, а не то, как повёрнут павильон. Количество велосипедов и свободных мест приходит от BiciMAD (EMT) и может измениться до вашего приезда.",
        "Что делать, если данные не совпадают?", "Посмотрите, когда обновилось табло. Сохранённый офлайн-снимок не показывает движение сейчас, а отсутствие рейса на табло само по себе не означает отмену. Если от этого зависит поездка, проверьте сообщение перевозчика или табло на станции.",
        "Сообщить об ошибке", "Язык", "Открыть табло"),
    "uk": (
        "Про Andén Madrid", "Звідки беруться дані про метро, електрички Cercanías й автобуси Мадрида та як читати час на табло Andén.",
        "Andén — незалежний сервіс для поїздок Мадридом. На одному сайті можна побачити найближчі потяги й автобуси. Це не офіційний застосунок перевізників.",
        "Метро Мадрида", "Час прибуття надходить із табло Metro de Madrid. Якщо запит не вдався, Andén також може звернутися до CRTM або OKTransit. Зворотний відлік — це прогноз: «Прибуває» ще не означає, що двері відчинені.",
        "Cercanías Madrid", "Час відправлення надходить із табло Renfe для вибраної станції. Якщо табло недоступне або дані застаріли, Andén використовує розклад Renfe та оперативні оновлення, коли вони є. Якщо прогнозу немає, час позначено як плановий. GPS не підтверджує номер колії чи факт відправлення.",
        "Автобуси Мадрида", "Для синіх автобусів Andén спочатку перевіряє EMT MobilityLabs, якщо сервіс доступний, потім шукає прогноз у реальному часі від OKTransit. Запасне джерело — час CRTM. Перекреслений сигнал означає, що дані в реальному часі не підтверджено. Для зелених приміських автобусів час надходить від CRTM; це не обов’язково означає, що місцеперебування автобуса підтверджено GPS.",
        "Зупинки й BiciMAD", "Зупинки та маршрути взято з каталогу CRTM. Стрілка показує розрахований напрямок до наступної зупинки, а не орієнтацію павільйону. Кількість доступних велосипедів і вільних місць надходить від BiciMAD (EMT) і може змінитися до вашого приїзду.",
        "Дані не збігаються?", "Перевірте час оновлення табло. Збережена офлайн-копія не показує рух наживо, а відсутність рейсу на табло сама собою не означає скасування. Якщо від цього залежить поїздка, перевірте повідомлення перевізника або табло на станції.",
        "Повідомити про помилку", "Мова", "Відкрити табло"),
    "zh": (
        "关于 Andén Madrid", "了解马德里地铁、Cercanías 近郊铁路和公交到站时间的数据来源，以及如何解读 Andén 的到站信息。",
        "Andén 是一个独立的马德里出行指南，可在同一网站查看即将到站的列车和公交车。它并非运营方的官方应用。",
        "马德里地铁", "到站预报来自 Metro de Madrid 的站台信息系统。如果请求失败，Andén 也可能使用 CRTM 或 OKTransit 的数据。倒计时是预测：“即将到站”并不表示车门已经打开。",
        "Cercanías 近郊铁路", "发车信息来自 Renfe 对应车站的发车板。如果无法获取或数据已过时，Andén 会参考 Renfe 的时刻表，并在有实时更新时进行调整。如果没有可用的预测，页面会标明这是计划时间。GPS 位置不能确认站台，也不能证明列车已经发车。",
        "马德里公交", "对于蓝色 EMT 公交车，Andén 优先查询可用的 EMT MobilityLabs 数据，再查询 OKTransit 的实时预测，最后使用 CRTM 提供的时间。带斜杠的信号图标表示实时信息尚未得到确认。绿色城际公交的时间由 CRTM 提供，并不代表车辆位置已通过 GPS 确认。",
        "公交站与 BiciMAD", "站点和线路资料来自 CRTM 目录。箭头表示根据下一站计算的行驶方向，而不是候车亭的朝向。可用自行车和空余车位数量来自 EMT 的 BiciMAD 服务，在您抵达前可能会发生变化。",
        "数据与现场不符？", "请先查看信息的更新时间。离线保存的发车板不是实时信息，列表为空也不一定表示班次已取消。如果信息影响您的行程，请核对运营方公告或车站显示屏。",
        "报告问题", "语言", "查看到站信息"),
}
LINKS = [
    (("Metro de Madrid", "https://www.metromadrid.es/"),),
    (("Renfe Data", "https://data.renfe.com/"),),
    (("EMT MobilityLabs", "https://mobilitylabs.emtmadrid.es/"), ("CRTM", "https://www.crtm.es/")),
    (("CRTM Open Data", "https://datos.crtm.es/"), ("BiciMAD · GBFS", "https://datos.emtmadrid.es/dataset/gbfs-general-bikeshare-feed-specification-de-bicimad")),
]


def page(lang):
    title, description, intro, *rest = COPY[lang]
    sections = list(zip(rest[:8:2], rest[1:8:2], LINKS))
    note, details, report, languages, back = rest[8:]
    path = lambda code: f"/{code}/about/"
    alt = "".join(f'<link rel="alternate" hreflang="{TAG[l]}" href="{ORIGIN}{path(l)}">\n' for l in LANGS)
    nav = "".join(f'<a href="/{lang}/{network}/">{word}</a>' for network, word in [('metro', 'Metro'), ('renfe', 'Cercanías'), ('bus', 'Bus')])
    langnav = " ".join(f'<a lang="{TAG[l]}" hreflang="{TAG[l]}" href="{path(l)}"'+(' aria-current="page"' if l == lang else '')+f'>{word}</a>' for l, word in LANGS.items())
    guide_label = {"es":"Estaciones y paradas","en":"Stations and stops","fr":"Stations et arrêts","ru":"Станции и остановки","uk":"Станції та зупинки","zh":"车站与公交站点"}[lang]
    cards = []
    for caption, body, links in sections:
        refs = " ".join(f'<a href="{href}">{escape(label)}</a>' for label, href in links)
        cards.append(f'<section class="source-card"><h2>{escape(caption)}</h2><p>{escape(body)}</p><div class="source-links">{refs}</div></section>')
    return f'''<!doctype html>
<html lang="{TAG[lang]}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="theme-color" content="#f6f5f1">
<title>{escape(title)}</title><meta name="description" content="{escape(description)}">
<link rel="canonical" href="{ORIGIN}{path(lang)}">
{alt}<link rel="alternate" hreflang="x-default" href="{ORIGIN}/es/about/">
<meta property="og:type" content="website"><meta property="og:site_name" content="Andén Madrid"><meta property="og:title" content="{escape(title)}"><meta property="og:description" content="{escape(description)}"><meta property="og:url" content="{ORIGIN}{path(lang)}">
<link rel="icon" type="image/png" sizes="192x192" href="{ORIGIN}/icon-train-board-192.png">
<script src="/theme.js?v=98"></script><link rel="stylesheet" href="/style.css?v=99"><link rel="stylesheet" href="/theme.css?v=98"><link rel="stylesheet" href="/about/sources.css"></head>
<body><main class="shell about-page">
<header class="topbar"><a class="brand" href="/{lang}/metro/"><img class="brand-mark" src="/icon-train-board.svg" width="36" height="36" alt="">andén</a><span class="city">MADRID</span></header>
<nav class="network-nav" aria-label="{escape(back)}">{nav}</nav>
<section class="about-intro"><h1>{escape(title)}</h1><p>{escape(intro)}</p></section>
<div class="source-list">{"".join(cards)}</div>
<section class="source-note"><h2>{escape(note)}</h2><p>{escape(details)}</p><div class="source-links"><a href="https://github.com/air17/anden/issues">{escape(report)}</a></div></section>
<p class="site-info-links"><a href="/api/guide/{lang}/">{escape(guide_label)}</a></p>
<nav class="language-control about-langs" aria-label="{escape(languages)}">{langnav}</nav>
</main></body></html>
'''


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()
    for lang in LANGS:
        dest = ROOT / lang / "about" / "index.html"
        if args.check:
            if not dest.is_file() or dest.read_text(encoding="utf-8") != page(lang):
                raise SystemExit(f"Outdated {dest}; run python scripts/build_about_pages.py")
        else:
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_text(page(lang), encoding="utf-8")
