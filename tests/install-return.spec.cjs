const {test,expect}=require('@playwright/test');
const base=process.env.APP_URL||'http://127.0.0.1:8793';
const start=Date.parse('2026-12-01T10:00:00Z');
const offer=page=>page.evaluate(()=>{
 const event=new Event('beforeinstallprompt',{cancelable:true});
 event.prompt=async()=>{window.calls=(window.calls||0)+1;return {outcome:'dismissed'}};
 window.dispatchEvent(event);
});
for(const action of ['close','install','installed'])test(`return install: ${action}`,async({page})=>{
 await page.setViewportSize({width:320,height:780});await page.clock.setFixedTime(new Date(start));
 await page.goto(base+'/');const box=page.locator('#install-return');await offer(page);await expect(box).toBeHidden();
 await page.clock.setFixedTime(new Date(start+3599999));await page.reload();await offer(page);await expect(box).toBeHidden();
 await page.clock.setFixedTime(new Date(start+3600000));await offer(page);await expect(box).toBeHidden();
 await page.goto(base+'/renfe/');await expect(box).toBeHidden();await offer(page);await expect(box).toBeVisible();
 expect(await page.evaluate(()=>window.calls||0)).toBe(0);
 for(const lang of ['fr','es','uk','zh','ru','en']){
  await page.locator('#language-select').selectOption(lang);
  await expect(page.locator('#install-confirm')).toHaveText(await page.locator('#install-app').getAttribute('aria-label'));
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 }
 if(action==='installed')await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));
 else await page.locator(action==='close'?'#install-dismiss':'#install-confirm').click();
 await expect(box).toBeHidden();expect(await page.evaluate(()=>window.calls||0)).toBe(action==='install'?1:0);
 if(action==='close')await expect(page.locator('#install-app')).toBeVisible();
 else await expect(page.locator('#install-app')).toBeHidden();
 await page.goto(base+'/');await offer(page);await expect(box).toBeHidden();
});
