const {test,expect}=require('@playwright/test');
const base=process.env.APP_URL||'http://127.0.0.1:8793';
for(const [name,path,key,age,first,shown,expected] of [
 ['previous Metro user','/renfe/','anden-snapshot-410',7200000,false,false,true],
 ['previous Cercanías user','/','anden-renfe-snapshot-35702',3600000,true,false,true],
 ['recent visit','/','anden-snapshot-588',3599999,false,false,false],
 ['already invited','/','anden-snapshot-588',7200000,true,true,false],
 ['future snapshot','/','anden-snapshot-588',-60000,false,false,false]
])test(`pre-feature install: ${name}`,async({page})=>{
 const now=Date.parse('2026-12-13T10:00:00Z');await page.clock.setFixedTime(new Date(now));
 await page.addInitScript(({key,age,first,shown,now})=>{
  localStorage.setItem('anden-snapshot-999','broken');
  localStorage.setItem(key,JSON.stringify({fetchedAt:new Date(now-age).toISOString(),arrivals:[]}));
  if(first)localStorage.setItem('anden-first-visit',String(now-1000));
  if(shown)localStorage.setItem('anden-install-invited','1');
 },{key,age,first,shown,now});
 await page.goto(base+path);await expect(page.locator('#install-return')).toBeHidden();
 await page.evaluate(()=>window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'),{prompt:async()=>{}})));
 await expect(page.locator('#install-app')).toBeVisible();
 await expect(page.locator('#install-return')).toBeVisible({visible:expected});
 if(!shown)expect(await page.evaluate(()=>Number(localStorage.getItem('anden-first-visit')))).toBe(Math.min(now,now-age));
});
