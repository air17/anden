// Home Screen web apps support Web Push on iOS/iPadOS 16.4+. Safari does not
// expose an install prompt to JS. Never request notification permission here.
export function iosPlatform({userAgent='',platform='',maxTouchPoints=0}={}) {
 const desktopPad = platform === 'MacIntel' && maxTouchPoints > 1;
 if (!desktopPad && !/iP(?:hone|ad|od)/i.test(userAgent)) return null;
 const version = /(?:CPU (?:iPhone )?OS|iPhone OS) (\d+)[._](\d+)/i.exec(userAgent);
 // A desktop-mode iPad hides its OS version. Neither its macOS UA nor the
 // Push API in a browser tab can establish Home Screen notification support.
 const pushSupport = !version ? 'unknown' : (+version[1] < 16 || (+version[1] === 16 && +version[2] < 4)) ? 'unsupported' : 'supported';
 return {pushSupport};
}

const pushExplanation={
 "en": [
  "Notifications do not work in an iPhone or iPad browser tab. First add Andén to the Home Screen, then open it from its icon. Push requires iOS or iPadOS 16.4 or later.",
  "This iOS or iPadOS version does not support web push. You can still add Andén to the Home Screen, but notifications need version 16.4 or later."
 ],
 "es": [
  "Las notificaciones no funcionan en una pestaña del navegador del iPhone o iPad. Primero añade Andén a la pantalla de inicio y ábrela desde su icono. Se necesita iOS o iPadOS 16.4 o posterior.",
  "Esta versión de iOS o iPadOS no admite notificaciones web. Puedes añadir Andén a la pantalla de inicio, pero las notificaciones requieren la versión 16.4 o posterior."
 ],
 "ru": [
  "Во вкладке браузера на iPhone или iPad уведомления не работают. Сначала добавь Andén на экран «Домой» и открой приложение с иконки. Для пушей нужна iOS или iPadOS 16.4 или новее.",
  "Эта версия iOS или iPadOS не поддерживает веб-уведомления. Andén можно добавить на экран «Домой», но для пушей нужна версия 16.4 или новее."
 ],
 "fr": [
  "Les notifications ne fonctionnent pas dans un onglet du navigateur sur iPhone ou iPad. Ajoutez d’abord Andén à l’écran d’accueil et ouvrez-la depuis son icône. iOS ou iPadOS 16.4 ou ultérieur est nécessaire.",
  "Cette version d’iOS ou d’iPadOS ne prend pas en charge les notifications web. Vous pouvez ajouter Andén à l’écran d’accueil, mais il faut la version 16.4 ou ultérieure pour les notifications."
 ],
 "uk": [
  "У вкладці браузера на iPhone або iPad сповіщення не працюють. Спершу додай Andén на початковий екран і відкрий застосунок за його іконкою. Потрібна iOS або iPadOS 16.4 чи новіша.",
  "Ця версія iOS або iPadOS не підтримує вебсповіщення. Andén можна додати на початковий екран, але для сповіщень потрібна версія 16.4 чи новіша."
 ],
 "zh": [
  "在 iPhone 或 iPad 的浏览器标签页中无法接收推送通知。请先将 Andén 添加到主屏幕，再从图标打开。推送通知需要 iOS 或 iPadOS 16.4 或更高版本。",
  "当前 iOS 或 iPadOS 版本不支持网页推送。仍可将 Andén 添加到主屏幕，但通知需要 16.4 或更高版本。"
 ]
};
export function iosPushExplanation(platform, lang){
 return (pushExplanation[lang]??pushExplanation.es)[platform?.pushSupport==='unsupported'?1:0];
}

// Banner title, banner/detail copy, guide title, each of three instructions,
// legacy benefit, Done. Browser menu labels are localized in the OS, not Andén.
const copy={
 es:['Avisos de cierres','Añade Andén a tu pantalla de inicio para poder activar las notificaciones de cierres.','Añade Andén a tu pantalla de inicio','En Safari, toca Compartir. Puede estar en el menú de página o en Más (…).','Selecciona «Añadir a pantalla de inicio». Si no aparece, toca «Editar acciones».','Activa «Abrir como app web» si aparece y toca «Añadir».','Después, abre Andén desde su icono, añade tus estaciones favoritas allí (puede que no se copien desde el navegador) y activa las notificaciones si están disponibles.','En este dispositivo puedes añadir Andén a la pantalla de inicio. Las notificaciones requieren iOS o iPadOS 16.4 o posterior.','Listo','Andén en tu pantalla de inicio'],
 en:['Closure alerts','Add Andén to your Home Screen so you can enable push notifications about closures.','Add Andén to your Home Screen','Tap Share in Safari. Look in the page menu or More (…) if it’s hidden.','Choose “Add to Home Screen”. If it’s missing, look in “Edit Actions”.','Turn on “Open as Web App” if shown, then tap “Add”.','Next, open Andén from its Home Screen icon. Add your favorite stations there (browser favorites may not carry over) and enable notifications if available.','You can add Andén to your Home Screen. Notifications need iOS or iPadOS 16.4 or later.','Done','Andén on your Home Screen'],
 fr:['Alertes de fermeture','Ajoutez Andén à votre écran d’accueil pour pouvoir activer les notifications de fermeture.','Ajoutez Andén à votre écran d’accueil','Dans Safari, touchez Partager. Vérifiez le menu de la page ou Plus (…) si besoin.','Choisissez « Sur l’écran d’accueil ». Si cette option manque, touchez « Modifier les actions ».','Activez « Ouvrir comme app web » si l’option apparaît, puis touchez « Ajouter ».','Ouvrez ensuite Andén depuis son icône, ajoutez-y vos stations favorites (celles du navigateur peuvent ne pas être transférées) et activez les notifications si elles sont disponibles.','Vous pouvez ajouter Andén à votre écran d’accueil. Les notifications nécessitent iOS ou iPadOS 16.4 ou ultérieur.','Terminé','Andén sur votre écran d’accueil'],
 ru:['Уведомления о закрытиях','Добавь Andén на экран «Домой», чтобы можно было включить пуши о закрытиях станций и линий.','Добавь Andén на экран «Домой»','В Safari нажми «Поделиться». Если кнопки нет, проверь меню страницы или «Ещё» (…).','Выбери «На экран “Домой”». Если пункта нет, нажми «Редактировать действия».','Если появится «Открыть как веб-приложение», включи эту опцию. Затем нажми «Добавить».','Потом открой Andén с экрана «Домой», добавь там любимые станции (избранное из браузера может не перенестись) и включи уведомления, если они доступны.','На этом устройстве можно добавить Andén на экран «Домой». Для пушей нужна iOS или iPadOS 16.4 или новее.','Готово','Andén на экране «Домой»'],
 uk:['Сповіщення про закриття','Додай Andén на початковий екран, щоб можна було ввімкнути сповіщення про закриття станцій і ліній.','Додай Andén на початковий екран','У Safari торкнися «Поширити». За потреби відкрий меню сторінки або «Ще» (…).','Вибери «На Початковий екран». Якщо цього пункту немає, торкнися «Редагувати дії».','Увімкни «Відкрити як вебпрограму», якщо бачиш такий перемикач, і торкнися «Додати».','Потім відкрий Andén з початкового екрана, додай там улюблені станції (обране з браузера може не перенестися) та ввімкни сповіщення, якщо вони доступні.','Можна додати Andén на початковий екран. Для сповіщень потрібна iOS або iPadOS 16.4 чи новіша.','Готово','Andén на початковому екрані'],
 zh:['停运提醒','将 Andén 添加到主屏幕，即可在功能可用后开启车站和线路的停运推送通知。','将 Andén 添加到主屏幕','在 Safari 中轻点“共享”。如果没有看到，请查看页面菜单或“更多”(…)。','选择“添加到主屏幕”。如果没有看到，请查看“编辑操作”。','如果看到“作为网页 App 打开”，请将其打开，然后轻点“添加”。','接下来，从主屏幕打开 Andén，在应用内添加收藏车站（浏览器的收藏可能不会同步），如支持通知功能，再开启推送通知。','你可以将 Andén 添加到主屏幕。推送通知需要 iOS 或 iPadOS 16.4 或更高版本。','完成','主屏幕上的 Andén']
};
function element(tag,cls){const node=document.createElement(tag);node.className=cls;return node;}
// The labels in the original diagrams follow Apple's localized iPhone User Guide
// (iphea86e5236). Safari chrome varies by OS generation, layout and system language.
// The surrounding instructions are complete without any of the decorative drawings.
const diagramCopy={
 "es": [
  "Compartir",
  "Añadir a pantalla de inicio",
  "Abrir como app web",
  "Añadir",
  "Ejemplos de Safari. La posición de los controles puede variar."
 ],
 "en": [
  "Share",
  "Add to Home Screen",
  "Open as Web App",
  "Add",
  "Safari examples. Controls may appear in different places."
 ],
 "ru": [
  "Поделиться",
  "На экран «Домой»",
  "Открыть как веб-приложение",
  "Добавить",
  "Примеры для Safari. Кнопки могут находиться в других местах."
 ],
 "fr": [
  "Partager",
  "Sur l’écran d’accueil",
  "Ouvrir comme app web",
  "Ajouter",
  "Exemples dans Safari. La position des commandes peut varier."
 ],
 "uk": [
  "Поширити",
  "На Початковий екран",
  "Відкрити як вебпрограму",
  "Додати",
  "Приклади для Safari. Кнопки можуть бути в інших місцях."
 ],
 "zh": [
  "共享",
  "添加到主屏幕",
  "作为网页 App 打开",
  "添加",
  "Safari 示意图，实际按钮位置可能不同。"
 ]
};
const glyphs={
 share:'M12 15V3m-4 4 4-4 4 4M7 10H4v11h16V10h-3',
 home:'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm7 4v10m-5-5h10',
 back:'m15 4-8 8 8 8',forward:'m9 4 8 8-8 8',
 tabs:'M8 7V3h13v13h-4M3 8h13v13H3Z'
};
function icon(path){
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),p=document.createElementNS(ns,'path');
 for(const [k,v] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(k,v);
 p.setAttribute('d',path);svg.append(p);return svg;
}
function illustration(i){
 const box=element('span','ios-mini ios-mini-'+i);box.setAttribute('aria-hidden','true');
 const part=(parent,cls,txt)=>{const n=element('span',cls);if(txt)n.textContent=txt;parent.append(n);return n;};
 if(i===0){
  part(box,'ios-mini-url','anden.air17.eu.org');
  const bar=part(box,'ios-mini-tools'),target=element('span','ios-mini-target');
  target.append(icon(glyphs.share));bar.append(icon(glyphs.back),icon(glyphs.forward),target,icon(glyphs.tabs));
  const tag=part(box,'ios-mini-caption');
  return {box,update:([share])=>{tag.textContent=share;}};
 }
 if(i===1){
  part(box,'ios-mini-grip');
  const row=part(box,'ios-mini-menu ios-mini-target'),name=part(row,'ios-mini-action');
  row.append(icon(glyphs.home));part(box,'ios-mini-rule');
  return {box,update:([,addHome])=>{name.textContent=addHome;}};
 }
 const bar=part(box,'ios-mini-confirm'),brand=part(bar,'ios-mini-brand','Andén');
 brand.prepend(icon(glyphs.home));
 const add=part(bar,'ios-mini-target ios-mini-add');
 const opt=part(box,'ios-mini-option'),name=part(opt,'ios-mini-webapp');part(opt,'ios-mini-switch');
 return {box,update:([,,webApp,addName])=>{name.textContent=webApp;add.textContent=addName;}};
}
export function iosInstallGuide(platform,manual,banner,confirm){
 const entry=element('div','ios-entry'),label=element('span','ios-entry-label');
 label.dataset.i18n='installApp';manual.append(label);
 banner.before(entry);entry.append(manual);
 for(const button of [manual,confirm]){
  button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls','ios-install-guide');
 }
 banner.classList.add('ios-invite');
 const blurb=element('div','ios-blurb'),headline=element('strong',''),benefit=element('p','');
 blurb.append(headline,benefit);banner.prepend(blurb);
 const dialog=element('dialog','ios-sheet');dialog.id='ios-install-guide';
 dialog.setAttribute('aria-labelledby','ios-install-title');
 const badge=element('img','ios-app-icon');badge.src='/icon-train-board-192.png';badge.alt='';badge.width=50;badge.height=50;
 const title=element('h2','');title.id='ios-install-title';title.tabIndex=-1;
 const description=element('p','ios-summary'),list=element('ol','ios-steps');
 const rows=[0,1,2].map(i=>{
  const li=element('li',''),left=element('div','ios-instruction'),num=element('span','ios-num'),txt=element('span','ios-step-text');
  num.textContent=String(i+1);num.setAttribute('aria-hidden','true');left.append(num,txt);
  const mini=illustration(i);li.append(left,mini.box);list.append(li);return {txt,mini};
 });
 const note=element('p','ios-note'),done=element('button','ios-done');done.type='button';
 const heading=element('div','ios-heading'),caption=element('p','ios-example-note');heading.append(badge,title);
 description.id='ios-install-description';dialog.setAttribute('aria-describedby',description.id);
 dialog.append(heading,description,list,caption,note,done);document.body.append(dialog);
 let origin,language='es',pushEntry=false;
 function close(){if(dialog.close)dialog.close();else {dialog.removeAttribute('open');restore();}}
 function restore(){if(origin===confirm)banner.hidden=true;(origin?.isConnected && origin.getClientRects().length?origin:manual).focus({preventScroll:true});}
 dialog.addEventListener('close',restore);
 // Safari before 15.4 has no native <dialog>. Keep the old-iOS guide keyboard usable.
 if(!dialog.showModal){
  dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');
  dialog.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();close();}else if(e.key==='Tab'){e.preventDefault();done.focus();}});
 }
 done.addEventListener('click',close);
 dialog.addEventListener('click',e=>{if(e.target!==dialog)return;const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();});
 function localize(lang){language=lang;const [h,b,t,s1,s2,s3,n,l,d,legacyHead]=copy[lang]??copy.es;
  const supported=platform.pushSupport==='supported',unsupported=platform.pushSupport==='unsupported';
  headline.textContent=supported?h:legacyHead;benefit.textContent=supported?b:l;description.textContent=pushEntry?iosPushExplanation(platform,lang):benefit.textContent;title.textContent=t;
  const art=diagramCopy[lang]??diagramCopy.es;
  [s1,s2,s3].forEach((text,i)=>{rows[i].txt.textContent=text;rows[i].mini.update(art);});caption.textContent=art[4];note.textContent=unsupported?'':n;note.hidden=unsupported;done.textContent=d;
 }
 return {localize,close(){if(dialog.open)close();},open(from,{push=false}={}){if(dialog.open)return;origin=from;pushEntry=push;localize(language);if(dialog.showModal)dialog.showModal();else dialog.setAttribute('open','');title.focus();}};
}
