import test from 'node:test';
import assert from 'node:assert/strict';
import {assessPosition} from './public/location-utils.mjs';
const stations=[{id:'a',lat:40,lon:-3.7},{id:'b',lat:40.01,lon:-3.7}];
test('near station is unambiguous only when distance gap exceeds twice accuracy',()=>{
 const coords={latitude:40.01,longitude:-3.7,accuracy:10};
 assert.equal(assessPosition(stations,coords).confident,true);
 assert.equal(assessPosition(stations,{...coords,accuracy:1000}).confident,false);
 assert.equal(assessPosition(stations,{...coords,accuracy:undefined}).confident,false);
 assert.equal(assessPosition(stations,{...coords,accuracy:-1}).confident,false);
 assert.equal(assessPosition(stations,{...coords,latitude:NaN}).nearest,null);
 assert.equal(assessPosition([],coords).confident,false);
});
test('nearly equidistant stations require refinement even with small uncertainty',()=>{
 assert.equal(assessPosition(stations,{latitude:40.005,longitude:-3.7,accuracy:10}).confident,false);
});
