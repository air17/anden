import test from 'node:test';
import assert from 'node:assert/strict';
import {quickZoomGesture} from './public/bus/map-gestures.mjs';
function fixture(){
 const calls=[];
 const g=quickZoomGesture({begin:(x,y)=>calls.push(['begin',x,y]),adjust:(d,drag)=>calls.push(['zoom',d,drag]),end:c=>calls.push(['end',c])});
 const tap=(id,x,y,t)=>{g.down(id,x,y,t);g.up(id,x,y,t+45);};
 return {g,calls,tap};
}
test('double tap zooms once, without an extra native double click',()=>{
 const {g,calls,tap}=fixture();
 tap(1,80,100,0);tap(1,82,102,120);
 assert.deepEqual(calls,[['begin',82,102],['zoom',1,false],['end',false]]);
 assert.equal(g.ignoreNative(170),true);assert.equal(g.ignoreNative(700),false);
});
test('second held tap maps down and up to smooth zoom adjustments',()=>{
 const {g,calls,tap}=fixture();tap(1,80,100,0);
 g.down(1,80,100,120);g.move(1,80,117,150);g.move(1,80,240,180);g.move(1,80,-40,220);g.up(1,80,-40,240);
 assert.deepEqual(calls,[['begin',80,100],['zoom',17/140,true],['zoom',1,true],['zoom',-1,true],['end',false]]);
});
test('single pan, separated taps and marker taps never capture dragging',()=>{
 const {g,calls,tap}=fixture();
 g.down(1,80,100,0);g.move(1,150,100,50);g.up(1,150,100,70);
 tap(1,150,100,120);tap(1,90,100,200);
 g.down(1,90,100,300,false);g.up(1,90,100,330);
 tap(1,90,100,400);
 assert.deepEqual(calls,[]);
});
test('pinch or cancellation restores native dragging instead of quick zoom',()=>{
 const {g,calls,tap}=fixture();tap(1,80,100,0);
 g.down(1,80,100,120);g.down(2,120,100,140);
 g.move(2,180,100,180);g.up(1,80,100,200);g.up(2,180,100,220);
 assert.deepEqual(calls,[['begin',80,100],['end',true]]);
 calls.length=0;tap(1,80,100,400);g.down(1,80,100,510);g.cancel(1);
 assert.deepEqual(calls,[['begin',80,100],['end',true]]);
});
