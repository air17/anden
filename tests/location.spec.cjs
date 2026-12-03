const {test,expect}=require('@playwright/test');
const base=process.env.APP_URL||'http://127.0.0.1:8789';
test('no install banner; explicit geolocation selects nearest station and persists',async({browser})=>{
 test.setTimeout(120000);
 const context=await browser.newContext({locale:'ru-RU',viewport:{width:390,height:844},permissions:['geolocation'],geolocation:{latitude:40.4169,longitude:-3.7035}});
 const page=await context.newPage();const errors=[];const calls=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url().includes('/api/arrivals'))calls.push(r.url())});
 await page.goto(base);await expect(page.locator('#install-tip')).toHaveCount(0);await expect(page.locator('#locate')).toBeVisible();await expect(page.locator('#refresh')).toBeEnabled({timeout:65000});
 await expect(page.locator('#station-name')).toHaveText('Almendrales');
 await page.locator('#locate').click();await expect(page.locator('#station-name')).toHaveText('Sol',{timeout:20000});
 await expect(page.locator('#station-dialog')).not.toBeVisible();await expect(page.locator('#refresh')).toBeEnabled({timeout:65000});expect(calls.some(u=>u.includes('station=627'))).toBe(true);
 await page.reload();await expect(page.locator('#station-name')).toHaveText('Sol');await expect(page.locator('#refresh')).toBeEnabled({timeout:65000});
 await context.setGeolocation({latitude:40.38423149,longitude:-3.69814468});await page.locator('#locate').click();await expect(page.locator('#station-name')).toHaveText('Almendrales',{timeout:20000});
 await expect(page.locator('#locate')).toBeEnabled();await page.screenshot({path:'artifacts/location-mobile.png',fullPage:true});expect(errors).toEqual([]);await context.close();
});
test('denied permission keeps current station and gives actionable error',async({browser})=>{
 const context=await browser.newContext({locale:'ru-RU',permissions:[]});const page=await context.newPage();await page.goto(base);await expect(page.locator('#refresh')).toBeEnabled({timeout:65000});
 await page.locator('#locate').click();await expect(page.locator('#location-status')).toContainText('Разреши доступ',{timeout:20000});await expect(page.locator('#station-name')).toHaveText('Almendrales');await expect(page.locator('#station-dialog')).not.toBeVisible();await expect(page.locator('#locate')).toBeEnabled();await context.close();
});
test('geolocation timeout keeps current station and resets button',async({page})=>{
 await page.addInitScript(()=>Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition:(ok,fail)=>fail({code:3})}}));await page.goto(base);await page.locator('#locate').click();await expect(page.locator('#location-status')).toContainText('определить местоположение');await expect(page.locator('#station-name')).toHaveText('Almendrales');await expect(page.locator('#locate')).toBeEnabled();
});
