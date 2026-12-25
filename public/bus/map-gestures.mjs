// One-handed Google Maps-style double tap, then drag. State machine is
// independent of either Leaflet version and never captures a marker/control.
const TAP_MS=280,DOUBLE_MS=340,SLOP=12,NEAR=36,PIXELS_PER_LEVEL=140;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);

export function quickZoomGesture({begin,adjust,end}){
 let first=null,current=null,ignoreUntil=-Infinity;
 const active=new Set();
 function abandon(){
  if(current?.second)end(true);
  current=null;first=null;
 }
 function down(id,x,y,at,background=true){
  active.add(id);
  if(active.size!==1){abandon();return;} // Pinch remains the engine's gesture.
  const second=background&&first&&at-first.at<=DOUBLE_MS&&distance(first,{x,y})<=NEAR;
  first=null;
  current={id,x,y,at,second:!!second,valid:background,moved:false,delta:0};
  if(second){ignoreUntil=at+450;begin(x,y);}
 }
 function move(id,x,y,at){
  const c=current;if(c?.id!==id)return;
  const dx=x-c.x,dy=y-c.y;
  if(Math.hypot(dx,dy)>SLOP)c.moved=true;
  if(!c.second)return;
  // A second held tap owns the drag: down zooms in, up zooms out.
  // Continuous, less sensitive scale. Rendering coalesces input to one
  // frame and keeps one tile layer until the gesture is complete.
  if(c.moved){
   const delta=dy/PIXELS_PER_LEVEL;
   if(delta!==c.delta){c.delta=delta;adjust(delta,true);}
  }
 }
 function up(id,x,y,at){
  active.delete(id);
  const c=current;if(c?.id!==id)return;
  move(id,x,y,at);
  current=null;
  if(c.second){
   ignoreUntil=at+450;
   if(!c.moved&&at-c.at<=500)adjust(1,false);
   end(false);return;
  }
  if(c.valid&&!c.moved&&at-c.at<=TAP_MS)first={x,y,at};else first=null;
 }
 function cancel(id){
  if(!active.has(id))return;
  active.delete(id);abandon();
 }
 function reset(){active.clear();abandon();}
 return {down,move,up,cancel,reset,ignoreNative:at=>at<ignoreUntil};
}

export function bindQuickZoom(map,L,tiles){
 const el=map.getContainer();
 let anchor=null,anchorLatLng=null,initial=0,restoreDrag=false,frame=0,pending=0,dragZoom=false,moving=false,previousTileUpdates;
 // Use the same continuous move path as the pinned Leaflet 1.9/2.0
 // pinch handlers, rather than resetting the whole map per pointer event.
 const nativeMove=['_moveStart','_move','_moveEnd'].every(key=>typeof map[key]==='function');
 const point=(x,y)=>{const r=el.getBoundingClientRect();return new L.Point(x-r.left,y-r.top);};
 const clamp=zoom=>Math.max(map.getMinZoom(),Math.min(map.getMaxZoom(),zoom));
 const centerAt=zoom=>map.unproject(map.project(anchorLatLng,zoom).subtract(anchor.subtract(map.getSize().divideBy(2))),zoom);
 function setContinuous(target){
  const zoom=clamp(target);
  if(map.getZoom()===zoom)return;
  if(!nativeMove){map.setZoomAround(anchor,zoom,{animate:false});return;}
  if(!moving){map._moveStart(true,false);moving=true;}
  map._move(centerAt(zoom),zoom,{pinch:true,round:false});
 }
 function paint(){frame=0;if(anchor)setContinuous(initial+pending);}
 const tap=quickZoomGesture({
  begin(x,y){
   // Suppress any already queued marker redraw until the gesture ends.
   el.dataset.quickZoomActive="true";
   if(typeof map._stop==='function')map._stop();else map.stop();
   anchor=point(x,y);anchorLatLng=map.containerPointToLatLng(anchor);initial=map.getZoom();
   restoreDrag=!!map.dragging?.enabled();
   if(restoreDrag)map.dragging.disable();
   pending=0;dragZoom=false;moving=false;
   previousTileUpdates=tiles?.options.updateWhenZooming;
  },
  adjust(delta,drag){
   pending=delta;
   if(!drag)return;
   if(!dragZoom){dragZoom=true;if(tiles&&nativeMove)tiles.options.updateWhenZooming=false;}
   if(!frame)frame=requestAnimationFrame(paint);
  },
  end(cancelled){
   if(frame){cancelAnimationFrame(frame);frame=0;}
   delete el.dataset.quickZoomActive;
   if(dragZoom){
    if(!cancelled)setContinuous(initial+pending);
    if(tiles)tiles.options.updateWhenZooming=previousTileUpdates;
    if(moving){
     // The final quarter-step is at most 0.125 zoom; update tiles and
     // clusters once, with the original geographic anchor still fixed.
     const zoom=cancelled?map.getZoom():clamp(Math.round(map.getZoom()*4)/4);
     const unchanged=map.getZoom()===zoom;
     map._move(centerAt(zoom),zoom);
     if(unchanged)map.fire('zoom');
     map._moveEnd(true);
    }
   }else if(!cancelled&&pending){
    map.setZoomAround(anchor,clamp(initial+pending),{animate:true});
   }
   if(restoreDrag)map.dragging.enable();
   restoreDrag=false;anchor=null;anchorLatLng=null;moving=false;dragZoom=false;
   map.fire('quickzoomend');
  }
 });
 const now=()=>performance.now();
 const background=target=>target instanceof Element&&!target.closest('.leaflet-marker-icon,.leaflet-marker-shadow,.leaflet-interactive,.leaflet-control,.leaflet-popup,button,a');
 const down=e=>{if(e.pointerType==='touch')tap.down(e.pointerId,e.clientX,e.clientY,now(),background(e.target));};
 const move=e=>{if(e.pointerType==='touch')tap.move(e.pointerId,e.clientX,e.clientY,now());};
 const up=e=>{if(e.pointerType==='touch')tap.up(e.pointerId,e.clientX,e.clientY,now());};
 const cancel=e=>{if(e.pointerType==='touch')tap.cancel(e.pointerId);};
 const listeners=[['pointerdown',down],['pointermove',move],['pointerup',up],['pointercancel',cancel],['lostpointercapture',cancel]];
 for(const [event,fn] of listeners)el.addEventListener(event,fn,{capture:true,passive:true});
 // Both native and Leaflet-synthesized touch double-clicks can fire after
 // pointerup. Only mouse double-click should use the desktop handler.
 function desktop(e){
  const original=e.originalEvent||{};
  if(original.pointerType==='touch'||original.sourceCapabilities?.firesTouchEvents===true||tap.ignoreNative(now()))return;
  if(!background(original.target))return;
  const target=map.getZoom()+(original.shiftKey?-1:1);
  map.setZoomAround(e.containerPoint,Math.max(map.getMinZoom(),Math.min(map.getMaxZoom(),target)));
 }
 map.on('dblclick',desktop);
 map.on('unload',()=>{tap.reset();for(const [event,fn] of listeners)el.removeEventListener(event,fn,true);map.off('dblclick',desktop);});
 return ()=>tap.reset();
}
