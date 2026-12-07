import test from 'node:test';
import assert from 'node:assert/strict';
import {filterBoard} from './public/board-filters.mjs';
const now=Date.parse('2026-07-12T10:00:00Z');
const train=(seconds,line='C5')=>({line,destination:line,departureAt:new Date(now+seconds*1000).toISOString(),realtime:true});
test('a 5-minute train never hides another direction 40 minutes away',()=>{
 const rows=[train(300),train(2400,'C4'),train(3000,'C4')];
 const result=filterBoard(rows,'renfe',null,now);
 assert.deepEqual(result.map(a=>a.line),['C5','C4']);
 assert.equal(result[1].minutes,40);assert.equal(result[1].nextMinutes,null);
 assert.equal(filterBoard(rows,'renfe',['C4'],now)[0].minutes,40);
 assert.equal(filterBoard(rows,'renfe',null,now+300001)[0].line,'C4');
 assert.deepEqual(filterBoard([train(-1),{...train(2000),departureAt:'invalid'}],'renfe',null,now),[]);
});
test('a following train enters the horizon on ticks without mutating the source',()=>{
 const rows=[train(2400),train(2700)],saved=structuredClone(rows);
 assert.equal(filterBoard(rows,'renfe',null,now)[0].nextMinutes,null);
 assert.equal(filterBoard(rows,'renfe',null,now+900000)[0].nextMinutes,30);
 assert.deepEqual(rows,saved);
});
