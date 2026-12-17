const labels={
 en:{restrictions:'Service restrictions',later:'Planned restrictions today',noTrains:'No train service between',closedStops:'Closed stations',title:'Service alerts',active:'Current',planned:'Planned',stale:'Out of date',empty:'No alerts reported',unknown:'Alerts unavailable',loading:'Checking alerts…',updated:'Updated',close:'Close',original:'Original in Spanish',source:'Official source',closure:'Closure',suspension:'Service suspended',delay:'Delays',notice:'Service notice',bus:'Replacement bus',closed:'Station closed',transfer:'Transfer unavailable',from:'From',until:'Until'},
 es:{restrictions:'Restricciones en el trayecto',later:'Restricciones previstas hoy',noTrains:'Sin servicio entre',closedStops:'Estaciones cerradas',title:'Avisos',active:'En curso',planned:'Previstos',stale:'Sin actualizar',empty:'No hay avisos publicados',unknown:'Avisos no disponibles',loading:'Consultando avisos…',updated:'Actualizado',close:'Cerrar',original:'Aviso original',source:'Fuente oficial',closure:'Cierre',suspension:'Servicio interrumpido',delay:'Retrasos',notice:'Aviso de servicio',bus:'Autobús alternativo',closed:'Estación cerrada',transfer:'Transbordo no disponible',from:'Desde',until:'Hasta'},
 fr:{restrictions:'Trafic perturbé',later:'Perturbations prévues ce jour',noTrains:'Trafic interrompu entre',closedStops:'Stations fermées',title:'Infos trafic',active:'En cours',planned:'À venir',stale:'Pas à jour',empty:'Aucune perturbation signalée',unknown:'Infos trafic indisponibles',loading:'Chargement…',updated:'Mise à jour',close:'Fermer',original:'Texte original en espagnol',source:'Source officielle',closure:'Fermeture',suspension:'Trafic interrompu',delay:'Retards',notice:'Info trafic',bus:'Bus de remplacement',closed:'Station fermée',transfer:'Correspondance indisponible',from:'Du',until:'Au'},
 ru:{restrictions:'Ограничения на маршруте',later:'Сегодня планируются ограничения',noTrains:'Поезда не ходят на участке',closedStops:'Закрытые станции',title:'Изменения в движении',active:'Сейчас',planned:'Запланировано',stale:'Данные устарели',empty:'Сообщений об изменениях нет',unknown:'Нет данных об изменениях',loading:'Проверяем сообщения…',updated:'Обновлено',close:'Закрыть',original:'Оригинал на испанском',source:'Официальный источник',closure:'Закрытие',suspension:'Движение приостановлено',delay:'Задержки',notice:'Объявление',bus:'Компенсационный автобус',closed:'Станция закрыта',transfer:'Пересадка недоступна',from:'С',until:'До'},
 uk:{restrictions:'Обмеження на маршруті',later:'Обмеження сьогодні',noTrains:'Поїзди не курсують на ділянці',closedStops:'Закриті станції',title:'Зміни в русі',active:'Зараз',planned:'Заплановано',stale:'Дані застаріли',empty:'Повідомлень про зміни немає',unknown:'Немає даних про зміни',loading:'Перевіряємо повідомлення…',updated:'Оновлено',close:'Закрити',original:'Оригінал іспанською',source:'Офіційне джерело',closure:'Закриття',suspension:'Рух призупинено',delay:'Затримки',notice:'Оголошення',bus:'Компенсаційний автобус',closed:'Станція закрита',transfer:'Пересадка недоступна',from:'З',until:'До'},
 zh:{restrictions:'线路运营受限',later:'今日计划调整',noTrains:'停运区间',closedStops:'关闭车站',title:'运营公告',active:'当前公告',planned:'计划调整',stale:'信息已过期',empty:'暂无公告',unknown:'暂时无法获取公告',loading:'正在获取公告…',updated:'更新时间',close:'关闭',original:'西班牙语原文',source:'官方来源',closure:'关闭',suspension:'暂停运营',delay:'列车晚点',notice:'运营通知',bus:'接驳巴士',closed:'车站关闭',transfer:'无法换乘',from:'开始',until:'结束'}
};
function el(tag,cls,text){
 const node=document.createElement(tag);node.className=cls;
 if(text!=null)node.textContent=text;
 return node;
}
const code=line=>{
 const raw=String(line).toUpperCase().replace(/^L(?=\d)/,'');
 return ({0:'R',51:'ML1',52:'ML2',53:'ML3'})[raw]||raw;
};
// A family bulletin covers both branches, but a branch bulletin does not identify a generic train.
const matches=(lines,line)=>lines.some(l=>code(l)===code(line)||code(l)===code(line).replace(/^(C[48])[AB]$/,'$1'));
const madridDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit'});
const join=parts=>parts.filter(Boolean).join(' · ');

export function initIncidents({network,lang,station,stations,refresh}){
 const banner=el('button','incidents-banner');
 const dialog=el('dialog','incidents-dialog'),head=el('div','dialog-header'),title=el('h2',''),close=el('button','incidents-close','×');
 const status=el('div','incidents-status'),body=el('div','incidents-body');
 title.id='incidents-title';dialog.id='incidents-dialog';dialog.setAttribute('aria-labelledby',title.id);
 banner.id='incidents-banner';
 let opened=[];
 function show(group){
  opened=group.map(a=>a.id);
  fill(group);
  if(!dialog.open)dialog.showModal();
  dialog.scrollTop=0;
 }
 function bind(target,group){
  target.setAttribute('aria-haspopup','dialog');target.setAttribute('aria-controls',dialog.id);
  if(target!==banner){target.tabIndex=0;target.setAttribute('role','button');}
  target.onclick=event=>{event.stopPropagation();show(group);};
  target.onkeydown=event=>{
   if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();show(group);}
  };
 }
 banner.type='button';
 dialog.addEventListener('click',e=>{
  e.stopPropagation();
  if(e.target!==dialog)return;
  const bounds=dialog.getBoundingClientRect();
  if(e.clientX<bounds.left||e.clientX>bounds.right||e.clientY<bounds.top||e.clientY>bounds.bottom)dialog.close();
 });
 dialog.addEventListener('keydown',e=>e.stopPropagation());
 close.onclick=()=>dialog.close();head.append(title,close);dialog.append(head,status,body);document.body.append(dialog);
 document.querySelector('.station-panel').after(banner);
 const period=600000;
 let timer;
 let feed=null,pending=false,failed=false,last=0,alerts=[],stale=false,copy,names,signature;
 function summary(a){
  const place=ids=>ids.map(id=>names.get(id));
  const ends=place(a.segment),closed=place(a.stations).filter(Boolean);
  return join([a.lines.join(', '),copy[a.kind]||copy.notice,ends.length===2&&ends.every(Boolean)&&ends.join(' – '),
   closed.length&&`${a.kind==='closure'?'':copy.closure+': '}${closed.join(', ')}`,a.bus&&copy.bus]);
 }
 function time(value){
  return Number.isFinite(Date.parse(value))?new Intl.DateTimeFormat(lang(),{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Madrid'}).format(new Date(value)):'';
 }
 function entry(a){
  const row=el('article','incident'),details=el('div','incident-original'),original=el('p','',a.text);
  const ends=a.segment.map(id=>names.get(id)),closed=a.stations.map(id=>names.get(id)).filter(Boolean);
  const segment=ends.length===2&&ends.every(Boolean)?ends.join(' – '):'';
  const type=segment&&a.kind==='suspension'?copy.noTrains:copy[a.kind]||copy.notice;
  row.append(el('strong','',join([a.lines.join(', '),type])+(segment?' '+segment:'')));
  if(closed.length)row.append(el('div','incident-section',`${copy.closedStops}: ${closed.join(', ')}`));
  if(a.bus)row.append(el('div','incident-section',copy.bus));
  const start=time(a.start),end=time(a.end);
  if(start||end)row.append(el('div','incident-time',join([start&&`${copy.from} ${start}`,end&&`${copy.until} ${end}`])));
  original.lang='es';details.append(el('div','incident-language',copy.original),original);
  if(/^https:\/\//i.test(a.url)){
   const link=el('a','',copy.source);link.href=a.url;link.target='_blank';link.rel='noopener noreferrer';details.append(link);
  }
  row.append(details);return row;
 }
 function update(){
  copy=labels[lang()]||labels.en;
  names=new Map(stations().map(s=>[String(s.id),s.name]));
  const selected=station();if(selected)names.set(String(selected.id),selected.name);
  const now=Date.now();stale=failed||feed?.stale||!!feed&&!time(feed.updatedAt);
  const today=madridDay.format(now);
  alerts=(feed?.alerts||[]).filter(a=>{
   if(!a.lines.length||Date.parse(a.end)<=now)return false;
   if(stale&&!a.end&&(!time(feed.updatedAt)||madridDay.format(Date.parse(feed.updatedAt))!==today))return false;
   const start=Date.parse(a.start);
   return Number.isFinite(start)?start<=now||madridDay.format(start)===today:!a.planned;
  }).map(a=>({...a,planned:Date.parse(a.start)>now})).sort((a,b)=>a.planned-b.planned);
  const state=stale?copy.stale:'';
  const relevant=alerts.filter(a=>!a.planned&&!stale&&a.stations.includes(String(selected?.id))&&selected?.lines?.some(l=>matches(a.lines,l)));
  if(relevant.length)bind(banner,relevant);
  banner.hidden=!relevant.length;
  if(relevant.length)banner.textContent=copy.closed;
  title.textContent=copy.title;close.setAttribute('aria-label',copy.close);
  const stamp=time(feed?.updatedAt);status.textContent=join([state,stamp&&`${copy.updated}: ${stamp}`]);status.classList.toggle('is-stale',stale);
  const key=JSON.stringify([lang(),state,alerts,alerts.map(summary),relevant,selected?.id]);
  if(key===signature)return;
  signature=key;
  if(dialog.open){
   const live=alerts.filter(a=>opened.includes(a.id));
   if(live.length)fill(live);else dialog.close();
  }
 }
 function fill(relevant){
  body.replaceChildren();
  for(const planned of [false,true]){
   const group=relevant.filter(a=>a.planned===planned);if(!group.length)continue;
   body.append(el('h3',planned?'is-planned':'',planned?copy.planned:stale?copy.stale:copy.active));
   for(const a of group)body.append(entry(a));
  }
 }
 async function poll(force=false){
  if(pending||document.hidden||!navigator.onLine)return;
  if(!force&&last&&Date.now()-last<period){
   clearTimeout(timer);timer=setTimeout(()=>poll(),Math.max(1,period-(Date.now()-last)));return;
  }
  pending=true;last=Date.now();
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),30000);
  try{
   const res=await fetch(`/api/incidents?network=${network}`,{cache:'no-store',signal:controller.signal});
   if(!res.ok)throw Error();
   const next=await res.json();
   if(!Array.isArray(next.alerts)||!next.alerts.every(a=>[a.lines,a.stations,a.segment].every(Array.isArray)))throw Error();
   feed=next;failed=false;
  }catch{failed=true;}
  finally{clearTimeout(timeout);pending=false;}
  clearTimeout(timer);timer=setTimeout(()=>poll(),Math.max(1,period-(Date.now()-last)));
  tick();
 }
 function decorate(card,train,data,path){
  card.querySelectorAll('.incident-row,.incident-edge,.incident-edge-in,.incident-label,.incident-icon').forEach(node=>node.remove());
  card.querySelectorAll('.incident-transfer').forEach(node=>{
   node.classList.remove('incident-transfer');node.removeAttribute('title');node.removeAttribute('aria-label');
  });
  const rows=Array.from(card.querySelectorAll('.route-stop'));
  for(const row of rows)row.classList.remove('incident-closed');
  if(!alerts.length)return;
  const ids=path?.stopIds?.map(String)||[];
  const current=path?.current;
  if(!Number.isInteger(current)||current<0||ids[current]!==String(data.station?.id))return;
  const simple=new Set(ids).size===ids.length&&!(network==='metro'&&['6','12'].includes(code(train.line)));
  const segments=new Map(),markers=new Map();
  const relevant=[];
  for(const a of alerts){
   if(!matches(a.lines,train.line))continue;
   const ahead=ids.flatMap((id,i)=>i>current&&id!==ids[current]&&a.stations.includes(id)?[i]:[]);
   if(simple&&a.segment.length===2){
    const [start,end]=a.segment.map(id=>ids.indexOf(id)).sort((x,y)=>x-y);
    if(start>=0&&start<end&&end>current){
     segments.set(a,[Math.max(start,current),end]);
     if(!ahead.length)ahead.push(start>current?start:current+1);
    }
   }
   if(!ahead.length)continue;
   relevant.push(a);
   for(const i of ahead)if(!markers.has(i))markers.set(i,a);
  }
  if(relevant.length){
   const warning=el('span','incident-warning');
   for(const planned of [false,true]){
    const group=relevant.filter(a=>a.planned===planned);if(!group.length)continue;
    const text=stale?copy.stale:planned?copy.later:copy.restrictions;
   warning.append(el('span',planned&&!stale?'is-planned':'',text));
   break;
   }
   bind(warning,relevant);
   const row=el('span','incident-row');
   row.append(warning);
   card.querySelector('.forecast-hint').before(row);
  }
  if(stale||!rows.length||ids.length!==rows.length)return;
  // Only explicit station IDs imply closure. A line-specific closure can
  // disable a transfer without closing the station on the displayed line.
  const active=alerts.filter(a=>!a.planned);
  rows.forEach((row,i)=>{
   if(i<=current||ids[i]===ids[current])return;
   const marker=markers.get(i);
   if(marker){
    const icon=el('span','incident-icon');
    icon.setAttribute('role','img');icon.setAttribute('aria-label',summary(marker));icon.title=summary(marker);
    if(marker.planned)icon.classList.add('is-planned');
    row.querySelector('.route-name').after(icon);
    bind(row,relevant.filter(a=>a===marker||a.stations.includes(ids[i])));
   }
   const closures=active.filter(a=>a.stations.includes(ids[i]));
   const closed=closures.some(a=>!a.lines.length||matches(a.lines,train.line));
   if(closed){row.classList.add('incident-closed');row.append(el('span','incident-label',copy.closed));}
   for(const badge of row.querySelectorAll('.route-transfers .line-badge')){
    if(!closed&&!closures.some(a=>matches(a.lines,badge.textContent)))continue;
    if(!closed)bind(badge,closures.filter(a=>matches(a.lines,badge.textContent)));
    badge.classList.add('incident-transfer');badge.title=copy.transfer;
    badge.setAttribute('aria-label',`${badge.textContent}: ${copy.transfer}`);
   }
  });
  // Repeated stops and circular lines do not uniquely identify an arc.
  for(const [a,[start,end]] of segments){
   if(a.planned)continue;
   for(let i=start;i<end;i++){
    if(rows[i].querySelector('.incident-edge'))continue;
    const edge=el('span','incident-edge'),incoming=el('span','incident-edge-in');
    edge.onclick=incoming.onclick=e=>{e.stopPropagation();show([a]);};
    rows[i].append(edge);rows[i+1].prepend(incoming);
   }
  }
 }
 function tick(){const previous=signature;update();if(previous!==signature)refresh();}
 update();poll();
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){tick();poll();}});
 window.addEventListener('online',()=>poll());
 window.addEventListener('offline',()=>{failed=true;tick();});
 return {update,decorate,poll:()=>poll(true),tick};
}