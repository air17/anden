import test from 'node:test';
import assert from 'node:assert/strict';
import {refreshDeadline, refreshLock, REFRESH_HEADER} from './public/refresh-lock.mjs';

test('strict remaining cache time, no lock on failure or missing/malformed header',()=>{
 const response=(value,ok=true)=>({ok,headers:{get:key=>key===REFRESH_HEADER?value:null}});
 assert.equal(refreshDeadline(response('4000'),1000),5000);
 assert.equal(refreshDeadline(response('10000'),1000),11000);
 assert.equal(refreshDeadline(response('120000'),1000),121000);
 for(const value of [null,'','0','-1','1.5','Infinity','120001','abc'])assert.equal(refreshDeadline(response(value),1000),0);
 assert.equal(refreshDeadline(response('4000',false),1000),0);
});

test('lock is busy only while requesting; deadline is not extended by rerenders',()=>{
 let time=1000,callback,delay;
 const attrs={},button={setAttribute:(k,v)=>attrs[k]=v};
 const lock=refreshLock(button,{now:()=>time,schedule:(cb,ms)=>{callback=cb;delay=ms;return 1;},cancel:()=>{}});
 lock.start();assert.equal(button.disabled,true);assert.equal(attrs['aria-busy'],'true');
 lock.finish(5000);assert.equal(delay,4000);assert.equal(attrs['aria-busy'],'false');
 time=4999;lock.sync();assert.equal(delay,1);assert.equal(lock.available(),false);
 time=5000;callback();assert.equal(lock.available(),true);assert.equal(button.disabled,false);
 lock.start();lock.finish();assert.equal(button.disabled,false);
 lock.start();lock.finish(10000);lock.reset();assert.equal(button.disabled,false);
});

test('admin override enables the button during cache only, never during request',()=>{
 let time=1000;const attrs={},button={setAttribute:(k,v)=>attrs[k]=v};
 const lock=refreshLock(button,{now:()=>time,schedule:()=>1,cancel:()=>{}});
 lock.start();lock.finish(5000);assert.equal(lock.available(),false);
 lock.setBypass(true);assert.equal(lock.available(),true);assert.equal(button.disabled,false);
 lock.start();assert.equal(lock.available(),false);assert.equal(button.disabled,true);
 lock.finish(6000);assert.equal(lock.available(),true);
 lock.setBypass(false);assert.equal(lock.available(),false);assert.equal(button.disabled,true);
 time=6000;lock.sync();assert.equal(lock.available(),true);
});
