import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {translate,messages} from './public/i18n.mjs';
import {translateNetwork,renfeMessages} from './public/renfe-i18n.mjs';
import {dictionary,busIntro,zoomText,mapControlText} from './public/bus/strings.mjs';
import {bikeText} from './public/bus/bike-copy.mjs';
import {subscriptionWords} from './public/subscription-i18n.mjs';
import {boardMetadata} from './public/search-copy.mjs';
const langs=['es','en','fr','ru','uk','zh'];
const params=z=>Array.from(z.matchAll(/\{(\w+)\}/g),m=>m[1]).sort();
test('every passenger locale ships the same keys and interpolation placeholders',()=>{
 for(const get of [l=>messages[l],l=>renfeMessages[l],dictionary,bikeText,subscriptionWords]){
  const ref=get('en');
  for(const l of langs){const local=get(l);assert.deepEqual(Object.keys(local).sort(),Object.keys(ref).sort(),l);
   for(const [k,v] of Object.entries(ref)){assert.ok(local[k].trim(),l+'.'+k);assert.deepEqual(params(local[k]),params(v),l+'.'+k);}
  }
 }
 for(const l of langs){assert.equal(busIntro[l].length,4);assert.equal(zoomText[l].length,2);assert.equal(mapControlText[l].length,7);}
});
test('Metro and Cercanías retain the same simple train heading in every language',()=>{
 const expected={es:['Tu próximo','tren','autobús'],en:['Your next','train','bus'],fr:['Votre prochain','train','bus'],ru:['Твой следующий','поезд','автобус'],uk:['Твій наступний','поїзд','автобус'],zh:['下一班','列车','公交车']};
 for(const l of langs){
  const [first,train,bus]=expected[l];
  for(const net of ['metro','renfe']){
   assert.equal(translateNetwork(l,'heroFirst',{},net),first,l+'/'+net);
   assert.equal(translateNetwork(l,'heroLast',{},net),train,l+'/'+net);
  }
  assert.deepEqual(busIntro[l].slice(0,2),[first,bus],l+'/bus');
 }
});
test('Cercanías retains its distinct departure, loading and French/Chinese railway terms',()=>{
 for(const l of langs){
  for(const k of ['heroLast','departures','firstTrain','loading','sourceFailed','sourceLikelyClosed'])
   assert.doesNotMatch(translateNetwork(l,k,{},'renfe'),/metro|métro|метро|地铁/iu,l+'.'+k);
 }
 assert.equal(translateNetwork('fr','firstTrain',{},'renfe'),'Prochain train');
 assert.equal(translateNetwork('fr','departures',{},'renfe'),'Prochains trains');
 assert.equal(translateNetwork('zh','platform',{platform:2},'renfe'),'2 号股道');
 for(const [l,value] of [['es','Ver 1 destino más'],['en','Show 1 more direction'],['fr','Voir 1 direction de plus']])
  assert.equal(translateNetwork(l,'moreDirections',{count:1},'renfe'),value);
});
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
test('all 18 raw HTML shells supply localized labels and explanations before JS',()=>{
 for(const lang of langs)for(const route of ['metro','renfe','bus']){
  const h=readFileSync(`public/${lang}/${route}/index.html`,'utf8'),t=k=>translateNetwork(lang,k,{},route),sub=subscriptionWords(lang),bus=dictionary(lang);
  const tag=(id)=>h.match(new RegExp('<[a-z][^<>]*\\bid="'+id+'"[^<>]*>'))?.[0];
  const att=(id,attr,txt)=>assert.ok(tag(id)?.includes(' '+attr+'="'+escape(txt)+'"'),lang+'/'+route+'/'+id+'/'+attr);
  const [title,desc]=boardMetadata(route,lang);
  assert.ok(h.includes('<title>'+escape(title)+'</title>'));assert.ok(h.includes('name="description" content="'+escape(desc)+'"'));
  att('subscriptions-button','aria-label',sub.title);att('share-link','aria-label',t('shareLink'));
  assert.ok(h.includes('aria-label="'+escape(t('githubLabel'))+'"'));
  if(route==='bus'){att('near-close','aria-label',t('close'));att('bus-search','placeholder',bus.placeholder);att('bus-refresh','title',bus.refresh);
   att('map-toggle','aria-label',mapControlText[lang][1]);assert.ok(h.includes('>'+escape(busIntro[lang][2])+'</p>'));
   assert.ok(h.includes('id="bus-hero-first">'+escape(busIntro[lang][0])+'</span>'));
   assert.ok(h.includes('id="bus-hero-last">'+escape(busIntro[lang][1])+'</span>'));
  }else{att('search','placeholder',t('searchPlaceholder'));att('locate','title',t('locate'));assert.ok(h.includes('data-i18n="heroFirst">'+escape(t('heroFirst'))+'</span>'));assert.ok(h.includes('data-i18n="heroLast">'+escape(t('heroLast'))+'</span>'));}
 }
});
