const {test,expect}=require('@playwright/test');
const origin='http://127.0.0.1:8787';
const now=Date.parse('2026-12-03T11:00:00Z');
const metro={id:'627',name:'Sol',lines:['1','2','3']},renfe={id:'35702',name:'Doce de Octubre',lines:['C5']};
const directions=[['3','Moncloa'],['1','Pinar de Chamartín'],['2','Las Rosas'],['3','El Casar'],['2','Cuatro Caminos'],['1','Valdecarros']];
function makeBoard(r){
 const names=['Atocha','Méndez Álvaro','Doce de Octubre','Orcasitas','Puente Alcocer','Villaverde Alto','Zarzaquemada','Leganés','Parque Polvoranca','La Serna','Fuenlabrada','Humanes'];
 const routes=[{stops:names,current:2,stopIds:names.map((_,i)=>i===2?renfe.id:String(30000+i))}];
 const rows=r?[['C5','Humanes'],['C5','Móstoles El Soto']]:directions;
 const arrivals=rows.map(([line,destination],i)=>({line,destination,platform:String(1+i%2),tripId:'fixture-'+i,
  minutes:2+i,departureAt:new Date(now+(2+i)*60000).toISOString(),realtime:true,...(r?{routeIndex:0}:{})}));
 return {station:r?renfe:metro,arrivals,routes,fetchedAt:new Date(now).toISOString()};
}
async function open(page,r=false,{alerts=[],extraStations=[]}={}){
 const data=makeBoard(r);await page.clock.setFixedTime(new Date(now));
 await page.addInitScript(s=>localStorage.setItem(s.key,JSON.stringify(s.station)),{key:r?'anden-renfe-station':'anden-station',station:data.station});
 await page.route('**/*',route=>{
  const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
  if(u.pathname.endsWith('/stations'))return route.fulfill({json:{stations:[data.station,...extraStations]}});
  if(u.pathname.endsWith('/incidents'))return route.fulfill({json:{alerts,updatedAt:new Date(now).toISOString(),stale:false}});
  if(u.pathname.endsWith('/arrivals'))return route.fulfill({json:data});
  return route.continue();
 });
 await page.goto(r?'/renfe/':'/');
 await expect(page.locator('.arrival').first()).toBeVisible();
}
// Read the whole pair and its detail row in one synchronous layout snapshot.
// Opening the wide route can scroll the viewport in requestAnimationFrame;
// separate boundingBox() calls may otherwise mix pre- and post-scroll positions.
async function spreadGeometry(page){
 return page.evaluate(()=>{
  const [first,second]=document.querySelectorAll('#arrivals > .arrival');
  const sheet=document.querySelector('#arrivals > .wide-route-sheet');
  const x=window.scrollX,y=window.scrollY;
  const rect=node=>{const r=node.getBoundingClientRect();return {x:r.x+x,y:r.y+y,width:r.width,height:r.height};};
  return {a:rect(first),b:rect(second),s:rect(sheet)};
 });
}
function expectSpread({a,b,s},neighborHeight){
 expect(Math.abs(a.y-b.y)).toBeLessThan(2);expect(Math.abs(neighborHeight-b.height)).toBeLessThan(2);
 expect(s.y).toBeGreaterThanOrEqual(b.y+b.height);expect(s.width).toBeGreaterThan(1.9*b.width);
}
test('Metro: a spread follows the selected pair, with compact siblings and no page overflow',async({page})=>{
 await open(page);const cards=page.locator('.arrival'),sheet=page.locator('.wide-route-sheet');
 const neighbor=await cards.nth(1).boundingBox();await cards.first().click();
 await expect(sheet).toBeVisible();await expect(cards.first()).toHaveAttribute('aria-controls','expanded-wide-route');
 expectSpread(await spreadGeometry(page),neighbor.height);
 const list=sheet.locator('.route-list');await expect(list.locator('[aria-current]')).toBeInViewport();
 expect(await list.evaluate(l=>l.scrollWidth>l.clientWidth)).toBe(true);
 await cards.nth(3).click();await expect(sheet).toHaveCount(1);await expect(sheet).toHaveAttribute('data-column','2');
 expect(await sheet.evaluate(e=>e.previousElementSibling===document.querySelectorAll('.arrival')[3])).toBe(true);
 await sheet.getByRole('button',{name:'Close',exact:true}).click();
 await expect(sheet).toHaveCount(0);await expect(cards.nth(3)).toBeFocused();
 for(const width of [700,820,1280]){
  await page.setViewportSize({width,height:800});await cards.nth(2).click();await expect(sheet).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await cards.nth(2).click();
 }
 await cards.first().click();
 await page.locator('#lines [data-line="1"]').click();
 await expect(sheet).toHaveCount(0);await expect(cards).toHaveCount(2);
 await cards.first().click();await expect(sheet).toContainText('Pinar de Chamartín');
});
test('Metro: wide spread geometry stays coherent across delayed automatic reveal scrolling',async({page})=>{
 await page.setViewportSize({width:1280,height:720});
 await open(page);const cards=page.locator('.arrival'),sheet=page.locator('.wide-route-sheet');
 const neighbor=await cards.nth(1).boundingBox();
 // Defer only the next scrollBy call until after the first geometry sample.
 // It still executes with the original arguments; this deterministically
 // exercises the race seen in CI without disabling the real reveal scroll.
 await page.evaluate(()=>{
  const scrollBy=window.scrollBy.bind(window);
  window.scrollBy=(...args)=>{window.__releaseWideReveal=()=>scrollBy(...args);window.scrollBy=scrollBy;};
 });
 await cards.first().click();await expect(sheet).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>typeof window.__releaseWideReveal)).toBe('function');
 const firstViewportY=(await cards.first().boundingBox()).y;
 const before=await spreadGeometry(page);
 const startScroll=await page.evaluate(()=>scrollY);
 expectSpread(before,neighbor.height);
 await page.evaluate(()=>{window.__releaseWideReveal();delete window.__releaseWideReveal;});
 await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(startScroll+2);
 const secondViewportY=(await cards.nth(1).boundingBox()).y;
 // This is the old test's mixed viewport sample; demonstrate the failure.
 expect(Math.abs(firstViewportY-secondViewportY)).toBeGreaterThanOrEqual(2);
 const after=await spreadGeometry(page);expectSpread(after,neighbor.height);
 expect(Math.abs(before.a.y-after.a.y)).toBeLessThan(2);
 expect(Math.abs(before.b.y-after.b.y)).toBeLessThan(2);
 expect(Math.abs(before.s.y-after.s.y)).toBeLessThan(2);
 await expect(sheet.locator('[aria-current]')).toBeInViewport();
 expect(await sheet.evaluate(e=>e.previousElementSibling===document.querySelectorAll('.arrival')[1])).toBe(true);
});
test('Cercanías: preserve horizontal position and selected trip on refresh; narrow layout remains inline',async({page})=>{
 await open(page,true);const card=page.locator('.arrival').first(),sheet=page.locator('.wide-route-sheet');
 await card.focus();await page.keyboard.press('Enter');await expect(sheet).toBeVisible();
 await page.keyboard.press('End');
 const list=sheet.locator('.route-list');await expect.poll(()=>list.evaluate(l=>l.scrollLeft)).toBeGreaterThan(100);
 const x=await list.evaluate(l=>l.scrollLeft);await sheet.locator('[data-route-action=back]').focus();
 await page.evaluate(()=>document.getElementById('refresh').click());
 await expect(sheet).toBeVisible();await expect.poll(()=>list.evaluate(l=>l.scrollLeft)).toBeCloseTo(x,0);
 await expect(sheet.locator('[data-route-action=back]')).toBeFocused();
 await page.keyboard.press('Escape');await expect(sheet).toHaveCount(0);await expect(card).toBeFocused();
 await page.setViewportSize({width:390,height:844});await card.click();await expect(card.locator('.route-list')).toBeVisible();await expect(sheet).toHaveCount(0);
 await page.setViewportSize({width:900,height:844});await expect(sheet).toBeVisible();await expect(card.locator('.route-list')).toHaveCount(0);
 await page.setViewportSize({width:390,height:844});await expect(card.locator('.route-list')).toBeVisible();await expect(sheet).toHaveCount(0);
});

test.describe('wide touch screens use the same breakpoint as the arrival grid',()=>{
 test.use({isMobile:true,hasTouch:true,viewport:{width:720,height:960},deviceScaleFactor:2});
 test('fold or unfold an open route across the boundary',async({page})=>{
  await open(page);const card=page.locator('.arrival').first(),sheet=page.locator('.wide-route-sheet');
  await card.tap();await expect(sheet).toBeVisible();
  expect(await sheet.locator('button').first().evaluate(b=>b.getBoundingClientRect().width)).toBeGreaterThanOrEqual(44);
  await expect(sheet.locator('[aria-current]')).toBeInViewport();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.setViewportSize({width:699,height:960});await expect(sheet).toHaveCount(0);
  await expect(card.locator('.route-list')).toBeVisible();
  await page.setViewportSize({width:700,height:960});await expect(sheet).toBeVisible();
  expect(await page.locator('.arrival').nth(1).evaluate(b=>b.offsetTop===b.previousElementSibling.offsetTop)).toBe(true);
 });
});

test('a replacement bus remains connected on the horizontal rail without station gaps',async({page})=>{
 const data=makeBoard(true),ids=data.routes[0].stopIds;
 const alert={id:'bus',kind:'suspension',lines:['C5'],stations:[ids[4]],segment:[ids[3],ids[5]],bus:true,planned:false,start:null,end:null,text:'Servicio especial de autobús SE723 entre Orcasitas y Villaverde Alto.'};
 await open(page,true,{alerts:[alert]});
 await expect(page.locator('.incident-warning').first()).toBeVisible();
 await page.locator('.arrival').first().click();
 const wide=page.locator('.wide-route-sheet'),list=wide.locator('.route-list');
 await expect(wide.locator('.route-bus')).toHaveText('SE723');
 await expect(wide.locator('.bus-bypass')).toHaveCount(4);
 expect(await list.locator('.route-stop').evaluateAll(rows=>rows.every((row,i)=>{
  if(i===rows.length-1)return true;
  return Math.abs(row.getBoundingClientRect().right-rows[i+1].getBoundingClientRect().left)<1;
 }))).toBe(true);
 await wide.locator('.route-bus').click();
 await expect(page.locator('#incidents-dialog')).toBeVisible();
 await page.keyboard.press('Escape');
 await page.setViewportSize({width:390,height:844});
 const narrow=page.locator('.arrival').first().locator('.route-list');
 await expect(narrow.locator('.route-bus')).toBeVisible();
 expect(await narrow.locator('.route-stop').first().evaluate(row=>getComputedStyle(row).marginLeft)).toBe('54px');
});

test('live refresh restores the exact alert and transfer control, rather than a station',async({page})=>{
 const data=makeBoard(true),ids=data.routes[0].stopIds;
 const suspension={id:'bus',kind:'suspension',lines:['C5'],stations:[ids[4]],segment:[ids[3],ids[5]],bus:true,planned:false,start:null,end:null,text:'Replacement bus along C5'};
 const transfer={...suspension,id:'transfer',kind:'closure',lines:['C10'],stations:[ids[3]],segment:[],bus:false,text:'Closed C10 transfer'};
 const extraStations=data.routes[0].stops.flatMap((name,i)=>i===2?[]:[{id:ids[i],name,lines:i===3?['C5','C10']:['C5']}]);
 await open(page,true,{alerts:[suspension,transfer],extraStations});
 await expect(page.locator('.incident-warning').first()).toBeVisible();
 await page.locator('.arrival').first().click();
 const sheet=page.locator('.wide-route-sheet'),dialog=page.locator('#incidents-dialog');
 for(const [selector,expected] of [
  ['.route-bus','Replacement bus along C5'],
  ['.incident-icon','Replacement bus along C5'],
  ['.impact-text','Replacement bus along C5'],
  ['.incident-transfer','Closed C10 transfer'],
 ]){
  const control=sheet.locator(selector).first();
  await expect(control).toBeVisible();
  await control.focus();
  const old=await control.elementHandle();
  await page.evaluate(()=>document.getElementById('refresh').click());
  await expect.poll(()=>old.evaluate(node=>node.isConnected)).toBe(false);
  await expect(control).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[lang=es]')).toHaveText(expected);
  await page.keyboard.press('Escape');
 }
});
