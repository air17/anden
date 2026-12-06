const {test,expect}=require('@playwright/test');
const base=process.env.APP_URL||'http://127.0.0.1:8793';
for(const network of ['metro','renfe'])for(const lang of ['fr','zh'])test(`${network}: ${lang} auto, manual persistence, mobile layout and offline`,async({browser})=>{
 const context=await browser.newContext({locale:lang==='zh'?'zh-CN':'fr-FR',viewport:{width:320,height:780},serviceWorkers:'allow'});
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{
 const renfe=network==='renfe',prefix=renfe?'/api/renfe':'/api';
 const station=renfe?{id:'35702',name:'Doce de Octubre',lines:['C5']}:{id:'410',name:'Almendrales',lines:['3']};
 const calls=[];
 await page.route(`**${prefix}/stations`,r=>r.fulfill({json:{stations:[station]}}));
 await page.route(`**${prefix}/arrivals?station=*`,r=>{calls.push(r.request().headers());const now=new Date().toISOString();return r.fulfill({json:{station,fetchedAt:now,generatedAt:now,arrivals:[{line:station.lines[0],destination:'Test',platform:'1',minutes:2,nextMinutes:5,generatedAt:now,departureAt:new Date(Date.now()+120000).toISOString(),realtime:false}]}});});
 await page.goto(base+(renfe?'/renfe/':'/'));
 await expect(page.locator('html')).toHaveAttribute('lang',lang);await expect(page.locator('#language-select')).toHaveValue('auto');
 await expect(page.locator('.arrival')).toHaveCount(1);expect(calls[0]['x-anden-language']).toBe(lang);expect(calls[0]['x-anden-language-mode']).toBe('auto');
 await expect(page.locator('#language-select option[value="fr"]')).toHaveText('Français');await expect(page.locator('#language-select option[value="zh"]')).toHaveText('中文（普通话）');
 await page.locator('#language-select').selectOption(lang==='fr'?'zh':'fr');
 const manual=lang==='fr'?'zh':'fr';await expect(page.locator('html')).toHaveAttribute('lang',manual);
 await page.reload();await expect(page.locator('html')).toHaveAttribute('lang',manual);await expect(page.locator('#language-select')).toHaveValue(manual);
 await page.locator('#station-button').click();await expect(page.locator('#dialog-title')).toHaveText(manual==='zh'?(renfe?'Cercanías 车站':'地铁站'):(renfe?'Gare de Cercanías':'Station de métro'));
 await page.locator('#close-dialog').click();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
 await page.unrouteAll({behavior:'wait'});await context.setOffline(true);await page.reload();
 await expect(page.locator('html')).toHaveAttribute('lang',manual);await expect(page.locator('.arrival')).toHaveCount(1);
 await expect(page.locator('#notice')).toContainText(manual==='zh'?'无网络连接':'connexion');
 expect(errors).toEqual([]);
 }finally{await context.close();}
});
