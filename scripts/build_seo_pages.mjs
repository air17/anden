// Generate real, crawlable language URLs from the same three application shells.
// The production publisher copies static files without executing repository code.
// Run `node scripts/build_seo_pages.mjs` after editing a board HTML template.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {translateNetwork} from '../public/renfe-i18n.mjs';
import {dictionary} from '../public/bus/strings.mjs';
import {bikeText} from '../public/bus/bike-copy.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../public');
const host='https://anden.air17.eu.org';
const languages=['es','en','fr','ru','uk','zh'];
const routes=['metro','renfe','bus'];
const tag=lang=>lang==='zh'?'zh-Hans':lang;
const url=(lang,route)=>`${host}/${lang?lang+'/':''}${route}/`;
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
// Titles are distinct per network, not a keyword list; no claims of guaranteed live data.
const copy={
 es:[
 ['Horarios del Metro de Madrid y próximos trenes | Andén','¿Cuándo llega tu próximo tren? Consulta los horarios y tiempos de espera del Metro de Madrid, sus líneas, estaciones e incidencias.'],
 ['Horarios de Cercanías Madrid y próximos trenes | Andén','Consulta los horarios de Cercanías Renfe Madrid, cuándo sale tu próximo tren, su destino, la vía y las incidencias de tu línea.'],
 ['Horarios de autobuses de Madrid y próximas llegadas | Andén','¿Cuánto falta para el autobús? Consulta las próximas llegadas de EMT y autobuses interurbanos, busca tu parada en el mapa y descubre BiciMAD.']],
 en:[
 ['Madrid Metro timetables and next trains | Andén','Find your next Madrid Metro train, arrival times, stations, lines and service disruptions.'],
 ['Madrid Cercanías train timetables and departures | Andén','Check Renfe Cercanías Madrid timetables, upcoming train departures, destinations, platforms and disruptions.'],
 ['Madrid bus timetables and next arrivals | Andén','Check EMT and interurban bus arrival times, find a stop by name or number, explore the stop map and BiciMAD.']],
 fr:[
 ['Métro de Madrid : horaires et prochains trains | Andén','Consultez les horaires du métro de Madrid, les prochains trains, les stations, les lignes et les perturbations.'],
 ['Cercanías Madrid : horaires et prochains trains | Andén','Consultez les horaires des trains Renfe Cercanías à Madrid, les prochains départs, les destinations, les voies et les perturbations.'],
 ['Bus de Madrid : horaires et prochains passages | Andén','Consultez les prochains bus EMT et interurbains, trouvez votre arrêt sur la carte et consultez les disponibilités BiciMAD.']],
 ru:[
 ['Метро Мадрида: расписание и ближайшие поезда | Andén','Узнайте время прибытия ближайшего поезда метро Мадрида, расписание, линии, станции и нарушения движения.'],
 ['Cercanías Мадрид: расписание электричек | Andén','Расписание поездов Renfe Cercanías в Мадриде, ближайшие отправления, направления, пути и изменения движения.'],
 ['Автобусы Мадрида: расписание и время прибытия | Andén','Узнайте, когда приедет автобус EMT или пригородный автобус. Поиск остановок по номеру, названию и карте, данные BiciMAD.']],
 uk:[
 ['Метро Мадрида: розклад і найближчі потяги | Andén','Дізнайтеся час прибуття найближчого потяга метро Мадрида, розклад, лінії, станції та зміни руху.'],
 ['Cercanías Мадрид: розклад електричок | Andén','Розклад поїздів Renfe Cercanías у Мадриді, найближчі відправлення, напрямки, колії та зміни руху.'],
 ['Автобуси Мадрида: розклад і час прибуття | Andén','Дізнайтеся, коли прибуде автобус EMT чи приміський автобус. Пошук зупинок за номером, назвою та на карті, дані BiciMAD.']],
 zh:[
 ['马德里地铁时刻表与下一班列车 | Andén','查询马德里地铁时刻表、下一班列车到站时间、线路、车站和运营变更。'],
 ['马德里 Cercanías 近郊铁路时刻表 | Andén','查询马德里 Renfe Cercanías 列车时刻表、下一班列车、目的地、站台和运营变更。'],
 ['马德里公交时刻表与到站时间 | Andén','查询 EMT 市区公交和城际公交到站时间，按站名或编号搜索、查看公交站点地图及 BiciMAD。']]
};
const busHero={es:['Tu próximo','autobús','Horarios y próximas llegadas de autobuses EMT e interurbanos de Madrid.'],en:['Your next','bus','Arrival times for Madrid buses.'],fr:['Votre prochain','bus','Heures d’arrivée des bus de Madrid.'],ru:['Твой следующий','автобус','Время прибытия автобусов в Мадриде.'],uk:['Твій наступний','автобус','Час прибуття автобусів у Мадриді.'],zh:['你的下一班','公交车','马德里公交车到站时间。']};
const alternate=route=>[...languages.map(l=>`<link rel="alternate" hreflang="${tag(l)}" href="${url(l,route)}">`),`<link rel="alternate" hreflang="x-default" href="${url(null,route)}">`].join('');
const replacements=(html,lang,route)=>{
 const [title,desc]=copy[lang][routes.indexOf(route)];
 const replaceAttr=(attr,value)=>{html=html.replace(new RegExp(`(<meta ${attr} content=")[^"]*`),(_,a)=>a+esc(value));};
 html=html.replace(/<title>[^<]*<\/title>/,`<title>${esc(title)}</title>`);
 for(const a of ['property="og:title"','name="twitter:title"'])replaceAttr(a,title);
 for(const a of ['name="description"','property="og:description"','name="twitter:description"'])replaceAttr(a,desc);
 return html;
};
const check=process.argv.includes('--check');
let mismatches=[];
function emit(name,content){const path=resolve(root,name);if(check){let old;try{old=readFileSync(path,'utf8')}catch{}if(old!==content)mismatches.push(name);}else{mkdirSync(dirname(path),{recursive:true});writeFileSync(path,content);}}
for(const route of routes){
 let base=readFileSync(resolve(root,route,'index.html'),'utf8');
 base=base.replace(/<link rel="alternate" hreflang="[^"]*" href="[^"]*">/g,'');
 base=replacements(base,'es',route).replace('</head>',alternate(route)+'</head>');
 emit(`${route}/index.html`,base);if(route==='metro')emit('index.html',base);
 for(const lang of languages){
  let page=replacements(base,lang,route)
   .replace('<html lang="es"',`<html lang="${tag(lang)}" data-seo-language="${lang}"`)
   .replace(`rel="canonical" href="${url(null,route)}"`,`rel="canonical" href="${url(lang,route)}"`)
   .replace(`property="og:url" content="${url(null,route)}"`,`property="og:url" content="${url(lang,route)}"`)
   .replace(/href="\/(metro|renfe|bus)\/"/g,(_,r)=>`href="/${lang}/${r}/"`);
  const t=key=>route==='bus'?dictionary(lang)[key]:translateNetwork(lang,key,{},route);
  const marker=route==='bus'?'data-b':'data-i18n';
  // Translate static text where the original template uses direct text nodes.
  page=page.replace(new RegExp(`(<[a-z][^<>]*\\b${marker}="([^"<>]+)"[^<>]*>)([^<>]*)(<\\/[a-z][^<>]*>)`,'g'),(all,open,key,text,close)=>{
   const value=t(key);return typeof value==='string'&&value!==key?open+esc(value)+close:all;
  });
  if(route==='bus'){
   for(const [i,id] of ['bus-hero-first','bus-hero-last','bus-subtitle'].entries())page=page.replace(new RegExp(`(id="${id}">)[^<]*`),(_,a)=>a+esc(busHero[lang][i]));
   page=page.replace(/(data-bike="stopLabel">)[^<]*/,(_,a)=>a+esc(bikeText(lang).stopLabel));
  }
  emit(`${lang}/${route}/index.html`,page);
 }
}
const sitemap=['<?xml version="1.0" encoding="UTF-8"?>','<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">'];
for(const route of routes)for(const lang of [null,...languages]){
 sitemap.push(`  <url><loc>${url(lang,route)}</loc>${alternate(route).replaceAll('<link ','<xhtml:link ').replaceAll('>',' />')}</url>`);
}
sitemap.push('</urlset>','');emit('sitemap.xml',sitemap.join('\n'));
if(mismatches.length){console.error('Run node scripts/build_seo_pages.mjs; outdated: '+mismatches.join(', '));process.exitCode=1;}
