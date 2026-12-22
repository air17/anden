const {test,expect}=require('@playwright/test');
// These GPS pinning tests exercise the vertical, inline phone diagram (scrollTop).
test.use({viewport:{width:390,height:844}});
const base=process.env.APP_URL||'http://127.0.0.1:8793';
const now=Date.parse('2026-07-12T10:00:00Z');
const iso=minutes=>new Date(now+minutes*60000).toISOString();
const station={id:'35702',name:'Doce de Octubre',lines:['C5']};
const train=(destination,minutes,prediction)=>({line:'C5',destination,departureAt:iso(minutes),prediction,realtime:prediction==='realtime'});
async function openBoard(page,board){
 await page.clock.install({time:new Date(now)});await page.clock.pauseAt(new Date(now));
 await page.addInitScript(()=>Math.random=()=>.5);
 await page.route('**/api/renfe/stations',r=>r.fulfill({json:{stations:[station]}}));
 await page.route('**/api/renfe/arrivals?station=*',r=>r.fulfill({json:{station,generatedAt:iso(-1),fetchedAt:iso(0),...board}}));
 await page.goto(base+'/renfe/');
 await expect(page.locator('.arrival').first()).toBeVisible();
}

test('removed late train before, at and past station; keep listed train authoritative',async({page})=>{
 const route={stopIds:['a',station.id,'c'],stops:['Uno',station.name,'Humanes'],current:1};
 const movement={source:'coordinates',status:'IN_TRANSIT_TO',here:false,stopId:station.id,fromStopId:'a',progress:.5,measuredAt:iso(0),expiresAt:iso(1)};
 const first={...train('Humanes',3,'realtime'),tripId:'held',movement,routeIndex:0};
 const next={...train('Humanes',8,'realtime'),tripId:'next',routeIndex:0};
 const board={arrivals:[first,next],routes:[route]};await openBoard(page,board);
 const card=page.locator('.arrival').first();await expect(card.locator('.eta-number')).toHaveText('3');
 await card.click();Object.assign(first,{positionOnly:true,delayed:true,departureAt:iso(-1)});
 await page.clock.runFor(16000);await expect(card.locator('.eta')).toHaveText('Задерживается');
 await expect(card.locator('.renfe-departure')).toHaveCount(0);
 first.delayed=false;Object.assign(movement,{status:'STOPPED_AT',here:true,fromStopId:null});
 await page.clock.runFor(16000);await expect(card.locator('.eta')).toHaveText('На станции');
 board.arrivals=[next];board.passedTrips={held:iso(1.5)};
 await page.clock.runFor(16000);await expect(card).toHaveAttribute('data-trip','next');
 await expect(card.locator('.route-panel')).toHaveCount(0);
});
test('GPS expiry is not evidence that the train departed',async({page})=>{
 const movement={source:'coordinates',status:'STOPPED_AT',here:true,remaining:0,stopId:station.id,name:station.name,measuredAt:iso(0),expiresAt:iso(.7)};
 const route={stopIds:['a',station.id,'c'],stops:['Sol',station.name,'Humanes'],current:1};
 const first={...train('Humanes',-1,'schedule'),tripId:'held',movement,routeIndex:0,positionOnly:true};
 const next={...train('Humanes',6,'realtime'),tripId:'next'};
 await openBoard(page,{arrivals:[first,next],routes:[route]});
 const card=page.locator('.arrival').first();
 await expect(card.locator('.eta')).toHaveText('На станции');
 await expect(card.locator('.renfe-departure,.schedule-icon')).toHaveCount(0);
 await card.click();await expect(card.locator('[aria-current] svg.train-marker')).toBeVisible();
 await expect(card.locator('.forecast-hint,.train-source')).toHaveCount(0);
 movement.status='INCOMING_AT';await page.clock.runFor(16000);
 await expect(card.locator('.eta')).toHaveText('Подъезжает');
 await page.clock.runFor(31000);
 await expect(card).toHaveAttribute('data-trip','held',{timeout:1000});
 await expect(card.locator('.eta')).toHaveText('Нет данных');
 await expect(card.locator('.route-list')).toBeVisible();
 await expect(card.locator('.train-marker,.next-train,.renfe-departure')).toHaveCount(0);
 await card.click();await expect(card).toHaveAttribute('data-trip','next');
});
test('open trip stays in place across changed times, cutoff and removal until Escape',async({page})=>{
 const stops=Array.from({length:24},(_,i)=>`Stop ${i}`);
 const route={stopIds:stops.map((_,i)=>String(i)),stops,current:8};
 const arrivals=Array.from({length:8},(_,i)=>({...train(`Dir ${i}`,i+2,'realtime'),tripId:`t${i}`,routeIndex:0}));
 const board={arrivals,routes:[route]};await openBoard(page,board);
 const card=page.locator('[data-trip=t2]');await card.click();await page.clock.runFor(50);
 const list=card.locator('.route-list');await list.evaluate(l=>l.scrollTop=135);
 const order=()=>page.locator('.arrival').evaluateAll(cs=>cs.map(c=>c.dataset.trip));
 const before=await order();arrivals[2].departureAt=iso(30);arrivals[2].platform='9';arrivals[7].departureAt=iso(1);
 await page.clock.runFor(16000);await expect(card.locator('.track-chip')).toContainText('9');
 expect(await order()).toEqual(before);
 expect(await list.evaluate(l=>l.scrollTop)).toBe(135);
 board.arrivals=arrivals.filter(a=>a.tripId!=='t2');board.routes=[];
 await page.clock.runFor(16000);await expect(card.locator('.eta')).toHaveText('Нет данных');
 await expect(list).toBeVisible();
 await expect(card.locator('.eta')).not.toHaveText('Уехал');
 await page.keyboard.press('Escape');await expect(card).toHaveCount(0);
 expect((await order())[0]).toBe('t7');
});
test('train is shown only on its route; GTFS loss leaves Renfe intact',async({page})=>{
 const movement={status:'IN_TRANSIT_TO',source:'coordinates',fromStopId:'z',progress:.75,here:false,remaining:2,stopId:'a',name:'Sol',measuredAt:iso(0),expiresAt:iso(1)};
 const route={stopIds:['z','a',station.id,'c'],stops:['Origin','Sol',station.name,'Humanes'],current:2};
 const first={...train('Humanes',6,'realtime'),tripId:'live',movement,routeIndex:0};
 await openBoard(page,{arrivals:[first],routes:[route]});
 const card=page.locator('.arrival').first();await expect(card.locator('.train-progress')).toHaveCount(0);await expect(card).not.toContainText('Sol');
 await card.click();await expect(card.locator('.route-stop').nth(1).locator('svg.train-marker')).toBeVisible();
 await expect(card.locator('.forecast-hint,.train-source')).toHaveCount(0);
 const dot=await card.locator('.train-location').evaluate(stop=>{
  const circle=getComputedStyle(stop,'::after');
  const marker=stop.querySelector('svg').getBoundingClientRect();
  const center=el=>el.getBoundingClientRect().top+el.offsetHeight/2;
  const ratio=(marker.top+marker.height/2-center(stop.previousElementSibling))/(center(stop)-center(stop.previousElementSibling));
  return {ratio:Math.round(ratio*100),visible:circle.display!=='none'&&circle.content!=='none',above:marker.top+marker.height/2<center(stop)};
 });
 expect(dot).toEqual({visible:true,above:true,ratio:75});
 delete first.movement;await page.clock.runFor(16000);
 await expect(card.locator('.train-progress,.train-marker')).toHaveCount(0);await expect(card).toHaveAttribute('data-trip','live');
});

test('estimates are distinct from scheduled trains before and after promotion',async({page})=>{
 await openBoard(page,{backup:true,backupReason:'unavailable',arrivals:[
  train('Humanes',1,'estimated'),train('Humanes',6,'schedule'),
  train('Móstoles',1,'realtime'),train('Móstoles',5,'estimated')]});
 const first=page.locator('.arrival').filter({hasText:'Humanes'}),other=page.locator('.arrival').filter({hasText:'Móstoles'});
 await expect(first.locator('.renfe-estimated')).toHaveText('Расчётное время');
 await expect(first.locator('.next-train')).toContainText('По расписанию');
 await expect(other.locator('.next-train')).toContainText('Расчётное время');
 await expect(page.locator('.schedule-icon,.renfe-scheduled,.track-chip')).toHaveCount(0);
 await page.clock.runFor(75000);
 await expect(first.locator('.schedule-icon')).toHaveCount(1);
 await expect(other.locator('.renfe-estimated')).toHaveText('Расчётное время');
});
test('keyboard dialog explains the fallback and closes when the primary board recovers',async({page})=>{
 const board={backup:true,backupReason:'outdated',arrivals:[train('Humanes',5,'realtime')]};
 await openBoard(page,board);
 const button=page.getByRole('button',{name:'Резервный источник'}),dialog=page.getByRole('dialog',{name:'Резервный источник'});
 await expect(button).toBeVisible();await button.press('Enter');
 await expect(dialog).toContainText('устарели');
 await expect(dialog).toContainText('GTFS');await expect(dialog).toContainText('GPS');
 await page.keyboard.press('Escape');await expect(button).toBeFocused();
 await button.click();delete board.backup;delete board.backupReason;
 board.arrivals=[train('Móstoles',6,'realtime')];await page.clock.runFor(15000);
 await expect(page.locator('.arrival')).toContainText('Móstoles');
 await expect(dialog).toBeHidden();await expect(button).toBeHidden();
});

test.describe('small touch screen',()=>{
 test.use({hasTouch:true,viewport:{width:320,height:540}});
 test('fallback dialog and row labels fit in all six languages',async({page})=>{
  await openBoard(page,{backup:true,backupReason:'unavailable',arrivals:[train('Humanes',6,'estimated')]});
  for(const [lang,name] of Object.entries({ru:'Резервный источник',es:'Fuente alternativa',en:'Backup source',fr:'Source de secours',uk:'Резервне джерело',zh:'备用数据源'})){
   await page.locator('#language-select').selectOption(lang);
   const chip=page.getByRole('button',{name}),dialog=page.getByRole('dialog',{name});
   await expect(chip).toBeVisible();expect((await chip.boundingBox()).height).toBeGreaterThanOrEqual(44);
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   await chip.tap();await expect(dialog).toContainText('GTFS');await expect(dialog).toContainText('GPS');
   await expect(dialog).toContainText(await page.locator('.renfe-estimated').innerText());
   if(lang==='ru')await expect(dialog).toContainText('недоступно');
   expect(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth&&d.getBoundingClientRect().bottom<=innerHeight)).toBe(true);
   await dialog.getByRole('button').tap();await expect(dialog).toBeHidden();
  }
 });
});

test('timetable only is not live or a frozen feed; the saved board works offline',async({page,context})=>{
 await openBoard(page,{backup:true,backupReason:'unavailable',generatedAt:null,arrivals:[train('Humanes',8,'schedule')]});
 await expect(page.locator('#live-status')).toHaveClass(/stale/);
 await expect(page.locator('#notice')).toContainText('Только расписание');
 await expect(page.locator('.renfe-scheduled')).toHaveText('По расписанию');
 await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
 await page.unrouteAll();await context.setOffline(true);await page.reload();
 await expect(page.locator('#live-status')).toHaveClass(/stale/);
 await expect(page.locator('#notice')).not.toContainText('Только расписание');
 await expect(page.locator('.renfe-scheduled')).toHaveText('По расписанию');
 await page.getByRole('button',{name:'Резервный источник'}).click();
 await expect(page.getByRole('dialog')).toContainText('GTFS');
});