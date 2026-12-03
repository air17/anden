const {test,expect}=require('@playwright/test');
const base=process.env.APP_URL||'http://127.0.0.1:8793';
const copies={es:['No hay trenes que mostrar con los filtros seleccionados.','No hay trenes de las líneas seleccionadas en los próximos 30 minutos.'],en:['No trains to show with the selected filters.','No trains on the selected lines in the next 30 minutes.'],fr:['Aucun train à afficher avec les filtres sélectionnés.','Aucun train sur les lignes sélectionnées dans les 30 prochaines minutes.'],uk:['Немає поїздів для відображення з вибраними фільтрами.','На вибраних лініях немає поїздів у найближчі 30 хвилин.'],ru:['Нет поездов для отображения с выбранными фильтрами.','На выбранных линиях нет поездов в ближайшие 30 минут.']};
test.use({serviceWorkers:'block'});
for(const network of ['renfe','metro'])for(const [lang,texts] of Object.entries(copies))test(`empty filtered ${network} board is translated in ${lang}`,async({page})=>{
 const renfe=network==='renfe',text=texts[renfe?0:1],prefix=renfe?'/api/renfe':'/api';
 const now=Date.parse('2026-07-12T10:00:00Z');await page.clock.install({time:new Date(now)});await page.clock.pauseAt(new Date(now));
 await page.addInitScript(lang=>localStorage.setItem('anden-language',JSON.stringify(lang)),lang);
 const station=renfe?{id:'35702',name:'Doce de Octubre',lines:['C5','C4']}:{id:'410',name:'Almendrales',lines:['3','5']};
 await page.route(`**${prefix}/stations`,r=>r.fulfill({json:{stations:[station]}}));
 await page.route(`**${prefix}/arrivals?station=*`,r=>r.fulfill({json:{station,fetchedAt:new Date(now).toISOString(),generatedAt:new Date(now).toISOString(),arrivals:[{line:station.lines[0],destination:'Test',minutes:31,departureAt:new Date(now+31*60000).toISOString(),realtime:true}]}}));
 await page.goto(base+(renfe?'/renfe/':'/'));await expect(page.locator('.loading-card')).toHaveText(text);
 await expect(page.locator('#arrivals')).not.toContainText('noFilteredArrivals');
 await page.locator('#lines [data-line]').first().click();await page.locator('#lines [data-line]').first().click();
 await expect(page.locator('.loading-card')).not.toHaveText(text);
 await expect(page.locator('#arrivals')).not.toContainText('noSelectedLines');
 await expect(page.locator('.line-filter-reset')).not.toHaveAttribute('aria-label','resetLineFilters');
 await page.locator('.line-filter-reset').click();await expect(page.locator('.loading-card')).toHaveText(text);
});
