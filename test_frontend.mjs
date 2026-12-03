import test from 'node:test';
import assert from 'node:assert/strict';
import {normalize, filterStations, isStale, timeLabel} from './public/utils.mjs';
test('search ignores accents and case',()=>assert.equal(normalize('ÓPERA'),'opera'));
test('station search matches name and line',()=>{const s=[{name:'Almendrales',lines:['3']},{name:'Ópera',lines:['2','5','R']}];assert.equal(filterStations(s,'opera')[0].name,'Ópera');assert.equal(filterStations(s,'3')[0].name,'Almendrales');assert.equal(filterStations(s,'xxxx').length,0)});
test('old or invalid snapshots are stale',()=>{assert.equal(isStale('invalid'),true);assert.equal(isStale(new Date().toISOString()),false);assert.equal(isStale('2020-01-01T00:00:00Z'),true)});
test('arrival time never invents missing data',()=>{assert.equal(timeLabel(null),'Нет прогноза');assert.equal(timeLabel(0),'Прибывает');assert.equal(timeLabel(5),'5')});
