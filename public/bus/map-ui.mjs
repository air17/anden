import {makeMap} from './map.mjs';

const strings={
 es:['Mostrar mapa','Ocultar mapa','Parada','Mi ubicación','Centrar en la parada seleccionada','Centrar en mi ubicación','Buscando tu ubicación…'],
 en:['Show map','Hide map','Stop','My location','Center on selected stop','Center on my location','Finding your location…'],
 ru:['Показать карту','Скрыть карту','Остановка','Где я','К выбранной остановке','К моему местоположению','Определяем местоположение…'],
 fr:['Afficher la carte','Masquer la carte','Arrêt','Ma position','Centrer sur l’arrêt sélectionné','Centrer sur ma position','Recherche de votre position…'],
 uk:['Показати карту','Сховати карту','Зупинка','Де я','До вибраної зупинки','До мого розташування','Визначаємо розташування…'],
 zh:['显示地图','收起地图','所选站点','我的位置','定位到所选站点','定位到我的位置','正在获取位置…']
};
export function mapPanel({stops,select,cluster,lang,labels,bikeCredit}){
 const el=id=>document.getElementById(id),toggle=el('map-toggle'),card=toggle.closest('details'),content=el('map-content'),stop=el('map-to-stop'),me=el('map-to-me');
 let open=true,api=null,creating=false,selection=null,pendingStop=null,failed=false,badTiles=false,epoch=0,geo='';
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
    tileError:bad=>{badTiles=bad;paint();}});
   if(api&&selection&&open){api.focus(selection);pendingStop=null;}
  }catch{failed=true;}finally{creating=false;paint();}
 }
 function remember(){try{localStorage.setItem('anden-bus-map',open?'open':'closed');}catch{}}
 function setOpen(next){
  if(open===next){remember();return;}
  ++epoch;geo='';if(open)api?.suspend();open=next;paint();remember();
  if(open){if(api){api.resume();if(pendingStop){api.focus(pendingStop);pendingStop=null;}}else void ensure();}
 }
 toggle.addEventListener('click',event=>{event.preventDefault();setOpen(!open);});
 stop.addEventListener('click',()=>{++epoch;geo='';if(open&&selection)api?.focus(selection,17);paint();});
 me.addEventListener('click',()=>{
  if(!open||!api||geo==='wait')return;
  const id=++epoch;geo='wait';paint();
  const denied=()=>{if(id===epoch&&open){geo='error';paint();}};
  if(!navigator.geolocation){denied();return;}
  try{navigator.geolocation.getCurrentPosition(({coords})=>{
   if(id!==epoch||!open)return;
   if(!Number.isFinite(coords.latitude)||!Number.isFinite(coords.longitude)){denied();return;}
   // Coordinates are RAM-only; do not select a stop, change the URL, or call the board.
   api.near(coords.latitude,coords.longitude);geo='found';paint();
  },denied,{enableHighAccuracy:true,timeout:10000,maximumAge:30000});}catch{denied();}
 });
 return {ready:ensure,language(){paint();api?.repaint();},pick(s,{collapse=false,persist=false}={}){++epoch;geo='';selection=s;
  if(collapse){pendingStop=s;setOpen(false);}else if(open&&api){api.focus(s);pendingStop=null;}else pendingStop=s;
  if(persist)remember();paint();}};
}
