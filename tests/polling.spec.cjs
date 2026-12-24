const {test,expect}=require('@playwright/test');
// Pin the automatic poll interval while advancing the fake clock.
test.beforeEach(async({page})=>page.addInitScript(()=>{Math.random=()=>.5;}));
test.use({locale:'en-GB'});
const base=process.env.APP_URL||'http://127.0.0.1:8789';
const now='2026-07-12T10:00:00Z';
test('15 s poll changes rows independently of source freshness; failures and hidden tabs',async({page})=>{
 await page.clock.install({time:new Date(now)});await page.clock.pauseAt(new Date(Date.parse(now)+1000));
 let requests=0,mode='ok';let release;const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/stations',r=>r.fulfill({json:{stations:[{id:'410',name:'Almendrales',lines:['3']}]}}));
 await page.route('**/api/arrivals?station=*',async r=>{requests++;if(mode==='wait')await new Promise(res=>{release=res});if(mode==='fail')return r.fulfill({status:502,body:'unavailable'});
 const time=await page.evaluate(()=>new Date().toISOString());return r.fulfill({json:{station:{id:'410',name:'Almendrales'},updatedAt:'12:00:00',fetchedAt:time,arrivals:[{line:'3',destination:'Moncloa',minutes:requests,generatedAt:time},{line:'3',destination:'El Casar',minutes:10,generatedAt:'2026-07-12T09:52:17Z'}]}})});
 await page.goto(base);const rows=page.locator('.arrival'),live=page.locator('#live-status');await expect(rows).toHaveCount(2);await expect(live).toHaveText('LIVE');await expect(rows.nth(1).locator('.forecast-old')).toContainText('11:52:17');await expect(rows.first().locator('.forecast-old')).not.toBeVisible();await expect(page.locator('#language-select option[value=auto]')).toHaveText('Auto');
 await page.clock.runFor(14999);expect(requests).toBe(1);await page.clock.runFor(1);await expect(rows.first().locator('.eta-number')).toHaveText('2');
 mode='wait';await page.clock.runFor(15000);await expect.poll(()=>typeof release).toBe('function');await page.clock.runFor(15000);expect(requests).toBe(3);mode='ok';release();await expect(rows.first().locator('.eta-number')).toHaveText('3');
 mode='fail';await page.clock.runFor(15000);await expect(live).toHaveClass(/stale/);mode='ok';await page.clock.runFor(15000);await expect(live).toHaveText('LIVE');
 await page.evaluate(()=>Object.defineProperty(document,'hidden',{configurable:true,get:()=>true}));const n=requests;await page.clock.runFor(45000);expect(requests).toBe(n);await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))});await expect.poll(()=>requests).toBe(n+1);await expect(rows.first().locator('.eta-number')).toHaveText(String(n+1));expect(errors).toEqual([]);
});

test('spread automatic polls and mark a 200 fallback as not live',async({page})=>{
 await page.addInitScript(()=>{Math.random=()=>.99;});
 await page.clock.install({time:new Date(now)});await page.clock.pauseAt(new Date(Date.parse(now)+1000));
 let requests=0;
 const station={id:'410',name:'Almendrales',lines:['3']};
 await page.route('**/api/stations',r=>r.fulfill({json:{stations:[station]}}));
 await page.route('**/api/arrivals?*',r=>r.fulfill({json:{station,fetchedAt:now,stale:++requests===2,staleReason:'source',arrivals:[{line:'3',destination:'Moncloa',minutes:4}]}}));
 await page.goto(base);
 await expect(page.locator('#live-status')).toHaveText('LIVE');
 await page.clock.runFor(15000);expect(requests).toBe(1);
 await page.clock.runFor(1000);
 await expect(page.locator('#live-status')).toHaveClass(/stale/);
 await expect(page.locator('.eta-number')).toHaveText('4');
 await page.clock.runFor(16000);
 await expect(page.locator('#live-status')).toHaveText('LIVE');
});
