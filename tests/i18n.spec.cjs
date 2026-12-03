const {test,expect}=require('@playwright/test');
const base=process.env.APP_URL||'http://127.0.0.1:8789';
const arrivalsURL='**/api/arrivals?station=410';
const city=/madrid|мадрид/iu;
const stationTitles={es:'ESTACIÓN DE METRO',en:'METRO STATION',fr:'STATION DE MÉTRO',uk:'СТАНЦІЯ МЕТРО',ru:'СТАНЦИЯ МЕТРО'};
const dialogTitles={es:'Estación de metro',en:'Metro station',fr:'Station de métro',uk:'Станція метро',ru:'Станция метро'};
const copy={
 fr:{refresh:'Actualiser',heading:'Prochains métros',direction:'DIRECTION',hint:'Prévision émise',empty:'Station introuvable',updated:'MIS À JOUR'},
 en:{refresh:'Refresh',heading:'Next trains',direction:'TOWARDS',hint:'Prediction issued',empty:'Station not found',updated:'UPDATED'},
 uk:{refresh:'Оновити',heading:'Найближчі поїзди',direction:'НАПРЯМОК',hint:'Прогноз сформовано',empty:'Такої станції немає',updated:'ОНОВЛЕНО'},
 es:{refresh:'Actualizar',heading:'Próximos trenes',direction:'DIRECCIÓN',hint:'Previsión emitida',empty:'No se encontró',updated:'ACTUALIZADO'},
 ru:{refresh:'Обновить',heading:'Ближайшие поезда',direction:'НАПРАВЛЕНИЕ',hint:'Прогноз сформирован',empty:'Такой станции нет',updated:'ОБНОВЛЕНО'}
};
const cases=[
 {languages:['de-DE','fr-CA','en-US'],lang:'fr'},
 {languages:['en-MX','es-ES'],lang:'en'},
 {languages:['uk-UA','en'],lang:'uk'},
 {languages:['es-MX','fr'],lang:'es'},
 {languages:['ca-ES-valencia','en-US'],lang:'es'},
 {languages:['ru-RU','en'],lang:'ru'},
 {languages:['kk-Cyrl-KZ','uk-UA'],lang:'ru'},
 {languages:['de-DE','it-IT'],lang:'en'}
];
for(const {languages,lang} of cases)test(`locale list ${languages.join(',')} selects ${lang}`,async({browser})=>{
 const c=copy[lang];
 const context=await browser.newContext({locale:languages[0],timezoneId:'America/New_York',viewport:{width:390,height:844},serviceWorkers:'allow'});
 try{
  await context.addInitScript(preferences=>Object.defineProperty(navigator,'languages',{get:()=>preferences}),languages);
  const page=await context.newPage();
  const fetchedAt='2026-07-01T12:36:56Z';
  await page.clock.setFixedTime(new Date(fetchedAt));
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  // Use one test-only forecast to exercise localized timestamps independently of Metro availability.
  await page.route(arrivalsURL,route=>route.fulfill({json:{
   station:{id:'410',name:'Almendrales'},updatedAt:'14:34:56',fetchedAt,
   arrivals:[{line:'3',destination:'Moncloa',minutes:4,generatedAt:'2026-07-01T12:34:56Z'}]
  }}));
  await page.goto(base);
  await expect(page.locator('html')).toHaveAttribute('lang',lang);
  await expect(page.locator('#refresh')).toBeEnabled();
  await expect(page.locator('#refresh-label')).toHaveText(c.refresh);
  await expect(page.locator('.section-heading h2')).toHaveText(c.heading);
  await expect(page.locator('.update-caption')).toHaveText(c.updated);
  await expect(page.locator('footer')).toContainText(city);
  await expect(page.locator('footer a')).toHaveCount(0);
  await expect(page.locator('#source')).toHaveCount(0);
  const card=page.locator('.arrival').first();
  await expect(card).toBeVisible();
  await expect(card.locator('.direction-label')).toHaveText(c.direction);
  await expect(page.locator('#station-name')).toHaveText('Almendrales');
  await expect(page.locator('.station-label')).toHaveText(stationTitles[lang]);
  await expect(page.locator('.station-bottom')).toHaveText('3');
  await expect(card.locator('.forecast-old')).toContainText('14:34:56');
  await expect(card.locator('.forecast-old')).not.toContainText(city);
  await card.click();
  const hint=card.locator('.forecast-hint');
  await expect(hint).toContainText(c.hint);
  await expect(hint).toContainText('14:34:56');
  await expect(hint).not.toContainText(city);
  await page.locator('#station-button').click();
  await expect(page.getByRole('dialog',{name:dialogTitles[lang],exact:true})).toBeVisible();
  await page.locator('#search').fill('zzzzdoesnotexist');
  await expect(page.locator('.empty-search')).toContainText(c.empty);
  await page.locator('#close-dialog').click();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  if(lang==='fr'){
   await page.evaluate(()=>navigator.serviceWorker.ready);
   await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);
   await page.unroute(arrivalsURL);
   await context.setOffline(true);
   await page.reload();
   await expect(page.locator('html')).toHaveAttribute('lang','fr');
   await expect(page.locator('#refresh-label')).toHaveText(c.refresh);
   await expect(page.locator('#notice')).toContainText('Pas de connexion à Internet');
   await expect(card).toBeVisible();
  }
  expect(errors).toEqual([]);
 }finally{await context.close();}
});
