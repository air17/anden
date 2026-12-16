const {test,expect}=require('@playwright/test');
const base=process.env.APP_URL||'http://127.0.0.1:8793';
test.use({locale:'es-ES',viewport:{width:320,height:800},serviceWorkers:'block'});
for(const renfe of [true,false])test(`track parity arrows: ${renfe?'Cercanías':'Metro'}`,async({page})=>{
 const now=Date.now();await page.clock.setFixedTime(new Date(now));
 const line=renfe?'C5':'3',station={id:renfe?'35702':'410',name:'Test',lines:[line]};
 const arrivals=['1','2','3','10',null,'A'].map((platform,i)=>({line,platform,destination:['Humanes','Humanes','Móstoles','Atocha','Sol','Centro'][i],minutes:i+1,realtime:true,departureAt:new Date(now+(i+1)*60000).toISOString()}));
 await page.route('**/stations',r=>r.fulfill({json:{stations:[station]}}));
 await page.route('**/arrivals?*',r=>r.fulfill({json:{station,arrivals,fetchedAt:new Date(now).toISOString()}}));
 await page.goto(base+(renfe?'/renfe/':'/'));
 await expect(page.locator('.arrival').first()).toBeVisible();
 const arrows=page.locator('.track-arrow');
 await expect(arrows).toHaveCount(renfe?4:0);
 if(!renfe)return;
 expect(await page.locator('.subline .track-chip').first().evaluate(e=>e.offsetHeight)).toBe(18);
 expect(await page.locator('.next-train .track-chip').first().evaluate(e=>e.offsetHeight)).toBe(16);
 await expect(page.locator('.next-train .track-arrow.even')).toHaveCount(1);
 await expect(page.locator('.subline .track-arrow.odd')).toHaveCount(2);
 await expect(page.locator('.subline .track-arrow.even')).toHaveCount(1);
 for(const lang of ['es','ru','uk','fr','en','zh']){
  await page.selectOption('#language-select',lang);
  expect(await arrows.evaluateAll(nodes=>nodes.every(arrow=>{
   const label=arrow.parentElement,number=label.querySelector('strong');
   if(!number||getComputedStyle(label).backgroundColor==='rgba(0, 0, 0, 0)')return false;
   const a=arrow.getBoundingClientRect(),n=number.getBoundingClientRect();
   return arrow.classList.contains('odd')?a.right<=n.left:a.left>=n.right;
  }))).toBe(true);
 }
 const styles=await arrows.evaluateAll(ns=>ns.map(n=>[getComputedStyle(n).color,getComputedStyle(n).transform]));
 expect(new Set(styles.map(row=>row[0])).size).toBe(4);
 expect(styles[0][1]).not.toBe(styles[1][1]);
 expect(styles[0][1]).toBe(styles[2][1]);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
