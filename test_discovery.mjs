import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {siteInfoLinks,localizeSiteInfo} from './public/seo-locale.mjs';

const langs=['es','en','fr','ru','uk','zh'];
const networks=['metro','renfe','bus'];

test('public information links are crawlable in every locale and adaptive board',()=>{
 const sitemap=readFileSync('public/sitemap.xml','utf8');
 for(const lang of langs){
  const [guide,about]=siteInfoLinks(lang);
  for(const entry of [guide,about])assert.ok(sitemap.includes('<loc>https://anden.air17.eu.org'+entry.href+'</loc>'));
  for(const network of networks){
   const html=readFileSync(`public/${lang}/${network}/index.html`,'utf8');
   for(const [id,entry] of [['site-guide-link',guide],['site-about-link',about]]){
    assert.ok(html.includes(`id="${id}" href="${entry.href}">${entry.label}</a>`));
   }
  }
 }
 for(const network of networks){
  const html=readFileSync(`public/${network}/index.html`,'utf8');
  assert.ok(html.includes('id="site-guide-link" href="/api/guide/es/"'));
  assert.ok(html.includes('id="site-about-link" href="/es/about/"'));
 }
 const locs=[...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(m=>m[1]);
 assert.equal(locs.length,135);assert.equal(new Set(locs).size,locs.length);
});

test('locale-adaptive footer updates label and link, and does not require the elements',()=>{
 const nodes={'site-guide-link':{},'site-about-link':{}};
 localizeSiteInfo('ru',{getElementById:id=>nodes[id]});
 assert.deepEqual(nodes['site-guide-link'],{href:'/api/guide/ru/',textContent:'Станции и остановки'});
 assert.deepEqual(nodes['site-about-link'],{href:'/ru/about/',textContent:'Об Andén'});
 assert.doesNotThrow(()=>localizeSiteInfo('unknown',{getElementById:()=>null}));
});
