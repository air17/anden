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
 await expect(guide).toContainText('Add your favorite stations there (browser favorites may not carry over)');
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
