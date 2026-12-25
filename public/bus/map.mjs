import {bikeLayer} from './bikes.mjs';
// The map is a progressive enhancement: the board/search never depends on Leaflet or tiles.
export async function makeMap(container,stops,callbacks){
 if(!window.L)await new Promise((ok,fail)=>{const s=document.createElement('script');s.src='/bus/vendor/leaflet.js';s.onload=ok;s.onerror=fail;document.head.append(s);});
 if(!callbacks.visible())return null; // Closed while the library was loading.
 const L=window.L;
 const map=L.map(container,{maxZoom:19,minZoom:6,zoomControl:true,scrollWheelZoom:false}).setView([40.4168,-3.7038],13);
 // Keep one visible attribution and send the origin/referrer required by the tile policy.
 const tiles=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,referrerPolicy:'strict-origin-when-cross-origin',attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
 let errors=0,loaded=false;
 tiles.on('tileload',()=>{loaded=true;callbacks.tileError(false);});
 tiles.on('tileerror',()=>{if(!loaded&&++errors>=2)callbacks.tileError(true);});
 const bikes=bikeLayer(map,L,{lang:callbacks.lang,credit:callbacks.bikeCredit});
 const group=L.layerGroup().addTo(map);let selected=null,raf=0,paused=false,view=null,positionDot=null;
 function draw(){
  raf=0;if(paused)return;group.clearLayers();const buckets=new Map(),bounds=map.getBounds().pad(.08),z=map.getZoom(),step=z<12?55:z<15?39:z<17?25:17;
  for(const s of stops){
   if(!bounds.contains([s.lat,s.lon]))continue;
   const p=map.project([s.lat,s.lon],z);const key=s.id===selected?'selected':Math.floor(p.x/step)+':'+Math.floor(p.y/step);
   let b=buckets.get(key);if(!b)buckets.set(key,b=[]);b.push(s);
  }
  for(const b of buckets.values()){
   const single=b.length===1,s=b[0],lat=b.reduce((n,x)=>n+x.lat,0)/b.length,lon=b.reduce((n,x)=>n+x.lon,0)/b.length;
   const color=b.some(x=>x.network!==s.network)?'mixed':s.network==='6'?'blue':'green';
   const node=document.createElement('i');node.className=color;
   if(!single)node.textContent=String(b.length);
   else if(Number.isFinite(s.bearing)){node.innerHTML='<svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true"><path fill="white" d="M8 1 14 14 8 11 2 14z"/></svg>';node.firstChild.style.transform='rotate('+s.bearing+'deg)';}
   const size=single?(s.id===selected?29:22):Math.min(43,27+Math.floor(Math.log2(b.length))*2);
   const name=single?(s.network==='6'?'EMT':'Interurbanos')+' '+s.code+' · '+s.name:b.length+' · '+callbacks.stopsText();
   const marker=L.marker([lat,lon],{title:name,alt:name,zIndexOffset:selected===s.id?500:0,icon:L.divIcon({className:'bus-pin'+(s.id===selected?' selected':''),html:node,iconSize:[size,size],iconAnchor:[size/2,size/2]})}).addTo(group);
   marker.on('click',()=>{if(single){callbacks.select(s);return;}
    // At a shared interchange physical posts can be at identical coordinates.
    if(z>=18||b.every(x=>Math.abs(x.lat-lat)<.00001&&Math.abs(x.lon-lon)<.00001)){callbacks.choose(b);return;}
    map.setView([lat,lon],Math.min(z+2,19));
   });
  }
 }
 function paint(){if(!paused&&!raf)raf=requestAnimationFrame(draw);}
 map.on('moveend zoomend resize',paint);paint();
 return {
  focus(s,keepZoom=false){bikes.busPicked();selected=s.id;map.setView([s.lat,s.lon],keepZoom?map.getZoom():Math.max(map.getZoom(),16),{animate:false});paint();},
  near(lat,lon){
   if(positionDot)positionDot.setLatLng([lat,lon]);
   else positionDot=L.marker([lat,lon],{interactive:false,keyboard:false,zIndexOffset:600,icon:L.divIcon({className:'location-dot',iconSize:[16,16],iconAnchor:[8,8]})}).addTo(map);
   map.setView([lat,lon],Math.max(map.getZoom(),16),{animate:false});paint();
  },
  suspend(){bikes.suspend();map.stop();view={center:map.getCenter(),zoom:map.getZoom()};paused=true;},
  resume(){paused=false;map.invalidateSize({animate:false,pan:false});if(view){map.setView(view.center,view.zoom,{animate:false});view=null;}bikes.resume();paint();},
  repaint(){paint();bikes.language();}
 };
}
