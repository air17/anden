const {test,expect}=require('@playwright/test');
// Pin the automatic poll interval while advancing the fake clock.
test.beforeEach(async({page})=>page.addInitScript(()=>{Math.random=()=>.5;}));
const base=process.env.APP_URL||'http://127.0.0.1:8793';
const epoch=Date.parse('2026-07-12T10:00:00Z');
const iso=seconds=>new Date(epoch+seconds*1000).toISOString();
const station={id:'35702',name:'Doce de Octubre',lines:['C5','C4']};
// Explicit browser fixtures, not a live feed. Source minutes are deliberately bogus.
const train=(seconds,extra={})=>({line:'C5',destination:'Humanes',platform:'1',minutes:999,realtime:true,departureAt:iso(seconds),scheduledAt:iso(seconds),generatedAt:iso(0),...extra});
async function fixture(page,arrivals){
 await page.clock.install({time:new Date(epoch)});await page.clock.pauseAt(new Date(epoch));
 await page.route('**/api/renfe/stations',r=>r.fulfill({json:{stations:[station]}}));
 let requests=0;
 await page.route('**/api/renfe/arrivals?station=*',r=>{requests++;return r.fulfill({json:{station,generatedAt:iso(0),fetchedAt:iso(0),arrivals}});});
 await page.goto(base+'/renfe/');return ()=>requests;
}
const direction=page=>page.locator('.arrival .destination');
const card=(page,destination)=>page.locator('.arrival').filter({has:page.locator('.destination',{hasText:new RegExp(`^${destination}$`)})});
const crowded=()=>[90,1,7,3,45,2,6,4,5].map(minutes=>train(minutes*60,{line:minutes===90?'C4':'C5',destination:`Direction ${minutes}`,realtime:minutes!==7&&minutes!==45}));

test.use({locale:'en-GB',timezoneId:'America/New_York',serviceWorkers:'block'});
test('exact line plus destination defines a card, irrespective of differing or unknown platforms',async({page})=>{
 await fixture(page,[train(120,{platform:'1'}),train(240,{platform:'2',realtime:false}),train(300,{platform:null}),train(180,{line:'C4'}),train(360,{destination:'humanes'}),train(420,{destination:'Humanes '}),train(-1,{destination:'Expired'}),train(10,{destination:'Invalid',departureAt:'not-a-date'})]);
 await expect(page.locator('.arrival')).toHaveCount(4);
 const humanes=page.locator('.arrival').filter({has:page.locator('.line-badge',{hasText:'C5'})}).filter({has:page.locator('.eta-number',{hasText:'2'})});
 await expect(humanes.locator('.next-train')).toContainText('Next train: 12:04');
 await expect(humanes.locator('.next-train')).toContainText('Track 2');
 await expect(humanes.locator('.next-train')).toContainText('Timetable only');
 await expect(page.locator('.arrival .line-badge')).toHaveText(['C5','C4','C5','C5']);
 await expect(page.locator('.eta-number')).toHaveText(['2','3','6','7']);
 await expect(page.locator('.arrival').filter({hasText:'Expired'})).toHaveCount(0);
 await expect(page.locator('.arrival').filter({hasText:'Invalid'})).toHaveCount(0);
});
test('following train uses inclusive 30 actual minutes, not gap or rounded minutes; far nearest remains',async({page})=>{
 await fixture(page,[train(60,{destination:'Boundary'}),train(1800,{destination:'Boundary',platform:'2'}),train(120,{destination:'Outside'}),train(1800.001,{destination:'Outside',platform:'2'}),train(7200,{destination:'Far',realtime:false}),train(7260,{destination:'Far'}),train(1800.001,{destination:'Farther primary'})]);
 await expect(page.locator('.arrival')).toHaveCount(4);
 await expect(card(page,'Boundary').locator('.next-train')).toContainText('Next train: 12:30');
 await expect(card(page,'Outside').locator('.next-train')).toHaveCount(0);
 await expect(card(page,'Far').locator('.eta-number')).toHaveText('2 h 0 min');
 await expect(card(page,'Far').locator('.renfe-scheduled')).toHaveText('Timetable only');
 await expect(card(page,'Far').locator('.next-train')).toHaveCount(0);
 await expect(card(page,'Farther primary').locator('.eta-number')).toHaveText('31');
 await page.clock.runFor(15000);
 await expect(card(page,'Outside').locator('.next-train')).toContainText('Next train: 12:30');
});
test('unknown following platform is shown on the same direction, never as another card',async({page})=>{
 await fixture(page,[train(60),train(180,{platform:null,realtime:false})]);
 await expect(page.locator('.arrival')).toHaveCount(1);
 await expect(page.locator('.next-train')).toContainText('Track not announced');
 await expect(page.locator('.next-train')).toContainText('Timetable only');
});
test('six nearest directions initially; expand/collapse retains timetable and distant directions in order',async({page})=>{
 await fixture(page,crowded());
 await expect(direction(page)).toHaveText([1,2,3,4,5,6].map(n=>`Direction ${n}`));
 const toggle=page.locator('#directions-toggle');
 await expect(toggle).toHaveText('Show 3 more directions');
 await expect(page.locator('.directions-summary')).toContainText('Nearest hidden departure: 7 min');
 await toggle.click();
 await expect(direction(page)).toHaveText([1,2,3,4,5,6,7,45,90].map(n=>`Direction ${n}`));
 await expect(toggle).toHaveText('Show fewer directions');
 for(const n of [7,45])await expect(card(page,`Direction ${n}`).locator('.renfe-scheduled')).toHaveText('Timetable only');
 await expect(card(page,'Direction 90').locator('.eta-number')).toHaveText('1 h 30 min');
 await toggle.click();await expect(page.locator('.arrival')).toHaveCount(6);
 await expect(toggle).toHaveText('Show 3 more directions');
 await expect(page.locator('.directions-summary')).toContainText('Nearest hidden departure: 7 min');
});
test('line changes and reset collapse directions; polling and language changes preserve expansion',async({page})=>{
 const requests=await fixture(page,crowded());
 await page.locator('#directions-toggle').click();await expect(page.locator('.arrival')).toHaveCount(9);
 await page.clock.runFor(15000);await expect.poll(requests).toBe(2);
 await expect(page.locator('.arrival')).toHaveCount(9);
 await page.locator('#language-select').selectOption('fr');
 await expect(page.locator('.arrival')).toHaveCount(9);
 await expect(page.locator('#directions-toggle')).toHaveText('Voir moins de directions');
 await page.locator('#language-select').selectOption('en');
 await page.locator('#lines [data-line="C4"]').click();
 await expect(page.locator('.arrival')).toHaveCount(6);
 await expect(page.locator('#directions-toggle')).toHaveText('Show 2 more directions');
 await page.locator('#directions-toggle').click();await expect(page.locator('.arrival')).toHaveCount(8);
 await page.locator('.line-filter-reset').click();
 await expect(page.locator('.arrival')).toHaveCount(6);
 await expect(page.locator('#directions-toggle')).toHaveText('Show 3 more directions');
});
test('hidden nearest ETA updates from absolute departures on clock ticks',async({page})=>{
 await fixture(page,crowded());
 await expect(page.locator('.directions-summary')).toContainText('Nearest hidden departure: 7 min');
 await page.clock.runFor(60000);
 await expect(page.locator('.directions-summary')).toContainText('Nearest hidden departure: 6 min');
 await page.clock.runFor(15000);
 await expect(direction(page)).toHaveText([2,3,4,5,6,7].map(n=>`Direction ${n}`));
 await expect(page.locator('#directions-toggle')).toHaveText('Show 2 more directions');
 await expect(page.locator('.directions-summary')).toContainText('Nearest hidden departure: 44 min');
});
test('exactly six directions need no expansion control',async({page})=>{
 await fixture(page,crowded().filter(a=>Date.parse(a.departureAt)<=epoch+6*60000));
 await expect(page.locator('.arrival')).toHaveCount(6);
 await expect(page.locator('#directions-toggle')).toHaveCount(0);
 await expect(page.locator('.directions-summary')).toHaveCount(0);
});
for(const [locale,forms] of Object.entries({ru:{1:'направление',2:'направления',5:'направлений',21:'направление'},uk:{1:'напрямок',2:'напрямки',5:'напрямків',21:'напрямок'}})){
 for(const [count,noun] of Object.entries(forms))test(`${locale}: hidden count ${count} uses its plural form`,async({page})=>{
  await fixture(page,Array.from({length:6+Number(count)},(_,i)=>train((i+1)*60,{destination:`Direction ${i+1}`})));
  await page.locator('#language-select').selectOption(locale);
  await expect(page.locator('#directions-toggle')).toHaveText(`${locale==='ru'?'Ещё':'Ще'} ${count} ${noun}`);
 });
}
const controls={
 en:['Show 3 more directions','Show fewer directions','Nearest hidden departure: 7 min'],
 es:['Ver 3 destinos más','Ver menos destinos','Próxima salida oculta: en 7 min'],
 fr:['Voir 3 directions de plus','Voir moins de directions','Prochain départ masqué : dans 7 min'],
 uk:['Ще 3 напрямки','Згорнути напрямки','Найближчий із прихованих — через 7 хв'],
 ru:['Ещё 3 направления','Свернуть направления','Ближайшее из скрытых — через 7 мин'],
 zh:['再显示 3 个方向','收起更多方向','隐藏方向中最近的列车将在 7 分钟后发车'],
};
for(const [locale,[more,fewer,hidden]] of Object.entries(controls))test(`${locale}: compact board controls and hidden ETA translated`,async({page})=>{
 await fixture(page,crowded());await page.locator('#language-select').selectOption(locale);
 const toggle=page.locator('#directions-toggle');
 await expect(toggle).toHaveText(more);await expect(toggle).toHaveAccessibleName(more);
 await expect(page.locator('.directions-summary')).toContainText(hidden);
 await toggle.focus();await page.keyboard.press('Enter');
 await expect(page.locator('.arrival')).toHaveCount(9);await expect(toggle).toHaveText(fewer);
 await expect(toggle).toHaveAccessibleName(fewer);
 await toggle.focus();await page.keyboard.press('Space');
 await expect(page.locator('.arrival')).toHaveCount(6);await expect(toggle).toHaveText(more);
});
