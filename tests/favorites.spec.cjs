const {test,expect}=require('@playwright/test');
const START=new Date('2026-12-03T11:00:00Z').getTime(),HOUR=3600000;
const metro=[{id:'410',name:'Almendrales',lines:['3']},{id:'432',name:'Atocha',lines:['1']},{id:'433',name:'Avenida de América',lines:['4','6','7','9']}];
const renfe=[{id:'35702',name:'Doce de Octubre',lines:['C5']},{id:'18000',name:'Atocha',lines:['C1','C2','C3','C4','C4a','C4b','C5','C7','C8','C8a','C8b','C10']}];
const state=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('anden-favorites-v1')||'{}'));
async function open(page,path='/'){
 await page.clock.install({time:new Date(START)});
 // Controlled local catalog and push handlers; no external operators or push service.
 const calls=[];
 await page.addInitScript(()=>{
  window.__permissionRequests=0;let permission='default',subscription=null;
  Object.defineProperty(window,'Notification',{configurable:true,value:{get permission(){return permission},requestPermission:async()=>{window.__permissionRequests++;return permission='granted'}}});
  Object.defineProperty(window,'PushManager',{configurable:true,value:function(){}});
  const manager={getSubscription:async()=>subscription,subscribe:async()=>subscription={endpoint:'https://push.example.test/device',toJSON(){return {endpoint:this.endpoint,keys:{auth:'fake',p256dh:'fake'}}},unsubscribe:async()=>{subscription=null;return true}}};
  const registration={active:{},pushManager:manager};
  Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:{register:async()=>registration,getRegistration:async()=>registration,ready:Promise.resolve(registration),addEventListener(){}}});
 });
 await page.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.origin!=='http://127.0.0.1:8787')return route.abort();
  if(url.pathname==='/api/stations'||url.pathname==='/api/renfe/stations')return route.fulfill({json:{stations:url.pathname.includes('renfe')?renfe:metro}});
  if(url.pathname==='/api/push/config')return route.fulfill({json:{enabled:true,publicKey:'AA'}});
  if(url.pathname==='/api/push/subscriptions'){calls.push({method:route.request().method(),body:route.request().postDataJSON()});return route.fulfill({json:{ok:true}});}
  return route.continue();
 });
 await page.goto(path);
 await expect(page.locator('#refresh')).toBeEnabled();
 return calls;
}
async function select(page,name){
 await page.locator('#station-button').click();
 await page.locator('#search').fill(name);
 await page.locator('.station-option').filter({hasText:name}).first().click();
 await expect(page.locator('#station-name')).toHaveText(name);
 await expect(page.locator('#refresh')).toBeEnabled();
}
async function view(page,name,time){
 await page.clock.setSystemTime(new Date(time));
 await select(page,name);await page.clock.runFor(10010);
}
test('ignored restores, short selections and polls; four explicit hourly 10s views add Metro Atocha',async({page})=>{
 await page.setViewportSize({width:360,height:800});
 await open(page,'/?station=432');
 await expect(page.locator('#station-name')).toHaveText('Atocha');
 await page.clock.runFor(25000);
 expect((await state(page)).views||{}).toEqual({});
 await page.clock.setSystemTime(new Date(START+HOUR));
 await select(page,'Atocha');await page.clock.runFor(6000);await select(page,'Almendrales');
 expect((await state(page)).views?.['metro:432']).toBeUndefined();
 for(let i=0;i<4;i++){
  await view(page,'Atocha',START+(2+i)*(HOUR+1000));
  if(i<3){const current=await state(page);expect(current.views?.['metro:432']).toHaveLength(i+1);expect(current.stations?.['metro:432']).toBeUndefined();}
 }
 await expect(page.locator('#favorites-status')).toContainText('Atocha');
 await expect(page.locator('#favorite-toggle')).toHaveAttribute('aria-pressed','true');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.locator('#favorites-button').click();
 const dia=page.locator('#favorites-dialog');
 await expect(dia.getByRole('button',{name:'Atocha',exact:true})).toBeVisible();
 expect(await dia.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 expect(await page.evaluate(()=>window.__permissionRequests)).toBe(0);
 await dia.getByRole('button',{name:/Remove favorite station: Atocha/}).click();
 await dia.getByRole('button',{name:'Close',exact:true}).click();
 for(let i=0;i<4;i++)await view(page,'Atocha',START+(7+i)*(HOUR+1000));
 expect((await state(page)).stations?.['metro:432']).toBeUndefined();
 expect((await state(page)).removed?.['metro:432']).toBe(true);
});
test('Renfe hub not auto-added; manual add shows independent branch switches and explicit push activation',async({page})=>{
 const calls=await open(page,'/renfe/');
 for(let i=0;i<4;i++)await view(page,'Atocha',START+i*(HOUR+1000));
 expect((await state(page)).stations?.['renfe:18000']).toBeUndefined();
 await page.locator('#favorites-button').click();
 const dia=page.locator('#favorites-dialog');
 await dia.getByRole('button',{name:'Close',exact:true}).click();
 await page.locator('#favorite-toggle').click();
 await expect(page.locator('#favorite-toggle')).toHaveAttribute('aria-pressed','true');
 await expect(dia).not.toBeVisible();
 await page.locator('#favorites-button').click();
 await dia.getByRole('tab',{name:'Alerts and lines',exact:true}).click();
 await expect(dia.getByRole('checkbox',{name:'Alerts: Cercanías C4a',exact:true})).toBeChecked();
 await expect(dia.getByRole('checkbox',{name:'Alerts: Cercanías C4b',exact:true})).toBeChecked();
 expect(await page.evaluate(()=>window.__permissionRequests)).toBe(0);expect(calls).toHaveLength(0);
 await dia.getByRole('checkbox',{name:'Alerts: Cercanías C4a',exact:true}).uncheck();
 await dia.getByRole('checkbox',{name:'Alerts: Atocha · Cercanías',exact:true}).uncheck();
 await dia.getByRole('button',{name:'Activate push notifications',exact:true}).click();
 await expect.poll(()=>calls.length).toBeGreaterThan(0);
 expect(calls.at(-1).method).toBe('POST');
 expect(calls.at(-1).body.stations).toEqual([]);
 expect(calls.at(-1).body.lines).toContain('renfe:C4b');expect(calls.at(-1).body.lines).not.toContain('renfe:C4a');
 expect(calls.at(-1).body.token).toMatch(/^[a-zA-Z0-9_-]{43}$/);
 expect(await page.evaluate(()=>window.__permissionRequests)).toBe(1);
 await dia.getByRole('checkbox',{name:'Alerts: Cercanías C4b',exact:true}).uncheck();
 await expect.poll(()=>calls.at(-1)?.body.lines?.includes('renfe:C4b')).toBe(false);
 // Direct station star must update an already active subscription, without
 // a second permission prompt; remembered per-line switches still apply.
 await dia.getByRole('button',{name:'Close',exact:true}).click();
 await page.locator('#favorite-toggle').click();
 await expect.poll(()=>calls.at(-1)?.body.lines).toEqual([]);
 await page.locator('#favorite-toggle').click();
 await expect.poll(()=>calls.at(-1)?.body.stations).toEqual(['renfe:18000']);
 expect(calls.at(-1).body.lines).not.toContain('renfe:C4a');
 expect(calls.at(-1).body.lines).not.toContain('renfe:C4b');
 expect(await page.evaluate(()=>window.__permissionRequests)).toBe(1);
 await page.locator('#favorites-button').click();
 await dia.getByRole('tab',{name:'Alerts and lines',exact:true}).click();
 await dia.getByRole('button',{name:'Turn off push notifications',exact:true}).click();
 await expect.poll(()=>calls.at(-1)?.method).toBe('DELETE');
});

test('a view interrupted by a hidden tab or another modal never qualifies',async({page})=>{
 await open(page);
 await select(page,'Atocha');await page.clock.runFor(5000);
 await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});
 await page.clock.runFor(15000);
 await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new Event('visibilitychange'));});
 await page.clock.runFor(15000);
 expect((await state(page)).views?.['metro:432']).toBeUndefined();
 await select(page,'Atocha');await page.clock.runFor(5000);
 await page.locator('#station-button').click();await page.clock.runFor(8000);
 await page.locator('#close-dialog').click();await page.clock.runFor(10000);
 expect((await state(page)).views?.['metro:432']).toBeUndefined();
});


test('catalog refresh clears retired favorites from the dialog and sends the remaining watches',async({page})=>{
 await page.addInitScript(()=>localStorage.setItem('anden-favorites-v1',JSON.stringify({stations:{
  'metro:410':{network:'metro',id:'410',name:'Almendrales (old)',lines:['3'],enabled:true},
  'metro:999':{network:'metro',id:'999',name:'Retired Metro station',lines:['9'],enabled:true},
  'renfe:35702':{network:'renfe',id:'35702',name:'Doce de Octubre',lines:['C5'],enabled:true},
 },lines:{},removed:{},views:{}})));
 const calls=await open(page);
 await page.locator('#favorites-button').click();
 const dia=page.locator('#favorites-dialog');
 await expect(dia.getByRole('button',{name:'Almendrales',exact:true})).toBeVisible();
 await expect(dia.getByText('Retired Metro station')).toHaveCount(0);
 await expect(dia.getByRole('link',{name:'Doce de Octubre'})).toBeVisible();
 await dia.getByRole('tab',{name:'Alerts and lines',exact:true}).click();
 await dia.getByRole('button',{name:'Activate push notifications',exact:true}).click();
 await expect.poll(()=>calls.at(-1)?.body?.stations).toEqual(['metro:410','renfe:35702']);
 expect(calls.at(-1).body.lines).toEqual(['metro:3','renfe:C5']);
});


test('header opener stays neutral; current-station star toggles without opening the dialog',async({page},testInfo)=>{
 await page.setViewportSize({width:390,height:844});
 const calls=await open(page,'/renfe/');
 const opener=page.locator('#favorites-button'),star=page.locator('#favorite-toggle'),dialog=page.locator('#favorites-dialog');
 const iconStyle=()=>opener.evaluate(e=>({color:getComputedStyle(e).color,starFill:getComputedStyle(e.querySelector('path')).fill}));
 const initial=await iconStyle();
 await expect(opener).toHaveAttribute('aria-label','Favorites');
 await expect(opener).not.toHaveAttribute('aria-pressed',/./);
 await expect(star).toHaveAttribute('aria-pressed','false');
 const dim=await page.locator('#station-button').boundingBox();
 expect(dim.width).toBeGreaterThan(210);
 await star.click();
 await expect(star).toHaveAttribute('aria-pressed','true');
 await expect(star).toHaveAccessibleName('Remove favorite station: Doce de Octubre');
 await expect(dialog).not.toBeVisible();
 expect(await iconStyle()).toEqual(initial);
 expect((await state(page)).stations['renfe:35702'].name).toBe('Doce de Octubre');
 await testInfo.attach('mobile-station-controls',{body:await page.screenshot(),contentType:'image/png'});
 await opener.click();
 await expect(dialog).toBeVisible();
 expect(await iconStyle()).toEqual(initial);
 await expect(dialog.getByRole('tab',{name:'Stations · 1'})).toHaveAttribute('aria-selected','true');
 await expect(dialog.getByRole('button',{name:'Doce de Octubre',exact:true})).toBeVisible();
 await expect(dialog.getByRole('checkbox')).toHaveCount(0);
 const box=await dialog.boundingBox();
 expect(Math.abs(box.y+box.height-844)).toBeLessThanOrEqual(2);
 expect(box.width).toBeGreaterThanOrEqual(388);
 await testInfo.attach('mobile-favorites-sheet',{body:await page.screenshot(),contentType:'image/png'});
 const listTab=dialog.getByRole('tab',{name:'Stations · 1'});
 await listTab.focus();await page.keyboard.press('ArrowRight');
 await expect(dialog.getByRole('tab',{name:'Alerts and lines'})).toHaveAttribute('aria-selected','true');
 await expect(dialog.getByRole('checkbox',{name:'Alerts: Doce de Octubre · Cercanías'})).toBeVisible();
 await expect(dialog.getByRole('button',{name:'Activate push notifications'})).toBeEnabled();
 await page.keyboard.press('Home');
 await expect(listTab).toHaveAttribute('aria-selected','true');
 await dialog.getByRole('button',{name:'Close',exact:true}).click();
 await select(page,'Atocha');
 await expect(star).toHaveAttribute('aria-pressed','false');
 await select(page,'Doce de Octubre');
 await expect(star).toHaveAttribute('aria-pressed','true');
 await star.click();
 await expect(star).toHaveAttribute('aria-pressed','false');
 expect((await state(page)).removed['renfe:35702']).toBe(true);
 await star.click();
 expect((await state(page)).removed['renfe:35702']).toBeUndefined();
 await expect(star).toHaveAttribute('aria-pressed','true');
 expect(calls).toHaveLength(0);
 expect(await page.evaluate(()=>window.__permissionRequests)).toBe(0);
 await page.reload();
 await expect(star).toHaveAttribute('aria-pressed','true');
});

test('favorites controls fit 320px and desktop; cross-network list navigation retains identity',async({page}, testInfo)=>{
 await page.setViewportSize({width:320,height:760});await open(page);
 const star=page.locator('#favorite-toggle'),opener=page.locator('#favorites-button'),dialog=page.locator('#favorites-dialog');
 await star.click();
 await select(page,'Avenida de América');
 await expect(star).toHaveAttribute('aria-pressed','false');
 expect(await page.locator('.station-choice').evaluate(e=>e.children.length)).toBe(2);
 expect((await page.locator('#station-button').boundingBox()).width).toBeGreaterThan(175);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 const top=await opener.boundingBox();expect(top.x+top.width).toBeLessThanOrEqual(320);
 await opener.click();expect(await dialog.evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);
 await dialog.getByRole('button',{name:'Close'}).click();
 await page.goto('/renfe/');
 await expect(star).toHaveAttribute('aria-pressed','false');
 await star.click();
 await opener.click();
 await expect(dialog.getByRole('link',{name:'Almendrales',exact:true})).toHaveAttribute('href','/?station=410');
 await dialog.getByRole('link',{name:'Almendrales',exact:true}).click();
 await expect(page.locator('#station-name')).toHaveText('Almendrales');
 await expect(star).toHaveAttribute('aria-pressed','true');
 await page.setViewportSize({width:1024,height:840});
 await opener.click();
 const box=await dialog.boundingBox();
 expect(box.width).toBeLessThanOrEqual(520);
 expect(Math.abs(box.x+box.width/2-512)).toBeLessThanOrEqual(2);
 expect(box.y+box.height).toBeLessThan(840);
 await testInfo.attach('desktop-favorites-dialog',{body:await page.screenshot(),contentType:'image/png'});
});
