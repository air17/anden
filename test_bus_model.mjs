import test from 'node:test';
import assert from 'node:assert/strict';
import {distance,nearby,topDirections} from './public/bus/model.mjs';
test('200 m measured from nearest stop, list sorted from user; tunnel limits and opposite networks',()=>{
 const y=40.4,north=m=>y+m/6371000*180/Math.PI;
 const list=[{id:'6_1',lat:north(100),lon:-3.7},{id:'8_2',lat:north(299.99),lon:-3.7},{id:'8_3',lat:north(300.01),lon:-3.7},{id:'6_4',lat:north(-101),lon:-3.7}];
 const got=nearby(list,y,-3.7);
 assert.deepEqual(got.map(x=>x.stop.id),['6_1','8_2']);
 assert.ok(Math.abs(got[1].meters-299.99)<.01);assert.ok(distance(list[0].lat,-3.7,list[2].lat,-3.7)>200);
 assert.equal(nearby([list[0],list[2]],y,-3.7).length,1);
});
test('up to three distinct actual heads ranked by distinct lines (not estimated frequency)',()=>{
 const s={routes:[['7','A'],['3','B'],['4','A'],['4','A'],['5',''],['6','D'],['8','C']]};
 assert.deepEqual(topDirections(s),[{dest:'A',lines:['4','7']},{dest:'B',lines:['3']},{dest:'C',lines:['8']}]);
 assert.deepEqual(topDirections({routes:[['1','']]}),[]);
});

import {initialStop,searchStops,parseStops} from './public/bus/model.mjs';
import {stateLabel,timely} from './public/bus/bikes.mjs';
test('valid deep link then saved ID then signed catalogue default; accent-insensitive network prefix',()=>{
 const s=parseStops({version:1,stops:[['6_785','5703','AV.CORDOBA Nº 19',40.384,-3.698,347,[]],['6_1','78','CÁNOVAS',40.42,-3.69,0,[]],['8_78','78','Cánovas',40.42,-3.69,0,[]]]});
 assert.equal(initialStop(s,'8_78','6_1').id,'8_78');assert.equal(initialStop(s,'invalid','6_1').id,'6_1');assert.equal(initialStop(s,'invalid','gone').id,'6_785');
 assert.deepEqual(searchStops(s,'EMT canovas').map(r=>r.id),['6_1']);assert.deepEqual(searchStops(s,'interurbanos 78').map(r=>r.id),['8_78']);
});
test('freshness and station state do not infer closure from zero docks',()=>{
 assert.equal(timely(2000,1950,2010),true);assert.equal(timely(1800,1950,2010),false);assert.equal(timely(2010,null,2010),false);assert.equal(timely(2010,1060,2010),false);
 assert.equal(stateLabel({installed:true,rent:true,returns:true,docks:0}),'open');assert.equal(stateLabel({installed:true,rent:false,returns:true}),'returnOnly');assert.equal(stateLabel({installed:true,rent:true,returns:false}),'rentOnly');
 assert.equal(stateLabel({installed:false,rent:true,returns:true}),'closed');assert.equal(stateLabel({installed:true,rent:null,returns:true}),'unknown');
});
