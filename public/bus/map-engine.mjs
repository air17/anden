import {zoomText} from './strings.mjs';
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
export async function mapEngine(container,callbacks){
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
   map=new L.Map(target,{maxZoom:19,minZoom:6,zoomControl:false,doubleClickZoom:false,scrollWheelZoom:true,wheelPxPerZoomLevel:180,zoomSnap:.25});map.setView([40.4168,-3.7038],13);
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
