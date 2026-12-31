const labels={
 en:{accessibility:'Accessibility',change:'Service changes',analysis:'Summary updated',later:'Planned restrictions today',noTrains:'No train service between',closedStops:'Closed stations',title:'Service alerts',active:'Current',planned:'Planned',stale:'Out of date',empty:'No alerts reported',unknown:'Alerts unavailable',loading:'Checking alerts…',updated:'Updated',close:'Close',original:'Original in Spanish',source:'Official source',closure:'Closure',suspension:'Service suspended',notice:'Service notice',bus:'Replacement bus',closed:'Station closed',transfer:'Transfer unavailable',from:'From',until:'Until'},
 es:{accessibility:'Accesibilidad',change:'Cambios de servicio',analysis:'Resumen actualizado',later:'Restricciones previstas hoy',noTrains:'Sin servicio entre',closedStops:'Estaciones cerradas',title:'Avisos',active:'En curso',planned:'Previstos',stale:'Sin actualizar',empty:'No hay avisos publicados',unknown:'Avisos no disponibles',loading:'Consultando avisos…',updated:'Actualizado',close:'Cerrar',original:'Aviso original',source:'Fuente oficial',closure:'Cierre',suspension:'Servicio interrumpido',notice:'Aviso de servicio',bus:'Autobús alternativo',closed:'Estación cerrada',transfer:'Transbordo no disponible',from:'Desde',until:'Hasta'},
 fr:{accessibility:'Accessibilité',change:'Trafic modifié',analysis:'Résumé mis à jour',later:'Perturbations prévues ce jour',noTrains:'Trafic interrompu entre',closedStops:'Stations fermées',title:'Infos trafic',active:'En cours',planned:'À venir',stale:'Pas à jour',empty:'Aucune perturbation signalée',unknown:'Infos trafic indisponibles',loading:'Chargement…',updated:'Mise à jour',close:'Fermer',original:'Texte original en espagnol',source:'Source officielle',closure:'Fermeture',suspension:'Trafic interrompu',notice:'Info trafic',bus:'Bus de remplacement',closed:'Station fermée',transfer:'Correspondance indisponible',from:'Du',until:'Au'},
 ru:{accessibility:'Доступность',change:'Изменения в движении',analysis:'Сводка обновлена',later:'Сегодня планируются ограничения',noTrains:'Поезда не ходят на участке',closedStops:'Закрытые станции',title:'Изменения в движении',active:'Сейчас',planned:'Запланировано',stale:'Данные устарели',empty:'Сообщений об изменениях нет',unknown:'Нет данных об изменениях',loading:'Проверяем сообщения…',updated:'Обновлено',close:'Закрыть',original:'Оригинал на испанском',source:'Официальный источник',closure:'Закрытие',suspension:'Движение приостановлено',notice:'Объявление',bus:'Компенсационный автобус',closed:'Станция закрыта',transfer:'Пересадка недоступна',from:'С',until:'До'},
 uk:{accessibility:'Доступність',change:'Зміни в русі',analysis:'Зведення оновлено',later:'Обмеження сьогодні',noTrains:'Поїзди не курсують на ділянці',closedStops:'Закриті станції',title:'Зміни в русі',active:'Зараз',planned:'Заплановано',stale:'Дані застаріли',empty:'Повідомлень про зміни немає',unknown:'Немає даних про зміни',loading:'Перевіряємо повідомлення…',updated:'Оновлено',close:'Закрити',original:'Оригінал іспанською',source:'Офіційне джерело',closure:'Закриття',suspension:'Рух призупинено',notice:'Оголошення',bus:'Компенсаційний автобус',closed:'Станція закрита',transfer:'Пересадка недоступна',from:'З',until:'До'},
 zh:{accessibility:'无障碍设施',change:'运营调整',analysis:'摘要更新于',later:'今日计划调整',noTrains:'停运区间',closedStops:'关闭车站',title:'运营公告',active:'当前公告',planned:'计划调整',stale:'信息已过期',empty:'暂无公告',unknown:'暂时无法获取公告',loading:'正在获取公告…',updated:'更新时间',close:'关闭',original:'西班牙语原文',source:'官方来源',closure:'关闭',suspension:'暂停运营',notice:'运营通知',bus:'接驳巴士',closed:'车站关闭',transfer:'无法换乘',from:'开始',until:'结束'}
};
function el(tag,cls,text){
 const node=document.createElement(tag);node.className=cls;
 if(text!=null)node.textContent=text;
 return node;
}
const routeScope={ru:'На маршруте',en:'On this route',es:'En el recorrido',fr:'Sur le trajet',uk:'На маршруті',zh:'沿途'};
const lineOutage={ru:'Нет движения на этой станции',en:'No service at this station',es:'Sin servicio en esta estación',fr:'Pas de service à cette station',uk:'Немає руху на цій станції',zh:'本站暂停服务'};
const interrupted=(a,id,line)=>Object.entries(a.lineStops||{}).some(([l,stops])=>matches([l],line)&&stops.includes(id));
const sectionLabels={
 ru:['Впереди закрыт участок','Нет движения на участке'],en:['Section closed ahead','No service on this section'],
 es:['Tramo cortado más adelante','Tramo sin servicio'],fr:['Tronçon fermé plus loin','Tronçon non desservi'],
 uk:['Попереду закрито ділянку','Немає руху на ділянці'],zh:['前方区间停运','区间停运']
};
const impactKeys=['transferOnly','skipStop','shortTurn','platform','lift','escalator','terminus','noService'];
const impacts={
 ru:['Закрыта на выход','Без остановки','Сокращённый маршрут','Платформа','Лифт','Эскалатор','Конечная','Нет движения'],
 en:['Transfers only','Non-stop','Shortened route','Platform','Lift','Escalator','Last stop','No service'],
 es:['Solo transbordo','Sin parada','Recorrido reducido','Andén','Ascensor','Escalera mecánica','Fin de trayecto','Sin servicio'],
 fr:['Correspondance uniquement','Sans arrêt','Trajet écourté','Quai','Ascenseur','Escalier mécanique','Terminus','Trafic interrompu'],
 uk:['Лише пересадка','Без зупинки','Скорочений маршрут','Платформа','Ліфт','Ескалатор','Кінцева','Рух зупинено'],
 zh:['仅可换乘','通过不停','区间运行','站台','电梯','自动扶梯','终点站','停运']
};
for(const [locale,words] of Object.entries(impacts))impactKeys.forEach((key,i)=>labels[locale][key]=words[i]);
const priority=['suspension','closure','shortTurn','skipStop','transferOnly','platform','lift','escalator','accessibility','change','notice'];
const icons={
 bus:'M5 18V6Q5 3 8 3H16Q19 3 19 6V18Q19 19 18 19H6Q5 19 5 18ZM5 7H19M5 13H19M8 16h1m6 0h1M7 19v2m10-2v2',
 suspension:'M12 3 2 21h20L12 3Z M12 9v5m0 3v.2',
 transferOnly:'M3 7h15l-4-4m4 4-4 4M21 17H6l4-4m-4 4 4 4',
 skipStop:'M2 12h19l-5-5m5 5-5 5M8 3v5m0 8v5',
 shortTurn:'M3 12h13l-5-5m5 5-5 5M21 4v16',
 platform:'M3 4h18v12H3z M8 16v5m8-5v5M7 10h10l-3-3m3 3-3 3',
 lift:'M3 3h18v18H3z M8 16V8l-3 3m3-3 3 3 M16 8v8l-3-3m3 3 3-3',
 escalator:'M2 16h5L17 6h5v5h-3L9 21H2z M8 14V9M9 5a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
 closure:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M7 12h10',
 hours:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M12 6v6l4 2',
 accessibility:'M14 4a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M3 8l9 2 9-2 M12 10v4l-5 8m5-8 5 8',
 change:'M3 7h17l-4-4m4 4-4 4 M21 17H4l4 4m-4-4 4-4',
 notice:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M12 11v6m0-10v.4'
};
function symbol(kind){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 const path=document.createElementNS(svg.namespaceURI,'path');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
 svg.setAttribute('class','incident-symbol');path.setAttribute('d',icons[kind]);svg.append(path);
 return svg;
}
const code=line=>{
 const raw=String(line).toUpperCase().replace(/^L(?=\d)/,'');
 return ({0:'R',51:'ML1',52:'ML2',53:'ML3'})[raw]||raw;
};
// A family bulletin covers both branches, but a branch bulletin does not identify a generic train.
const matches=(lines,line)=>lines.some(l=>code(l)===code(line)||code(l)===code(line).replace(/^(C[48])[AB]$/,'$1'));
// An explicit transfer-only report refines a generic station closure on the
// same line, but cannot override an independent confirmed service suspension.
const stationClosed=(a,id,line,all)=>a.stations.includes(String(id))&&(!a.lines.length||matches(a.lines,line))&&!(!a.planned&&a.kind==='closure'&&all.some(b=>!b.planned&&b.kind==='transferOnly'&&b.affected.includes(String(id))&&matches(b.lines,line)));
const madridDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit'});
const join=parts=>parts.filter(Boolean).join(' · ');

export function initIncidents({network,fare,lang,station,stations,refresh,jumpButton}){
 function busCode(a){
  if(!a.bus)return '';
  for(const src of [a,...(a.sources||[])]){
   const text=src.text||'';
   const found=text.match(/\b(?:servicio especial(?: de autob(?:ús|uses))?|autob(?:ús|uses) (?:sustitutivo|alternativo)s?|lanzadera)\s*(?:de la )?(?:línea |n[º°.]?\s*)?[:(\-]?\s*((?:SE|S|E|BUS)\s*[-]?\s*\d{1,4}[AB]?|\d{1,3}[AB]?)\b/iu);
   if(found&&!/^\s*(?::|minutos|horas|de\s)/i.test(text.slice(found.index+found[0].length)))return found[1].replace(/[ -]/g,'').toUpperCase();
  }
  // EMT confirms S10 for these works only, not a general L10 → S10 rule.
  const day=madridDay.format(Date.now());
  return network==='metro'&&a.lines.includes('10')&&a.segment.slice().sort().join(',')==='477,562'&&
   /Santiago Bernab[eé]u/i.test(a.text)&&day>='2026-03-28'&&day<='2027-01-10'?'S10':'';
 }
 function openClosed(id,line){
  if(stale)return false;
  const group=alerts.filter(a=>!a.planned&&stationClosed(a,id,line,alerts));
  if(!group.length)return false;
  show(group,id);return true;
 }
 const hours=el('div','service-hours');hours.id='service-hours';
 const hourLabels={ru:['Сегодня до','Открытие в'],en:['Today until','Opens at'],es:['Hoy hasta las','Apertura a las'],fr:['Aujourd’hui jusqu’à','Ouverture à'],uk:['Сьогодні до','Відкриття о'],zh:['今日运营至','开始运营']};
 const banner=el('button','incidents-banner');
 const dialog=el('dialog','incidents-dialog'),head=el('div','dialog-header'),title=el('h2',''),close=el('button','incidents-close','×');
 const status=el('div','incidents-status'),body=el('div','incidents-body');
 title.id='incidents-title';dialog.id='incidents-dialog';dialog.setAttribute('aria-labelledby',title.id);
 banner.id='incidents-banner';
 let opened=[],jumpId;
 function show(group,id=null){
  jumpId=id;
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
 document.querySelector('.station-panel').after(hours,banner);
 let period=600000;
 let timer;
 let feed=null,pending=false,failed=false,last=0,alerts=[],stale=false,copy,names,signature;
 function summary(a){
  const place=ids=>ids.map(id=>names.get(id));
  const ends=place(a.segment),closed=place(a.stations).filter(Boolean),affected=place(a.affected).filter(Boolean);
  return join([a.lines.join(', '),copy[a.kind]||copy.notice,ends.length===2&&ends.every(Boolean)&&ends.join(' – '),
   affected.join(', '),closed.length&&`${a.kind==='closure'?'':copy.closure+': '}${closed.join(', ')}`,a.bus&&copy.bus]);
 }
 function upcoming(a){
  const at=new Intl.DateTimeFormat(lang(),{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'Europe/Madrid'}).format(Date.parse(a.previewAt||a.start));
  const type=a.kind==='suspension'?({ru:'Приостановка движения',en:'Service suspension',es:'Suspensión del servicio',fr:'Interruption du service',uk:'Призупинення руху',zh:'暂停运营'}[lang()]):copy[a.kind];
  return join([`${copy.from} ${at}`,type||copy.change]);
 }
 function time(value){
  return Number.isFinite(Date.parse(value))?new Intl.DateTimeFormat(lang(),{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Madrid'}).format(new Date(value)):'';
 }
 function original({text,url}){
  const details=el('div','incident-original'),header=el('div','incident-language',copy.original);
  if(typeof url==='string'&&/^https:\/\//i.test(url)&&URL.canParse(url)){
   const link=el('a','',copy.source);link.href=url;link.target='_blank';link.rel='noopener noreferrer';header.append(link);
  }
  const message=el('p','',text);message.lang='es';details.append(header,message);
  return details;
 }
 function platformChange(a){
  const node=el('span','platform-change',copy.platform+' ');
  node.append(el('s','',a.oldPlatform),' → ',el('strong','',a.newPlatform));
  return node;
 }
 function entry(a){
  const row=el('article','incident');
  const place=id=>names.has(id)?[names.get(id),fare(id)].filter(Boolean).join(' · '):null;
  const ends=a.segment.map(place),closed=a.stations.map(place).filter(Boolean);
  const localized=a.summary?.[lang()];
  const text=typeof localized==='string'?localized.trim():'';
  const affected=a.affected.filter(id=>fare(id)||!text.includes(names.get(id))).map(place).filter(Boolean);
  const segment=ends.length===2&&ends.every(Boolean)?ends.join(' – '):'';
  const type=segment&&a.kind==='suspension'?copy.noTrains:copy[a.kind];
  const heading=el('strong','',join([a.networkWide?(network==='metro'?'Metro':'Cercanías'):a.lines.join(', '),type])+(segment?' '+segment:''));
  heading.prepend(symbol(a.kind));row.append(heading);
  if(a.kind==='platform')row.append(platformChange(a));
  if(a.closing||a.opening)row.append(el('p','incident-summary',(hourLabels[lang()]||hourLabels.en)[a.closing?0:1]+' '+(a.closing||a.opening)));
  if(text)row.append(el('p','incident-summary',text));
  if(affected.length)row.append(el('div','incident-section',affected.join(', ')));
  if(closed.length)row.append(el('div','incident-section',`${copy.closedStops}: ${closed.join(', ')}`));
  if(a.bus){
   const number=busCode(a),section=el('div','incident-section',copy.bus);
   if(number==='S10'&&network==='metro'){
    const link=el('a','bus-link','EMT S10');link.href='https://www.emtmadrid.es/EMTBUS/Mi-linea?linea=S10';link.target='_blank';link.rel='noopener noreferrer';section.append(' · ',link);
   }else if(number)section.append(' · '+number);
   row.append(section);
  }
  const start=a.opening?'':time(a.start),end=a.opening?'':time(a.end);
  if(start||end)row.append(el('div','incident-time',join([start&&`${copy.from} ${start}`,end&&`${copy.until} ${end}`])));
  row.append(original(a));
  if(Array.isArray(a.sources))for(const source of a.sources){
   if(typeof source?.text==='string')row.append(original(source));
  }
  const analyzed=time(a.analyzedAt);
  if(analyzed&&text)row.append(el('div','incident-analysis',`${copy.analysis}: ${analyzed}`));
  return row;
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
   const start=Date.parse(a.previewAt||a.start);
   return Number.isFinite(start)?start<=now+1800000:!a.planned;
  }).map(a=>({...a,planned:Date.parse(a.previewAt||a.start)>now})).sort((a,b)=>a.planned-b.planned||priority.indexOf(a.kind)-priority.indexOf(b.kind));
  const state=stale?copy.stale:'';
  const relevant=alerts.filter(a=>!a.planned&&!stale&&selected?.lines?.some(l=>stationClosed(a,selected?.id,l,alerts)));
  const here=a=>a.affected.includes(String(selected?.id));
  const visible=a=>selected?.lines?.filter(l=>matches(a.lines,l))||[];
  const times=alerts.filter(a=>(a.closing||a.opening)&&(a.networkWide||visible(a).length&&(!a.affected.length||here(a))));
  alerts=alerts.filter(a=>!a.closing&&!a.opening);
  hours.replaceChildren();
  for(const a of times){
   const chip=el('button','incidents-banner');chip.type='button';
   const label=(hourLabels[lang()]||hourLabels.en)[a.closing?0:1];
   const scope=a.networkWide?(network==='metro'?'Metro':'Cercanías'):join([here(a)&&selected.name,here(a)&&fare(selected.id),visible(a).join(', ')]);
   chip.append(symbol('hours'),`${scope} · ${label} ${a.closing||a.opening}`);
   chip.classList.toggle('is-planned',a.planned);
   bind(chip,[a]);hours.append(chip);
  }
  for(const a of alerts){
   if(a.planned){
    const lines=visible(a).filter(line=>here(a)||a.stations.includes(String(selected.id))||interrupted(a,String(selected.id),line)||a.segment.includes(String(selected.id))||(!a.stations.length&&!a.affected.length&&!a.segment.length));
    if(stale||!lines.length)continue;
    const chip=el('button','incidents-banner is-planned',join([lines.join(', '),upcoming(a)]));
    chip.type='button';chip.prepend(symbol('hours'));bind(chip,[a]);hours.append(chip);
    continue;
   }
   if(stale||!here(a)||!visible(a).length||!['transferOnly','lift','escalator','skipStop'].includes(a.kind))continue;
   const chip=el('button','incidents-banner',join([visible(a).join(', '),copy[a.kind]]));
   chip.type='button';chip.prepend(symbol(a.kind));bind(chip,[a]);hours.append(chip);
  }
  // Check full closure against the whole station, not the current filter.
  const all=selected?.allLines||[];
  const full=relevant.length>0&&all.length>0&&all.every(l=>relevant.some(a=>stationClosed(a,selected.id,l,alerts)));
  banner.hidden=!full;
  if(full){
   bind(banner,relevant);banner.replaceChildren(symbol('closure'),copy.closed);
  }else if(!stale){
   for(const line of selected?.lines||[]){
    const group=alerts.filter(a=>!a.planned&&matches(a.lines,line)&&(stationClosed(a,selected.id,line,alerts)||interrupted(a,String(selected.id),line)));
    if(!group.length)continue;
    const label=network==='metro'&&/^\d+$/.test(line)?'L'+line:line;
    const chip=el('button','incidents-banner line-outage',join([label,lineOutage[lang()]||lineOutage.en]));
    chip.type='button';chip.prepend(symbol('suspension'));bind(chip,group);hours.append(chip);
   }
  }
  title.textContent=copy.title;close.setAttribute('aria-label',copy.close);
  const stamp=time(feed?.updatedAt);status.textContent=join([state,stamp&&`${copy.updated}: ${stamp}`]);status.classList.toggle('is-stale',stale);
  const key=JSON.stringify([lang(),state,times,alerts,alerts.map(summary),relevant,selected?.id]);
  if(key===signature)return;
  signature=key;
  if(dialog.open){
   const live=[...times,...alerts].filter(a=>opened.includes(a.id));
   if(live.length)fill(live);else dialog.close();
  }
 }
 function fill(relevant){
  body.replaceChildren();
  const destinations=new Set();
  for(const planned of [false,true]){
   const group=relevant.filter(a=>a.planned===planned);if(!group.length)continue;
   body.append(el('h3',planned?'is-planned':'',planned?copy.planned:stale?copy.stale:copy.active));
   for(const a of group){
    body.append(entry(a));
    if(!planned&&!stale)for(const id of a.stations)if(!jumpId||String(jumpId)===id)destinations.add(id);
   }
  }
  for(const id of destinations){const button=jumpButton(id,dialog);if(button)body.append(button);}
 }
 async function poll(force=false){
  if(pending||document.hidden||!navigator.onLine)return;
  if(!force&&last&&Date.now()-last<period){
   clearTimeout(timer);timer=setTimeout(()=>poll(),Math.max(1,period-(Date.now()-last)));return;
  }
  pending=true;last=Date.now();period=600000;
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),30000);
  try{
   const res=await fetch(`/api/incidents?network=${network}`,{cache:'no-store',signal:controller.signal});
   if(!res.ok)throw Error();
   const next=await res.json();
   if(Number.isFinite(next.refreshInMs))period=Math.min(600000,Math.max(250,next.refreshInMs));
   if(!Array.isArray(next.alerts)||!next.alerts.every(a=>[a.lines,a.stations,a.segment].every(Array.isArray)))throw Error();
   feed={...next,alerts:next.alerts.filter(a=>a.kind!=='delay').map(a=>({...a,
    kind:Object.hasOwn(icons,a.kind)?a.kind:'notice',
    stations:a.stations.map(String),segment:a.segment.map(String),
    affected:Array.isArray(a.affected)?a.affected.map(String):[]
   }))};failed=false;
  }catch{failed=true;}
  finally{clearTimeout(timeout);pending=false;}
  clearTimeout(timer);timer=setTimeout(()=>poll(),Math.max(1,period-(Date.now()-last)));
  tick();
 }
 function decorate(card,train,data,path){
  card.querySelectorAll('.impact-text,.platform-change,.route-bus,.incident-row,.incident-edge,.incident-edge-in,.incident-label,.incident-icon').forEach(node=>node.remove());
  card.querySelectorAll('.incident-transfer').forEach(node=>{
   node.classList.remove('incident-transfer');node.removeAttribute('title');node.removeAttribute('aria-label');
  });
  const rows=Array.from(card.querySelectorAll('.route-stop'));
  for(const row of rows)row.classList.remove('incident-closed','incident-beyond','incident-cut','incident-skip');
  if(!alerts.length)return;
  const ids=path?.stopIds?.map(String)||[];
  const current=path?.current;
  const routed=Number.isInteger(current)&&current>=0&&ids[current]===String(data.station?.id);
  const simple=new Set(ids).size===ids.length&&!(network==='metro'&&['6','12'].includes(code(train.line)));
  const segments=new Map(),markers=new Map(),routeLocations=new Map();
  const relevant=[];
  const applicable=alerts.filter(a=>matches(a.lines,train.line)&&(!a.directionId||routed&&a.directionId===ids.at(-1)));
  let cut=Infinity;
  if(simple&&routed&&!stale)for(const a of applicable){
   if(a.planned||a.kind!=='shortTurn'||!a.directionId)continue;
   const end=ids.indexOf(a.affected[0]);
   if(end>current)cut=Math.min(cut,end);
  }
  for(const a of applicable){
   if(!a.planned&&a.kind==='platform'&&a.affected.includes(String(data.station?.id))&&!stale){
    if(train.platform&&![a.oldPlatform,a.newPlatform].includes(String(train.platform)))continue;
    const node=platformChange(a);bind(node,[a]);card.querySelector('.subline')?.append(node);
   }
   if(!a.stations.length&&!a.segment.length&&!a.affected.length){
    if(a.kind==='change')relevant.push(a);
    continue;
   }
   if(!routed)continue;
   const ahead=ids.flatMap((id,i)=>i>current&&i<=cut&&id!==ids[current]&&(stationClosed(a,id,train.line,alerts)||a.affected.includes(id))?[i]:[]);
   if(simple&&a.segment.length===2){
    const [start,end]=a.segment.map(id=>ids.indexOf(id)).sort((x,y)=>x-y);
    if(start>=0&&start<end&&end>current&&end<=cut){
     segments.set(a,[Math.max(start,current),end]);
     if(!ahead.length)ahead.push(start>current?start:current+1);
    }
   }
   if(!ahead.length)continue;
   relevant.push(a);
   routeLocations.set(a,[...new Set(ahead.map(i=>path.stops[i]||names.get(ids[i])).filter(Boolean))]);
   if(a.planned)continue;
   for(const i of ahead){
    if(!markers.has(i))markers.set(i,[]);
    markers.get(i).push(a);
   }
  }
  if(relevant.length){
   const warning=el('span','incident-warning');
   const alert=relevant[0],{kind,planned}=alert;
   const text=stale?copy.stale:planned?upcoming(alert):kind==='closure'?copy.closed:kind==='shortTurn'&&Number.isFinite(cut)?copy.terminus:copy[kind];
   const locations=routeLocations.get(alert)||[];
   const ends=alert.segment.map(id=>path?.stops?.[ids.indexOf(id)]||names.get(id));
   const scoped=kind==='suspension'&&ends.length===2&&ends.every(Boolean)?ends.join(' — '):
    locations.length>2?locations[0]+' (+'+(locations.length-1)+')':locations.join(', ');
   const prefix=scoped||routeScope[lang()]||routeScope.en;
   const shortText=text?text[0].toLocaleLowerCase(lang())+text.slice(1):copy.notice;
   const chip=el('span',planned&&!stale?'is-planned':'',prefix+': '+shortText);
   if(kind==='suspension'&&!stale&&!planned){
    const alert=relevant[0],section=segments.get(alert);
    const ahead=section?section[0]>current:!alert.segment.includes(ids[current]);
    const ends=section?alert.segment.map(id=>ids.indexOf(id)).sort((a,b)=>a-b).map(i=>path.stops[i]):alert.segment.map(id=>names.get(id));
    const label=(sectionLabels[lang()]||sectionLabels.en)[ahead?0:1];
    const details=el('span','section-label',label);
    if(ends.length===2&&ends.every(Boolean)){
     details.append(': ',el('span','section-ends',ends.join(' — ')));
     chip.replaceChildren(details);chip.classList.toggle('section-ahead',ahead);
    }
   }
   chip.dataset.kind=kind;chip.prepend(symbol(kind));warning.append(chip);
   bind(warning,relevant);
   const row=el('span','incident-row');
   row.append(warning);
   card.insertBefore(row,card.querySelector(':scope > .forecast-hint, :scope > .route-panel'));
  }
  if(!routed||stale||!rows.length||ids.length!==rows.length)return;
  // Only explicit station IDs imply closure. A line-specific closure can
  // disable a transfer without closing the station on the displayed line.
  const active=alerts.filter(a=>!a.planned);
  rows.forEach((row,i)=>{
   if(i<=current||ids[i]===ids[current])return;
   if(i>cut){row.classList.add('incident-beyond');return;}
   const group=markers.get(i)||[];
   for(const marker of group){
    const kind=marker.kind;
    const icon=el('span','incident-icon');icon.append(symbol(kind));
    icon.dataset.kind=kind;icon.dataset.routeFocus=JSON.stringify(['incident',marker.id]);
    icon.setAttribute('role','img');icon.setAttribute('aria-label',summary(marker));icon.title=summary(marker);
    row.querySelector('.route-name').after(icon);bind(icon,group);
    if(kind==='skipStop')row.classList.add('incident-skip');
    if(i===cut)row.classList.add('incident-cut');
    if(kind==='suspension'||impactKeys.includes(kind)){
     const text=kind==='suspension'?copy.noService:kind==='shortTurn'&&i===cut?copy.terminus:copy[kind];
     const label=el('span','impact-text',kind==='platform'?'':text);
     if(kind==='platform')label.append(platformChange(marker));
     label.dataset.kind=kind;label.dataset.routeFocus=JSON.stringify(['impact',marker.id]);bind(label,group);row.append(label);
    }
   }
   const closed=active.some(a=>stationClosed(a,ids[i],train.line,active));
   if(closed){row.classList.add('incident-closed');row.append(el('span','incident-label',copy.closed));}
   for(const badge of row.querySelectorAll('.route-transfers .line-badge')){
    const blocked=active.filter(a=>stationClosed(a,ids[i],badge.textContent,active)||interrupted(a,ids[i],badge.textContent));
    if(!closed&&!blocked.length)continue;
    if(!closed){badge.dataset.routeFocus=JSON.stringify(['transfer',badge.textContent]);bind(badge,blocked);}
    badge.classList.add('incident-transfer');badge.title=copy.transfer;
    badge.setAttribute('aria-label',`${badge.textContent}: ${copy.transfer}`);
   }
  });
  // Repeated stops and circular lines do not uniquely identify an arc.
  for(const [a,[start,end]] of [...segments].sort(([a],[b])=>Number(b.bus)-Number(a.bus))){
   if(a.planned)continue;
   if(a.bus&&!rows[start].querySelector('.route-bus')){
    const number=busCode(a),bus=el('span','route-bus',number);
    bus.prepend(symbol('bus'));bus.title=join([copy.bus,number]);bus.setAttribute('aria-label',bus.title);
    bus.dataset.routeFocus=JSON.stringify(['bus',a.id]);bind(bus,[a]);rows[start].querySelector('.route-name').after(bus);
   }
   for(let i=start;i<end;i++){
    if(rows[i].querySelector('.incident-edge'))continue;
    const edge=el('span','incident-edge'),incoming=el('span','incident-edge-in');
    if(a.bus){
     for(const half of [edge,incoming]){
      half.classList.add('bus-edge');
      const turn=half===edge&&i===start?' bus-out':half===incoming&&i+1===end?' bus-in':'';
      half.append(el('span','bus-bypass'+turn));
     }
    }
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
 return {openClosed,update,decorate,poll:()=>poll(true),tick};
}