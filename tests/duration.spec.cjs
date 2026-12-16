const {test,expect}=require('@playwright/test');
const base=process.env.APP_URL||'http://127.0.0.1:8793';
test.use({locale:'ru-RU',viewport:{width:320,height:740},serviceWorkers:'block'});
for(const renfe of [true,false])test(`long waits without duplicate units ${renfe?'Cercanías':'Metro'}`,async({page})=>{
 const now=Date.now();await page.clock.setFixedTime(new Date(now));
 const station=renfe?{id:'35702',name:'Doce de Octubre',lines:['C5']}:{id:'410',name:'Almendrales',lines:['3']};
 const arrivals=[60,61,75,90,120,125,135].map(minutes=>({line:station.lines[0],destination:`D${minutes}`,minutes,nextMinutes:155,realtime:true,departureAt:new Date(now+minutes*60000).toISOString()}));
 await page.route('**/stations',r=>r.fulfill({json:{stations:[station]}}));
 await page.route('**/arrivals?*',r=>r.fulfill({json:{station,arrivals,fetchedAt:new Date(now).toISOString()}}));
 await page.goto(base+(renfe?'/renfe/':'/'));
 await expect(page.locator('.eta').nth(1)).toHaveText('1 ч 1 мин');
 await expect(page.locator('.eta:not(.long-wait) .eta-unit')).toHaveText('мин');
 const long=page.locator('.eta').nth(1);
 await expect(long.locator('.eta-unit')).toHaveText(['ч','мин']);
 const size=await page.locator('.eta-number').first().evaluate(e=>getComputedStyle(e).fontSize);
 await expect(long.locator('.eta-number')).toHaveCSS('font-size',size);
 if(renfe)await expect(page.locator('.directions-summary')).toContainText('через 2 ч 15 мин');
 else await expect(page.locator('.next-train').first()).toHaveText('Следующий: через 2 ч 35 мин');
 for(const lang of ['ru','es','uk','fr','en','zh']){
  await page.selectOption('#language-select',lang);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&[...document.querySelectorAll('.eta')].every(e=>e.getBoundingClientRect().right<=innerWidth))).toBe(true);
 }
});
