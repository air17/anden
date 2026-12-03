const {test,expect}=require('@playwright/test');
const base=process.env.APP_URL||'http://127.0.0.1:8789';
test('manual language override persists; Auto restores browser priority; offline switch',async({browser})=>{
 test.setTimeout(90000);const context=await browser.newContext({locale:'fr-FR',viewport:{width:390,height:844},serviceWorkers:'allow'});
 await context.addInitScript(()=>Object.defineProperty(navigator,'languages',{get:()=>['de-DE','ca-ES-valencia','fr-CA']}));
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 // Test-only forecast: the language switch should re-render the same card.
 const arrivalsURL='**/api/arrivals?station=410';
 await page.route(arrivalsURL,route=>route.fulfill({json:{station:{id:'410',name:'Almendrales'},
  updatedAt:'14:34:56',fetchedAt:new Date().toISOString(),
  arrivals:[{line:'3',destination:'Moncloa',minutes:4,generatedAt:'2026-07-01T12:34:56Z'}]
 }}));
 await page.goto(base);
 await expect(page.locator('#language-select')).toBeVisible({timeout:5000});await expect(page.locator('html')).toHaveAttribute('lang','es');await expect(page.locator('#language-select')).toHaveValue('auto');
 await page.locator('#language-select').selectOption('uk');await expect(page.locator('html')).toHaveAttribute('lang','uk');await expect(page.locator('.section-heading h2')).toHaveText('Найближчі поїзди');await expect(page.locator('#station-name')).toHaveText('Almendrales');
 await page.reload();await expect(page.locator('html')).toHaveAttribute('lang','uk');await expect(page.locator('#language-select')).toHaveValue('uk');
 await expect(page.locator('#refresh')).toBeEnabled();await page.locator('#language-select').selectOption('en');await expect(page.locator('#refresh-label')).toHaveText('Refresh');await page.locator('.arrival').first().click();await expect(page.locator('.forecast-hint').first()).toContainText('Prediction issued');
 await page.locator('#station-button').click();await expect(page.locator('#dialog-title')).toHaveText('Metro station');await page.locator('#close-dialog').click();await page.locator('#language-select').selectOption('auto');await expect(page.locator('html')).toHaveAttribute('lang','es');
 await page.evaluate(()=>navigator.serviceWorker.ready);await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);await page.unroute(arrivalsURL);await context.setOffline(true);await page.locator('#language-select').selectOption('fr');await expect(page.locator('html')).toHaveAttribute('lang','fr');await page.reload();await expect(page.locator('html')).toHaveAttribute('lang','fr');await expect(page.locator('#language-select')).toHaveValue('fr');
 expect(errors).toEqual([]);await context.close();
});
test('updated train icon is installed in manifest and header',async({page})=>{
 await page.goto(base);await expect(page.locator('.brand-mark')).toBeVisible();const data=await page.evaluate(async()=>{const m=await (await fetch('/manifest.webmanifest')).json();return {manifest:m,images:await Promise.all(m.icons.map(async icon=>({url:icon.src,status:(await fetch(icon.src)).status})))}});expect(data.images.every(i=>i.status===200&&i.url.includes('icon-train'))).toBe(true);expect(data.manifest.icons.some(i=>i.purpose==='maskable')).toBe(true);await page.screenshot({path:'artifacts/new-branding.png',fullPage:true});
});
