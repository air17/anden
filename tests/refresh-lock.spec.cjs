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
