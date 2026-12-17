const {test,expect}=require('@playwright/test');
const base=process.env.APP_URL||'http://127.0.0.1:8793';
test('no admin control or unsigned management access for visitors',async({page})=>{
 await page.goto(base);await expect(page.locator('#admin-open')).toHaveCount(0);
 const res=await page.request.post(base+'/api/admin',{headers:{Origin:new URL(base).origin},data:{action:'status'}});
 expect(res.status()).toBe(403);
});
test('local enrollment binds only one browser and survives reload',async({page,browser})=>{
 test.skip(!process.env.ANDEN_TEST_TOKEN||!base.startsWith('http://127.0.0.1:'),'local, isolated enrollment only');
 const activate=base+'/#activate='+process.env.ANDEN_TEST_TOKEN;
 await page.setViewportSize({width:320,height:780});await page.goto(activate);
 await page.getByText('Привязать этот браузер').click();
 const panel=page.locator('#anden-admin');await expect(panel).toContainText('Обновить всё');
 expect(new URL(page.url()).hash).toBe('');
 expect(await page.evaluate(()=>new Promise(resolve=>{const db=indexedDB.open('anden-device');db.onsuccess=()=>{const req=db.result.transaction('keys').objectStore('keys').get('owner');req.onsuccess=()=>resolve(req.result.privateKey.extractable);};}))).toBe(false);
 expect(await panel.evaluate(n=>n.scrollWidth<=n.clientWidth)).toBe(true);
 await panel.screenshot({path:'artifacts/admin-local.png'});
 await page.getByText('Обновить всё').click();await expect(panel).toContainText('Обновляем');
 await page.keyboard.press('Escape');await page.reload();await expect(page.locator('main > #admin-open:last-child')).toBeVisible();
 await page.locator('#admin-open').screenshot({path:'artifacts/admin-button.png'});
 await page.goto(base+'/renfe/');await page.locator('#admin-open').click();await expect(panel).toContainText('Каталоги');
 const stranger=await browser.newPage();await stranger.goto(activate);await stranger.getByText('Привязать этот браузер').click();
 await expect(stranger.locator('#anden-admin')).toContainText('Нет доступа');await expect(stranger.locator('#admin-open')).toBeHidden();await stranger.close();
});
