const {test,expect}=require('@playwright/test');
const base=process.env.APP_URL||'http://127.0.0.1:8793';
test.use({serviceWorkers:'block'});
test.beforeEach(async({context})=>{
 if(process.env.ANDEN_TEST_TOKEN){
  await context.route('https://**',route=>route.abort());
  await context.route('**/arrivals?*',route=>route.abort());
 }
});
test('no admin control or unsigned management access for visitors',async({page})=>{
 // Admin visibility does not depend on third-party web fonts finishing.
 await page.goto(base,{waitUntil:'domcontentloaded'});
 await expect(page.locator('html')).toHaveAttribute('data-started','true');
 await expect(page.locator('#admin-open')).toHaveCount(0);
 await page.goto(base+'/bus/',{waitUntil:'domcontentloaded'});
 await page.locator('#language-select').selectOption('fr');await expect(page.locator('html')).toHaveAttribute('lang','fr');
 await page.evaluate(async()=>{const {setupAdmin}=await import('/device.mjs?v=113');await setupAdmin();}); // wait for the public visitor's real device lookup
 await expect(page.locator('#admin-open')).toHaveCount(0);
 const res=await page.request.post(base+'/api/admin',{headers:{Origin:new URL(base).origin},data:{action:'status'}});
 expect(res.status()).toBe(403);
 await page.goto(base+'/admin/');
 await expect(page.getByText('Нет доступа', {exact:false})).toBeVisible({timeout:3000});
 await expect(page.locator('input,button,#anden-admin')).toHaveCount(0);
});
test('local enrollment binds only one browser and survives reload',async({page,browser})=>{
 test.skip(!process.env.ANDEN_TEST_TOKEN||!base.startsWith('http://127.0.0.1:'),'local, isolated enrollment only');
 const activate=base+'/#activate='+process.env.ANDEN_TEST_TOKEN;
 await page.setViewportSize({width:320,height:780});await page.goto(activate);
 await page.getByText('Привязать этот браузер').click();
 const panel=page.locator('#anden-admin');await expect(panel).toContainText('Обновить всё');
 await expect(panel.locator('details')).toHaveCount(6);await expect(panel.locator('details[open]')).toHaveCount(0);
 expect(new URL(page.url()).hash).toBe('');
 await expect(page.locator('#network-bus_emt')).toContainText('EMT');await expect(page.locator('#network-bus_regional')).toContainText('Interurbanos');
 await expect(page.locator('#network-bus_emt')).toContainText('Остановок:');
 await expect(page.locator('#monitor-stamp')).toContainText('Мадрид');
 await page.locator('#monitor summary').click();
 await expect(page.locator('#monitor-body')).toContainText('Cercanías');
 await expect(page.locator('#metro-sources article strong')).toHaveText(['Сайт · EN','Сайт · ES','Приложение · XML','CRTM','OK Transporte']);
 await expect(page.locator('#renfe-sources article strong')).toHaveText(['Renfe','Резерв · GTFS']);
 await page.locator('#monitor-window').selectOption('60');
 await expect(page.locator('#monitor-chart i')).toHaveCount(60);
 expect(await panel.evaluate(n=>n.scrollWidth<=n.clientWidth)).toBe(true);
 if(process.env.ANDEN_PREVIEW)await page.locator('#monitor').screenshot({path:process.env.ANDEN_PREVIEW});
 await page.locator('#monitor summary').click();
 for(const id of ['network-overview','analysis','updates','emt','map-settings']){
  const card=page.locator('#'+id),summary=card.locator(':scope > summary'),body=card.locator(':scope > .admin-card-body');
  await expect(card).not.toHaveAttribute('open','');await expect(body).toBeHidden();await expect(summary).toBeVisible();
  await summary.click();await expect(body).toBeVisible();
  await summary.click();await expect(body).toBeHidden();await expect(summary).toBeVisible();
  await summary.focus();await page.keyboard.press('Enter');await expect(body).toBeVisible();
 }
 await page.locator('#emt > summary').click();await expect(page.locator('#emt-form')).toBeHidden();
 await page.locator('.admin-jump a[href="#emt"]').click();await expect(page.locator('#emt-form')).toBeVisible();
 expect(await page.evaluate(()=>new Promise(resolve=>{const db=indexedDB.open('anden-device');db.onsuccess=()=>{const req=db.result.transaction('keys').objectStore('keys').get('owner');req.onsuccess=()=>resolve(req.result.privateKey.extractable);};}))).toBe(false);
 expect(await panel.evaluate(n=>n.scrollWidth<=n.clientWidth)).toBe(true);
 await expect(page).toHaveURL(base+'/admin/#emt');
 await expect(page.locator('dialog[open]')).toHaveCount(0);
 await page.locator('#updates > summary').click();
 const override=page.locator('#refresh-override');
 if(!await override.isVisible())await page.locator('#updates > summary').click();
 await expect(override).toHaveAttribute('aria-checked','false');
 const seconds=page.locator('#arrival-cache-seconds'),saveCache=page.locator('#arrival-cache-save');
 await expect(seconds).toHaveValue('10');await expect(saveCache).toBeDisabled();
 await seconds.fill('4');await expect(saveCache).toBeDisabled();
 await seconds.fill('121');await expect(saveCache).toBeDisabled();
 await seconds.fill('25');await expect(saveCache).toBeEnabled();await saveCache.click();
 await expect(page.locator('#arrival-cache-status')).toHaveText('Текущий интервал: 25 с');
 await page.reload();await expect(seconds).toHaveValue('25');
 await page.locator('#updates > summary').click();await seconds.fill('10');await saveCache.click();
 await expect(page.locator('#arrival-cache-status')).toHaveText('Текущий интервал: 10 с');
 await override.click();await expect(override).toHaveAttribute('aria-checked','true');
 await page.reload();await expect(override).toHaveAttribute('aria-checked','true');
 await page.locator('#updates > summary').click();
 await override.click();await expect(override).toHaveAttribute('aria-checked','false');
 await page.locator('#updates > summary').click();
 await page.locator('#map-settings > summary').click();
 await expect(page.locator('#map-version')).toHaveValue('2.0.0-beta.6');
 await expect(page.locator('#map-save')).toBeDisabled();
 await page.locator('#map-version').selectOption('1.9.4');await page.locator('#map-save').click();
 await expect(page.locator('#map-summary')).toHaveText('1.9.4');
 expect(await (await page.request.get(base+'/api/bus/map-config')).json()).toEqual({version:'1.9.4'});
 await page.reload();await expect(page.locator('#map-version')).toHaveValue('1.9.4');
 await expect(panel.locator('details[open]')).toHaveCount(0);await page.locator('#map-settings > summary').click();
 await page.locator('#map-version').selectOption('2.0.0-beta.6');await page.locator('#map-save').click();
 await expect(page.locator('#map-summary')).toHaveText('2.0.0-beta.6');
 await page.goto(base+'/');
 const link=page.locator('main > #admin-open:last-child');
 await expect(link).toHaveAttribute('href','/admin/');
 await page.locator('#language-select').selectOption('ru');await expect(link).toHaveText('Админ-панель');
 await link.click();await expect(panel).toContainText('Каталоги');
 await page.goto(base+'/renfe/');await link.click();await expect(panel).toContainText('Каталоги');
 await page.goto(base+'/bus/');
 for(const [lang,name] of Object.entries({es:'Panel de administración',en:'Admin panel',fr:'Panneau d’administration',ru:'Админ-панель',uk:'Адмін-панель',zh:'管理面板'})){
  await page.locator('#language-select').selectOption(lang);await expect(link).toHaveText(name);await expect(link).toHaveAttribute('lang',lang);
 }
 await page.reload();await expect(link).toHaveText('管理面板');await link.click();await expect(panel).toContainText('Каталоги');
 const stranger=await browser.newPage({serviceWorkers:'block'});
 await stranger.route('https://**',route=>route.abort());
 await stranger.route('**/arrivals?*',route=>route.abort());
 await stranger.goto(activate);await stranger.getByText('Привязать этот браузер').click();
 await expect(stranger.locator('body')).toContainText('Нет доступа');
 await expect(stranger.locator('#anden-admin')).toHaveCount(0);await stranger.close();
 await expect(panel.locator('details[open]')).toHaveCount(0);await page.locator('#emt > summary').click();
 await page.locator('#emt-client').fill('demo-client');await page.locator('#emt-pass').fill('test-passkey-emt-1');
 await page.locator('#emt-save').click();await expect(page.locator('#emt-state')).toContainText('Сохранено');
 await expect(page.locator('#emt-pass')).toHaveValue('');await page.reload();
 await expect(page.locator('#emt-state')).toContainText('Сохранено');
 expect(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage,document.body.innerHTML,location.href]))).not.toContain('test-passkey-emt-1');
 await expect(panel.locator('details[open]')).toHaveCount(0);await page.locator('#emt > summary').click();
 page.once('dialog',d=>d.accept());await page.locator('#emt-delete').click();await expect(page.locator('#emt-state')).toContainText('Нет данных');
 await analysisFixture(page);
});

async function analysisFixture(page){
 const actions=[];
 page.on('request',req=>{
  if(req.url()===base+'/api/admin')actions.push(req.postDataJSON().action);
 });
 await page.locator('#analysis > summary').click();
 const input=page.locator('#secret'),start=page.locator('#analyze');
 await expect(start).toBeDisabled();
 await input.fill('bad-format');await page.locator('#save').click();
 await expect(page.locator('#state')).toHaveText('Ошибка');
 await expect(page.locator('#receipt')).not.toContainText('Ключ сохранён',{timeout:1000});
 for(const i of [1,2]){
  await input.fill('sk-'+'fixture-only-0000000'+i);
  await page.getByRole('button',{name:i===1?'Сохранить ключ':'Заменить ключ'}).click();
  await expect(input).toHaveValue('');await expect(start).toBeEnabled();
 }
 expect(actions).not.toContain('analyze');
 await start.click();await expect(start).toContainText('Анализируем');await expect(start).toBeDisabled();await page.reload();
 await expect(start).toContainText('Анализируем');await expect(start).toBeDisabled();
 const progress=page.locator('#run-progress');
 await expect(progress).toContainText('Разбор DeepSeek');
 await expect(progress).toBeInViewport();
 await expect(progress.locator('[aria-current=step]')).toHaveCount(1);
 await page.screenshot({path:'artifacts/progress55.png'});
 await expect(progress).toContainText('Анализ завершён',{timeout:6500});
 await expect(page.locator('#count')).toContainText('Событий: 2',{timeout:6500});
 expect(actions.filter(a=>a==='analyze')).toHaveLength(1);
 await expect(page.locator('#analysis')).toContainText('Metro de Madrid');
 const report=page.locator('#changes');
 await expect(report).toBeVisible();await expect(report).toContainText('Cambios en Uno');
 await expect(report).toContainText('Новые · 1');
 await report.locator('#tab-current').click();
 await expect(report.locator('article')).toHaveCount(2);
 await expect(report).not.toContainText('Изменения между Uno и Dos');
 await report.locator('#tab-diff').click();
 await expect(report).toContainText('Было: Изменения на линии 2');
 await expect(report).toContainText('Стало: Изменения на станции Uno');
 await expect(report).toContainText('Больше нет в разборе · 1');
 await page.setViewportSize({width:410,height:960});
 await page.screenshot({path:'artifacts/report57.png'});
 await page.keyboard.press('Escape');await page.locator('#analysis > summary').click();await page.locator('#view-changes').click();
 await report.getByRole('button',{name:'Закрыть'}).click();await expect(report).toBeHidden();
 for(const width of [320,390,1100]){
  await page.setViewportSize({width,height:900});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 }
 await page.screenshot({path:'artifacts/admin54.png',fullPage:true});
 await start.click();await expect(page.locator('#analysis')).toContainText('Не удалось выполнить анализ',{timeout:6500});
 await expect(progress).toContainText('Не удалось выполнить анализ');
 await page.locator('#updates > summary').click();await expect(page.locator('#bus-catalogue-detail')).toContainText('Без изменений');await expect(page.locator('#bus-catalogue-detail')).toContainText('Interurbanos');await expect(page.locator('#bus-catalogue-detail')).toContainText('Проверка:');for(const width of [320,390,1100]){await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}await page.getByText('Обновить всё').click();await expect(page.locator('#jobs')).toContainText('Обновляем');
 await expect(page.locator('#state')).toHaveText('Ошибка');
 const catalogue=page.locator('#catalogue-changes');
 await expect(catalogue).toBeVisible({timeout:8000});
 await expect(catalogue).toContainText('Abrantes → Abrantes Norte');
 await expect(catalogue).toContainText('Metro');
 await page.keyboard.press('Escape');
 await page.locator('#view-catalogue').click();
 await expect(catalogue).toBeVisible();
 await catalogue.getByRole('button',{name:'Закрыть'}).click();
 expect(actions.filter(a=>a==='analyze')).toHaveLength(2);
 page.once('dialog',dialog=>dialog.accept());
 await page.getByRole('button',{name:'Удалить ключ'}).click();await expect(start).toBeDisabled();
 await expect(page.getByRole('button',{name:'Сохранить ключ'})).toBeVisible();
 expect(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage,document.body.innerHTML,location.href]))).not.toContain('fixture-only');

}
