const {test,expect}=require('@playwright/test');
const base=process.env.APP_URL||'http://127.0.0.1:8793';
test.use({locale:'en-GB',serviceWorkers:'block'});
test('Cercanías retains each direction regardless of horizon and promotes its next train after expiry',async({page})=>{
 const now=Date.parse('2026-07-12T10:00:00Z');await page.clock.install({time:new Date(now)});await page.clock.pauseAt(new Date(now));
 const station={id:'35702',name:'Doce de Octubre',lines:['C5','C4']};
 const train=(line,mins)=>({line,destination:line,platform:'1',realtime:true,departureAt:new Date(now+mins*60000).toISOString()});
 await page.route('**/api/renfe/stations',r=>r.fulfill({json:{stations:[station]}}));
 await page.route('**/api/renfe/arrivals?station=*',r=>r.fulfill({json:{station,fetchedAt:new Date(now).toISOString(),generatedAt:new Date(now).toISOString(),arrivals:[train('C5',2),train('C5',70),train('C4',35),train('C4',40)]}}));
 await page.goto(base+'/renfe/');
 await expect(page.locator('.arrival .line-badge')).toHaveText(['C5','C4']);
 await expect(page.locator('.eta-number')).toHaveText(['2','35']);
 await expect(page.locator('.next-train')).toHaveCount(0);
 await page.locator('#lines [data-line="C4"]').click();
 await expect(page.locator('.arrival .line-badge')).toHaveText('C4');await expect(page.locator('.eta-number')).toHaveText('35');
 await expect(page.locator('.next-train')).toHaveCount(0);
 await page.locator('.line-filter-reset').click();await expect(page.locator('.arrival .line-badge')).toHaveText(['C5','C4']);
 await page.clock.runFor(135000);
 await expect(page.locator('.arrival .line-badge')).toHaveText(['C4','C5']);
 await expect(page.locator('.eta-number')).toHaveText(['33','1 h 8 min']);
 // The 40-minute following train enters the inclusive horizon as time advances.
 await page.clock.runFor(465000);
 await expect(page.locator('.arrival').filter({has:page.locator('.line-badge',{hasText:'C4'})}).locator('.next-train')).toContainText('Next train: 12:40');
});
