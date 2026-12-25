const {test,expect}=require('@playwright/test');

// The other fixture suites deliberately block workers; this one exercises real
// installation and a cold offline navigation with both operator shells.
test.use({serviceWorkers:'allow',viewport:{width:720,height:800},hasTouch:true,
 userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1'});
test('the installed worker caches both boards and all three integrated features',async({page,context,baseURL})=>{
 const origin=new URL(baseURL).origin;
 await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 // Chromium can fire the native install event; real iOS does not.
 await page.addInitScript(()=>window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();e.stopImmediatePropagation()},{capture:true}));
 await page.goto('/');
 await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
 await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
 const assets=await page.evaluate(async()=>{
  const keys=(await caches.keys()).filter(k=>k.startsWith('anden-shell-'));
  if(keys.length!==1)return [];
  return (await (await caches.open(keys[0])).keys()).map(r=>new URL(r.url).pathname);
 });
 for(const path of ['/','/metro/','/renfe/','/subscriptions.mjs','/install-ios.mjs','/install-ios.css','/wide-route.mjs','/network-copy.mjs','/operator-emt-blue.png','/operator-emt-white.png'])expect(assets).toContain(path);
 await context.setOffline(true);
 for(const path of ['/renfe/','/']){
  await page.goto(path,{waitUntil:'domcontentloaded'});
  await expect(page.locator('html')).toHaveAttribute('data-started','true');
  await page.locator('#subscriptions-button').click();await expect(page.locator('#subscriptions-dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Install Andén',exact:true}).click();await expect(page.locator('#ios-install-guide')).toBeVisible();
  await page.keyboard.press('Escape');
 }
});
