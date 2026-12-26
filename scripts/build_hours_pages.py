"""Generate the six-language, offline-readable service hours guides from reviewed copy.

These are general operating hours, not a live feed. Update the copy when operator
guidance changes, then run this script and commit the HTML. CI uses --check.
"""
import argparse
from html import escape
import json
from pathlib import Path

BASE = Path(__file__).resolve().parents[1]
ORIGIN = "https://anden.air17.eu.org"
LANGS = {"es": "Español", "en": "English", "fr": "Français", "ru": "Русский", "uk": "Українська", "zh": "中文"}
NETWORKS = {"metro": "Metro", "renfe": "Cercanías", "bus": "Bus"}
COPY = json.loads((BASE / "scripts/hours-copy.json").read_text(encoding="utf-8"))
SOURCES = {
    "metro": [
        ("CRTM · Metro de Madrid", "https://www.crtm.es/tu-transporte-publico/metro/horarios/"),
    ],
    "renfe": [
        ("CRTM · Cercanías", "https://www.crtm.es/tu-transporte-publico/cercanias-renfe/horarios/"),
        ("Renfe · Cercanías Madrid", "https://www.renfe.com/es/es/cercanias/cercanias-madrid/horarios"),
        ("Renfe · Sol", "https://www.renfe.com/es/es/inspirate/estaciones/estacion-sol"),
    ],
    "bus": [
        ("CRTM · EMT Madrid", "https://www.crtm.es/tu-transporte-publico/autobuses-emt/horarios/"),
        ("CRTM · Interurbanos", "https://www.crtm.es/tu-transporte-publico/autobuses-interurbanos/horarios/"),
        ("EMT · Exprés Aeropuerto", "https://www.emtmadrid.es/aeropuerto"),
    ],
}


def path(lang, network):
    return f"/{lang}/{network}/hours/"


def tag(lang):
    return "zh-Hans" if lang == "zh" else lang


def page(lang, net):
    cta, incidents, sources, language, related = COPY[lang]["interface"]
    travel={'es':('Horarios','Frecuencias'),'en':('Timetables','Frequencies'),'fr':('Horaires','Fréquences'),'ru':('Расписание','Интервалы'),'uk':('Розклад','Інтервали'),'zh':('时刻表','发车间隔')}
    link=f'<a href="/api/guide/{lang}/renfe/timetable/">{travel[lang][0]}</a>' if net=='renfe' else f'<a href="/api/guide/{lang}/bus/intervals/">{travel[lang][1]}</a>' if net=='bus' else f'<a href="/{lang}/metro/intervals/">{travel[lang][1]}</a>'
    title, summary, title1, text1, title2, text2 = COPY[lang][net]
    board = f"/{lang}/{net}/"
    canonical = ORIGIN + path(lang, net)
    alternates = "\n".join(f'<link rel="alternate" hreflang="{tag(l)}" href="{ORIGIN}{path(l, net)}">' for l in LANGS)
    langlinks = " ".join(
        f'<a lang="{tag(l)}" hreflang="{tag(l)}" href="{path(l, net)}"'
        + (' aria-current="page"' if l == lang else '') + f'>{name}</a>' for l, name in LANGS.items())
    cards = "\n".join(f'<section class="source-card"><h2>{escape(heading)}</h2><p>{escape(body)}</p></section>'
                      for heading, body in [(title1, text1), (title2, text2)])
    refs = " ".join(f'<a href="{href}">{escape(label)}</a>' for label, href in SOURCES[net])
    other = " ".join(f'<a href="{path(lang, n)}">{name}</a>' for n, name in NETWORKS.items() if n != net)
    return f'''<!doctype html>
<html lang="{tag(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="theme-color" content="#f6f5f1">
<title>{escape(title)} | Andén Madrid</title><meta name="description" content="{escape(summary)}">
<link rel="canonical" href="{canonical}">
{alternates}
<link rel="alternate" hreflang="x-default" href="{ORIGIN}{path('es', net)}">
<meta property="og:type" content="article"><meta property="og:site_name" content="Andén Madrid"><meta property="og:title" content="{escape(title)}"><meta property="og:description" content="{escape(summary)}"><meta property="og:url" content="{canonical}">
<link rel="icon" type="image/png" sizes="192x192" href="{ORIGIN}/icon-train-board-192.png">
<script src="/theme.js?v=98"></script><link rel="stylesheet" href="/style.css?v=99"><link rel="stylesheet" href="/theme.css?v=98"><link rel="stylesheet" href="/about/sources.css"><link rel="stylesheet" href="/about/hours.css"></head>
<body><main class="shell about-page hours-page">
<header class="topbar"><a class="brand" href="{board}"><img class="brand-mark" src="/icon-train-board.svg" width="36" height="36" alt="">andén</a><span class="city">MADRID</span></header>
<section class="about-intro"><h1>{escape(title)}</h1><p>{escape(summary)}</p>
<div class="hours-actions"><a class="hours-open" href="{board}">{escape(cta)} · {NETWORKS[net]} <span aria-hidden="true">→</span></a><a href="/api/guide/{lang}/{net}/incidents/">{escape(incidents)}</a>{link}</div></section>
<div class="source-list">{cards}</div>
<section class="source-note"><h2>{escape(sources)}</h2><div class="source-links">{refs}</div></section>
<section class="source-note"><h2>{escape(related)}</h2><div class="source-links">{other}</div></section>
<nav class="language-control about-langs" aria-label="{escape(language)}">{langlinks}</nav>
</main></body></html>
'''


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    for lang in LANGS:
        for net in NETWORKS:
            dest = BASE / "public" / lang / net / "hours/index.html"
            result = page(lang, net)
            if args.check:
                if not dest.is_file() or dest.read_text(encoding="utf-8") != result:
                    raise SystemExit(f"Outdated {dest}; run python scripts/build_hours_pages.py")
            else:
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_text(result, encoding="utf-8")


if __name__ == "__main__":
    main()
