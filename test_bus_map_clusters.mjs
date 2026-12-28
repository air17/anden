import test from 'node:test';
import assert from 'node:assert/strict';
import {stopClusterGrid,stopMarkerSize} from './public/bus/map.mjs';

test('overview groups stops much more strongly and street-level cells are unchanged',()=>{
 assert.equal(stopClusterGrid(12),79);
 assert.equal(stopClusterGrid(13),61);
 assert.equal(stopClusterGrid(14),43);
 assert.equal(stopClusterGrid(14.75),39);
 assert.equal(stopClusterGrid(15),25);
 assert.equal(stopClusterGrid(16),25);
 assert.equal(stopClusterGrid(17),17);
 assert.equal(stopClusterGrid(19),17);
 for(let z=6;z<15;z+=.25)assert.ok(stopClusterGrid(z)>=stopClusterGrid(z+.25));
 assert.equal(stopClusterGrid(6),110);
});
test('overview cluster circles are compact without shrinking selected or street-level markers',()=>{
 assert.equal(stopMarkerSize(10,1000),34);
 assert.equal(stopMarkerSize(12,100),34);
 assert.equal(stopMarkerSize(14,100),38);
 assert.equal(stopMarkerSize(16,100),39);
 assert.equal(stopMarkerSize(17,1000),43);
 assert.equal(stopMarkerSize(8,1,true),29);
 assert.equal(stopMarkerSize(12,1),22);
 assert.equal(stopMarkerSize(16,2),29);
});
