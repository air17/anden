import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {boardPath,seoLocale} from './public/seo-locale.mjs';
const host='https://anden.air17.eu.org';
const langs=['es','en','fr','ru','uk','zh'];
const boards=['metro','renfe','bus'];
const html=(l,b)=>readFileSync(new URL(`./public/${l?l+'/':''}${b}/index.html`,import.meta.url),'utf8');
test('all SEO pages are generated from the current three templates',()=>{
 execFileSync(process.execPath,['scripts/build_seo_pages.mjs','--check']);
});
test('every language variant has a unique title, description, canonical, reciprocal alternates and stable icon',()=>{
 const titles=new Set(),descs=new Set(),sitemap=readFileSync('public/sitemap.xml','utf8');
 for(const b of boards)for(const l of langs){
  const page=html(l,b),canonical=host+boardPath(b,l);
  const title=page.match(/<title>([^<]+)<\/title>/)[1],desc=page.match(/name="description" content="([^"]+)"/)[1];
  assert.ok(!titles.has(title));titles.add(title);assert.ok(!descs.has(desc));descs.add(desc);
  assert.ok(page.includes(`rel="canonical" href="${canonical}"`));
  assert.ok(page.includes(`property="og:site_name" content="Andén Madrid"`));
  assert.ok(page.includes(`href="${host}/icon-train-board-192.png"`));
  assert.ok(page.includes(`data-seo-language="${l}"`));
  assert.ok(page.includes(`property="og:title" content="${title}"`));
  assert.ok(page.includes(`<link rel="alternate" hreflang="x-default" href="${host}/${b}/">`));
  for(const a of langs)assert.ok(page.includes(`hreflang="${a==='zh'?'zh-Hans':a}" href="${host}/${a}/${b}/"`));
  assert.ok(sitemap.includes(`<loc>${canonical}</loc>`));
 }
 assert.equal(titles.size,18);assert.equal(descs.size,18);
 const root=readFileSync('public/index.html','utf8');assert.equal(root,html(null,'metro'));
 const schema=JSON.parse(root.match(/<script type="application\/ld\+json">([^<]+)<\/script>/)[1]);
 assert.equal(schema['@type'],'WebSite');assert.equal(schema.name,'Andén Madrid');assert.equal(schema.url,host+'/');
 assert.equal(boardPath('metro','auto'),'/metro/');assert.equal(seoLocale('de'),null);
});
