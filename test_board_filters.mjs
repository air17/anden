import test from 'node:test';
import assert from 'node:assert/strict';
import {filterBoard,renfeBoardPage} from './public/board-filters.mjs';
const now=Date.parse('2026-07-12T10:00:00Z');
const departure=(seconds,line='C5')=>({line,destination:line,departureAt:new Date(now+seconds*1000).toISOString(),realtime:true});
test('Cercanías keeps every nearest train, caps only following at inclusive 30 min',()=>{
 const rows=[departure(120),departure(1800),departure(1800.001),departure(2400,'C4')];
 const result=filterBoard(rows,'renfe',null,now);
 assert.equal(result.length,2);assert.equal(result[0].minutes,2);assert.equal(result[0].nextMinutes,30);
 assert.equal(result[1].minutes,40);
 const later=filterBoard([departure(120),departure(1800.001)],'renfe',null,now);
 assert.equal(later[0].nextMinutes,null);assert.equal(later[0].nextArrival,null);
 assert.deepEqual(filterBoard(rows,'renfe',[],now),[]);
});
test('line selection is independent of case and never mutates source',()=>{
 const rows=[departure(120,'C4a'),departure(150,'C5')],saved=structuredClone(rows);
 assert.equal(filterBoard(rows,'renfe',['c4A'],now)[0].line,'C4a');
 assert.equal(filterBoard(rows,'renfe',null,now).length,2);
 assert.deepEqual(rows,saved);
});
test('Metro retains every selected direction and following train regardless of minutes',()=>{
 const rows=[{line:'3',minutes:30,nextMinutes:31},{line:'5',minutes:61},{line:'2',minutes:null}];
 const result=filterBoard(rows,'metro',null,now,new Date(now).toISOString());
 assert.equal(result.length,3);assert.equal(result[0].nextMinutes,31);
 assert.equal(filterBoard(rows,'metro',['5'],now,new Date(now).toISOString())[0].minutes,61);
 assert.equal(filterBoard(rows,'metro',['2'],now,new Date(now).toISOString())[0].minutes,null);
});
test('timetable-only directions remain available regardless of count and delay',()=>{
 const rows=Array.from({length:9},(_,i)=>({...departure(2400+i*60,'C'+i),realtime:false}));
 const groups=filterBoard(rows,'renfe',null,now);
 assert.equal(groups.length,9);assert.equal(groups[8].realtime,false);
 const page=renfeBoardPage(groups);
 assert.equal(page.visible.length,6);assert.equal(page.hiddenCount,3);assert.equal(page.nextHidden.minutes,46);
 assert.equal(renfeBoardPage(groups,true).visible.length,9);
 assert.equal(renfeBoardPage(groups.slice(0,6)).hiddenCount,0);
 assert.equal(renfeBoardPage([]).nextHidden,null);
});

test('An expired prediction cannot suppress a scheduled train on a different branch',()=>{
 const onLine=(line,mins)=>({...departure(mins*60,line),destination:'Sol'});
 const scheduled={...onLine('C4b',5),realtime:false};
 const live={...onLine('C4a',3),generatedAt:new Date(now-60_000).toISOString(),
  originalTime:{departureAt:new Date(now-60_000).toISOString(),generatedAt:null}};
 assert.deepEqual(filterBoard([live,scheduled],'renfe',null,now).map(row=>row.line),['C4a']);
 const expired={...live,generatedAt:new Date(now-180_000).toISOString()};
 assert.deepEqual(filterBoard([expired,scheduled],'renfe',null,now).map(row=>row.line),['C4b']);
});

test('only visible position-only trains can suppress scheduled sibling branches',()=>{
 const time=offset=>new Date(now+offset).toISOString();
 const scheduled={...departure(240,'C4b'),destination:'Sol',realtime:false};
 const live={...departure(180,'C4a'),destination:'Sol',positionOnly:true,delayed:true};
 const lines=(movement,selected=null)=>filterBoard([{...live,movement},scheduled],'renfe',selected,now).map(row=>row.line);
 const atStation={source:'coordinates',here:true,expiresAt:time(1000)};
 assert.deepEqual(lines(atStation),['C4a']);
 assert.deepEqual(lines(atStation,['C4b']),['C4b']);
 assert.deepEqual(lines({...atStation,expiresAt:time(0)}),['C4b']);
 assert.deepEqual(lines(null),['C4b']);
 assert.deepEqual(lines({...atStation,source:'unverified'}),['C4b']);
});

test('Metro hides expired cached cards, keeps a still-upcoming following train and never restarts estimates',()=>{
 const stamp=new Date(now).toISOString(), rows=[
  {line:'3',destination:'Moncloa',minutes:2,nextMinutes:5,boardUpdatedAt:stamp},
  {line:'3',destination:'El Casar',minutes:null,boardUpdatedAt:stamp},
 ];
 const saved=structuredClone(rows);
 assert.equal(filterBoard(rows,'metro',null,now,stamp).length,2);
 const later=filterBoard(rows,'metro',null,now+180000,stamp);
 assert.equal(later.length,1);assert.equal(later[0].minutes,2);assert.equal(later[0].nextMinutes,null);
 assert.deepEqual(filterBoard(rows,'metro',null,now+360000,stamp),[]);
 assert.deepEqual(filterBoard(rows,'metro',null,now+3*3600000,new Date(now+3*3600000).toISOString()),[]);
 assert.deepEqual(rows,saved);
});

test('Metro source time outranks fetch time; unknown generation falls back to original fetch, absolute backup expires',()=>{
 const stamp=new Date(now).toISOString();
 const fetched={line:'3',minutes:4};
 assert.equal(filterBoard([fetched],'metro',null,now+180000,stamp)[0].minutes,1);
 assert.deepEqual(filterBoard([fetched],'metro',null,now+300000,stamp),[]);
 assert.deepEqual(filterBoard([fetched],'metro',null,now),[]);
 const absolute={line:'3',minutes:2,arrivalAt:new Date(now+120000).toISOString(),registeredAt:stamp};
 assert.equal(filterBoard([absolute],'metro',null,now+60000,stamp)[0].minutes,1);
 assert.deepEqual(filterBoard([absolute],'metro',null,now+121000,stamp),[]);
 const long={line:'3',minutes:40,generatedAt:stamp};
 assert.equal(filterBoard([long],'metro',null,now+900000,stamp)[0].minutes,25);
 assert.deepEqual(filterBoard([long],'metro',null,now+900001,stamp),[]);
});
