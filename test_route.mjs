import test from 'node:test';
import assert from 'node:assert/strict';
import {metroRoute} from './public/routes.mjs';
test('Metro line order and reversals',()=>{
 const route=(destination)=>metroRoute({line:'3',destination},'410');
 assert.equal(route('Moncloa').stops.at(-1),'Moncloa');
 assert.equal(route('El Casar').stops.at(-1),'El Casar');
 assert.equal(route('El Casar').stops[route('El Casar').current],'Almendrales');
 assert.equal(route('Unknown'),null);
 assert.equal(metroRoute({line:'0',destination:'Principe Pio'},'566').stops.length,2);
});
test('L6/L12 show an oriented loop from the selected stop',()=>{
 for(const [line,id,next] of [['6','565','Plaza Elíptica'],['12','578','Universidad Rey Juan Carlos']]){
  const a=metroRoute({line,platform:'1'},id),b=metroRoute({line,platform:'2'},id);
  assert.equal(a.stops[1],next);assert.equal(a.stops.length,29);assert.equal(a.current,0);
  assert.deepEqual([...a.stops].reverse(),b.stops);
 }
});
