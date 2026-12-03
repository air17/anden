import test from 'node:test';
import assert from 'node:assert/strict';
import {displayArrivals} from './public/utils.mjs';
const generatedAt='2026-07-12T10:00:00Z';
const row={line:'3',destination:'Moncloa',platform:'1',minutes:4,nextMinutes:8,generatedAt};
const at=seconds=>Date.parse(generatedAt)+seconds*1000;
test('stale predictions subtract full minutes since generation, without mutating source',()=>{
 assert.equal(displayArrivals([row],at(90))[0].minutes,4);
 assert.equal(displayArrivals([row],at(91))[0].minutes,3);
 assert.equal(displayArrivals([row],at(179))[0].minutes,2);
 assert.equal(displayArrivals([row],at(240))[0].minutes,0);
 const expired=displayArrivals([row],at(300))[0];
 assert.equal(expired.minutes,3);assert.equal(expired.nextMinutes,null);
 assert.equal(displayArrivals([row],at(540))[0].minutes,null);
 assert.equal(row.minutes,4);assert.equal(row.nextMinutes,8);
});
test('zero expires, negatives disappear, and unknown timestamps never create a countdown',()=>{
 assert.equal(displayArrivals([{...row,minutes:0,nextMinutes:null}],at(91))[0].minutes,null);
 assert.equal(displayArrivals([{...row,minutes:2,nextMinutes:null}],at(179))[0].minutes,0);
 assert.equal(displayArrivals([{...row,minutes:2,nextMinutes:null}],at(180))[0].minutes,null);
 for(const stamp of [null,undefined,'bad'])assert.equal(displayArrivals([{...row,generatedAt:stamp}],at(1000))[0].minutes,4);
 assert.equal(displayArrivals([row],at(-60))[0].minutes,4);
});
test('platforms age independently and repeated display never subtracts twice',()=>{
 const rows=[row,{...row,platform:'2',generatedAt:'2026-07-12T10:02:50Z'}];
 assert.deepEqual(displayArrivals(rows,at(180)).map(a=>a.minutes),[1,4]);
 assert.deepEqual(displayArrivals(rows,at(180)).map(a=>a.minutes),[1,4]);
});
