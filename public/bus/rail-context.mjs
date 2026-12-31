import {boardPath} from '../seo-locale.mjs';
// Full-colour station links centered at their geographic point. Only
// the visible badge is a hit target, not the entire pane or a larger halo.
export const STATION_NAME_ZOOM=16;
const CONTEXT_HIDE_ZOOM=19;
const catalogues={metro:'/api/stations',renfe:'/api/renfe/stations'};
export function railContext(map,L,primary,visible,activeStations=()=>[]){
 const pane=map.createPane('railContext');pane.style.zIndex='350';pane.style.pointerEvents='none';
 const titlePane=map.createPane('railContextNames');titlePane.style.zIndex='345';titlePane.style.pointerEvents='none';
 const group=new L.LayerGroup().addTo(map),rows=new Map(),pending=new Set();let frame=0;
 function paint(){
  frame=0;if(!visible()||map.getContainer().dataset.quickZoomActive==='true')return;
  const focus=map.getContainer().contains(document.activeElement)&&document.activeElement.closest('.context-symbol')?.getAttribute('href');
  group.clearLayers();const z=map.getZoom(),names=z>=STATION_NAME_ZOOM;
  map.getContainer().classList.toggle('show-station-names',names);
  // At maximum detail, leave the map to its primary transport network.
  if(z>=CONTEXT_HIDE_ZOOM)return;
  const bounds=map.getBounds().pad(.1);
  const cells=new Set(),labels=[];
  for(const s of activeStations())if(Number.isFinite(s.lat)&&Number.isFinite(s.lon)&&bounds.contains([s.lat,s.lon]))labels.push({...map.project([s.lat,s.lon],z),name:s.name});
  const locale=location.pathname.split('/')[1];
  for(const net of Object.keys(catalogues))for(const s of rows.get(net)||[]){
   if(!/^\d+$/.test(s.id)||!Number.isFinite(s.lat)||!Number.isFinite(s.lon)||!bounds.contains([s.lat,s.lon]))continue;
   const p=map.project([s.lat,s.lon],z),cell=net+':'+Math.floor(p.x/36)+':'+Math.floor(p.y/36);
   if(z<12){if(cells.has(cell))continue;cells.add(cell);}
   const icon=document.createElement('a');icon.className='context-symbol '+net;
   icon.href=boardPath(net,locale)+'?station='+encodeURIComponent(s.id);
   icon.dataset.stationId=s.id;
   icon.setAttribute('aria-label',(net==='metro'?'Metro':'Cercanías')+' · '+s.name);
   // A native link supports touch, keyboard and opening a board in a new tab.
   L.DomEvent.disableClickPropagation(icon);
   const nearby=names?labels.filter(q=>Math.abs(p.x-q.x)<70&&Math.abs(p.y-q.y)<15):[];
   const size=z>=15?26:20;
   if(names&&!nearby.some(q=>q.name===s.name)){
    // Never paint a station name over another station's network badge.
    const name=document.createElement('span');name.className='context-name';name.setAttribute('aria-hidden','true');name.textContent=s.name;
    new L.Marker([s.lat,s.lon],{pane:'railContextNames',interactive:false,keyboard:false,alt:'',
     icon:new L.DivIcon({className:'rail-name-pin',html:name,iconSize:[0,0],iconAnchor:[0,size/2+3+Math.min(nearby.length,3)*14]})}).addTo(group);
    labels.push({...p,name:s.name});
   }
   new L.Marker([s.lat,s.lon],{pane:'railContext',interactive:false,keyboard:false,alt:'',icon:new L.DivIcon({className:'rail-context-pin',html:icon,iconSize:[size,size],iconAnchor:[size/2,size/2]})}).addTo(group);
  }
  if(focus)pane.querySelector('a[href="'+CSS.escape(focus)+'"]')?.focus({preventScroll:true});
 }
 function schedule(){if(!frame&&visible())frame=requestAnimationFrame(paint);}
 async function load(net){if(rows.has(net)||pending.has(net))return;pending.add(net);try{
  const response=await fetch(catalogues[net],{signal:AbortSignal.timeout(8000)});if(!response.ok)return;
  const data=await response.json();if(Array.isArray(data.stations))rows.set(net,data.stations);schedule();
 }catch{/* Context is optional. Retry failed catalogues on next open. */}finally{pending.delete(net);}}
 map.on('moveend zoomend resize quickzoomend',schedule);
 return {open(){for(const net of Object.keys(catalogues))if(net!==primary)void load(net);schedule();},repaint:schedule};
}
