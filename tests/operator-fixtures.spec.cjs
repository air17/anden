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
