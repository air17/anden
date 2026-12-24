const {test,expect}=require('@playwright/test');
// Pin the automatic poll interval while advancing the fake clock.
test.beforeEach(async({page})=>page.addInitScript(()=>{Math.random=()=>.5;}));
const base=process.env.APP_URL||'http://127.0.0.1:8789';
test.use({locale:'ru-RU',serviceWorkers:'block'});
test('website board age and absolute backup ETAs survive missed polls',async({page})=>{
 const t=Date.parse('2026-07-12T10:00:00Z'),at=s=>new Date(t+s*1000).toISOString();
 await page.clock.install({time:new Date(t-1000)});
 await page.clock.pauseAt(new Date(t));
 const station={id:'410',name:'Almendrales',lines:['3']};
 await page.route('**/api/stations',r=>r.fulfill({json:{stations:[station]}}));
 let first=true;
 await page.route('**/api/arrivals?station=*',r=>{
  if(!first)return r.abort('failed');first=false;
  return r.fulfill({json:{station,fetchedAt:at(0),arrivals:[
   {line:'3',destination:'Moncloa',minutes:4,boardUpdatedAt:at(-85)},
   {line:'3',destination:'El Casar',minutes:0,nextMinutes:3,arrivalAt:at(10),nextArrivalAt:at(185)}
  ]}});
 });
 await page.goto(base);
 const a=page.locator('.arrival').first(),b=page.locator('.arrival').nth(1);
 await expect(a.locator('.eta-number')).toHaveText('4');
 await expect(a.locator('.forecast-old')).toBeHidden();
 await expect(b.locator('.eta-word')).toHaveText('Прибывает');
 await page.clock.runFor(16000);
 await expect(a.locator('.forecast-old')).toContainText('11:58:35');
 await expect(a.locator('.eta-number')).toHaveText('3');
 await expect(b.locator('.eta-number')).toHaveText('2');
 await expect(b.locator('.next-train')).toHaveCount(0);
});
test('stale platform counts down from original provider time, expires and promotes following train',async({page})=>{
 await page.clock.install({time:new Date('2026-07-12T10:01:31Z')});
 await page.clock.pauseAt(new Date('2026-07-12T10:01:31Z'));
 await page.route('**/api/stations',r=>r.fulfill({json:{stations:[]}}));
 let failed=false;
 await page.route('**/api/arrivals?station=*',r=>failed?r.abort('failed'):r.fulfill({json:{station:{id:'410',name:'Almendrales'},fetchedAt:'2026-07-12T10:01:31Z',arrivals:[
  {line:'3',platform:'1',destination:'Moncloa',minutes:2,nextMinutes:4,generatedAt:'2026-07-12T10:00:00Z'},
  {line:'3',platform:'2',destination:'El Casar',minutes:7,nextMinutes:null,generatedAt:null},
 ]}}));
 await page.goto(base);
 const card=page.locator('.arrival').filter({hasText:'Moncloa'});
 await expect(card.locator('.eta-number')).toHaveText('1');
 await expect(card.locator('.next-train')).toHaveText('Следующий: через 3 мин');
 await card.click();await expect(card.locator('.forecast-hint')).toHaveCount(0);await expect(card).toHaveAttribute('aria-expanded','true');await expect(page.locator('#arrivals .route-panel')).toBeVisible();
 await page.clock.runFor(60000);
 await expect(card.locator('.eta-word')).toHaveText('Прибывает');
 await expect(card.locator('.next-train')).toHaveText('Следующий: через 2 мин');
 await expect(card).toHaveAttribute('aria-expanded','true');await expect(page.locator('#arrivals .route-panel')).toBeVisible();
 failed=true;
 await page.clock.runFor(60000);
 await expect(card.locator('.eta-number')).toHaveText('1');
 await expect(card.locator('.next-train')).toHaveCount(0);
 await page.clock.runFor(60000);
 await expect(card.locator('.eta-word')).toHaveText('Прибывает');
 await page.clock.runFor(60000);
 await expect(card).toHaveCount(0);
 await expect(page.locator('.arrival').filter({hasText:'El Casar'}).locator('.eta-number')).toHaveText('3');
 const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('anden-snapshot-410')));
 expect(stored.arrivals[0].minutes).toBe(2);expect(stored.arrivals[0].nextMinutes).toBe(4);
});