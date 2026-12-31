import {boardPath} from '../seo-locale.mjs';
// Full-colour station links centered at their geographic point. Only
// the visible badge is a hit target, not the entire pane or a larger halo.
export const STATION_NAME_ZOOM=16;
const CONTEXT_MIN_ZOOM=12;
const catalogues={metro:'/api/stations',renfe:'/api/renfe/stations'};
export function railContext(map,L,primary,visible,activeStations=()=>[]){
 const pane=map.createPane('railContext');pane.style.zIndex='350';pane.style.pointerEvents='none';
 const titlePane=map.createPane('railContextNames');titlePane.style.zIndex='345';titlePane.style.pointerEvents='none';
 const group=new L.LayerGroup().addTo(map),rows=new Map(),pending=new Set();let frame=0;
 const container=map.getContainer();let touchTap=null,suppressTouchClickUntil=0;
 // Leaflet 2 captures touch pointers for dragging and may omit the native
 // click on links. Track a short, single-finger tap without claiming a drag.
 function pointerDown(event){
  if(event.pointerType!=='touch'){if(event.pointerType==='mouse')suppressTouchClickUntil=0;return;}
  const link=event.target.closest?.('a.context-symbol');
  touchTap=event.isPrimary&&link?{id:event.pointerId,x:event.clientX,y:event.clientY,at:performance.now(),link}:null;
 }
 function pointerMove(event){if(touchTap?.id===event.pointerId&&Math.hypot(event.clientX-touchTap.x,event.clientY-touchTap.y)>8)touchTap=null;}
 function pointerUp(event){
  if(touchTap?.id!==event.pointerId)return;
  pointerMove(event);const tap=touchTap;touchTap=null;
  if(!tap||!tap.link.isConnected||performance.now()-tap.at>500||map.dragging?.moved())return;
  // Allow Leaflet to finish the pointer event, then activate the same native
  // link. Don't also navigate on a compatibility click from this touch.
  suppressTouchClickUntil=performance.now()+500;
  setTimeout(()=>{if(visible())tap.link.click();},0);
 }
 function pointerCancel(){touchTap=null;}
 const listeners=[['pointerdown',pointerDown],['pointermove',pointerMove],['pointerup',pointerUp],['pointercancel',pointerCancel]];
 for(const [event,fn] of listeners)container.addEventListener(event,fn,true);
 map.on('unload',()=>{for(const [event,fn] of listeners)container.removeEventListener(event,fn,true);});
 function paint(){
  frame=0;if(!visible()||map.getContainer().dataset.quickZoomActive==='true')return;
  const focus=map.getContainer().contains(document.activeElement)&&document.activeElement.closest('.context-symbol')?.getAttribute('href');
  group.clearLayers();const z=map.getZoom(),names=z>=STATION_NAME_ZOOM;
  map.getContainer().classList.toggle('show-station-names',names);
  // At city overview scales, leave the map to its primary transport network.
  if(z<=CONTEXT_MIN_ZOOM)return;
  const bounds=map.getBounds().pad(.1);
  const labels=[];
  for(const s of activeStations())if(Number.isFinite(s.lat)&&Number.isFinite(s.lon)&&bounds.contains([s.lat,s.lon]))labels.push({...map.project([s.lat,s.lon],z),name:s.name});
  const locale=location.pathname.split('/')[1];
  for(const net of Object.keys(catalogues))for(const s of rows.get(net)||[]){
   if(!/^\d+$/.test(s.id)||!Number.isFinite(s.lat)||!Number.isFinite(s.lon)||!bounds.contains([s.lat,s.lon]))continue;
   const p=map.project([s.lat,s.lon],z);
   const icon=document.createElement('a');icon.className='context-symbol '+net;
   icon.href=boardPath(net,locale)+'?station='+encodeURIComponent(s.id);
   icon.dataset.stationId=s.id;
   icon.setAttribute('aria-label',(net==='metro'?'Metro':'Cercanías')+' · '+s.name);
   // Keep the native link for keyboard and modified clicks, but let pointer
   // events reach Leaflet's normal drag/pinch handlers, like primary markers.
   icon.draggable=false;
   icon.addEventListener('click',event=>{
    if(event.detail!==0&&(map.dragging?.moved()||(event.pointerType!=='mouse'&&performance.now()<suppressTouchClickUntil)))event.preventDefault();
    event.stopPropagation();
   });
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
