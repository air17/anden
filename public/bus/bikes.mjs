import {bikeText} from './bike-copy.mjs';
import {fold} from './model.mjs';
const icon='<svg class="bike-glyph" aria-hidden="true"><use href="#bike-symbol"/></svg>';
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;};
export function stateLabel(row){
 if(row?.installed===false)return 'closed';
 if(row?.installed!==true||row.rent==null||row.returns==null)return 'unknown';
 return row.rent?(row.returns?'open':'rentOnly'):(row.returns?'returnOnly':'closed');
}
export function timely(feed,reported,now=Date.now()/1000){
 return Number.isFinite(feed)&&Number.isFinite(reported)&&now-feed>=-30&&now-feed<=120&&now-reported>=-30&&now-reported<=900;
}

export function bikeLayer(map,L,{lang,credit}){
 const $=id=>document.getElementById(id),toggle=$('bike-toggle'),listBtn=$('bike-list'),sheet=$('bike-sheet'),note=$('bike-note');
 // Dedicated Leaflet pane: pixel y, selection and clustering can never put
 // bicycles over the ordinary bus markerPane (600).
 const pane=map.createPane('biciStations');pane.style.zIndex='550';
 const markers=new L.LayerGroup().addTo(map);
 let enabled=true,paused=false,infos=[],infoAt=0,rows=new Map(),feedTime=0,statusAt=0;
 let infoError=false,statusError=false,infoReq=null,statusReq=null,timer=0,infoTimer=0,selected=null,listed=null,visible=[],epoch=0;
 try{enabled=localStorage.getItem('anden-bici-layer')!=='off';}catch{}
 const live=()=>enabled&&!paused&&!document.hidden;
 const t=()=>bikeText(lang());
 function labels(){
  const v=t();toggle.title=v.layer;toggle.setAttribute('aria-label',v.layer);toggle.setAttribute('aria-pressed',String(enabled));
  listBtn.title=v.list;listBtn.setAttribute('aria-label',v.list);listBtn.hidden=!enabled||!infos.length;
  note.textContent=enabled&&infoError?v.unavailable:'';
  credit(live()&&infos.length>0);
 }
 function hideSheet(){selected=null;listed=null;sheet.replaceChildren();sheet.hidden=true;clearTimeout(timer);timer=0;}
 function close(){hideSheet();draw();toggle.focus({preventScroll:true});}
 function closeButton(){const x=el('button','bike-close','×');x.type='button';x.setAttribute('aria-label',t().close);x.onclick=close;return x;}
 function frame(scroll){
  sheet.hidden=false;if(scroll){sheet.tabIndex=-1;sheet.focus({preventScroll:true});if(matchMedia('(max-width:720px)').matches)sheet.scrollIntoView({block:'nearest',behavior:'instant'});}
 }
 function list(items,scroll=true){
  hideSheet();listed=items;const v=t(),head=el('div','bike-sheet-head');head.append(el('strong','',v.list),closeButton());
  const input=el('input','bike-list-filter');input.type='search';input.placeholder=v.listFilter;input.setAttribute('aria-label',v.listFilter);
  const box=el('div','bike-choices');sheet.replaceChildren(head,input,box);
  function filter(){const q=fold(input.value);box.replaceChildren();
   for(const s of items.filter(s=>fold(s.code+' '+s.name).includes(q)).slice(0,80)){
    const b=el('button','bike-choice',(s.code?'№ '+s.code+' · ':'')+s.name);b.type='button';b.onclick=()=>pick(s);box.append(b);
   }if(!box.childElementCount)box.append(el('p','bus-note',v.noStations));
  }input.oninput=filter;filter();frame(scroll);
 }
 async function request(kind,ac){
  const timeout=setTimeout(()=>ac.abort(),8500);
  try{const r=await fetch('/api/bus/bikes/'+kind,{signal:ac.signal,cache:'no-store'});if(!r.ok)throw Error('source');const d=await r.json();
   if(!Array.isArray(d.stations)||!Number.isFinite(d.updated)||d.stations.length>4000)throw Error('feed');return d;
  }finally{clearTimeout(timeout);}
 }
 async function information(){
  if(!live()||infoReq)return;
  if(infos.length&&Date.now()-infoAt<1800000){clearTimeout(infoTimer);infoTimer=setTimeout(information,1800001-(Date.now()-infoAt));return;}
  const e=epoch,ac=infoReq=new AbortController();
  try{const d=await request('stations',ac);if(e!==epoch||!live())return;infos=d.stations;infoAt=Date.now();infoError=false;}
  catch{if(e!==epoch)return;infoError=true;}
  finally{if(infoReq===ac)infoReq=null;if(e===epoch){labels();draw();clearTimeout(infoTimer);if(live())infoTimer=setTimeout(information,infoError?60000:1800001);}}
 }
 function render(scroll=false){
  const s=selected;if(!s)return;const v=t(),r=rows.get(s.id),fresh=!!r&&timely(feedTime,r.at);
  // The live virtual parking feed may report last_reported=0. Its published
  // rent/return permissions describe the zone, not a timed inventory reading.
  const feedOnly=!!r&&s.virtual===true&&!r.at&&timely(feedTime,feedTime),access=fresh||feedOnly;
  const state=access?v[stateLabel(r)]:statusError?v.unavailable:statusReq&&!r?v.loading:r?.at?v.stale:v.unknown;
  const head=el('div','bike-sheet-head'),cap=el('span','bike-caption');cap.innerHTML=icon;cap.append('BiciMAD'+(s.code?' · № '+s.code:''));
  head.append(cap,el('span','bike-state '+(access&&stateLabel(r)==='open'?'good':''),state),closeButton());
  sheet.replaceChildren(head,el('h3','',s.name));
  const metrics=el('div','bike-metrics');
  function metric(val,name){const cell=el('div','bike-metric');cell.append(el('strong','',val??'—'),el('span','',name));metrics.append(cell);}
  metric(fresh?r.bikes:null,v.bikes);
  if(s.virtual===true)metric(access&&r.installed!=null&&r.returns!=null?(r.installed&&r.returns?v.allowed:v.denied):null,v.zone);
  else metric(fresh?r.docks:null,v.docks);
  sheet.append(metrics);
  const when=r?.at||(feedOnly?feedTime:0);
  const last=when?new Intl.DateTimeFormat(lang(),{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Madrid'}).format(new Date(when*1000)):'';
  const meta=[s.virtual===true?v.virtual:'',last?(feedOnly?v.feedUpdate:v.updated)+' · '+last:''].filter(Boolean).join(' · ');if(meta)sheet.append(el('small','bike-stamp',meta));
  frame(scroll);
 }
 function schedule(){clearTimeout(timer);if(live()&&selected)timer=setTimeout(()=>{if(live()&&selected)void availability();},30000);}
 async function availability(){
  if(!live()||!selected||statusReq)return;
  if(Date.now()-statusAt<25000){render();schedule();return;}
  const e=epoch,ac=statusReq=new AbortController();render();
  try{const d=await request('availability',ac);if(e!==epoch||!live())return;rows=new Map(d.stations.map(s=>[s.id,s]));feedTime=d.updated;statusAt=Date.now();statusError=false;}
  catch{if(e!==epoch)return;rows.clear();feedTime=0;statusAt=Date.now()-17000;statusError=true;}
  finally{if(statusReq===ac)statusReq=null;if(e===epoch&&selected){render();schedule();}}
 }
 function pick(s){if(!live())return;listed=null;selected=s;draw();render(true);void availability();}
 function draw(){
  markers.clearLayers();visible=[];if(!live()||!infos.length)return;
  const bounds=map.getBounds(),z=map.getZoom(),size=z<12?60:z<15?45:z<17?25:17,buckets=new Map();
  for(const s of infos){if(!bounds.contains([s.lat,s.lon]))continue;visible.push(s);
   const pt=map.project([s.lat,s.lon],z),k=Math.floor(pt.x/size)+':'+Math.floor(pt.y/size);let b=buckets.get(k);if(!b)buckets.set(k,b=[]);b.push(s);}
  for(const b of buckets.values()){
   const s=b[0],n=b.length,lat=b.reduce((v,a)=>v+a.lat,0)/n,lon=b.reduce((v,a)=>v+a.lon,0)/n,chosen=selected&&b.some(x=>x.id===selected.id);
   const node=el('span','bike-pin-face');node.innerHTML=icon;if(n>1)node.append(el('small','bike-group-count',String(n)));
   const title=n===1?'BiciMAD · '+s.code+' · '+s.name:'BiciMAD × '+n;
   const m=new L.Marker([lat,lon],{pane:'biciStations',keyboard:true,title,alt:title,icon:new L.DivIcon({className:'bike-pin'+(chosen?' picked':'')+(s.virtual&&n===1?' virtual':''),html:node,iconSize:[18,18],iconAnchor:[9,9]})}).addTo(markers);
   m.on('click',()=>{if(n===1)pick(s);else if(z<16)map.setView([lat,lon],Math.min(18,z+2));else list(b);});
  }
 }
 function stop(){++epoch;clearTimeout(infoTimer);infoReq?.abort();statusReq?.abort();infoReq=statusReq=null;hideSheet();markers.clearLayers();visible=[];labels();}
 function start(){labels();if(!live())return;draw();void information();}
 listBtn.onclick=()=>{if(live())list([...visible].sort((a,b)=>a.name.localeCompare(b.name,lang())));};
 toggle.onclick=()=>{enabled=!enabled;try{localStorage.setItem('anden-bici-layer',enabled?'on':'off');}catch{}if(enabled)start();else stop();};
 map.on('moveend zoomend resize',draw);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();else start();});
 start();
 return {suspend(){paused=true;stop();},resume(){paused=false;start();},language(){labels();if(selected)render();else if(listed)list(listed,false);},busPicked(){if(selected||listed){hideSheet();draw();}}};
}
