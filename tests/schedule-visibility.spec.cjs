const {test,expect}=require('@playwright/test');
// Pin the automatic poll interval while advancing the fake clock.
test.beforeEach(async({page})=>page.addInitScript(()=>{Math.random=()=>.5;}));
const base=process.env.APP_URL||'http://127.0.0.1:8793';
test.use({locale:'en-GB',serviceWorkers:'block'});
test('Cercanías never suppresses timetable-only directions on a crowded board or after filtering',async({page})=>{
 const now=Date.parse('2026-07-12T10:00:00Z');
 await page.clock.install({time:new Date(now)});await page.clock.pauseAt(new Date(now));
 const station={id:'35702',name:'Doce de Octubre',lines:['C1','C2','C3','C4']};
 const train=(line,seconds,realtime)=>({line,destination:line,platform:'1',realtime,departureAt:new Date(now+seconds*1000).toISOString()});
 await page.route('**/api/renfe/stations',r=>r.fulfill({json:{stations:[station]}}));
 await page.route('**/api/renfe/arrivals?station=*',r=>r.fulfill({json:{station,generatedAt:new Date(now).toISOString(),fetchedAt:new Date(now).toISOString(),arrivals:[train('C1',600,true),train('C2',299,false),train('C3',300,false),train('C4',5400,false)]}}));
 await page.goto(base+'/renfe/');
 await expect(page.locator('.arrival')).toHaveCount(4);
 await expect(page.locator('.arrival .line-badge')).toHaveText(['C2','C3','C1','C4']);
 for(const line of ['C2','C3','C4'])await expect(page.locator('.arrival').filter({has:page.locator('.line-badge',{hasText:line})}).locator('.renfe-scheduled')).toHaveText('Timetable only');
 await expect(page.locator('.eta-number')).toHaveText(['5','5','10','1 h 30 min']);
 await page.clock.runFor(15000);await expect(page.locator('.arrival')).toHaveCount(4);
 await page.locator('#lines [data-line="C2"]').click();
 await page.locator('#lines [data-line="C3"]').click();
 await page.locator('#lines [data-line="C4"]').click();
 await expect(page.locator('.arrival')).toHaveCount(3);
 await expect(page.locator('.arrival .line-badge')).toHaveText(['C2','C3','C4']);
 await expect(page.locator('.arrival .renfe-scheduled')).toHaveCount(3);
 await page.locator('.line-filter-reset').click();await expect(page.locator('.arrival')).toHaveCount(4);
});
