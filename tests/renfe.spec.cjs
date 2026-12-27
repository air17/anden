const {test,expect}=require('@playwright/test');
// Pin the automatic poll interval while advancing the fake clock.
test.beforeEach(async({page})=>page.addInitScript(()=>{Math.random=()=>.5;}));
const base=process.env.APP_URL||'http://127.0.0.1:8793';
const epoch=Date.parse('2026-07-12T10:00:00Z');
const iso=offset=>new Date(epoch+offset*1000).toISOString();
const stations=[{id:'35702',name:'Doce de Octubre',lines:['C5']},{id:'18000',name:'Atocha',lines:['C5','C4']}];
// All departures below are explicitly mocked test fixtures, not a live feed.
const train=(offset,extra={})=>({line:'C5',destination:'Humanes',platform:null,departureAt:iso(offset),scheduledAt:iso(offset),generatedAt:iso(0),realtime:true,minutes:999,nextMinutes:null,...extra});
async function fixture(page,arrivals=[train(120),train(300,{realtime:false}),train(600)],extra={}){
 await page.clock.install({time:new Date(epoch)});
 await page.clock.pauseAt(new Date(epoch));
 await page.route('**/api/renfe/stations',r=>r.fulfill({json:{stations}}));
 let count=0;
 await page.route('**/api/renfe/arrivals?station=*',r=>{count++;const id=new URL(r.request().url()).searchParams.get('station');return r.fulfill({json:{station:stations.find(s=>s.id===id)||stations[0],updatedAt:'12:00:00',generatedAt:iso(0),fetchedAt:iso(0),source:'explicit browser fixture',arrivals,...extra}});});
 return ()=>count;
}
test.use({locale:'en-GB',timezoneId:'America/New_York',serviceWorkers:'block'});
test('default, search, separate station state and shared language preference',async({page})=>{
 await fixture(page);
 await page.route('**/api/stations',r=>r.fulfill({json:{stations:[{id:'410',name:'Almendrales',lines:['3']}]}}));
 await page.route('**/api/arrivals?station=*',r=>r.fulfill({json:{station:{id:'410'},fetchedAt:iso(0),arrivals:[]}}));
 await page.goto(`${base}/renfe/`);
 await expect(page.locator('#station-name')).toHaveText('Doce de Octubre');
 await expect(page.locator('#lines')).toContainText('C5');
 await page.locator('#station-button').click();await page.locator('#search').fill('ato');
 await expect(page.locator('.station-option')).toHaveCount(1);await page.locator('.station-option').click();
 await expect(page.locator('#station-name')).toHaveText('Atocha');
 await page.locator('#language-select').selectOption('fr');
 await expect(page.locator('.renfe-departure')).toHaveText('Départ : 12:02');
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('anden-renfe-station')).id)).toBe('18000');
 expect(await page.evaluate(()=>localStorage.getItem('anden-station'))).toBeNull();
 await page.goto(base);await expect(page.locator('#station-name')).toHaveText('Almendrales');
 await expect(page.locator('#language-select')).toHaveValue('fr');
 await page.goto(`${base}/renfe/`);await expect(page.locator('#station-name')).toHaveText('Atocha');
});
test('absolute first two merge platforms, preserve schedule markers, countdown and route focus on promotion',async({page})=>{
 await fixture(page,[train(600),train(-1),train(15),train(300,{platform:'2',realtime:false}),train(240,{platform:'1',realtime:false}),train(480,{platform:'3'})]);
 await page.goto(`${base}/renfe/`);
 const cards=page.locator('.arrival'),primary=cards.first();
 await expect(cards).toHaveCount(1);
 await expect(primary.locator('.eta-number')).toHaveText('1');
 await expect(primary.locator('.next-train')).toContainText('Next train: 12:04');
 await expect(primary.locator('.next-train')).toContainText('Timetable only');
 await expect(primary.locator('.renfe-scheduled')).toHaveCount(0);
 await expect(primary.locator('.next-train')).toContainText('Track 1');
 await primary.click();await expect(primary).toHaveAttribute('aria-expanded','true');await expect(page.locator('#arrivals .route-panel')).toBeVisible();
 await page.clock.runFor(30000);
 await expect(primary.locator('.eta-number')).toHaveText('4');
 await expect(primary.locator('.next-train')).toContainText('Next train: 12:05');
 await expect(primary.locator('.next-train')).toContainText('Track 2');
 await expect(primary.locator('.next-train')).toContainText('Timetable only');
 await expect(primary.locator('.renfe-scheduled')).toHaveText('Timetable only');
 await expect(primary.locator('.renfe-departure')).toHaveText('Departure: 12:04');
 await expect(primary).toHaveAttribute('aria-expanded','true');await expect(page.locator('#arrivals .route-panel')).toBeVisible();await expect(primary).toBeFocused();
 await expect(primary.locator('.forecast-hint')).toHaveCount(0);
 await page.keyboard.press('Escape');await expect(primary).toHaveAttribute('aria-expanded','false');
});
test('15 second silent poll fetches once and keeps manual button stable',async({page})=>{
 const count=await fixture(page);await page.goto(`${base}/renfe/`);await expect(page.locator('.arrival')).toHaveCount(1);
 expect(count()).toBe(1);await page.clock.runFor(14900);expect(count()).toBe(1);
 await page.clock.runFor(100);await expect.poll(count).toBe(2);
 await expect(page.locator('#refresh')).toBeEnabled();await expect(page.locator('#refresh')).toHaveAccessibleName('Refresh');
 await page.clock.runFor(15000);await expect.poll(count).toBe(3);
});
test('fresh fetch does not make an old feed live; distinguish source and backend failures, never closure',async({page})=>{
 await fixture(page,[train(600)],{generatedAt:iso(-301)});await page.goto(`${base}/renfe/`);
 await expect(page.locator('#live-status')).toHaveClass(/stale/);await expect(page.locator('#notice')).toContainText('Renfe');
 // A Metro closure hint would normally be active at 03:00 in the operator timezone.
 await page.clock.setFixedTime(new Date('2026-07-12T01:00:00Z'));
 await page.route('**/api/renfe/arrivals?station=*',r=>r.fulfill({status:503,json:{code:'RENFE_UPSTREAM_UNAVAILABLE',error:'explicit fixture'}}));
 await page.locator('#refresh').click();await expect(page.locator('#notice')).toContainText('Cercanías departure information is unavailable');
 await expect(page.locator('#notice')).not.toContainText(/closed|01:30|06:00/);
 await page.route('**/api/renfe/arrivals?station=*',r=>r.fulfill({status:502,json:{error:'generic backend failure'}}));
 await page.locator('#refresh').click();await expect(page.locator('#notice')).toContainText("Can't reach our service");
 await expect(page.locator('#notice')).not.toContainText('Cercanías departure information is unavailable');
});
test('offline reload uses the actual cached Renfe shell and saved snapshot',async({browser})=>{
 const context=await browser.newContext({locale:'en-GB',serviceWorkers:'allow'}),page=await context.newPage();
 try{
 await fixture(page);await page.goto(`${base}/renfe/`);await expect(page.locator('.arrival')).toHaveCount(1);
 await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
 await page.reload();await expect(page.locator('.arrival')).toHaveCount(1);
 await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
 // Remove API interception: the reload must use the real SW shell and local snapshot.
 await page.unrouteAll({behavior:'wait'});await context.setOffline(true);await page.reload();
 await expect(page.locator('#station-name')).toHaveText('Doce de Octubre');await expect(page.locator('.arrival')).toHaveCount(1);
 await expect(page.locator('#live-status')).toHaveClass(/stale/);
 await page.locator('#language-select').selectOption('fr');await expect(page.locator('.renfe-departure')).toContainText('Départ');
 }finally{await context.close();}
});