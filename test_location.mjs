import test from 'node:test';
import assert from 'node:assert/strict';
import {nearestStation} from './public/utils.mjs';
const stations=[{id:'a',name:'Almendrales',lat:40.38423149,lon:-3.69814468},{id:'s',name:'Sol',lat:40.4169,lon:-3.7035}];
test('nearest station by actual geographic distance',()=>{assert.equal(nearestStation(stations,40.3842,-3.6981).station.id,'a');assert.equal(nearestStation(stations,40.4169,-3.7035).station.id,'s');assert.ok(nearestStation(stations,40.3842,-3.6981).distance<10)});
test('ignores absent or invalid coordinates',()=>{assert.equal(nearestStation([{id:'bad'},{lat:null,lon:null},{lat:999,lon:0},...stations],40.3842,-3.6981).station.id,'a');assert.equal(nearestStation([],40,-3),null);assert.equal(nearestStation(stations,NaN,-3),null);assert.equal(nearestStation(stations,91,-3),null)});
