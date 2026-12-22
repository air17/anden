const {test,expect}=require('@playwright/test');
// Pin the automatic poll interval while advancing the fake clock.
test.beforeEach(async({page})=>page.addInitScript(()=>{Math.random=()=>.5;}));
const base=process.env.APP_URL||'http://127.0.0.1:8789';
const station={id:'410',name:'Almendrales',lines:['3']};
const api='**/api/arrivals?station=*';

test.use({locale:'en-GB',timezoneId:'America/New_York',serviceWorkers:'block'});
test.beforeEach(async({page})=>{
 await page.route('**/api/stations',route=>route.fulfill({json:{stations:[station]}}));
});
test('Plaza Elíptica: L6 platform, L11 without forecast and static diagrams on outage',async({page})=>{
 const plaza={id:'588',name:'Plaza Elíptica',lines:['6','11']};
 await page.addInitScript(s=>localStorage.setItem('anden-station',JSON.stringify(s)),plaza);
 await page.route('**/api/stations',r=>r.fulfill({json:{stations:[plaza,{id:'565',name:'Opañel',lines:['6']}]}}));
 let down=true;
 await page.route(api,r=>down?r.fulfill({status:502,body:'Unavailable'}):r.fulfill({json:{station:plaza,fetchedAt:new Date().toISOString(),arrivals:[
  {line:'6',platform:'1',destination:'Lucero',minutes:5},{line:'11',destination:'',minutes:null}]}}));
 await page.goto(base);
 await expect(page.locator('.static-diagram')).toHaveCount(2);
 await expect(page.locator('.static-diagram .route-name').first()).toHaveText('Plaza Elíptica');
 await page.locator('#lines [data-line="6"]').click();
 await expect(page.locator('.static-diagram')).toHaveCount(1);
 await expect(page.locator('.static-diagram .route-name').last()).toHaveText('La Fortuna');
 await page.locator('.line-filter-reset').click();
 down=false;await page.locator('#refresh').click();
 await expect(page.locator('.static-diagram')).toHaveCount(0);
 const cards=page.locator('.arrival');await cards.first().locator('.destination').click();
 await expect(page.locator('#arrivals .route-panel .route-name').nth(1)).toHaveText('Usera');
 await expect(cards.last().locator('.destination')).toHaveText('La Fortuna');
 await cards.last().locator('.destination').click();
 await expect(page.locator('#arrivals .route-panel .route-name').nth(1)).toHaveText('Abrantes');
 await expect(cards.last().locator('.eta-number')).toHaveCount(0);
});
async function expectNotice(page,key,lang='en',closed=false){
 const {messages}=await import('../public/i18n.mjs');
 expect(messages[lang][key]).toBeTruthy();
 await expect(page.locator('#notice')).toHaveText(messages[lang][key]+(closed?' This is likely because the metro is closed.':''));
 await expect(page.locator('#notice')).toBeVisible();
 await expect(page.locator('#live-status')).toHaveClass(/stale/);
}

for(const [name,respond,key] of [
 ['proxy 502 without a JSON body',r=>r.fulfill({status:502,body:'Bad gateway'}),'serverFailed'],
 ['backend 502 about Metro',r=>r.fulfill({status:502,json:{error:'Metro Madrid is temporarily unavailable; no predictions were invented.'}}),'sourceFailed'],
 ['known upstream JSON error',r=>r.fulfill({status:503,json:{error:'Timed out waiting for Metro Madrid'}}),'sourceFailed'],
 ['other HTTP error',r=>r.fulfill({status:503,json:{error:'Metro relay is restarting'}}),'serverFailed'],
 ['failed fetch while online',r=>r.abort('failed'),'serverFailed'],
]){
 test(`first load: ${name}`,async({page})=>{
  await page.clock.setFixedTime(new Date('2026-07-12T10:00:00Z'));
  await page.route(api,respond);
  await page.goto(base);
  await expectNotice(page,key);
  await expect(page.locator('.arrival')).toHaveCount(0);
  await expect(page.locator('.static-diagram [aria-current=step] .route-name')).toHaveText('Almendrales');
  if(key==='sourceFailed')await expect(page.locator('#notice')).not.toContainText(/check your (connection|internet)/i);
 });
}

for(const [utc,closed] of [
 ['2026-07-11T22:30:00Z',false], // 00:30 in Madrid: still open
 ['2026-07-11T23:50:00Z',false], // 01:50 exactly
 ['2026-07-11T23:50:01Z',true],  // immediately after the closing buffer (summer)
 ['2026-01-12T02:00:00Z',true],  // closed (winter)
 ['2026-01-12T04:39:59Z',true],  // just before 05:40
 ['2026-01-12T04:40:00Z',false], // 05:40 exactly
]){
 test(`Metro failure at ${utc}: closure hint ${closed?'shown':'hidden'}`,async({page})=>{
  await page.clock.setFixedTime(new Date(utc));
  await page.route(api,r=>r.fulfill({status:502,json:{error:'Metro Madrid is temporarily unavailable; no predictions were invented.'}}));
  await page.goto(base);
  await expectNotice(page,'sourceFailed','en',closed);
 });
}

test('silent refresh distinguishes saved Metro and backend errors and recovers',async({page})=>{
 let mode='ok',minutes=2;
 await page.clock.install({time:new Date('2026-01-12T02:00:00Z')});
 await page.clock.pauseAt(new Date('2026-01-12T02:00:01Z'));
 await page.route(api,async route=>{
  if(mode==='source')return route.fulfill({status:502,json:{error:'Metro Madrid is temporarily unavailable; no predictions were invented.'}});
  if(mode==='server')return route.abort('failed');
  const fetchedAt=await page.evaluate(()=>new Date().toISOString());
  return route.fulfill({json:{station,fetchedAt,arrivals:[{line:'3',destination:'Moncloa',minutes}]}});
 });
 await page.goto(base);
 const live=page.locator('#live-status'),eta=page.locator('.eta-number');
 await expect(live).toHaveText('LIVE');
 await expect(eta).toHaveText('2');
 mode='source';
 await page.clock.runFor(15000);
 await expectNotice(page,'sourceFailedSaved','en',true);
 await expect(eta).toHaveText('2');
 await expect(page.locator('#refresh')).toBeEnabled();
 mode='server';
 await page.clock.runFor(15000);
 await expectNotice(page,'serverFailedSaved');
 await expect(eta).toHaveText('2');
 await page.locator('#language-select').selectOption('fr');
 await expectNotice(page,'serverFailedSaved','fr');
 await page.locator('#language-select').selectOption('en');
 mode='ok';minutes=4;
 await page.clock.runFor(15000);
 await expect(eta).toHaveText('4');
 await expect(live).toHaveText('LIVE');
 await expect(page.locator('#notice')).toBeHidden();
});

for(const saved of [false,true]){
 test(`offline with ${saved?'a saved forecast':'no forecast'} and reconnect`,async({page,context})=>{
  const fetchedAt='2026-01-12T02:00:00Z';
  await page.clock.setFixedTime(new Date(fetchedAt));
  let requests=0,mode=saved?'ok':'fail';
  await page.route(api,route=>{
   requests++;
   if(mode==='fail')return route.abort('failed');
   return route.fulfill({json:{station,fetchedAt,arrivals:[{line:'3',destination:'Moncloa',minutes:requests}]}});
  });
  await page.goto(base);
  if(saved)await expect(page.locator('#live-status')).toHaveText('LIVE');
  else await expectNotice(page,'serverFailed');
  await context.setOffline(true);
  await expectNotice(page,saved?'offline':'offlineEmpty');
  await expect(page.locator('.arrival')).toHaveCount(saved?1:0);
  mode='ok';
  await context.setOffline(false);
  await expect(page.locator('#live-status')).toHaveText('LIVE');
  await expect(page.locator('.eta-number')).toHaveText('2');
  await expect(page.locator('#notice')).toBeHidden();
 });
}
