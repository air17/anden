// One-handed Google Maps-style double tap, then drag. State machine is
// independent of either Leaflet version and never captures a marker/control.
const TAP_MS=280,DOUBLE_MS=340,SLOP=12,NEAR=36;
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
  // Quarter-levels give useful feedback without tile requests every frame.
  if(c.moved){
   const delta=Math.round(dy/70*4)/4;
   if(delta!==c.delta){c.delta=delta;adjust(delta);}
  }
 }
 function up(id,x,y,at){
  active.delete(id);
  const c=current;if(c?.id!==id)return;
  move(id,x,y,at);
  current=null;
  if(c.second){
   ignoreUntil=at+450;
   if(!c.moved&&at-c.at<=500)adjust(1);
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

export function bindQuickZoom(map,L){
 const el=map.getContainer();
 let anchor=null,initial=0,previousSnap=1,restoreDrag=false;
 const point=(x,y)=>{const r=el.getBoundingClientRect();return new L.Point(x-r.left,y-r.top);};
 function setAround(target){
  const clamped=Math.max(map.getMinZoom(),Math.min(map.getMaxZoom(),target));
  if(map.getZoom()!==clamped)map.setZoomAround(anchor,clamped,{animate:false});
 }
 const tap=quickZoomGesture({
  begin(x,y){
   anchor=point(x,y);initial=map.getZoom();previousSnap=map.options.zoomSnap;
   restoreDrag=!!map.dragging?.enabled();
   if(restoreDrag)map.dragging.disable();
   map.options.zoomSnap=.25;
  },
  adjust(delta){setAround(initial+delta);},
  end(cancelled){
   map.options.zoomSnap=previousSnap;
   if(!cancelled&&typeof previousSnap==='number'&&previousSnap>0)setAround(Math.round(map.getZoom()/previousSnap)*previousSnap);
   if(restoreDrag)map.dragging.enable();
   restoreDrag=false;anchor=null;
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
