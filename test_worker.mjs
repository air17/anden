import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('./public/sw.js',import.meta.url),'utf8');

function worker({status=503,saved=true,offline=false}={}){
 const matched=[];
 let handle;
 runInNewContext(source,{
  URL,Response,
  self:{location:{origin:'https://anden.test'},addEventListener:(type,fn)=>{if(type==='fetch')handle=fn;}},
  fetch:async()=>{if(offline)throw new TypeError('offline');return new Response('from network',{status});},
  caches:{match:async key=>{
   matched.push(key);
   if(saved&&typeof key==='string')return new Response('cached shell');
  }}
 });
 return {matched,request(path,mode='navigate'){
  let result;
  const request={url:new URL(path,'https://anden.test').href,method:'GET',mode};
  handle({request,respondWith:p=>{result=p;}});
  return result;
 }};
}

test('A 503 opening the Cercanías page falls back to its saved shell',async()=>{
 const app=worker();
 assert.equal(await (await app.request('/renfe/?from=home')).text(),'cached shell');
 assert.deepEqual(app.matched,['/renfe/']);
});

test('A 503 without a saved shell remains a 503; API requests are not intercepted',async()=>{
 const app=worker({saved:false});
 assert.equal((await app.request('/')).status,503);
 assert.equal(app.request('/api/arrivals?station=410'),undefined);
});

test('Navigation is still cached offline, and 404s do not get replaced',async()=>{
 assert.equal(await (await worker({offline:true}).request('/')).text(),'cached shell');
 assert.equal((await worker({status:404}).request('/')).status,404);
});

function pushWorker(openClients=[]){
 const handlers={},shown=[],opened=[];
 const scope={
  location:{origin:'https://anden.test'},
  registration:{showNotification:async(...args)=>{shown.push(args);}},
  clients:{matchAll:async()=>openClients,openWindow:async url=>{opened.push(url);}},
  addEventListener:(type,fn)=>{handlers[type]=fn;}
 };
 runInNewContext(source,{URL,self:scope});
 return {shown,opened,async fire(type,data){
  let pending;
  handlers[type]({...data,waitUntil:p=>{pending=p;}});
  await pending;
 }};
}

test('A genuine push renders a single system notification and opens its typed station',async()=>{
 const app=pushWorker();
 const msg={title:'Andén · C5',body:'Suspensión entre dos estaciones',tag:'anden-c5',network:'renfe',station:'35702'};
 await app.fire('push',{data:{json:()=>msg}});
 assert.equal(app.shown.length,1);
 const [title,options]=app.shown[0];
 assert.equal(title,msg.title); assert.equal(options.body,msg.body); assert.equal(options.tag,msg.tag);
 let closed=false;
 await app.fire('notificationclick',{notification:{data:options.data,close:()=>{closed=true;}}});
 assert.ok(closed); assert.deepEqual(app.opened,['https://anden.test/renfe/?station=35702']);
});

test('A notification cannot open an arbitrary URL or interrupt another active board',async()=>{
 let focused=0;
 const app=pushWorker([{url:'https://anden.test/admin/',focus:()=>{throw Error('wrong tab');}},
                       {url:'https://anden.test/',focus:()=>focused++}]);
 await app.fire('notificationclick',{notification:{data:{network:'metro',url:'https://not-anden.invalid',station:'bad id'},close(){}}});
 assert.equal(focused,1); assert.deepEqual(app.opened,[]);
 for(const data of [null,{json:()=>{throw Error('invalid');}},{json:()=>({network:'other',body:'foo'})}])
  await app.fire('push',{data});
 assert.deepEqual(app.shown,[]);
});

test('older host manifest cannot prefetch bus or rail maps on shell install',async()=>{
 const paths=['/','/renfe/','/assets/abc/bus/vendor/leaflet.js','/assets/def/bus/board.mjs','/bus/bus.css','/rail-map/metro-geometry.mjs','/assets/abc/rail-map/renfe-geometry.mjs','/assets/abc/app.mjs'];
 const historical=source.replace(/^const CACHE=.*?;const ASSETS=.*?;/,"const CACHE='fixture';const ASSETS="+JSON.stringify(paths)+";");
 let install,pending,received;runInNewContext(historical,{self:{addEventListener:(k,fn)=>{if(k==='install')install=fn;},skipWaiting:()=>{}},
  Request:class{constructor(path){this.path=path;}},caches:{open:async()=>({addAll:async requests=>{received=Array.from(requests,r=>r.path);}})}});
 install({waitUntil:p=>{pending=p;}});await pending;assert.deepEqual(received,['/','/renfe/','/assets/abc/app.mjs','/metro/']);
 assert.equal(worker().request('/bus/'),undefined);assert.equal(worker().request('/assets/abc/bus/board.mjs','cors'),undefined);
});

test('legacy host cache can open the Metro alias from its cached root',async()=>{
 let handle;const matched=[];
 runInNewContext(source,{URL,Response,self:{location:{origin:'https://anden.test'},addEventListener:(type,fn)=>{if(type==='fetch')handle=fn;}},
  fetch:async()=>{throw new TypeError('offline');},caches:{match:async key=>{matched.push(key);if(key==='/')return new Response('metro shell');}}});
 let response;handle({request:{url:'https://anden.test/metro/',method:'GET',mode:'navigate'},respondWith:p=>{response=p;}});
 assert.equal(await (await response).text(),'metro shell');assert.ok(matched.includes('/'));
});

test('localized rail navigation falls back to the correct localized shell',async()=>{
 const app=worker();assert.equal(await (await app.request('/fr/renfe/?station=35702')).text(),'cached shell');
 assert.deepEqual(app.matched,['/fr/renfe/']);
 assert.equal(app.request('/fr/bus/'),undefined);
});
