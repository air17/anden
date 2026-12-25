const {test,expect}=require('@playwright/test');
const phone='Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1';
const mac='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15';
const now=Date.parse('2026-12-01T10:00:00Z');
test.use({viewport:{width:390,height:844},userAgent:phone});
test.beforeEach(async({page,baseURL})=>{await page.route('**/*',r=>new URL(r.request().url()).origin===new URL(baseURL).origin?r.continue():r.abort());});
const banner=page=>page.locator('#install-return');
const manual=page=>page.locator('#install-app');
const sheet=page=>page.getByRole('dialog',{name:/Add Andén/});
for(const path of ['/','/renfe/'])test('first iPhone visit: immediate manual guide, no invitation '+path,async({page})=>{
 await page.goto(path);await expect(banner(page)).toBeHidden();
 await expect(manual(page)).toHaveText('Install Andén');await manual(page).click();
 const guide=sheet(page);await expect(guide).toBeVisible();
 await expect(guide.getByRole('listitem')).toHaveCount(3);
 await expect(guide).toContainText('enable push notifications about closures');
 await expect(guide).toContainText('Check your station and line subscriptions there (browser subscriptions may not carry over)');
 await expect(guide).toContainText('Add to Home Screen');await expect(guide).toContainText('Open as Web App');
 await expect(guide.locator('h2')).toBeFocused();
 await page.keyboard.press('Escape');await expect(guide).toBeHidden();await expect(manual(page)).toBeFocused();
 for(const lang of ['es','fr','uk','ru','zh']){await page.locator('#language-select').selectOption(lang);await manual(page).click();const modal=page.locator('#ios-install-guide');await expect(modal).not.toContainText('Home Screen');await modal.getByRole('button').click();}
});
test('existing snapshot, even from the other network, gets one closure invitation',async({page})=>{
 await page.clock.setFixedTime(new Date(now));await page.addInitScript(now=>localStorage.setItem('anden-renfe-snapshot-35702',JSON.stringify({fetchedAt:new Date(now-3600000).toISOString()})),now);
 await page.goto('/');await expect(banner(page)).toBeVisible();await expect(banner(page)).toContainText('Closure alerts');
 await page.locator('#install-confirm').click();await expect(sheet(page)).toBeVisible();await sheet(page).getByRole('button',{name:'Done'}).click();await expect(sheet(page)).toBeHidden();
 await page.goto('/renfe/');await expect(banner(page)).toBeHidden();await expect(manual(page)).toBeVisible();
});
test('only re-entry at one hour qualifies; dismiss keeps manual installation',async({page})=>{
 await page.clock.setFixedTime(new Date(now));await page.goto('/');await expect(banner(page)).toBeHidden();
 await page.clock.setFixedTime(new Date(now+3599999));await page.reload();await expect(banner(page)).toBeHidden();
 await page.clock.setFixedTime(new Date(now+3600000));await expect(banner(page)).toBeHidden();
 await page.goto('/renfe/');await expect(banner(page)).toBeVisible();await page.locator('#install-dismiss').click();await expect(manual(page)).toBeVisible();
 await page.reload();await expect(banner(page)).toBeHidden();
});
test('installed app does not show controls',async({page})=>{
 await page.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true}));await page.goto('/');
 await expect(manual(page)).toBeHidden();await expect(banner(page)).toBeHidden();
});
test('blocked storage keeps manual guide, never repeatedly auto-prompts',async({page})=>{
 await page.addInitScript(()=>{Storage.prototype.getItem=()=>{throw new DOMException('Denied','SecurityError')};});
 await page.goto('/');await expect(banner(page)).toBeHidden();await manual(page).click();await expect(sheet(page)).toBeVisible();
});
test('older iOS explains the notification minimum',async({page})=>{
 await page.addInitScript(ua=>Object.defineProperty(navigator,'userAgent',{value:ua}),phone.replace('17_0','16_3'));
 await page.goto('/');await manual(page).click();await expect(sheet(page)).toContainText('16.4 or later');await expect(sheet(page).locator('.ios-note')).toBeHidden();
});
test('desktop-mode iPad works; a normal Mac still waits for a native offer',async({page})=>{
 await page.addInitScript(mac=>{Object.defineProperty(navigator,'userAgent',{value:mac});Object.defineProperty(navigator,'platform',{value:'MacIntel'});Object.defineProperty(navigator,'maxTouchPoints',{value:location.pathname==='/renfe/'?5:0});},mac);
 await page.goto('/');await expect(manual(page)).toBeHidden();
 await page.evaluate(()=>window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'),{prompt:async()=>window.didPrompt=true})));await manual(page).click();
 expect(await page.evaluate(()=>window.didPrompt)).toBe(true);await expect(page.locator('#ios-install-guide')).toHaveCount(0);
 await page.goto('/renfe/');await manual(page).click();await expect(sheet(page)).toBeVisible();
 await expect(sheet(page)).toContainText('16.4 or later');
 await expect(sheet(page)).not.toContainText('enable push notifications about closures');
 await expect(sheet(page)).toContainText('enable notifications if available');
});
for(const version of ['16.3','17.0'])test('desktop mode iPad without OS version conservatively explains push support '+version,async({page})=>{
 await page.clock.setFixedTime(new Date(now));
 await page.addInitScript(({ua,now})=>{
  Object.defineProperty(navigator,'userAgent',{value:ua});
  Object.defineProperty(navigator,'platform',{value:'MacIntel'});
  Object.defineProperty(navigator,'maxTouchPoints',{value:5});
  localStorage.setItem('anden-renfe-snapshot-35702',JSON.stringify({fetchedAt:new Date(now-3600000).toISOString()}));
 },{ua:mac.replace('Version/17.0','Version/'+version),now});
 await page.goto('/');await expect(banner(page)).toBeVisible();
 await expect(banner(page)).toContainText('16.4 or later');
 await expect(banner(page)).not.toContainText('Closure alerts');
 await page.locator('#install-confirm').click();await expect(sheet(page)).toContainText('16.4 or later');
 await expect(sheet(page)).toContainText('enable notifications if available');
});

async function pushEnvironment(page, options={}){
 const http=[];
 await page.route('**/api/push/**',route=>{
  const path=new URL(route.request().url()).pathname;
  http.push([route.request().method(),path]);
  return route.fulfill({json:path.endsWith('/config')?{enabled:true,publicKey:'AA'}:{ok:true}});
 });
 await page.addInitScript(options=>{
  if(options.ua)Object.defineProperty(navigator,'userAgent',{value:options.ua});
  if(options.macTouch!==undefined){
   Object.defineProperty(navigator,'platform',{value:'MacIntel'});
   Object.defineProperty(navigator,'maxTouchPoints',{value:options.macTouch});
  }
  if(options.standalone)Object.defineProperty(navigator,'standalone',{value:true});
  if(options.displayStandalone){
   const media=window.matchMedia.bind(window);
   window.matchMedia=q=>{const m=media(q);if(q.includes('display-mode: standalone'))Object.defineProperty(m,'matches',{value:true});return m;};
  }
  window.__pushProbe={permission:0,subscribe:0,read:0};
  let permission=options.permission||'default',subscription=null;
  Object.defineProperty(window,'Notification',{configurable:true,value:options.noAPI?undefined:{
   get permission(){return permission;},requestPermission:async()=>{++window.__pushProbe.permission;return permission='granted';}
  }});
  Object.defineProperty(window,'PushManager',{configurable:true,value:function(){}});
  const manager={getSubscription:async()=>{++window.__pushProbe.read;return subscription;},
   subscribe:async()=>{++window.__pushProbe.subscribe;return subscription={endpoint:'https://push.example.test/device',toJSON(){return {endpoint:this.endpoint,keys:{auth:'fake',p256dh:'fake'}}}};}};
  const registration={active:{},pushManager:manager};
  Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:{register:async()=>registration,getRegistration:async()=>registration,ready:Promise.resolve(registration),addEventListener(){}}});
  if(options.stored)localStorage.setItem('anden-push-v1',JSON.stringify({active:true,endpoint:'https://push.example.test/device',token:'fake'}));
 },options);
 return http;
}
async function alerts(page,path='/'){
 await page.goto(path);
 await page.locator('#subscriptions-button').click();
 const d=page.locator('#subscriptions-dialog');
 return d;
}
for(const [path,opts] of [['/',{stored:true}],['/renfe/',{noAPI:true}]]){
 test('push CTA in iPhone browser opens existing localized guide, never permission or HTTP '+path,async({page})=>{
  const http=await pushEnvironment(page,opts);
  const d=await alerts(page,path);
  const button=d.getByRole('button',{name:'Activate push notifications',exact:true});
  await expect(button).toBeEnabled();await button.focus();await page.keyboard.press('Enter');
  const g=sheet(page);await expect(g).toBeVisible();await expect(d).not.toBeVisible();
  await expect(g).toContainText('browser tab');await expect(g).toContainText('Home Screen');
  await expect(g.getByRole('listitem')).toHaveCount(3);await expect(g.locator('h2')).toBeFocused();
  await page.keyboard.press('Escape');await expect(g).toBeHidden();
  await expect(page.locator('#subscriptions-button')).toBeFocused();
  await manual(page).click();await expect(sheet(page)).toBeVisible();
  await expect(sheet(page).locator('.ios-summary')).not.toContainText('browser tab');
  expect(http).toEqual([]);expect(await page.evaluate(()=>window.__pushProbe)).toEqual({permission:0,subscribe:0,read:0});
 });
}
for(const [name,opts,explanation] of [
 ['iPad/unknown OS',{ua:mac,macTouch:5},'16.4 or later'],
 ['older iOS',{ua:phone.replace('17_0','16_3')},'does not support web push']
]){
 test(name+' browser can open guide without promising push',async({page})=>{
  const http=await pushEnvironment(page,opts),d=await alerts(page);
  await d.getByRole('button',{name:'Activate push notifications'}).click();
  await expect(sheet(page)).toContainText(explanation);
  await sheet(page).getByRole('button',{name:'Done'}).click();
  await expect(page.locator('#subscriptions-button')).toBeFocused();
  expect(http).toEqual([]);expect(await page.evaluate(()=>window.__pushProbe.permission)).toBe(0);
 });
}
for(const mode of ['standalone','displayStandalone'])test('installed supported iOS uses existing explicit permission and subscription path: '+mode,async({page})=>{
 const http=await pushEnvironment(page,{[mode]:true}),d=await alerts(page);
 const button=d.getByRole('button',{name:'Activate push notifications'});
 await expect(button).toBeEnabled();expect(await page.evaluate(()=>window.__pushProbe.permission)).toBe(0);
 await button.click();await expect(d.getByRole('button',{name:'Turn off push notifications'})).toBeEnabled();
 expect(http).toContainEqual(['POST','/api/push/subscriptions']);
 expect(await page.evaluate(()=>window.__pushProbe.permission)).toBe(1);
 expect(await page.evaluate(()=>window.__pushProbe.subscribe)).toBe(1);
 await expect(page.locator('#ios-install-guide')).toHaveCount(0);
});
for(const [name,opts,msg] of [
 ['denied standalone',{standalone:true,permission:'denied'},'Permission blocked'],
 ['legacy standalone',{standalone:true,ua:phone.replace('17_0','16_3')},'does not support web push'],
 ['unsupported non-iOS',{ua:mac,macTouch:0,noAPI:true},'This browser does not support push notifications']
]){
 test(name+' does not misroute a disabled action to the installation guide',async({page})=>{
  const http=await pushEnvironment(page,opts),d=await alerts(page);
  await expect(d.getByRole('button',{name:'Activate push notifications'})).toBeDisabled();
  await expect(d.locator('.subscriptions-content')).toContainText(msg);
  if(name!=='denied standalone')expect(http).toEqual([]);
  expect(await page.evaluate(()=>window.__pushProbe.permission)).toBe(0);
 });
}

const guideLabels={
 es:['Compartir','Añadir a pantalla de inicio','Abrir como app web','Añadir'],
 en:['Share','Add to Home Screen','Open as Web App','Add'],
 fr:['Partager','Sur l’écran d’accueil','Ouvrir comme app web','Ajouter'],
 ru:['Поделиться','На экран «Домой»','Открыть как веб-приложение','Добавить'],
 uk:['Поширити','На Початковий екран','Відкрити як вебпрограму','Додати'],
 zh:['共享','添加到主屏幕','作为网页 App 打开','添加']
};
for(const [width,height,theme] of [[320,568,'dark'],[390,844,'light']]){
 test('illustrated guide: all six UI languages without horizontal clipping at '+width,async({page},testInfo)=>{
  await page.setViewportSize({width,height});await pushEnvironment(page);await page.goto('/');
  await page.locator('#theme-select').selectOption(theme);
  for(const [lang,[share,home,webApp,add]] of Object.entries(guideLabels)){
   await page.locator('#language-select').selectOption(lang);
   await page.locator('#subscriptions-button').click();
   await page.locator('.subscriptions-content [data-subscription-focus="push"]').click();
   const guide=page.locator('#ios-install-guide'),art=guide.locator('.ios-mini');
   await expect(guide).toBeVisible();
   await expect(art).toHaveCount(3);await expect(guide.getByRole('listitem')).toHaveCount(3);
   await expect(art.nth(0).locator('.ios-mini-caption')).toHaveText(share);
   await expect(art.nth(1).locator('.ios-mini-action')).toHaveText(home);
   await expect(art.nth(2).locator('.ios-mini-webapp')).toHaveText(webApp);
   await expect(art.nth(2).locator('.ios-mini-add')).toHaveText(add);
   for(const n of [0,1,2])await expect(art.nth(n)).toHaveAttribute('aria-hidden','true');
   // The illustrations simulate OS controls. They must not be additional tab stops.
   await expect(guide.getByRole('button')).toHaveCount(1);
   const fit=await guide.evaluate(g=>({
    noOverflow:[g,...g.querySelectorAll('.ios-mini,.ios-steps li')].every(e=>e.scrollWidth<=e.clientWidth+1),
    cards:[...g.querySelectorAll('.ios-steps li')].map(e=>{const r=e.getBoundingClientRect();return [r.top,r.bottom];})
   }));
   expect(fit.noOverflow).toBe(true);
   expect(fit.cards[0][1]).toBeLessThanOrEqual(fit.cards[1][0]);
   expect(fit.cards[1][1]).toBeLessThanOrEqual(fit.cards[2][0]);
   if(width===390){
    // Evidence from the real fixture browser, not pre-rendered product assets.
    const bottom=await guide.evaluate(g=>g.getBoundingClientRect().bottom);
    expect(fit.cards[2][1]).toBeLessThanOrEqual(bottom+1);
    expect(await guide.locator('.ios-done').evaluate(e=>e.getBoundingClientRect().bottom)).toBeLessThanOrEqual(bottom+1);
    await page.screenshot({path:testInfo.outputPath('ios-guide-'+lang+'.png')});
   }
   await guide.locator('.ios-done').click();await expect(guide).toBeHidden();
  }
 });
}
test('bus notification panel uses the same localized iOS installation guide',async({page})=>{
 const requests=await pushEnvironment(page);
 const drawer=await alerts(page,'/bus/');
 const activate=drawer.getByRole('button',{name:'Activate push notifications'});
 await expect(activate).toBeEnabled();
 await activate.click();
 await expect(sheet(page)).toBeVisible();
 await expect(sheet(page)).toContainText('Home Screen');
 expect(await page.evaluate(()=>window.__pushProbe.permission)).toBe(0);
 expect(requests).toEqual([]);
 await sheet(page).getByRole('button',{name:'Done'}).click();
 await expect(sheet(page)).toBeHidden();
 await expect(page.locator('#subscriptions-button')).toBeFocused();
});
