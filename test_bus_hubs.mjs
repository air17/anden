import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {parseStops,fold,searchStops,initialStop,nearby,liveCode,distance} from './public/bus/model.mjs';
import {hubDefinitions,buildHubs,collapseNearby,collectHub,combineHub,directionalUnits,bearingDifference,compatibleHeading} from './public/bus/hubs.mjs';
const catalog=JSON.parse(gunzipSync(readFileSync('data/bus-catalogue.json.gz')));
const physical=parseStops(catalog),{groups,owners,display,areas,retiredHubs}=buildHubs(physical,fold);
test('curated hubs all match real catalogue, unique codes and distinct physical locations',()=>{
 assert.deepEqual(groups.filter(g=>!g.directional).map(g=>g.id),['hub-atocha']);
 assert.equal(retiredHubs.size,23);
 assert.ok(groups.some(g=>g.directional));
 assert.equal(owners.size,groups.reduce((n,g)=>n+g.points.length,0));
 for(const g of groups){
  assert.ok(g.points.length<=10&&g.members.length<=10);
  assert.ok(g.points.every(s=>s.routes.length&&s.code&&owners.get(s.id)===g));
  if(g.directional){
   assert.ok(g.points.every(a=>g.points.every(b=>distance(a.lat,a.lon,b.lat,b.lon)<=(areas.get(a.id)?.some(area=>areas.get(b.id)?.includes(area))?25:20))));
   if(g.bearing!==null)assert.ok(g.points.every(a=>!Number.isFinite(a.bearing)||g.points.every(b=>!Number.isFinite(b.bearing)||bearingDifference(a.bearing,b.bearing)<=60)));
   assert.ok(g.points.every(a=>Number.isFinite(a.bearing)||g.points.some(b=>a.network!==b.network&&Number(a.code)===Number(b.code))));
  }
  assert.equal(new Set(g.members.map(liveCode)).size,g.members.length);
  assert.ok(g.members.every(a=>g.members.every(b=>distance(a.lat,a.lon,b.lat,b.lon)<350)));
  assert.equal(display.filter(s=>s.id===g.id).length,1);
 }
 assert.equal(display.length,physical.length-owners.size+groups.length);
 assert.ok(!owners.has('6_785'));
 assert.deepEqual(groups.find(s=>s.id==='hub-atocha').points.map(s=>s.id),['6_6115','8_5708','8_5707','6_6114','6_6117','6_6113','8_5706','6_6112','8_5705','6_6118']);
 assert.ok(!groups.some(s=>s.id==='hub-pavones'||s.id==='hub-hospital-12-octubre'));
 const hospital=owners.get('6_6130');assert.deepEqual(hospital.points.map(s=>s.id),['6_6130','6_767','8_1132']);
 assert.notEqual(owners.get('6_783'),hospital);assert.notEqual(owners.get('8_5380'),hospital);
 const north=owners.get('6_783');assert.equal(north,owners.get('8_5380'));assert.equal(north.bearing,346);
 assert.deepEqual(north.members.map(s=>liveCode(s)),['6_5380','8_5380']);
 assert.ok(retiredHubs.get('hub-hospital-12-octubre').includes(north));
 const legazpi=owners.get('6_3138');assert.equal(legazpi,owners.get('6_5599'));assert.equal(legazpi,owners.get('8_3201'));
 assert.deepEqual(legazpi.members.map(liveCode),['6_3644','6_3201','8_3201']);assert.equal(legazpi.bearing,110);
 const oppositePair=owners.get('6_1040');assert.equal(oppositePair,owners.get('8_2044'));assert.equal(oppositePair.bearing,null);
});
test('Atocha, exact boarding posts, former hub search and links, geolocation',()=>{
 const stops=[...groups,...physical];
 const g=groups.find(s=>s.id==='hub-atocha');
 assert.equal(searchStops(stops,'Estación de Atocha')[0],g);
 assert.ok(searchStops(stops,'3031').some(s=>s.id==='6_5392'));
 assert.ok(searchStops(stops,'3027').some(s=>s.id==='8_3027'));
 const hospital=owners.get('6_6130');
 assert.ok(searchStops(stops,'Hospital 12 de Octubre').includes(hospital));
 assert.ok(searchStops(stops,'Hospital 12 de Octubre').includes(owners.get('6_783')));
 assert.equal(searchStops(stops,'5380')[0],owners.get('6_783'));
 assert.equal(searchStops(stops,'3201')[0],owners.get('6_3138'));
 assert.ok(searchStops(stops,'5380').some(s=>s.id==='6_783'));
 assert.ok(searchStops(stops,'5380').some(s=>s.id==='8_5380'));
 assert.equal(searchStops(stops,'EMT 5380')[0].id,'6_783');
 assert.ok(!searchStops(stops,'5708').some(s=>s.id==='hub-atocha'));
 assert.equal(initialStop(stops,'hub-near-8_5380',null),owners.get('6_783'));
 assert.ok(!searchStops(stops,'Hospital 12 de Octubre').some(s=>s.id==='6_6130'));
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
 const g=groups.find(s=>s.id==='hub-atocha'),a=g.members[0],b=g.members.find(s=>s.network==='8');
 const iso=x=>new Date(100000+x).toISOString();
 const board=(at,source)=>({source,asOf:iso(0),arrivals:[{line:'20',destination:'Fixture',at:iso(at),vehicle:true}]});
 const r=combineHub(g,[{stop:a,board:board(2000,'ok')},{stop:b,board:board(1000,'crtm')}],g.members.length);
 assert.equal(r.received,2);assert.equal(r.total,10);assert.equal(r.arrivals[0].realtime,true);assert.equal(r.arrivals[1].realtime,true);
 assert.equal(r.arrivals[0].postId,b.id);assert.equal(r.arrivals[0].postNetwork,'8');assert.equal(r.arrivals[1].postCode,a.code);
 assert.equal(combineHub(g,[{stop:a,board:board(2000,'crtm')}],1).arrivals[0].realtime,false);
 assert.equal(combineHub(g,[{stop:b,board:board(2000,undefined)}],1).arrivals[0].realtime,true);
});
test('hub refresh enables when the earliest member cache expires',()=>{
 const g=groups.find(s=>s.id==='hub-atocha');
 const boards=g.members.map((stop,i)=>({stop,board:{asOf:new Date(1000).toISOString(),arrivals:[],refreshDeadline:5000+i*1000}}));
 assert.equal(combineHub(g,boards,g.members.length).refreshDeadline,5000);
 assert.equal(combineHub(g,boards.slice(1),g.members.length).refreshDeadline,0);
 boards[0].board.refreshDeadline=0;
 assert.equal(combineHub(g,boards,g.members.length).refreshDeadline,0);
});
test('hub fanout is bounded and returns successful boards even if others fail',async()=>{
 const g=groups.find(s=>s.id==='hub-atocha'),signal=new AbortController().signal;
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
 const g=groups.find(s=>s.id==='hub-atocha'),ac=new AbortController();
 let calls=0,progress=0;
 const r=await collectHub(g,async stop=>{calls++;if(calls===2)ac.abort();await new Promise(r=>setTimeout(r,1));return {stop:liveCode(stop),asOf:new Date().toISOString(),arrivals:[]};},ac.signal,()=>progress++);
 assert.ok(calls<=3);assert.equal(progress,0);assert.equal(r.received,0);
});

test('same-heading microgroups respect exact distance, angle, unknown bearings and do not chain',()=>{
 const y=40.4,m=x=>y+x/6371000*180/Math.PI;
 const fixture=(id,meters,bearing)=>({id,network:id[0],code:id.slice(2),name:'Fixture',key:'fixture',lat:m(meters),lon:-3.7,bearing,routes:[['1','D']]});
 const a=fixture('6_1',0,359),b=fixture('8_2',19.5,1),c=fixture('6_3',39.4,1);
 const unknown=fixture('6_4',0,null),opposite=fixture('6_5',1,180),wide=fixture('8_6',1,40);
 const units=directionalUnits([c,unknown,opposite,b,a,wide]);
 const u=units.find(g=>g.includes(a));
 assert.deepEqual(u.map(x=>x.id),['6_1','8_2']);
 assert.ok(!u.includes(c)&&!u.includes(unknown)&&!u.includes(opposite)&&!u.includes(wide));
 assert.equal(bearingDifference(359,1),2);
 assert.equal(directionalUnits([a,fixture('8_9',20.01,0)]).length,2);
 assert.equal(directionalUnits([a,fixture('8_9',19.99,29)]).length,1);
 assert.equal(directionalUnits([a,fixture('8_9',19.99,30)]).length,2);
 const {groups:small}=buildHubs([a,b,c,unknown,opposite,wide],fold,[]);
 assert.equal(small.length,1);assert.equal(small[0].directional,true);assert.ok(bearingDifference(small[0].bearing,0)<=1);
});

test('former hub radius allows 25m only within the same footprint and does not chain',()=>{
 const y=40.4,m=x=>y+x/6371000*180/Math.PI;
 const p=(id,meters,bearing=5)=>({id,network:id[0],code:id.slice(2),name:'Fixture',key:'fixture',lat:m(meters),lon:-3.7,bearing,routes:[['1','D']]});
 const a=p('6_1',0),b=p('8_2',24.99),c=p('8_3',49.5),opp=p('6_4',5,180);
 const areas=new Map([[a.id,['old']],[b.id,['old']],[c.id,['old']],[opp.id,['old']]]);
 assert.equal(directionalUnits([a,b],areas).length,1);
 assert.equal(directionalUnits([a,p(b.id,25.01)],areas).length,2);
 assert.equal(directionalUnits([a,b],new Map([[a.id,['old']],[b.id,['other']]])).length,2);
 assert.equal(directionalUnits([a,b],new Map([[a.id,['old']]])).length,2);
 assert.deepEqual(directionalUnits([a,b,c,opp],areas).find(u=>u.includes(a)),[a,b]);
});

test('nearby equal printed numbers ignore headings; unrelated groups need directional agreement',()=>{
 const y=40.4,m=x=>y+x/6371000*180/Math.PI;
 const p=(id,meters,bearing,code='5380')=>({id,network:id[0],code,name:'Fixture',key:'fixture',lat:m(meters),lon:-3.7,bearing,routes:[['1','D']]});
 const a=p('6_9',0,346),b=p('8_12',3.4,null),other=p('6_1',1,346,'22');
 const group=buildHubs([a,b,other],fold,[]).groups[0];
 assert.deepEqual(group.members.map(s=>s.id),['6_1','6_9','8_12']);assert.equal(group.bearing,346);
 assert.equal(directionalUnits([a,p(b.id,20.01,null)],new Map(),true).length,2);
 const former=new Map([[a.id,['old']],[b.id,['old']]]);
 assert.equal(directionalUnits([a,p(b.id,24.99,null)],former,true).length,1);
 assert.equal(directionalUnits([a,p(b.id,25.01,null)],former,true).length,2);
 assert.equal(directionalUnits([a,p(b.id,3.4,166)],former,true).length,1);
 const conflicting=buildHubs([a,p(b.id,3.4,166),other],fold,[]).groups[0];
 assert.equal(conflicting.members.length,2);assert.equal(conflicting.bearing,null);
 assert.equal(directionalUnits([a,p(b.id,3.4,17)],former,true).length,1);
 assert.equal(directionalUnits([a,p(b.id,3.4,null,'999')],former,true).length,2);
 assert.equal(directionalUnits([a,p('6_12',3.4,null)],former,true).length,2);
 const unknown=buildHubs([p(a.id,0,null,'05380'),b],fold,[]).groups[0];
 assert.equal(unknown.bearing,null);assert.equal(unknown.members.length,2);
});
