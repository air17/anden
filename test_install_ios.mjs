import test from 'node:test';
import assert from 'node:assert/strict';
import {iosPlatform,iosPushExplanation} from './public/install-ios.mjs';

test('iOS OS version determines Home Screen push support at 16.4+',()=>{
 for(const [version,pushSupport] of [['15_7','unsupported'],['16_3','unsupported'],['16_4','supported'],['17_0','supported']]){
  for(const [device,cpu] of [['iPhone','CPU iPhone OS'],['iPad','CPU OS']]){
   const userAgent=`Mozilla/5.0 (${device}; ${cpu} ${version} like Mac OS X)`;
   assert.deepEqual(iosPlatform({userAgent}),{pushSupport});
  }
 }
});

test('desktop-mode iPad hides OS version; normal Mac is not iOS',()=>{
 for(const version of ['16.3','17.0']){
  const ua=`Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Version/${version} Safari/605.1.15`;
  assert.equal(iosPlatform({userAgent:ua,platform:'MacIntel',maxTouchPoints:0}),null);
  assert.deepEqual(iosPlatform({userAgent:ua,platform:'MacIntel',maxTouchPoints:5}),{pushSupport:'unknown'});
 }
});

test('iOS notification instructions are localized for all supported languages',()=>{
 for(const lang of ['en','es','fr','ru','uk','zh']){
  const info=iosPushExplanation({pushSupport:'supported'},lang);
  const old=iosPushExplanation({pushSupport:'unsupported'},lang);
  assert.match(info,/16\.4/);assert.match(old,/16\.4/);
  assert.notEqual(info,old);
  if(lang!=='en')assert.notEqual(info,iosPushExplanation({pushSupport:'supported'},'en'));
 }
});
