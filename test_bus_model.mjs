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
