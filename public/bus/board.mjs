import {refreshLock,refreshDeadline,refreshFetch} from '../refresh-lock.mjs?v=113';
import {localizeMetadata} from '../search-copy.mjs';
import {boardPath,seoLocale,localizeSiteInfo} from '../seo-locale.mjs';
import {initSubscriptions} from '../subscriptions.mjs?v=99';
import {chooseLanguage,translate} from '../i18n.mjs?v=41';
import {iosPlatform,iosInstallGuide} from '../install-ios.mjs?v=96';
import {busIntro,dictionary,languagesAvailable as langs} from './strings.mjs';
import {parseStops,searchStops,nearby,liveCode,topDirections,initialStop,stopById,fold} from './model.mjs';
import {bikeText} from './bike-copy.mjs';
import {mapPanel} from './map-ui.mjs';
import {buildHubs,collapseNearby,collectHub} from './hubs.mjs';
const $=id=>document.getElementById(id);
let pref='auto';try{pref=JSON.parse(localStorage.getItem('anden-language'))||'auto';}catch{}
if(!langs.includes(pref))pref='auto';
const searchLocale=seoLocale(document.documentElement.dataset.seoLanguage);
if(searchLocale)pref=searchLocale;
let subscriptions,guide,shareMessage=null;
let label,lang,stops=[],selected=null,results=[],active=-1,searchKind='query',lastBoard=null,seq=0,controller=null,timer=null,loading=true,loadFailed=false;
let geoEpoch=0,nearStops=[],sourceDates={},hasUserSelection=false,pickerFromMap=false;
let physical=[],mapStops=[],hubOwners=new Map();
function showDates(){const items=Object.entries(sourceDates).filter(([k,v])=>['6','8'].includes(k)&&/^\d{8}$/.test(v));$('source-dates').textContent=items.map(([k,v])=>(k==='6'?'EMT':label.regional)+' · '+v.slice(0,4)+'-'+v.slice(4,6)+'-'+v.slice(6)).join(' / ');}
let bikeData=false;
const originalURL=new URL(location.href);
const mapView=mapPanel({stops:()=>mapStops,select:s=>choose(s,true,true,'map'),cluster:items=>openPicker(items),bikeCredit:present=>{bikeData=present;$('bike-credit').hidden=!present;syncEMTCredit();},lang:()=>lang,labels:()=>label});
function applyLang(){
 lang=pref==='auto'?chooseLanguage(navigator.languages?.length?navigator.languages:[navigator.language]):pref;
 label=dictionary(lang);localizeMetadata(document,'bus',lang);localizeSiteInfo(lang,'bus');
 const [first,last,subtitle,auto]=busIntro[lang];
 $('bus-hero-first').textContent=first;$('bus-hero-last').textContent=last;$('bus-subtitle').textContent=subtitle;
 $('language-select').options[0].textContent=auto;document.documentElement.lang=lang;$('selector-label').textContent=bikeText(lang).stopLabel;
 const geo=$('locate-stop');geo.title=label.near;geo.setAttribute('aria-label',label.near);$('picker-close').setAttribute('aria-label',nearbyLabels[lang][1]);
 document.querySelectorAll('[data-b]').forEach(e=>{e.textContent=label[e.dataset.b];});
 const reload=$('bus-refresh');reload.title=label.refresh;reload.setAttribute('aria-label',label.refresh);
 for(const node of document.querySelectorAll('[data-i18n-label]'))node.setAttribute('aria-label',translate(lang,node.dataset.i18nLabel));
 $('share').querySelector('span').textContent=translate(lang,'share');$('share-link').setAttribute('aria-label',translate(lang,'shareLink'));if(shareMessage)$('share-status').textContent=translate(lang,shareMessage);$('bus-search').placeholder=label.placeholder;$('language-select').value=pref;$('bus-map').setAttribute('aria-label',label.map);
 if(selected){header();if(lastBoard)renderBoard(lastBoard);else $('board-status').textContent=controller?label.incoming:label.unavailable;}
 if(stops.length){if($('bus-picker').open)show(results,searchKind);else clearSearchStatus();}
 else $('bus-status').textContent=loadFailed?label.fail:label.loading;
 showDates();if($('near-dialog').open)fillNearby();mapView.language();guide?.localize(lang);subscriptions?.render();
}
$('language-select').addEventListener('change',e=>{pref=e.target.value;try{localStorage.setItem('anden-language',JSON.stringify(pref));}catch{}if(searchLocale){const target=new URL(boardPath('bus',pref),location.origin);const stop=selected?.id??originalURL.searchParams.get('stop');if(stop)target.searchParams.set('stop',stop);location.assign(target);return;}applyLang();subscriptions?.sync();});
const make=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e;};
const hubCopy={
 es:['Intercambiador','paradas','Parada','Algunas paradas sin datos','Grupo de paradas'],
 en:['Transport hub','stops','Stop','Some stops unavailable','Stop group'],
 ru:['Пересадочный узел','остановок','Остановка','Нет данных по части остановок','Группа остановок'],
 fr:['Pôle d’échanges','arrêts','Arrêt','Certains arrêts indisponibles','Groupe d’arrêts'],
 uk:['Пересадковий вузол','зупинок','Зупинка','Немає даних для частини зупинок','Група зупинок'],
 zh:['交通枢纽','个站点','站点','部分站点不可用','站点组']
};
const kind=s=>s.members?hubCopy[lang][s.directional?4:0]:s.network==='6'?'EMT':label.regional;
function countPosts(n){
 const plural=new Intl.PluralRules(lang).select(n);
 const word=lang==='ru'?({one:'остановка',few:'остановки',many:'остановок'}[plural]||'остановки'):lang==='uk'?({one:'зупинка',few:'зупинки',many:'зупинок'}[plural]||'зупинки'):hubCopy[lang][1];
 return n+' '+word;
}
const postCount=s=>s.members?countPosts(s.members.length):s.code?'№ '+s.code:'';
const stopMeta=s=>[kind(s),postCount(s)].filter(Boolean).join(' · ');
const noRealtime={es:'Tiempo real no confirmado',en:'Real time not confirmed',ru:'Реальное время не подтверждено',fr:'Temps réel non confirmé',uk:'Реальний час не підтверджено',zh:'实时信息未确认'};
const netColor=s=>s.network==='6'?'blue':s.network==='8'?'green':'mixed';
function summary(s){const variants=[...new Set(s.routes.filter(x=>x[1]).map(x=>x[0]+' → '+x[1]))];return [kind(s),postCount(s),...variants.slice(0,2)].filter(Boolean).join(' · ');}
function clearSearchStatus(){$('bus-status').textContent='';}
function hide(){results=[];active=-1;$('bus-options').hidden=true;$('bus-search').setAttribute('aria-expanded','false');$('bus-search').removeAttribute('aria-activedescendant');}
function show(list,reason='query'){
 results=list;active=-1;searchKind=reason;
 const box=$('bus-options');box.replaceChildren();$('bus-search').removeAttribute('aria-activedescendant');
 for(const [i,s] of list.entries()){
  const b=make('button');b.type='button';b.id='bus-option-'+i;b.tabIndex=-1;b.setAttribute('role','option');b.setAttribute('aria-selected','false');
  b.append(make('span','bus-result-name',s.name),make('span','bus-result-meta',summary(s)));
  b.addEventListener('click',()=>chooseFromPicker(s));box.append(b);
 }
 box.hidden=!list.length;$('bus-search').setAttribute('aria-expanded',String(!!list.length));
 const key=reason==='near'?'nearby':reason==='cluster'?'chooseMatch':'matches';
 $('picker-count').textContent=list.length?(reason==='initial'?'':label[key]+': '+list.length):label.none;
}
function query(){++geoEpoch;$('locate-stop').disabled=!stops.length;const q=$('bus-search').value.trim();if(!q){show(initialResults(),'initial');return;}show(searchStops(stops,q));}
$('bus-search').addEventListener('input',query);
$('bus-search').addEventListener('focus',()=>{if($('bus-search').value.trim())query();});
$('bus-search').addEventListener('keydown',e=>{
 if(e.key==='Escape'){hide();clearSearchStatus();return;}
 if(!results.length)return;
 if(e.key==='Enter'){e.preventDefault();const n=Number($('bus-search').value);const exact=/^\d+$/.test($('bus-search').value.trim())?results.filter(s=>s.code&&Number(s.code)===n):[];
  const shared=results.filter(s=>s.directional&&s.members&&exact.length>1&&exact.every(p=>p.hubId===s.id));
  if(active>=0)chooseFromPicker(results[active]);else if(shared.length===1)chooseFromPicker(shared[0]);else if(results.length===1||exact.length===1)chooseFromPicker(exact[0]||results[0]);return;}
 if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;e.preventDefault();
 active=(active<0?(e.key==='ArrowDown'?0:results.length-1):(active+(e.key==='ArrowDown'?1:-1)+results.length)%results.length);
 const options=$('bus-options').children;for(let i=0;i<options.length;i++)options[i].setAttribute('aria-selected',String(i===active));
 $('bus-search').setAttribute('aria-activedescendant',options[active].id);options[active].scrollIntoView({block:'nearest'});
});
function initialResults(){return [...(selected?[selected]:[]),...mapStops.filter(s=>s!==selected).slice(0,24)];}
function openPicker(items=null){
 if(!stops.length)return;
 pickerFromMap=!!items;$('bus-search').value='';show(items||initialResults(),items?'cluster':'initial');
 if(!$('bus-picker').open)$('bus-picker').showModal();
 $('bus-search').focus();
}
$('bus-selector').addEventListener('click',()=>openPicker());
$('picker-close').addEventListener('click',()=>$('bus-picker').close());
$('bus-picker').addEventListener('close',()=>{hide();$('bus-search').value='';});
$('bus-picker').addEventListener('click',e=>{if(e.target!==e.currentTarget)return;const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close();});
function header(){const s=selected;const name=s.id==='6_785'&&s.name==='AV.CORDOBA Nº 19'?'Av. Córdoba, 19':s.name;
 $('current-name').removeAttribute('data-b');$('current-name').textContent=name;$('current-code').textContent=stopMeta(s);$('current-code').dataset.network=s.network;$('bus-selector').title=stopMeta(s)+' · '+name;$('stop-kind').textContent=stopMeta(s);$('stop-name').textContent=s.name;$('bus-refresh').hidden=!s.members&&!liveCode(s);const parent=hubOwners.get(s.id),back=$('parent-hub');back.hidden=!parent;
 if(parent){back.href=boardPath('bus',searchLocale)+'?stop='+encodeURIComponent(parent.id);back.textContent='← '+parent.name;back.setAttribute('aria-label',kind(parent)+' · '+parent.name);}else{back.removeAttribute('href');back.textContent='';}const ul=$('route-list');ul.replaceChildren();for(const [line,dest] of s.routes)ul.append(make('li','',line+' → '+(dest||label.noDirection)));$('directions').hidden=!s.routes.length;}
$('parent-hub').addEventListener('click',event=>{
 if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
 const parent=selected&&hubOwners.get(selected.id);if(!parent)return;
 event.preventDefault();choose(parent,true,true,'selector');
});
function chooseFromPicker(s){choose(s,true,true,pickerFromMap?'map':'selector');}
function choose(s,scroll=true,explicit=true,origin='other'){
 const collapse=explicit&&(origin==='map'||(origin==='selector'&&hasUserSelection));
 if(explicit)hasUserSelection=true;
 if($('bus-picker').open)$('bus-picker').close();
 if(explicit)try{localStorage.setItem('anden-bus-last-stop',s.id);}catch{}
 ++geoEpoch;$('locate-stop').disabled=false;if($('near-dialog').open)$('near-dialog').close();hide();clearSearchStatus();selected=s;lastBoard=null;$('bus-search').value='';$('directions').open=false;
 if(explicit){const u=new URL(location.href);u.searchParams.set('stop',s.id);history.replaceState(null,'',u.pathname+u.search);}header();mapView.pick(s,{collapse,persist:explicit});void refresh();
 if(scroll&&matchMedia('(max-width:720px)').matches)$('bus-board').scrollIntoView({block:'start',behavior:'instant'});
}
const emtLabels={es:'Previsión EMT',en:'EMT estimate',ru:'Прогноз EMT',uk:'Прогноз EMT',fr:'Prévision EMT',zh:'EMT 预计到站'};
const okLabels={es:'Previsión OKTransit',en:'OKTransit estimate',ru:'Прогноз OKTransit',uk:'Прогноз OKTransit',fr:'Prévision OKTransit',zh:'OKTransit 预计到站'};
const horizonLabels={es:'Sin hora exacta: fuera del horizonte de previsión.',en:'Outside the forecast window; no exact ETA.',ru:'Вне горизонта прогноза; точного времени пока нет.',uk:'Поза межами прогнозу; точного часу ще немає.',fr:'Hors de la fenêtre de prévision, sans horaire précis.',zh:'超出预测时段，暂无具体到站时间。'};
const localTime=(iso,seconds=false)=>new Intl.DateTimeFormat(lang,{timeZone:'Europe/Madrid',hour:'2-digit',minute:'2-digit',...(seconds?{second:'2-digit'}:{}),hourCycle:'h23'}).format(new Date(iso));
function syncEMTCredit(){
 $('emt-credit').hidden=!(bikeData||(selected?.network==='6'&&lastBoard?.source==='emt')||lastBoard?.hasEMT);
}
function unconfirmedIcon(title=null){
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
 for(const [key,value] of Object.entries({class:'schedule-icon',width:'16',height:'16',viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false'}))svg.setAttribute(key,value);
 path.setAttribute('d','M2 2l20 20M12 20h.01M8.5 16.43a5 5 0 0 1 7 0M5 12.86a10 10 0 0 1 5.17-2.69M16.33 10.17A10 10 0 0 1 19 11.83M2 8.82a15 15 0 0 1 4.18-2.65M10.66 4.07A15 15 0 0 1 22 8.82');
 if(title){svg.removeAttribute('aria-hidden');svg.setAttribute('role','img');svg.setAttribute('aria-label',title);const tip=document.createElementNS(ns,'title');tip.textContent=title;svg.append(tip);}
 svg.append(path);return svg;
}
function renderBoard(board){
 if(board.hub){renderHubBoard(board);return;}
 syncEMTCredit();
 const list=$('arrivals-list');list.replaceChildren();const fresh=board.arrivals.filter(row=>Number.isFinite(Date.parse(row.at))&&Date.parse(row.at)>=Date.now()-30000);
 $('board-status').textContent=(fresh.length?'':label.noData+' ')+label.update+' '+localTime(board.asOf,true)+' · '+label.time;
 const blue=selected.network==='6', forecast=blue&&['emt','ok'].includes(board.source);
 const prefix=board.source==='ok'?(okLabels[lang]||okLabels.en):forecast?(emtLabels[lang]||emtLabels.en):'';
 if(blue){
  const summary=$('board-status');if(prefix)summary.prepend(document.createTextNode(prefix+' · '));
  if(!forecast)summary.prepend(unconfirmedIcon(noRealtime[lang]));
  if(forecast&&board.outsideHorizon&&!fresh.length)summary.textContent=prefix+' · '+(horizonLabels[lang]||horizonLabels.en)+' · '+label.update+' '+localTime(board.asOf,true);
 }
 for(const row of fresh){const item=make('div','bus-row');const name=make('span','line '+(selected.network==='6'?'blue':'green'),row.line);
  const dest=make('span','dest',row.destination);if(!blue)dest.append(make('small','',row.vehicle?label.vehicle:label.operator));const min=Math.max(0,Math.ceil((Date.parse(row.at)-Date.now())/60000)),t=make('time','',min<=0?label.now:min+' '+label.minute);t.dateTime=row.at;t.append(make('small','',localTime(row.at)));item.append(name,dest,t);list.append(item);}
}
function renderHubBoard(board){
 syncEMTCredit();
 const list=$('arrivals-list'),status=$('board-status');list.replaceChildren();
 const fresh=board.arrivals.filter(row=>Number.isFinite(Date.parse(row.at))&&Date.parse(row.at)>=Date.now()-30000);
 const complete=board.finished===board.total;
 const coverage=board.received+'/'+board.total+' '+hubCopy[lang][1];
 status.textContent=[!complete?label.incoming:!board.received?label.unavailable:!fresh.length?label.noData:'',
  coverage,complete&&board.received>0&&board.received<board.total?hubCopy[lang][3]:'',
  board.asOf?label.update+' '+localTime(board.asOf,true):''].filter(Boolean).join(' · ');
 for(const row of fresh){
  const item=make('div','bus-row hub-row'),line=make('span','line '+(row.postNetwork==='6'?'blue':'green'),row.line),dest=make('span','dest',row.destination);
  const post=selected.members.find(m=>m.id===row.postId);
  const meta=make('small','hub-row-meta'),button=make('button','hub-post','№ '+row.postCode);
  button.type='button';button.title=hubCopy[lang][2]+' '+row.postCode+' · '+(post?.name||'');
  button.setAttribute('aria-label',button.title);
  if(post)button.addEventListener('click',()=>choose(post,true,true,'selector'));
  meta.append(button);
  const source=row.postNetwork==='6'?(row.source==='ok'?okLabels[lang]:row.source==='emt'?emtLabels[lang]:''):row.vehicle?label.vehicle:label.operator;
  if(source)meta.append(make('span','',source));dest.append(meta);
  const min=Math.max(0,Math.ceil((Date.parse(row.at)-Date.now())/60000)),t=make('time','',min<=0?label.now:min+' '+label.minute);
  t.dateTime=row.at;if(!row.realtime)t.prepend(unconfirmedIcon(noRealtime[lang]));t.append(make('small','',localTime(row.at)));item.append(line,dest,t);list.append(item);
 }
}
async function fetchPost(stop,parent,manual=false){
 const code=liveCode(stop);if(!code||parent.aborted)throw Error('invalid stop');
 const ac=new AbortController(),abort=()=>ac.abort();
 parent.addEventListener('abort',abort,{once:true});
 if(parent.aborted)abort();
 const timeout=setTimeout(abort,10000);
 try{
  const res=await refreshFetch('/api/bus/arrivals?stop='+encodeURIComponent(code),{signal:ac.signal,cache:'no-store'},manual?refreshSigner:null,()=>setRefreshSigner(null));
  if(!res.ok)throw Error('operator');
  const deadline=refreshDeadline(res);
  const board=await res.json();
  if(board.stop!==code||!Array.isArray(board.arrivals)||!Number.isFinite(Date.parse(board.asOf)))throw Error('wrong board');
  return {...board,refreshDeadline:deadline};
 }finally{clearTimeout(timeout);parent.removeEventListener('abort',abort);}
}
let refreshSigner=null;
function setRefreshSigner(sign){refreshSigner=sign;refreshControl.setBypass(!!sign);}
const refreshControl=refreshLock($('bus-refresh'),{onBusy:busy=>$('arrivals-list').setAttribute('aria-busy',String(busy))});
async function refresh({manual=false}={}){
 clearTimeout(timer);controller?.abort();controller=null;const ticket=++seq,s=selected;if(!s){refreshControl.reset();return;}
 // A tab can sleep for hours. Don't flash an old board while refreshing.
 if(lastBoard&&(!lastBoard.asOf||Date.now()-Date.parse(lastBoard.asOf)>120000))lastBoard=null;
 syncEMTCredit();if(!s.members&&!liveCode(s)){refreshControl.reset();$('arrivals-list').replaceChildren();$('board-status').textContent=label.unavailable;return;}
 refreshControl.start();const ac=controller=new AbortController(),previous=lastBoard;
 let deadline=0;
 if(!previous){$('arrivals-list').replaceChildren();$('board-status').textContent=label.incoming;}
 try{
  const board=s.members?await collectHub(s,post=>fetchPost(post,ac.signal,manual),ac.signal,partial=>{
   if(ticket===seq&&!previous){lastBoard=partial;renderBoard(partial);}
  }):await fetchPost(s,ac.signal,manual);
  if(ticket!==seq||ac.signal.aborted)return;
  lastBoard=board;renderBoard(board);deadline=board.refreshDeadline||0;
 }catch{if(ticket===seq){lastBoard=null;syncEMTCredit();$('arrivals-list').replaceChildren();$('board-status').textContent=label.unavailable;}}
 finally{if(ticket===seq){controller=null;refreshControl.finish(deadline);if(!document.hidden)timer=setTimeout(refresh,s.members?45000:30000);}}
}
$('bus-refresh').addEventListener('click',()=>{if(refreshControl.available())void refresh({manual:true});});
document.addEventListener('visibilitychange',()=>{if(document.hidden){clearTimeout(timer);++seq;if(controller){controller.abort();controller=null;refreshControl.reset();}}else if(selected)void refresh();});
const nearbyLabels={
 es:['Paradas a menos de 200 m de la más cercana · Distancia desde tu ubicación','Cerrar','Sin destinos publicados'],
 en:['Stops within 200 m of the nearest stop · Distance from you','Close','No destinations published'],
 ru:['В радиусе 200 м от ближайшей остановки · Расстояние указано от тебя','Закрыть','Нет опубликованных направлений'],
 fr:['Arrêts dans un rayon de 200 m autour de l’arrêt le plus proche · Distance depuis votre position','Fermer','Aucune destination publiée'],
 uk:['У радіусі 200 м від найближчої зупинки · Відстань від тебе','Закрити','Немає опублікованих напрямків'],
 zh:['最近站点周围 200 米内的站点 · 显示距您的距离','关闭','暂无终点信息']
};
function fillNearby(){
 const [info,close,empty]=nearbyLabels[lang];$('near-info').textContent=info;$('near-close').setAttribute('aria-label',close);
 const list=$('near-list');list.replaceChildren();
 for(const {stop:s,meters} of nearStops){
  const button=make('button','near-stop');button.type='button';button.dataset.stop=s.id;
  const top=make('span','near-top');top.append(make('span','badge '+netColor(s),stopMeta(s)),
   make('span','distance',new Intl.NumberFormat(lang,{style:'unit',unit:meters>=1000?'kilometer':'meter',maximumFractionDigits:meters>=1000?1:0}).format(meters>=1000?meters/1000:meters)));
  button.append(top,make('strong','',s.name));
  const hints=topDirections(s);
  for(const h of hints)button.append(make('span','route-hint',h.lines.join(', ')+' → '+h.dest));
  if(!hints.length)button.append(make('span','route-hint',empty));
  button.addEventListener('click',()=>choose(s));list.append(button);
 }
}
$('near-close').addEventListener('click',()=>$('near-dialog').close());
$('near-dialog').addEventListener('click',e=>{if(e.target!==e.currentTarget)return;const b=e.currentTarget.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)e.currentTarget.close();});
$('locate-stop').addEventListener('click',()=>{if(!navigator.geolocation){$('bus-status').textContent=label.noGeo;return;}
 const epoch=++geoEpoch;$('locate-stop').disabled=true;
 navigator.geolocation.getCurrentPosition(p=>{if(epoch!==geoEpoch)return;$('locate-stop').disabled=false;
  const {latitude:lat,longitude:lon}=p.coords;nearStops=collapseNearby(nearby(physical,lat,lon),hubOwners);
  if(!nearStops.length){$('bus-status').textContent=label.none;return;}
  if(nearStops.length===1){choose(nearStops[0].stop);return;}hide();clearSearchStatus();fillNearby();$('near-dialog').showModal();
 },()=>{if(epoch===geoEpoch){$('locate-stop').disabled=false;$('bus-status').textContent=label.noGeo;}},{enableHighAccuracy:true,timeout:10000,maximumAge:30000});});
async function load(){
 loading=true;loadFailed=false;$('retry-stops').hidden=true;$('locate-stop').disabled=true;$('bus-status').textContent=label.loading;
 try{const res=await fetch('/api/bus/stops',{cache:'no-cache'});if(!res.ok)throw Error('catalogue');const catalogue=await res.json();physical=parseStops(catalogue);const hubs=buildHubs(physical,fold);hubOwners=hubs.owners;mapStops=hubs.display;stops=[...hubs.groups,...physical];sourceDates=catalogue.sources||{};showDates();if(!stops.length)throw Error('empty');
 $('locate-stop').disabled=false;if($('bus-search').value.trim())query();else clearSearchStatus();
 $('bus-selector').disabled=false;let saved='';try{saved=localStorage.getItem('anden-bus-last-stop')||'';}catch{}
 const linked=originalURL.searchParams.get('stop');
 const retired=hubs.retiredHubs.get(linked)||(!stopById(stops,linked)&&hubs.retiredHubs.get(saved));
 hasUserSelection=!!stopById(stops,saved)||!!hubs.retiredHubs.get(saved);
 const first=retired?.[0]||initialStop(stops,linked,saved);if(first)choose(first,false,false);
 if(retired?.length)openPicker(retired);
 // Start map last; map assets/tiles can fail without blocking typed lookup.
 void mapView.ready();
 }catch{loadFailed=true;$('bus-status').textContent=label.fail;$('retry-stops').hidden=false;}finally{loading=false;}
}
$('retry-stops').addEventListener('click',()=>{if(!loading)void load();});
function showShareMessage(key){
 shareMessage=key;$('share-status').textContent=key?translate(lang,key):'';$('share-status').hidden=!key;
}
$('share').addEventListener('click',async()=>{
 const button=$('share'),target=new URL(boardPath('bus',searchLocale),location.origin);
 if(selected)target.searchParams.set('stop',selected.id);
 const url=target.href;button.disabled=true;showShareMessage(null);$('share-link').hidden=true;
 try{
  if(typeof navigator.share==='function'){
   try{await navigator.share({title:'Andén',url});return;}
   catch(error){if(error.name==='AbortError')return;}
  }
  try{await navigator.clipboard.writeText(url);showShareMessage('shareCopied');}
  catch{const input=$('share-link');input.value=url;input.hidden=false;input.focus();input.select();showShareMessage('shareManual');}
 }finally{button.disabled=false;}
});
$('share-link').addEventListener('click',event=>event.target.select());
applyLang();
const ios=iosPlatform(navigator),standalone=matchMedia('(display-mode: standalone), (display-mode: window-controls-overlay)');
const isHomeScreen=()=>standalone.matches||navigator.standalone===true;
if(ios&&!isHomeScreen()){
 guide=iosInstallGuide(ios,$('ios-manual'),$('ios-banner'),$('ios-confirm'));
 guide.localize(lang);
}
subscriptions=initSubscriptions({network:'bus',selected:()=>null,language:()=>lang,ios,isHomeScreen,
 openPushInstallGuide:guide?from=>guide.open(from,{push:true}):null});
if('serviceWorker'in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
void load();
import('../device.mjs?v=113').then(({setupAdmin})=>setupAdmin(setRefreshSigner)).catch(()=>{});
