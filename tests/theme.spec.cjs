const {test,expect}=require('@playwright/test');
const base=process.env.APP_URL||'http://127.0.0.1:8793';
test.use({locale:'ru-RU',colorScheme:'dark',viewport:{width:360,height:800}});
test('system switches live; overrides persist across boards, admin and tabs',async({page,context})=>{
 const theme=page.locator('#theme-select');
 const check=async(p,dark)=>{
  await expect(p.locator('html')).toHaveCSS('color-scheme',dark?'dark':'light');
  await expect(p.locator('meta[name=theme-color]')).toHaveAttribute('content',dark?'#101b25':'#f6f5f1');
  expect(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 };
 await page.goto(base,{waitUntil:'domcontentloaded'});await expect(theme).toHaveValue('auto',{timeout:2200});
 await check(page,true);await expect(page.locator('.station-panel')).toHaveCSS('background-color','rgb(26, 42, 55)');
 await page.emulateMedia({colorScheme:'light'});await check(page,false);
 await theme.selectOption('dark');await check(page,true);
 const other=await context.newPage();await other.goto(base+'/admin/',{waitUntil:'domcontentloaded'});await check(other,true);
 await other.locator('#theme-select').selectOption('light');await check(page,false);
 await page.goto(base+'/renfe/',{waitUntil:'domcontentloaded'});await expect(theme).toHaveValue('light');await check(page,false);
 await page.emulateMedia({colorScheme:'dark'});await check(page,false);await theme.selectOption('auto');await check(page,true);
 for(const [lang,label] of Object.entries({ru:'Тема',en:'Theme',es:'Tema',uk:'Тема',zh:'主题',fr:'Thème'})){
  await page.locator('#language-select').selectOption(lang);await expect(page.locator('label[for=theme-select]')).toHaveText(label);
 }
 await page.reload({waitUntil:'domcontentloaded'});await check(page,true);
});
test('offline theme and unavailable storage',async({page,context})=>{
 await page.goto(base);await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
 await page.locator('#theme-select').selectOption('light');await context.setOffline(true);
 await page.reload({waitUntil:'domcontentloaded'});await expect(page.locator('#theme-select')).toHaveValue('light');
 await page.locator('#theme-select').selectOption('dark');await expect(page.locator('html')).toHaveCSS('color-scheme','dark');
 await context.setOffline(false);await page.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw Error('disabled')}}));
 await page.reload({waitUntil:'domcontentloaded'});await expect(page.locator('#theme-select')).toHaveValue('auto');
 await page.locator('#theme-select').selectOption('light');await expect(page.locator('html')).toHaveCSS('color-scheme','light');
});
