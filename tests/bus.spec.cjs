const {test,expect}=require('@playwright/test');
const fs=require('node:fs'),zlib=require('node:zlib'),path=require('node:path');
const root=path.resolve(__dirname,'..'),catalogue=JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(root,'data/bus-catalogue.json.gz'))));
const recorded=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/bus-operator.json')));
async function data(page){
 await page.route('**/api/bus/stops',r=>r.fulfill({json:catalogue}));
 await page.route('**/api/bus/arrivals?*',async r=>{
  const code=new URL(r.request().url()).searchParams.get('stop');
  const raw=recorded[code]?.stopTimes;
  const now=Date.now();const asOf=new Date(now).toISOString();
  // Relative times from recorded boards. No live operator calls in CI.
  const arrivals=(raw?.times?.Time||[]).map(t=>({line:t.line.shortDescription,destination:t.destinationStop.name,at:new Date(now+Date.parse(t.time)-Date.parse(raw.actualDate)).toISOString(),vehicle:!!t.codVehicle}));
  await r.fulfill({json:{stop:code,asOf,arrivals}});
 });
 await page.route('https://tile.openstreetmap.org/**',r=>r.abort());
}
test('blue board distinguishes official predictions from unconfirmed CRTM times',async({page})=>{
 await data(page);let source='emt';const now=new Date().toISOString();
 await page.route('**/api/bus/arrivals?*',r=>r.fulfill({json:{source,stop:'6_78',asOf:now,arrivals:[{at:new Date(Date.now()+71000).toISOString(),line:'45',destination:'REINA VICTORIA'}]}}));
 await page.goto('/bus/?stop=6_510');
 const labels=page.locator('#board-status');await expect(labels).toContainText('EMT estimate');await expect(labels).toContainText('Powered by EMT de Madrid');
 await expect(page.locator('#arrivals-list')).toContainText('REINA VICTORIA');await expect(labels.getByRole('link')).toHaveCount(0);
 source='crtm';await page.locator('#bus-refresh').click();
 await expect(labels).toContainText('CRTM time · unconfirmed');await expect(labels.getByRole('link')).toHaveText('Check EMT · stop 78');
 await expect(labels.getByRole('link')).toHaveAttribute('href','https://www.emtmadrid.es/EMTBUS/MiBus');
 await expect(labels).not.toContainText('EMT estimate');
});
test('bus is unlisted on both rail shells, bus deep link has return tabs',async({page})=>{
 const requests=[];page.on('request',r=>requests.push(r.url()));
 for(const route of ['/','/renfe/']){await page.goto(route);await expect(page.locator('.network-nav a')).toHaveCount(2);await expect(page.locator('.network-nav a[href="/bus/"]')).toHaveCount(0);}
 expect(requests.some(u=>u.includes('/bus/'))).toBeFalsy();
 await data(page);await page.goto('/bus/');await expect(page.locator('.network-nav a')).toHaveCount(3);await expect(page.locator('meta[name=robots]')).toHaveAttribute('content',/noindex/);
 await page.locator('.network-nav a[href="/renfe/"]').click();await expect(page).toHaveURL(/\/renfe\/$/);await expect(page.locator('.network-nav a')).toHaveCount(2);
});
test('direct number/name autocomplete works without the map, including ambiguous networks',async({page})=>{
 await data(page);await page.route('**/bus/vendor/leaflet.js',r=>r.abort());
 await page.setViewportSize({width:390,height:780});await page.goto('/bus/');
 await expect(page.locator('#bus-status')).toContainText('13');const q=page.getByRole('combobox',{name:'FIND A STOP'});
 await q.fill('2044');const choices=page.getByRole('option');await expect(choices.filter({hasText:'EMT'}).first()).toBeVisible();await expect(choices.filter({hasText:'Interurban'}).first()).toBeVisible();
 await q.press('Enter');await expect(page.locator('#stop-name')).toHaveText('Select a stop');await choices.filter({hasText:'Interurban'}).first().click();await expect(page.locator('#stop-kind')).toContainText('2044');
 await q.fill('canovas del castillo');await expect(page.getByRole('option').filter({hasText:'№ 78'}).first()).toBeVisible();
 await q.fill('78');await q.press('Enter');await expect(page.locator('#stop-kind')).toHaveText('EMT · № 78');await expect(page.locator('#arrivals-list')).toContainText('Cibeles-Ayuntamiento');
 await q.fill('06669');await q.press('Enter');await expect(page.locator('#stop-name')).toHaveText('CTRA.M607-CIUDAD ESCOLAR');await expect(page.locator('#arrivals-list')).toContainText('INTERCAMBIADOR DE PLAZA CASTILLA');await expect(page.locator('#bus-map')).toHaveCount(1);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
});
test('map marker opens correct board and shared stop survives reload',async({page})=>{
 await data(page);await page.goto('/bus/?stop=6_510');
 const pin=page.locator('.bus-pin.selected');await expect(pin).toBeVisible();await pin.click();
 await expect(page.locator('#stop-kind')).toHaveText('EMT · № 78');await expect(page.locator('#arrivals-list')).toContainText('Cibeles-Ayuntamiento');await page.reload();await expect(page.locator('#arrivals-list')).toContainText('Cibeles-Ayuntamiento');
 await page.locator('#directions summary').click();await expect(page.locator('#route-list li').first()).toBeVisible();
});

test('mobile location offers both co-located networks, no auto-selection until tapped',async({page,context})=>{
 await context.grantPermissions(['geolocation']);await context.setGeolocation({latitude:40.408341,longitude:-3.690488});
 await page.setViewportSize({width:390,height:780});await data(page);await page.goto('/bus/');
 await page.getByRole('button',{name:'Near me'}).click();const modal=page.getByRole('dialog');await expect(modal).toBeVisible();
 const choices=modal.locator('.near-stop');expect(await choices.count()).toBeGreaterThan(2);
 await expect(choices.first()).toHaveAttribute('data-stop','6_1040');await expect(choices.nth(1)).toHaveAttribute('data-stop','8_2044');
 await expect(choices.first().locator('.route-hint').first()).toContainText('→');expect(await choices.first().locator('.route-hint').count()).toBeLessThanOrEqual(3);
 await expect(page.locator('#stop-name')).toHaveText('Select a stop');await choices.nth(1).click();await expect(modal).not.toBeVisible();await expect(page.locator('#stop-kind')).toHaveText('Interurban · № 2044');
});

test('a lone stop opens directly after explicit geolocation',async({page,context})=>{
 await context.grantPermissions(['geolocation']);await context.setGeolocation({latitude:40.461204,longitude:-3.756804});await data(page);await page.goto('/bus/');
 await page.getByRole('button',{name:'Near me'}).click();await expect(page.locator('#stop-kind')).toHaveText('Interurban · № 06012');
 await expect(page.getByRole('dialog')).not.toBeVisible();await expect(page).toHaveURL(/stop=8_06012/);
});

test('hide, persist and reopen map without losing a board or fetching hidden tiles',async({page})=>{
 await page.setViewportSize({width:390,height:780});await data(page);
 const hits=[];page.on('request',r=>hits.push(r.url()));
 await page.goto('/bus/?stop=6_510');await expect(page.locator('.bus-pin.selected')).toBeVisible();
 await page.getByRole('button',{name:'Hide map'}).click();
 await expect(page.locator('#bus-map')).toBeHidden();await expect(page.locator('#map-toggle')).toHaveAttribute('aria-expanded','false');
 hits.length=0;await page.reload();await expect(page.locator('#arrivals-list')).toContainText('Cibeles-Ayuntamiento');
 await expect(page.locator('#bus-map')).toBeHidden();expect(hits.some(u=>u.includes('leaflet.js')||u.includes('tile.openstreetmap.org'))).toBeFalsy();
 const q=page.locator('#bus-search');await q.fill('06669');await q.press('Enter');await expect(page.locator('#stop-kind')).toContainText('06669');
 await expect(page.locator('#bus-map')).toBeHidden();await page.getByRole('button',{name:'Show map'}).click();
 await expect(page.locator('.bus-pin.selected')).toHaveAttribute('title',/06669/);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth)).toBeTruthy();
});
test('recenter on location or selected stop without replacing the board; preserve camera across folding',async({page,context})=>{
 await context.grantPermissions(['geolocation']);await context.setGeolocation({latitude:40.408341,longitude:-3.690488});
 await data(page);const queries=[];page.on('request',r=>{if(r.url().includes('/api/bus/arrivals?'))queries.push(r.url());});
 await page.goto('/bus/?stop=8_06669');await expect(page.locator('#arrivals-list')).toContainText('INTERCAMBIADOR DE PLAZA CASTILLA');
 async function centered(selector){return await page.evaluate(selector=>{
  const dot=document.querySelector(selector);if(!dot)return false;
  const a=dot.getBoundingClientRect(),b=document.querySelector('#bus-map').getBoundingClientRect();
  return Math.abs((a.left+a.right-b.left-b.right)/2)<=3&&Math.abs((a.top+a.bottom-b.top-b.bottom)/2)<=3;
 },selector);}
 const count=queries.length;await page.getByRole('button',{name:'Center on my location'}).click();
 await expect.poll(()=>centered('.location-dot')).toBeTruthy();await expect(page.getByRole('dialog')).toBeHidden();
 await expect(page.locator('#stop-kind')).toContainText('06669');await expect(page).toHaveURL(/stop=8_06669/);
 await page.getByRole('button',{name:'Hide map'}).click();await page.setViewportSize({width:375,height:740});
 await page.getByRole('button',{name:'Show map'}).click();await expect.poll(()=>centered('.location-dot')).toBeTruthy();
 await page.getByRole('button',{name:'Center on selected stop'}).click();await expect.poll(()=>centered('.bus-pin.selected')).toBeTruthy();
 expect(queries.length).toBe(count);
 await page.locator('#language-select').selectOption('ru');await expect(page.getByRole('button',{name:'К выбранной остановке'})).toBeVisible();
});
test('GPS only on explicit tap; a late response cannot move the reopened map',async({page})=>{
 await page.addInitScript(()=>{
  window.__geoCalls=0;Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition(ok,fail){window.__geoCalls++;window.__geoOk=ok;window.__geoFail=fail;}}});
 });
 await data(page);await page.goto('/bus/?stop=6_510');await expect(page.locator('.bus-pin.selected')).toBeVisible();expect(await page.evaluate(()=>window.__geoCalls)).toBe(0);
 await page.getByRole('button',{name:'Center on my location'}).click();await expect(page.locator('#map-to-me')).toHaveAttribute('aria-busy','true');
 await page.getByRole('button',{name:'Hide map'}).click();await page.getByRole('button',{name:'Show map'}).click();
 await page.evaluate(()=>window.__geoOk({coords:{latitude:40.1,longitude:-3.2}}));await expect(page.locator('.location-dot')).toHaveCount(0);
 await page.getByRole('button',{name:'Center on my location'}).click();await page.evaluate(()=>window.__geoFail({code:1}));
 await expect(page.locator('#map-location-note')).toContainText('Location unavailable');await expect(page.locator('#stop-kind')).toHaveText('EMT · № 78');
});

test('preview operator sign uses official proportional blue/white artwork without changing city/regional keys',async({page})=>{
 await data(page);await page.goto('/bus/');
 const tab=page.locator('.network-nav [aria-current=page]');
 await page.locator('#theme-select').selectOption('light');await expect(tab.locator('.emt-blue')).toBeVisible();await expect(tab.locator('.emt-white')).toBeHidden();
 expect(await tab.locator('.emt-blue').evaluate(el=>el.complete&&el.naturalWidth===128&&el.naturalHeight===96&&el.clientWidth/el.clientHeight===4/3)).toBeTruthy();
 await page.locator('#theme-select').selectOption('dark');await expect(tab.locator('.emt-white')).toBeVisible();await expect(tab.locator('.emt-blue')).toBeHidden();
 await expect(page.locator('.legend .blue')).toBeVisible();await expect(page.locator('.legend .green')).toBeVisible();
});
