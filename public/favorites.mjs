import {iosPushExplanation} from './install-ios.mjs?v=95';
import {applyLineColor} from './line-colors.mjs?v=47';

export const FAVORITES_KEY='anden-favorites-v1';
const PUSH_KEY='anden-push-v1';
export const HOUR=3600000, WEEK=7*24*HOUR, VIEW_MS=10000;
export const emptyFavorites=()=>({stations:{},lines:{},removed:{},views:{}});
export const stationKey=(network,id)=>network+':'+String(id);
export function lineFamily(network,line){
 const code=String(line??'').trim().toUpperCase();
 if(network==='renfe')return /^(C\d+)[AB]?$/.exec(code)?.[1]??null;
 return /^(?:\d+|R|ML[123])$/.test(code)?code:null;
}
export function lineFamilies(network,lines){
 return [...new Set((Array.isArray(lines)?lines:[]).map(line=>lineFamily(network,line)).filter(Boolean))];
}
export function lineCodes(network,lines){
 const codes=[...new Set((Array.isArray(lines)?lines:[]).map(line=>String(line).trim().toUpperCase()).filter(line=>lineFamily(network,line)))];
 if(network!=='renfe')return codes;
 return codes.filter(line=>!codes.some(other=>other!==line&&lineFamily(network,other)===line&&other!==lineFamily(network,other)))
  .map(line=>line.replace(/([AB])$/,letter=>letter.toLowerCase()));
}
const stationRecord=(network,station,auto=false)=>({network,id:String(station.id),name:station.name,
 lines:lineCodes(network,station.lines),enabled:true,auto});
export function addFavorite(state,network,station,auto=false){
 const key=stationKey(network,station.id);
 if(state.stations[key])return false;
 if(auto&&state.removed[key])return false;
 state.stations[key]=stationRecord(network,station,auto);
 delete state.removed[key];delete state.views[key];
 return true;
}
export function removeFavorite(state,key){
 if(!state.stations[key])return;
 delete state.stations[key];delete state.views[key];state.removed[key]=true;
}
// Only reconcile the network covered by a successful complete catalog response.
// This must never run on an empty/error response or a cached fallback.
export function reconcileCatalog(state,network,stations){
 if(!Array.isArray(stations)||!stations.length||stations.some(s=>!s||!/^\d+$/.test(String(s.id))||typeof s.name!=='string'||!Array.isArray(s.lines)))return false;
 const byId=new Map(stations.map(station=>[String(station.id),station]));
 let changed=false;
 for(const [key,fav] of Object.entries(state.stations)){
  if(fav.network!==network)continue;
  const station=byId.get(fav.id);
  if(!station){delete state.stations[key];delete state.views[key];changed=true;continue;}
  const lines=lineCodes(network,station.lines);
  if(fav.name!==station.name||JSON.stringify(fav.lines)!==JSON.stringify(lines)){
   fav.name=station.name;fav.lines=lines;changed=true;
  }
 }
 return changed;
}
export function pruneViews(state,now=Date.now()){
 for(const [key,visits] of Object.entries(state.views)){
  const current=visits.filter(time=>Number.isFinite(time)&&time>=now-WEEK&&time<=now).sort((a,b)=>a-b);
  if(current.length)state.views[key]=current;else delete state.views[key];
 }
}
export function recordView(state,network,station,now=Date.now()){
 pruneViews(state,now);
 const key=stationKey(network,station.id),lines=lineFamilies(network,station.lines);
 if(state.stations[key]||state.removed[key]||lines.length===0||lines.length>=4)return false;
 const visits=state.views[key]??[];
 if(visits.length&&now-visits[visits.length-1]<HOUR)return false;
 visits.push(now);state.views[key]=visits;
 return visits.length>=4&&addFavorite(state,network,station,true);
}
export function derivedLines(state){
 const lines=new Map();
 for(const station of Object.values(state.stations)){
  for(const line of station.lines){
   const key=stationKey(station.network,line);
   lines.set(key,{key,network:station.network,line});
  }
 }
 // A parent subscription matches both branches on the server. If another
 // favorite exposes branches, replace the parent with both known branch
 // watches, so muting a branch cannot be bypassed by the parent. Retain the
 // split when that other station disappears if a branch preference exists.
 for(const family of ['C4','C8']){
  const parent=stationKey('renfe',family),branches=['a','b'].map(suffix=>family+suffix);
  if(!lines.has(parent))continue;
  const branchKeys=branches.map(line=>stationKey('renfe',line));
  if(!branchKeys.some(key=>lines.has(key)||Object.hasOwn(state.lines,key)))continue;
  lines.delete(parent);
  branches.forEach((line,i)=>lines.set(branchKeys[i],{key:branchKeys[i],network:'renfe',line}));
 }
 return [...lines.values()].map(item=>{
  const family=stationKey(item.network,lineFamily(item.network,item.line));
  return {...item,enabled:(state.lines[item.key]??state.lines[family])!==false};
 }).sort((a,b)=>a.network.localeCompare(b.network)||a.line.localeCompare(b.line,undefined,{numeric:true}));
}
export const watches=state=>({
 stations:Object.entries(state.stations).filter(([,station])=>station.enabled!==false).map(([key])=>key).sort(),
 lines:derivedLines(state).filter(line=>line.enabled).map(line=>line.key).sort(),
});
function read(key,fallback){
 try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}
}
function save(key,value){localStorage.setItem(key,JSON.stringify(value));}
function state(){
 const stored=read(FAVORITES_KEY,{}),result=emptyFavorites();
 const entries=value=>value&&typeof value==='object'&&!Array.isArray(value)?Object.entries(value):[];
 const validStationKey=key=>/^(?:metro|renfe):\d+$/.test(key);
 for(const [key,value] of entries(stored?.stations)){
  if(!validStationKey(key)||!value||typeof value.name!=='string')continue;
  const [network,id]=key.split(':');
  result.stations[key]={network,id,name:value.name,lines:lineCodes(network,value.lines),enabled:value.enabled!==false,auto:value.auto===true};
 }
 for(const [key,value] of entries(stored?.lines))if(/^(?:metro|renfe):[A-Za-z0-9]+$/.test(key)&&typeof value==='boolean')result.lines[key]=value;
 for(const [key,value] of entries(stored?.removed))if(validStationKey(key)&&value===true)result.removed[key]=true;
 for(const [key,value] of entries(stored?.views))if(validStationKey(key)&&Array.isArray(value))result.views[key]=value.filter(Number.isFinite);
 return result;
}
const copy={
 es:['Favoritos','Añadir estación actual','Estaciones','Líneas','Notificaciones push','Activar notificaciones push','Desactivar notificaciones push','No hay estaciones favoritas. Elige una estación y añádela aquí.','Las estaciones que consultas habitualmente se añaden automáticamente.','Avisos de cierres en tus estaciones y cortes en las líneas favoritas. Los previstos, el mismo día.','Quitar','Avisos','Añadida automáticamente','Este navegador no admite notificaciones push.','Permiso bloqueado. Habilita las notificaciones en los ajustes del navegador.','Sin conexión con el servicio de notificaciones. Inténtalo de nuevo.','Notificaciones activadas en este dispositivo.','El servicio de notificaciones aún no está configurado.','Reintentar sincronización','Cerrar','Añadida a favoritos:','Los avisos de línea son independientes de los de estación.','No hay líneas favoritas.','Quitar estación de favoritos'],
 en:['Favorites','Add current station','Stations','Lines','Push notifications','Activate push notifications','Turn off push notifications','No favorite stations. Choose a station and add it here.','Stations you check regularly are added automatically.','Closure alerts for your stations and disruptions on favorite lines. Planned closures: on the day.','Remove','Alerts','Automatically added','This browser does not support push notifications.','Permission blocked. Enable notifications in browser settings.','Could not connect to the notification service. Try again.','Notifications active on this device.','The notification service is not configured yet.','Retry syncing','Close','Added to favorites:','Line alerts are independent of station alerts.','No favorite lines.','Remove favorite station'],
 ru:['Избранное','Добавить текущую станцию','Станции','Линии','Push-уведомления','Активировать push-уведомления','Отключить push-уведомления','Нет избранных станций. Выберите станцию и добавьте её сюда.','Станции, которые вы регулярно смотрите, добавляются автоматически.','Уведомления о закрытии станций и перекрытиях на избранных линиях. О плановых — в день закрытия.','Удалить','Уведомления','Добавлена автоматически','Этот браузер не поддерживает push-уведомления.','Разрешение заблокировано. Разрешите уведомления в настройках браузера.','Нет связи с сервисом уведомлений. Попробуйте снова.','Уведомления активны на этом устройстве.','Сервис уведомлений пока не настроен.','Повторить синхронизацию','Закрыть','Добавлена в избранное:','Уведомления о линиях независимы от уведомлений о станциях.','Нет избранных линий.','Удалить станцию из избранного'],
 fr:['Favoris','Ajouter la gare actuelle','Stations','Lignes','Notifications push','Activer les notifications push','Désactiver les notifications push','Aucune station favorite. Choisissez une station et ajoutez-la ici.','Les stations consultées régulièrement sont ajoutées automatiquement.','Alertes de fermeture de vos stations et de coupure des lignes favorites, le jour prévu.','Retirer','Alertes','Ajoutée automatiquement','Ce navigateur ne prend pas en charge les notifications push.','Autorisation bloquée. Activez les notifications dans les paramètres du navigateur.','Connexion au service impossible. Réessayez.','Notifications actives sur cet appareil.','Le service de notifications n’est pas encore configuré.','Réessayer la synchronisation','Fermer','Ajoutée aux favoris :','Les alertes de ligne sont indépendantes de celles des stations.','Aucune ligne favorite.','Retirer la station favorite'],
 uk:['Обране','Додати поточну станцію','Станції','Лінії','Push-сповіщення','Активувати push-сповіщення','Вимкнути push-сповіщення','Немає обраних станцій. Виберіть станцію та додайте її сюди.','Станції, які ви регулярно переглядаєте, додаються автоматично.','Сповіщення про закриття станцій і ліній. Про заплановані закриття — у день закриття.','Видалити','Сповіщення','Додано автоматично','Цей браузер не підтримує push-сповіщення.','Дозвіл заблоковано. Дозвольте сповіщення в налаштуваннях браузера.','Немає зв’язку зі службою сповіщень. Спробуйте ще раз.','Сповіщення активні на цьому пристрої.','Службу сповіщень ще не налаштовано.','Повторити синхронізацію','Закрити','Додано до обраного:','Сповіщення про лінії та станції незалежні.','Немає обраних ліній.','Видалити станцію з обраного'],
 zh:['收藏','添加当前车站','车站','线路','推送通知','启用推送通知','关闭推送通知','暂无收藏车站。请选择车站并在此添加。','经常查看的车站会自动加入收藏。','收藏车站关闭或收藏线路中断时发送通知。计划停运将在当天通知。','移除','通知','自动添加','此处无法使用推送通知。iPhone 或 iPad 请将 Andén 添加至主屏幕。','通知权限被阻止。请在浏览器设置中允许通知。','无法连接通知服务。请重试。','此设备已启用通知。','通知服务尚未配置。','重试同步','关闭','已加入收藏：','线路通知与车站通知互相独立。','暂无收藏线路。','移除收藏车站'],
};
const KEYS='title add stations lines push activate deactivate empty auto note remove alerts added unsupported denied failed active unconfigured retry close toast independent emptyLines removeLabel'.split(' ');
const layoutCopy={
 es:{settings:'Avisos y líneas',choose:'Elige una estación para ver sus trenes.',empty:'No hay estaciones favoritas. Pulsa la estrella junto a la estación actual para añadirla.',pushOff:'Desactivadas. Configúralas en Avisos y líneas.'},
 en:{settings:'Alerts and lines',choose:'Choose a station to see its trains.',empty:'No favorite stations. Tap the star beside your current station to add it.',pushOff:'Off. Configure them in Alerts and lines.'},
 ru:{settings:'Уведомления и линии',choose:'Выберите станцию, чтобы увидеть поезда.',empty:'Нет избранных станций. Нажмите звёздочку рядом с текущей станцией, чтобы добавить её.',pushOff:'Отключены. Настройте их во вкладке «Уведомления и линии».'},
 fr:{settings:'Alertes et lignes',choose:'Choisissez une station pour voir ses trains.',empty:'Aucune station favorite. Touchez l’étoile près de la station actuelle pour l’ajouter.',pushOff:'Désactivées. Configurez-les dans Alertes et lignes.'},
 uk:{settings:'Сповіщення й лінії',choose:'Виберіть станцію, щоб побачити поїзди.',empty:'Немає обраних станцій. Натисніть зірочку біля поточної станції, щоб додати її.',pushOff:'Вимкнено. Налаштуйте їх у вкладці «Сповіщення й лінії».'},
 zh:{settings:'通知与线路',choose:'选择车站以查看列车。',empty:'暂无收藏车站。点击当前车站旁的星标即可收藏。',pushOff:'已关闭。在通知与线路中进行设置。'},
};
const words=lang=>({...Object.fromEntries(KEYS.map((key,i)=>[key,(copy[lang]??copy.en)[i]])),...(layoutCopy[lang]??layoutCopy.en)});
const element=(tag,cls,text)=>{const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=text;return node;};
const labelOfNetwork=network=>network==='renfe'?'Cercanías':'Metro';
const supported=()=>typeof Notification!=='undefined'&&'serviceWorker'in navigator&&'PushManager'in window&&!!window.crypto?.getRandomValues;
const permission=()=>typeof Notification==='undefined'?'unsupported':Notification.permission;
const b64bytes=text=>Uint8Array.from(atob(text.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(text.length/4)*4,'=')),char=>char.charCodeAt(0));
const newToken=()=>btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
async function request(method,path,body){
 const response=await fetch(path,{method,cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(15000),...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
 if(!response.ok)throw Error('Push HTTP '+response.status);
 return response.json();
}
async function readyRegistration(){
 const registration=await navigator.serviceWorker.getRegistration();
 if(registration?.active)return registration;
 let timer;
 try{return await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Service worker not ready')),8000);})]);}
 finally{clearTimeout(timer);}
}
export function initFavorites({network,selected,language,select,ios=null,isHomeScreen=()=>false,openPushInstallGuide=null}){
 const button=document.getElementById('favorites-button'),stationToggle=document.getElementById('favorite-toggle');
 const dialog=document.getElementById('favorites-dialog');
 const title=dialog.querySelector('h2'),content=dialog.querySelector('.favorites-content'),toast=document.getElementById('favorites-status');
 const close=dialog.querySelector('.close'),tabList=dialog.querySelector('.favorites-tabs');
 const tabs={stations:document.getElementById('favorites-stations-tab'),alerts:document.getElementById('favorites-alerts-tab')};
 const panels={stations:document.getElementById('favorites-stations-panel'),alerts:document.getElementById('favorites-alerts-panel')};
 let activeTab='stations',config=null,loadingConfig=false,operation=false,error=false,queue=Promise.resolve(),timer=null,toastTimer=null;
 let local=state();
 const visitsBefore=JSON.stringify(local.views);pruneViews(local);
 if(JSON.stringify(local.views)!==visitsBefore){try{save(FAVORITES_KEY,local);}catch{}}
 const t=()=>words(language());
 const iosBrowser=()=>!!ios&&!isHomeScreen();
 const canPush=()=>!iosBrowser()&&ios?.pushSupport!=='unsupported'&&supported();
 const statusText=(key,copy)=>key==='iosInstall'||key==='oldIos'?iosPushExplanation(ios,language()):copy[key];
 function current(){local=state();return local;}
 function update(change){
  const next=current();change(next);try{save(FAVORITES_KEY,next);}catch{error=true;render();return false;}
  local=next;render();return true;
 }
 function status(key){
  const p=read(PUSH_KEY,null);
  if(ios?.pushSupport==='unsupported')return 'oldIos';
  if(iosBrowser())return 'iosInstall';
  if(!canPush())return 'unsupported';
  if(permission()==='denied')return 'denied';
  if(error)return 'failed';
  if(config?.enabled===false)return 'unconfigured';
  if(p?.active&&permission()==='granted')return 'active';
  return key;
 }
 function announce(station){
  toast.textContent=t().toast+' '+station.name;toast.hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>{toast.hidden=true;},5000);
 }
 function changeWatch(change){if(update(change))sync();}
 function rowButton(text,action,cls='favorites-secondary'){
  const node=element('button',cls,text);node.type='button';node.addEventListener('click',action);return node;
 }
 function toggle(name,enabled,action){
  const label=element('label','favorites-toggle');const input=element('input');input.type='checkbox';input.checked=enabled;
  input.setAttribute('aria-label',t().alerts+': '+name);input.addEventListener('change',()=>action(input.checked));
  label.append(input,element('span','',t().alerts));return label;
 }
 function starIcon(){
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
  for(const [key,value] of Object.entries({width:'19',height:'19',viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false'}))svg.setAttribute(key,value);
  path.setAttribute('d','m12 3 2.8 5.7 6.3.9-4.5 4.4 1.1 6.2-5.7-3-5.7 3 1.1-6.2L2.9 9.6l6.3-.9Z');
  svg.append(path);return svg;
 }
 function stationMeta(fav,copy){
  const meta=element('span','favorites-meta');
  for(const line of fav.lines){const badge=element('span','line-badge',line);applyLineColor(badge,line);meta.append(badge);}
  meta.append(element('small','',labelOfNetwork(fav.network)+(fav.auto?' · '+copy.added:'')));
  return meta;
 }
 function chooseTab(tab,focus=false){
  activeTab=tab;
  for(const key of Object.keys(tabs)){
   tabs[key].setAttribute('aria-selected',String(key===tab));
   tabs[key].tabIndex=key===tab?0:-1;
   panels[key].hidden=key!==tab;
  }
  content.scrollTop=0;
  if(focus)tabs[tab].focus({preventScroll:true});
 }
 function render(){
  const s=current(),copy=t(),station=selected(),key=stationKey(network,station.id),active=!!s.stations[key];
  // The global list button is never a toggle, even when the current station
  // appears in the list. Keep the separate station star in sync across tabs.
  button.setAttribute('aria-label',copy.title);button.title=copy.title;
  stationToggle.setAttribute('aria-pressed',String(active));
  const action=(active?copy.removeLabel:copy.add)+': '+station.name;
  stationToggle.setAttribute('aria-label',action);stationToggle.title=action;
  title.textContent=copy.title;close.setAttribute('aria-label',copy.close);tabList.setAttribute('aria-label',copy.title);
  if(!dialog.open)return;
  // Preserve the active tab, scroll and focused control on asynchronous status
  // changes or alert edits. Fall back to the tab if a focused row was removed.
  const focusKey=document.activeElement?.dataset.favoriteFocus,scrollTop=content.scrollTop;
  const items=Object.entries(s.stations).sort(([,a],[,b])=>a.network.localeCompare(b.network)||a.name.localeCompare(b.name,undefined,{sensitivity:'base'}));
  tabs.stations.textContent=copy.stations+' · '+items.length;tabs.alerts.textContent=copy.settings;
  const quick=document.createDocumentFragment(),stationSection=element('section','favorites-section');
  stationSection.append(element('p','favorites-note',items.length?copy.choose:copy.empty));
  for(const [id,fav] of items){
   const row=element('div','favorites-row'+(id===key?' is-current':''));let name;
   if(fav.network===network){
    name=rowButton('',()=>{dialog.close();select(fav);},'favorites-station');
   }else{
    name=element('a','favorites-station');name.href=(fav.network==='renfe'?'/renfe/':'/')+'?station='+encodeURIComponent(fav.id);
   }
   name.setAttribute('aria-label',fav.name);if(id===key)name.setAttribute('aria-current','true');
   name.append(element('span','favorites-name',fav.name),stationMeta(fav,copy));
   name.dataset.favoriteFocus='open:'+id;
   const remove=rowButton('',()=>changeWatch(s=>removeFavorite(s,id)),'favorites-remove');
   remove.append(starIcon());remove.title=copy.removeLabel;remove.setAttribute('aria-label',copy.removeLabel+': '+fav.name);remove.dataset.favoriteFocus='remove:'+id;
   row.append(name,remove);stationSection.append(row);
  }
  quick.append(stationSection,element('p','favorites-note favorites-auto',copy.auto));
  const summary=element('section','favorites-section favorites-summary');
  summary.append(element('h3','',copy.push),element('p','favorites-note',statusText(status(),copy)??copy.pushOff));
  quick.append(summary);panels.stations.replaceChildren(quick);

  // Editing notification subscriptions is separate from quick navigation.
  const settings=document.createDocumentFragment(),push=element('section','favorites-section favorites-push');
  push.append(element('h3','',copy.push),element('p','favorites-note',copy.note));
  const p=read(PUSH_KEY,null),keyStatus=status();
  if(keyStatus)push.append(element('p','favorites-note',statusText(keyStatus,copy)));
  const guide=iosBrowser()&&!!openPushInstallGuide;
  const activating=guide||!p?.active;
  const openGuide=()=>{dialog.close();openPushInstallGuide(button);};
  const activate=rowButton(activating?copy.activate:copy.deactivate,guide?openGuide:activating?activatePush:deactivatePush,'favorites-primary');
  if(guide){activate.setAttribute('aria-haspopup','dialog');activate.setAttribute('aria-controls','ios-install-guide');}
  activate.dataset.favoriteFocus='push';
  activate.disabled=!guide&&(operation||p?.pendingDelete||(activating&&(!canPush()||permission()==='denied'||!config?.enabled)));
  push.append(activate);
  if(error){
   const retry=rowButton(copy.retry,()=>{error=false;fetchConfig();if(p?.active||p?.pendingDelete)sync();},'favorites-secondary');retry.dataset.favoriteFocus='retry';push.append(retry);
  }
  settings.append(push);
  const stationAlerts=element('section','favorites-section');stationAlerts.append(element('h3','',copy.stations));
  if(!items.length)stationAlerts.append(element('p','favorites-note',copy.empty));
  for(const [id,fav] of items){
   const row=element('div','favorites-row'),info=element('div','favorites-info');
   info.append(element('span','favorites-name',fav.name),stationMeta(fav,copy));
   const alert=toggle(fav.name+' · '+labelOfNetwork(fav.network),fav.enabled!==false,value=>changeWatch(s=>{if(s.stations[id])s.stations[id].enabled=value;}));
   alert.firstChild.dataset.favoriteFocus='station:'+id;
   row.append(info,alert);stationAlerts.append(row);
  }
  settings.append(stationAlerts);
  const lineSection=element('section','favorites-section');lineSection.append(element('h3','',copy.lines),element('p','favorites-note',copy.independent));
  const lines=derivedLines(s);if(!lines.length)lineSection.append(element('p','favorites-note',copy.emptyLines));
  for(const {key,line,network:name,enabled} of lines){
   const row=element('div','favorites-row'),info=element('div','favorites-line'),badge=element('span','line-badge',line);
   applyLineColor(badge,line);info.append(badge,element('small','',labelOfNetwork(name)));
   const alert=toggle(labelOfNetwork(name)+' '+line,enabled,value=>changeWatch(s=>{s.lines[key]=value;}));
   alert.firstChild.dataset.favoriteFocus='line:'+key;row.append(info,alert);lineSection.append(row);
  }
  settings.append(lineSection);panels.alerts.replaceChildren(settings);
  if(focusKey){
   const target=Array.from(panels[activeTab].querySelectorAll('[data-favorite-focus]')).find(el=>el.dataset.favoriteFocus===focusKey);
   (target??tabs[activeTab]).focus({preventScroll:true});
  }
  content.scrollTop=scrollTop;
 }
 async function fetchConfig(){
  if(loadingConfig||!canPush())return;
  loadingConfig=true;
  try{config=await request('GET','/api/push/config');if(!config?.enabled||typeof config.publicKey!=='string')config={enabled:false};}
  catch{config=null;error=true;}
  finally{loadingConfig=false;render();}
 }
 async function activatePush(){
  if(operation||!config?.enabled||!canPush())return;
  operation=true;error=false;render();
  try{
   // Request on the user's actual CTA click, before any asynchronous work.
   if(permission()!=='granted'&&await Notification.requestPermission()!=='granted')return;
   const registration=await readyRegistration();
   const existing=await registration.pushManager.getSubscription();
   const previous=read(PUSH_KEY,null);
   // No saved ownership token: make a fresh subscription rather than trying
   // to claim a subscription possibly owned by another installation.
   if(existing&&(!previous?.token||existing.endpoint!==previous.endpoint))await existing.unsubscribe();
   const subscription=await registration.pushManager.getSubscription()??await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64bytes(config.publicKey)});
   const token=previous?.endpoint===subscription.endpoint&&previous?.token?previous.token:newToken();
   save(PUSH_KEY,{active:true,endpoint:subscription.endpoint,token});
   await sync();
  }catch{error=true;}
  finally{operation=false;render();}
 }
 async function deactivatePush(){
  if(operation)return;
  operation=true;error=false;render();
  try{
   const p=read(PUSH_KEY,null);
   if(p){
    // Persist intent before waiting for a queued preference update. A later
    // sync will never re-enable this subscription.
    save(PUSH_KEY,{...p,active:false,pendingDelete:true});
    await sync();
   }
  }catch{error=true;}
  finally{operation=false;render();}
 }
 function sync(){
  queue=queue.catch(()=>{}).then(async()=>{
   if(iosBrowser()||ios?.pushSupport==='unsupported')return;
   const p=read(PUSH_KEY,null);if(!p?.active&&!p?.pendingDelete)return;
   try{
    if(p.pendingDelete){
     const registration=await readyRegistration();
     const subscription=await registration.pushManager.getSubscription();
     // Stop browser delivery even if the DELETE request cannot reach the server.
     if(subscription?.endpoint===p.endpoint)await subscription.unsubscribe();
     await request('DELETE','/api/push/subscriptions',{endpoint:p.endpoint,token:p.token});
     const latest=read(PUSH_KEY,null);
     if(latest?.endpoint===p.endpoint&&latest.pendingDelete)save(PUSH_KEY,null);
    }else{
     if(permission()!=='granted')throw Error('Permission not granted');
     const registration=await readyRegistration(),subscription=await registration.pushManager.getSubscription();
     if(!subscription||subscription.endpoint!==p.endpoint)throw Error('Subscription changed');
     await request('POST','/api/push/subscriptions',{subscription:subscription.toJSON(),token:p.token,...watches(current()),language:language()});
    }
    error=false;
   }catch{error=true;}
   finally{render();}
  });
  return queue;
 }
 stationToggle.addEventListener('click',()=>{
  const station=selected(),key=stationKey(network,station.id);cancelView();
  if(update(s=>{
   if(s.stations[key]){removeFavorite(s,key);toast.hidden=true;}
   else addFavorite(s,network,station);
  }))sync();
 });
 for(const [key,tab] of Object.entries(tabs)){
  tab.addEventListener('click',()=>chooseTab(key,true));
  tab.addEventListener('keydown',event=>{
   if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
   event.preventDefault();
   chooseTab(event.key==='Home'?'stations':event.key==='End'?'alerts':key==='stations'?'alerts':'stations',true);
  });
 }
 button.addEventListener('click',()=>{cancelView();chooseTab('stations');dialog.showModal();render();fetchConfig();if(read(PUSH_KEY,null)?.pendingDelete)sync();});
 close.addEventListener('click',()=>dialog.close());
 dialog.addEventListener('click',event=>{if(event.target===dialog){const rect=dialog.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)dialog.close();}});
 window.addEventListener('storage',event=>{if(event.key===FAVORITES_KEY){render();sync();}else if(event.key===PUSH_KEY)render();});
 window.addEventListener('online',()=>{sync();if(dialog.open)fetchConfig();});
 function cancelView(){clearTimeout(timer);timer=null;}
 document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelView();});
 // Any opened modal obscures the station board; do not score that view.
 const observer=new MutationObserver(records=>{if(records.some(r=>r.type==='attributes'&&r.target.matches('dialog[open]')))cancelView();});
 observer.observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});
 function startView(){
  cancelView();const station=selected(),key=stationKey(network,station.id);
  if(document.hidden||document.querySelector('dialog[open]')||current().stations[key]||current().removed[key])return;
  timer=setTimeout(()=>{
   timer=null;if(document.hidden||document.querySelector('dialog[open]')||stationKey(network,selected().id)!==key)return;
   let added=false;if(update(s=>{added=recordView(s,network,selected());})&&added){announce(station);sync();}
  },VIEW_MS);
 }
 function catalog(stations){
  const s=current();
  if(reconcileCatalog(s,network,stations)){try{save(FAVORITES_KEY,s);sync();}catch{error=true;}}
  render();
 }
 render();if(read(PUSH_KEY,null)?.active||read(PUSH_KEY,null)?.pendingDelete)sync();
 return {render,startView,cancelView,catalog,sync};
}
