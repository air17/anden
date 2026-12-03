const {test,expect}=require('@playwright/test');
const base=process.env.APP_URL||'http://127.0.0.1:8793';
test.use({locale:'en-GB',serviceWorkers:'block'});
for(const renfe of [false,true])for(const mode of ['cached','manual'])test(`${renfe?'Cercanías':'Metro'}: ${mode} catalogue/selection race`,async({page})=>{
 const prefix=renfe?'/api/renfe':'/api',storage=renfe?'anden-renfe':'anden';
 const first={id:renfe?'35702':'410',name:renfe?'Doce de Octubre':'Almendrales',lines:[renfe?'C5':'3'],lat:40,lon:-3.7};
 const second={id:renfe?'18000':'627',name:renfe?'Atocha':'Sol',lines:first.lines,lat:40.01,lon:-3.7};
 await page.addInitScript(({first,second,mode,storage})=>{
  if(mode==='cached')localStorage.setItem(`${storage}-stations`,JSON.stringify([first,second]));
  Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(ok,fail,options){
   if(mode==='manual'&&options.enableHighAccuracy){window.completeLocation=()=>ok({coords:{latitude:40.01,longitude:-3.7,accuracy:10}});return;}
   ok({coords:{latitude:40.01,longitude:-3.7,accuracy:mode==='manual'?1000:10}});
  }}});
 },{first,second,mode,storage});
 let releaseCatalogue;const waitCatalogue=new Promise(resolve=>releaseCatalogue=resolve);
 await page.route(`**${prefix}/stations`,async r=>{if(mode==='cached')await waitCatalogue;await r.fulfill({json:{stations:[first,second]}}).catch(()=>{});});
 await page.route(`**${prefix}/arrivals?station=*`,r=>r.fulfill({json:{station:r.request().url().includes(second.id)?second:first,fetchedAt:new Date().toISOString(),generatedAt:new Date().toISOString(),arrivals:[]}}));
 try{
  await page.goto(base+(renfe?'/renfe/':'/'));await expect(page.locator('#refresh')).toBeEnabled();await page.locator('#locate').click();
  if(mode==='cached'){await expect(page.locator('#station-name')).toHaveText(second.name);}
  else{
   await page.waitForFunction(()=>typeof window.completeLocation==='function');
   await page.locator('#station-button').click();await page.locator('#search').fill(first.name);await page.locator('.station-option').first().click();
   await page.evaluate(()=>window.completeLocation());await expect(page.locator('#locate')).toBeEnabled();
   await expect(page.locator('#station-name')).toHaveText(first.name);await expect(page.locator('#location-status')).toContainText('changed manually');
  }
 }finally{releaseCatalogue();}
});
