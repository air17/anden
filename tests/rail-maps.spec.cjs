const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const {join}=require('node:path');
const data=net=>JSON.parse(fs.readFileSync(join(__dirname,'..','data',net==='metro'?'stations.json':'renfe-stations.json'),'utf8')).stations;
const tile='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
for(const net of ['metro','renfe']){
 for(const [width,scheme,language] of [[390,'dark','ru'],[1100,'light','es']]){
  test(net+' real track map, '+width+' '+scheme,async({page,context},info)=>{
   const requested=[];
   page.on('request',req=>requested.push(new URL(req.url()).pathname));
   await page.setViewportSize({width,height:860});
   await page.emulateMedia({colorScheme:scheme});
   await page.route('https://tile.openstreetmap.org/**',r=>r.fulfill({contentType:'image/png',body:Buffer.from(tile,'base64')}));
   await page.route('https://fonts.**/**',r=>r.abort());
   const stations=data(net);
   await page.route('**/api/'+(net==='metro'?'':'renfe/')+'stations',r=>r.fulfill({json:{stations}}));
   const arrivals=[];page.on('request',r=>{if(r.url().includes('/arrivals?'))arrivals.push(r.url());});
   await page.goto('/'+language+'/'+net+'/');
   await expect(page.locator('html')).toHaveAttribute('data-started','true');
   const card=page.locator('#rail-map-card'),summary=card.locator('summary');
   await expect(summary).toHaveText(language==='ru'?'Карта станций':'Mapa de estaciones');
   await expect(card).not.toHaveAttribute('open','');
   expect(requested.filter(p=>p.includes('/rail-map/')||p.includes('leaflet')||p.includes('map-config'))).toEqual([]);
   await summary.click();
   const map=page.locator('#rail-map');
   const expected=info.project.name==='legacy-map'?'1.9.4':'2.0.0-beta.6';
   await expect(map).toHaveAttribute('data-leaflet-version',expected);
   await expect(map.locator('[data-rail-line]')).toHaveCount(net==='metro'?16:13);
   expect(requested.filter(p=>p.endsWith('-geometry.mjs')).length).toBe(1);
   const darkRoutes=net==='metro'?['6']:['C8','C8A','C8B'];
   for(const id of darkRoutes){
    await expect(map.locator('[data-rail-line="'+id+'"]')).toHaveAttribute('stroke','#000000');
    await expect(map.locator('[data-rail-outline="'+id+'"]')).toHaveAttribute('stroke','#ffffff');
    await expect(map.locator('[data-rail-outline="'+id+'"]')).toHaveAttribute('stroke-width','7');
    await expect(card.locator('button[data-line="'+id+'"]')).toHaveCSS('background-color','rgb(0, 0, 0)');
   }
   if(net==='metro'){
    for(let n=1;n<=12;n++)await expect(card.locator('button[data-line="'+n+'"]')).toHaveText(String(n));
    await expect(card.locator('button[data-line="ML1"]')).toHaveText('ML1');
    await expect(card.locator('button[data-line="R"]')).toHaveText('R');
   }
   const pins=map.locator('[data-station]');
   await expect(pins.first()).toBeVisible();
   const labels=map.locator('.rail-map-station-label');
   await expect(labels).toHaveCount(await pins.count());
   const stationNames=Object.fromEntries(stations.map(s=>[String(s.id),s.name]));
   expect(await pins.evaluateAll((elements,names)=>elements.every(pin=>{
    const d=pin.querySelector('span'),l=pin.querySelector('.rail-map-station-label');
    return l.textContent===names[pin.dataset.station]&&l.getAttribute('aria-hidden')==='true'&&
     getComputedStyle(l).pointerEvents==='none'&&l.getBoundingClientRect().bottom<=d.getBoundingClientRect().top;
   }),stationNames)).toBe(true);
   const tiles=map.locator('.leaflet-tile-pane');
   const filters={light:'grayscale(1) brightness(1.04) contrast(0.84)',dark:'grayscale(1) contrast(0.84) brightness(0.7)'};
   await expect(tiles).toHaveCSS('filter',filters[scheme]);
   await expect(labels.first()).toHaveCSS('color',scheme==='dark'?'rgb(245, 247, 250)':'rgb(23, 43, 56)');
   await page.locator('#theme-select').selectOption(scheme==='dark'?'light':'dark');
   await expect(tiles).toHaveCSS('filter',filters[scheme==='dark'?'light':'dark']);
   await expect(labels.first()).toHaveCSS('color',scheme==='dark'?'rgb(23, 43, 56)':'rgb(245, 247, 250)');
   await page.locator('#theme-select').selectOption(scheme);
   await expect(tiles).toHaveCSS('filter',filters[scheme]);
   for(const selector of ['.leaflet-map-pane','.leaflet-overlay-pane','.leaflet-marker-pane','.leaflet-control-container'])
    await expect(map.locator(selector)).toHaveCSS('filter','none');
   const id=net==='metro'?'3':'C5';
   const line=card.locator('button[data-line="'+id+'"]');
   await line.click();await expect(line).toHaveAttribute('aria-pressed','true');
   await expect(map.locator('[data-rail-line="'+id+'"]')).toHaveAttribute('stroke',net==='metro'?'#FDD700':'#FECB00');
   await card.locator('button.rail-all').click();
   await expect(card.locator('button.rail-all')).toHaveAttribute('aria-pressed','true');
   await card.locator('.rail-map-tools button').first().click();await expect(map).toHaveAttribute('data-map-zoom','16');
   const wanted=net==='metro'?'539':'18000',at=stations.find(s=>s.id===wanted);
   const before=await page.locator('#station-name').textContent();
   await context.grantPermissions(['geolocation']);await context.setGeolocation({latitude:at.lat,longitude:at.lon});
   await card.locator('.rail-map-tools button').last().click();await expect(map.locator('.rail-map-position')).toHaveCount(1);
   await expect(page.locator('#station-name')).toHaveText(before);
   const target=map.locator('[data-station="'+wanted+'"]');
   await expect(target).toHaveCount(1);
   if(width===390)await target.click();else {await target.focus();await page.keyboard.press('Enter');}
   await expect(card).not.toHaveAttribute('open','');await expect(page.locator('#station-name')).toHaveText(stations.find(s=>s.id===wanted).name);
   await expect.poll(()=>arrivals.some(url=>new URL(url).searchParams.get('station')===wanted)).toBe(true);
   await summary.click();await expect(map).toBeVisible();
   await expect(map.locator('.rail-map-pin.current')).toHaveAttribute('data-station',wanted);
   await expect(map.locator('.rail-map-pin.current .rail-map-station-label')).toHaveText(stationNames[wanted]);
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   await page.reload();await expect(card).not.toHaveAttribute('open','');
  });
 }
}
test('failure to load geometry does not break the board; failed modern engine falls back',async({page})=>{
 await page.route('https://tile.openstreetmap.org/**',r=>r.fulfill({contentType:'image/png',body:Buffer.from(tile,'base64')}));
 await page.route('**/rail-map/metro-geometry.mjs',r=>r.abort());
 await page.goto('/en/metro/');await page.locator('#rail-map-card summary').click();await expect(page.locator('.rail-map-retry')).toBeVisible();
 await page.locator('#station-button').click();await expect(page.locator('#station-dialog')).toBeVisible();
 await page.route('**/bus/vendor/leaflet2/leaflet.js',r=>r.abort());
 await page.goto('/en/renfe/');await page.locator('#rail-map-card summary').click();
 await expect(page.locator('#rail-map')).toHaveAttribute('data-leaflet-version','1.9.4');
});
