const labels={
 en:{title:'Service alerts',active:'Current',planned:'Planned',stale:'Out of date',empty:'No alerts reported',unknown:'Alerts unavailable',loading:'Checking alerts…',updated:'Updated',close:'Close',original:'Original in Spanish',source:'Official source',closure:'Closure',suspension:'Service suspended',delay:'Delays',notice:'Service notice',bus:'Replacement bus',closed:'Station closed',transfer:'Transfer unavailable',from:'From',until:'Until'},
 es:{title:'Avisos',active:'En curso',planned:'Previstos',stale:'Sin actualizar',empty:'No hay avisos publicados',unknown:'Avisos no disponibles',loading:'Consultando avisos…',updated:'Actualizado',close:'Cerrar',original:'Aviso original',source:'Fuente oficial',closure:'Cierre',suspension:'Servicio interrumpido',delay:'Retrasos',notice:'Aviso de servicio',bus:'Autobús alternativo',closed:'Estación cerrada',transfer:'Transbordo no disponible',from:'Desde',until:'Hasta'},
 fr:{title:'Infos trafic',active:'En cours',planned:'À venir',stale:'Pas à jour',empty:'Aucune perturbation signalée',unknown:'Infos trafic indisponibles',loading:'Chargement…',updated:'Mise à jour',close:'Fermer',original:'Texte original en espagnol',source:'Source officielle',closure:'Fermeture',suspension:'Trafic interrompu',delay:'Retards',notice:'Info trafic',bus:'Bus de remplacement',closed:'Station fermée',transfer:'Correspondance indisponible',from:'Du',until:'Au'},
 ru:{title:'Изменения в движении',active:'Сейчас',planned:'Запланировано',stale:'Данные устарели',empty:'Сообщений об изменениях нет',unknown:'Нет данных об изменениях',loading:'Проверяем сообщения…',updated:'Обновлено',close:'Закрыть',original:'Оригинал на испанском',source:'Официальный источник',closure:'Закрытие',suspension:'Движение приостановлено',delay:'Задержки',notice:'Объявление',bus:'Компенсационный автобус',closed:'Станция закрыта',transfer:'Пересадка недоступна',from:'С',until:'До'},
 uk:{title:'Зміни в русі',active:'Зараз',planned:'Заплановано',stale:'Дані застаріли',empty:'Повідомлень про зміни немає',unknown:'Немає даних про зміни',loading:'Перевіряємо повідомлення…',updated:'Оновлено',close:'Закрити',original:'Оригінал іспанською',source:'Офіційне джерело',closure:'Закриття',suspension:'Рух призупинено',delay:'Затримки',notice:'Оголошення',bus:'Компенсаційний автобус',closed:'Станція закрита',transfer:'Пересадка недоступна',from:'З',until:'До'},
 zh:{title:'运营公告',active:'当前公告',planned:'计划调整',stale:'信息已过期',empty:'暂无公告',unknown:'暂时无法获取公告',loading:'正在获取公告…',updated:'更新时间',close:'关闭',original:'西班牙语原文',source:'官方来源',closure:'关闭',suspension:'暂停运营',delay:'列车晚点',notice:'运营通知',bus:'接驳巴士',closed:'车站关闭',transfer:'无法换乘',from:'开始',until:'结束'}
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
const touches=(alert,station)=>station&&(
 alert.stations.includes(String(station.id))||alert.segment.includes(String(station.id))||
 station.lines?.some(line=>matches(alert.lines,line)||alert.lines.some(l=>matches([line],l)))
);
const join=parts=>parts.filter(Boolean).join(' · ');

export function initIncidents({network,lang,station,stations,refresh}){
 const button=el('button','incidents-button'),banner=el('button','incidents-banner');
 const dialog=el('dialog','incidents-dialog'),head=el('div','dialog-header'),title=el('h2',''),close=el('button','incidents-close','×');
 const status=el('div','incidents-status'),body=el('div','incidents-body');
 title.id='incidents-title';dialog.id='incidents-dialog';dialog.setAttribute('aria-labelledby',title.id);
 button.id='incidents-button';banner.id='incidents-banner';
 for(const opener of [button,banner]){
  opener.type='button';opener.setAttribute('aria-haspopup','dialog');opener.setAttribute('aria-controls',dialog.id);
  opener.onclick=()=>{update();dialog.showModal();dialog.scrollTop=0;};
 }
 close.onclick=()=>dialog.close();head.append(title,close);dialog.append(head,status,body);document.body.append(dialog);
 document.querySelector('.intro h1').after(button);document.querySelector('.station-panel').after(banner);
 const period=network==='metro'?60000:30000;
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
  const row=el('article','incident'),details=el('details',''),original=el('p','',a.text);
  row.append(el('strong','',summary(a)));
  const start=time(a.start),end=time(a.end);
  if(start||end)row.append(el('div','incident-time',join([start&&`${copy.from} ${start}`,end&&`${copy.until} ${end}`])));
  original.lang='es';details.dataset.id=a.id;details.append(el('summary','',copy.original),original);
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
  alerts=(feed?.alerts||[]).filter(a=>!(Date.parse(a.end)<=now)).map(a=>({...a,planned:a.planned||Date.parse(a.start)>now})).sort((a,b)=>a.planned-b.planned);
  const state=!feed&&!failed?copy.loading:stale?alerts.length?copy.stale:copy.unknown:'';
  const count=state?alerts.length?`${alerts.length} !`:failed||feed?'!':'…':String(alerts.length);
  button.textContent=count;button.dataset.state=state?'unknown':alerts.length?'alerts':'clear';
  button.title=join([copy.title,state,feed&&String(alerts.length)]);button.setAttribute('aria-label',button.title);
  const relevant=alerts.filter(a=>touches(a,selected));
  banner.hidden=!relevant.length;
  if(relevant.length){
   const first=relevant[0];banner.dataset.planned=String(first.planned);
   banner.textContent=join([state,first.planned&&copy.planned,first.planned&&time(first.start),summary(first),relevant.length>1&&`+${relevant.length-1}`]);
  }
  title.textContent=copy.title;close.setAttribute('aria-label',copy.close);
  const stamp=time(feed?.updatedAt);status.textContent=join([state,stamp&&`${copy.updated}: ${stamp}`]);status.classList.toggle('is-stale',stale);
  const key=JSON.stringify([lang(),state,alerts,alerts.map(summary),selected?.id]);
  if(key===signature)return;
  signature=key;
  const expanded=new Set(Array.from(body.querySelectorAll('details[open]'),d=>d.dataset.id));
  body.replaceChildren();
  if(!alerts.length&&!state)body.append(el('p','',copy.empty));
  for(const planned of [false,true]){
   const group=alerts.filter(a=>a.planned===planned);if(!group.length)continue;
   body.append(el('h3',planned?'is-planned':'',planned?copy.planned:stale?copy.stale:copy.active));
   group.sort((a,b)=>Number(touches(b,selected))-Number(touches(a,selected)));
   for(const a of group){const row=entry(a);row.querySelector('details').open=expanded.has(a.id);body.append(row);}
  }
 }
 async function poll(){
  if(pending||document.hidden)return;
  pending=true;last=Date.now();
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
  try{
   const res=await fetch(`/api/incidents?network=${network}`,{cache:'no-store',signal:controller.signal});
   if(!res.ok)throw Error();
   const next=await res.json();
   if(!Array.isArray(next.alerts)||!next.alerts.every(a=>[a.lines,a.stations,a.segment].every(Array.isArray)))throw Error();
   feed=next;failed=false;
  }catch{failed=true;}
  finally{clearTimeout(timeout);pending=false;}
  const previous=signature;update();if(previous!==signature)refresh();
 }
 function decorate(card,train,data,path){
  card.querySelectorAll('.incident-warning,.incident-edge,.incident-edge-in,.incident-label').forEach(node=>node.remove());
  card.querySelectorAll('.incident-transfer').forEach(node=>{
   node.classList.remove('incident-transfer');node.removeAttribute('title');node.removeAttribute('aria-label');
  });
  const rows=Array.from(card.querySelectorAll('.route-stop'));
  for(const row of rows)row.classList.remove('incident-closed');
  if(!alerts.length)return;
  const ids=path?.stopIds?.map(String)||[];
  const ahead=ids.length?ids.slice(path.current):[String(data.station?.id)];
  const relevant=alerts.filter(a=>a.lines.length?matches(a.lines,train.line):a.stations.some(id=>ahead.includes(id)));
  if(relevant.length){
   const warning=el('span','incident-warning');
   for(const planned of [false,true]){
    const group=relevant.filter(a=>a.planned===planned);if(!group.length)continue;
    const text=join([stale&&copy.stale,planned&&copy.planned,summary(group[0]),group.length>1&&`+${group.length-1}`]);
    warning.append(el('span',planned?'is-planned':'',text));
   }
   card.querySelector('.forecast-hint').before(warning);
  }
  if(stale||!rows.length||ids.length!==rows.length)return;
  // Only explicit station IDs imply closure. A line-specific closure can
  // disable a transfer without closing the station on the displayed line.
  const active=alerts.filter(a=>!a.planned);
  rows.forEach((row,i)=>{
   const closures=active.filter(a=>a.stations.includes(ids[i]));
   const closed=closures.some(a=>!a.lines.length||matches(a.lines,train.line));
   if(closed){row.classList.add('incident-closed');row.append(el('span','incident-label',copy.closed));}
   for(const badge of row.querySelectorAll('.route-transfers .line-badge')){
    if(!closed&&!closures.some(a=>matches(a.lines,badge.textContent)))continue;
    badge.classList.add('incident-transfer');badge.title=copy.transfer;
    badge.setAttribute('aria-label',`${badge.textContent}: ${copy.transfer}`);
   }
  });
  // Repeated stops and circular lines do not uniquely identify an arc.
  if(new Set(ids).size!==ids.length||network==='metro'&&['6','12'].includes(code(train.line)))return;
  for(const a of active){
   if(a.segment.length!==2||!matches(a.lines,train.line))continue;
   const [start,end]=a.segment.map(id=>ids.indexOf(id)).sort((x,y)=>x-y);
   if(start<0)continue;
   for(let i=start;i<end;i++){
    if(rows[i].querySelector('.incident-edge'))continue;
    rows[i].append(el('span','incident-edge'));rows[i+1].prepend(el('span','incident-edge-in'));
   }
  }
 }
 update();poll();setInterval(poll,period);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&Date.now()-last>=period)poll();});
 window.addEventListener('online',poll);
 window.addEventListener('offline',()=>{failed=true;update();refresh();});
 return {update,decorate,poll};
}
