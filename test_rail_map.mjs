import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import metro from './public/rail-map/metro-geometry.mjs';
import renfe from './public/rail-map/renfe-geometry.mjs';
import {lineColor} from './public/line-colors.mjs';

test('geometry snapshots contain every supported board line, real curves and valid Madrid coordinates',()=>{
 for(const [net,geom,expected] of [['metro',metro,16],['renfe',renfe,13]]){
  const stations=JSON.parse(readFileSync('data/'+(net==='metro'?'stations':'renfe-stations')+'.json')).stations;
  assert.equal(Object.keys(geom.lines).length,expected);
  assert.deepEqual(new Set(Object.keys(geom.lines)),new Set(stations.flatMap(s=>s.lines.map(l=>l.toUpperCase()))));
  for(const [id,sections] of Object.entries(geom.lines)){
   assert.match(lineColor(id),/^#[0-9a-f]{6}$/i);assert.notEqual(lineColor(id),'#52636F');
   assert.ok(sections.length>0);
   assert.ok(sections.some(path=>path.length>=3),id+' has no geographic vertices');
   for(const path of sections){
    assert.ok(path.length>=2);
    for(const [lat,lon] of path)assert.ok(lat>39&&lat<42&&lon>-5.2&&lon<-2.7);
   }
  }
 }
});
test('C9 follows its mountain track and the two C8 branches remain distinct',()=>{
 const path=renfe.lines.C9[0];assert.ok(path.length>60);
 assert.notDeepEqual(renfe.lines.C8A,renfe.lines.C8B);
 assert.notDeepEqual(renfe.lines.C4A,renfe.lines.C4B);
});
