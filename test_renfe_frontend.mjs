import test from 'node:test';
import assert from 'node:assert/strict';
import {displayRenfeArrivals,isRenfeSourceStale,departureClock} from './public/renfe-utils.mjs';
const now=Date.parse('2026-07-12T10:00:00Z');
const departure=(seconds,extra={})=>({line:'C5',destination:'Humanes',platform:null,departureAt:new Date(now+seconds*1000).toISOString(),generatedAt:'2026-07-12T09:50:00Z',minutes:999,realtime:true,...extra});
test('absolute countdown ignores source age and backend minutes without modifying snapshots',()=>{
 const input=[departure(120),departure(360)],copy=structuredClone(input);
 assert.equal(displayRenfeArrivals(input,now)[0].minutes,2);
 assert.equal(displayRenfeArrivals(input,now+60000)[0].minutes,1);
 assert.equal(displayRenfeArrivals(input,now+120000)[0].minutes,0);
 assert.deepEqual(input,copy);
});
test('sorts first two departures and promotes third as earlier ones expire',()=>{
 const input=[departure(600,{tripId:'third'}),departure(-1),departure(120,{tripId:'first'}),departure(300,{tripId:'second',realtime:false})];
 const first=displayRenfeArrivals(input,now)[0];
 assert.equal(first.tripId,'first');assert.equal(first.nextMinutes,5);assert.equal(first.nextArrival.realtime,false);
 const later=displayRenfeArrivals(input,now+120001)[0];
 assert.equal(later.tripId,'second');assert.equal(later.minutes,3);assert.equal(later.nextArrival.tripId,'third');
 assert.deepEqual(displayRenfeArrivals(input,now+600001),[]);
});
test('groups line and destination across platforms without losing individual track data',()=>{
 const input=[departure(120),departure(130,{platform:'1'}),departure(140,{platform:'2'}),departure(150,{destination:'Fuenlabrada'}),departure(160,{line:'C4'}),departure(180,{platform:null})];
 const saved=structuredClone(input),rows=displayRenfeArrivals(input,now);assert.equal(rows.length,3);
 assert.equal(rows[0].platform,null);assert.equal(rows[0].nextArrival.platform,'1');
 const promoted=displayRenfeArrivals(input,now+130001)[0];
 assert.equal(promoted.platform,'2');assert.equal(promoted.nextArrival.platform,null);
 assert.deepEqual(input,saved);
});
test('rejects invalid timestamps and does not invent an estimate',()=>{
 assert.deepEqual(displayRenfeArrivals([departure(0,{departureAt:null}),departure(0,{departureAt:'bad'})],now),[]);
});
test('feed source freshness is five minutes inclusive, never fetch timestamp',()=>{
 assert.equal(isRenfeSourceStale(new Date(now-300000).toISOString(),now),false);
 assert.equal(isRenfeSourceStale(new Date(now-300001).toISOString(),now),true);
 assert.equal(isRenfeSourceStale(null,now),true);
});
test('departure clock is in operator timezone across DST and midnight',()=>{
 assert.equal(departureClock('2026-07-12T23:10:00Z','en'),'01:10');
 assert.equal(departureClock('2026-12-01T23:10:00Z','en'),'00:10');
 assert.equal(departureClock('bad'),null);
});
