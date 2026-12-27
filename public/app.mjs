import {refreshLock,refreshDeadline,refreshFetch} from './refresh-lock.mjs?v=113';
import {localizeMetadata} from './search-copy.mjs';
import {boardPath,seoLocale,localizeSiteInfo} from './seo-locale.mjs';
import {iosPlatform,iosInstallGuide} from './install-ios.mjs?v=96';
import {wideRoute,attachSheet,removeSheet,positionRoute,routePosition} from './wide-route.mjs?v=91';
import {routeView,metroRoute,loadMetroDiagram} from './routes.mjs?v=111';
import {filterStations,isStale,isLikelyMetroClosed,waitParts,waitValue,timeLabel as baseTimeLabel,forecastAsOf} from './utils.mjs?v=75';
import {assessPosition} from './location-utils.mjs?v=42';
import {chooseLanguage} from './i18n.mjs?v=41';
import {translateNetwork} from './renfe-i18n.mjs?v=72';
import {isRenfeSourceStale,departureClock} from './renfe-utils.mjs?v=87';
import {filterBoard,renfeBoardPage} from './board-filters.mjs?v=88';
import {fares,markZone} from './fare-zones.mjs?v=66';
import {initSubscriptions} from './subscriptions.mjs?v=99';
const network=document.documentElement.dataset.network==='renfe'?'renfe':'metro';
if(network==='metro'&&['/','/metro'].includes(location.pathname))history.replaceState(history.state,'','/metro/'+location.search+location.hash);
const fare=fares(network);
const tagged=(node,id,name)=>markZone(node,fare(id,name),lang);
const renfe=network==='renfe';
const storagePrefix=renfe?'anden-renfe':'anden';
const apiPrefix=renfe?'/api/renfe':'/api';
const defaultStation=renfe?{id:'35702',name:'Doce de Octubre',lines:['C5']}:{id:'410',name:'Almendrales',lines:['3']};
const visibleArrivals=arrivals=>filterBoard(arrivals,network,selectedLines,Date.now(),current?.fetchedAt);
const expiredMetroBoard=data=>!renfe&&!!data?.arrivals?.length&&!filterBoard(data.arrivals,network,null,Date.now(),data.fetchedAt).length;
import {applyLineColor,loadColors} from './line-colors.mjs?v=47';
const browserLanguages=()=>navigator.languages?.length?navigator.languages:[navigator.language];
let languagePreference='auto';
const searchLocale=seoLocale(document.documentElement.dataset.seoLanguage);
let shareMessage=null;
let installGuide=null,openPushInstallGuide=null;
const ios=iosPlatform(navigator);
const standalone=matchMedia('(display-mode: standalone), (display-mode: window-controls-overlay)');
const isHomeScreen=()=>standalone.matches||navigator.standalone===true;
const installButton=document.getElementById('install-app');
if(installButton){
 let offer=null,installed=false;
 const unavailable=()=>installed||isHomeScreen();
 const invitation=document.getElementById('install-return');
 const confirm=document.getElementById('install-confirm');
 if(ios && invitation && confirm && !unavailable())installGuide=iosInstallGuide(ios,installButton,invitation,confirm);
 const firstKey='anden-first-visit',shownKey='anden-install-invited';
 if(installGuide)openPushInstallGuide=from=>{
  if(isHomeScreen())return;
  try{localStorage.setItem(shownKey,'1');}catch{}
  invitation.hidden=true;
  installGuide.open(from,{push:true});
 };
 // Freeze eligibility on entry: a long-running first visit is not a return.
 let eligible=false;
 function enter(){
  if(unavailable())return;
  try{
   if(localStorage.getItem(shownKey))return;
   const saved=Number(localStorage.getItem(firstKey)),now=Date.now();
   let first=Number.isFinite(saved)&&saved>0&&saved<=now?saved:now;
   // Before visit tracking, the oldest saved board fetch is evidence of prior use.
   // Read both networks before refresh can overwrite the current station's snapshot.
   if(now-first<3600000){
    for(let i=0;i<localStorage.length;i++){
     const key=localStorage.key(i);
     if(!/^anden-(?:renfe-)?snapshot-\d+$/.test(key))continue;
     try{
      const fetched=JSON.parse(localStorage.getItem(key))?.fetchedAt;
      const time=typeof fetched==='string'?Date.parse(fetched):NaN;
      if(time>0&&time<first)first=time;
     }catch{/* Ignore a damaged snapshot without skipping the rest. */}
    }
   }
   if(first!==saved)localStorage.setItem(firstKey,String(first));
   eligible=now-first>=3600000;
  }catch{/* Blocked storage: keep only the manual button. */}
 }
 function invite(){
  if(!eligible||!invitation||(!offer&&!installGuide)||unavailable()||document.hidden)return;
  try{
   if(localStorage.getItem(shownKey))return;
   localStorage.setItem(shownKey,'1');
   invitation.hidden=false;
  }catch{/* Do not repeat an invitation we cannot remember. */}
 }
 function hideInstall(){installGuide?.close();offer=null;installButton.hidden=true;if(invitation)invitation.hidden=true;}
 enter();
 if(installGuide&&!unavailable()){installButton.hidden=false;invite();}
 window.addEventListener('pageshow',()=>{if(unavailable())hideInstall();});
 let awaySince=null;
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden){awaySince=Date.now();return;}
  if(awaySince!==null&&Date.now()-awaySince>=300000)enter();
  awaySince=null;invite();
 });
 document.getElementById('install-dismiss')?.addEventListener('click',()=>{invitation.hidden=true;if(installGuide)installButton.focus({preventScroll:true});});
 window.addEventListener('beforeinstallprompt',event=>{
  if(unavailable()||typeof event.prompt!=='function')return;
  event.preventDefault();offer=event;installButton.hidden=false;invite();
 });
 window.addEventListener('appinstalled',()=>{installed=true;hideInstall();});
 standalone.addEventListener?.('change',()=>{if(unavailable())hideInstall();});
 async function requestInstall(event){
  if(unavailable())return;
  if(!offer && installGuide){
   try{localStorage.setItem(shownKey,'1');}catch{}
   installGuide.open(event.currentTarget);
   return;
  }
  const pending=offer;hideInstall();
  if(!pending||unavailable())return;
  try{localStorage.setItem(shownKey,'1');}catch{}
  try{await pending.prompt();}catch{/* Only a new browser offer can be retried. */}
 }
 installButton.addEventListener('click',requestInstall);
 document.getElementById('install-confirm')?.addEventListener('click',requestInstall);
}
try{const saved=JSON.parse(localStorage.getItem('anden-language'));if(['es','en','fr','uk','ru','zh'].includes(saved))languagePreference=saved;}catch{}
if(searchLocale)languagePreference=searchLocale;
let lang=languagePreference==='auto'?chooseLanguage(browserLanguages()):languagePreference;
const t=(key,values)=>translateNetwork(lang,key,values,network);
const timeLabel=minutes=>baseTimeLabel(minutes,lang);
const $=id=>document.getElementById(id);
function localizeStatic(){
document.documentElement.lang=lang;
localizeMetadata(document,network,lang);localizeSiteInfo(lang,network);
installGuide?.localize(lang);
for(const node of document.querySelectorAll('[data-i18n]'))node.textContent=t(node.dataset.i18n);
for(const node of document.querySelectorAll('[data-i18n-label]'))node.setAttribute('aria-label',t(node.dataset.i18nLabel));
for(const node of document.querySelectorAll('[data-i18n-title]'))node.title=t(node.dataset.i18nTitle);
for(const node of document.querySelectorAll('[data-i18n-placeholder]'))node.placeholder=t(node.dataset.i18nPlaceholder);
$('language-select').value=languagePreference;
if(shareMessage)$('share-status').textContent=t(shareMessage);
}
localizeStatic();

const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}};
const save=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value));}catch{}};
let selected=read(`${storagePrefix}-station`,defaultStation);
if(!selected||!/^\d+$/.test(String(selected.id))||!selected.name)selected=defaultStation;
function readLineFilters(){
 const value=read(`${storagePrefix}-line-filters-${selected.id}`,null);
 return Array.isArray(value)?value.filter(line=>typeof line==='string'):null;
}
let selectedLines=readLineFilters();
let directionsExpanded=false;
let stations=[],busy=false,current=null,loadError=null,pendingStation=null,selectionRevision=0;
let refreshSigner=null;
function setRefreshSigner(sign){refreshSigner=sign;refreshControl.setBypass(!!sign);}
const refreshControl=refreshLock($('refresh'),{onBusy:pending=>{
 const label=t(pending?'refreshing':'refresh');
 $('refresh').title=label;$('refresh').setAttribute('aria-label',label);
 $('arrivals').setAttribute('aria-busy',String(pending));
}});
const savedStations=read(`${storagePrefix}-stations`,[]);
if(Array.isArray(savedStations))stations=savedStations.filter(s=>s&&typeof s.name==='string'&&s.id);
let stationsReady,notices,subscriptions,railPanel,railLoading;
const railCard=$('rail-map-card');
railCard?.addEventListener('toggle',async()=>{
 if(!railCard.open){railPanel?.close();return;}
 try{
  railLoading??=import('./rail-map/panel.mjs').then(({railMapPanel})=>{
   railPanel=railMapPanel({card:railCard,network,lang:()=>lang,stations:()=>stations,selected:()=>selected,
    select:s=>{selectStation(s,true);railCard.open=false;railCard.querySelector('summary').focus({preventScroll:true});}});
  });
  await railLoading;if(railCard.open)await railPanel.open();
 }catch{
  railLoading=null;
  if(railCard.open)$('rail-map-body').textContent=t('railMapFailed');
 }
});
let deepLinkId=new URLSearchParams(location.search).get('station');
if(!/^\d+$/.test(deepLinkId??''))deepLinkId=null;
function consumeDeepLink(){
 deepLinkId=null;
 const url=new URL(location.href);
 if(url.searchParams.has('station')){url.searchParams.delete('station');history.replaceState(null,'',url.pathname+url.search+url.hash);}
}
function useTopology(meta){
 loadColors(meta?.colors);
 if(!renfe)loadMetroDiagram(meta?.lines,stations);
}
useTopology(read(`${storagePrefix}-topology`,null));
function el(tag,cls,text){const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=text;return node;}
function badge(line){const b=el('span','line-badge',line);applyLineColor(b,line);return b;}
// Direction describes the scheduled run, never the side of the platform.
function trackLabel(platform,side,line){
 const label=el('span','track-label',!renfe&&String(line)==='6'?translateNetwork(lang,'platform',{platform},'renfe'):t('platform',{platform}));
 if(!renfe||!/^\d+$/.test(String(platform).trim())||Number(platform)<1)return label;
 label.classList.add('track-chip');
 const [before,after]=label.textContent.split(String(platform));
 label.replaceChildren(before,el('strong','track-number',platform),after);
 if(side==='left'||side==='right'){
  label.classList.add(`toward-${side}`);
  const arrow=el('span',`track-arrow ${side}`);
  arrow.setAttribute('aria-hidden','true');
  label.append(arrow);
 }
 return label;
}
function scheduleIcon(){
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
 for(const [key,value] of Object.entries({class:'schedule-icon',width:'16',height:'16',viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false'}))svg.setAttribute(key,value);
 const path=document.createElementNS(ns,'path');
 path.setAttribute('d','M2 2l20 20M12 20h.01M8.5 16.43a5 5 0 0 1 7 0M5 12.86a10 10 0 0 1 5.17-2.69M16.33 10.17A10 10 0 0 1 19 11.83M2 8.82a15 15 0 0 1 4.18-2.65M10.66 4.07A15 15 0 0 1 22 8.82');
 svg.append(path);return svg;
}
function notice(message,kind=''){const node=$('notice');if(node.textContent!==message)node.textContent=message;node.hidden=!message;node.dataset.kind=message?kind:'';}
function staticDiagrams(parent){
 if(renfe)return;
 for(const line of selectedLines??selected.lines??[]){
  const a={line,destination:''},path=metroRoute(a,selected.id);
  if(!path)continue;
  const panel=routeView(a,{station:selected},false,lang,el,badge,stations);
  panel.classList.add('static-diagram');applyLineColor(panel,line);
  panel.querySelector('.route-title').prepend(badge(String(line)),' ');
  wireStops(panel,path,line);parent.append(panel);
  const list=panel.querySelector('.route-list');
  requestAnimationFrame(()=>{
   if(list.isConnected)list.scrollTop=Math.max(0,list.querySelector('[aria-current]').offsetTop-list.clientHeight*.35);
  });
 }
}
function emptyBoard(key){
 const board=$('arrivals');board.replaceChildren(el('div','loading-card',t(key)));
 if(key==='failed')staticDiagrams(board);
}
function stationHeading(){
 railPanel?.sync();
 subscriptions?.render();notices?.update();
 $('station-name').textContent=selected.name;
 const lines=selected.lines||[];
 const active=new Set((selectedLines??lines).map(line=>String(line).toUpperCase()));
 const allSelected=lines.every(line=>active.has(String(line).toUpperCase()));
 $('lines').replaceChildren(...(subscriptions?.orderedLines(lines)??lines).map(line=>{
  const button=el('button','line-badge line-filter',line);button.type='button';applyLineColor(button,line);
  button.dataset.line=line;
  const enabled=selectedLines===null||selectedLines.some(value=>value.toUpperCase()===String(line).toUpperCase());
  button.setAttribute('aria-pressed',String(enabled));button.setAttribute('aria-label',t('filterLine',{line}));
  button.addEventListener('click',()=>{
   const next=new Set(active),key=String(line).toUpperCase();
   if(allSelected&&lines.length!==2){next.clear();next.add(key);}
   else if(next.has(key))next.delete(key);else next.add(key);
   directionsExpanded=false;selectedLines=lines.filter(value=>next.has(String(value).toUpperCase()));save(`${storagePrefix}-line-filters-${selected.id}`,selectedLines);
   stationHeading();$('lines').querySelector(`[data-line="${CSS.escape(String(line))}"]`)?.focus({preventScroll:true});
   if(current)render(current);else if(loadError)emptyBoard('failed');
  });return button;
 }));
 if(!allSelected){
  const reset=el('button','line-filter-reset','×');reset.type='button';
  reset.setAttribute('aria-label',t('resetLineFilters'));reset.title=t('resetLineFilters');
  reset.addEventListener('click',()=>{
   directionsExpanded=false;selectedLines=null;save(`${storagePrefix}-line-filters-${selected.id}`,null);
   stationHeading();$('lines').querySelector('button')?.focus({preventScroll:true});
   if(current)render(current);else if(loadError)emptyBoard('failed');
  });$('lines').append(reset);
 }
}
function updateCardAges(){
 if(renfe){if(current)render(current,{updateStatus:false});return;}
 if(current){
  const arrivals=visibleArrivals(current.arrivals||[]);
  const keys=arrivals.map(a=>JSON.stringify([current.station?.id,a.line,a.destination,a.platform]));
  const cards=Array.from($('arrivals').querySelectorAll('.arrival'));
  if(cards.length!==keys.length||cards.some((card,i)=>card.dataset.rowKey!==keys[i]))render(current,{updateStatus:false});
  for(const [index,card] of Array.from($('arrivals').querySelectorAll('.arrival')).entries()){
   const a=arrivals[index];if(a)updateEstimate(card,a);
  }
 }
 for(const row of $('arrivals').querySelectorAll('[data-generated-at]')){
  const stale=isStale(row.dataset.generatedAt);row.hidden=!stale;
  if(stale){const time=forecastAsOf(row.dataset.generatedAt,lang);const text=time?t('oldForecastAt',{time}):t('oldForecast');if(row.textContent!==text)row.textContent=text;}
 }
}
if(renfe){
 const dialog=$('backup-dialog');
 $('backup-source').addEventListener('click',()=>dialog.showModal());
 dialog.addEventListener('click',event=>{
  if(event.target!==dialog)return;
  const r=dialog.getBoundingClientRect();
  if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();
 });
}
function status(updateAges=true){
 if(renfe){
  const backup=current?.backup===true;
  $('backup-source').hidden=!backup;
  if(backup)$('backup-reason').textContent=t(current.backupReason==='outdated'?'backupOutdated':'backupUnavailable');
  else if($('backup-dialog').open)$('backup-dialog').close();
 }
 // The feed badge describes the last fetch, unless all Metro predictions have expired.
 const offline=navigator.onLine===false;
 const stale=offline||loadError!==null||!current||current.stale===true||isStale(current.fetchedAt)||expiredMetroBoard(current)||(renfe&&isRenfeSourceStale(current.generatedAt));
 const label=t(stale?'notLive':'live'),indicator=$('live-status');indicator.classList.toggle('stale',stale);
 if(indicator.textContent.trim()!==label)indicator.replaceChildren(el('i'),document.createTextNode(label));
 if(updateAges)updateCardAges();
 const kind=$('notice').dataset.kind;
 if(kind==='switching')return;
 const hasSaved=current&&visibleArrivals(current.arrivals||[]).length>0;
 let key;
 if(offline)key=hasSaved?'offline':'offlineEmpty';
 else if(loadError==='source'||(!loadError&&current?.stale===true&&current.staleReason==='source'))key=hasSaved?'sourceFailedSaved':'sourceFailed';
 else if(loadError==='server')key=hasSaved?'serverFailedSaved':'serverFailed';
 else if(renfe&&current?.backup===true&&current.generatedAt===null)key='backupTimetable';
 else if(current&&stale)key=renfe&&isRenfeSourceStale(current.generatedAt)?'renfeStale':'stale';
 if(key){
  const closureHint=!renfe&&(key==='sourceFailed'||key==='sourceFailedSaved')&&isLikelyMetroClosed();
  notice(t(key)+(closureHint?' '+t('sourceLikelyClosed'):''),'auto');
 }
 else if(kind==='auto')notice('');
}
let openRouteCard=null;
function panelList(card=openRouteCard){return card?.routePanel?.querySelector('.route-list');}
function closeAndRefocus(){
 const key=openRouteCard?.dataset.rowKey;closeRoute();
 [...$('arrivals').querySelectorAll('.arrival')].find(c=>c.dataset.rowKey===key)?.focus({preventScroll:true});
}
function layoutRoute(card=openRouteCard){
 if(!card?.isConnected||!card.routePanel)return;
 if(wideRoute.matches)attachSheet(card,card.routePanel,card.sheetOptions);
 else if(card.routeSheet){card.append(card.routePanel);removeSheet(card);}
}
wideRoute.addEventListener('change',()=>{
 if(!openRouteCard)return;
 const hadFocus=openRouteCard.routeSheet?.contains(document.activeElement);
 layoutRoute();if(hadFocus)openRouteCard.focus({preventScroll:true});
 const list=panelList();placeTrain(list);positionRoute(list);
});
const jumpCopy={
 ru:['Перейти на станцию?','Открыть табло','Отмена'],es:['¿Cambiar de estación?','Ver panel','Cancelar'],
 en:['Switch stations?','Open board','Cancel'],fr:['Changer de station ?','Voir les horaires','Annuler'],
 uk:['Перейти на станцію?','Відкрити табло','Скасувати'],zh:['切换车站？','查看时刻表','取消']
};
function jumpButton(id,dialog,withName=true){
 const dest=stations.find(s=>String(s.id)===String(id));
 if(!dest||String(dest.id)===String(selected.id))return null;
 const button=el('button','jump-go',jumpCopy[lang][1]+(withName?' · '+dest.name:''));
 if(withName)tagged(button,dest.id);
 button.type='button';button.onclick=()=>{
  dialog.close();selectStation(dest,true);
  $('station-button').focus({preventScroll:true});window.scrollTo(0,0);
 };
 return button;
}
function askStation(id,line){
 const dest=stations.find(s=>String(s.id)===String(id));
 if(!dest||String(dest.id)===String(selected.id)||notices?.openClosed(id,line))return;
 const d=el('dialog','jump-dialog'),title=el('h2','',jumpCopy[lang][0]);
 d.id='route-jump';title.id='jump-title';d.setAttribute('aria-labelledby',title.id+' jump-name');
 const name=tagged(el('div','jump-name',dest.name),dest.id);name.id='jump-name';
 const lines=el('div','lines');lines.append(...dest.lines.map(badge));
 const actions=el('div','jump-actions'),cancel=el('button','jump-cancel',jumpCopy[lang][2]);
 cancel.type='button';cancel.onclick=()=>d.close();actions.append(cancel,jumpButton(id,d,false));
 d.append(title,name,lines,actions);document.body.append(d);
 d.addEventListener('keydown',e=>e.stopPropagation());
 d.addEventListener('click',e=>{
  e.stopPropagation();const b=d.getBoundingClientRect();
  if(e.target===d&&(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom))d.close();
 });
 d.onclose=()=>d.remove();d.showModal();
}
function wireStops(panel,path,line){
 const occurrences=new Map();
 panel.querySelectorAll('.route-stop').forEach((row,i)=>{
  const id=path?.stopIds?.[i];
  const stopKey=String(id??path?.stops?.[i]??i),occurrence=occurrences.get(stopKey)??0;
  occurrences.set(stopKey,occurrence+1);
  // A circular line can contain the same station twice.
  row.dataset.routeStop=JSON.stringify([stopKey,occurrence]);
  tagged(row.querySelector('.route-name'),id,path?.stops?.[i]);
  row.onclick=e=>{e.stopPropagation();if(id)askStation(id,line);};
  if(!id||String(id)===String(selected.id)||!stations.some(s=>String(s.id)===String(id)))return;
  row.tabIndex=0;row.setAttribute('role','button');row.setAttribute('aria-haspopup','dialog');
  row.onkeydown=e=>{if(e.target===row&&(e.key==='Enter'||e.key===' ')){e.preventDefault();e.stopPropagation();askStation(id,line);}};
 });
}
const trainWords={
 ru:['На станции','Подъезжает','В пути к станции'],
 en:['At station','Arriving','En route to'],
 es:['En estación','Entrando','En camino a'],
 fr:['En gare','En approche','En route vers'],
 uk:['На станції','Під’їжджає','У дорозі до станції'],
 zh:['已到站','正在进站','正在驶往']
};
function movementText(m){
 const words=trainWords[lang]??trainWords.en;
 return words[m.status==='STOPPED_AT'?0:m.status==='INCOMING_AT'?1:2];
}
function placeTrain(list){
 const icon=list?.querySelector('.train-marker[data-progress]');
 if(!icon)return;
 const stop=icon.parentElement,prev=stop.previousElementSibling;
 if(!prev)return;
 if(list.closest('.wide-route-sheet')){
  icon.style.removeProperty('top');
  icon.style.setProperty('--train-x',`calc(var(--node-x) - ${(stop.offsetLeft-prev.offsetLeft)*(1-Number(icon.dataset.progress))}px)`);
  return;
 }
 const center=row=>row.offsetTop+row.offsetHeight/2;
 const distance=center(stop)-center(prev);
 icon.style.top=`${stop.offsetHeight/2-distance*(1-Number(icon.dataset.progress))}px`;
}
function trainMarker(m){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('class','train-marker');svg.setAttribute('viewBox','0 0 20 20');
 svg.setAttribute('role','img');svg.setAttribute('aria-label',movementText(m));
 svg.innerHTML=`<rect x="3" y="1" width="14" height="15" rx="4" fill="currentColor"/>
  <path d="M6 4h8v5H6z" fill="white"/><path d="M10 4v5M7 15l-3 4m9-4 3 4M6 18h8" stroke="currentColor" stroke-width="1.7"/>
  <circle cx="6.5" cy="12.5" r="1.2" fill="white"/><circle cx="13.5" cy="12.5" r="1.2" fill="white"/>`;
 return svg;
}
const missingText={ru:'Нет данных',en:'No data',es:'Sin datos',fr:'Pas de données',uk:'Немає даних',zh:'暂无数据'};
const delayedText={ru:'Задерживается',en:'Delayed',es:'Con retraso',fr:'En retard',uk:'Затримується',zh:'晚点'};
function renderEta(eta,a){
 if(a.pinnedMissing){
  eta.append(el('span','eta-word',missingText[lang]??missingText.en));return;
 }
 if(renfe&&a.positionOnly&&a.delayed&&a.movement){
  eta.replaceChildren(el('span','train-here INCOMING_AT',delayedText[lang]??delayedText.en));return;
 }
 if(renfe&&a.movement?.here){
  eta.replaceChildren(el('span','train-here '+a.movement.status,movementText(a.movement)));return;
 }
 const numeric=typeof a.minutes==='number'&&a.minutes>0;
 const label=timeLabel(a.minutes),cls=numeric?'eta-number':'eta-word';
 if(eta.firstElementChild?.className!==cls||eta.firstElementChild?.textContent!==label){
  const value=el('span',cls);
  if(a.minutes>60){
   const [hours,minutes]=waitParts(a.minutes,lang).map(([number,unit])=>{
    const part=el('span','eta-part',number);
    part.append(' ',el('span','eta-unit',unit));
    return part;
   });
   value.append(hours,' ',minutes);
  }else value.textContent=label;
  eta.replaceChildren(value);
  if(numeric&&a.minutes<=60)eta.append(el('span','eta-unit',t('minutes')));
  eta.classList.toggle('long-wait',a.minutes>60);
 }
}
function updateEstimate(card,a){
 renderEta(card.querySelector('.eta'),a);
 const next=card.querySelector('.next-train');
 if(typeof a.nextMinutes!=='number'){next?.remove();return;}
 const text=a.nextMinutes===0?t('nextArriving'):t('nextTrain',{minutes:waitValue(a.nextMinutes,lang)});
 if(next){if(next.textContent!==text)next.textContent=text;}
 else card.querySelector('.subline').after(el('span','next-train',text));
}
function closeRoute(resort=true){
 if(!openRouteCard)return;
 const card=openRouteCard;openRouteCard=null;
 card.setAttribute('aria-expanded','false');removeSheet(card);card.routePanel?.remove();card.routePanel=null;
 if(resort&&card.pin&&current)render(current,{updateStatus:false});
}
const directionKey=(data,a)=>JSON.stringify([data.station?.id,a.line,a.destination]);
function pinnedRows(data,rows,pin){
 // Keep this exact trip even when another train becomes first in its direction.
 const old=pin.train,key=directionKey(data,old);
 const live=visibleArrivals((data.arrivals??[]).filter(a=>a.tripId===old.tripId))[0];
 const group=rows.find(a=>directionKey(data,a)===key);
 let selectedTrain;
 if(live){
  selectedTrain=group?.tripId===old.tripId?group:live;
 }else{
  selectedTrain={...old,pinnedMissing:true,movement:null,nextMinutes:null,nextArrival:null,platform:null};
 }
 const path=live&&data.routes?.[live.routeIndex]?.stops?.length?data.routes[live.routeIndex]:pin.path;
 const kept=rows.filter(a=>directionKey(data,a)!==key&&a.tripId!==old.tripId);
 kept.push({...selectedTrain,pinnedPath:path});
 const rank=new Map(pin.order.map((k,i)=>[k,i]));
 const index=a=>rank.get(directionKey(data,a))??rank.size;
 return kept.sort((a,b)=>index(a)-index(b));
}
function render(data,{updateStatus=true}={}){
 const previousList=panelList();
 const previousScroll=routePosition(previousList),previousTrip=openRouteCard?.dataset.trip;
 const active=document.activeElement,wasInSheet=openRouteCard?.routeSheet?.contains(active);
 const action=wasInSheet?active.dataset.routeAction:null;
 const focusStop=wasInSheet?active.closest('.route-stop')?.dataset.routeStop:null;
 const focusControl=wasInSheet?active.dataset.routeFocus:null;
 const expanded=openRouteCard?.dataset.rowKey,focusKey=document.activeElement?.dataset.rowKey,focusToggle=document.activeElement?.id==='directions-toggle';
 const pin=openRouteCard?.pin;
 const passed=pin&&Date.parse(data.passedTrips?.[pin.train.tripId])>Date.now();
 const keep=pin&&!passed&&pin.station===data.station?.id&&(!selectedLines||selectedLines.some(line=>line.toUpperCase()===pin.train.line.toUpperCase()));
 const oldTop=keep?previousList?.getBoundingClientRect().top:undefined;
 closeRoute(false);current=data;const fragment=document.createDocumentFragment();
 let rows=visibleArrivals(data.arrivals||[]);
 if(keep)rows=pinnedRows(data,rows,pin);
 const board=renfe?renfeBoardPage(rows,directionsExpanded):{visible:rows};
 for(const a of board.visible){
  const card=el('button','arrival');card.type='button';card.dataset.rowKey=JSON.stringify(renfe?[data.station?.id,a.line,a.destination]:[data.station?.id,a.line,a.destination,a.platform]);applyLineColor(card,a.line);card.setAttribute('aria-expanded','false');
  const path=renfe?(a.pinnedPath??data.routes?.[a.routeIndex]):metroRoute(a,data.station?.id);
  const direction=el('span','direction');direction.append(el('span','direction-label',t('direction')),el('span','destination',a.destination||path?.terminus||t('unknownDirection')));
  const sub=el('span','subline');if(a.line)sub.append(badge(String(a.line)));
  if(a.platform)sub.append(trackLabel(a.platform,a.direction,a.line));
  else if(!renfe&&String(a.line)==='6'&&Number.isFinite(a.minutes))sub.append(el('span','track-label',translateNetwork(lang,'unknownPlatform',{},'renfe')));
  else if(renfe&&!a.pinnedMissing)sub.append(t('firstTrain'));
  if(sub.hasChildNodes())direction.append(sub);
  const eta=el('span','eta');renderEta(eta,a);
  if(renfe){
   if(!a.pinnedMissing&&a.nextStop)direction.append(el('span','next-stop',t('nextStop',{stop:a.nextStop})));
   if(!a.pinnedMissing&&!a.positionOnly&&(!a.movement?.here||Date.parse(a.departureAt)>Date.now())){
    direction.append(el('span','renfe-departure',t('renfeDepartureAt',{time:departureClock(a.departureAt,lang)})));
    if(a.prediction==='estimated')direction.append(el('span','renfe-estimated',t('renfeEstimated')));
    else if(a.realtime!==true){card.classList.add('timetable-card');card.append(scheduleIcon());direction.append(el('span','renfe-scheduled',t('renfeScheduled')));}
   }
  }
  if(typeof a.nextMinutes==='number'){
   const nextText=renfe?t('renfeNextAt',{time:departureClock(a.nextArrival.departureAt,lang)}):a.nextMinutes===0?t('nextArriving'):t('nextTrain',{minutes:waitValue(a.nextMinutes,lang)});
   const following=el('span','next-train',nextText);
   if(renfe&&a.nextArrival?.delayed)following.textContent=delayedText[lang]??delayedText.en;
   else if(renfe&&a.nextArrival?.movement?.here)following.textContent=movementText(a.nextArrival.movement);
   else if(renfe){
    const track=a.nextArrival?.platform;
    if(track!==a.platform||(track&&a.nextArrival?.direction!==a.direction))following.append(' · ',track?trackLabel(track,a.nextArrival?.direction):t('unknownPlatform'));
    if(a.nextArrival.realtime!==true)following.append(` · ${t(a.nextArrival.prediction==='estimated'?'renfeEstimated':'renfeScheduled')}`);
   }
   direction.append(following);
  }
  const baseline=a.generatedAt??a.boardUpdatedAt;
  if(!renfe&&baseline){const age=el('span','forecast-old');age.dataset.generatedAt=baseline;age.hidden=true;direction.append(age);}
  card.append(direction,eta);
  fragment.append(card);
  const decorate=()=>notices?.decorate(card,a,data,path?.staticOnly?null:path);
  card.dataset.trip=String(a.tripId??'');
  function expand(scroll,reveal=false){
   card.setAttribute('aria-expanded','true');openRouteCard=card;
   if(renfe&&a.tripId&&path?.stops?.length){
    card.pin={station:data.station.id,train:a,path,order:rows.map(r=>directionKey(data,r))};
   }
   const panel=routeView(a,data,renfe,lang,el,badge,stations);card.routePanel=panel;card.append(panel);wireStops(panel,path,a.line);decorate();
   card.sheetOptions={lang,line:a.line,destination:direction.querySelector('.destination').textContent,closeLabel:t('close'),badge,onClose:closeAndRefocus};
   layoutRoute(card);
   const list=panel.querySelector('.route-list');
   if(renfe&&a.movement&&list){
    const i=path.stopIds?.indexOf(a.movement.stopId);
    const stop=list.querySelectorAll('.route-stop')[i];
    if(stop){
     stop.classList.add('train-location',a.movement.status);
     const marker=trainMarker(a.movement);
     if(i>0&&path.stopIds[i-1]===a.movement.fromStopId&&Number.isFinite(a.movement.progress)){
      marker.dataset.progress=String(a.movement.progress);
     }
     stop.append(marker);
     if(list.isConnected)placeTrain(list);
    }
   }
   if(list)requestAnimationFrame(()=>{
    if(!list.isConnected)return;
    placeTrain(list);
    positionRoute(list,scroll);
    if(reveal&&card.routeSheet){
     // Reveal only as much as needed; a live update must never yank the page.
     const bottom=list.getBoundingClientRect().bottom+12;
     if(bottom>innerHeight)window.scrollBy({top:Math.min(bottom-innerHeight,Math.max(0,card.getBoundingClientRect().top-10)),behavior:'instant'});
    }
   });
  }
  card.addEventListener('click',()=>{
   const wasOpen=openRouteCard===card;closeRoute(wasOpen);
   if(!wasOpen)expand(undefined,true);
  });
  card.addEventListener('keydown',event=>{
   if(openRouteCard!==card)return;
   const list=panelList(card);
   if(!list)return;
   if(card.routeSheet){
    const shift={ArrowLeft:-120,ArrowRight:120,Home:-list.scrollWidth,End:list.scrollWidth};
    if(Object.hasOwn(shift,event.key)){event.preventDefault();list.scrollLeft+=shift[event.key];}
    return;
   }
   const offsets={ArrowDown:40,ArrowUp:-40,Home:-list.scrollHeight,End:list.scrollHeight};
   if(Object.hasOwn(offsets,event.key)){event.preventDefault();list.scrollTop+=offsets[event.key];}
  });
  if(keep?a.pinnedPath:!passed&&expanded===card.dataset.rowKey)expand(previousTrip===card.dataset.trip?previousScroll:undefined);
  else decorate();
 }
 if(!fragment.childNodes.length){
  fragment.append(el('div','loading-card',t(selectedLines?.length===0?'noSelectedLines':expiredMetroBoard(data)?'noArrivals':'noFilteredArrivals')));
 }
 if(!rows.length&&selectedLines?.length!==0)staticDiagrams(fragment);
 if(renfe&&board.hiddenCount){
  const controls=el('div','directions-controls');
  const toggle=el('button','directions-toggle',t(directionsExpanded?'fewerDirections':'moreDirections',{count:board.hiddenCount}));
  toggle.id='directions-toggle';toggle.type='button';toggle.setAttribute('aria-expanded',String(directionsExpanded));
  toggle.setAttribute('aria-controls','arrivals');
  toggle.addEventListener('click',()=>{directionsExpanded=!directionsExpanded;render(current);$('directions-toggle')?.focus({preventScroll:true});});
  controls.append(toggle);
  if(!directionsExpanded)controls.append(el('p','directions-summary',t('hiddenNearest',{minutes:waitValue(board.nextHidden.minutes,lang)})));
  fragment.append(controls);
 }
 $('arrivals').replaceChildren(fragment);layoutRoute();if(renfe)placeTrain(panelList());if(focusToggle)$('directions-toggle')?.focus({preventScroll:true});if(focusKey){Array.from($('arrivals').children).find(c=>c.dataset.rowKey===focusKey)?.focus({preventScroll:true});}
 const list=panelList();
 if(wasInSheet&&openRouteCard?.routeSheet){
  const stop=focusStop?[...list?.children??[]].find(row=>row.dataset.routeStop===focusStop):null;
  const control=focusControl&&stop?[...stop.querySelectorAll('[data-route-focus]')].find(b=>b.dataset.routeFocus===focusControl&&b.tabIndex>=0):null;
  const toolbar=action?[...openRouteCard.routeSheet.querySelectorAll('[data-route-action]')].find(b=>b.dataset.routeAction===action):null;
  // Do not turn Enter on an incident or a transfer into an unrelated station click.
  // If that action disappeared from the new board, keep focus on its station.
  (toolbar??control??(stop?.tabIndex>=0?stop:list))?.focus({preventScroll:true});
 }
 if(keep&&list&&oldTop!==undefined){
  positionRoute(list,previousScroll);
  const delta=list.getBoundingClientRect().top-oldTop;
  if(delta)window.scrollBy({top:delta,behavior:'instant'});
 }
 $('updated-at').textContent=data.updatedAt||t('unknownTime');if(updateStatus)status(!renfe);
}
 document.addEventListener('click',event=>{if(openRouteCard&&!event.composedPath().includes(openRouteCard)&&!event.composedPath().includes(openRouteCard.routeSheet)&&!event.composedPath().includes($('refresh')))closeRoute();});
 document.addEventListener('keydown',event=>{if(event.key==='Escape'&&openRouteCard){if(openRouteCard.routeSheet?.contains(document.activeElement))closeAndRefocus();else closeRoute();}});
class MetroSourceError extends Error {}
// Match only the upstream errors returned by /api/arrivals, not arbitrary text.
const upstreamErrors=new Set([
 'Metro Madrid is temporarily unavailable; no predictions were invented.',
 'Timed out waiting for Metro Madrid',
]);
async function getJSON(url,onResponse,sign=null){
 const response=await refreshFetch(url,{cache:'no-store',signal:AbortSignal.timeout(60000),headers:{
  'X-Anden-Language':lang,
  'X-Anden-Language-Mode':languagePreference==='auto'?'auto':'manual',
  'X-Anden-Station-Id':String(selected.id),
 }},sign,()=>setRefreshSigner(null));
 onResponse?.(response);
 let data;
 try{data=await response.json();}catch(error){if(response.ok)throw error;}
 if(!response.ok){
  if(renfe?data?.code==='RENFE_UPSTREAM_UNAVAILABLE':upstreamErrors.has(data?.error))throw new MetroSourceError();
  throw new Error(`HTTP ${response.status}`);
 }
 return data;
}
function markOffline(){
 // Keep the board not live until a successful fetch, even after reconnecting.
 loadError??='offline';
 if(!current)emptyBoard('failed');
 if(!busy)$('arrivals').setAttribute('aria-busy','false');
 status();
}
async function refresh(options={}){
 const silent=options.silent===true;
 if(busy)return;
 if(navigator.onLine===false){markOffline();return;}
 busy=true;
 refreshControl.start();if(!silent)notice('');
 let deadline=0;
 const id=String(selected.id);
 try{
  let candidate=0;
  const data=await getJSON(`${apiPrefix}/arrivals?station=${encodeURIComponent(id)}`,response=>{candidate=refreshDeadline(response);},options.manual?refreshSigner:null);
  if(id!==String(selected.id))return;
  loadError=navigator.onLine===false?'offline':null;
  render(data);
  save(`${storagePrefix}-snapshot-${id}`,data);
  if(!data.stale&&navigator.onLine!==false)deadline=candidate;
 }catch(error){
  loadError=navigator.onLine===false?'offline':error instanceof MetroSourceError?'source':'server';
  if(!current&&!$('arrivals').querySelector('.static-diagram'))emptyBoard('failed');
 }finally{
  busy=false;
  refreshControl.finish(deadline);
  if(pendingStation){const next=pendingStation;pendingStation=null;selectStation(next.station,next.explicit);}
  else status();
 }
}
function showResults(){const results=filterStations(stations,$('search').value);$('search-count').textContent=stations.length?t('found',{count:results.length}):t('loadingStations');const fragment=document.createDocumentFragment();for(const station of results){const button=el('button','station-option');button.type='button';button.setAttribute('aria-current',String(String(station.id)===String(selected.id)));button.append(tagged(el('span','',station.name),station.id));const lines=el('span','lines');lines.append(...(station.lines||[]).map(badge));button.append(lines);button.addEventListener('click',()=>selectStation(station,true));fragment.append(button);}if(!results.length&&stations.length)fragment.append(el('p','empty-search',t('emptySearch')));$('station-results').replaceChildren(fragment);}
async function loadStations(){try{const data=await getJSON(`${apiPrefix}/stations`);stations=data.stations.sort((a,b)=>a.name.localeCompare(b.name,'es'));save(`${storagePrefix}-stations`,stations);
 const meta={colors:data.colors,lines:data.lines};useTopology(meta);save(`${storagePrefix}-topology`,meta);
 if(current)render(current);
 subscriptions?.catalog(stations);railPanel?.sync();
 const linked=deepLinkId&&stations.find(s=>String(s.id)===deepLinkId);
 if(linked){consumeDeepLink();if(String(linked.id)!==String(selected.id))selectStation(linked,false);}
 const known=stations.find(s=>String(s.id)===String(selected.id));if(known){selected=known;stationHeading();if(!current&&loadError)emptyBoard('failed');}showResults();}catch{stations=read(`${storagePrefix}-stations`,[]);showResults();if(!stations.length){$('search-count').textContent=t('failedStations');}}}
function selectStation(station,explicit=false){subscriptions?.cancelView();if(explicit)consumeDeepLink();closeRoute(false);selectionRevision++;if(busy){pendingStation={station,explicit};notice(t('switching'),'switching');$('station-dialog').close();return;}refreshControl.reset();selected=station;directionsExpanded=false;selectedLines=readLineFilters();save(`${storagePrefix}-station`,station);stationHeading();$('station-dialog').close();current=null;loadError=null;notice('');status();const snapshot=read(`${storagePrefix}-snapshot-${station.id}`,null);if(snapshot)render(snapshot);else emptyBoard('loading');if(explicit)subscriptions?.startView();refresh();}
$('station-button').addEventListener('click',()=>{$('station-dialog').showModal();$('search').value='';showResults();$('search').focus();if(!stations.length)loadStations();});$('close-dialog').addEventListener('click',()=>$('station-dialog').close());$('station-dialog').addEventListener('click',event=>{if(event.target===$('station-dialog')){const r=event.target.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)event.target.close();}});$('search').addEventListener('input',showResults);$('refresh').addEventListener('click',()=>{if(refreshControl.available())void refresh({manual:true});});
const POLL_MS=15_000;
// Background refresh also marks the refresh control busy, so a click is
// never silently ignored while a board request is already in flight.
function pollIfVisible(){if(document.hidden||!navigator.onLine||busy)return;refresh({silent:true});}
window.addEventListener('offline',markOffline);
window.addEventListener('online',()=>{status();pollIfVisible();});
document.addEventListener('visibilitychange',()=>{
 if(document.hidden)return;
 refreshControl.sync();status();
 if(loadError||!current||!(Date.now()-Date.parse(current.fetchedAt)<POLL_MS))pollIfVisible();
});
setInterval(()=>{if(!document.hidden)notices?.tick();status();},POLL_MS);
// Per-tab 14–16 s cadence spreads automatic requests after a common page load.
// The reconnect and tab-return paths preserve their original behavior.
setInterval(pollIfVisible,POLL_MS+Math.floor((Math.random()-.5)*2000));
const nearStationDialog=$('nearby-station-dialog');
let nearStationAssessment=null;
const nearbyCopy={
 es:['Estaciones cercanas','Elige la estación que prefieras. Distancias en línea recta.','Ubicación aproximada; las distancias pueden variar.'],
 en:['Nearby stations','Choose the station you want. Distances are straight-line estimates.','Approximate location; the distances may vary.'],
 ru:['Ближайшие станции','Выбери нужную станцию. Расстояние указано по прямой.','Геопозиция приблизительная, расстояния могут отличаться.'],
 fr:['Gares et stations proches','Choisissez la station souhaitée. Distances à vol d’oiseau.','Position approximative ; les distances peuvent varier.'],
 uk:['Найближчі станції','Вибери потрібну станцію. Відстань по прямій.','Геопозиція приблизна, відстані можуть відрізнятися.'],
 zh:['附近车站','请选择需要的车站。距离为直线距离。','定位为估算值，距离可能有偏差。']
};
function formatDistance(meters){
 return new Intl.NumberFormat(lang,{style:'unit',unit:meters>=1000?'kilometer':'meter',
  maximumFractionDigits:meters>=1000?1:0}).format(meters>=1000?meters/1000:meters);
}
function renderNearbyStations(){
 if(!nearStationAssessment)return;
 const [title,hint,warning]=nearbyCopy[lang]??nearbyCopy.en;
 $('nearby-station-title').textContent=title;
 $('nearby-station-hint').textContent=hint;
 $('nearby-station-warning').textContent=warning;
 $('nearby-station-warning').hidden=nearStationAssessment.accuracy<=100;
 const fragment=document.createDocumentFragment();
 for(const {station,distance} of nearStationAssessment.choices){
  const button=el('button','nearby-station-choice');button.type='button';
  button.dataset.station=String(station.id);
  const titleRow=el('span','nearby-station-row');
  titleRow.append(el('strong','',station.name),el('span','nearby-distance',formatDistance(distance)));
  const lines=el('span','lines');lines.append(...(station.lines||[]).map(badge));
  button.append(titleRow,lines);
  button.addEventListener('click',()=>{
   // A selected alternative is an explicit selection. Do not retain coordinates.
   nearStationDialog.close();
   selectStation(stations.find(s=>String(s.id)===String(station.id))??station,true);
   locationMessage('');
  });fragment.append(button);
 }
 $('nearby-station-list').replaceChildren(fragment);
}
$('nearby-station-close').addEventListener('click',()=>nearStationDialog.close());
nearStationDialog.addEventListener('close',()=>{if(nearStationDialog.open)return;nearStationAssessment=null;$('nearby-station-list').replaceChildren();if(!document.querySelector('dialog[open]'))$('locate').focus({preventScroll:true});});
nearStationDialog.addEventListener('click',event=>{if(event.target!==nearStationDialog)return;const rect=nearStationDialog.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)nearStationDialog.close();});
function locationMessage(message,error=false){$('location-status').hidden=!message;$('location-status').textContent=message;$('location-status').classList.toggle('error',error);}
async function locateStation(){
 const button=$('locate');if(button.disabled)return;
 if(!navigator.geolocation){locationMessage(t('unsupportedLocation'),true);return;}
 const revision=selectionRevision;
 button.disabled=true;button.setAttribute('aria-busy','true');locationMessage(t('locating'));
 try{
  // Ask only from the user's click; coordinates stay in this browser.
  const getPosition=options=>new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,options));
  let position=null;
  try{position=await getPosition({enableHighAccuracy:false,timeout:4000,maximumAge:30000});}
  catch(error){if(error.code===1)throw error;}
  if(!stations.some(s=>Number.isFinite(s.lat)&&Number.isFinite(s.lon)))await stationsReady;
  if(!stations.some(s=>Number.isFinite(s.lat)&&Number.isFinite(s.lon)))await loadStations();
  if(revision!==selectionRevision){locationMessage(t('manualChanged'));return;}
  let assessment=position?assessPosition(stations,position.coords):{nearest:null,confident:false,choiceReady:false};
  if(!assessment.confident&&!assessment.choiceReady){
   locationMessage(t('refiningLocation'));
   position=await getPosition({enableHighAccuracy:true,timeout:15000,maximumAge:0});
   if(revision!==selectionRevision){locationMessage(t('manualChanged'));return;}
   assessment=assessPosition(stations,position.coords);
  }
  const {nearest,confident,choices,accuracy}=assessment;
  if(!nearest){locationMessage(t('failedCoordinates'),true);return;}
  if(document.querySelector('dialog[open]')){locationMessage('');return;}
  if(choices.length>1&&accuracy!==null){
   nearStationAssessment=assessment;renderNearbyStations();nearStationDialog.showModal();locationMessage('');return;
  }
  if(!confident){locationMessage(t('impreciseLocation'),true);return;}
  selectStation(nearest.station);
  locationMessage('');
 }catch(error){
  if(revision!==selectionRevision){locationMessage(t('manualChanged'));return;}
  locationMessage(error.code===1?t('locationDenied'):t('locationFailed'),true);
 }finally{button.disabled=false;button.removeAttribute('aria-busy');}
}
$('locate').addEventListener('click',locateStation);
function showShareMessage(key){
 shareMessage=key;$('share-status').textContent=key?t(key):'';$('share-status').hidden=!key;
}
$('share').addEventListener('click',async()=>{
 const button=$('share'),target=new URL(boardPath(network,searchLocale),location.origin);
 target.searchParams.set('station',String(selected.id));const url=target.href;
 button.disabled=true;showShareMessage(null);$('share-link').hidden=true;
 try{
  if(typeof navigator.share==='function'){
   try{await navigator.share({title:'Andén',url});return;}
   catch(error){if(error.name==='AbortError')return;}
  }
  try{await navigator.clipboard.writeText(url);showShareMessage('shareCopied');}
  catch{
   const input=$('share-link');input.value=url;input.hidden=false;input.focus();input.select();showShareMessage('shareManual');
  }
 }finally{button.disabled=false;}
});
$('share-link').addEventListener('click',event=>event.target.select());

$('language-select').addEventListener('change',event=>{
 languagePreference=event.target.value;
 save('anden-language',languagePreference);
 if(searchLocale){const target=new URL(boardPath(network,languagePreference),location.origin);target.searchParams.set('station',String(pendingStation?.station?.id??deepLinkId??selected.id));location.assign(target);return;}
 lang=languagePreference==='auto'?chooseLanguage(browserLanguages()):languagePreference;
 localizeStatic();railPanel?.language();stationHeading();subscriptions?.sync();
 if(pendingStation)notice(t('switching'),'switching');
 if(current)render(current);
 else emptyBoard(navigator.onLine===false||loadError==='source'||loadError==='server'?'failed':'loading');
 refreshControl.sync();
 showResults();renderNearbyStations();locationMessage($('locate').disabled?t('locating'):'');status();
});
// Resolve cached deep links immediately, then refresh metadata from the catalog.
if(deepLinkId){
 const linked=stations.find(s=>String(s.id)===deepLinkId);
 if(linked){selected=linked;selectedLines=readLineFilters();save(`${storagePrefix}-station`,selected);consumeDeepLink();}
}
subscriptions=initSubscriptions({network,onOrderChange:stationHeading,ios,isHomeScreen,openPushInstallGuide,selected:()=>selected,language:()=>lang,select:watch=>selectStation(stations.find(s=>String(s.id)===watch.id)??watch,true)});
stationHeading();status();const snapshot=read(`${storagePrefix}-snapshot-${selected.id}`,null);if(snapshot)render(snapshot);refresh();stationsReady=loadStations();document.documentElement.dataset.started='true';if('serviceWorker'in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
// Optional panels must never block arrivals, including an offline startup.
import('./incidents.mjs?v=92').then(({initIncidents})=>{
 notices=initIncidents({network,fare,jumpButton,lang:()=>lang,station:()=>({...selected,allLines:selected.lines,lines:selectedLines??selected.lines}),stations:()=>stations,refresh:()=>{if(current)render(current);}});
 notices.update();if(current)render(current);
}).catch(()=>{});
import('./device.mjs?v=113').then(({setupAdmin})=>setupAdmin(setRefreshSigner)).catch(()=>{});
setInterval(()=>{if(!document.hidden&&navigator.onLine)loadStations();},3600000);