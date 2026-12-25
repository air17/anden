const {test,expect}=require('@playwright/test');
const base=process.env.APP_URL||'http://127.0.0.1:8793';
for(const network of ['metro','renfe'])for(const mode of ['native','native-fail','clipboard','manual','cancel'])test(`${network} share: ${mode}`,async({page})=>{
 await page.addInitScript(mode=>{
  window.shared=[];window.copied=[];
  Object.defineProperty(navigator,'share',{configurable:true,value:mode==='native'?async data=>window.shared.push(data):mode==='native-fail'?async()=>{throw new DOMException('Denied','NotAllowedError')}:mode==='cancel'?async()=>{throw new DOMException('Cancelled','AbortError')}:undefined});
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{if(mode==='manual')throw new Error('Permission denied');window.copied.push(text);}}});
 },mode);
 await page.goto(base+(network==='renfe'?'/renfe/?unrelated=value':'/?unrelated=value'));
 await page.locator('#share').click();
 const target=new URL(network==='renfe'?'/renfe/':'/metro/',base);target.searchParams.set('station',network==='renfe'?'35702':'410');const url=target.href;
 if(mode==='native')expect(await page.evaluate(()=>window.shared)).toEqual([{title:'Andén',url}]);
 if(mode==='clipboard'||mode==='native-fail'){expect(await page.evaluate(()=>window.copied)).toEqual([url]);await expect(page.locator('#share-status')).toContainText('Ссылка скопирована');}
 if(mode==='manual'){await expect(page.locator('#share-link')).toBeVisible();await expect(page.locator('#share-link')).toHaveValue(url);await expect(page.locator('#share-status')).toContainText('Скопируй');}
 if(mode==='cancel'){expect(await page.evaluate(()=>window.copied)).toEqual([]);await expect(page.locator('#share-status')).toBeHidden();}
 await expect(page.locator('#share')).toBeEnabled();
});
test('share controls translate on mobile in every locale',async({page})=>{
 await page.setViewportSize({width:320,height:780});await page.goto(base+'/');
 for(const [lang,label] of [['es','Compartir'],['en','Share'],['fr','Partager'],['uk','Поділитися'],['ru','Поделиться'],['zh','分享']]){
  await page.locator('#language-select').selectOption(lang);await expect(page.locator('#share')).toHaveAccessibleName(label);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 }
});
