// Read-only reference layer, below bus stops, bikes and the active rail network.
export const STATION_NAME_ZOOM=15;
const catalogues={metro:'/api/stations',renfe:'/api/renfe/stations'};
export function railContext(map,L,primary,visible,activeStations=()=>[]){
 const pane=map.createPane('railContext');pane.style.zIndex='450';pane.style.pointerEvents='none';
 const group=new L.LayerGroup().addTo(map),rows=new Map(),pending=new Set();let frame=0;
 function paint(){
  frame=0;if(!visible()||map.getContainer().dataset.quickZoomActive==='true')return;
  group.clearLayers();const z=map.getZoom(),names=z>=STATION_NAME_ZOOM,bounds=map.getBounds().pad(.1);
  map.getContainer().classList.toggle('show-station-names',names);
  const cells=new Set(),labels=[];
  for(const s of activeStations())if(Number.isFinite(s.lat)&&Number.isFinite(s.lon)&&bounds.contains([s.lat,s.lon]))labels.push({...map.project([s.lat,s.lon],z),name:s.name});
  for(const [net,stations] of rows)for(const s of stations){
   if(!Number.isFinite(s.lat)||!Number.isFinite(s.lon)||!bounds.contains([s.lat,s.lon]))continue;
   const p=map.project([s.lat,s.lon],z),cell=Math.floor(p.x/24)+':'+Math.floor(p.y/24);
   if(!names&&cells.has(cell))continue;cells.add(cell);
   const icon=document.createElement('span');icon.className='context-symbol '+net;
   const nearby=names?labels.filter(q=>Math.abs(p.x-q.x)<70&&Math.abs(p.y-q.y)<15):[];
   if(names&&!nearby.some(q=>q.name===s.name)){
    const name=document.createElement('span');name.className='context-name';name.textContent=s.name;if(nearby.length)name.style.marginBottom=Math.min(nearby.length,3)*14+'px';
    icon.append(name);labels.push({...p,name:s.name});
   }
   const size=names?14:8;
   new L.Marker([s.lat,s.lon],{pane:'railContext',interactive:false,keyboard:false,alt:'',icon:new L.DivIcon({className:'rail-context-pin',html:icon,iconSize:[size,size],iconAnchor:[size/2,size/2]})}).addTo(group);
  }
 }
 function schedule(){if(!frame&&visible())frame=requestAnimationFrame(paint);}
 async function load(net){if(rows.has(net)||pending.has(net))return;pending.add(net);try{
  const response=await fetch(catalogues[net],{signal:AbortSignal.timeout(8000)});if(!response.ok)return;
  const data=await response.json();if(Array.isArray(data.stations))rows.set(net,data.stations);schedule();
 }catch{/* Context is optional. Retry failed catalogues on next open. */}finally{pending.delete(net);}}
 map.on('moveend zoomend resize quickzoomend',schedule);
 return {open(){for(const net of Object.keys(catalogues))if(net!==primary)void load(net);schedule();},repaint:schedule};
}
