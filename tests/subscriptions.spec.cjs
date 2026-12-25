const {test,expect}=require('@playwright/test');
const START=new Date('2026-12-03T11:00:00Z').getTime(),HOUR=3600000;
const metro=[{id:'410',name:'Almendrales',lines:['3']},{id:'432',name:'Atocha',lines:['1']},{id:'433',name:'Avenida de América',lines:['4','6','7','9']}];
const renfe=[{id:'35702',name:'Doce de Octubre',lines:['C5']},{id:'18000',name:'Atocha',lines:['C1','C2','C3','C4','C4a','C4b','C5','C7','C8','C8a','C8b','C10']}];
const state=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('anden-subscriptions-v2')||'{}'));
async function open(page,path='/',existingPush=false){
 await page.clock.install({time:new Date(START)});
 // Controlled local catalog and push handlers; no external operators or push service.
 const calls=[];
 await page.addInitScript(existingPush=>{
  window.__permissionRequests=0;window.__newSubscriptions=0;let permission=existingPush?'granted':'default',subscription=null;
  Object.defineProperty(window,'Notification',{configurable:true,value:{get permission(){return permission},requestPermission:async()=>{window.__permissionRequests++;return permission='granted'}}});
  Object.defineProperty(window,'PushManager',{configurable:true,value:function(){}});
  const make=()=>({endpoint:'https://push.example.test/device',toJSON(){return {endpoint:this.endpoint,keys:{auth:'fake',p256dh:'fake'}}},unsubscribe:async()=>{subscription=null;return true}});
  if(existingPush){
   subscription=make();if(!localStorage.getItem('anden-push-v1'))localStorage.setItem('anden-push-v1',JSON.stringify({active:true,endpoint:subscription.endpoint,token:'existing-device-owner'}));
  }
  const manager={getSubscription:async()=>subscription,subscribe:async()=>{window.__newSubscriptions++;return subscription=make()}};
  const registration={active:{},pushManager:manager};
  Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:{register:async()=>registration,getRegistration:async()=>registration,ready:Promise.resolve(registration),addEventListener(){}}});
 },existingPush);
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
 await expect(page.locator('#subscriptions-status')).toContainText('Atocha');
 await expect(page.locator('#subscription-toggle')).toHaveAttribute('aria-pressed','true');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.locator('#subscriptions-button').click();
 const dia=page.locator('#subscriptions-dialog');
 await expect(dia.getByRole('button',{name:'Atocha',exact:true})).toBeVisible();
 expect(await dia.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 expect(await page.evaluate(()=>window.__permissionRequests)).toBe(0);
 await dia.getByRole('button',{name:/Remove station subscription: Atocha/}).click();
 await dia.getByRole('button',{name:'Close',exact:true}).click();
 for(let i=0;i<4;i++)await view(page,'Atocha',START+(7+i)*(HOUR+1000));
 expect((await state(page)).stations?.['metro:432']).toBeUndefined();
 expect((await state(page)).removed?.['metro:432']).toBe(true);
});
test('Renfe hub not auto-added; manual add shows independent branch switches and explicit push activation',async({page})=>{
 const calls=await open(page,'/renfe/');
 for(let i=0;i<4;i++)await view(page,'Atocha',START+i*(HOUR+1000));
 expect((await state(page)).stations?.['renfe:18000']).toBeUndefined();
 await page.locator('#subscriptions-button').click();
 const dia=page.locator('#subscriptions-dialog');
 await dia.getByRole('button',{name:'Close',exact:true}).click();
 await page.locator('#subscription-toggle').click();
 await expect(page.locator('#subscription-toggle')).toHaveAttribute('aria-pressed','true');
 await expect(dia).not.toBeVisible();
 await page.locator('#subscriptions-button').click();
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
 // Direct station bell must update an already active subscription, without
 // a second permission prompt; remembered per-line switches still apply.
 await dia.getByRole('button',{name:'Close',exact:true}).click();
 await page.locator('#subscription-toggle').click();
 await expect.poll(()=>calls.at(-1)?.body.lines).toEqual([]);
 await page.locator('#subscription-toggle').click();
 await expect.poll(()=>calls.at(-1)?.body.stations).toEqual(['renfe:18000']);
 expect(calls.at(-1).body.lines).not.toContain('renfe:C4a');
 expect(calls.at(-1).body.lines).not.toContain('renfe:C4b');
 expect(await page.evaluate(()=>window.__permissionRequests)).toBe(1);
 await page.locator('#subscriptions-button').click();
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


test('catalog refresh clears retired stations from the dialog and sends the remaining watches',async({page})=>{
 await page.addInitScript(()=>localStorage.setItem('anden-favorites-v1',JSON.stringify({stations:{
  'metro:410':{network:'metro',id:'410',name:'Almendrales (old)',lines:['3'],enabled:true},
  'metro:999':{network:'metro',id:'999',name:'Retired Metro station',lines:['9'],enabled:true},
  'renfe:35702':{network:'renfe',id:'35702',name:'Doce de Octubre',lines:['C5'],enabled:true},
 },lines:{},removed:{},views:{}})));
 const calls=await open(page);
 await page.locator('#subscriptions-button').click();
 const dia=page.locator('#subscriptions-dialog');
 await expect(dia.getByRole('button',{name:'Almendrales',exact:true})).toBeVisible();
 await expect(dia.getByText('Retired Metro station')).toHaveCount(0);
 await expect(dia.getByRole('link',{name:'Doce de Octubre'})).toBeVisible();
 await dia.getByRole('button',{name:'Activate push notifications',exact:true}).click();
 await expect.poll(()=>calls.at(-1)?.body?.stations).toEqual(['metro:410','renfe:35702']);
 expect(calls.at(-1).body.lines).toEqual(['metro:3','renfe:C5']);
});


test('header opener stays neutral; current-station bell toggles without opening the dialog',async({page},testInfo)=>{
 await page.emulateMedia({reducedMotion:'reduce'});await page.setViewportSize({width:390,height:844});
 const calls=await open(page,'/renfe/');
 const opener=page.locator('#subscriptions-button'),bell=page.locator('#subscription-toggle'),dialog=page.locator('#subscriptions-dialog');
 const iconStyle=()=>opener.evaluate(e=>({color:getComputedStyle(e).color,bellFill:getComputedStyle(e.querySelector('path')).fill}));
 const initial=await iconStyle();
 await expect(opener).toHaveAttribute('aria-label','Notifications');
 await expect(opener).not.toHaveAttribute('aria-pressed',/./);
 await expect(bell).toHaveAttribute('aria-pressed','false');
 const dim=await page.locator('#station-button').boundingBox();
 expect(dim.width).toBeGreaterThan(210);
 await bell.click();
 await expect(bell).toHaveAttribute('aria-pressed','true');
 await expect(bell).toHaveAccessibleName('Remove station subscription: Doce de Octubre');
 await expect(dialog).not.toBeVisible();
 expect(await iconStyle()).toEqual(initial);
 expect((await state(page)).stations['renfe:35702'].name).toBe('Doce de Octubre');
 await testInfo.attach('mobile-station-controls',{body:await page.screenshot(),contentType:'image/png'});
 await opener.click();
 await expect(dialog).toBeVisible();
 expect(await iconStyle()).toEqual(initial);
 await expect(dialog.getByRole('heading',{name:'Stations · 1'})).toBeVisible();
 await expect(dialog.getByRole('button',{name:'Doce de Octubre',exact:true})).toBeVisible();
 await expect(dialog.getByRole('checkbox',{name:'Alerts: Doce de Octubre · Cercanías'})).toBeVisible();
 await expect.poll(async()=>{const r=await dialog.boundingBox();return Math.abs(r.x+r.width-(await page.evaluate(()=>innerWidth)))<1;}).toBe(true);
 const box=await dialog.boundingBox();
 expect(Math.abs(box.x+box.width-390)).toBeLessThanOrEqual(1);expect(box.x).toBeGreaterThan(0);
 expect(box.y).toBe(0);expect(box.height).toBe(844);
 await testInfo.attach('mobile-subscriptions-drawer',{body:await page.screenshot(),contentType:'image/png'});
 await dialog.getByRole('button',{name:'Metro',exact:true}).focus();await page.keyboard.press('Enter');
 await expect(dialog.getByRole('button',{name:'Metro',exact:true})).toHaveAttribute('aria-pressed','true');
 await expect(dialog.getByRole('button',{name:'Activate push notifications'})).toBeEnabled();
 await dialog.getByRole('button',{name:'Close',exact:true}).click();
 await select(page,'Atocha');
 await expect(bell).toHaveAttribute('aria-pressed','false');
 await select(page,'Doce de Octubre');
 await expect(bell).toHaveAttribute('aria-pressed','true');
 await bell.click();
 await expect(bell).toHaveAttribute('aria-pressed','false');
 expect((await state(page)).removed['renfe:35702']).toBe(true);
 await bell.click();
 expect((await state(page)).removed['renfe:35702']).toBeUndefined();
 await expect(bell).toHaveAttribute('aria-pressed','true');
 expect(calls).toHaveLength(0);
 expect(await page.evaluate(()=>window.__permissionRequests)).toBe(0);
 await page.reload();
 await expect(bell).toHaveAttribute('aria-pressed','true');
});

test('subscription controls fit 320px and desktop; cross-network list navigation retains identity',async({page}, testInfo)=>{
 await page.emulateMedia({reducedMotion:'reduce'});await page.setViewportSize({width:320,height:760});await open(page);
 const bell=page.locator('#subscription-toggle'),opener=page.locator('#subscriptions-button'),dialog=page.locator('#subscriptions-dialog');
 await bell.click();
 await select(page,'Avenida de América');
 await expect(bell).toHaveAttribute('aria-pressed','false');
 expect(await page.locator('.station-choice').evaluate(e=>e.children.length)).toBe(2);
 expect((await page.locator('#station-button').boundingBox()).width).toBeGreaterThan(175);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 const top=await opener.boundingBox();expect(top.x+top.width).toBeLessThanOrEqual(320);
 await opener.click();expect(await dialog.evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);
 await dialog.getByRole('button',{name:'Close'}).click();
 await page.goto('/renfe/');
 await expect(bell).toHaveAttribute('aria-pressed','false');
 await bell.click();
 await opener.click();
 await expect(dialog.getByRole('link',{name:'Almendrales',exact:true})).toHaveAttribute('href','/metro/?station=410');
 await dialog.getByRole('link',{name:'Almendrales',exact:true}).click();
 await expect(page.locator('#station-name')).toHaveText('Almendrales');
 await expect(bell).toHaveAttribute('aria-pressed','true');
 await page.setViewportSize({width:1024,height:840});
 await opener.click();
 await expect.poll(async()=>{const r=await dialog.boundingBox();return Math.abs(r.x+r.width-(await page.evaluate(()=>innerWidth)))<1;}).toBe(true);
 const box=await dialog.boundingBox();
 expect(box.width).toBeLessThanOrEqual(520);
 expect(Math.abs(box.x+box.width-1024)).toBeLessThanOrEqual(1);
 expect(box.y).toBe(0);expect(box.height).toBe(840);
 await testInfo.attach('desktop-subscriptions-drawer',{body:await page.screenshot(),contentType:'image/png'});
});

test('migrated choices, independent line subscription and durable deletion survive reload with zero permission requests',async({page})=>{
 await page.setViewportSize({width:320,height:680});await page.emulateMedia({colorScheme:'dark'});
 await page.addInitScript(()=>{if(!localStorage.getItem('anden-subscriptions-v2'))localStorage.setItem('anden-favorites-v1',JSON.stringify({
  stations:{'metro:410':{name:'Almendrales',lines:['3'],enabled:true},'renfe:35702':{name:'Doce de Octubre',lines:['C5'],enabled:false}},lines:{'renfe:C5':false},removed:{'metro:432':true},views:{}
 }));});
 const calls=await open(page);const drawer=page.locator('#subscriptions-dialog'),opener=page.locator('#subscriptions-button');
 const control=key=>drawer.locator('[data-subscription-focus="'+key+'"]');
 await opener.click();await control('add:metro:10').click();
 await expect(control('line:metro:10')).toBeChecked();
 await control('remove:metro:3').click();
 await expect(control('line:metro:3')).toHaveCount(0);await expect(control('station:metro:410')).toBeChecked();
 await page.reload();await opener.click();await expect(control('add:metro:3')).toBeVisible();await expect(control('line:metro:10')).toBeChecked();
 await control('network:renfe').click();await expect(control('station:renfe:35702')).not.toBeChecked();await expect(control('line:renfe:C5')).not.toBeChecked();
 await control('add:renfe:C10').click();await expect(control('line:renfe:C10')).toBeChecked();
 const order=await drawer.locator('input[data-subscription-focus^="line:"]').evaluateAll(els=>els.map(e=>e.dataset.subscriptionFocus));
 expect(order).toEqual(['line:renfe:C10','line:renfe:C5']);
 expect(await drawer.evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);
 await control('open:metro:410').click();await expect(drawer).not.toBeVisible();await expect(page.locator('#station-name')).toHaveText('Almendrales');
 expect(calls).toEqual([]);expect(await page.evaluate(()=>window.__permissionRequests)).toBe(0);
});

test('already subscribed device migrates enabled watches using original ownership, without prompting or renewing',async({page})=>{
 await page.addInitScript(()=>{if(!localStorage.getItem('anden-subscriptions-v2'))localStorage.setItem('anden-favorites-v1',JSON.stringify({stations:{'metro:410':{name:'Almendrales',lines:['3'],enabled:true}},lines:{'metro:3':false}}));});
 const calls=await open(page,'/',true);
 await expect.poll(()=>calls.filter(c=>c.method==='POST').length).toBeGreaterThan(0);
 expect(calls.at(-1).body).toMatchObject({token:'existing-device-owner',subscription:{endpoint:'https://push.example.test/device'},stations:['metro:410'],lines:[]});
 expect(await page.evaluate(()=>[window.__permissionRequests,window.__newSubscriptions])).toEqual([0,0]);
 expect(calls.some(c=>c.method==='DELETE')).toBe(false);
});

for(const path of ['/','/renfe/'])test('notification drawer slides out right before closing, including Escape and backdrop '+path,async({page})=>{
 await page.setViewportSize({width:390,height:844});await open(page,path);
 const drawer=page.locator('#subscriptions-dialog'),opener=page.locator('#subscriptions-button');
 async function show(){
  await opener.click();
  await expect.poll(()=>drawer.evaluate(d=>Math.abs(d.getBoundingClientRect().right-innerWidth)<1)).toBe(true);
 }
 await show();
 const motion=await drawer.evaluate(d=>{
  const before=d.getBoundingClientRect();
  d.querySelector('.close').click();
  const exit=d.getAnimations().find(a=>a.animationName==='subscriptions-exit');
  if(!exit)return {open:d.open,animation:false};
  exit.pause();exit.currentTime=100;
  const mid=d.getBoundingClientRect();
  const result={open:d.open,animation:true,dx:mid.left-before.left,width:before.width,backdrop:getComputedStyle(d,'::backdrop').animationName};
  exit.play();return result;
 });
 expect(motion.open).toBe(true);expect(motion.animation).toBe(true);
 expect(motion.dx).toBeGreaterThan(0);expect(motion.dx).toBeLessThan(motion.width);
 expect(motion.backdrop).toBe('subscriptions-backdrop-exit');
 await expect(drawer).toBeHidden();await expect(opener).toBeFocused();
 for(const dismiss of [()=>page.keyboard.press('Escape'),()=>page.mouse.click(5,400)]){
  await show();
  await drawer.evaluate(d=>{window.__drawerExit=false;function started(e){if(e.animationName==='subscriptions-exit'){window.__drawerExit=d.open;d.removeEventListener('animationstart',started);}}d.addEventListener('animationstart',started);});
  await dismiss();
  await expect(drawer).toBeHidden();await expect(opener).toBeFocused();
  expect(await page.evaluate(()=>window.__drawerExit)).toBe(true);
 }
 await page.emulateMedia({reducedMotion:'reduce'});await show();
 expect(await drawer.evaluate(d=>{d.querySelector('.close').click();return d.open;})).toBe(false);
 await expect(opener).toBeFocused();
});
