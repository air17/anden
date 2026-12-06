import test from 'node:test';
import assert from 'node:assert/strict';
import {filterBoard} from './public/board-filters.mjs';
const now=Date.parse('2026-07-12T10:00:00Z');
const departure=(seconds,line='C5')=>({line,destination:line,departureAt:new Date(now+seconds*1000).toISOString(),realtime:true});
test('Cercanías horizon is inclusive at 30 min and excludes 30 min plus 1ms including second trains',()=>{
 const rows=[departure(120),departure(1800),departure(1800.001),departure(1810,'C4')];
 const result=filterBoard(rows,'renfe',null,now);
 assert.equal(result.length,1);assert.equal(result[0].minutes,2);assert.equal(result[0].nextMinutes,30);
 assert.deepEqual(filterBoard(rows,'renfe',[],now),[]);
 assert.equal(filterBoard(rows,'renfe',['C4'],now)[0].minutes,31);
});
test('line selection is independent of case and never mutates source',()=>{
 const rows=[departure(120,'C4a'),departure(150,'C5')],saved=structuredClone(rows);
 assert.equal(filterBoard(rows,'renfe',['c4A'],now)[0].line,'C4a');
 assert.equal(filterBoard(rows,'renfe',null,now).length,2);
 assert.deepEqual(rows,saved);
});
test('Metro retains every selected direction and following train regardless of minutes',()=>{
 const rows=[{line:'3',minutes:30,nextMinutes:31},{line:'5',minutes:31},{line:'2',minutes:null}];
 const result=filterBoard(rows,'metro',null,now);
 assert.equal(result.length,3);assert.equal(result[0].nextMinutes,31);
 assert.equal(filterBoard(rows,'metro',['5'],now)[0].minutes,31);
 assert.equal(filterBoard(rows,'metro',['2'],now)[0].minutes,null);
});
test('with >3 groups hide timetable-only directions except strictly less than five minutes',()=>{
 const scheduled=(seconds,line)=>({...departure(seconds,line),realtime:false});
 const rows=[departure(600,'C1'),scheduled(299.999,'C2'),scheduled(300,'C3'),scheduled(900,'C4')];
 assert.deepEqual(filterBoard(rows,'renfe',null,now).map(a=>a.line),['C2','C1']);
 // At exactly three groups, even timetable-only departures remain visible.
 assert.equal(filterBoard(rows.slice(0,3),'renfe',null,now).length,3);
 // Count after the selected-line and half-hour filters, not across the whole station.
 assert.equal(filterBoard(rows,'renfe',['C1','C3','C4'],now).length,3);
 assert.equal(filterBoard([...rows.slice(0,3),scheduled(1801,'C4')],'renfe',null,now).length,3);
});
test('a later live departure prevents treating its whole direction as timetable-only',()=>{
 const rows=[{...departure(600,'C1'),realtime:false},{...departure(660,'C1'),realtime:false},departure(700,'C1'),
  departure(300,'C2'),departure(400,'C3'),departure(500,'C4')];
 const saved=structuredClone(rows);
 assert.equal(filterBoard(rows,'renfe',null,now).length,4);
 assert.deepEqual(rows,saved);
});
