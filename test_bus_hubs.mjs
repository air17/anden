import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {parseStops,fold,searchStops,initialStop,nearby,liveCode,distance} from './public/bus/model.mjs';
import {hubDefinitions,buildHubs,collapseNearby,collectHub,combineHub,directionalUnits,bearingDifference} from './public/bus/hubs.mjs';
const catalog=JSON.parse(gunzipSync(readFileSync('data/bus-catalogue.json.gz')));
const physical=parseStops(catalog),{groups,owners,display}=buildHubs(physical,fold);
test('curated hubs all match real catalogue, unique codes and distinct physical locations',()=>{
 assert.equal(groups.filter(g=>!g.directional).length,24);
 assert.ok(groups.some(g=>g.directional));
 assert.equal(owners.size,groups.reduce((n,g)=>n+g.points.length,0));
 for(const g of groups){
  assert.ok(g.points.length<=10&&g.members.length<=10);
  assert.ok(g.points.every(s=>s.routes.length&&s.code&&owners.get(s.id)===g));
  if(g.directional)assert.ok(g.points.every(a=>g.points.every(b=>distance(a.lat,a.lon,b.lat,b.lon)<=10&&bearingDifference(a.bearing,b.bearing)<=30)));
  assert.equal(new Set(g.members.map(liveCode)).size,g.members.length);
  assert.ok(g.members.every(a=>g.members.every(b=>distance(a.lat,a.lon,b.lat,b.lon)<350)));
  assert.equal(display.filter(s=>s.id===g.id).length,1);
 }
 assert.equal(display.length,physical.length-owners.size+groups.length);
 assert.ok(!owners.has('6_785'));
 assert.equal(groups.find(s=>s.id==='hub-pavones').members.length,10);
 assert.notEqual(owners.get('8_50070')?.id,'hub-pavones');
 assert.equal(groups.find(s=>s.id==='hub-hospital-12-octubre').members.length,8);
});
test('hub names, numeric exact boarding posts, mixed network, deep links, and geolocation',()=>{
 const stops=[...groups,...physical];
 const g=groups.find(s=>s.id==='hub-pavones');
 assert.equal(searchStops(stops,'Pavones')[0],g);
 assert.equal(searchStops(stops,'EMT Pavones')[0],g);
 assert.equal(searchStops(stops,'interurbanos Pavones')[0],g);
 assert.ok(searchStops(stops,'3031').some(s=>s.id==='6_5392'));
 assert.ok(searchStops(stops,'3027').some(s=>s.id==='8_3027'));
 assert.ok(!searchStops(stops,'Pavones').some(s=>s.id==='6_5392'));
 assert.equal(initialStop(stops,g.id,null),g);
 assert.equal(initialStop(stops,'6_5392',null).id,'6_5392');
 const nearest=g.members[0],rank=collapseNearby(nearby(physical,nearest.lat,nearest.lon),owners);
 assert.equal(rank[0].stop,g);assert.equal(rank[0].meters,0);assert.equal(rank.filter(x=>x.stop===g).length,1);
});
test('stale or absent members never create a bogus hub',()=>{
 const fixture=parseStops({version:1,stops:[['6_1','1','A',40.4,-3.7,0,[['1','B']]]]});
 assert.equal(buildHubs(fixture,fold,[['x','X',[],['6_1','6_2']]]).groups.length,0);
 assert.equal(fixture[0].hubId,undefined);
});
test('combined rows preserve exact posts and network, time ordering and partial coverage',()=>{
 const g=groups.find(s=>s.id==='hub-pavones'),a=g.members[0],b=g.members.find(s=>s.network==='8');
 const iso=x=>new Date(100000+x).toISOString();
 const board=(at,source)=>({source,asOf:iso(0),arrivals:[{line:'20',destination:'Fixture',at:iso(at),vehicle:true}]});
 const r=combineHub(g,[{stop:a,board:board(2000,'ok')},{stop:b,board:board(1000,'crtm')}],g.members.length);
 assert.equal(r.received,2);assert.equal(r.total,10);assert.equal(r.arrivals[0].realtime,false);assert.equal(r.arrivals[1].realtime,true);
 assert.equal(r.arrivals[0].postId,b.id);assert.equal(r.arrivals[0].postNetwork,'8');assert.equal(r.arrivals[1].postCode,a.code);
 assert.equal(combineHub(g,[{stop:a,board:board(2000,'crtm')}],1).arrivals[0].realtime,false);
});
test('hub fanout is bounded and returns successful boards even if others fail',async()=>{
 const g=groups.find(s=>s.id==='hub-pavones'),signal=new AbortController().signal;
 let inFlight=0,peak=0,calls=0;const progress=[];
 const board=await collectHub(g,async stop=>{
  calls++;inFlight++;peak=Math.max(peak,inFlight);
  await new Promise(r=>setTimeout(r,2));inFlight--;
  if(stop===g.members[1])throw Error('offline');
  return {stop:liveCode(stop),source:'crtm',asOf:new Date().toISOString(),arrivals:[]};
 },signal,b=>progress.push(b.finished));
 assert.equal(calls,g.members.length);assert.equal(peak,3);assert.equal(board.received,g.members.length-1);assert.equal(board.finished,g.members.length);
 assert.deepEqual(progress,Array.from({length:g.members.length},(_,i)=>i+1));
});
test('cancellation stops new post requests and progress',async()=>{
 const g=groups.find(s=>s.id==='hub-pavones'),ac=new AbortController();
 let calls=0,progress=0;
 const r=await collectHub(g,async stop=>{calls++;if(calls===2)ac.abort();await new Promise(r=>setTimeout(r,1));return {stop:liveCode(stop),asOf:new Date().toISOString(),arrivals:[]};},ac.signal,()=>progress++);
 assert.ok(calls<=3);assert.equal(progress,0);assert.equal(r.received,0);
});

test('same-heading microgroups respect exact distance, angle, unknown bearings and do not chain',()=>{
 const y=40.4,m=x=>y+x/6371000*180/Math.PI;
 const fixture=(id,meters,bearing)=>({id,network:id[0],code:id.slice(2),name:'Fixture',key:'fixture',lat:m(meters),lon:-3.7,bearing,routes:[['1','D']]});
 const a=fixture('6_1',0,359),b=fixture('8_2',9.5,1),c=fixture('6_3',19.4,1);
 const unknown=fixture('6_4',0,null),opposite=fixture('6_5',1,180),wide=fixture('8_6',1,40);
 const units=directionalUnits([c,unknown,opposite,b,a,wide]);
 const u=units.find(g=>g.includes(a));
 assert.deepEqual(u.map(x=>x.id),['6_1','8_2']);
 assert.ok(!u.includes(c)&&!u.includes(unknown)&&!u.includes(opposite)&&!u.includes(wide));
 assert.equal(bearingDifference(359,1),2);
 assert.equal(directionalUnits([a,fixture('8_9',10.01,0)]).length,2);
 assert.equal(directionalUnits([a,fixture('8_9',9.99,29)]).length,1);
 assert.equal(directionalUnits([a,fixture('8_9',9.99,30)]).length,2);
 const {groups:small}=buildHubs([a,b,c,unknown,opposite,wide],fold,[]);
 assert.equal(small.length,1);assert.equal(small[0].directional,true);assert.ok(bearingDifference(small[0].bearing,0)<=1);
});
