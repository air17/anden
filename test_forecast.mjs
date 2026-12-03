import test from 'node:test';
import assert from 'node:assert/strict';
import {forecastHint,groupArrivals} from './public/utils.mjs';
test('hint uses provider generation time, not fetch time',()=>{assert.match(forecastHint({generatedAt:'2026-12-01T22:17:58Z'}),/23:17:58/);assert.match(forecastHint({}),/не указано/);assert.match(forecastHint({generatedAt:'bad'}),/не указано/)});
test('legacy second prediction grouped, missing second stays absent',()=>{const r=groupArrivals([{line:'3',destination:'Moncloa',minutes:2,label:'1st train: 2 min'},{line:'3',destination:'Moncloa',minutes:7,label:'2nd train: 7 min'}]);assert.equal(r.length,1);assert.equal(r[0].nextMinutes,7);assert.equal(groupArrivals([{line:'3',destination:'El Casar',minutes:3,nextMinutes:null}])[0].nextMinutes,null)});
test('a numeric second prediction fills a missing first without duplication',()=>{
 const records=[
  {line:'3',destination:'A',minutes:null,nextMinutes:5},
  {line:'3',destination:'B',label:'1st train'},
  {line:'3',destination:'B',minutes:0,label:'2nd train'},
  {line:'3',destination:'C',minutes:0,nextMinutes:7},
  {line:'3',destination:'D',minutes:null,nextMinutes:null},
  {line:'3',destination:'E',minutes:null,nextMinutes:'5'},
 ];
 assert.deepEqual(groupArrivals(records).map(a=>[a.minutes,a.nextMinutes]),[
  [5,null],[0,null],[0,7],[null,null],[null,'5'],
 ]);
 assert.equal(records[0].minutes,null);
 assert.equal(records[0].nextMinutes,5);
});
