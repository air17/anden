const {test,expect}=require('@playwright/test');
const base=process.env.APP_URL||'http://127.0.0.1:8793';
test.use({locale:'ru-RU',serviceWorkers:'block',viewport:{width:320,height:780}});
for(const renfe of [true,false])test(`open full route ${renfe?'Cercanías':'Metro'}`,async({page})=>{
 const now=Date.now(),line=renfe?'C5':'3',station={id:renfe?'35702':'410',name:renfe?'Doce de Octubre':'Almendrales',lines:[line]};
 const train={line,destination:renfe?'Orcasitas':'Moncloa',minutes:4,departureAt:new Date(now+240000).toISOString(),realtime:true};
 const stops=['Madrid-Atocha Cercanías','Méndez Álvaro P.V.','Doce de Octubre','Orcasitas'];
 const stations=renfe?[station,{id:'18000',name:'Atocha',lines:['C10','C5','C4','C4a','C4b','C2']},{id:'18003',name:'Méndez Álvaro',lines:['C10','C5']}]:[station];
 if(renfe)Object.assign(train,{routeIndex:0});
 await page.route('**/stations',r=>r.fulfill({json:{stations}}));
 await page.route('**/arrivals?*',r=>r.fulfill({json:{station,arrivals:[train],routes:[{stops,current:2,stopIds:['18000','18003','35702','35703']}],fetchedAt:new Date(now).toISOString()}}));
 await page.goto(base+(renfe?'/renfe/':'/'));
 const card=page.locator('.arrival');await card.waitFor();
 if(!renfe)expect(await card.locator('.subline').innerText()).toBe('3');
 await page.evaluate(()=>document.fonts.ready);
 const position=()=>card.evaluate(c=>[scrollY,c.getBoundingClientRect().top]);
 await card.evaluate(c=>window.scrollBy(0,c.getBoundingClientRect().top-510));
 const before=await position();await card.click({position:{x:30,y:30}});
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
 expect(await position()).toEqual(before);
 const names=card.locator('.route-name');await expect(names).toHaveCount(renfe?4:19);
 await expect(names.first()).toHaveText(renfe?stops[0]:'El Casar');await expect(names.last()).toHaveText(train.destination);
 await expect(card.locator('[aria-current="step"] .route-name')).toHaveText(station.name);
 await expect(card.locator('.forecast-hint')).toHaveCount(renfe?1:0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 if(renfe){
  const rows=card.locator('.route-stop');
  await expect(rows.first().locator('.line-badge')).toHaveText(['C2','C4a','C4b','C10']);
  await expect(rows.nth(1).locator('.line-badge')).toHaveText(['C10']);
  await expect(rows.nth(2).locator('.line-badge')).toHaveCount(0);
  expect(await rows.first().evaluate(row=>row.scrollWidth<=row.clientWidth)).toBe(true);
 }else{
  const transfers=name=>card.locator('.route-stop').filter({has:page.getByText(name,{exact:true})}).locator('.line-badge');
  await expect(transfers('Legazpi')).toHaveText(['6']);
  await expect(transfers('Sol')).toHaveText(['1','2']);
  await expect(transfers('Hospital 12 de Octubre')).toHaveCount(0);
  await expect(transfers('El Casar')).toHaveText(['12']);
  await card.evaluate(c=>c.scrollIntoView({block:'start'}));
  await page.keyboard.press('End');await expect(names.last()).toBeInViewport();
  await page.keyboard.press('Home');await expect(names.first()).toBeInViewport();
 }
 await page.keyboard.press('Escape');await expect(names.first()).toBeHidden();
 await card.locator('.destination').click();await expect(names.first()).toBeVisible();await card.locator('.destination').click();await expect(names.first()).toBeHidden();
});