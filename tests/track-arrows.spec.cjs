const {test,expect}=require('@playwright/test');
const base=process.env.APP_URL||'http://127.0.0.1:8793';
test.use({locale:'es-ES',viewport:{width:320,height:800},serviceWorkers:'block'});
for(const renfe of [true,false])test(`route direction arrows: ${renfe?'Cercanías':'Metro'}`,async({page})=>{
 const now=Date.now();await page.clock.setFixedTime(new Date(now));
 const line=renfe?'C5':'3',station={id:renfe?'35702':'410',name:'Test',lines:[line]};
 const arrivals=['1','2','3','10',null,'A','8'].map((platform,i)=>({line,platform,destination:['Humanes','Humanes','Móstoles','Atocha','Sol','Centro','Unknown'][i],direction:['right','right','left','right','left',null,null][i],nextStop:i===0?'Méndez Álvaro':null,minutes:i+1,realtime:true,departureAt:new Date(now+(i+1)*60000).toISOString()}));
 await page.route('**/stations',r=>r.fulfill({json:{stations:[station]}}));
 await page.route('**/arrivals?*',r=>r.fulfill({json:{station,arrivals,fetchedAt:new Date(now).toISOString()}}));
 await page.goto(base+(renfe?'/renfe/':'/'));
 await expect(page.locator('.arrival').first()).toBeVisible();
 const arrows=page.locator('.track-arrow');
 await expect(arrows).toHaveCount(renfe?4:0);
 if(!renfe)return;
 expect(await page.locator('.subline .track-chip').first().evaluate(e=>e.offsetHeight)).toBe(18);
 expect(await page.locator('.next-train .track-chip').first().evaluate(e=>e.offsetHeight)).toBe(16);
 await expect(page.locator('.next-train .track-arrow.right')).toHaveCount(1);
 await expect(page.locator('.subline .track-arrow.left')).toHaveCount(1);
 await expect(page.locator('.subline .track-arrow.right')).toHaveCount(2);
 await expect(page.locator('.next-stop').first()).toContainText('Méndez Álvaro');
 await expect(page.locator('.arrival').filter({hasText:'Unknown'}).locator('.track-chip')).toHaveText('Vía 8');
 for(const lang of ['es','ru','uk','fr','en','zh']){
  await page.selectOption('#language-select',lang);
  expect(await arrows.evaluateAll(nodes=>nodes.every(arrow=>{
   const label=arrow.parentElement,number=label.querySelector('strong');
   if(!number||getComputedStyle(label).backgroundColor==='rgba(0, 0, 0, 0)')return false;
   const a=arrow.getBoundingClientRect(),n=number.getBoundingClientRect();
   return arrow.classList.contains('left')?a.right<=n.left:a.left>=n.right;
  }))).toBe(true);
 }
 const styles=await arrows.evaluateAll(ns=>ns.map(n=>[getComputedStyle(n).color,getComputedStyle(n).transform]));
 expect(new Set(styles.map(row=>row[0])).size).toBe(2);
 expect(styles[0]).toEqual(styles[1]);
 expect(styles[0]).toEqual(styles[3]);
 await expect(page.locator('.track-chip.toward-right').first()).toHaveCSS('color','rgb(144, 67, 5)');
 await expect(page.locator('.track-chip.toward-left').first()).toHaveCSS('color','rgb(0, 92, 133)');
 const unknown=page.locator('.arrival').filter({hasText:'Unknown'}).locator('.track-chip');
 await expect(unknown).toHaveCSS('background-color','rgb(237, 240, 242)');
 await expect(unknown.locator('.track-arrow')).toHaveCount(0);
 expect(styles[0][1]).not.toBe(styles[2][1]);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});