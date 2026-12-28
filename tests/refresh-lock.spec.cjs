const {test,expect}=require('@playwright/test');
const fs=require('node:fs'),zlib=require('node:zlib'),path=require('node:path');
const origin='http://127.0.0.1:8787';
const catalogue=JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname,'../data/bus-catalogue.json.gz'))));
for(const network of ['metro','renfe','bus'])test(network+': icon-only refresh unlocks at actual remaining cache deadline',async({page})=>{
 const bus=network==='bus',renfe=network==='renfe';
 const station=renfe?{id:'35702',name:'Doce de Octubre',lines:['C5']}:{id:'410',name:'Almendrales',lines:['3']};
 const stamp=new Date('2026-12-03T11:00:00Z');
 await page.clock.install({time:new Date(stamp.getTime()-1000)});
 await page.clock.pauseAt(stamp);
 let requests=0,release,fail=false;
 if(bus)await page.addInitScript(()=>localStorage.setItem('anden-bus-map','closed'));
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();
  if(u.pathname==='/api/bus/stops')return r.fulfill({json:catalogue});
  if(u.pathname.endsWith('/stations'))return r.fulfill({json:{stations:[station]}});
  if(u.pathname.endsWith('/arrivals')){
   requests++;
   if(fail){await new Promise(resolve=>{release=resolve;});return r.fulfill({status:502,json:{error:'fixture'}});}
   const data=bus?{stop:u.searchParams.get('stop'),asOf:stamp.toISOString(),source:'ok',arrivals:[{line:'86',destination:'Atocha',at:new Date(stamp.getTime()+120000).toISOString()}]}:
    {station,updatedAt:'12:00:00',fetchedAt:stamp.toISOString(),arrivals:[{line:renfe?'C5':'3',destination:'Atocha',minutes:2,...(renfe?{departureAt:new Date(stamp.getTime()+120000).toISOString(),realtime:true}:{} )}]};
   return r.fulfill({json:data,headers:{'X-Anden-Refresh-After-Ms':'4000'}});
  }
  return r.continue();
 });
 await page.goto(bus?'/bus/?stop=6_785':renfe?'/renfe/':'/metro/');
 const button=page.locator(bus?'#bus-refresh':'#refresh'), icon=button.locator('svg');
 await expect(page.locator(bus?'.bus-row':'.arrival').first()).toBeVisible();
 await expect(button).toHaveAttribute('aria-busy','false');
 await expect(button).toBeDisabled();await expect(button).toHaveText('');
 await expect(button).toHaveAccessibleName('Refresh');
 await expect(icon).toHaveCSS('animation-name','none');
 await page.clock.runFor(3999);await expect(button).toBeDisabled();
 await button.evaluate(b=>b.click());expect(requests).toBe(1);
 await page.clock.runFor(1);await expect(button).toBeEnabled();
 // Locale changes must not restart the deadline or imply a request is running.
 await page.locator('#language-select').selectOption('ru');
 await expect(button).toHaveAccessibleName('Обновить');await expect(button).toBeEnabled();
 fail=true;
 await button.evaluate(b=>b.click());await expect(button).toHaveAttribute('aria-busy','true');
 await expect(button).toBeDisabled();await expect.poll(()=>typeof release).toBe('function');
 await expect(icon).toHaveCSS('animation-name','spin');
 release();await expect(button).toHaveAttribute('aria-busy','false');await expect(button).toBeEnabled();
 expect(requests).toBe(2);
});

test('switching stations bypasses the previous station cache lock',async({page})=>{
 const stations=[{id:'410',name:'Almendrales',lines:['3']},{id:'627',name:'Sol',lines:['1','2','3']}];
 const requests=[];
 await page.route('**/*',r=>{
  const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();
  if(u.pathname==='/api/stations')return r.fulfill({json:{stations}});
  if(u.pathname==='/api/arrivals'){
   const station=stations.find(s=>s.id===u.searchParams.get('station'));requests.push(station.id);
   return r.fulfill({headers:{'X-Anden-Refresh-After-Ms':'12000'},json:{station,updatedAt:'12:00:00',fetchedAt:new Date().toISOString(),arrivals:[{line:'3',destination:'Moncloa',minutes:2}]}});
  }
  return r.continue();
 });
 await page.goto('/metro/');
 const button=page.locator('#refresh');
 await expect(page.locator('.arrival').first()).toBeVisible();
 await expect(button).toHaveAttribute('aria-busy','false');await expect(button).toBeDisabled();
 await page.locator('#station-button').click();await page.locator('#search').fill('Sol');
 await page.locator('.station-option').filter({hasText:'Sol'}).click();
 await expect(page.locator('#station-name')).toHaveText('Sol');
 await expect.poll(()=>requests).toEqual(['410','627']);
 await expect(button).toHaveAttribute('aria-busy','false');await expect(button).toBeDisabled();
});

for(const network of ['metro','renfe','bus'])test(network+': signed owner override is opt-in and fails closed on revocation',async({page})=>{
 const bus=network==='bus',renfe=network==='renfe';
 const station=renfe?{id:'35702',name:'Doce de Octubre',lines:['C5']}:{id:'410',name:'Almendrales',lines:['3']};
 const stamp=new Date();
 let enabled=false,revoked=false;
 const requests=[];
 const crypto=require('node:crypto');
 if(bus)await page.addInitScript(()=>localStorage.setItem('anden-bus-map','closed'));
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();
  if(u.pathname==='/api/admin')return r.fulfill({json:{refreshOverride:enabled}});
  if(u.pathname==='/api/bus/stops')return r.fulfill({json:catalogue});
  if(u.pathname.endsWith('/stations'))return r.fulfill({json:{stations:[station]}});
  if(u.pathname.endsWith('/arrivals')){
   const header=r.request().headers()['x-anden-refresh-authorization'];
   requests.push({header,path:u.pathname+u.search});
   if(header&&revoked)return r.fulfill({status:403,json:{code:'REFRESH_OVERRIDE_FORBIDDEN'}});
   const data=bus?{stop:u.searchParams.get('stop'),asOf:stamp.toISOString(),source:'ok',arrivals:[{line:'86',destination:'Atocha',at:new Date(stamp.getTime()+120000).toISOString()}]}:
    {station,updatedAt:'12:00:00',fetchedAt:stamp.toISOString(),arrivals:[{line:renfe?'C5':'3',destination:'Atocha',minutes:2,...(renfe?{departureAt:new Date(stamp.getTime()+120000).toISOString(),realtime:true}:{} )}]};
   // A configured lifetime above the old 15 s maximum must still lock the button.
   return r.fulfill({json:data,headers:{'X-Anden-Refresh-After-Ms':'25000'}});
  }
  return r.continue();
 });
 // A real nonextractable WebCrypto key, used by the same device.mjs as production.
 await page.goto('/robots.txt');
 await page.evaluate(async()=>{
  const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
  await new Promise((resolve,reject)=>{
   const open=indexedDB.open('anden-device',1);
   open.onupgradeneeded=()=>open.result.createObjectStore('keys');
   open.onerror=()=>reject(open.error);
   open.onsuccess=()=>{const db=open.result,tx=db.transaction('keys','readwrite');tx.objectStore('keys').put(pair,'owner');tx.oncomplete=()=>{db.close();resolve();};tx.onabort=()=>reject(tx.error);};
  });
 });
 await page.goto(bus?'/bus/?stop=6_785':renfe?'/renfe/':'/metro/');
 const button=page.locator(bus?'#bus-refresh':'#refresh');
 await expect(page.locator('#admin-open')).toBeVisible();
 await expect(page.locator(bus?'.bus-row':'.arrival').first()).toBeVisible();
 await expect(button).toHaveAttribute('aria-busy','false');await expect(button).toBeDisabled();
 expect(requests).toHaveLength(1);expect(requests[0].header).toBeUndefined();
 enabled=true;
 await page.evaluate(()=>window.dispatchEvent(new StorageEvent('storage',{key:'anden-admin-refresh-revision'})));
 await expect(button).toBeEnabled();
 await button.click();
 await expect.poll(()=>requests.length).toBe(2);
 await expect(button).toHaveAttribute('aria-busy','false');await expect(button).toBeEnabled();
 const proof=JSON.parse(requests[1].header);
 expect(proof.action).toBe('refreshBoard');expect(proof.token).toBe(requests[1].path);
 const pub=Buffer.from(proof.public,'base64');
 const key=crypto.createPublicKey({key:{kty:'EC',crv:'P-256',x:pub.subarray(1,33).toString('base64url'),y:pub.subarray(33).toString('base64url')},format:'jwk'});
 const message=Buffer.from(`anden:1:${proof.action}:${proof.ts}:${proof.nonce}:${proof.public}:${proof.token}`);
 expect(crypto.verify('sha256',message,{key,dsaEncoding:'ieee-p1363'},Buffer.from(proof.signature,'base64'))).toBe(true);
 revoked=true;
 await button.click();
 await expect.poll(()=>requests.length).toBe(4);
 expect(JSON.parse(requests[2].header).nonce).not.toBe(proof.nonce);
 expect(requests[3].header).toBeUndefined();
 await expect(button).toHaveAttribute('aria-busy','false');await expect(button).toBeDisabled();
});
