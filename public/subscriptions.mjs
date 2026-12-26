import {boardPath} from './seo-locale.mjs';
import {subscriptionWords} from './subscription-i18n.mjs?v=96';
import {iosPushExplanation} from './install-ios.mjs?v=96';
import {applyLineColor} from './line-colors.mjs?v=47';

export const SUBSCRIPTIONS_KEY='anden-subscriptions-v2';
const LEGACY_KEY='anden-favorites-v1';
const PUSH_KEY='anden-push-v1';
export const HOUR=3600000, WEEK=7*24*HOUR, VIEW_MS=10000;
export const emptySubscriptions=()=>({stations:{},lines:{},addedLines:{},removedLines:{},removed:{},views:{}});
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
export function addStationSubscription(state,network,station,auto=false){
 const key=stationKey(network,station.id);
 if(state.stations[key])return false;
 if(auto&&state.removed[key])return false;
 state.stations[key]=stationRecord(network,station,auto);
 if(!auto)for(const line of state.stations[key].lines)restoreLine(state,network,line);
 delete state.removed[key];delete state.views[key];
 return true;
}
export function removeStationSubscription(state,key){
 if(!state.stations[key])return;
 delete state.stations[key];delete state.views[key];state.removed[key]=true;
}
// Only reconcile the network covered by a successful complete catalog response.
// This must never run on an empty/error response or a cached fallback.
export function reconcileCatalog(state,network,stations){
 if(!Array.isArray(stations)||!stations.length||stations.some(s=>!s||!/^\d+$/.test(String(s.id))||typeof s.name!=='string'||!Array.isArray(s.lines)))return false;
 const byId=new Map(stations.map(station=>[String(station.id),station]));
 let changed=false;
 for(const [key,watch] of Object.entries(state.stations)){
  if(watch.network!==network)continue;
  const station=byId.get(watch.id);
  if(!station){delete state.stations[key];delete state.views[key];changed=true;continue;}
  const lines=lineCodes(network,station.lines);
  if(watch.name!==station.name||JSON.stringify(watch.lines)!==JSON.stringify(lines)){
   watch.name=station.name;watch.lines=lines;changed=true;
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
 return visits.length>=4&&addStationSubscription(state,network,station,true);
}
export function derivedLines(state){
 const lines=new Map();
 for(const station of Object.values(state.stations)){
  for(const line of station.lines){
   const key=stationKey(station.network,line);
   lines.set(key,{key,network:station.network,line});
  }
 }
 for(const key of Object.keys(state.addedLines??{})){
  const [network,line]=key.split(':');lines.set(key,{key,network,line});
 }
 // A parent subscription matches both branches on the server. If another
 // subscription exposes branches, replace the parent with both known branch
 // watches, so muting a branch cannot be bypassed by the parent. Retain the
 // split when that other station disappears if a branch preference exists.
 for(const family of ['C4','C8']){
  const parent=stationKey('renfe',family),branches=['a','b'].map(suffix=>family+suffix);
  if(!lines.has(parent))continue;
  const branchKeys=branches.map(line=>stationKey('renfe',line));
  if(!branchKeys.some(key=>lines.has(key)||Object.hasOwn(state.lines,key)||state.removedLines?.[key]))continue;
  lines.delete(parent);
  branches.forEach((line,i)=>lines.set(branchKeys[i],{key:branchKeys[i],network:'renfe',line}));
 }
 return [...lines.values()].filter(item=>!state.removedLines?.[item.key]&&(!state.removedLines?.[stationKey(item.network,lineFamily(item.network,item.line))]||state.addedLines?.[item.key])).map(item=>{
  const family=stationKey(item.network,lineFamily(item.network,item.line));
  return {...item,enabled:(state.lines[item.key]??state.lines[family])!==false};
 }).sort((a,b)=>a.network.localeCompare(b.network)||a.line.localeCompare(b.line,undefined,{numeric:true}));
}
function restoreLine(state,network,code){
 const family=lineFamily(network,code),familyKey=stationKey(network,family);
 if(network==='renfe'&&['C4','C8'].includes(family)){
  if(code===family){
   for(const suffix of ['a','b'])delete state.removedLines[familyKey+suffix];
  }else if(state.removedLines[familyKey]){
   delete state.removedLines[familyKey];
   for(const suffix of ['a','b'])if(family+suffix!==code&&!state.addedLines[familyKey+suffix])state.removedLines[familyKey+suffix]=true;
  }
 }
 delete state.removedLines[stationKey(network,code)];
}
export function addLineSubscription(state,network,line){
 const code=lineCodes(network,[line])[0];if(!code)return;
 const key=stationKey(network,code);restoreLine(state,network,code);state.addedLines[key]=true;state.lines[key]=true;
}
export function removeLineSubscription(state,key){
 delete state.addedLines[key];state.removedLines[key]=true;
}
export const watches=state=>({
 stations:Object.entries(state.stations).filter(([,station])=>station.enabled!==false).map(([key])=>key).sort(),
 lines:derivedLines(state).filter(line=>line.enabled).map(line=>line.key).sort(),
});
export function orderLineChoices(state,network,codes){
 const enabled=new Set(watches(state).lines);
 const rank=code=>enabled.has(stationKey(network,code))||enabled.has(stationKey(network,lineFamily(network,code)));
 return [...codes].sort((a,b)=>Number(rank(b))-Number(rank(a))||String(a).localeCompare(String(b),undefined,{numeric:true}));
}
function read(key,fallback){
 try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}
}
function save(key,value){localStorage.setItem(key,JSON.stringify(value));}
export function readSubscriptionState(){
 const current=read(SUBSCRIPTIONS_KEY,null),legacy=current===null?read(LEGACY_KEY,null):null;
 const stored=current??legacy??{},result=emptySubscriptions();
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
 for(const field of ['addedLines','removedLines'])for(const [key,value] of entries(stored[field])){
  const [network,code,...extra]=key.split(':');if(!extra.length&&value===true&&['metro','renfe'].includes(network)&&lineCodes(network,[code])[0]===code)result[field][key]=true;
 }
 if(legacy!==null){try{save(SUBSCRIPTIONS_KEY,result);}catch{/* Continue with readable legacy data. */}}
 return result;
}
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
export function initSubscriptions({network,selected,language,select,ios=null,isHomeScreen=()=>false,openPushInstallGuide=null,onOrderChange=()=>{}}){
 const button=document.getElementById('subscriptions-button'),stationToggle=document.getElementById('subscription-toggle');
 const dialog=document.getElementById('subscriptions-dialog');
 const title=dialog.querySelector('h2'),content=dialog.querySelector('.subscriptions-content'),toast=document.getElementById('subscriptions-status');
 const close=dialog.querySelector('.close');
 let lineNetwork=network==='renfe'?'renfe':'metro',config=null,loadingConfig=false,operation=false,error=false,queue=Promise.resolve(),timer=null,toastTimer=null;
 let closing=false;
 const catalogCodes=new Set();
 let local=readSubscriptionState();
 const visitsBefore=JSON.stringify(local.views);pruneViews(local);
 if(JSON.stringify(local.views)!==visitsBefore){try{save(SUBSCRIPTIONS_KEY,local);}catch{}}
 const t=()=>subscriptionWords(language());
 const iosBrowser=()=>!!ios&&!isHomeScreen();
 const canPush=()=>!iosBrowser()&&ios?.pushSupport!=='unsupported'&&supported();
 const statusText=(key,copy)=>key==='iosInstall'||key==='oldIos'?iosPushExplanation(ios,language()):copy[key];
 function current(){local=readSubscriptionState();return local;}
 function update(change){
  const next=current();change(next);try{save(SUBSCRIPTIONS_KEY,next);}catch{error=true;render();return false;}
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
 function changeWatch(change){if(update(change)){onOrderChange();sync();}}
 function rowButton(text,action,cls='subscriptions-secondary'){
  const node=element('button',cls,text);node.type='button';node.addEventListener('click',action);return node;
 }
 function toggle(name,enabled,action){
  const label=element('label','subscriptions-toggle');const input=element('input');input.type='checkbox';input.checked=enabled;
  input.setAttribute('aria-label',t().alerts+': '+name);input.addEventListener('change',()=>action(input.checked));
  label.title=input.getAttribute('aria-label');label.append(input);return label;
 }
 function trashIcon(){
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
  for(const [key,value] of Object.entries({width:'19',height:'19',viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false'}))svg.setAttribute(key,value);
  path.setAttribute('d','M4 7h16M9 7V4h6v3m-9 0 1 13h10l1-13m-8 3v7m4-7v7');
  svg.append(path);return svg;
 }
 function stationMeta(watch,copy){
  const meta=element('span','subscriptions-meta');
  for(const line of watch.lines){const badge=element('span','line-badge',line);applyLineColor(badge,line);meta.append(badge);}
  meta.append(element('small','',labelOfNetwork(watch.network)+(watch.auto?' · '+copy.added:'')));
  return meta;
 }
 function render(){
  const s=current(),copy=t(),station=selected(),key=station?stationKey(network,station.id):null,active=!!key&&!!s.stations[key];
  // The global list button is never a toggle, even when the current station
  // appears in the list. Keep the station bell in sync across browser tabs.
  button.setAttribute('aria-label',copy.title);button.title=copy.title;
  if(stationToggle&&station){
   stationToggle.setAttribute('aria-pressed',String(active));
   const action=(active?copy.removeLabel:copy.add)+': '+station.name;
   stationToggle.setAttribute('aria-label',action);stationToggle.title=action;
  }
  title.textContent=copy.title;close.setAttribute('aria-label',copy.close);
  if(!dialog.open||closing)return;
  // Keep the scroll position and control focus during asynchronous updates.
  const focusKey=document.activeElement?.dataset.subscriptionFocus,scrollTop=content.scrollTop;
  const items=Object.entries(s.stations).sort(([,a],[,b])=>a.network.localeCompare(b.network)||a.name.localeCompare(b.name,undefined,{sensitivity:'base'}));
  const settings=document.createDocumentFragment(),push=element('section','subscriptions-section subscriptions-push');
  push.append(element('p','subscriptions-note',copy.note));
  const p=read(PUSH_KEY,null),keyStatus=status();
  if(keyStatus)push.append(element('p','subscriptions-note',statusText(keyStatus,copy)));
  const guide=iosBrowser()&&!!openPushInstallGuide;
  const activating=guide||!p?.active;
  const openGuide=()=>closeDrawer(()=>openPushInstallGuide(button));
  const activate=rowButton(activating?copy.activate:copy.deactivate,guide?openGuide:activating?activatePush:deactivatePush,'subscriptions-primary');
  if(guide){activate.setAttribute('aria-haspopup','dialog');activate.setAttribute('aria-controls','ios-install-guide');}
  activate.dataset.subscriptionFocus='push';
  activate.disabled=!guide&&(operation||p?.pendingDelete||(activating&&(!canPush()||permission()==='denied'||!config?.enabled)));
  push.append(activate);
  if(error){
   const retry=rowButton(copy.retry,()=>{error=false;fetchConfig();if(p?.active||p?.pendingDelete)sync();},'subscriptions-secondary');retry.dataset.subscriptionFocus='retry';push.append(retry);
  }
  settings.append(push);
  const stationSection=element('section','subscriptions-section');
  stationSection.append(element('h3','',copy.stations+' · '+items.length));
  if(!items.length)stationSection.append(element('p','subscriptions-note',copy.empty));
  function removeControl(key,label,fn){
   const b=rowButton('',fn,'subscriptions-remove');b.title=label;b.setAttribute('aria-label',label);b.dataset.subscriptionFocus='remove:'+key;b.append(trashIcon());return b;
  }
  for(const [id,watch] of items){
   const row=element('div','subscriptions-row'+(id===key?' is-current':''));let name;
   if(watch.network===network)name=rowButton('',()=>closeDrawer(()=>select(watch)),'subscriptions-station');
   else {
    name=element('a','subscriptions-station');name.href=boardPath(watch.network,document.documentElement.dataset.seoLanguage)+'?station='+encodeURIComponent(watch.id);
    name.addEventListener('click',event=>{
     if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
     event.preventDefault();const href=name.href;closeDrawer(()=>location.assign(href));
    });
   }
   name.setAttribute('aria-label',watch.name);if(id===key)name.setAttribute('aria-current','true');
   name.append(element('span','subscriptions-name',watch.name+' ›'),stationMeta(watch,copy));name.dataset.subscriptionFocus='open:'+id;
   const alert=toggle(watch.name+' · '+labelOfNetwork(watch.network),watch.enabled!==false,v=>changeWatch(s=>{if(s.stations[id])s.stations[id].enabled=v;}));
   alert.firstChild.dataset.subscriptionFocus='station:'+id;
   row.append(name,alert,removeControl(id,copy.removeLabel+': '+watch.name,()=>changeWatch(s=>removeStationSubscription(s,id))));
   stationSection.append(row);
  }
  settings.append(stationSection);
  const ls=element('section','subscriptions-section'),tabs=element('div','subscriptions-tabs');
  ls.append(element('h3','',copy.lines),tabs);tabs.setAttribute('role','group');tabs.setAttribute('aria-label',copy.lines);
  for(const net of ['metro','renfe']){
   const b=rowButton(labelOfNetwork(net),()=>{lineNetwork=net;render();},'');b.setAttribute('aria-pressed',String(net===lineNetwork));b.dataset.subscriptionFocus='network:'+net;tabs.append(b);
  }
  const lines=derivedLines(s).filter(it=>it.network===lineNetwork).sort((a,b)=>Number(b.enabled)-Number(a.enabled)||a.line.localeCompare(b.line,undefined,{numeric:true}));
  for(const item of lines){
   const row=element('div','subscriptions-row'),info=element('div','subscriptions-line'),badge=element('span','line-badge',item.line);
   applyLineColor(badge,item.line);info.append(badge,element('small','',labelOfNetwork(lineNetwork)));
   const alert=toggle(labelOfNetwork(lineNetwork)+' '+item.line,item.enabled,v=>changeWatch(s=>{s.lines[item.key]=v;}));alert.firstChild.dataset.subscriptionFocus='line:'+item.key;
   row.append(info,alert,removeControl(item.key,copy.remove+': '+labelOfNetwork(lineNetwork)+' '+item.line,()=>changeWatch(s=>removeLineSubscription(s,item.key))));
   ls.append(row);
  }
  const choices=element('div','subscriptions-choices');ls.append(element('span','subscriptions-caption',copy.addLine),choices);
  // Include known lines for either board offline; resolve any newly catalogued codes as well.
  const defaults=lineNetwork==='metro'?['1','2','3','4','5','6','7','8','9','10','11','12','ML1','ML2','ML3','R']:['C1','C2','C3','C4a','C4b','C5','C7','C8a','C8b','C9','C10'];
  const available=lineCodes(lineNetwork,[...defaults,...(lineNetwork===network?catalogCodes:[])]).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
  for(const line of available){
   if(lines.some(it=>it.line===line||(lineNetwork==='renfe'&&it.line===lineFamily(lineNetwork,line))))continue;
   const btn=rowButton('',()=>changeWatch(s=>addLineSubscription(s,lineNetwork,line)),'subscriptions-chip');
   btn.dataset.subscriptionFocus='add:'+stationKey(lineNetwork,line);btn.setAttribute('aria-label',copy.addLine+': '+labelOfNetwork(lineNetwork)+' '+line);
   const badge=element('span','line-badge',line);applyLineColor(badge,line);btn.append(badge,element('span','','+'));choices.append(btn);
  }
  settings.append(ls,element('p','subscriptions-note subscriptions-auto',copy.auto));
  content.replaceChildren(settings);
  if(focusKey){
   const nodes=Array.from(content.querySelectorAll('[data-subscription-focus]'));
   const fallback=focusKey.startsWith('add:')?'line:'+focusKey.slice(4):focusKey.startsWith('remove:')?'add:'+focusKey.slice(7):'';
   (nodes.find(el=>el.dataset.subscriptionFocus===focusKey)||nodes.find(el=>el.dataset.subscriptionFocus===fallback)||close).focus({preventScroll:true});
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
 stationToggle?.addEventListener('click',()=>{
  const station=selected(),key=stationKey(network,station.id);cancelView();
  if(update(s=>{
   if(s.stations[key]){removeStationSubscription(s,key);toast.hidden=true;}
   else addStationSubscription(s,network,station);
  })){onOrderChange();sync();}
 });
 button.addEventListener('click',()=>{cancelView();lineNetwork=network==='renfe'?'renfe':'metro';dialog.showModal();render();fetchConfig();if(read(PUSH_KEY,null)?.pendingDelete)sync();});
 // Keep the native modal (including its focus trap) open until the exit
 // animation completes. Use the current transform even if opening is unfinished.
 function closeDrawer(after){
  if(!dialog.open||closing)return;
  closing=true;
  let timeout;
  function finish(){
   clearTimeout(timeout);dialog.removeEventListener('animationend',onEnd);
   dialog.removeEventListener('animationcancel',onEnd);
   dialog.close();dialog.classList.remove('is-closing');
   dialog.style.removeProperty('--subscriptions-exit-from');closing=false;
   after?.();
  }
  function onEnd(event){if(event.target===dialog&&event.animationName==='subscriptions-exit')finish();}
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){finish();return;}
  dialog.style.setProperty('--subscriptions-exit-from',getComputedStyle(dialog).transform);
  dialog.addEventListener('animationend',onEnd);dialog.addEventListener('animationcancel',onEnd);
  dialog.classList.add('is-closing');
  // Fallback if the animation event is lost (e.g. backgrounded browser).
  timeout=setTimeout(finish,300);
 }
 close.addEventListener('click',()=>closeDrawer());
 dialog.addEventListener('cancel',event=>{event.preventDefault();closeDrawer();});
 dialog.addEventListener('click',event=>{if(closing){event.preventDefault();event.stopImmediatePropagation();}},true);
 dialog.addEventListener('click',event=>{if(event.target===dialog){const rect=dialog.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)closeDrawer();}});
 window.addEventListener('storage',event=>{if(event.key===SUBSCRIPTIONS_KEY){render();onOrderChange();sync();}else if(event.key===PUSH_KEY)render();});
 window.addEventListener('online',()=>{sync();if(dialog.open)fetchConfig();});
 function cancelView(){clearTimeout(timer);timer=null;}
 document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelView();});
 // Any opened modal obscures the station board; do not score that view.
 const observer=new MutationObserver(records=>{if(records.some(r=>r.type==='attributes'&&r.target.matches('dialog[open]')))cancelView();});
 observer.observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});
 function startView(){
  cancelView();const station=selected();if(!station||!stationToggle)return;const key=stationKey(network,station.id);
  if(document.hidden||document.querySelector('dialog[open]')||current().stations[key]||current().removed[key])return;
  timer=setTimeout(()=>{
   timer=null;if(document.hidden||document.querySelector('dialog[open]')||stationKey(network,selected().id)!==key)return;
   let added=false;if(update(s=>{added=recordView(s,network,selected());})&&added){announce(station);onOrderChange();sync();}
  },VIEW_MS);
 }
 function catalog(stations){
  if(Array.isArray(stations))for(const station of stations)for(const code of lineCodes(network,station?.lines))catalogCodes.add(code);
  const s=current();
  if(reconcileCatalog(s,network,stations)){try{save(SUBSCRIPTIONS_KEY,s);sync();}catch{error=true;}}
  render();
 }
 render();button.disabled=false;if(read(PUSH_KEY,null)?.active||read(PUSH_KEY,null)?.pendingDelete)sync();
 return {render,startView,cancelView,catalog,sync,orderedLines(lines){return orderLineChoices(current(),network,lines);}};
}
