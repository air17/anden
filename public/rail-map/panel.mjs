import {mapEngine} from '../bus/map-engine.mjs';
import {bindQuickZoom} from '../bus/map-gestures.mjs';
import {zoomText} from '../bus/strings.mjs';
import {lineColor,applyLineColor} from '../line-colors.mjs?v=47';
import {railMapCopy} from './copy.mjs';

const upper=s=>String(s).toUpperCase();
const lineOrder=(a,b)=>(a==='R'&&b.startsWith('ML')?-1:b==='R'&&a.startsWith('ML')?1:a.localeCompare(b,'en',{numeric:true}));
const shown=id=>id.replace(/^C(\d+)([AB])$/,(_,n,a)=>'C'+n+a.toLowerCase());
// High-contrast map-only treatment of the gray official route colors.
const outlined=id=>id==='6'||/^C8[AB]?$/.test(id);
const mapColor=id=>outlined(id)?'#000000':lineColor(id);
const valid=s=>s&&Number.isFinite(s.lat)&&Number.isFinite(s.lon);
const positionKey=s=>valid(s)?[s.id,s.lat,s.lon].join(':'):null;
const node=(tag,cls)=>{const n=document.createElement(tag);if(cls)n.className=cls;return n;};
const link=(text,href)=>{const a=node('a');a.textContent=text;a.href=href;a.target='_blank';a.rel='noopener';return a;};
const dateLabel=d=>d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6);
const icons={station:'<rect x="5" y="3" width="14" height="15" rx="4"/><path d="M5 11h14M8 21l2-3m6 3-2-3M8 14h1m6 0h1"/>',
 me:'<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/>'};

export function railMapPanel({card,network,lang,stations,selected,select}){
 let styles=null;
 function loadStyle(){
  if(!styles)styles=new Promise((ok,fail)=>{
   const link=document.createElement('link');link.rel='stylesheet';link.href='/rail-map/style.css';link.dataset.mapStyleAnchor='';
   link.onload=ok;link.onerror=()=>{link.remove();styles=null;fail(Error('Rail map styles unavailable'));};
   document.head.append(link);
  });
  return styles;
 }
 const body=card.querySelector('#rail-map-body'),legend=node('div','rail-map-legend'),stage=node('div','rail-map-stage'),tools=node('div','rail-map-tools');
 const canvas=node('div','rail-map-canvas');canvas.id='rail-map';canvas.setAttribute('role','region');
 const message=node('p','rail-map-message');message.setAttribute('role','status');
 const retry=node('button','rail-map-retry');retry.type='button';retry.hidden=true;
 const credit=node('p','rail-map-credit');
 const controls={};for(const k of ['station','me']){
  const b=node('button');b.type='button';b.innerHTML='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[k]+'</svg>';
  tools.append(b);controls[k]=b;
 }
 stage.append(canvas,tools);body.replaceChildren(legend,stage,message,retry,credit);
 let attempts=0,engine=null,geom=null,building=false,failed=false,tilesBad=false,locating=false,locError=false,epoch=0;
 const drawn=new Map();
 let markers=null,paths=null,resetGesture=null,focusLine=null,myDot=null,frame=0,lastSelected=null,lastStations=null;
 const L=()=>engine.L,map=()=>engine.map;
 const text=()=>railMapCopy(lang());
 function setLabels(){
  const t=text();stage.querySelector('.rail-map-canvas').setAttribute('aria-label',t.title);
  for(const k of ['station','me']){controls[k].title=t[k];controls[k].setAttribute('aria-label',t[k]);}
  controls.station.disabled=!engine||!valid(selected());controls.me.disabled=!engine||locating;
  controls.me.setAttribute('aria-busy',String(locating));
  message.textContent=failed?t.error:locError?t.noGeo:tilesBad?t.tileError:'';
  retry.hidden=!failed;retry.textContent=t.retry;
  const zoom=zoomText[lang()]??zoomText.en;
  for(const [i,dir] of ['in','out'].entries()){const b=body.querySelector('.leaflet-control-zoom-'+dir);if(b){b.title=zoom[i];b.setAttribute('aria-label',zoom[i]);}}
  if(!geom)return;
  credit.replaceChildren();
  if(network==='metro')credit.append(link('Powered by CRTM','https://www.crtm.es/'),' · ',link(t.adapted,'https://www.crtm.es/licencia-de-uso/'));
  else credit.append(t.adapted+' · ',link('Renfe','https://data.renfe.com/es/dataset/horarios-cercanias'),' · ',link('CC BY 4.0','https://creativecommons.org/licenses/by/4.0/'));
  credit.append(' · '+geom.dates.map(dateLabel).join(' / '));
  legend.firstChild?.replaceChildren(t.all);
 }
 function boundsFor(id){
  const sections=id?geom.lines[id]:Object.values(geom.lines).flat();
  return new (L().LatLngBounds)(sections.flat());
 }
 function fit(id){map().stop();map().fitBounds(boundsFor(id),{padding:[16,16],maxZoom:15,animate:false});}
 function repaintRoutes(){
  paths.clearLayers();
  const ids=Object.keys(geom.lines).sort(lineOrder);
  if(focusLine){ids.splice(ids.indexOf(focusLine),1);ids.push(focusLine);}
  for(const id of ids){
   const active=!focusLine||id===focusLine;
   const opts={interactive:false,weight:active?4:2.5,opacity:active?.94:.22,smoothFactor:.5};
   if(active){
    const border=new (L().Polyline)(geom.lines[id],{...opts,color:'#ffffff',weight:outlined(id)?7:6,opacity:outlined(id)?1:.78}).addTo(paths);
    if(outlined(id)&&border.getElement())border.getElement().dataset.railOutline=id;
   }
   const p=new (L().Polyline)(geom.lines[id],{...opts,color:mapColor(id),opacity:active&&outlined(id)?1:opts.opacity}).addTo(paths);
   const element=p.getElement();if(element)element.dataset.railLine=id;
  }
 }
 function filter(id){
  focusLine=focusLine===id?null:id;
  for(const b of legend.children)b.setAttribute('aria-pressed',String((b.dataset.line||null)===focusLine));
  repaintRoutes();fit(focusLine);schedule();
 }
 function draw(){
  frame=0;if(!engine||!card.open||map().getContainer().dataset.quickZoomActive==='true')return;
  const visible=new Set();
  const bounds=map().getBounds().pad(.1),zoom=map().getZoom(),sel=String(selected()?.id);
  map().getContainer().dataset.mapZoom=String(zoom);
  for(const s of stations()){
   if(!valid(s)||!bounds.contains([s.lat,s.lon]))continue;
   const codes=[...new Set((s.lines||[]).map(upper))].filter(k=>Object.hasOwn(geom.lines,k));
   const current=String(s.id)===sel;
   if(focusLine&&!codes.includes(focusLine)&&!current)continue;
   const size=current?19:zoom>=14?14:zoom>=11?10:7,hit=zoom>=12?Math.max(size,24):size;
   const colors=codes.map(mapColor),key=String(s.id),signature=[current,size,...colors,s.lat,s.lon,s.name].join('|');
   visible.add(key);
   const existing=drawn.get(key);
   if(existing?.signature===signature)continue;
   if(existing)markers.removeLayer(existing.pin);
   const dot=node('span');dot.style.width=dot.style.height=size+'px';
   dot.style.setProperty('--station-lines',colors.length<2?(colors[0]||'#506578'):
    'conic-gradient('+colors.map((c,i)=>c+' '+i*100/colors.length+'% '+(i+1)*100/colors.length+'%').join(',')+')');
   const label=node('div','rail-map-station-label');label.textContent=s.name;label.setAttribute('aria-hidden','true');
   label.style.bottom='calc(50% + '+(size/2+(current?6:3))+'px)';
   const content=node('div','rail-map-pin-content');content.append(dot,label);
   const name=s.name+(codes.length?' · '+codes.map(shown).join(', '):'');
   const pin=new (L().Marker)([s.lat,s.lon],{title:name,alt:name,zIndexOffset:current?600:0,
    icon:new (L().DivIcon)({className:'rail-map-pin'+(current?' current':''),html:content,iconSize:[hit,hit],iconAnchor:[hit/2,hit/2]})}).addTo(markers);
   const button=pin.getElement();button.dataset.station=key;button.setAttribute('aria-label',name);
   const pick=()=>select(stations().find(row=>String(row.id)===key)??s);
   pin.on('click',pick);
   button.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();pick();}});
   drawn.set(key,{pin,signature});
  }
  for(const [key,{pin}] of drawn)if(!visible.has(key)){markers.removeLayer(pin);drawn.delete(key);}
 }
 function schedule(){if(card.open&&!frame)frame=requestAnimationFrame(draw);}
 function centerStation(zoom){
  const s=selected();if(!valid(s))return;map().setView([s.lat,s.lon],zoom,{animate:false});schedule();
 }
 function sync(){
  if(!engine)return;setLabels();
  if(!card.open)return;
  const position=positionKey(selected()),catalog=stations();
  if(position&&position!==lastSelected){
   lastSelected=position;
   if(focusLine&&!(selected().lines||[]).map(upper).includes(focusLine)){focusLine=null;buildLegend();repaintRoutes();}
   centerStation(14);
  }
  if(lastStations!==catalog){lastStations=catalog;repaintRoutes();}
  schedule();
 }
 function buildLegend(){
  legend.replaceChildren();
  for(const id of [null,...Object.keys(geom.lines).sort(lineOrder)]){
   const b=node('button',id?'line-badge':'rail-all');b.type='button';
   if(id){b.dataset.line=id;applyLineColor(b,id);if(outlined(id)){b.style.setProperty('--line','#000000');b.style.setProperty('--line-ink','#FFFFFF');}b.textContent=shown(id);}else b.textContent=text().all;
   b.setAttribute('aria-pressed',String(id===focusLine));b.addEventListener('click',()=>filter(id));legend.append(b);
  }
 }
 async function open(){
  if(!card.open)return;
  if(engine){map().invalidateSize({animate:false,pan:false});sync();return;}
  if(building)return;
  building=true;failed=false;setLabels();body.setAttribute('aria-busy','true');
  try{
   // Statically pinned geometry. Never generate paths by connecting station dots.
   const source=network==='metro'?'./metro-geometry.mjs':'./renfe-geometry.mjs';
   const url=new URL(source,import.meta.url);
   if(attempts)url.searchParams.set('retry',String(attempts));
   const [data]=await Promise.all([import(url.href),loadStyle()]);
   if(!card.open)return;
   geom=data.default;engine=await mapEngine(stage.querySelector('.rail-map-canvas'),{lang,visible:()=>card.open});
   if(!engine)return;
   const {L:lib,map:m,tiles}=engine;
   resetGesture=bindQuickZoom(m,lib,tiles);paths=new lib.LayerGroup().addTo(m);markers=new lib.LayerGroup().addTo(m);
   let loaded=false,errors=0;
   tiles.on('tileload',()=>{loaded=true;if(tilesBad){tilesBad=false;setLabels();}});
   tiles.on('tileerror',()=>{if(!loaded&&++errors===2){tilesBad=true;setLabels();}});
   m.on('moveend zoomend resize quickzoomend',schedule);
   buildLegend();repaintRoutes();setLabels();lastStations=stations();lastSelected=positionKey(selected());
   if(valid(selected()))centerStation(13);else fit(null);
   schedule();
  }catch{
   try{engine?.map.remove();}catch{}engine=null;geom=null;failed=true;attempts++;drawn.clear();legend.replaceChildren();credit.replaceChildren();
  }finally{building=false;body.setAttribute('aria-busy','false');setLabels();}
 }
 function close(){++epoch;locating=false;locError=false;resetGesture?.();engine?.map.stop();if(frame)cancelAnimationFrame(frame);frame=0;}
 controls.station.onclick=()=>{if(engine&&card.open)centerStation(Math.max(map().getZoom(),16));};
 controls.me.onclick=()=>{
  if(!engine||!card.open||locating)return;
  const ticket=++epoch;locating=true;locError=false;setLabels();
  const error=()=>{if(ticket===epoch&&card.open){locating=false;locError=true;setLabels();}};
  if(!navigator.geolocation){error();return;}
  try{navigator.geolocation.getCurrentPosition(({coords})=>{
   if(ticket!==epoch||!card.open)return;
   const {latitude:lat,longitude:lon}=coords;
   if(!Number.isFinite(lat)||!Number.isFinite(lon)){error();return;}
   if(myDot)myDot.setLatLng([lat,lon]);else myDot=new (L().Marker)([lat,lon],{interactive:false,keyboard:false,zIndexOffset:650,
    icon:new (L().DivIcon)({className:'rail-map-position',iconSize:[16,16],iconAnchor:[8,8]})}).addTo(map());
   map().setView([lat,lon],Math.max(map().getZoom(),15),{animate:false});locating=false;setLabels();
  },error,{enableHighAccuracy:true,maximumAge:30000,timeout:10000});}catch{error();}
 };
 retry.onclick=open;
 setLabels();
 return {open,close,sync,language(){setLabels();schedule();}};
}
