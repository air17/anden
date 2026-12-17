// Only the public key leaves this browser. Sign each individual operation.
const algorithm={name:'ECDSA',namedCurve:'P-256'};
const encode=data=>btoa(String.fromCharCode(...new Uint8Array(data)));
async function store(value){
 return new Promise((resolve,reject)=>{
  const open=indexedDB.open('anden-device',1);
  open.onupgradeneeded=()=>open.result.createObjectStore('keys');
  open.onerror=()=>reject(open.error);
  open.onsuccess=()=>{
   const db=open.result,tx=db.transaction('keys',value?'readwrite':'readonly');
   const keys=tx.objectStore('keys'),req=value?keys.put(value,'owner'):keys.get('owner');
   tx.oncomplete=()=>{db.close();resolve(req.result);};
   tx.onabort=()=>{db.close();reject(tx.error);};
  };
 });
}
async function send(pair,action,token=''){
 const pub=encode(await crypto.subtle.exportKey('raw',pair.publicKey));
 const nonce=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
 const ts=Math.floor(Date.now()/1000);
 const bytes=new TextEncoder().encode(`anden:1:${action}:${ts}:${nonce}:${pub}:${token}`);
 const signature=encode(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},pair.privateKey,bytes));
 const res=await fetch('/api/admin',{method:'POST',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000),headers:{'Content-Type':'application/json'},body:JSON.stringify({action,ts,nonce,public:pub,token,signature})});
 if(!res.ok)throw Error(String(res.status));
 return res.json();
}
const clock=value=>value?new Intl.DateTimeFormat('ru',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Madrid'}).format(new Date(value)):'нет данных';
const labels={catalogues:['Каталоги','Станции, пересадки и цвета · еженедельно'],gtfs:['Расписание Cercanías','Рейсы и остановки · дважды в день'],incidents:['Происшествия','Раз в 10 мин при открытом табло'],board:['Табло','Сбросить кэш и запросить выбранную станцию']};
function node(tag,text,cls){const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n;}
export async function setupAdmin(onRefresh){
 const token=location.hash.match(/^#activate=([A-Za-z0-9_-]{43})$/)?.[1];
 if(token)history.replaceState(null,'',location.pathname+location.search);
 let pair;
 try{pair=await store();}catch{if(!token)return;}
 if(!pair&&!token)return;
 const panel=node('dialog');panel.id='anden-admin';panel.lang='ru';panel.setAttribute('aria-label','Управление Andén');
 const header=node('div',null,'aa-head'),close=node('button','×','aa-close');close.setAttribute('aria-label','Закрыть');close.onclick=()=>panel.close();
 header.append(node('b','Andén  /  Управление'),close);
 const body=node('div'),note=node('p',null,'aa-note');note.setAttribute('role','status');panel.append(header,body,note);document.body.append(panel);
 const launch=node('button','Управление','aa-launch');launch.id='admin-open';launch.hidden=true;launch.prepend(node('span',null,'aa-tools'));launch.append(node('span','›','aa-chevron'));
 document.querySelector('main').append(launch);
 let timer,running=false,previous={};
 panel.onclose=()=>clearTimeout(timer);
 launch.onclick=()=>{panel.showModal();request('status');};
 function draw(data){
  const {jobs,networks:n,updated}=data;
  const cards=node('div',null,'aa-cards');
  for(const [key,title] of [['metro','Metro'],['renfe','Cercanías']]){
   const cell=node('div');cell.append(node('b',title),node('span',`Станций: ${n[key].stations}`),node('span',`Событий: ${n[key].count}`),node('small',n[key].stale?'Данные устарели':clock(n[key].updated)));cards.append(cell);
  }
  body.replaceChildren(node('h2','Обновление данных'),cards);
  for(const [key,[title,hint]] of Object.entries(labels)){
   const row=node('div',null,'aa-row'),info=node('div');
   const state={success:'Готово',running:'Обновляем…',error:'Не удалось обновить'}[jobs[key]];
   const time=updated[key]?clock(updated[key]):'';
   info.append(node('b',title),node('small',hint),node('span',[state,time].filter(Boolean).join(' · '),jobs[key]==='error'?'aa-error':'aa-date'));
   const refresh=node('button','↻','aa-refresh');refresh.setAttribute('aria-label','Обновить: '+title);refresh.dataset.job=key;
   refresh.disabled=jobs[key]==='running';refresh.onclick=()=>request(key);row.append(info,refresh);body.append(row);
  }
  const all=node('button','Обновить всё','aa-all');all.disabled=Object.values(jobs).includes('running');all.onclick=()=>request('all');body.append(all);
  note.textContent='Время Мадрида · Ключ сохранён в этом браузере';
  if(Object.keys(jobs).some(k=>previous[k]==='running'&&jobs[k]==='success'))onRefresh();
  previous=jobs;
  if(panel.open&&all.disabled)timer=setTimeout(()=>request('status'),3500);
 }
 async function request(action){
  if(running)return;
  running=true;clearTimeout(timer);note.textContent='Запрос…';
  try{
   if(action==='enroll'&&!pair){
    const keys=await crypto.subtle.generateKey(algorithm,false,['sign','verify']);
    await store(keys);pair=await store();
   }
   const result=await send(pair,action,action==='enroll'?token:'');
   launch.hidden=false;draw(result);
   if(action==='board'||action==='all')onRefresh();
  }catch(e){
   if(e.message==='403'){
    launch.hidden=true;body.replaceChildren();note.textContent='Нет доступа. Ссылка уже использована или истекла. Проверьте часы устройства.';
   }else note.textContent='Не удалось подключиться. Проверьте интернет и доступ к хранилищу браузера.';
  }finally{running=false;}
 }
 if(token){
  const btn=node('button','Привязать этот браузер','aa-all');
  btn.onclick=()=>request('enroll');
  body.append(node('h2','Доступ к Andén'),node('p','Продолжайте только в своём основном браузере. После привязки ссылка перестанет действовать. Предыдущий ключ будет отключён.'),btn);panel.showModal();
 }else await request('status');
}
