const {test,expect}=require('@playwright/test');
const base=process.env.APP_URL||'http://127.0.0.1:8793';
test.use({locale:'en',serviceWorkers:'block',viewport:{width:320,height:780}});
const alert={id:'a',kind:'suspension',lines:['C5'],stations:['20'],segment:['10','30'],bus:true,planned:false,start:null,end:null,text:'Corte <b>temporal</b>',url:'https://www.renfe.com/'};
async function board(page,alerts,network='renfe',noPath=false,extra=[]){
 const renfe=network==='renfe',line=renfe?'C5':'3';
 const station=renfe?{id:'35702',name:'Doce de Octubre',lines:[line,...extra]}:{id:'410',name:'Almendrales',lines:[line]};
 const route={stopIds:[station.id,'10','20','30'],stops:[station.name,'A','B','C'],current:0};
 const stations=[station,...(renfe?[]:[{id:'539',name:'Legazpi',lines:['3','6']}]),...['10','20','30'].map((id,i)=>({id,name:route.stops[i+1],lines:[line,'C1','C10']}))];
 const train={line,destination:renfe?'C':'Moncloa',minutes:4,realtime:true,departureAt:new Date(Date.now()+2400000).toISOString(),routeIndex:0};
 const feed={updatedAt:new Date().toISOString(),stale:false,alerts};
 await page.route('https://fonts.googleapis.com/**',r=>r.abort());
 await page.route('**/stations',r=>r.fulfill({json:{stations}}));
 await page.route('**/arrivals?*',r=>r.fulfill({json:{station,arrivals:noPath?[{...train,destination:'Unknown'}]:[train],routes:noPath?[]:[route],fetchedAt:feed.updatedAt}}));
 await page.route(`**/api/incidents?network=${network}`,r=>r.fulfill({json:feed}));
 await page.goto(base+(renfe?'/renfe/':'/'));
 await expect(page.locator('.arrival')).toBeVisible();return feed;
}
test('only selected line today, Spanish original, safe links, planned and expired',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-12-17T12:00:00Z'));
 await board(page,[{...alert,stations:['35702']},{...alert,id:'other',lines:['C1']},{...alert,id:'network',lines:[]},{...alert,id:'tomorrow',start:'2026-12-17T23:00:00Z'},{...alert,id:'b',kind:'delay',start:'2026-12-17T22:00:00Z',planned:true,url:'javascript:alert(1)'},{...alert,id:'c',end:'2020-01-01T10:00:00Z'}]);
 await expect(page.locator('#incidents-button')).toHaveCount(0);
 await expect(page.locator('#incidents-banner')).toHaveText('Station closed');
 await page.locator('#incidents-banner').click();
 await expect(page.locator('#incidents-dialog article')).toHaveCount(1);
 const dialog=page.locator('#incidents-dialog');
 await expect(dialog.locator('h3')).toHaveText(['Current']);
 await expect(dialog.locator('[lang=es]')).toBeVisible();
 await expect(dialog.locator('a')).toBeVisible();
 await expect(dialog.locator('[lang=es]').first()).toHaveText(alert.text);
 await expect(dialog.locator('a')).toHaveCount(1);
 await page.keyboard.press('Escape');await expect(dialog).not.toBeVisible();
});

test('a later restriction today must stay off the board',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-12-17T12:00:00Z'));
 await board(page,[{...alert,start:'2026-12-17T13:00:00Z',planned:true}]);
 await page.locator('.arrival').click();
 await expect(page.locator('.incident-warning,.incident-edge,.incident-icon')).toHaveCount(0);
});

test('30-minute notice is not an active closure or platform change',async({page})=>{
 const zero=Date.parse('2026-12-17T12:00:00Z');
 await page.clock.install({time:new Date(zero-1000)});await page.clock.pauseAt(new Date(zero));
 const start=new Date(zero+1800000).toISOString();
 const future={...alert,start,planned:true,stations:['35702','20'],lineStops:{C5:['35702']}};
 await board(page,[future,{...future,id:'p',kind:'platform',affected:['35702'],stations:[],segment:[],oldPlatform:'2',newPlatform:'4'}]);
 await expect(page.locator('#service-hours .is-planned').first()).toContainText('13:30');
 await expect(page.locator('.incident-warning')).toContainText('13:30');
 await page.locator('.destination').first().click();
 await expect(page.locator('.incident-closed,.incident-edge,.platform-change,.line-outage,.route-bus')).toHaveCount(0);
 await expect(page.locator('#incidents-banner')).toBeHidden();
 await page.clock.fastForward(1800000);
 await expect(page.locator('#incidents-banner')).toBeVisible();
 await expect(page.locator('.incident-edge').first()).toBeVisible();
 await expect(page.locator('#service-hours .is-planned')).toHaveCount(0);
});
test('Metro: a planned change is visible only on the selected line',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-12-17T12:00:00Z'));
 await board(page,[{...alert,lines:['3'],kind:'change',stations:[],segment:[],affected:['410'],planned:true,start:'2026-12-17T12:15:00Z'}],'metro');
 await expect(page.locator('#service-hours .is-planned')).toContainText('13:15');
 await page.locator('#service-hours .is-planned').click();
 await expect(page.locator('#incidents-dialog h3')).toHaveClass('is-planned');
});
test('special hours visible without opening a train',async({page})=>{
 await board(page,[{...alert,kind:'change',lines:['3'],stations:[],segment:[],networkWide:true,closing:'23:00',text:'Metro hasta las 23:00',bus:false}],'metro');
 const chip=page.locator('#service-hours button');await expect(chip).toContainText('23:00');
 await chip.click();await expect(page.locator('#incidents-dialog')).toContainText('Metro hasta las 23:00');
});

test.describe('incident backdrop',()=>{
 test.use({hasTouch:true});
 for(const network of ['renfe','metro'])test(network+' closes only on outside tap and keeps route open',async({page})=>{
  await board(page,[network==='renfe'?alert:{...alert,lines:['3'],stations:['539'],segment:[]}],network);
  const card=page.locator('.arrival'),dialog=page.locator('#incidents-dialog');
  const chip=card.locator('.incident-warning');
  await expect(chip).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  const badge=await chip.locator('span').first().boundingBox(),rect=await card.boundingBox();
  const x=rect.x+rect.width-28;
  expect(x).toBeGreaterThan(badge.x+badge.width);
  await page.touchscreen.tap(x,badge.y+badge.height/2);
  await expect(dialog).toBeHidden();
  await expect(card).toHaveAttribute('aria-expanded','true');
  await card.locator('.incident-warning').tap();
  await dialog.locator('[lang=es]').tap();
  await expect(dialog).toBeVisible();
  const box=await dialog.boundingBox();
  await page.touchscreen.tap(box.x+6,box.y+box.height/2);
  await expect(dialog).toBeVisible();
  await page.touchscreen.tap(3,box.y+box.height/2);
  await expect(dialog).toBeHidden();
  await expect(card).toHaveAttribute('aria-expanded','true');
 });
});
for(const network of ['renfe','metro'])test(network+' station switch: cancel, backdrop and confirm',async({page})=>{
 await board(page,[],network);
 const name=network==='metro'?'Legazpi':'A',id=network==='metro'?'539':'10';
 await page.route('**/arrivals?station='+id,r=>r.fulfill({json:{station:{id,name,lines:[]},arrivals:[],fetchedAt:new Date().toISOString()}}));
 const card=page.locator('.arrival');await card.click();
 const row=card.locator('.route-name').filter({hasText:new RegExp('^'+name+'$')});
 const d=page.locator('#route-jump');await row.click();await expect(d).toContainText(name);
 await d.locator('.jump-cancel').click();await expect(card).toHaveAttribute('aria-expanded','true');
 await row.click();await page.mouse.click(2,2);await expect(d).toBeHidden();
 await row.click();await d.locator('.jump-go').click();await expect(page.locator('#station-name')).toHaveText(name);
});
test('closed station direct board button and numbered blue bus section',async({page})=>{
 await board(page,[{...alert,text:'Servicio especial de autobús SE723 entre A y C.'}]);
 await page.locator('.arrival').click();
 const bus=page.locator('.route-bus');await expect(bus).toHaveText('SE723');
 await expect(page.locator('.bus-edge.incident-edge')).toHaveCount(2);
 const badge=await bus.boundingBox(), rail=await page.locator('.incident-edge').first().boundingBox();
 expect(badge.x+badge.width).toBeLessThan(rail.x);
 await expect(page.locator('.bus-bypass')).toHaveCount(4);
 await bus.click();await expect(page.locator('#incidents-dialog')).toBeVisible();await page.keyboard.press('Escape');
 await page.locator('.incident-closed .route-name').click();
 const go=page.locator('#incidents-dialog .jump-go');await expect(go).toContainText('B');await go.click();
 await expect(page.locator('#route-jump')).toBeHidden();await expect(page.locator('#station-name')).toHaveText('B');
});
test('whole train notice and route markers open original directly without toggling route',async({page})=>{
 await board(page,[alert,{...alert,id:'unrelated',lines:['C2'],text:'Other'}]);
 const card=page.locator('.arrival'),dialog=page.locator('#incidents-dialog');
 const check=async()=>{
  await expect(dialog).toBeVisible();await expect(dialog.locator('[lang=es]')).toBeVisible();
  await expect(dialog.locator('[lang=es]')).toHaveText(alert.text);
  await expect(dialog.locator('a')).toBeVisible();await expect(dialog.locator('a')).toHaveAttribute('href',alert.url);
 };
 await card.locator('.incident-warning').click({position:{x:4,y:4}});await check();
 await page.keyboard.press('Escape');await expect(card).toHaveAttribute('aria-expanded','false');
 await card.click({position:{x:16,y:20}});
 for(const selector of ['.incident-icon','.incident-label','.incident-closed .route-name','.incident-warning']){
  await card.locator(selector).click();await check();await dialog.locator('.incidents-close').click();
  await expect(card).toHaveAttribute('aria-expanded','true');
 }
 await card.locator('.incident-warning').press('Enter');await check();await page.keyboard.press('Escape');
 await expect(card).toHaveAttribute('aria-expanded','true');
});
test('closed stop, scoped transfer, dotted track, bus and stale recovery',async({page})=>{
 await page.clock.install();
 const transfer={...alert,id:'x',lines:['C1'],stations:['10'],segment:[],kind:'closure',bus:false};
 const feed=await board(page,[alert,transfer,{...transfer,id:'later',lines:['C10'],planned:true}]);
 const card=page.locator('.arrival');
 await expect(card.locator('.incident-warning')).toHaveText('Section closed ahead: A — C');
 await card.locator('.incident-warning').click();
 await expect(page.locator('.incident strong')).toContainText('A – C');
 await expect(page.locator('.incident')).toContainText('Replacement bus');await page.keyboard.press('Escape');
 for(let i=0;i<2;i++){
  await card.click({position:{x:22,y:22}});
  await expect(card.locator('.incident-closed .route-name')).toHaveText('B');
  await expect(card.locator('.incident-closed .incident-icon')).toBeVisible();
  await expect(page.locator('#incidents-banner')).toBeHidden();
  await expect(card.locator('.incident-edge')).toHaveCount(2);
  await expect(card.locator('.route-stop').nth(1).locator('.incident-transfer')).toHaveText(['C1']);
  await expect(card.locator('.incident-warning')).toHaveCount(1);
  if(!i)await card.click({position:{x:22,y:22}});
 }
 feed.stale=true;await page.clock.fastForward(300000);
 await expect(card.locator('.incident-warning')).not.toContainText('out of date');
 await page.clock.fastForward(300000);
 await expect(card.locator('.incident-warning')).toContainText('out of date');
 await expect(card.locator('.incident-edge,.incident-closed,.incident-transfer')).toHaveCount(0);
 feed.stale=false;feed.alerts=[];await page.clock.fastForward(600000);

 await expect(page.locator('#incidents-banner')).toBeHidden();
 await expect(card.locator('.incident-warning')).toHaveCount(0);
});
test('same Metro station, only the train toward the closure is warned',async({page})=>{
 const station={id:'410',name:'Almendrales',lines:['3']};
 await page.route('**/stations',r=>r.fulfill({json:{stations:[station]}}));
 await page.route('**/arrivals?*',r=>r.fulfill({json:{station,fetchedAt:new Date().toISOString(),arrivals:['Moncloa','El Casar','Unknown'].map(destination=>({line:'3',minutes:4,destination}))}}));
 await page.route('**/api/incidents?network=metro',r=>r.fulfill({json:{updatedAt:new Date().toISOString(),alerts:[{...alert,lines:['3'],stations:['539'],segment:[],kind:'closure'},{...alert,id:'general',lines:['3'],stations:[],segment:[]}]}}));
 await page.goto(base);
 const toward=page.locator('.arrival').filter({has:page.locator('.destination',{hasText:'Moncloa'})}),away=page.locator('.arrival').filter({hasText:'El Casar'});
 await expect(toward.locator('.incident-warning')).toBeVisible();
 await expect(page.locator('.incident-warning')).toHaveCount(1);
 await expect(page.locator('#incidents-banner')).toBeHidden();
 await away.click();await expect(away.locator('.incident-closed,.incident-icon')).toHaveCount(0);
 await toward.click();await expect(toward.locator('.incident-closed .incident-icon')).toHaveCount(1);
});
test('Metro: exact line, no inferred closed endpoints, translated without overflow',async({page})=>{
 await board(page,[{...alert,lines:['13'],stations:[],segment:[]},{...alert,id:'b',lines:['3'],segment:['410','539'],stations:[]}],'metro');
 const card=page.locator('.arrival');await card.click({position:{x:20,y:20}});
 await expect(card.locator('.incident-edge')).toHaveCount(1);
 await expect(card.locator('.incident-closed')).toHaveCount(0);
 await expect(card.locator('.incident-warning')).not.toContainText('13');
 for(const [lang,bus] of Object.entries({ru:'Компенсационный автобус',uk:'Компенсаційний автобус',es:'Autobús alternativo',fr:'Bus de remplacement',zh:'接驳巴士',en:'Replacement bus'})){
  await page.selectOption('#language-select',lang);
  const chip=card.locator('.incident-warning');
  await expect(chip).not.toContainText(bus);
  if(lang==='ru')await expect(chip).toHaveText('Нет движения на участке: Almendrales — Legazpi');
  await chip.click();await expect(page.locator('.incident')).toContainText(bus);await page.keyboard.press('Escape');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 }
});

test('no general warnings or alerts for other days or deselected lines',async({page})=>{
 await board(page,[{...alert,id:'all',lines:[]},{...alert,id:'other',lines:['C2']},{...alert,id:'tomorrow',start:'2099-01-01T10:00:00Z'}]);
 await expect(page.locator('#incidents-button,.incident-warning')).toHaveCount(0);
 await expect(page.locator('#incidents-banner')).toBeHidden();
});
test('future only, ambiguous endpoints and failed refresh never mark a closure',async({page})=>{
 await page.clock.install();
 const future={...alert,start:'2099-03-01T10:00:00Z'};
 const unknown={...alert,id:'b',kind:'notice',segment:['20','missing'],stations:[],bus:false};
 await board(page,[future,unknown,{...alert,id:'local',stations:['35702'],segment:[]}]);
 await expect(page.locator('#incidents-button')).toHaveCount(0);
 await page.locator('.arrival').click({position:{x:20,y:20}});
 await expect(page.locator('.incident-warning .is-planned')).toHaveCount(0);
 await expect(page.locator('.incident-closed,.incident-edge,.incident-transfer')).toHaveCount(0);
 await page.route('**/api/incidents?network=renfe',r=>r.abort());
 await page.clock.fastForward(600000);
 await expect(page.locator('#incidents-banner')).toBeHidden();
 await expect(page.locator('.incident-warning')).toHaveCount(0);
});
const lineAlert={...alert,kind:'delay',stations:[],segment:[],bus:false};
for(const network of ['renfe','metro'])test(network+' line alerts without a route are scoped by line, date and kind',async({page})=>{
 const line=network==='renfe'?'C5':'3';
 const alerts=[{},{kind:'change'},{kind:'notice'},{kind:'suspension'},{lines:[]},{lines:['C10','13']},{affected:['10']},{end:'2021-01-01T00:00:00Z'},{start:'2099-01-01T00:00:00Z'}]
  .map((props,i)=>({...lineAlert,id:String(i),lines:[line],...props}));
 await board(page,alerts,network,true);
 await expect(page.locator('.incident-warning')).toHaveText(['On this route: service changes']);
 await page.locator('.incident-warning').click();
 await expect(page.locator('.incident strong')).toHaveText([`${line} · Service changes`]);
});
test('affected stops and translated summaries never imply closure; all originals are safe and visible',async({page})=>{
 const summary={es:'Ascensor averiado.',en:'The lift is out of service. Use the stairs.',ru:'Лифт не работает.',uk:'Ліфт не працює.',fr:'Ascenseur en panne.',zh:'电梯故障。'};
 const sources=[{url:'https://www.crtm.es/',text:'Acceso por escaleras.'},{url:'javascript:alert(1)',text:'<img src=x>'}];
 await board(page,[{...lineAlert,kind:'accessibility',affected:['35702','20'],summary,analyzedAt:'2026-12-17T09:00:00Z',text:'Ascensor fuera de servicio en la estación B.',sources}]);
 const chip=page.locator('.incident-warning'),dialog=page.locator('#incidents-dialog');
 await expect(chip).toHaveText('B: accessibility');
 await page.locator('.arrival').click({position:{x:16,y:20}});
 await expect(page.locator('#incidents-banner')).toBeHidden();
 await expect(page.locator('.incident-closed,.incident-transfer,.incident-label')).toHaveCount(0);
 await expect(page.locator('.incident-icon')).toHaveCount(1);
 await page.locator('.incident-icon').click();
 await expect(dialog.locator('a')).toHaveCount(2);
 await expect(dialog.locator('img')).toHaveCount(0);
 await expect(dialog.locator('[lang=es]')).toHaveText(['Ascensor fuera de servicio en la estación B.',...sources.map(s=>s.text)]);
 await expect(dialog.locator('.incident-analysis')).toContainText('10:00');
 await page.keyboard.press('Escape');
 for(const [lang,text] of Object.entries(summary)){
  await page.selectOption('#language-select',lang);await chip.click();
  await expect(dialog.locator('.incident-summary')).toHaveText(text);
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await page.keyboard.press('Escape');
 }
});
test('one chip prioritizes a closure over a line change and keeps both details',async({page})=>{
 await board(page,[{...lineAlert,kind:'change'},{...lineAlert,id:'closed',kind:'closure',stations:['20']}]);
 await expect(page.locator('.incident-warning')).toHaveText(['B: station closed']);
 await page.locator('.incident-warning').click();
 await expect(page.locator('.incident strong')).toHaveText(['C5 · Closure','C5 · Service changes']);
});
test('Alonso Martínez: L10 warning survives refresh without a Metro forecast hint',async({page})=>{
 const station={id:'413',name:'Alonso Martínez',lines:['4','5','10']};
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(s=>localStorage.setItem('anden-station',JSON.stringify(s)),station);
 let minutes=6;
 await page.route('**/arrivals?*',r=>r.fulfill({json:{station,arrivals:[{line:'10',destination:'Hospital Infanta Sofía',minutes}],fetchedAt:new Date().toISOString()}}));
 await page.route('**/api/incidents?network=metro',r=>r.fulfill({json:{stale:false,updatedAt:new Date().toISOString(),alerts:[{...alert,lines:['10'],stations:['621'],segment:['562','477']}]}}));
 await page.goto(base+'/');
 const card=page.locator('.arrival');
 await expect(card.locator('.incident-warning')).toBeVisible();
 await expect(card.locator('.forecast-hint')).toHaveCount(0);
 await card.locator('.destination').click();
 await expect(card.locator('.route-panel')).toBeVisible();
 minutes=5;await page.locator('#refresh').click(); // Outside tap closes the route.
 await expect(card.locator('.eta-number')).toHaveText('5');
 await expect(card.locator('.route-panel')).toHaveCount(0);
 await expect(card.locator('.incident-warning')).toHaveCount(1);
 await expect(page.locator('#live-status')).toHaveClass(/live/);
 expect(errors).toEqual([]);
});
test('Baunatal: missing ETA is separate from L10 closure further ahead',async({page})=>{
 const station={id:'445',name:'Baunatal',lines:['10']};
 await page.addInitScript(s=>localStorage.setItem('anden-station',JSON.stringify(s)),station);
 await page.route('**/arrivals?*',r=>r.fulfill({json:{station,arrivals:[{line:'10',destination:'Puerta del Sur',minutes:null},{line:'10',destination:'Hospital Infanta Sofía',minutes:4}],fetchedAt:new Date().toISOString()}}));
 await page.route('**/api/incidents?network=metro',r=>r.fulfill({json:{stale:false,updatedAt:new Date().toISOString(),alerts:[{...alert,lines:['10'],stations:['621'],segment:['562','477']}]}}));
 await page.goto(base+'/');
 const chip=page.locator('.incident-warning');
 await expect(chip).toHaveText('Section closed ahead: Cuzco — Nuevos Ministerios');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await chip.click();await expect(page.locator('#incidents-dialog')).toBeVisible();
});
for(const explicit of [true,false])test('partial outage at Méndez Álvaro, explicit closure: '+explicit,async({page})=>{
 const station={id:'18003',name:'Méndez Álvaro',lines:['C10','C5']};
 await page.addInitScript(s=>localStorage.setItem('anden-renfe-station',JSON.stringify(s)),station);
 await page.route('**/stations',r=>r.fulfill({json:{stations:[station]}}));
 await page.route('**/arrivals?*',r=>r.fulfill({json:{station,arrivals:[],fetchedAt:new Date().toISOString()}}));
 const a={...alert,stations:explicit?['18003']:[],segment:['37001','18000'],lineStops:explicit?{}:{C5:['18003']}};
 await page.route('**/api/incidents?network=renfe',r=>r.fulfill({json:{updatedAt:new Date().toISOString(),alerts:[a]}}));
 await page.goto(base+'/renfe/');
 const chip=page.locator('.line-outage');
 await expect(chip).toHaveText('C5 · No service at this station');
 await expect(page.locator('#incidents-banner')).toBeHidden();
 await chip.click();await expect(page.locator('#incidents-dialog')).toBeVisible();await page.keyboard.press('Escape');
 await page.locator('.line-filter[data-line="C5"]').click();await expect(chip).toHaveCount(0);
 await page.locator('.line-filter[data-line="C5"]').click();await expect(chip).toBeVisible();
 await expect(page.locator('#incidents-banner')).toBeHidden();
});
const event=(kind,id,props={})=>({...lineAlert,kind,id:kind+id,affected:[id],...props});
test('boarding change, pass through and new terminus',async({page})=>{
 await board(page,[event('platform','35702',{oldPlatform:'2',newPlatform:'3'}),event('skipStop','10'),event('shortTurn','20',{directionId:'30'}),event('lift','30')]);
 await expect(page.locator('.subline s')).toHaveText('2');
 await page.locator('.arrival').click({position:{x:16,y:20}});
 await expect(page.locator('.incident-skip')).toContainText('Non-stop');
 await expect(page.locator('.incident-cut')).toContainText('Last stop');
 await expect(page.locator('.incident-beyond .incident-icon')).toHaveCount(0);
 await expect(page.locator('.incident-beyond')).toHaveCount(1);
 await expect(page.locator('.subline s')).toHaveCount(1);
});
test('transfer-only, distinct equipment icons and station hours respect line filters',async({page})=>{
 await board(page,[event('transferOnly','10'),event('lift','20'),event('escalator','20'),event('change','35702',{closing:'23:00'}),event('change','10',{opening:'09:00'})],'renfe',false,['C1']);
 await expect(page.locator('.service-hours')).toHaveText(/Doce de Octubre.*23:00$/);
 await page.locator('.arrival').click({position:{x:16,y:20}});
 await expect(page.locator('.incident-transfer,.incident-closed')).toHaveCount(0);
 await expect(page.locator('.route-list')).toContainText('Transfers only');
 const paths=await page.locator('.incident-icon path').evaluateAll(nodes=>nodes.map(x=>x.getAttribute('d')));
 expect(new Set(paths).size).toBe(3);
 await page.locator('.line-filter[data-line="C5"]').click();
 await expect(page.locator('.service-hours button')).toHaveCount(0);
});
