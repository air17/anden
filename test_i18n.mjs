import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseLanguage,translate,messages} from './public/i18n.mjs';
import {forecastHint} from './public/utils.mjs';

test('first matching browser preference wins, including aliases and regions',()=>{
 for(const [preferences,expected] of [
  [['de-DE','fr-CA','en-US'],'fr'],
  [['pt-BR','en-US'],'es'],
  [['kk-Cyrl-KZ','uk-UA'],'ru'],
  [['de-419','fr'],'es'],
  [['de-DE','it-IT','uk-UA','es-ES'],'uk'],
  [['en-GB','es'],'en'],
  [['ru-RU','en'],'ru'],
  [['zh-CN','en'],'zh'],
  [['cmn-Hans-CN','en'],'zh'],
  [['fr-FR','zh-CN'],'fr'],
  [[' ES-mx '],'es']
 ]) assert.equal(chooseLanguage(preferences),expected,preferences.join(', '));
});

test('native UI languages and their canonical aliases take precedence over region',()=>{
 for(const [tag,expected] of Object.entries({
  'en-MX':'en','eng-ES':'en','fr-CA':'fr','fr-HT':'fr','fre-419':'fr',
  'uk-Latn-AR':'uk','ukr-ES':'uk','rus-MX':'ru','spa-US':'es'
 })) assert.equal(chooseLanguage([tag]),expected,tag);
});

test('routes languages of Spain and Latin America, pt/ro, and be/kk',()=>{
 for(const tag of [
  'pt-PT','por-BR','ro-RO','rum-MD','mo','ca-valencia','gl','baq','ast','an','ext','fax','oc-aranes',
  'ssp','qu','quz','ay','gn','gug','arn','nah','nhe','yua','quc','zap','mix','oto','rap','guc','ht','pap',
  'de-Latn-ES','it-AR','ja-BR','de-MX-x-test','de-Latn-419-u-nu-latn','und-MX'
 ]) assert.equal(chooseLanguage([tag]),'es',tag);
 for(const tag of ['be','bel-Latn-BY','kk','kaz-Cyrl-KZ']) assert.equal(chooseLanguage([tag]),'ru',tag);
});

test('falls back to English without a match; ignores invalid tags and non-region subtags',()=>{
 for(const languages of [[],undefined,null,'es',[null,8,'','de-DE','it-IT'],[
  'es--ES','en_US','x-es','de-x-mx','de-u-rg-mxzzzz','de-EU','ru-Cyrl-123-junk'
 ]]) assert.equal(chooseLanguage(languages),'en');
 assert.equal(chooseLanguage(['en--US','fr']),'fr');
 assert.equal(translate('unsupported','refresh'),'Refresh');
 assert.equal(translate('en','missingKey'),'missingKey');
});

test('all six dictionaries expose distinct failure states, with no tagline',()=>{
 const states=['sourceFailed','sourceFailedSaved','serverFailed','serverFailedSaved','offline','offlineEmpty','failed'];
 const languages=['en','es','fr','uk','ru','zh'];
 assert.deepEqual(Object.keys(messages).sort(),[...languages].sort());
 const keys=Object.keys(messages.en).sort();
 for(const lang of languages){
  const dictionary=messages[lang];
  assert.deepEqual(Object.keys(dictionary).sort(),keys,lang);
  assert.equal(Object.hasOwn(dictionary,'tagline'),false,lang);
  for(const key of keys)assert.ok(dictionary[key].trim(),`${lang}.${key}`);
  const copy=states.map(key=>{
   assert.ok(Object.hasOwn(dictionary,key),`${lang}.${key}`);
   return translate(lang,key);
  });
  assert.equal(new Set(copy).size,states.length,lang);
  for(const key of ['sourceFailed','serverFailed'])assert.ok(dictionary[`${key}Saved`].startsWith(dictionary[key]),`${lang}.${key}Saved`);
 }
 assert.equal(translate('en','nextTrain',{minutes:7}),'Next: in 7 min');
});

test('time labels omit the city, without changing Metro branding or the forecast timezone',()=>{
 const city=/madrid|мадрид|马德里/iu;
 for(const [lang,dictionary] of Object.entries(messages)){
  const generated=forecastHint({generatedAt:'2026-07-01T12:34:56Z'},lang);
  const stale=translate(lang,'oldForecastAt',{time:'14:34:56'});
  for(const label of [dictionary.updated,generated,stale])assert.doesNotMatch(label,city,lang);
  assert.match(generated,/14:34:56/,lang); // CEST, not the browser's timezone or UTC.
  assert.match(stale,/14:34:56/,lang);
  assert.match(dictionary.subtitle,city,lang);
  assert.match(dictionary.credit,city,lang);
 }
});
