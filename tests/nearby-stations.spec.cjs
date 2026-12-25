
const {test,expect}=require('@playwright/test');
const at=m=>40+m/6371000*180/Math.PI;
async function setup(page,network,distances,accuracy){
 const renfe=network==='renfe',prefix=renfe?'/api/renfe':'/api',storage=renfe?'anden-renfe':'anden';
 const rows=(renfe?[['35702','Doce de Octubre',['C5']],['18000','Atocha',['C3','C4']],['98305','Villaverde Bajo',['C3']]]:
  [['410','Almendrales',['3']],['627','Sol',['1','2','3']],['433','Avenida de América',['4','6','7','9']]]).map(([id,name,lines],index)=>({id,name,lines,lat:at(distances[index]),lon:-3.7}));
 await page.route('**'+prefix+'/stations',r=>r.fulfill({json:{stations:rows}}));
 await page.route('**'+prefix+'/arrivals?*',r=>r.fulfill({json:{
  station:rows.find(s=>s.id===new URL(r.request().url()).searchParams.get('station'))||rows[0],
  fetchedAt:new Date().toISOString(),generatedAt:new Date().toISOString(),arrivals:[]}}));
 await page.addInitScript(accuracy=>{
  window.geoCalls=[];
  Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition(ok,fail,options){
   window.geoCalls.push(options);
   ok({coords:{latitude:40,longitude:-3.7,accuracy:options.enableHighAccuracy?accuracy[1]:accuracy[0]}});
  }}});
 },accuracy);
 await page.goto(renfe?'/renfe/':'/metro/');
 await expect.poll(()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k+'-stations')||'[]').length,storage)).toBe(3);
 await expect(page.locator('#station-name')).toHaveText(rows[0].name);
 return rows;
}
for(const network of ['metro','renfe']){
 test(network+' nearby alternatives: selection, cancellation, strict threshold, persistence',async({page})=>{
  const rows=await setup(page,network,[300,390,401],[15,15]),dialog=page.locator('#nearby-station-dialog');
  await page.setViewportSize({width:320,height:780});
  await page.locator('#locate').click();await expect(dialog).toBeVisible();
  expect(await page.evaluate(()=>window.geoCalls.length)).toBe(1);
  const choices=dialog.locator('.nearby-station-choice');
  await expect(choices).toHaveCount(2);
  await expect(choices.first()).toContainText(rows[0].name);
  await expect(choices.first().locator('.nearby-distance')).toHaveText('300 m');
  await expect(choices.nth(1).locator('.nearby-distance')).toHaveText('390 m');
  for(const line of rows[1].lines)await expect(choices.nth(1).locator('.line-badge').filter({hasText:line}).first()).toBeVisible();
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await expect(page.locator('#station-name')).toHaveText(rows[0].name);
  await page.keyboard.press('Escape');await expect(dialog).toBeHidden();
  await expect(page.locator('#station-name')).toHaveText(rows[0].name);
  await page.locator('#language-select').selectOption('ru');
  await page.locator('#locate').click();await expect(dialog).toBeVisible();
  await expect(dialog.locator('h2')).toHaveText('Ближайшие станции');
  await choices.nth(1).click();await expect(dialog).toBeHidden();
  await expect(page.locator('#station-name')).toHaveText(rows[1].name);
  await page.reload();await expect(page.locator('#station-name')).toHaveText(rows[1].name);
 });
 test(network+' unambiguous closest station is selected without a modal',async({page})=>{
  const rows=await setup(page,network,[600,300,401],[10,10]);
  await page.locator('#locate').click();await expect(page.locator('#station-name')).toHaveText(rows[1].name);
  await expect(page.locator('#nearby-station-dialog')).toBeHidden();
  expect(await page.evaluate(()=>window.geoCalls.length)).toBe(1);
 });
 test(network+' coarse location is refined before showing close alternatives',async({page})=>{
  const rows=await setup(page,network,[300,350,380],[500,20]);
  await page.locator('#locate').click();await expect(page.locator('#nearby-station-dialog')).toBeVisible();
  await expect(page.locator('#nearby-station-list button')).toHaveCount(3);
  expect(await page.evaluate(()=>window.geoCalls.map(c=>c.enableHighAccuracy))).toEqual([false,true]);
  await expect(page.locator('#nearby-station-warning')).toBeHidden();
  await expect(page.locator('#station-name')).toHaveText(rows[0].name);
 });
}
test('inaccurate estimate is clearly labelled and never silently selects a station',async({page})=>{
 const rows=await setup(page,'metro',[300,340,500],[500,500]);
 await page.locator('#locate').click();await expect(page.locator('#nearby-station-dialog')).toBeVisible();
 await expect(page.locator('#nearby-station-warning')).toBeVisible();
 await expect(page.locator('#station-name')).toHaveText(rows[0].name);
 await page.locator('#nearby-station-close').click();await expect(page.locator('#station-name')).toHaveText(rows[0].name);
});
