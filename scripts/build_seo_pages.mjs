// Generate real, crawlable language URLs from the same three application shells.
// The production publisher copies static files without executing repository code.
// Run `node scripts/build_seo_pages.mjs` after editing a board HTML template.
import {readFileSync,writeFileSync,mkdirSync,readdirSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {boardMetadata} from '../public/search-copy.mjs';
import {siteInfoLinks,siteInfoIds} from '../public/seo-locale.mjs';
import {localizeShell} from './localize-board-shell.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../public');
const host='https://anden.air17.eu.org';
const languages=['es','en','fr','ru','uk','zh'];
const routes=['metro','renfe','bus'];
const tag=lang=>lang==='zh'?'zh-Hans':lang;
const url=(lang,route)=>`${host}/${lang?lang+'/':''}${route}/`;
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const alternate=route=>[...languages.map(l=>`<link rel="alternate" hreflang="${tag(l)}" href="${url(l,route)}">`),`<link rel="alternate" hreflang="x-default" href="${url(null,route)}">`].join('');
const replacements=(html,lang,route)=>{
 const [title,desc]=boardMetadata(route,lang);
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
 base=localizeShell(replacements(base,'es',route),'es',route).replace('</head>',alternate(route)+'</head>');
 emit(`${route}/index.html`,base);if(route==='metro')emit('index.html',base);
 for(const lang of languages){
  let page=replacements(base,lang,route)
   .replace('<html lang="es"',`<html lang="${tag(lang)}" data-seo-language="${lang}"`)
   .replace(`rel="canonical" href="${url(null,route)}"`,`rel="canonical" href="${url(lang,route)}"`)
   .replace(`property="og:url" content="${url(null,route)}"`,`property="og:url" content="${url(lang,route)}"`)
   .replace(/href="\/(metro|renfe|bus)\/"/g,(_,r)=>`href="/${lang}/${r}/"`);
  page=localizeShell(page,lang,route);
  for(const [i,id] of siteInfoIds.entries()){
   const info=siteInfoLinks(lang,route);
   if(!info[i])continue;
   const re=new RegExp('(id="'+id+'" href=")[^"]*">[^<]*</a>');
   if(!re.test(page))throw Error('Missing public discovery link '+id+' in '+route);
   page=page.replace(re,(_,open)=>open+esc(info[i].href)+'">'+esc(info[i].label)+'</a>');
  }
  emit(`${lang}/${route}/index.html`,page);
 }
}
const sitemap=['<?xml version="1.0" encoding="UTF-8"?>','<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">'];
for(const route of routes)for(const lang of [null,...languages]){
 sitemap.push(`  <url><loc>${url(lang,route)}</loc>${alternate(route).replaceAll('<link ','<xhtml:link ').replaceAll('>',' />')}</url>`);
}
// Public HTML guides share the backend proxy but no operator data is polled on visits.
const places=JSON.parse(readFileSync(resolve(root,'../data/guide-places.json'),'utf8'));
const guideSuffixes=['',...Object.entries(places).flatMap(([net,rows])=>Object.keys(rows).map(slug=>net+'/'+slug+'/'))];
for(const suffix of guideSuffixes){
 const loc=l=>host+'/api/guide/'+l+'/'+suffix;
 // Each guide HTML already contains the reciprocal hreflang set. Keep the
 // sitemap small for installed PWA clients; Google accepts either method.
 for(const l of languages)sitemap.push(`  <url><loc>${loc(l)}</loc></url>`);
}
for(const l of languages){
 sitemap.push(`  <url><loc>${host}/${l}/about/</loc></url>`);
 for(const r of routes){
  sitemap.push(`  <url><loc>${host}/${l}/${r}/hours/</loc></url>`);
  sitemap.push(`  <url><loc>${host}/api/guide/${l}/${r}/incidents/</loc></url>`);
 }
}
const rail=JSON.parse(readFileSync(resolve(root,'../data/renfe-stations.json'),'utf8')).stations;
const railLines=[...new Set(rail.flatMap(s=>s.lines))].sort();
const metroLines=readdirSync(resolve(root,'es/metro/intervals'),{withFileTypes:true}).filter(x=>x.isDirectory()).map(x=>x.name).sort();
for(const l of languages){
 sitemap.push(`  <url><loc>${host}/api/guide/${l}/bus/intervals/</loc></url>`);
 for(const slug of ['',...metroLines.map(v=>v+'/')])sitemap.push(`  <url><loc>${host}/${l}/metro/intervals/${slug}</loc></url>`);
 const base=host+'/api/guide/'+l+'/renfe/timetable/';
 for(const path of ['',...rail.map(s=>'station/'+s.id+'/'),...railLines.map(n=>'line/'+n.toLowerCase()+'/')])
  sitemap.push(`  <url><loc>${base+path}</loc></url>`);
}
sitemap.push('</urlset>','');emit('sitemap.xml',sitemap.join('\n'));
if(mismatches.length){console.error('Run node scripts/build_seo_pages.mjs; outdated: '+mismatches.join(', '));process.exitCode=1;}
