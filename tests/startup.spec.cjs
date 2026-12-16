const {test,expect}=require('@playwright/test');
const base=process.env.APP_URL||'http://127.0.0.1:8793';
test.use({locale:'ru-RU',serviceWorkers:'block'});
for(const path of ['/','/renfe/'])for(const cause of ['stale module','blocked fonts','failed script'])test(`startup ${cause} ${path}`,async({page})=>{
 if(cause==='stale module')await page.route('**/utils.mjs',r=>r.fulfill({contentType:'text/javascript',body:'export const stale=true;'}));
 if(cause==='blocked fonts')await page.route('https://fonts.googleapis.com/**',()=>{});
 if(cause==='failed script')await page.route('**/app.mjs*',r=>r.abort());
 const api=page.waitForRequest('**/arrivals?station=*',{timeout:4500}).catch(()=>null);
 await page.goto(base+path,{waitUntil:'commit'});
 if(cause==='failed script'){
  await expect(page.locator('#arrivals')).not.toContainText('Consultando',{timeout:12000});
  await expect(page.locator('#arrivals a')).toBeVisible();return;
 }
 expect(await api).toBeTruthy();
 await expect(page.locator('html')).toHaveAttribute('lang','ru');
});
