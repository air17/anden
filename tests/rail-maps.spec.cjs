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
   await expect(labels.first()).toBeHidden(); // Initial city zoom (13).
   await card.locator('.rail-map-tools button').first().click();
   await expect(labels.first()).toBeVisible();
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

for(const net of ['bus','metro','renfe'])test(net+' live position lifecycle and contextual rail names only at street zoom',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.addInitScript(()=>{
  window.gps={watches:[],cleared:[]};
  Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
   watchPosition(ok,fail,opts){gps.watches.push({ok,fail,opts});return gps.watches.length;},
   clearWatch(id){gps.cleared.push(id);},
  }});
 });
 // Separate nearby transfer landmarks so names from each network are readable.
 for(const n of ['metro','renfe']){
  const stations=data(n);
  await page.route('**/api/'+(n==='metro'?'':'renfe/')+'stations',r=>r.fulfill({json:{stations}}));
 }
 await page.route('https://tile.openstreetmap.org/**',r=>r.fulfill({contentType:'image/png',body:Buffer.from(tile,'base64')}));
 if(net==='bus'){
  const catalog=JSON.parse(require('node:zlib').gunzipSync(fs.readFileSync(join(__dirname,'..','data/bus-catalogue.json.gz'))));
  await page.route('**/api/bus/stops',r=>r.fulfill({json:catalog}));
 }
 await page.goto('/en/'+net+'/');
 const toggle=page.locator(net==='bus'?'#map-toggle':'#rail-map-card summary');
 if(net!=='bus')await toggle.click();
 const map=page.locator(net==='bus'?'#bus-map':'#rail-map');
 await expect.poll(()=>page.evaluate(()=>gps.watches.length)).toBe(1);
 const fix=(idx,lat,lon)=>page.evaluate(([i,latitude,longitude])=>gps.watches[i].ok({coords:{latitude,longitude}}),[idx,lat,lon]);
 const dot=map.locator(net==='bus'?'.location-dot':'.rail-map-position');
 const [lat,lon]=net==='bus'?[40.417,-3.703]:net==='metro'?[40.4066,-3.6894]:[40.405,-3.695];
 await fix(0,lat,lon);
 await expect(dot).toBeVisible();
 const position=()=>dot.evaluate(el=>el.style.transform);
 const before=await position();
 await fix(0,lat+.0004,lon-.0002);
 await expect.poll(position).not.toBe(before); // live marker moves without dragging camera
 await expect(map.locator('.rail-context-pin').first()).toBeVisible();
 if(Number(await map.getAttribute('data-map-zoom'))===15){await expect(map.locator('.context-name:visible,.rail-map-station-label:visible')).toHaveCount(0);await map.locator('.leaflet-control-zoom-in').click();}
 await expect(map.locator('.context-name').first()).toBeVisible();
 if(net==='bus')for(const n of ['metro','renfe'])await expect(map.locator('.context-symbol.'+n).first()).toBeVisible();
 // Zoom below the SAME 16 threshold on every network and back.
 while(Number(await map.getAttribute('data-map-zoom'))>=16){
  const z=await map.getAttribute('data-map-zoom');await map.locator('.leaflet-control-zoom-out').click();
  await expect(map).not.toHaveAttribute('data-map-zoom',z);
 }
 await expect(map.locator('.context-name:visible,.rail-map-station-label:visible')).toHaveCount(0);
 await map.locator('.leaflet-control-zoom-in').click();await expect(map.locator('.context-name').first()).toBeVisible();
 await toggle.click();await expect.poll(()=>page.evaluate(()=>gps.cleared)).toEqual([1]);await expect(dot).toHaveCount(0);
 await toggle.click();await expect.poll(()=>page.evaluate(()=>gps.watches.length)).toBe(2);
 await fix(0,40.416,-3.72);await expect(dot).toHaveCount(0);
 await page.evaluate(()=>gps.watches[1].fail({code:1}));
 await expect(page.locator(net==='bus'?'#map-location-note':'.rail-map-message')).not.toBeEmpty();
 await page.locator(net==='bus'?'#map-to-me':'.rail-map-tools button:last-child').click();
 await expect.poll(()=>page.evaluate(()=>gps.watches.length)).toBe(3);
 await fix(2,40.4052,-3.6951);await expect(dot).toBeVisible();
});

// Exercise native station links through the public application, not just DOM
// counts. An unobstructed logo opens its station; overlaps are tested below.
for(const [net,target,id,zoom,scheme] of [
 ['bus','metro','539',13,'dark'],['bus','renfe','18000',16,'light'],
 ['metro','renfe','18000',15,'dark'],['renfe','metro','539',15,'light'],
])test(net+' → '+target+': full-colour station opens exact board at z'+zoom,async({page,context})=>{
 const row=data(target).find(s=>s.id===id);
 await page.setViewportSize({width:390,height:830});await page.emulateMedia({colorScheme:scheme});
 await context.grantPermissions(['geolocation']);await context.setGeolocation({latitude:row.lat,longitude:row.lon+.0008});
 for(const n of ['metro','renfe'])await page.route('**/api/'+(n==='metro'?'':'renfe/')+'stations',r=>r.fulfill({json:{stations:data(n)}}));
 if(net==='bus')await page.route('**/api/bus/stops',r=>r.fulfill({json:{version:1,stops:[['6_10','732','J. Ortega y Gasset',40.430228,-3.680596,273,[]]]}}));
 await page.route('https://tile.openstreetmap.org/**',r=>r.fulfill({contentType:'image/png',body:Buffer.from(tile,'base64')}));
 await page.goto('/ru/'+net+'/');if(net!=='bus')await page.locator('#rail-map-card summary').click();
 const map=page.locator(net==='bus'?'#bus-map':'#rail-map');await expect(map.locator('.location-dot,.rail-map-position')).toBeVisible();
 while(Number(await map.getAttribute('data-map-zoom'))>zoom){
  const from=await map.getAttribute('data-map-zoom');await map.locator('.leaflet-control-zoom-out').click();
  await expect(map).not.toHaveAttribute('data-map-zoom',from);
 }
 await expect(map).toHaveAttribute('data-map-zoom',String(zoom));
 const link=map.locator('a.context-symbol.'+target+'[data-station-id="'+id+'"]');
 await expect(link).toHaveAttribute('href','/ru/'+target+'/?station='+id);
 await expect(link).toBeVisible();await expect(link).toHaveCSS('opacity','1');
 await expect(link).toHaveCSS('background-color','rgba(0, 0, 0, 0)');await expect(link).toHaveCSS('border-width','0px');await expect(link).toHaveCSS('box-shadow','none');
 expect(await link.evaluate(el=>getComputedStyle(el,'::after').content)).toBe('none');
 const layers=await map.evaluate(m=>{
  const z=el=>el?Number(getComputedStyle(el).zIndex):null;
  return {context:z(m.querySelector('.rail-context-pin').parentElement),titles:z([...m.querySelectorAll('.leaflet-pane')].find(el=>el.className.toLowerCase().replace(/-/g,'').includes('railcontextnamespane'))),
   primary:z(m.querySelector('.leaflet-marker-pane')),routes:z(m.querySelector('.leaflet-overlay-pane')),bikes:z([...m.querySelectorAll('.leaflet-pane')].find(el=>el.className.toLowerCase().includes('bici')))};
 });
 expect(layers.titles).not.toBeNull();expect(layers.titles).toBeLessThan(layers.context);expect(layers.context).toBeLessThan(layers.primary);expect(layers.context).toBeLessThan(layers.routes);
 if(net==='bus'){expect(layers.bikes).not.toBeNull();expect(layers.context).toBeLessThan(layers.bikes);}
 if(zoom>=16){const name=map.locator('.context-name').first();await expect(name).toHaveCSS('pointer-events','none');expect(await name.evaluate(el=>el.tagName==='SPAN'&&!el.closest('a,button')&&!el.hasAttribute('tabindex'))).toBe(true);}
 const visual=await link.evaluate(el=>({image:getComputedStyle(el,'::before').backgroundImage,filter:getComputedStyle(el,'::before').filter,width:el.offsetWidth}));
 expect(visual.image).toContain(target==='metro'?'operator-metro.png':'operator-cercanias.svg');expect(visual.filter).toBe('none');expect(visual.width).toBeGreaterThanOrEqual(20);
 if(zoom<16)await expect(map.locator('.context-name:visible,.rail-map-station-label:visible')).toHaveCount(0);
 const nav=page.waitForRequest(r=>r.isNavigationRequest()&&new URL(r.url()).searchParams.get('station')===id);
 if(net==='renfe'){await link.focus();await page.keyboard.press('Enter');}else await link.click();
 await nav;await expect.poll(()=>new URL(page.url()).pathname).toBe('/ru/'+target+'/');await expect(page.locator('#station-name')).toHaveText(row.name);
});

for(const net of ['bus','metro','renfe'])test(net+' active stop wins a direct overlap with another network',async({page,context})=>{
 const primary=net==='bus'?{id:'6_10',name:'J. Ortega y Gasset',lat:40.430228,lon:-3.680596}:data(net).find(s=>s.name==='Sol');
 const other=net==='metro'?'renfe':'metro',contextId=other==='metro'?'627':'18101';
 for(const n of ['metro','renfe'])await page.route('**/api/'+(n==='metro'?'':'renfe/')+'stations',r=>{
  const stations=n===other?[{...data(n).find(s=>s.id===contextId),name:'Context station',lat:primary.lat,lon:primary.lon}]:data(n);
  return r.fulfill({json:{stations}});
 });
 if(net==='bus')await page.route('**/api/bus/stops',r=>r.fulfill({json:{version:1,stops:[['6_10','732',primary.name,primary.lat,primary.lon,273,[]],['6_100','1494','Otro',40.478871,-3.706563,243,[]]]}}));
 await page.route('https://tile.openstreetmap.org/**',r=>r.fulfill({contentType:'image/png',body:Buffer.from(tile,'base64')}));
 await page.setViewportSize({width:390,height:830});await context.grantPermissions(['geolocation']);await context.setGeolocation({latitude:primary.lat,longitude:primary.lon+.001});
 await page.goto('/en/'+net+'/'+(net==='bus'?'?stop=6_100':''));if(net!=='bus')await page.locator('#rail-map-card summary').click();
 const map=page.locator(net==='bus'?'#bus-map':'#rail-map'),shape=net==='bus'?'.bus-pin':'.rail-map-pin';
 await expect(map.locator('.location-dot,.rail-map-position')).toBeVisible();
 const selector='a.context-symbol.'+other+'[data-station-id="'+contextId+'"]';
 // The context layer is repainted on moveend; don't hold a transient marker
 // across the scroll, rectangle measurement and hit-test operations.
 await map.scrollIntoViewIfNeeded();
 let point;
 await expect.poll(async()=>{
  point=await map.evaluate((m,{selector,shape})=>{
   const logo=m.querySelector(selector);if(!logo)return null;
   const b=logo.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;
   return b.width>0&&b.height>0&&document.elementFromPoint(x,y)?.closest(shape)?{x,y}:null;
  },{selector,shape});
  return !!point;
 }).toBe(true);
 await page.mouse.click(point.x,point.y);
 await expect.poll(()=>new URL(page.url()).pathname).toBe('/en/'+net+'/');
 if(net==='bus')await expect(page.locator('#stop-kind')).toContainText('732');else await expect(page.locator('#station-name')).toHaveText(primary.name);
 await expect(map).toBeHidden();
});

for(const net of ['bus','metro','renfe'])test(net+' hides contextual rail stations when zooming out to 12 and restores them when zooming in',async({page,context})=>{
 const primary=net==='bus'?{id:'6_10',name:'J. Ortega y Gasset',lat:40.430228,lon:-3.680596}:data(net).find(s=>s.name==='Sol');
 const others=['metro','renfe'].filter(n=>n!==net);
 for(const n of ['metro','renfe'])await page.route('**/api/'+(n==='metro'?'':'renfe/')+'stations',r=>{
  const stations=n===net?data(n):[{...data(n)[0],name:n+' contextual station',lat:primary.lat+.00004,lon:primary.lon-.00003}];
  return r.fulfill({json:{stations}});
 });
 if(net==='bus')await page.route('**/api/bus/stops',r=>r.fulfill({json:{version:1,stops:[['6_10','732',primary.name,primary.lat,primary.lon,273,[]]]}}));
 await page.route('https://tile.openstreetmap.org/**',r=>r.fulfill({contentType:'image/png',body:Buffer.from(tile,'base64')}));
 await page.setViewportSize({width:390,height:830});await context.grantPermissions(['geolocation']);await context.setGeolocation({latitude:primary.lat,longitude:primary.lon});
 await page.goto('/en/'+net+'/');if(net!=='bus')await page.locator('#rail-map-card summary').click();
 const map=page.locator(net==='bus'?'#bus-map':'#rail-map'),main=net==='bus'?'.bus-pin':'.rail-map-pin';
 await expect(map.locator('.location-dot,.rail-map-position')).toBeVisible();
 const zoom=async(target)=>{
  while(Number(await map.getAttribute('data-map-zoom'))!==target){
   const from=await map.getAttribute('data-map-zoom');await map.locator('.leaflet-control-zoom-'+(Number(from)<target?'in':'out')).click();
   await expect(map).not.toHaveAttribute('data-map-zoom',from);
  }
 };
 await zoom(19);
 for(const n of others)await expect(map.locator('.context-symbol.'+n)).toBeVisible();
 await expect(map.locator('.context-name')).toHaveCount(others.length);
 if(net!=='bus')await expect(map.locator('.rail-map-station-label:visible').first()).toBeVisible();
 await zoom(16);
 await expect(map.locator('.context-name')).toHaveCount(others.length);
 await zoom(15);
 await expect(map.locator('.context-name')).toHaveCount(0);
 await zoom(13);
 for(const n of others)await expect(map.locator('.context-symbol.'+n)).toBeVisible();
 await zoom(12);
 await expect(map.locator('.rail-context-pin,.rail-name-pin')).toHaveCount(0);
 await expect(map.locator(main).first()).toBeVisible();
 await zoom(6);
 await expect(map.locator('.rail-context-pin,.rail-name-pin')).toHaveCount(0);
 await expect(map.locator(main).first()).toBeVisible();
 await zoom(13);
 for(const n of others)await expect(map.locator('.context-symbol.'+n)).toBeVisible();
 await zoom(16);
 await expect(map.locator('.context-name')).toHaveCount(others.length);
});
