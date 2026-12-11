const {test,expect}=require('@playwright/test');
const base=process.env.APP_URL||'http://127.0.0.1:8793';
test('Sol: suppress cross-branch timetable duplicates within five minutes, restore on filters and expiry',async({page})=>{
 const now=Date.parse('2026-07-12T10:00:00Z');await page.clock.install({time:new Date(now)});await page.clock.pauseAt(new Date(now));
 const station={id:'18003',name:'Sol',lines:['C4','C4a','C4b']};
 const train=(line,mins,realtime,destination='Chamartín')=>({line,destination,platform:realtime?'1':null,realtime,departureAt:new Date(now+mins*60000).toISOString()});
 await page.route('**/api/renfe/stations',r=>r.fulfill({json:{stations:[station]}}));
 await page.route('**/api/renfe/arrivals?station=*',r=>r.fulfill({json:{station,fetchedAt:new Date(now).toISOString(),generatedAt:new Date(now).toISOString(),arrivals:[train('C4',5,true),train('C4a',6,false),train('C4b',10,false),train('C4a',7,true,'Parla')]}}));
 await page.addInitScript(station=>localStorage.setItem('anden-renfe-station',JSON.stringify(station)),station);
 await page.goto(base+'/renfe/');await expect(page.locator('.arrival')).toHaveCount(2);
 await expect(page.locator('.arrival .destination')).toHaveText(['Chamartín','Parla']);
 await expect(page.locator('.arrival .schedule-icon')).toHaveCount(0);
 await page.locator('#lines [data-line="C4a"]').click();
 await expect(page.locator('.arrival')).toHaveCount(2);await expect(page.locator('.arrival .destination')).toHaveText(['Chamartín','Parla']);
 await expect(page.locator('.arrival .schedule-icon')).toHaveCount(1);
 await page.locator('.line-filter-reset').click();await expect(page.locator('.arrival')).toHaveCount(2);
 await page.clock.runFor(315000);
 await expect(page.locator('.arrival')).toHaveCount(3);await expect(page.locator('.arrival .schedule-icon')).toHaveCount(2);
 // Suppression is display-only, so previously hidden rows survive in the offline snapshot.
 const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('anden-renfe-snapshot-18003')));
 expect(saved.arrivals).toHaveLength(4);
});
