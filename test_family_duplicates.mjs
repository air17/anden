import test from 'node:test';
import assert from 'node:assert/strict';
import {filterBoard} from './public/board-filters.mjs';
const now=Date.parse('2026-07-12T10:00:00Z');
const row=(line,seconds,realtime=false,destination='Chamartín')=>({line,destination,realtime,departureAt:new Date(now+seconds*1000).toISOString()});
const lines=(rows,selected=null,time=now)=>filterBoard(rows,'renfe',selected,time).map(a=>a.line);
test('estimated departures are neither suppressed nor used as live anchors',()=>{
 const estimate={...row('C4a',650),prediction:'estimated'};
 assert.deepEqual(lines([row('C4',600,true),estimate,row('C4b',940)]),['C4','C4a','C4b']);
});
test('hide timetable records on different branches within five actual minutes inclusive',()=>{
 for(const line of ['C4','C4a','C4b'])for(const other of ['C4','C4a','C4b'])if(line!==other){
  assert.deepEqual(lines([row(line,600,true),row(other,900)]),[line]);
  assert.deepEqual(lines([row(line,900,true),row(other,600)]),[line]);
 }
 assert.deepEqual(lines([row('C8a',600,true),row('C8b',660)]),['C8a']);
});
test('five minutes plus one millisecond remains, even if countdown rounds near boundary',()=>{
 assert.deepEqual(lines([row('C4',600,true),row('C4a',900.001)]),['C4','C4a']);
});
test('do not hide separate families, destinations, same branch or live trains',()=>{
 assert.equal(lines([row('C4',600,true),row('C8a',660)]).length,2);
 assert.equal(lines([row('C1',600,true),row('C10',660)]).length,2);
 assert.equal(lines([row('C4',600,true),row('C4a',660,false,'Parla')]).length,2);
 const same=filterBoard([row('C4a',600,true),row('C4a',660)],'renfe',null,now);
 assert.equal(same[0].nextMinutes,11);
 assert.equal(lines([row('C4',600,true),row('C4a',660,true)]).length,2);
 assert.equal(lines([row('C4',600),row('C4a',660)]).length,2);
});
test('filtering out live branch preserves the selected timetable branch',()=>{
 const rows=[row('C4',600,true),row('C4a',660)];
 assert.deepEqual(lines(rows,['C4a']),['C4a']);assert.deepEqual(lines(rows,[]),[]);
});
test('expired or invalid live rows cannot suppress upcoming timetable rows',()=>{
 assert.deepEqual(lines([row('C4',-1,true),row('C4a',60)]),['C4a']);
 assert.deepEqual(lines([{...row('C4',60,true),departureAt:'invalid'},row('C4a',60)]),['C4a']);
 const rows=[row('C4',60,true),row('C4a',120)];
 assert.deepEqual(lines(rows),['C4']);assert.deepEqual(lines(rows,null,now+60001),['C4a']);
});
test('suppress before grouping, retain later distinct branch departure, leave snapshots intact',()=>{
 const rows=[row('C4',600,true),row('C4a',660),row('C4a',1200)],saved=structuredClone(rows);
 const result=filterBoard(rows,'renfe',null,now);
 assert.equal(result.length,2);assert.equal(result[1].minutes,20);assert.deepEqual(rows,saved);
});
