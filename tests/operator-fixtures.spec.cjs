const {test,expect}=require('@playwright/test');

async function open(page,path,scenario='default'){
 await page.clock.setFixedTime(new Date('2026-12-03T11:00:00Z'));
 // Never contact an operator. All unknown external requests fail closed.
 await page.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.origin!=='http://127.0.0.1:8787')return route.abort();
  if(/^\/api\/(?:renfe\/)?arrivals$/.test(url.pathname)){
   url.searchParams.set('fixture',scenario);
   return route.continue({url:url.href});
  }
  return route.continue();
 });
 await page.goto(path);
}

test('Metro renders first and second trains without inventing a missing forecast',async({page})=>{
 await open(page,'/');
 const moncloa=page.locator('.arrival').filter({hasText:'Moncloa'});
 await expect(moncloa.locator('.eta-number')).toHaveText('2');
 await expect(moncloa.locator('.next-train')).toContainText('7');
 const casar=page.locator('.arrival').filter({hasText:'El Casar'});
 await expect(casar).toHaveCount(1);
 await expect(casar.locator('.eta-number')).toHaveCount(0);
});

test('Metro displays an entering train as a word rather than a missing ETA',async({page})=>{
 await open(page,'/','entering');
 await expect(page.locator('.arrival').filter({hasText:'Moncloa'}).locator('.eta-word')).toHaveText(/arriving/i);
});

test('Metro outage shows no fictitious forecast and retains the line diagram',async({page})=>{
 await open(page,'/','unavailable');
 await expect(page.locator('#notice')).toBeVisible();
 await expect(page.locator('.static-diagram')).toBeVisible();
 await expect(page.locator('.arrival')).toHaveCount(0);
});

test('Cercanías distinguishes published realtime and timetable-only departures',async({page})=>{
 await open(page,'/renfe/');
 await expect(page.locator('.arrival').filter({hasText:'Humanes'})).toBeVisible();
 await expect(page.locator('.arrival').filter({hasText:'Humanes'}).locator('.renfe-scheduled')).toHaveCount(0);
 await expect(page.locator('.arrival').filter({hasText:'Móstoles El Soto'}).locator('.renfe-scheduled')).toBeVisible();
});

test('Cercanías marks an old board stale instead of showing it as live',async({page})=>{
 await open(page,'/renfe/','stale');
 await expect(page.locator('.arrival').filter({hasText:'Humanes'})).toBeVisible();
 await expect(page.locator('#live-status')).toHaveClass(/stale/);
});

test('Cercanías accepts a valid empty board without fabricating a departure',async({page})=>{
 await open(page,'/renfe/','empty');
 await expect(page.locator('#arrivals .loading-card')).toBeVisible();
 await expect(page.locator('#live-status')).not.toHaveClass(/stale/);
 await expect(page.locator('.arrival')).toHaveCount(0);
});

test('Metro hides three-hour-old cached predictions but retains the early-closing notice and route diagram',async({page})=>{
 const old='2026-12-24T18:47:03Z',now='2026-12-24T21:49:45Z';
 await page.clock.setFixedTime(new Date(now));
 const station={id:'410',name:'Almendrales',lines:['3']};
 const cached={station,fetchedAt:old,updatedAt:'19:47:03',arrivals:[
  {line:'3',destination:'Moncloa',minutes:4,nextMinutes:8,boardUpdatedAt:old},
  {line:'3',destination:'El Casar',minutes:null,boardUpdatedAt:old}
 ]};
 await page.addInitScript(data=>localStorage.setItem('anden-snapshot-410',JSON.stringify(data)),cached);
 let mode='source';
 await page.route('**/*',r=>{
  const u=new URL(r.request().url());if(u.origin!=='http://127.0.0.1:8787')return r.abort();
  if(u.pathname==='/api/arrivals'){
   if(mode==='source')return r.fulfill({status:502,json:{error:'Metro Madrid is temporarily unavailable; no predictions were invented.'}});
   if(mode==='fallback')return r.fulfill({json:{...cached,stale:true,staleReason:'source'}});
   return r.fulfill({json:{station,fetchedAt:now,updatedAt:'22:49:45',arrivals:[{line:'3',destination:'Moncloa',minutes:4,boardUpdatedAt:now}]}});
  }
  if(u.pathname==='/api/incidents')return r.fulfill({json:{updatedAt:now,stale:false,alerts:[{id:'early-close',kind:'change',lines:['3'],stations:[],affected:[],segment:[],networkWide:true,closing:'22:00',start:null,end:'2026-12-24T23:00:00Z',planned:false,bus:false,text:'Metro hasta las 22:00',url:'https://www.metromadrid.es/'}]}});
  return r.continue();
 });
 await page.goto('/');
 const notice=page.locator('#notice'),cards=page.locator('.arrival'),hours=page.locator('#service-hours');
 await expect(notice).toHaveText('Live arrival times from Metro are temporarily unavailable.');
 await expect(cards).toHaveCount(0);await expect(page.locator('.static-diagram')).toBeVisible();
 await expect(hours).toContainText('Today until 22:00');
 await expect(page.locator('#live-status')).toHaveText('NOT LIVE');
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('anden-snapshot-410')).arrivals[0].minutes)).toBe(4);
 mode='fallback';await page.locator('#refresh').click();
 await expect(notice).toHaveText('Live arrival times from Metro are temporarily unavailable.');await expect(cards).toHaveCount(0);
 mode='fresh';await page.locator('#refresh').click();
 await expect(cards).toHaveCount(1);await expect(cards.locator('.eta-number')).toHaveText('4');
 await expect(notice).toBeHidden();await expect(hours).toContainText('Today until 22:00');
});

test('Metro removes expired cards on a clock tick without a successful refresh',async({page})=>{
 const now=Date.parse('2026-12-24T18:47:03Z'),stamp=new Date(now).toISOString();
 await page.clock.install({time:new Date(now-1000)});await page.clock.pauseAt(new Date(now));
 let down=false;
 await page.route('**/*',r=>{
  const u=new URL(r.request().url());if(u.origin!=='http://127.0.0.1:8787')return r.abort();
  if(u.pathname==='/api/arrivals')return down?r.abort('failed'):r.fulfill({json:{station:{id:'410',name:'Almendrales'},fetchedAt:stamp,arrivals:[{line:'3',destination:'Moncloa',minutes:2,nextMinutes:4,boardUpdatedAt:stamp},{line:'3',destination:'El Casar',minutes:null,boardUpdatedAt:stamp}]}});
  return r.continue();
 });
 await page.goto('/');
 await expect(page.locator('.arrival')).toHaveCount(2);
 down=true;await page.clock.fastForward(180000);
 await expect(page.locator('.arrival')).toHaveCount(1);
 await expect(page.locator('.arrival .eta-number')).toHaveText('1');
 await page.clock.fastForward(120000);
 await expect(page.locator('.arrival')).toHaveCount(0);
 await expect(page.locator('.static-diagram')).toBeVisible();
 await expect(page.locator('#notice')).not.toContainText('Showing the last saved');
});


for(const path of ['/metro/','/renfe/'])test(path+' refresh rotates during pending request and stops on success or error',async({page})=>{
 await open(page,path);
 const button=page.locator('#refresh'),icon=page.locator('#refresh-icon');
 await expect(button).toBeEnabled();
 const pattern=path==='/metro/'?'**/api/arrivals?*':'**/api/renfe/arrivals?*';
 for(const fail of [false,true]){
  let release;const gate=new Promise(resolve=>{release=resolve;});
  const route=async r=>{await gate;if(fail)return r.fulfill({status:502,json:{error:'fixture'}});return r.fallback();};
  await page.route(pattern,route);
  try{
   await button.click();await expect(button).toHaveAttribute('aria-busy','true');await expect(button).toBeDisabled();
   await expect(icon).toHaveCSS('animation-name','spin');await expect(button).toHaveCSS('animation-name','none');
   release();await expect(button).toBeEnabled();await expect(button).toHaveAttribute('aria-busy','false');await expect(icon).toHaveCSS('animation-name','none');
  }finally{release();await page.unroute(pattern,route);}
 }
});

test('L6 displays separately identified tracks even when both trains have the same terminus',async({page})=>{
 const station={id:'539',name:'Legazpi',lines:['3','6']};
 const now=new Date('2026-12-03T11:00:00Z').toISOString();
 await page.clock.setFixedTime(new Date(now));
 await page.route('**/*',r=>{
  const u=new URL(r.request().url());if(u.origin!=='http://127.0.0.1:8787')return r.abort();
  if(u.pathname==='/api/stations')return r.fulfill({json:{stations:[station]}});
  if(u.pathname==='/api/arrivals')return r.fulfill({json:{station,fetchedAt:now,arrivals:[
   {line:'6',destination:'Laguna',platform:'1',minutes:3,nextMinutes:9},
   {line:'6',destination:'Laguna',platform:'2',minutes:5,nextMinutes:12},
   {line:'3',destination:'Moncloa',platform:'1',minutes:7},
   {line:'6',destination:'Lucero',minutes:8}
  ]}});
  return r.continue();
 });
 await page.goto('/es/metro/?station=539');
 const cards=page.locator('.arrival').filter({hasText:'Laguna'});
 await expect(cards).toHaveCount(2);
 await expect(cards.locator('.track-label')).toHaveText(['Vía 1','Vía 2']);
 await expect(page.locator('.arrival').filter({hasText:'Moncloa'}).locator('.track-label')).toHaveText('Andén 1');
 await expect(page.locator('.arrival').filter({hasText:'Lucero'}).locator('.track-label')).toHaveText('Vía sin confirmar');
 await page.locator('#language-select').selectOption('ru');
 await expect(cards.locator('.track-label')).toHaveText(['Путь 1','Путь 2']);
});

test('Sol shows a freshly confirmed transfer-only restriction without an AI summary or full closure',async({page})=>{
 const now='2026-12-31T21:00:00Z';await page.clock.setFixedTime(new Date(now));
 await page.route('**/api/stations',r=>r.fulfill({json:{stations:[{id:'627',name:'Sol',lines:['1','2','3']}]}}));
 await page.route('**/api/incidents?network=metro',r=>r.fulfill({json:{updatedAt:now,stale:false,alerts:[{id:'live-sol',kind:'transferOnly',lines:['1','2','3'],stations:[],affected:['627'],segment:[],start:null,end:null,planned:false,bus:false,text:'La estación de Sol permanece cerrada por indicación policial. Se podrán hacer transbordos entre L1, L2 y L3.',url:'https://www.metromadrid.es/es/linea/linea-1#line-incidents'}]}}));
 await page.route('**/api/arrivals?station=627*',r=>r.fulfill({json:{station:{id:'627',name:'Sol',lines:['1','2','3']},fetchedAt:now,updatedAt:'22:00:00',arrivals:[]}}));
 await page.goto('/en/metro/?station=627');await expect(page.locator('#station-name')).toHaveText('Sol');
 const chip=page.locator('#service-hours .incidents-banner');await expect(chip).toContainText('Transfers only');await expect(page.locator('#incidents-banner')).toBeHidden();
 await chip.click();await expect(page.locator('#incidents-dialog')).toBeVisible();await expect(page.locator('.incident-original')).toContainText('Se podrán hacer transbordos');
});

test('Sol route diagram keeps transfer badges normal and uses the Russian exit-only label even with a generic duplicate closure',async({page})=>{
 const now='2026-12-31T21:00:00Z',from={id:'410',name:'Almendrales',lines:['3']},sol={id:'627',name:'Sol',lines:['1','2','3']};
 await page.clock.setFixedTime(new Date(now));
 const transfer={id:'live-sol',kind:'transferOnly',lines:['1','2','3'],stations:[],affected:['627'],segment:[],start:null,end:null,planned:false,bus:false,text:'Se podrán hacer transbordos entre L1, L2 y L3.',url:'https://www.metromadrid.es/'};
 const duplicate={...transfer,id:'generic',kind:'closure',stations:['627'],affected:[],text:'Cierre estación Sol'};
 await page.route('**/api/stations',r=>r.fulfill({json:{stations:[from,sol]}}));
 await page.route('**/api/incidents?network=metro',r=>r.fulfill({json:{updatedAt:now,stale:false,alerts:[duplicate,transfer]}}));
 await page.route('**/api/arrivals?*',r=>r.fulfill({json:{station:from,fetchedAt:now,updatedAt:'22:00:00',arrivals:[{line:'3',destination:'Moncloa',minutes:4}]}}));
 await page.setViewportSize({width:390,height:844});await page.goto('/ru/metro/?station=410');
 await expect(page.locator('.incident-warning').first()).toHaveText('Sol: закрыта на выход');
 await page.locator('.arrival').first().click();const row=page.locator('.route-stop').filter({has:page.locator('.route-name',{hasText:/^Sol$/})});
 await expect(row.locator('.impact-text')).toHaveText('Закрыта на выход');
 await expect(row.locator('.route-transfers .line-badge')).not.toHaveCount(0);
 await expect(row.locator('.incident-transfer,.incident-label')).toHaveCount(0);await expect(row).not.toHaveClass(/incident-closed/);
});

test('route notices name the affected station or clearly identify the route',async({page})=>{
 const now='2026-12-31T21:00:00Z',from={id:'410',name:'Almendrales',lines:['3']};
 await page.clock.setFixedTime(new Date(now));
 let alert={id:'skip',kind:'skipStop',lines:['3'],stations:[],affected:['627'],segment:[],start:null,end:null,planned:false,bus:false,text:'Los trenes no paran en Sol.'};
 await page.route('**/api/stations',r=>r.fulfill({json:{stations:[from,{id:'627',name:'Sol',lines:['1','2','3']}]}}));
 await page.route('**/api/incidents?network=metro',r=>r.fulfill({json:{updatedAt:now,stale:false,alerts:[alert]}}));
 await page.route('**/api/arrivals?*',r=>r.fulfill({json:{station:from,fetchedAt:now,updatedAt:'22:00:00',arrivals:[{line:'3',destination:'Moncloa',minutes:4}]}}));
 await page.goto('/en/metro/?station=410');
 await expect(page.locator('.incident-warning')).toHaveText('Sol: non-stop');
 alert={...alert,id:'change',kind:'change',affected:[]};
 await page.reload();
 await expect(page.locator('.incident-warning')).toHaveText('On this route: service changes');
});
