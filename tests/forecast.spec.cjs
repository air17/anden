const {test,expect}=require('@playwright/test');
const base=process.env.APP_URL||'http://127.0.0.1:8789';
test.use({timezoneId:'UTC'});
test('real API Metro route opens without forecast hint and shows conditional second train',async({page})=>{
 const {displayArrivals}=await import('../public/utils.mjs');
 test.setTimeout(90000);
 const response=page.waitForResponse(r=>r.url().includes('/api/arrivals?station=410'),{timeout:65000});
 await page.goto(base);
 const result=await response;
 expect(result.ok(),`Live arrivals API returned HTTP ${result.status()}`).toBe(true);
 const data=await result.json();
 await expect(page.locator('.arrival').first()).toBeVisible();expect(data.arrivals.length).toBeGreaterThan(0);
 const arrivals=displayArrivals(data.arrivals),cards=page.locator('.arrival');expect(await cards.count()).toBe(arrivals.length);
 for(let i=0;i<arrivals.length;i++){
  const a=arrivals[i],card=cards.nth(i);
  if(typeof a.nextMinutes==='number')await expect(card.locator('.next-train')).toContainText(a.nextMinutes===0?'прибывает':String(a.nextMinutes));else await expect(card.locator('.next-train')).toHaveCount(0);
  await card.click();await expect(card.locator('.forecast-hint')).toHaveCount(0);await expect(card).toHaveAttribute('aria-expanded','true');await expect(page.locator('#arrivals .route-panel')).toBeVisible();
  await page.keyboard.press('Escape');await expect(card).toHaveAttribute('aria-expanded','false');
 }
 await cards.first().click();await page.screenshot({path:'artifacts/metro-route.png',fullPage:true});
});
test('fixture: second train 0 and 7 appear, null absent; routes tap toggle and keyboard',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-12-01T22:17:58Z'));
 // Explicit test-only fixture. Never used by the backend or shipped app.
 await page.route('**/api/stations',r=>r.fulfill({json:{stations:[]}}));
 await page.route('**/api/arrivals?station=*',r=>r.fulfill({json:{station:{id:'410',name:'Almendrales'},updatedAt:'12:00:00',fetchedAt:new Date().toISOString(),arrivals:[
 {line:'3',destination:'Test direction A',minutes:2,nextMinutes:7,generatedAt:'2026-12-01T22:17:58Z'},
 {line:'3',destination:'Test direction B',minutes:0,nextMinutes:0,generatedAt:null},
 {line:'3',destination:'Test direction C',minutes:4,nextMinutes:null,generatedAt:null}]}}));
 await page.goto(base);const cards=page.locator('.arrival');await expect(cards).toHaveCount(3);await expect(cards.nth(0).locator('.next-train')).toHaveText('Следующий: через 7 мин');await expect(cards.nth(1).locator('.next-train')).toHaveText('Следующий: прибывает');await expect(cards.nth(2).locator('.next-train')).toHaveCount(0);
 await cards.nth(0).click();await expect(cards.nth(0)).toHaveAttribute('aria-expanded','true');await expect(page.locator('#arrivals .route-panel')).toBeVisible();await cards.nth(0).locator('.destination').click();await expect(cards.nth(0)).toHaveAttribute('aria-expanded','false');
 await cards.nth(1).focus();await page.keyboard.press('Enter');await expect(cards.nth(1)).toHaveAttribute('aria-expanded','true');await expect(page.locator('#arrivals .route-panel')).toBeVisible();await cards.nth(2).click();await expect(cards.nth(1)).toHaveAttribute('aria-expanded','false');await page.locator('h1').click();await expect(cards.nth(2)).toHaveAttribute('aria-expanded','false');
});
test('fixture: missing primary promotes second once; route opens',async({page})=>{
 await page.route('**/api/stations',r=>r.fulfill({json:{stations:[]}}));
 await page.clock.setFixedTime(new Date('2026-07-12T10:00:00Z'));
 await page.route('**/api/arrivals?station=*',r=>r.fulfill({json:{station:{id:'410',name:'Almendrales'},updatedAt:'12:00:00',fetchedAt:'2026-07-12T10:00:00Z',arrivals:[
  {line:'3',destination:'Direct',minutes:null,nextMinutes:13,generatedAt:'2026-07-12T09:52:17Z'},
  {line:'3',destination:'Legacy',minutes:null,label:'1st train'},
  {line:'3',destination:'Legacy',minutes:0,label:'2nd train'},
  {line:'3',destination:'Already arriving',minutes:0,nextMinutes:4},
 ]}}));
 await page.goto(base);
 const cards=page.locator('.arrival');
 await expect(cards).toHaveCount(3);
 const direct=cards.filter({hasText:'Direct'}),legacy=cards.filter({hasText:'Legacy'}),arriving=cards.filter({hasText:'Already arriving'});
 await expect(direct.locator('.eta-number')).toHaveText('6');
 await expect(direct.locator('.next-train')).toHaveCount(0);
 await expect(legacy.locator('.eta-word')).toHaveText('Прибывает');
 await expect(legacy.locator('.next-train')).toHaveCount(0);
 await expect(arriving.locator('.eta-word')).toHaveText('Прибывает');
 await expect(arriving.locator('.next-train')).toHaveText('Следующий: через 4 мин');
 await expect(direct.locator('.forecast-old')).toContainText('11:52:17');
 await expect(direct.locator('.forecast-old')).not.toContainText(/Madrid|Мадрид/i);
 await direct.click();
 await expect(direct).toHaveAttribute('aria-expanded','true');
 await expect(direct).toHaveAttribute('aria-controls','expanded-wide-route');
 await expect(page.locator('#expanded-wide-route .route-panel')).toBeVisible();
});