import {mapLocation} from './map-location.mjs';
import {railContext} from './rail-context.mjs';
import {dictionary,zoomText} from './strings.mjs';
import {bikeLayer} from './bikes.mjs';
import {bindQuickZoom} from './map-gestures.mjs';
import {mapEngine} from './map-engine.mjs';
// Overview cells grow as users zoom out; the street-level grid is unchanged.
export function stopClusterGrid(zoom){
 if(zoom>=15)return zoom<17?25:17;
 return Math.max(39,Math.min(110,Math.round(25+(15-zoom)*18)));
}
export function stopMarkerSize(zoom,count,selected=false){
 if(count===1)return selected?29:22;
 const regular=Math.min(43,27+Math.floor(Math.log2(count))*2);
 // Keep counts readable but leave more of the basemap visible.
 return zoom<15?Math.min(regular,Math.max(34,Math.round(34+(zoom-12)*2))):regular;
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
 const group=new L.LayerGroup().addTo(map);let selected=null,selectedPost=null,raf=0,paused=false,view=null;
 const live=mapLocation(map,L,{className:'location-dot',minZoom:16,label:callbacks.locationLabel,state:callbacks.locationState});
 const context=railContext(map,L,'bus',()=>!paused&&callbacks.visible());
 function draw(){
  raf=0;if(paused||map.getContainer().dataset.quickZoomActive==='true')return;map.getContainer().dataset.mapZoom=String(map.getZoom());group.clearLayers();const buckets=new Map(),bounds=map.getBounds().pad(.08),z=map.getZoom(),step=stopClusterGrid(z);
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
   const size=stopMarkerSize(z,b.length,s.id===selected);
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
  focus(s,minimumZoom=16){live.cancelCenter();bikes.busPicked();selected=s.id;selectedPost=s.hubId?s:null;map.setView([s.lat,s.lon],Math.max(map.getZoom(),minimumZoom),{animate:false});paint();},
  openLocation(){context.open();live.open();},
  near(){live.recenter();},
  suspend(){live.close();resetQuickZoom();bikes.suspend();map.stop();view={center:map.getCenter(),zoom:map.getZoom()};paused=true;},
  resume(){paused=false;map.invalidateSize({animate:false,pan:false});if(view){map.setView(view.center,view.zoom,{animate:false});view=null;}bikes.resume();paint();},
  repaint(){
   const labels=zoomText[callbacks.lang()]??zoomText.en;
   for(const [i,dir] of ['in','out'].entries()){const button=map.getContainer().querySelector('.leaflet-control-zoom-'+dir);if(button){button.title=labels[i];button.setAttribute('aria-label',labels[i]);}}
   paint();bikes.language();
  }
 };
}
