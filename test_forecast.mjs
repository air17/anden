import test from 'node:test';
import assert from 'node:assert/strict';
import {forecastHint,groupArrivals,displayArrivals} from './public/utils.mjs';
test('board clock ages both trains after 90s; absolute arrivals tick without rounding early',()=>{
 const t=Date.parse('2026-07-12T10:00:00Z'),at=s=>new Date(t+s*1000).toISOString();
 const a={minutes:2,nextMinutes:5,boardUpdatedAt:at(0)};
 const times=(r,s)=>displayArrivals([r],t+s*1000).map(x=>[x.minutes,x.nextMinutes]);
 assert.deepEqual(times(a,90),[[2,5]]);assert.deepEqual(times(a,91),[[1,4]]);
 const b={minutes:2,nextMinutes:4,arrivalAt:at(123),nextArrivalAt:at(260)};
 assert.deepEqual(times(b,5),[[1,4]]);assert.deepEqual(times(b,123),[[0,2]]);
 assert.deepEqual(times(b,124),[[2,null]]);assert.deepEqual(times(b,261),[[null,null]]);
 assert.deepEqual(times(b,5),[[1,4]]);
});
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
