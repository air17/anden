const {test,expect}=require('@playwright/test');
const base=process.env.APP_URL||'http://127.0.0.1:8793';
test.use({locale:'fr-FR',serviceWorkers:'block'});
for(const renfe of [false,true])test(`${renfe?'Cercanías':'Metro'} requests report UI language, mode and selected station`,async({page})=>{
 const prefix=renfe?'/api/renfe':'/api';
 const first={id:renfe?'35702':'410',name:renfe?'Doce de Octubre':'Almendrales',lines:[renfe?'C5':'3']};
 const second={id:renfe?'18000':'627',name:'Estación de prueba — Тест',lines:first.lines};
 const requests=[];
 await page.route(`**${prefix}/stations`,r=>r.fulfill({json:{stations:[first,second]}}));
 await page.route(`**${prefix}/arrivals?station=*`,r=>{
  requests.push(r.request().headers());const station=r.request().url().includes(second.id)?second:first;
  return r.fulfill({json:{station,fetchedAt:new Date().toISOString(),generatedAt:new Date().toISOString(),arrivals:[]}});
 });
 await page.goto(base+(renfe?'/renfe/':'/'));await expect.poll(()=>requests.length).toBe(1);
 expect(requests[0]['x-anden-language']).toBe('fr');expect(requests[0]['x-anden-language-mode']).toBe('auto');
 expect(requests[0]['x-anden-station-id']).toBe(first.id);
 await expect(page.locator('#refresh')).toBeEnabled();await page.locator('#language-select').selectOption('ru');
 await page.locator('#station-button').click();await page.locator('#search').fill('prueba');await page.locator('.station-option').click();
 await expect.poll(()=>requests.length).toBe(2);
 expect(requests[1]['x-anden-language']).toBe('ru');expect(requests[1]['x-anden-language-mode']).toBe('manual');
 expect(requests[1]['x-anden-station-id']).toBe(second.id);
 await expect(page.locator('#refresh')).toBeEnabled();await page.locator('#language-select').selectOption('auto');await page.locator('#refresh').click();
 await expect.poll(()=>requests.length).toBe(3);expect(requests[2]['x-anden-language']).toBe('fr');expect(requests[2]['x-anden-language-mode']).toBe('auto');
});
