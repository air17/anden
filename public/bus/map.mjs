import {dictionary,zoomText} from './strings.mjs';
import {bikeLayer} from './bikes.mjs';
import {bindQuickZoom} from './map-gestures.mjs';
// The map is a progressive enhancement: the board/search never depends on Leaflet or tiles.
const MODERN='2.0.0-beta.6',LEGACY='1.9.4';
async function configuredVersion(){
 try{
  const res=await fetch('/api/bus/map-config',{cache:'no-store',signal:AbortSignal.timeout(2500)});
  if(!res.ok)throw Error('map config');
  const data=await res.json();return data.version===MODERN?MODERN:LEGACY;
 }catch{return LEGACY;} // Keep the map working when configuration is unavailable.
}
function stylesheet(version){
 const href=version===MODERN?'/bus/vendor/leaflet2/leaflet.css':'/bus/vendor/leaflet.css';
 const link=document.createElement('link');link.rel='stylesheet';link.href=href;link.dataset.leafletStyle=version;
 const ready=new Promise((ok,fail)=>{link.onload=ok;link.onerror=fail;});
 const anchor=document.querySelector('[data-map-style-anchor]');if(anchor)anchor.before(link);else document.head.append(link);
 return {link,ready};
}
async function loadLibrary(version){
 if(version===MODERN){
  const lib=await import('/bus/vendor/leaflet2/leaflet.js');
  if(lib.version!==MODERN)throw Error('unexpected map version');
  return lib;
 }
 if(window.L?.version!==LEGACY)await new Promise((ok,fail)=>{
  const s=document.createElement('script');s.src='/bus/vendor/leaflet.js';
  s.onload=ok;s.onerror=()=>{s.remove();fail(Error('Leaflet unavailable'));};document.head.append(s);
 });
 if(window.L?.version!==LEGACY)throw Error('unexpected map version');
 return window.L;
}
async function mapEngine(container,callbacks){
 const version=await configuredVersion();
 if(!callbacks.visible())return null;
 let target=container;const pristine=container.cloneNode(false);
 for(const candidate of version===MODERN?[MODERN,LEGACY]:[LEGACY]){
  let map=null;
  for(const old of document.querySelectorAll('link[data-leaflet-style]'))old.remove();
  const {link,ready}=stylesheet(candidate);
  let timeout;
  try{
   const deadline=new Promise((_,fail)=>{timeout=setTimeout(()=>fail(Error('Map engine timeout')),8000);});
   const [L]=await Promise.race([Promise.all([loadLibrary(candidate),ready]),deadline]);
   if(!callbacks.visible()){link.remove();return null;}
   // Both 1.9 and 2.0 export these constructors; no deprecated factories.
   map=new L.Map(target,{maxZoom:19,minZoom:6,zoomControl:false,doubleClickZoom:false,scrollWheelZoom:false,zoomSnap:.25});map.setView([40.4168,-3.7038],13);
   const ZoomControl=L.ZoomControl||L.Control.Zoom;const [zoomInTitle,zoomOutTitle]=zoomText[callbacks.lang()]??zoomText.en;new ZoomControl({position:'topright',zoomInTitle,zoomOutTitle}).addTo(map);
   // Keep one visible attribution and send the origin/referrer required by the tile policy.
   const tiles=new L.TileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,referrerPolicy:'strict-origin-when-cross-origin',attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
   target.dataset.leafletVersion=candidate;
   return {L,map,tiles};
  }catch(error){
   link.remove();try{map?.remove();}catch{}
   if(candidate===LEGACY)throw error;
   if(!callbacks.visible())return null;
   // A partially initialized 2.0 container must never be reused by 1.9.
   const clean=pristine.cloneNode(false);
   target.replaceWith(clean);target=clean;
  }finally{clearTimeout(timeout);}
 }
 return null;
}
export async function makeMap(container,stops,callbacks){
 const engine=await mapEngine(container,callbacks);
 if(!engine)return null;
 const {L,map,tiles}=engine;
 const resetQuickZoom=bindQuickZoom(map,L,tiles);
 let errors=0,loaded=false;
 tiles.on('tileload',()=>{loaded=true;callbacks.tileError(false);});
 tiles.on('tileerror',()=>{if(!loaded&&++errors>=2)callbacks.tileError(true);});
 const bikes=bikeLayer(map,L,{lang:callbacks.lang,credit:callbacks.bikeCredit});
 const group=new L.LayerGroup().addTo(map);let selected=null,selectedPost=null,raf=0,paused=false,view=null,positionDot=null;
 function draw(){
  raf=0;if(paused||map.getContainer().dataset.quickZoomActive==='true')return;map.getContainer().dataset.mapZoom=String(map.getZoom());group.clearLayers();const buckets=new Map(),bounds=map.getBounds().pad(.08),z=map.getZoom(),step=z<12?55:z<15?39:z<17?25:17;
  for(const s of selectedPost?[...stops,selectedPost]:stops){
   if(!bounds.contains([s.lat,s.lon]))continue;
   const p=map.project([s.lat,s.lon],z);const key=s.id===selected?'selected':Math.floor(p.x/step)+':'+Math.floor(p.y/step);
   let b=buckets.get(key);if(!b)buckets.set(key,b=[]);b.push(s);
  }
  const regionalName=dictionary(callbacks.lang()).regional;
  for(const b of buckets.values()){
   const single=b.length===1,s=b[0],lat=b.reduce((n,x)=>n+x.lat,0)/b.length,lon=b.reduce((n,x)=>n+x.lon,0)/b.length;
   const color=b.some(x=>x.network!==s.network)||s.network==='mixed'?'mixed':s.network==='6'?'blue':'green';
   const node=document.createElement('i');node.className=color;
   if(!single)node.textContent=String(b.length);
   else if(Number.isFinite(s.bearing)){node.innerHTML='<svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true"><path fill="white" d="M8 1 14 14 8 11 2 14z"/></svg>';node.firstChild.style.transform='rotate('+s.bearing+'deg)';}
   else if(s.members){node.innerHTML='<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path fill="none" stroke="white" stroke-width="1.5" stroke-linecap="round" d="M3 5h10M3 8h10M3 11h10"/></svg>';}
   const size=single?(s.id===selected?29:22):Math.min(43,27+Math.floor(Math.log2(b.length))*2);
   const name=single?(s.members?s.name:(s.network==='6'?'EMT':regionalName)+' '+s.code+' · '+s.name):b.length+' · '+callbacks.stopsText();
   const marker=new L.Marker([lat,lon],{title:name,alt:name,zIndexOffset:selected===s.id?500:0,icon:new L.DivIcon({className:'bus-pin'+(single&&s.members?' hub-pin':'')+(s.id===selected?' selected':''),html:node,iconSize:[size,size],iconAnchor:[size/2,size/2]})}).addTo(group);
   marker.on('click',()=>{if(single){callbacks.select(s);return;}
    // At a shared interchange physical posts can be at identical coordinates.
    if(z>=18||b.every(x=>Math.abs(x.lat-lat)<.00001&&Math.abs(x.lon-lon)<.00001)){callbacks.choose(b);return;}
    map.setView([lat,lon],Math.min(z+2,19));
   });
  }
 }
 function paint(){if(!paused&&!raf&&map.getContainer().dataset.quickZoomActive!=='true')raf=requestAnimationFrame(draw);}
 map.on('zoom',()=>{map.getContainer().dataset.mapZoom=String(map.getZoom());});
 map.on('moveend zoomend resize quickzoomend',paint);paint();
 return {
  focus(s,minimumZoom=16){bikes.busPicked();selected=s.id;selectedPost=s.hubId?s:null;map.setView([s.lat,s.lon],Math.max(map.getZoom(),minimumZoom),{animate:false});paint();},
  near(lat,lon){
   if(positionDot)positionDot.setLatLng([lat,lon]);
   else positionDot=new L.Marker([lat,lon],{interactive:false,keyboard:false,zIndexOffset:600,icon:new L.DivIcon({className:'location-dot',iconSize:[16,16],iconAnchor:[8,8]})}).addTo(map);
   map.setView([lat,lon],Math.max(map.getZoom(),16),{animate:false});paint();
  },
  suspend(){resetQuickZoom();bikes.suspend();map.stop();view={center:map.getCenter(),zoom:map.getZoom()};paused=true;},
  resume(){paused=false;map.invalidateSize({animate:false,pan:false});if(view){map.setView(view.center,view.zoom,{animate:false});view=null;}bikes.resume();paint();},
  repaint(){
   const labels=zoomText[callbacks.lang()]??zoomText.en;
   for(const [i,dir] of ['in','out'].entries()){const button=map.getContainer().querySelector('.leaflet-control-zoom-'+dir);if(button){button.title=labels[i];button.setAttribute('aria-label',labels[i]);}}
   paint();bikes.language();
  }
 };
}
