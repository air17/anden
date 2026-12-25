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

test('proposes every station less than 100 metres farther than the closest, not a 100 metre radius',()=>{
 const at=m=>40+m/6371000*180/Math.PI;
 const list=[{id:'a',lat:at(300),lon:-3.7},{id:'b',lat:at(399.9),lon:-3.7},{id:'c',lat:at(400.1),lon:-3.7},{id:'d',lat:at(320),lon:-3.7}];
 const pos={latitude:40,longitude:-3.7,accuracy:10};
 const a=assessPosition(list,pos);
 assert.deepEqual(a.choices.map(x=>x.station.id),['a','d','b']);
 assert.equal(a.choiceReady,true);
 assert.equal(assessPosition(list,{...pos,accuracy:250}).choiceReady,false);
 assert.equal(assessPosition(list,{...pos,accuracy:250}).choices.length,3);
 assert.equal(assessPosition([list[0],list[2]],pos).choices.length,1);
});
test('exact ties and invalid stations do not prevent asking for a choice',()=>{
 const a=assessPosition([{id:'bad',lat:null,lon:null},{id:'a',lat:40,lon:-3.7},{id:'b',lat:40,lon:-3.7}],{latitude:40,longitude:-3.7,accuracy:8});
 assert.equal(a.confident,false);assert.equal(a.choiceReady,true);assert.equal(a.choices.length,2);
});
