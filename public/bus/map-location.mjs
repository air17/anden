// A map owns exactly one live fix subscription. Positions stay in memory and
// never select a station, enter a board URL, or reach an application endpoint.
export function mapLocation(map,L,{className,minZoom,label,state=()=>{}}){
 let active=false,watch=null,generation=0,last=null,dot=null,centerNext=false;
 const container=map.getContainer();
 function cancelCenter(){centerNext=false;}
 // A delayed first fix must not steal the camera after the user explores.
 for(const event of ['pointerdown','wheel','keydown'])container.addEventListener(event,cancelCenter,{passive:true});
 function clearMarker(){last=null;if(dot){dot.remove();dot=null;}}
 function stop(){
  ++generation;if(watch!==null){navigator.geolocation?.clearWatch(watch);watch=null;}
  clearMarker();centerNext=false;state('');
 }
 function center(){if(last)map.setView(last,Math.max(map.getZoom(),minZoom),{animate:false});}
 function start(){
  if(!active||document.hidden||watch!==null)return;
  const id=++generation;centerNext=true;state('wait');
  const error=e=>{if(id!==generation)return;clearMarker();if(e?.code===1)stop();state('error');};
  try{watch=navigator.geolocation.watchPosition(({coords})=>{
   if(id!==generation||!active||document.hidden)return;
   const {latitude:lat,longitude:lon}=coords;
   if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180){error();return;}
   last=[lat,lon];if(dot)dot.setLatLng(last);else dot=new L.Marker(last,{interactive:false,keyboard:false,zIndexOffset:1000,alt:label(),icon:new L.DivIcon({className,iconSize:[16,16],iconAnchor:[8,8]})}).addTo(map);
   if(centerNext)center();centerNext=false;state('found');
  },error,{enableHighAccuracy:true,maximumAge:0,timeout:10000});}catch{error();}
 }
 function visibility(){if(document.hidden)stop();else start();}
 function hide(){stop();}function show(){start();}
 document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show);
 map.on('unload',()=>{active=false;stop();document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show);for(const ev of ['pointerdown','wheel','keydown'])container.removeEventListener(ev,cancelCenter);});
 return {open(){active=true;start();},close(){active=false;stop();},recenter(){if(!active)return;if(last)center();else{stop();start();}},cancelCenter};
}
