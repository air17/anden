import test from 'node:test';
import assert from 'node:assert/strict';
import {filterBoard} from './public/board-filters.mjs';
const now=Date.parse('2026-07-12T10:00:00Z');
const train=(seconds,line='C5')=>({line,destination:line,departureAt:new Date(now+seconds*1000).toISOString(),realtime:true});
test('Cercanías shows later trains only if no near trains remain on selected lines',()=>{
 const rows=[train(120),train(2100,'C4'),train(2400,'C4')];
 assert.deepEqual(filterBoard(rows,'renfe',null,now).map(a=>a.line),['C5']);
 const later=filterBoard(rows,'renfe',['C4'],now);
 assert.equal(later.length,1);assert.equal(later[0].minutes,35);assert.equal(later[0].nextMinutes,40);
 assert.equal(filterBoard(rows,'renfe',null,now+180000)[0].line,'C4');
 assert.deepEqual(filterBoard([train(-1),{...train(2000),departureAt:'invalid'}],'renfe',null,now),[]);
});
test('Cercanías fallback cannot be entirely hidden by timetable decluttering',()=>{
 const rows=['C1','C2','C3','C4'].map(line=>({...train(2400,line),realtime:false}));
 assert.equal(filterBoard(rows,'renfe',null,now).length,4);
 assert.deepEqual(filterBoard(rows,'renfe',[],now),[]);
});
