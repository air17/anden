import test from 'node:test';
import assert from 'node:assert/strict';
import {timeLabel} from './public/utils.mjs';
test('long waits include hours, short numbers retain separate unit',()=>{
 assert.equal(timeLabel(60),'60');
 assert.equal(timeLabel(61),'1 ч 1 мин');
 assert.equal(timeLabel(120),'2 ч 0 мин');
 for(const [lang,text] of Object.entries({ru:'2 ч 15 мин',uk:'2 год 15 хв',en:'2 h 15 min',es:'2 h 15 min',fr:'2 h 15 min',zh:'2 小时 15 分钟'}))assert.equal(timeLabel(135,lang),text);
});
