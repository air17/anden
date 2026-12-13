const {test,expect}=require('@playwright/test');
const base=process.env.APP_URL||'http://127.0.0.1:8793';
for(const path of ['/','/renfe/'])test(`install only on browser offer ${path}`,async({page})=>{
 await page.setViewportSize({width:320,height:780});
 await page.goto(base+path);
 const button=page.locator('#install-app');
 await expect(button).toHaveCount(1);await expect(button).toBeHidden();
 const offer=()=>page.evaluate(()=>{
  const e=new Event('beforeinstallprompt',{cancelable:true});
  e.prompt=async()=>{window.calls=(window.calls||0)+1;return {outcome:'dismissed'}};
  return !window.dispatchEvent(e);
 });
 expect(await offer()).toBe(true);await expect(button).toBeVisible();await expect(button).toHaveText('');
 await page.locator('#language-select').selectOption('en');await expect(button).toHaveAccessibleName('Install Andén');
 expect((await button.boundingBox()).width).toBe(44);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await button.click();await expect(button).toBeHidden();expect(await page.evaluate(()=>window.calls)).toBe(1);
 await offer();await expect(button).toBeVisible();await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));await offer();await expect(button).toBeHidden();
});
test('standalone never offers installation',async({page})=>{
 await page.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true}));await page.goto(base+'/');
 await page.evaluate(()=>window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'),{prompt:async()=>{}})));
 await expect(page.locator('#install-app')).toBeHidden();
});
