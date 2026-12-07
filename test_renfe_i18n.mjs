import test from 'node:test';
import assert from 'node:assert/strict';
import {translate} from './public/i18n.mjs';
import {renfeMessages,translateNetwork} from './public/renfe-i18n.mjs';

test('Renfe dictionaries cover all supported languages without leaking Metro labels',()=>{
 const keys=Object.keys(renfeMessages.en).sort();
 for(const lang of ['es','en','fr','uk','ru','zh']){
  assert.deepEqual(Object.keys(renfeMessages[lang]).sort(),keys);
  for(const key of keys)assert.ok(translateNetwork(lang,key,{},'renfe').length);
  assert.equal(translateNetwork(lang,'refresh',{},'renfe'),translate(lang,'refresh'));
  assert.equal(translateNetwork(lang,'subtitle',{},'metro'),translate(lang,'subtitle'));
  assert.equal(translateNetwork(lang,'credit',{},'renfe').includes('Renfe'),true);
  assert.doesNotMatch(translateNetwork(lang,'sourceFailed',{},'renfe'),/Metro|метро|métro|internet|інтернет/i);
 }
 assert.equal(translateNetwork('ru','platform',{platform:'2'},'renfe'),'Путь 2');
 assert.equal(translateNetwork('en','renfeDepartureAt',{time:'12:30'},'renfe'),'Departure: 12:30');
});
test('direction counts have natural Russian and Ukrainian plural forms',()=>{
 for(const [count,ru,uk] of [[1,'направление','напрямок'],[3,'направления','напрямки'],[9,'направлений','напрямків'],[11,'направлений','напрямків'],[21,'направление','напрямок']]){
  assert.equal(translateNetwork('ru','moreDirections',{count},'renfe'),`Ещё ${count} ${ru}`);
  assert.equal(translateNetwork('uk','moreDirections',{count},'renfe'),`Ще ${count} ${uk}`);
 }
});
