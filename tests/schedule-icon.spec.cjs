const {test,expect}=require('@playwright/test');
const base=process.env.APP_URL||'http://127.0.0.1:8793';
for(const live of [true,false])for(const nextLive of [true,false])test(`schedule icons identify each train independently: ${live}/${nextLive}`,async({page})=>{
 const now=Date.parse('2026-07-12T10:00:00Z');await page.clock.install({time:new Date(now)});await page.clock.pauseAt(new Date(now));
 const station={id:'35702',name:'Doce de Octubre',lines:['C5']};
 const train=(minutes,realtime)=>({line:'C5',destination:'Humanes',platform:'1',departureAt:new Date(now+minutes*60000).toISOString(),realtime});
 await page.route('**/api/renfe/stations',r=>r.fulfill({json:{stations:[station]}}));
 await page.route('**/api/renfe/arrivals?station=*',r=>r.fulfill({json:{station,generatedAt:new Date(now).toISOString(),fetchedAt:new Date(now).toISOString(),arrivals:[train(2,live),train(8,nextLive)]}}));
 await page.setViewportSize({width:320,height:780});await page.goto(base+'/renfe/');
 await expect(page.locator('.arrival')).toHaveCount(1);
 await expect(page.locator('.arrival > .schedule-icon')).toHaveCount(live?0:1);
 await expect(page.locator('.next-train .schedule-icon')).toHaveCount(0);
 for(const icon of await page.locator('.schedule-icon').all())await expect(icon).toHaveAttribute('aria-hidden','true');
 if(!live){
  await expect(page.locator('.renfe-scheduled')).toContainText('По расписанию');
  const card=await page.locator('.arrival').boundingBox(),icon=await page.locator('.arrival > .schedule-icon').boundingBox();
  expect(icon.y-card.y).toBeGreaterThanOrEqual(8);expect(icon.y-card.y).toBeLessThanOrEqual(12);
  expect(card.x+card.width-icon.x-icon.width).toBeGreaterThanOrEqual(8);
  expect(card.x+card.width-icon.x-icon.width).toBeLessThanOrEqual(12);
  expect((await page.locator('.direction').boundingBox()).y).toBeGreaterThan(icon.y+icon.height);
 }
 await page.locator('#language-select').selectOption('zh');
 if(!live)await expect(page.locator('.renfe-scheduled')).toContainText('按时刻表');
 await expect(page.locator('.next-train .schedule-icon')).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.clock.runFor(135000);
 await expect(page.locator('.next-train')).toHaveCount(0);
 await expect(page.locator('.arrival > .schedule-icon')).toHaveCount(nextLive?0:1);
});
