import {mapControlText as strings} from './strings.mjs';
import {makeMap} from './map.mjs';

export function mapPanel({stops,select,cluster,lang,labels,bikeCredit}){
 const el=id=>document.getElementById(id),toggle=el('map-toggle'),card=toggle.closest('details'),content=el('map-content'),stop=el('map-to-stop'),me=el('map-to-me');
 let open=true,api=null,creating=false,selection=null,pendingStop=null,failed=false,badTiles=false,geo='';
 try{const saved=localStorage.getItem('anden-bus-map');open=saved===null?!localStorage.getItem('anden-bus-last-stop'):saved!=='closed';}catch{}
 function paint(){
  const t=strings[lang()]||strings.en,l=labels();
  toggle.setAttribute('aria-expanded',String(open));toggle.setAttribute('aria-label',t[open?1:0]);toggle.title=t[open?1:0];
  card.open=open;content.hidden=!open;toggle.closest('.bus-columns').classList.toggle('map-folded',!open);
  for(const [b,title] of [[stop,t[4]],[me,t[5]]]){
   b.title=title;b.setAttribute('aria-label',title);
  }
  stop.hidden=!selection;stop.disabled=!api;me.disabled=!api||geo==='wait';me.setAttribute('aria-busy',String(geo==='wait'));
  el('map-location-note').textContent=geo==='wait'?t[6]:geo==='error'?l.noGeo:'';
  el('map-note').textContent=failed?l.noMap:badTiles?l.tileFail:'';
 }
 async function ensure(){
  if(!open||!stops().length||creating||api)return;
  creating=true;failed=false;paint();
  try{
   api=await makeMap(el('bus-map'),stops(),{select,choose:cluster,lang,bikeCredit,visible:()=>open,stopsText:()=>labels().map,
    locationLabel:()=>(strings[lang()]||strings.en)[5],locationState:value=>{geo=value;paint();},tileError:bad=>{badTiles=bad;paint();}});
   if(api&&selection&&open){api.focus(selection);pendingStop=null;}
   if(open)api?.openLocation();else api?.suspend();
  }catch{failed=true;}finally{creating=false;paint();}
 }
 function remember(){try{localStorage.setItem('anden-bus-map',open?'open':'closed');}catch{}}
 function setOpen(next){
  if(open===next){remember();return;}
  geo='';if(open)api?.suspend();open=next;paint();remember();
  if(open){if(api){api.resume();if(pendingStop){api.focus(pendingStop);pendingStop=null;}api.openLocation();}else void ensure();}
 }
 toggle.addEventListener('click',event=>{event.preventDefault();setOpen(!open);});
 stop.addEventListener('click',()=>{if(open&&selection){api?.focus(selection,17);if(geo==='error')geo='';paint();}});
 me.addEventListener('click',()=>{if(open)api?.near();});
 return {ready:ensure,language(){paint();api?.repaint();},pick(s,{collapse=false,persist=false}={}){selection=s;
  if(collapse){pendingStop=s;setOpen(false);}else if(open&&api){api.focus(s);pendingStop=null;}else pendingStop=s;
  if(persist)remember();paint();}};
}
