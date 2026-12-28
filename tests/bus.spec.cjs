const {test,expect}=require('@playwright/test');
const fs=require('node:fs'),zlib=require('node:zlib'),path=require('node:path');
const root=path.resolve(__dirname,'..'),catalogue=JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(root,'data/bus-catalogue.json.gz'))));
const recorded=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/bus-operator.json')));
async function data(page){
 await page.route('**/api/bus/bikes/*',r=>r.fulfill({status:503,json:{error:'fixture'}}));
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
test('bus refresh rotates only while the board request is pending, including failure',async({page})=>{
 await data(page);await page.goto('/bus/?stop=6_510');
 const button=page.locator('#bus-refresh'),icon=button.locator('svg');
 await expect(button).toBeVisible();await expect(button).toBeEnabled();
 for(const fail of [false,true]){
  let release;const gate=new Promise(resolve=>{release=resolve;});
  const route=async r=>{await gate;if(fail)return r.fulfill({status:503,json:{error:'fixture'}});return r.fallback();};
  await page.route('**/api/bus/arrivals?*',route);
  try{
   await button.click();await expect(button).toHaveAttribute('aria-busy','true');await expect(button).toBeDisabled();
   await expect(icon).toHaveCSS('animation-name','spin');await expect(button).toHaveCSS('animation-name','none');
   release();await expect(button).toBeEnabled();await expect(button).toHaveAttribute('aria-busy','false');await expect(icon).toHaveCSS('animation-name','none');
  }finally{release();await page.unroute('**/api/bus/arrivals?*',route);}
 }
});

test('blue board distinguishes official predictions from unconfirmed CRTM times',async({page})=>{
 await data(page);let source='emt';const now=new Date().toISOString();
 await page.route('**/api/bus/arrivals?*',r=>r.fulfill({json:{source,stop:'6_78',asOf:now,arrivals:[{at:new Date(Date.now()+71000).toISOString(),line:'45',destination:'REINA VICTORIA'}]}}));
 await page.goto('/bus/?stop=6_510');
 const labels=page.locator('#board-status');await expect(labels).toContainText('EMT estimate');await expect(labels.locator('.schedule-icon')).toHaveCount(0);await expect(labels).not.toContainText('Powered by');await expect(page.locator('#emt-credit a')).toHaveText('Powered by EMT de Madrid');await expect(page.locator('#emt-credit')).toBeVisible();
 await expect(page.locator('#arrivals-list')).toContainText('REINA VICTORIA');await expect(labels.getByRole('link')).toHaveCount(0);
 source='crtm';await page.locator('#bus-refresh').click();
 await expect(labels.locator('.schedule-icon')).toHaveCount(1);await expect(labels).not.toContainText('CRTM time · unconfirmed');await expect(labels.locator('.schedule-icon')).toHaveAttribute('aria-label','Real time not confirmed');await expect(page.locator('#arrivals-list .schedule-icon')).toHaveCount(0);await expect(labels.getByRole('link')).toHaveCount(0);await expect(page.locator('#emt-credit')).toBeHidden();
 await expect(labels).not.toContainText('EMT estimate');
});
test('all three public tabs navigate between networks without bus startup on rail pages',async({page})=>{
 const requests=[];page.on('request',r=>requests.push(new URL(r.url()).pathname));await data(page);
 await page.setViewportSize({width:320,height:720});
 for(const route of ['/metro/','/renfe/']){
  requests.length=0;await page.goto(route);const nav=page.locator('.network-nav');
  await expect(nav.locator('a')).toHaveCount(3);
  expect(await nav.locator('a').evaluateAll(as=>as.map(a=>a.getAttribute('href')))).toEqual(['/metro/','/renfe/','/bus/']);
  await expect(nav.locator('a[aria-current=page]')).toHaveAttribute('href',route);
  await expect(nav.locator('.emt-blue')).toBeVisible();
  expect(requests.some(path=>path.startsWith('/api/bus/')||path.includes('/bus/'))).toBeFalsy();
  await page.locator('#language-select').selectOption('ru');await expect(nav.locator('a[href="/bus/"]')).toHaveText('Bus');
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
 await data(page);await page.route('**/bus/vendor/**/leaflet.js',r=>r.abort());await page.route('**/bus/vendor/leaflet.js',r=>r.abort());
 await page.setViewportSize({width:390,height:780});await page.goto('/bus/');
 await expect(page.locator('#locate-stop')).toBeEnabled();await expect(page.locator('#bus-status')).toBeEmpty();await page.locator('#bus-selector').click();const q=page.getByRole('combobox',{name:'FIND A STOP'});
 await q.fill('2044');const choices=page.getByRole('option');await expect(choices.filter({hasText:'EMT'}).first()).toBeVisible();await expect(choices.filter({hasText:'Interurban'}).first()).toBeVisible();
 await q.press('Enter');await expect(page.locator('#stop-kind')).toHaveText('Stop group · 2 stops');await expect(page).toHaveURL(/stop=hub-near-6_1040/);
 await page.locator('#bus-selector').click();await q.fill('Interurban 2044');await choices.filter({hasText:'№ 2044'}).first().click();await expect(page.locator('#stop-kind')).toHaveText('Interurban · № 2044');
 await page.locator('#bus-selector').click();await q.fill('canovas del castillo');await expect(page.getByRole('option').filter({hasText:'№ 78'}).first()).toBeVisible();
 await q.fill('78');await q.press('Enter');await expect(page.locator('#stop-kind')).toHaveText('EMT · № 78');await expect(page.locator('#arrivals-list')).toContainText('Cibeles-Ayuntamiento');
 await page.locator('#bus-selector').click();await q.fill('06669');await q.press('Enter');await expect(page.locator('#stop-name')).toHaveText('CTRA.M607-CIUDAD ESCOLAR');await expect(page.locator('#arrivals-list')).toContainText('INTERCAMBIADOR DE PLAZA CASTILLA');await expect(page.locator('#bus-map')).toHaveCount(1);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
});
test('bus basemap is muted without desaturating stop markers or controls',async({page},info)=>{
 await data(page);await page.goto('/bus/?stop=6_510');
 const map=page.locator('#bus-map');
 const expected=info.project.name==='legacy-map'?'1.9.4':'2.0.0-beta.6';
 await expect(map).toHaveAttribute('data-leaflet-version',expected);
 for(const [scheme,filter] of [['light','saturate(0.25) brightness(1.05) contrast(0.9)'],['dark','saturate(0.25) brightness(0.7)']]){
  await page.locator('#theme-select').selectOption(scheme);
  await expect(map.locator('.leaflet-tile-pane')).toHaveCSS('filter',filter);
  for(const selector of ['.leaflet-map-pane','.leaflet-overlay-pane','.leaflet-marker-pane','.leaflet-control-container','.bus-pin.selected'])
   await expect(map.locator(selector)).toHaveCSS('filter','none');
 }
});
test('map marker opens correct board and shared stop survives reload',async({page})=>{
 await data(page);await page.goto('/bus/?stop=6_510');
 const pin=page.locator('.bus-pin.selected');await expect(pin).toBeVisible();await pin.click();
 await expect(page.locator('#bus-map')).toBeHidden();await expect(page.locator('#map-toggle')).toHaveAttribute('aria-expanded','false');
 await expect(page.locator('#stop-kind')).toHaveText('EMT · № 78');await expect(page.locator('#arrivals-list')).toContainText('Cibeles-Ayuntamiento');await page.reload();await expect(page.locator('#arrivals-list')).toContainText('Cibeles-Ayuntamiento');
 await page.locator('#directions summary').click();await expect(page.locator('#route-list li').first()).toBeVisible();
});

test('mobile location groups equal-number co-located networks, no auto-selection until tapped',async({page,context})=>{
 await context.grantPermissions(['geolocation']);await context.setGeolocation({latitude:40.408341,longitude:-3.690488});
 await page.setViewportSize({width:390,height:780});await data(page);await page.goto('/bus/');
 await page.getByRole('button',{name:'Near me'}).click();const modal=page.getByRole('dialog');await expect(modal).toBeVisible();
 const choices=modal.locator('.near-stop');expect(await choices.count()).toBeGreaterThan(2);
 await expect(choices.first()).toHaveAttribute('data-stop','hub-near-6_1040');await expect(choices.filter({hasText:'№ 2044'})).toHaveCount(0);
 await expect(choices.first().locator('.route-hint').first()).toContainText('→');expect(await choices.first().locator('.route-hint').count()).toBeLessThanOrEqual(3);
 await expect(page.locator('#stop-kind')).toHaveText('EMT · № 5703');await choices.first().click();await expect(modal).not.toBeVisible();await expect(page.locator('#stop-kind')).toHaveText('Stop group · 2 stops');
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
 await page.locator('#bus-selector').click();const q=page.locator('#bus-search');await q.fill('06669');await q.press('Enter');await expect(page.locator('#stop-kind')).toContainText('06669');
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
 await expect.poll(()=>centered('.location-dot')).toBeTruthy();await expect(page.locator('#map-location-note')).toBeEmpty();await expect(page.getByRole('dialog')).toBeHidden();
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
 for(const path of ['/bus/','/metro/','/renfe/']){
  await page.goto(path);
  const rail=page.locator('.network-nav .operator-metro,.network-nav .operator-cercanias');
  await expect(rail).toHaveCount(2);
  await page.locator('#theme-select').selectOption('light');
  for(const mark of await rail.all()) {await expect(mark).toBeVisible();await expect(mark).toHaveCSS('filter','none');}
  const sizes=await rail.evaluateAll(els=>els.map(el=>[el.clientWidth,el.clientHeight]));
  await page.locator('#theme-select').selectOption('dark');
  for(const mark of await rail.all()) {await expect(mark).toBeVisible();await expect(mark).toHaveCSS('filter','grayscale(1) invert(1) contrast(2)');}
  expect(await rail.evaluateAll(els=>els.map(el=>[el.clientWidth,el.clientHeight]))).toEqual(sizes);
 }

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
 const notice=page.locator('#board-status');await expect(notice.locator('.schedule-icon')).toHaveCount(1);await expect(notice).not.toContainText('CRTM time · unconfirmed');await expect(notice.locator('a')).toHaveCount(0);
 await expect(page.locator('#arrivals-list small').filter({hasText:'CRTM time'})).toHaveCount(0);
 await expect(page.locator('#bus-status')).toBeEmpty();await expect(page.locator('#source-dates')).toBeHidden();
 const credit=page.locator('.bus-credits');await expect(credit.locator('a').first()).toHaveAttribute('href','https://www.crtm.es/');
 await credit.locator('summary').click();await expect(page.locator('#source-dates')).toContainText('2026-');await expect(credit.getByRole('link',{name:'LDA · CRTM'})).toBeVisible();
});

test('store explicit stop, respect share link, recover missing ID, same-height controls at 320/390 in six languages',async({page})=>{
 await data(page);await page.goto('/bus/');const btn=page.locator('#bus-selector'),near=page.locator('#locate-stop');
 await expect(btn).toContainText('5703');await expect(btn).toContainText('Av. Córdoba, 19');
 await btn.click();await page.locator('#bus-search').fill('EMT 78');await page.getByRole('option').filter({hasText:'№ 78 ·'}).first().click();
 await page.goto('/bus/');await expect(btn).toContainText('№ 78');
 await page.goto('/bus/?stop=8_06669');await expect(btn).toContainText('№ 06669');
 await page.goto('/bus/');await expect(btn).toContainText('№ 78');
 await page.evaluate(()=>localStorage.setItem('anden-bus-last-stop','missing'));await page.reload();await expect(btn).toContainText('5703');
 const long=catalogue.stops.filter(r=>r[2]&&r[1]).sort((a,b)=>b[2].length-a[2].length)[0];await page.goto('/bus/?stop='+long[0]);await expect(btn).toContainText(long[2]);
 for(const w of [320,390]){await page.setViewportSize({width:w,height:800});for(const language of ['es','en','fr','ru','uk','zh']){
  await page.locator('#language-select').selectOption(language);const a=await btn.boundingBox(),b=await near.boundingBox();
  expect(a.height).toBe(56);expect(a.height).toBe(b.height);expect(a.y).toBe(b.y);
  expect(await page.locator('#current-name').evaluate(n=>getComputedStyle(n).textOverflow==='ellipsis'&&n.scrollWidth>n.clientWidth)).toBeTruthy();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
 }}
});
const bikeRaw=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/bicimad-gbfs.json')));
async function bikeData(page,{collision=false,stale=false}={}){
 const calls={stations:0,status:0};const now=Math.floor(Date.now()/1000);
 const stations=bikeRaw.stations.data.stations.map(r=>({id:r.station_id,code:r.short_name,name:r.name.replace(/^\d+ - /,''),lat:r.lat,lon:r.lon,virtual:r.is_virtual_station}));
 // Controlled geometry-only collision with actual EMT 5703; operator fixture unchanged.
 if(collision)Object.assign(stations[0],{lat:40.384426,lon:-3.698143});
 const status=bikeRaw.availability.data.stations.map(r=>({id:r.station_id,bikes:r.num_bikes_available,docks:r.num_docks_available,rent:r.is_renting,returns:r.is_returning,installed:r.is_installed,at:r.last_reported===0?null:stale?now-3600:now-5}));
 await page.route('**/api/bus/bikes/stations',r=>{calls.stations++;return r.fulfill({json:{updated:now,stations}});});
 await page.route('**/api/bus/bikes/availability',r=>{calls.status++;return r.fulfill({json:{updated:now,stations:status}});});
 return calls;
}
test('smaller bicycles sit under buses, remain reachable in viewport picker; actual availability is shared',async({page})=>{
 await page.setViewportSize({width:390,height:800});await data(page);const calls=await bikeData(page,{collision:true});await page.goto('/bus/');
 const bike=page.locator('.bike-pin[title*="Metro Almendrales"]');await expect(bike).toBeVisible();const bus=page.locator('.bus-pin.selected');
 const b=await bus.boundingBox(),v=await bike.boundingBox();expect(v.width).toBe(18);expect(b.width).toBeGreaterThan(v.width);expect(calls.status).toBe(0);
 const top=await bike.evaluate(n=>{const r=n.getBoundingClientRect();return !!document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('.bus-pin');});expect(top).toBe(true);
 await page.locator('#bike-list').click();await page.locator('.bike-choice').filter({hasText:'Metro Almendrales'}).click();
 await expect(page.locator('.bike-sheet')).toContainText('Open');await expect(page.locator('.bike-metric strong')).toHaveText([String(bikeRaw.availability.data.stations[0].num_bikes_available),String(bikeRaw.availability.data.stations[0].num_docks_available)]);
 await expect(page.locator('#stop-kind')).toContainText('5703');await expect(page.locator('#bus-map')).toBeVisible();expect(calls.status).toBe(1);
 await page.locator('.bike-close').click();await page.locator('#bike-list').click();await page.locator('.bike-choice').first().click();expect(calls.status).toBe(1);
 await page.locator('#bike-toggle').click();await expect(bike).toHaveCount(0);await expect(page.locator('#bike-sheet')).toBeHidden();
 await page.reload();await expect(page.locator('#bike-toggle')).toHaveAttribute('aria-pressed','false');expect(calls.stations).toBe(1);
 await page.getByRole('button',{name:'Hide map'}).click();await page.reload();await expect(page.locator('#bus-map')).toBeHidden();expect(calls.stations).toBe(1);
});
test('hidden map does not fetch GBFS even when layer normally on; virtual 0 docks does not imply closed',async({page,context})=>{
 await page.addInitScript(()=>localStorage.setItem('anden-bus-map','closed'));
 await context.grantPermissions(['geolocation']);await context.setGeolocation({latitude:40.42047,longitude:-3.692336});
 await data(page);const calls=await bikeData(page);await page.goto('/bus/');await expect(page.locator('#bus-selector')).toContainText('5703');
 expect(calls.stations).toBe(0);expect(calls.status).toBe(0);
 await page.getByRole('button',{name:'Show map'}).click();await page.getByRole('button',{name:'Center on my location'}).click();
 await expect(page.locator('.bike-pin.virtual')).toBeVisible();await page.locator('#bike-list').click();await page.locator('#bike-sheet').getByRole('button',{name:/Parking Recoletos/}).click();
 const sheet=page.locator('#bike-sheet');await expect(sheet).toContainText('Virtual station');await expect(sheet).toContainText('Return in zone');await expect(sheet).toContainText('Allowed');await expect(sheet).toContainText('System feed updated');await expect(sheet.locator('.bike-metric strong').first()).toHaveText('—');
 await expect(sheet).not.toContainText('Free docks');await expect(sheet).toContainText('Open');expect(calls.status).toBe(1);await expect(page.locator('#stop-kind')).toContainText('5703');
});
test('stale GBFS availability does not masquerade as fresh counts',async({page})=>{
 await data(page);await bikeData(page,{stale:true});await page.goto('/bus/');await page.locator('#bike-list').click();await page.locator('.bike-choice').first().click();
 await expect(page.locator('#bike-sheet')).toContainText('Data out of date');await expect(page.locator('.bike-metric strong')).toHaveText(['—','—']);
});

test('first selector selection preserves state, later selection folds, reopening persists',async({page})=>{
 await data(page);await page.setViewportSize({width:390,height:780});await page.goto('/bus/');
 const map=page.locator('#bus-map'),toggle=page.locator('#map-toggle');
 const pick=async n=>{await page.locator('#bus-selector').click();await page.locator('#bus-search').fill(n);await page.locator('#bus-search').press('Enter');await expect(page.locator('#stop-kind')).toContainText(n);};
 await expect(map).toBeVisible();await pick('78');await expect(map).toBeVisible();
 await pick('06669');await expect(map).toBeHidden();await page.reload();await expect(page.locator('#stop-kind')).toContainText('06669');await expect(map).toBeHidden();
 await toggle.click();await expect(page.locator('.bus-pin.selected')).toHaveAttribute('title',/06669/);
 await page.reload();await expect(map).toBeVisible();
 await pick('78');await expect(map).toBeHidden();
 await pick('06669');await expect(map).toBeHidden();
});
test('saved stop without map preference defaults closed; first selector choice with map hidden stays hidden',async({page})=>{
 await data(page);await page.addInitScript(()=>{if(!sessionStorage.getItem('seeded')){localStorage.setItem('anden-bus-last-stop','6_510');sessionStorage.setItem('seeded','1');}});
 await page.goto('/bus/');await expect(page.locator('#stop-kind')).toContainText('78');await expect(page.locator('#bus-map')).toBeHidden();
 await page.evaluate(()=>{localStorage.removeItem('anden-bus-last-stop');localStorage.setItem('anden-bus-map','closed');});
 await page.goto('/bus/');await expect(page.locator('#stop-kind')).toContainText('5703');await page.locator('#bus-selector').click();
 await page.locator('#bus-search').fill('06669');await page.locator('#bus-search').press('Enter');await expect(page.locator('#stop-kind')).toContainText('06669');await expect(page.locator('#bus-map')).toBeHidden();
});
test('full-width expandable map card and compact refresh keep translated accessible names',async({page})=>{
 await data(page);await page.goto('/bus/?stop=6_510');const map=page.locator('#map-toggle'),card=page.locator('details.map-card'),refresh=page.locator('#bus-refresh');
 await expect(card).toHaveAttribute('open','');
 for(const w of [320,390,1100]){
  await page.setViewportSize({width:w,height:800});
  for(const lang of ['en','ru','es','fr','uk','zh']){
   await page.locator('#language-select').selectOption(lang);
   await expect(map.locator('.map-title')).not.toHaveText('');await expect(map.locator('.map-title')).toHaveCSS('font-size','15px');
   for(const button of [map,refresh]){
    await expect(button.locator('svg')).toHaveCount(1);const title=await button.getAttribute('title');
    expect(title.length).toBeGreaterThan(0);await expect(button).toHaveAttribute('aria-label',title);
   }
   const head=await map.boundingBox(),box=await card.boundingBox(),r=await refresh.boundingBox();
   expect(head.width).toBeGreaterThan(box.width-5);expect(head.height).toBeGreaterThanOrEqual(44);
   await expect(refresh).toHaveText('');expect(r.width).toBe(34);expect(r.height).toBe(34);
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
  }
 }
 await page.locator('#language-select').selectOption('en');await expect(map).toHaveAttribute('aria-label','Hide map');
 await map.locator('.map-title').click();await expect(card).not.toHaveAttribute('open','');await expect(map).toHaveAttribute('aria-label','Show map');
 await map.focus();await page.keyboard.press('Enter');await expect(card).toHaveAttribute('open','');await expect(page.locator('#bus-map')).toBeVisible();
 await map.focus();await page.keyboard.press('Space');await expect(card).not.toHaveAttribute('open','');
 await expect(refresh).toHaveAccessibleName('Refresh');const request=page.waitForRequest(r=>r.url().includes('/api/bus/arrivals?'));await refresh.click();await request;
});
test('notification button becomes actionable only after its listener is installed',async({page})=>{
 await data(page);
 let release;const gate=new Promise(resolve=>{release=resolve;});
 await page.route('**/bus/board.mjs',async route=>{await gate;await route.continue();});
 try{
  await page.goto('/bus/',{waitUntil:'commit'});
  const bell=page.locator('#subscriptions-button');
  await expect(bell).toBeDisabled();
  release();
  await expect(bell).toBeEnabled();
  await bell.click();await expect(page.locator('#subscriptions-dialog')).toBeVisible();
 }finally{release();}
});

test('shared preferences, header and bus notification drawer work across all networks',async({page})=>{
 await data(page);
 await page.route('**/api/push/config',r=>r.fulfill({json:{enabled:true,publicKey:'AA'}}));
 await page.addInitScript(()=>{
  if(!localStorage.getItem('anden-subscriptions-v2'))localStorage.setItem('anden-subscriptions-v2',JSON.stringify({stations:{'metro:410':{name:'Almendrales',lines:['3'],enabled:true}},lines:{},addedLines:{},removedLines:{},removed:{},views:{}}));
 });
 await page.goto('/bus/');
 await expect(page.locator('#bus-selector')).toBeEnabled();
 const panel=page.locator('.preferences-panel');
 for(const width of [320,390,1100]){
  await page.setViewportSize({width,height:800});
  for(const lang of ['ru','es','en','fr','uk','zh']){
   await page.locator('#language-select').selectOption(lang);
   await expect(page.locator('html')).toHaveAttribute('lang',lang);
   expect(await panel.evaluate(n=>n.scrollWidth<=n.clientWidth)).toBe(true);
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   for(const id of ['language-select','theme-select'])expect((await page.locator('#'+id).boundingBox()).height).toBeGreaterThanOrEqual(44);
  }
  const [a,b]=await panel.locator('.language-control,.theme-control').evaluateAll(nodes=>nodes.map(n=>({x:n.offsetLeft,y:n.offsetTop})));
  if(width<600)expect(b.y).toBeGreaterThan(a.y);else expect(b.x).toBeGreaterThan(a.x);
 }
 await page.locator('#language-select').selectOption('en');
 await page.locator('#theme-select').selectOption('dark');
 await expect(page.locator('#bus-hero-first')).toHaveText('Your next');await expect(page.locator('#bus-hero-last')).toHaveText('bus');
 await expect(page.locator('.intro p')).toHaveText('Arrival times for Madrid buses.');
 await page.locator('#subscriptions-button').click();
 const drawer=page.locator('#subscriptions-dialog');
 await expect(drawer).toBeVisible();
 await expect(drawer.getByRole('link',{name:'Almendrales'})).toBeVisible();
 await expect(drawer.locator('.subscriptions-tabs button').first()).toHaveAttribute('aria-pressed','true');
 await drawer.locator('[data-subscription-focus="network:renfe"]').click();
 await drawer.locator('[data-subscription-focus="add:renfe:C5"]').click();
 await expect(drawer.locator('[data-subscription-focus="line:renfe:C5"]')).toBeChecked();
 const stationLink=drawer.getByRole('link',{name:'Almendrales'});
 await expect(stationLink).toHaveAttribute('href','/metro/?station=410');
 const navigation=page.waitForRequest(req=>req.isNavigationRequest()&&new URL(req.url()).searchParams.get('station')==='410');
 await stationLink.click();await navigation;
 await expect(page.locator('#station-name')).toHaveText('Almendrales');
 await expect(page).toHaveURL(/\/metro\/$/);
 await expect(page.locator('#theme-select')).toHaveValue('dark');
 await expect(page.locator('#language-select')).toHaveValue('en');
 await page.locator('.network-nav a[href="/renfe/"]').click();
 await expect(page.locator('#subscriptions-button')).toBeVisible();
 await page.locator('.network-nav a[href="/bus/"]').click();
 await page.locator('#subscriptions-button').click();
 await expect(drawer).toBeVisible();
 await drawer.locator('[data-subscription-focus="network:renfe"]').click();
 await expect(drawer.locator('[data-subscription-focus="line:renfe:C5"]')).toBeChecked();
 await page.keyboard.press('Escape');
 await expect(drawer).toBeHidden();
 await page.emulateMedia({reducedMotion:'reduce'});
 await expect(page.locator('.topbar')).toHaveCSS('view-transition-name','none');
});

test('auto preferences display actual values while keeping native Auto selected',async({page})=>{
 await data(page);await page.emulateMedia({colorScheme:'dark'});
 await page.addInitScript(()=>Object.defineProperty(navigator,'languages',{value:['ru-RU','en-US']}));
 const lang=page.locator('#language-select'),theme=page.locator('#theme-select');
 const langValue=page.locator('#language-select + .effective-select-value'),themeValue=page.locator('#theme-select + .effective-select-value');
 for(const route of ['/','/renfe/','/bus/']){
  await page.goto(route);await expect(page.locator('html')).toHaveAttribute('lang','ru');
  await expect(lang).toHaveValue('auto');await expect(theme).toHaveValue('auto');
  await expect(langValue).toBeVisible();await expect(langValue).toHaveText('Русский');
  await expect(themeValue).toBeVisible();await expect(themeValue).toHaveText('Тёмная');
  await expect(lang.locator('option[value=auto]')).toHaveText(/Авто/i);
  await expect(theme.locator('option[value=auto]')).toHaveText('Авто');
  await expect(themeValue).toHaveCSS('pointer-events','none');
  await lang.selectOption('en');await expect(langValue).toBeHidden();await expect(themeValue).toHaveText('Dark');
  await theme.selectOption('light');await expect(themeValue).toBeHidden();
  await lang.selectOption('auto');await expect(langValue).toHaveText('Русский');
  await theme.selectOption('auto');await expect(themeValue).toHaveText('Тёмная');
  await page.emulateMedia({colorScheme:'light'});await expect(themeValue).toHaveText('Светлая');
  await expect(theme).toHaveValue('auto');
  await page.emulateMedia({colorScheme:'dark'});await expect(themeValue).toHaveText('Тёмная');
 }
 await page.goto('/admin/');
 await expect(themeValue).toHaveText('Тёмная');
 await theme.selectOption('light');await expect(themeValue).toBeHidden();
});

test('share links retain the selected transport stop or station, not an unrelated parameter',async({page})=>{
 await data(page);
 await page.addInitScript(()=>{window.shared=[];Object.defineProperty(navigator,'share',{configurable:true,value:async data=>window.shared.push(data)});});
 for(const [path,route,param,id] of [['/?station=410&other=x','/metro/','station','410'],['/renfe/?station=35702&other=x','/renfe/','station','35702'],['/bus/?stop=6_510&other=x','/bus/','stop','6_510']]){
  await page.goto(path);
  if(param==='stop')await expect(page.locator('#stop-kind')).toHaveText('EMT · № 78');
  await page.locator('#share').click();
  const shared=await page.evaluate(()=>window.shared.at(-1)),url=new URL(shared.url);
  expect(url.pathname).toBe(route);expect(url.searchParams.get(param)).toBe(id);expect(url.searchParams.has('other')).toBe(false);
  await page.goto(shared.url);
  if(param==='stop')await expect(page.locator('#stop-kind')).toHaveText('EMT · № 78');
  else await expect(page.locator('#station-name')).toHaveText(route==='/metro/'?'Almendrales':'Doce de Octubre');
 }
});
test('public transport routes have canonical metadata and sitemap, admin is noindex',async({page,request})=>{
 const origin='https://anden.air17.eu.org';
 for(const route of ['/metro/','/renfe/','/bus/']){
  const res=await request.get(route);expect(res.ok()).toBe(true);
  const html=await res.text();expect(html).toContain('rel="canonical" href="'+origin+route+'"');expect(html).toContain('property="og:description"');
 }
 await page.goto('/?station=410');await expect(page).toHaveURL(/\/metro\/(?:\?station=410)?$/);await expect(page.locator('#station-name')).toHaveText('Almendrales');
 const sitemap=await (await request.get('/sitemap.xml')).text();for(const route of ['/metro/','/renfe/','/bus/'])expect(sitemap).toContain('<loc>'+origin+route+'</loc>');
 expect(sitemap).not.toContain('/admin/');expect(await (await request.get('/robots.txt')).text()).toContain('Sitemap: '+origin+'/sitemap.xml');
 expect(await (await request.get('/admin/')).text()).toContain('noindex,nofollow');
});
test('loads exactly the globally chosen map library and styles',async({page},testInfo)=>{
 await data(page);const requested=[];
 page.on('request',req=>requested.push(new URL(req.url()).pathname));
 await page.goto('/bus/?stop=6_510');
 const expected=testInfo.project.name==='legacy-map'?'1.9.4':'2.0.0-beta.6';
 await expect(page.locator('#bus-map')).toHaveAttribute('data-leaflet-version',expected);
 await expect(page.locator('.bus-pin.selected')).toBeVisible();
 expect(requested.filter(p=>p.endsWith('/leaflet.js'))).toEqual([expected==='1.9.4'?'/bus/vendor/leaflet.js':'/bus/vendor/leaflet2/leaflet.js']);
 expect(requested.filter(p=>p.endsWith('/leaflet.css'))).toEqual([expected==='1.9.4'?'/bus/vendor/leaflet.css':'/bus/vendor/leaflet2/leaflet.css']);
});
test('failed modern engine loads legacy without blocking schedule or stop search',async({page})=>{
 await data(page);await page.route('**/api/bus/map-config',r=>r.fulfill({json:{version:'2.0.0-beta.6'}}));
 await page.route('**/bus/vendor/leaflet2/leaflet.js',r=>r.abort());
 await page.goto('/bus/?stop=6_510');
 await expect(page.locator('#bus-map')).toHaveAttribute('data-leaflet-version','1.9.4');
 await expect(page.locator('.bus-pin.selected')).toBeVisible();
 await expect(page.locator('#arrivals-list')).toContainText('Cibeles-Ayuntamiento');
 await expect(page.locator('link[data-leaflet-style]')).toHaveCount(1);
 await expect(page.locator('link[data-leaflet-style]')).toHaveAttribute('data-leaflet-style','1.9.4');
});
test('collapsed map does not request configuration or either library',async({page})=>{
 await data(page);await page.addInitScript(()=>localStorage.setItem('anden-bus-map','closed'));
 const requests=[];page.on('request',r=>requests.push(new URL(r.url()).pathname));
 await page.goto('/bus/?stop=6_510');await expect(page.locator('#arrivals-list')).toContainText('Cibeles-Ayuntamiento');
 await expect(page.locator('#bus-map')).toBeHidden();
 expect(requests.some(p=>p.includes('leaflet')||p==='/api/bus/map-config')).toBe(false);
});
test('blue live backup identifies OKTransit and never labels it as official EMT',async({page})=>{
 await data(page);let horizon=false;
 await page.route('**/api/bus/arrivals?*',r=>r.fulfill({json:{source:'ok',stop:'6_5703',asOf:new Date().toISOString(),outsideHorizon:horizon,arrivals:horizon?[]:[{at:new Date(Date.now()+90000).toISOString(),line:'86',destination:'Estacion De Atocha',vehicle:true}]}}));
 await page.goto('/bus/?stop=6_785');
 await expect(page.locator('#board-status')).toContainText('OKTransit estimate');await expect(page.locator('#board-status .schedule-icon')).toHaveCount(0);
 await expect(page.locator('#arrivals-list')).toContainText('Estacion De Atocha');await expect(page.locator('#emt-credit')).toBeHidden();
 horizon=true;await page.locator('#bus-refresh').click();
 await expect(page.locator('#board-status')).toContainText('Outside the forecast window');
 await expect(page.locator('#arrivals-list .bus-row')).toHaveCount(0);
 await page.locator('#language-select').selectOption('ru');
 await expect(page.locator('#board-status')).toContainText('Прогноз OKTransit');
});
test('zoom at top right, compact center buttons bottom left, selected-stop button zooms closer',async({page})=>{
 await data(page);await page.goto('/bus/?stop=6_510');
 const map=page.locator('#bus-map');
 await expect(map).toHaveAttribute('data-map-zoom','16');
 for(const width of [320,390,1100]){
  await page.setViewportSize({width,height:820});
  const b=await map.boundingBox(),z=await page.locator('.leaflet-control-zoom').boundingBox(),t=await page.locator('.map-tools').boundingBox();
  expect(z.x).toBeGreaterThan(b.x+b.width/2);
  expect(z.y-b.y).toBeLessThan(25);
  expect(t.x-b.x).toBeLessThan(20);
  expect(t.y).toBeGreaterThan(b.y+b.height/2);
  expect(t.x+t.width).toBeLessThan(z.x);
  expect(t.y+t.height).toBeLessThanOrEqual(b.y+b.height-8);
  expect(await page.locator('#map-to-stop').evaluate(e=>getComputedStyle(e,'::before').top)).toBe('4px');
 }
 await page.locator('.leaflet-control-zoom-out').click();await expect(map).toHaveAttribute('data-map-zoom','15');
 await page.locator('#map-to-stop').click();await expect(map).toHaveAttribute('data-map-zoom','17');
 await page.locator('.leaflet-control-zoom-in').click();await expect(map).toHaveAttribute('data-map-zoom','18');
 await page.locator('#map-to-stop').click();await expect(map).toHaveAttribute('data-map-zoom','18');
 await expect(page.locator('#map-location-note')).toBeEmpty();
});

test('overview groups more stops into compact markers and selected stop stays selectable',async({page})=>{
 await data(page);await page.setViewportSize({width:390,height:820});
 await page.goto('/bus/?stop=6_510');
 const map=page.locator('#bus-map'),selected=map.locator('.bus-pin.selected');
 await expect(selected).toBeVisible();
 for(let z=15;z>=12;z--){
  await map.locator('.leaflet-control-zoom-out').click();
  await expect(map).toHaveAttribute('data-map-zoom',String(z));
 }
 await expect.poll(()=>map.locator('.bus-pin').count()).toBeLessThan(35);
 const clusters=map.locator('.bus-pin').filter({has:page.locator('i', {hasText:/^\d+$/})});
 await expect.poll(()=>clusters.count()).toBeGreaterThan(0);
 await expect.poll(()=>clusters.evaluateAll(nodes=>Math.max(...nodes.map(n=>n.getBoundingClientRect().width)))).toBeLessThanOrEqual(34);
 await expect(selected).toBeVisible();
 // Cluster selection remains navigation, not a change to the actual stop groups.
 const cluster=clusters.first();await cluster.click();
 await expect(map).toHaveAttribute('data-map-zoom','14');
 await page.locator('#map-to-stop').click();await expect(map).toHaveAttribute('data-map-zoom','17');
 await expect(selected).toBeVisible();await selected.click();await expect(map).toBeHidden();
});

test.describe('touch quick zoom',()=>{
 test.use({hasTouch:true,viewport:{width:390,height:844}});
 test('real touch double tap and held drag down and up work in both engines',async({page})=>{
  await data(page);await page.goto('/bus/?stop=6_510');
  const map=page.locator('#bus-map');await expect(map).toHaveAttribute('data-map-zoom','16');await map.scrollIntoViewIfNeeded();
  const cdp=await page.context().newCDPSession(page);
  async function point(){
   return map.evaluate(el=>{
    const r=el.getBoundingClientRect();
    for(const f of [.25,.35,.45,.65,.75])for(const vert of [.5,.4,.6]){
     const x=Math.round(r.left+r.width*f),y=Math.round(r.top+r.height*vert);
     const target=document.elementFromPoint(x,y);
     if(target&&el.contains(target)&&!target.closest('.leaflet-marker-icon,.leaflet-marker-shadow,.leaflet-control,.leaflet-interactive,button,a'))return {x,y};
    }
    throw Error('No clear map background');
   });
  }
  async function event(type,pts){await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:pts});}
  const touch={id:1,radiusX:2,radiusY:2,force:1};
  async function tap(p){await event('touchStart',[{...p,...touch}]);await event('touchEnd',[]);}
  const pause=()=>page.waitForTimeout(70);
  let p=await point();await tap(p);await pause();await tap(p);
  await expect(map).toHaveAttribute('data-map-zoom','17');
  await page.waitForTimeout(450);p=await point();await tap(p);await pause();
  await event('touchStart',[{...p,...touch}]);
  const startMarker=await map.locator('.bus-pin.selected').elementHandle();
  for(const dy of [20,40,60,80,100,120,140]){
   await event('touchMove',[{x:p.x,y:p.y+dy,...touch}]);
   await expect.poll(async()=>Number(await map.getAttribute('data-map-zoom'))).toBeCloseTo(17+dy/140,2);
  }
  expect(await startMarker.evaluate(el=>el.isConnected)).toBe(true);
  await event('touchEnd',[]);await expect(map).toHaveAttribute('data-map-zoom','18');
  await page.waitForTimeout(450);p=await point();await tap(p);await pause();
  await event('touchStart',[{...p,...touch}]);for(const dy of [-20,-40,-60,-80,-100,-120,-140]){await event('touchMove',[{x:p.x,y:p.y+dy,...touch}]);await expect.poll(async()=>Number(await map.getAttribute('data-map-zoom'))).toBeCloseTo(18+dy/140,2);}
  await event('touchEnd',[]);await expect(map).toHaveAttribute('data-map-zoom','17');
  await expect(page.locator('#stop-kind')).toHaveText('EMT · № 78');await expect(map).toBeVisible();
  // Normal zoom controls still work after ending the held gesture.
  await page.locator('.leaflet-control-zoom-out').click();await expect(map).toHaveAttribute('data-map-zoom','16');
  await page.waitForTimeout(450);p=await point();
  // Native two-finger pinch is not captured by the one-handed recognizer.
  await event('touchStart',[{x:p.x-16,y:p.y,...touch,id:1},{x:p.x+16,y:p.y,...touch,id:2}]);
  await event('touchMove',[{x:p.x-35,y:p.y,...touch,id:1},{x:p.x+35,y:p.y,...touch,id:2}]);
  await event('touchEnd',[]);
  await expect.poll(async()=>Number(await map.getAttribute('data-map-zoom'))).toBeGreaterThan(16);
  await cdp.detach();
 });
});


test('Bus navigation label stays untranslated in every language on all three boards',async({page})=>{
 await data(page);
 for(const path of ['/metro/','/renfe/','/bus/']){
  await page.goto(path);
  for(const lang of ['es','en','fr','ru','uk','zh']){
   await page.locator('#language-select').selectOption(lang);
   await expect(page.locator('html')).toHaveAttribute('lang',lang);
   await expect(page.locator('.network-nav a[href="/bus/"]')).toHaveText('Bus');
  }
 }
});

test('Atocha hub loads all distinct boarding posts, preserves mixed networks and partial failures',async({page})=>{
 await data(page);
 const {buildHubs}=await import('../public/bus/hubs.mjs');
 const {parseStops,fold}=await import('../public/bus/model.mjs');
 const hub=buildHubs(parseStops(catalogue),fold).groups.find(x=>x.id==='hub-atocha'),members=catalogue.stops.filter(s=>hub.members.some(m=>m.id===s[0]));
 const byCode=new Map(members.map(s=>[s[0][0]+'_'+s[1],s]));
 let active=0,peak=0;const queried=[];
 // Use real catalogue boarding-point/line/destination evidence with explicit
 // simulated ETA responses. This test never contacts a live operator.
 await page.route('**/api/bus/arrivals?*',async r=>{
  const code=new URL(r.request().url()).searchParams.get('stop'),post=byCode.get(code);
  if(!post)return r.fallback();
  queried.push(code);active++;peak=Math.max(active,peak);
  await new Promise(resolve=>setTimeout(resolve,35));active--;
  if(code==='8_5708')return r.fulfill({status:503,json:{error:'fixture'}});
  const [line,destination]=post[6][0];
  return r.fulfill({json:{stop:code,asOf:new Date().toISOString(),source:code.startsWith('6_')&&code!=='6_5710'?'ok':'crtm',arrivals:[{line,destination,at:new Date(Date.now()+90000).toISOString(),vehicle:true}]}});
 });
 await page.goto('/bus/?stop=hub-atocha');
 await expect(page.locator('#stop-name')).toHaveText('Estación de Atocha');
 await expect(page.locator('#stop-kind')).toHaveText('Transport hub · 10 stops');
 await expect(page.locator('.hub-pin.selected')).toHaveAttribute('title','Estación de Atocha');
 await expect(page.locator('#bus-refresh')).toBeEnabled();
 await expect(page.locator('#board-status')).toContainText('9/10 stops');
 await expect(page.locator('#board-status')).toContainText('Some stops unavailable');
 await expect(page.locator('.hub-row')).toHaveCount(9);
 expect(new Set(queried)).toEqual(new Set(byCode.keys()));expect(peak).toBeLessThanOrEqual(3);
 await expect(page.locator('.hub-row .line.blue').first()).toBeVisible();
 await expect(page.locator('.hub-row .line.green').first()).toBeVisible();
 await expect(page.locator('.hub-row .schedule-icon')).toHaveCount(1);await expect(page.locator('#arrivals-list')).not.toContainText('CRTM time · unconfirmed');
 await expect(page.locator('.hub-row').filter({hasText:'№ 5710'}).locator('.schedule-icon')).toHaveAttribute('aria-label','Real time not confirmed');
 await expect(page.locator('.hub-row').filter({hasText:'№ 5707'}).locator('.line.blue')).toBeVisible();
 await page.locator('#language-select').selectOption('ru');await expect(page.locator('#stop-kind')).toContainText('10 остановок');
 await page.locator('#language-select').selectOption('en');
 await page.locator('.hub-post').filter({hasText:'№ 5710'}).click();
 await expect(page.locator('#stop-kind')).toHaveText('EMT · № 5710');await expect(page).toHaveURL(/stop=6_6118/);
 const back=page.locator('#parent-hub');await expect(back).toHaveAttribute('href','/bus/?stop=hub-atocha');await back.click();await expect(page).toHaveURL(/stop=hub-atocha/);await expect(page.locator('#parent-hub')).toBeHidden();
 await page.locator('#bus-selector').click();await page.locator('#bus-search').fill('Estación de Atocha');
 await expect(page.getByRole('option').first().locator('.bus-result-name')).toHaveText('Estación de Atocha');
 await page.getByRole('option').first().click();await expect(page).toHaveURL(/stop=hub-atocha/);
 await page.reload();await expect(page.locator('#stop-name')).toHaveText('Estación de Atocha');
 await expect(page.locator('#bus-refresh')).toBeEnabled();await expect(page.locator('.hub-row')).toHaveCount(9);
});


test('former Hospital hub opens a choice of directions, with no board mixing opposite stops',async({page})=>{
 await data(page);
 await page.goto('/bus/?stop=hub-hospital-12-octubre');
 await expect(page.locator('#bus-picker')).toBeVisible();
 await expect(page.locator('#bus-options').getByRole('option')).toHaveCount(5);
 const south=page.locator('#bus-options').getByRole('option').filter({hasText:'3 stops'});
 await expect(south).toHaveCount(1);await south.click();
 await expect(page).toHaveURL(/stop=hub-near-6_6130/);
 await expect(page.locator('#stop-kind')).toContainText('3 stops');
 await expect(page.locator('#route-list')).toContainText('VILLAVERDE');
 await expect(page.locator('#route-list')).toContainText('N14 → RESINA-TRANSVERSAL SEXTA');
 await expect(page.locator('#route-list')).not.toContainText('N14 → Pº PRADO-BANCO DE ESPAÑA');
 await page.goto('/bus/?stop=6_783');await expect(page.locator('#stop-kind')).toContainText('5380');
 await expect(page.locator('#parent-hub')).toHaveAttribute('href','/bus/?stop=hub-near-6_783');
 await expect(page.locator('#route-list')).toContainText('N14 → Pº PRADO-BANCO DE ESPAÑA');
 await page.locator('#parent-hub').click();await expect(page.locator('#stop-kind')).toContainText('2 stops');
 await expect(page.locator('#route-list')).not.toContainText('N14 → RESINA-TRANSVERSAL SEXTA');
});

test('nearby same-direction EMT and regional posts have one directional map pin and parent link',async({page})=>{
 await data(page);
 const {buildHubs}=await import('../public/bus/hubs.mjs');const {parseStops,fold}=await import('../public/bus/model.mjs');
 const hub=buildHubs(parseStops(catalogue),fold).groups.find(g=>g.directional&&Number.isFinite(g.bearing)&&g.members.length===2&&g.members.some(s=>s.network==='6')&&g.members.some(s=>s.network==='8'));
 await page.goto('/bus/?stop='+hub.id);
 await expect(page.locator('#stop-name')).toHaveText(hub.name);
 await expect(page.locator('#stop-kind')).toContainText('2 stops');
 await expect(page.locator('.hub-pin.selected svg')).toBeVisible();
 expect(await page.locator('.hub-pin.selected svg').evaluate(e=>e.style.transform)).toBe('rotate('+hub.bearing+'deg)');
 const member=hub.members.find(s=>s.network==='6');
 await page.goto('/bus/?stop='+member.id);await expect(page.locator('#stop-kind')).toHaveText('EMT · № '+member.code);
 await expect(page.locator('#parent-hub')).toHaveAttribute('href','/bus/?stop='+hub.id);
 await page.locator('#parent-hub').click();await expect(page).toHaveURL(new RegExp('stop='+hub.id));
});


test('equal stop number 5380 opens a common board with both operators and preserved exact posts',async({page})=>{
 await data(page);const seen=[];
 await page.route('**/api/bus/arrivals?*',async r=>{
  const code=new URL(r.request().url()).searchParams.get('stop');
  if(!['6_5380','8_5380'].includes(code))return r.fallback();
  seen.push(code);return r.fulfill({json:{stop:code,asOf:new Date().toISOString(),source:'crtm',arrivals:[{line:code[0]==='6'?'N14':'411',destination:code[0]==='6'?'Cibeles':'Legazpi',at:new Date(Date.now()+90000).toISOString()}]}});
 });
 await page.goto('/bus/');await page.locator('#bus-selector').click();const q=page.locator('#bus-search');await q.fill('5380');
 await expect(page.locator('#bus-options').getByRole('option').first()).toContainText('2 stops');
 await q.press('Enter');await expect(page).toHaveURL(/stop=hub-near-6_783/);await expect(page.locator('#stop-kind')).toContainText('2 stops');
 await expect(page.locator('.hub-row')).toHaveCount(2);expect(new Set(seen)).toEqual(new Set(['6_5380','8_5380']));
 await expect(page.locator('.hub-row .line.blue')).toBeVisible();await expect(page.locator('.hub-row .line.green')).toBeVisible();
 await expect(page.locator('.hub-row .schedule-icon')).toHaveCount(1);await expect(page.locator('#arrivals-list')).not.toContainText('CRTM time · unconfirmed');
 await page.goto('/bus/?stop=8_5380');await expect(page.locator('#stop-kind')).toHaveText('Interurban · № 5380');await expect(page.locator('#parent-hub')).toHaveAttribute('href','/bus/?stop=hub-near-6_783');
});


test('Legazpi 3644 and both 3201 posts share one three-stop board',async({page})=>{
 await data(page);await page.goto('/bus/?stop=hub-near-6_3138');
 await expect(page.locator('#stop-kind')).toHaveText('Stop group · 3 stops');
 await expect(page.locator('.hub-pin.selected svg')).toBeVisible();
 expect(await page.locator('.hub-pin.selected svg').evaluate(e=>e.style.transform)).toBe('rotate(110deg)');
 await page.locator('#bus-selector').click();await page.locator('#bus-search').fill('3201');
 await expect(page.locator('#bus-options').getByRole('option').first()).toContainText('3 stops');
 await page.locator('#bus-search').press('Enter');await expect(page).toHaveURL(/stop=hub-near-6_3138/);
 await page.goto('/bus/?stop=6_3138');await expect(page.locator('#parent-hub')).toHaveAttribute('href','/bus/?stop=hub-near-6_3138');
 await page.goto('/bus/?stop=hub-near-6_1040');await expect(page.locator('#stop-kind')).toContainText('2 stops');
 await expect(page.locator('.hub-pin.selected svg')).toBeVisible();expect(await page.locator('.hub-pin.selected svg').evaluate(e=>e.style.transform)).toBe('');
});

test('localized SEO landing URLs keep language, metadata, network and shared stop',async({page,request})=>{
 await data(page);
 // The browser prefers English, but a specific search result must open in its own language.
 await page.goto('/ru/metro/?station=410');
 await expect(page.locator('html')).toHaveAttribute('lang','ru');
 await expect(page).toHaveTitle('Метро Мадрида: расписание и ближайшие поезда | Andén');
 await expect(page.locator('#station-name')).toHaveText('Almendrales');
 await page.locator('.network-nav a[href="/ru/renfe/"]').click();
 await expect(page).toHaveURL(/\/ru\/renfe\/$/);await expect(page.locator('html')).toHaveAttribute('lang','ru');
 await expect(page).toHaveTitle('Cercanías Мадрид: расписание электричек | Andén');
 await page.goto('/ru/bus/?stop=6_510');await expect(page.locator('#stop-kind')).toHaveText('EMT · № 78');
 await expect(page.locator('html')).toHaveAttribute('lang','ru');
 await expect(page).toHaveTitle('Автобусы Мадрида: расписание и время прибытия | Andén');
 await page.locator('#language-select').selectOption('fr');
 await expect(page).toHaveURL(/\/fr\/bus\/\?stop=6_510/);await expect(page.locator('html')).toHaveAttribute('lang','fr');
 await expect(page.locator('#stop-kind')).toHaveText('EMT · № 78');
 await expect(page).toHaveTitle('Bus de Madrid : horaires et prochains passages | Andén');
 await page.locator('#language-select').selectOption('auto');
 await expect(page).toHaveURL(/\/bus\/\?stop=6_510/);await expect(page.locator('html')).toHaveAttribute('lang','en');
 await expect(page.locator('meta[name=description]')).toHaveAttribute('content',/Check EMT and interurban bus arrival times/);
 for(const route of ['/es/metro/','/en/renfe/','/zh/bus/']){
  const res=await request.get(route);expect(res.ok()).toBe(true);expect(await res.text()).toContain(`rel="canonical" href="https://anden.air17.eu.org${route}"`);
 }
 const icon=await request.get('/icon-train-board-192.png');expect(icon.ok()).toBe(true);expect(icon.headers()['content-type']).toContain('image/png');
});

test('all six languages keep the public board title, heading and controls in the same language',async({page},info)=>{
 test.skip(info.project.name==='legacy-map','Board copy is independent of the Leaflet engine.');
 test.setTimeout(75_000);
 await data(page);await page.route('https://fonts.**/*',r=>r.abort());await page.addInitScript(()=>localStorage.setItem('anden-bus-map','closed'));
 const {boardMetadata}=await import('../public/search-copy.mjs'),{translateNetwork}=await import('../public/renfe-i18n.mjs'),{busIntro,dictionary}=await import('../public/bus/strings.mjs');
 for(const l of ['es','en','fr','ru','uk','zh'])for(const net of ['metro','renfe','bus']){
  const t=k=>translateNetwork(l,k,{},net),[title,desc]=boardMetadata(net,l);
  await page.goto('/'+l+'/'+net+'/',{waitUntil:'domcontentloaded'});
  await expect(page.locator('html')).toHaveAttribute('lang',l);await expect(page).toHaveTitle(title);
  await expect(page.locator('meta[name=description]')).toHaveAttribute('content',desc);
  await expect(page.locator('.brand')).toHaveAttribute('aria-label',t('home'));await expect(page.locator('.github-link')).toHaveAttribute('aria-label',t('githubLabel'));
  await expect(page.locator('#site-guide-link')).toHaveAttribute('href','/api/guide/'+l+'/');
  await expect(page.locator('#site-about-link')).toHaveAttribute('href','/'+l+'/about/');
  await expect(page.locator('#site-hours-link')).toHaveAttribute('href','/'+l+'/'+net+'/hours/');
  await expect(page.locator('#site-incidents-link')).toHaveAttribute('href','/api/guide/'+l+'/'+net+'/incidents/');
  const scheduleHref=net==='metro'?'/'+l+'/metro/intervals/':net==='renfe'?'/api/guide/'+l+'/renfe/timetable/':'/api/guide/'+l+'/bus/intervals/';
  await expect(page.locator('#site-timetable-link')).toHaveAttribute('href',scheduleHref);



  const h=net==='bus'?busIntro[l][1]:t('heroLast');await expect(page.getByRole('heading',{level:1})).toContainText(h);
  if(net==='bus'){await expect(page.locator('#near-close')).toHaveAttribute('aria-label',t('close'));await expect(page.locator('#bus-search')).toHaveAttribute('placeholder',dictionary(l).placeholder);}
  else await expect(page.locator('#search')).toHaveAttribute('placeholder',t('searchPlaceholder'));
 }
});

test('information links follow the adaptive language and open a usable source guide',async({page},info)=>{
 test.skip(info.project.name==='legacy-map','Footer is independent of map engine.');
 await data(page);await page.setViewportSize({width:320,height:780});await page.goto('/metro/');
 await expect(page.locator('#site-about-link')).toHaveAttribute('href','/en/about/');
 await page.locator('#language-select').selectOption('ru');
 await expect(page.locator('#site-guide-link')).toHaveAttribute('href','/api/guide/ru/');
 await expect(page.locator('#site-about-link')).toHaveAttribute('href','/ru/about/');
 await page.locator('#site-about-link').click();
 await expect(page).toHaveURL(/\/ru\/about\/$/);await expect(page.locator('html')).toHaveAttribute('lang','ru');
 await expect(page.locator('.source-card')).toHaveCount(4);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
 await expect(page.locator('a[href="/api/guide/ru/"]')).toBeVisible();
});
