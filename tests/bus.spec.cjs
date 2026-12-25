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
 const labels=page.locator('#board-status');await expect(labels).toContainText('EMT estimate');await expect(labels).not.toContainText('Powered by');await expect(page.locator('#emt-credit a')).toHaveText('Powered by EMT de Madrid');await expect(page.locator('#emt-credit')).toBeVisible();
 await expect(page.locator('#arrivals-list')).toContainText('REINA VICTORIA');await expect(labels.getByRole('link')).toHaveCount(0);
 source='crtm';await page.locator('#bus-refresh').click();
 await expect(labels).toContainText('CRTM time · unconfirmed');await expect(labels.getByRole('link')).toHaveCount(0);await expect(page.locator('#emt-credit')).toBeHidden();
 await expect(labels).not.toContainText('EMT estimate');
});
test('all three public tabs navigate between networks without bus startup on rail pages',async({page})=>{
 const requests=[];page.on('request',r=>requests.push(new URL(r.url()).pathname));await data(page);
 await page.setViewportSize({width:320,height:720});
 for(const route of ['/','/renfe/']){
  requests.length=0;await page.goto(route);const nav=page.locator('.network-nav');
  await expect(nav.locator('a')).toHaveCount(3);
  expect(await nav.locator('a').evaluateAll(as=>as.map(a=>a.getAttribute('href')))).toEqual(['/','/renfe/','/bus/']);
  await expect(nav.locator('a[aria-current=page]')).toHaveAttribute('href',route);
  await expect(nav.locator('.emt-blue')).toBeVisible();
  expect(requests.some(path=>path.startsWith('/api/bus/')||path.includes('/bus/'))).toBeFalsy();
  await page.locator('#language-select').selectOption('ru');await expect(nav.locator('a[href="/bus/"]')).toContainText('Автобусы');
  await expect(page.locator('.github-link + .operator-rights')).toHaveText('Логотипы принадлежат Metro de Madrid, Renfe и EMT Madrid.');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
  await nav.locator('a[href="/bus/"]').click();await expect(page).toHaveURL(/\/bus\/$/);
  await expect(page.locator('.network-nav a[aria-current=page]')).toHaveAttribute('href','/bus/');
  await expect(page.locator('meta[name=robots][content*=noindex]')).toHaveCount(0);
  await expect(page.locator('.github-link + .operator-rights')).toContainText('EMT Madrid');
  await expect(page.locator('.bus-credits a').first()).toHaveText('Powered by CRTM');
  await page.locator('.network-nav a[href="'+route+'"]').click();await expect(page.locator('.network-nav a[aria-current=page]')).toHaveAttribute('href',route);
 }
});
test('station bell aligns with first line row on narrow Metro and Cercanías layouts',async({page})=>{
 await page.setViewportSize({width:320,height:720});
 for(const [route,prefix,file,id] of [['/','/api','stations.json','433'],['/renfe/','/api/renfe','renfe-stations.json','18000']]){
  const catalogue=JSON.parse(fs.readFileSync(path.join(root,'data',file)));const station=catalogue.stations.find(s=>s.id===id);
  await page.route('**'+prefix+'/stations',r=>r.fulfill({json:{stations:[station]}}));
  await page.goto(route+'?station='+id);await expect(page.locator('#station-name')).toHaveText(station.name);
  await page.locator('#lines .line-filter').first().click(); // Introduce reset; four Metro badges + reset wrap even at default font size.
  const bounds=await page.evaluate(()=>{
   const first=document.querySelector('#lines .line-filter').getBoundingClientRect(),last=document.querySelector('#lines').lastElementChild.getBoundingClientRect(),bell=document.querySelector('#subscription-toggle').getBoundingClientRect();
   return {first:first.top+first.height/2,bell:bell.top+bell.height/2,wrapped:last.top>first.top+2,hit:bell.height};
  });expect(bounds.wrapped).toBeTruthy();expect(Math.abs(bounds.bell-bounds.first)).toBeLessThanOrEqual(2);expect(bounds.hit).toBeGreaterThanOrEqual(44);
 }
});
test('direct number/name autocomplete works without the map, including ambiguous networks',async({page})=>{
 await data(page);await page.route('**/bus/vendor/leaflet.js',r=>r.abort());
 await page.setViewportSize({width:390,height:780});await page.goto('/bus/');
 await expect(page.locator('#locate-stop')).toBeEnabled();await expect(page.locator('#bus-status')).toBeEmpty();const q=page.getByRole('combobox',{name:'FIND A STOP'});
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

test('public bus operator sign uses official proportional blue/white artwork without changing city/regional keys',async({page})=>{
 await data(page);await page.goto('/bus/');
 const tab=page.locator('.network-nav [aria-current=page]');
 await page.locator('#theme-select').selectOption('light');await expect(tab.locator('.emt-blue')).toBeVisible();await expect(tab.locator('.emt-white')).toBeHidden();
 expect(await tab.locator('.emt-blue').evaluate(el=>el.complete&&el.naturalWidth===128&&el.naturalHeight===96&&el.clientWidth/el.clientHeight===4/3)).toBeTruthy();
 await page.locator('#theme-select').selectOption('dark');await expect(tab.locator('.emt-white')).toBeVisible();await expect(tab.locator('.emt-blue')).toBeHidden();
 await expect(page.locator('.legend .blue')).toBeVisible();await expect(page.locator('.legend .green')).toBeVisible();
});

test('map centering buttons have icon-only faces and localized accessible labels',async({page})=>{
 await data(page);await page.goto('/bus/?stop=6_510');await expect(page.locator('.bus-pin.selected')).toBeVisible();
 for(const [lang,names] of Object.entries({es:['Centrar en la parada seleccionada','Centrar en mi ubicación'],en:['Center on selected stop','Center on my location'],ru:['К выбранной остановке','К моему местоположению'],uk:['До вибраної зупинки','До мого розташування'],fr:['Centrer sur l’arrêt sélectionné','Centrer sur ma position'],zh:['定位到所选站点','定位到我的位置']})){
  await page.locator('#language-select').selectOption(lang);
  for(const name of names){const b=page.getByRole('button',{name,exact:true});await expect(b).toBeVisible();await expect(b).toHaveAttribute('title',name);await expect(b).toHaveText('');
   const box=await b.boundingBox();expect(box.width).toBeGreaterThanOrEqual(44);expect(box.height).toBeGreaterThanOrEqual(44);}
 }
});

test('the timetable keeps its source and dates without catalogue clutter or external checking links',async({page})=>{
 await data(page);await page.goto('/bus/?stop=6_510');await expect(page.locator('#arrivals-list .bus-row').first()).toBeVisible();
 const notice=page.locator('#board-status');await expect(notice).toContainText('CRTM time · unconfirmed');await expect(notice.locator('a')).toHaveCount(0);
 await expect(page.locator('#arrivals-list small').filter({hasText:'CRTM time'})).toHaveCount(0);
 await expect(page.locator('#bus-status')).toBeEmpty();await expect(page.locator('#source-dates')).toBeHidden();
 const credit=page.locator('.bus-credits');await expect(credit.locator('a').first()).toHaveAttribute('href','https://www.crtm.es/');
 await credit.locator('summary').click();await expect(page.locator('#source-dates')).toContainText('2026-');await expect(credit.getByRole('link',{name:'LDA · CRTM'})).toBeVisible();
});
