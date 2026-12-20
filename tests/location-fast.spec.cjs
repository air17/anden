const {test,expect}=require('@playwright/test');
const base=process.env.APP_URL||'http://127.0.0.1:8793';
test.use({locale:'en-GB',serviceWorkers:'block'});
for(const network of ['metro','renfe'])for(const scenario of ['fast','refine','imprecise','denied','retry','refineDenied','refineTimeout'])test(`${network} geolocation: ${scenario}`,async({page})=>{
 const renfe=network==='renfe',prefix=renfe?'/api/renfe':'/api';
 const first={id:renfe?'35702':'410',name:renfe?'Doce de Octubre':'Almendrales',lines:[renfe?'C5':'3'],lat:40,lon:-3.7};
 const second={id:renfe?'18000':'627',name:renfe?'Atocha':'Sol',lines:first.lines,lat:40.01,lon:-3.7};
 await page.route(`**${prefix}/stations`,r=>r.fulfill({json:{stations:[first,second]}}));
 await page.route(`**${prefix}/arrivals?station=*`,r=>r.fulfill({json:{station:r.request().url().includes(second.id)?second:first,fetchedAt:new Date().toISOString(),generatedAt:new Date().toISOString(),arrivals:[]}}));
 await page.addInitScript(scenario=>{
  window.geoCalls=[];
  Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(ok,fail,options){
   window.geoCalls.push(options);
   if(scenario==='denied')return fail({code:1});
   if(scenario==='retry'&&window.geoCalls.length===1)return fail({code:3});
   if(scenario==='refineDenied'&&window.geoCalls.length===2)return fail({code:1});
   if(scenario==='refineTimeout'&&window.geoCalls.length===2)return fail({code:3});
   const accuracy=scenario==='imprecise'||(['refine','refineDenied','refineTimeout'].includes(scenario)&&window.geoCalls.length===1)?1000:10;
   ok({coords:{latitude:40.01,longitude:-3.7,accuracy}});
  }}});
 },scenario);
 await page.goto(base+(renfe?'/renfe/':'/'));
 await expect(page.locator('#lines [data-line]')).toHaveCount(1);
 expect(await page.evaluate(()=>window.geoCalls.length)).toBe(0);
 await expect(page.locator('#refresh')).toBeEnabled();await page.locator('#locate').click();
 await expect(page.locator('#locate')).toBeEnabled();
 if(['fast','refine','retry'].includes(scenario))await expect(page.locator('#location-status')).toBeHidden({timeout:800});
 const calls=await page.evaluate(()=>window.geoCalls);
 expect(calls[0]).toEqual({enableHighAccuracy:false,timeout:4000,maximumAge:30000});
 if(['refine','imprecise','retry','refineDenied','refineTimeout'].includes(scenario)){
  expect(calls).toHaveLength(2);expect(calls[1]).toEqual({enableHighAccuracy:true,timeout:15000,maximumAge:0});
 }else expect(calls).toHaveLength(1);
 if(scenario==='imprecise'){
  await expect(page.locator('#station-name')).toHaveText(first.name);
  await expect(page.locator('#location-status')).toContainText('too imprecise');
 }else if(scenario==='refineTimeout'){
  await expect(page.locator('#station-name')).toHaveText(first.name);await expect(page.locator('#location-status')).toContainText('location');
 }else if(scenario==='denied'||scenario==='refineDenied'){
  await expect(page.locator('#station-name')).toHaveText(first.name);await expect(page.locator('#location-status')).toContainText('Allow location');
 }else await expect(page.locator('#station-name')).toHaveText(second.name);
});
