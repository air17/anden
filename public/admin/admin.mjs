import {connectDevice,takeInvitation} from '/device.mjs?v=54';

const $=selector=>document.querySelector(selector);
const notice=$('#notice');
const labels={
 catalogues:['Каталоги','Станции, пересадки и цвета · раз в неделю'],
 gtfs:['Расписание Cercanías','Рейсы и остановки · дважды в день'],
 incidents:['Происшествия','Раз в 10 минут, пока открыто табло'],
 board:['Табло','Сбросить кэш прогнозов обеих сетей']
};
const clock=value=>value?new Intl.DateTimeFormat('ru',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Madrid'}).format(new Date(value)):'';
let invitation=takeInvitation(),send,busy=false,timer,latest;

function mount(){
 const panel=document.createElement('div');
 panel.id='anden-admin';
 // Only static markup here. All API text is assigned via textContent.
 panel.innerHTML=`
  <div id="networks"></div>
  <div class="columns">
   <section id="analysis">
    <div class="eyebrow">DeepSeek Flash</div>
    <h2>Анализ происшествий</h2>
    <p>Запускай анализ отдельно от обновления данных. Запросы к DeepSeek могут быть платными.</p>
    <div class="result" role="status">
     <div class="line"><strong id="state"></strong><small id="time"></small></div>
     <p id="message"></p><strong id="count"></strong><div id="sources"></div>
    </div>
    <button id="analyze">Запустить анализ</button>
    <form autocomplete="off">
     <div class="line"><label for="secret">API-ключ</label><span id="configured"></span></div>
     <input type="password" id="secret" autocomplete="off" required spellcheck="false" autocapitalize="none" placeholder="Введи ключ DeepSeek">
     <div class="line"><button id="save" class="outline"></button><button type="button" id="delete">Удалить ключ</button></div>
     <small id="receipt" role="status">Ключ хранится только на сервере.</small>
    </form>
   </section>
   <section id="updates">
    <div class="eyebrow">Andén</div><h2>Обновление данных</h2>
    <div id="jobs"></div><button id="all">Обновить всё</button>
   </section>
  </div>
  <aside id="run-progress" hidden>
   <div role="status" aria-atomic="true"><div class="line"><strong></strong><span></span></div><p></p></div>
   <ol aria-label="Этапы анализа"><li>Сбор</li><li>DeepSeek</li><li>Проверка</li><li>Сохранение</li></ol>
  </aside>`;
 $('main').append(panel);
 for(const [key,[title,hint]] of Object.entries(labels)){
  const row=document.createElement('div');row.className='job line';
  row.innerHTML='<div><strong></strong><small></small><span></span></div><button class="outline" type="button">↻</button>';
  row.querySelector('strong').textContent=title;
  row.querySelector('small').textContent=hint;
  const button=row.querySelector('button');button.dataset.job=key;
  button.setAttribute('aria-label','Обновить: '+title);
  button.onclick=()=>request(key);$('#jobs').append(row);
 }
 $('#all').onclick=()=>request('all');
 $('#analyze').onclick=()=>request('analyze');
 $('#secret').oninput=controls;
 $('form').onsubmit=event=>{
  event.preventDefault();
  if($('#save').disabled)return;
  const value=$('#secret').value.trim();$('#secret').value='';
  request('saveKey',value);
 };
 $('#delete').onclick=()=>{
  if(confirm('Удалить API-ключ DeepSeek с сервера?')){
   $('#secret').value='';request('deleteKey');
  }
 };
}

const stages=['collect','model','verify','save','done'];
const stageNames=['Сбор данных','Разбор DeepSeek','Проверка данных','Сохранение','Анализ завершён'];
let hideProgress;
function progress(ai){
 const dock=$('#run-progress'),step=stages.indexOf(ai?.stage);
 clearTimeout(hideProgress);
 if(step<0){dock.hidden=true;return;}
 const failed=ai.state==='error',running=ai.state==='running';
 if(!running&&dock.hidden)return;
 dock.hidden=false;dock.dataset.state=ai.state;
 const heading=failed?'Ошибка · '+stageNames[step]:stageNames[step];
 const label=running?`${step+1} из 4`:failed?'':'✓';
 for(const [selector,value] of [['strong',heading],['.line span',label],['p',ai.message]]){
  const node=dock.querySelector(selector);if(node.textContent!==value)node.textContent=value;
 }
 dock.querySelectorAll('li').forEach((node,i)=>{
  node.classList.toggle('complete',i<step);
  if(i===step)node.setAttribute('aria-current','step');else node.removeAttribute('aria-current');
 });
 if(!running)hideProgress=setTimeout(()=>dock.hidden=true,failed?12000:5500);
}

function controls(){
 if(!latest)return;
 const {ai,jobs}=latest;
 const running=ai?.state==='running';
 $('#analyze').disabled=busy||!ai?.configured||running;
 $('#save').disabled=busy||running||!ai||!$('#secret').value.trim();
 $('#delete').disabled=busy||running;
 $('#secret').disabled=running||!ai;
 $('#all').disabled=busy||Object.values(jobs).includes('running');
 for(const button of document.querySelectorAll('[data-job]'))button.disabled=busy||jobs[button.dataset.job]==='running';
}

function render({networks,jobs,updated,ai}){
 if(!$('#anden-admin'))mount();
 progress(ai);
 $('#networks').replaceChildren();
 for(const [key,title] of [['metro','Metro'],['renfe','Cercanías']]){
  const n=networks[key],card=document.createElement('div');
  card.innerHTML='<strong></strong><span></span><small></small>';
  card.querySelector('strong').textContent=title;
  card.querySelector('span').textContent=`Станций: ${n.stations} · Событий: ${n.count}`;
  card.querySelector('small').textContent=[n.stale?'Данные устарели':'',clock(n.updated)].filter(Boolean).join(' · ')||'Нет данных';
  $('#networks').append(card);
 }
 for(const key of Object.keys(labels)){
  const status=$(`[data-job="${key}"]`).parentElement.querySelector('span');
  status.dataset.state=jobs[key]||'';
  const state={success:'Готово',running:'Обновляем…',error:'Не удалось обновить'}[jobs[key]];
  status.textContent=[state,clock(updated[key])].filter(Boolean).join(' · ');
 }
 $('#configured').textContent=ai?.configured?'Ключ сохранён':'Нет ключа';
 $('#save').textContent=ai?.configured?'Заменить ключ':'Сохранить ключ';
 $('#delete').hidden=!ai?.configured;
 $('#analyze').textContent=ai?.state==='running'?'Анализируем…':'Запустить анализ';
 $('#state').dataset.state=ai?.state||'error';
 $('#state').textContent={running:'Идёт анализ',success:'Готово',error:'Ошибка',idle:ai?.configured?'Можно запускать':'Добавь API-ключ'}[ai?.state]||'Анализ недоступен';
 $('#message').textContent=ai?.message||'';
 $('#time').textContent=clock(ai?.updatedAt);
 $('#count').textContent=ai?.updatedAt||ai?.count?`Событий: ${ai.count}`:'';
 $('#sources').replaceChildren();
 for(const source of ai?.sources||[]){
  const row=document.createElement('div');row.className='line';
  const name=document.createElement('span'),count=document.createElement('strong');
  name.textContent=source.name;count.textContent=source.ok?source.count:'Нет данных';
  if(!source.ok)count.dataset.state='error';
  row.append(name,count);$('#sources').append(row);
 }
}

async function request(action,token=''){
 if(busy)return;
 busy=true;clearTimeout(timer);controls();
 if(action==='analyze')progress({state:'running',stage:'collect',message:'Отправляем запрос…'});
 if($('#enroll'))$('#enroll').disabled=true;
 let retry=false;
 try{
  send??=await connectDevice(action==='enroll');
  latest=await send(action,token);
  invitation=null;$('#enroll')?.remove();notice.textContent='';
  render(latest);
  if(action==='saveKey'||action==='deleteKey'){
   $('#receipt').textContent=latest.ai.message||'Ключ хранится только на сервере.';
   $('#receipt').dataset.state=latest.ai.state;
  }else if(action==='analyze'){
   $('#receipt').textContent='Ключ хранится только на сервере.';
   $('#receipt').dataset.state='';
  }
 }catch(error){
  if(error.message==='403'){
   latest=null;$('#anden-admin')?.remove();$('#enroll')?.remove();
   notice.textContent='Нет доступа. Проверь часы устройства или запроси новую ссылку для привязки.';
  }else{
   notice.textContent=error.message==='400'?'Проверь данные и попробуй ещё раз.':'Не удалось выполнить запрос. Проверь соединение и доступ к хранилищу браузера.';
   retry=!!latest&&action==='analyze';
   if(retry||latest?.ai?.state==='running')progress({stage:latest?.ai?.stage||'collect',state:'error',message:'Проверяем соединение с сервером…'});
   if($('#enroll'))$('#enroll').disabled=false;
  }
 }finally{
  busy=false;controls();
  if(retry||latest?.ai?.state==='running'||Object.values(latest?.jobs||{}).includes('running'))timer=setTimeout(()=>request('status'),latest?.ai?.state==='running'?900:2500);
 }
}

addEventListener('pagehide',()=>{
 clearTimeout(timer);
 if($('#secret'))$('#secret').value='';
});
addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
if(invitation){
 notice.textContent='Привяжи только свой браузер. Ссылка станет недействительной, а предыдущий браузер потеряет доступ.';
 const button=document.createElement('button');button.id='enroll';button.textContent='Привязать этот браузер';
 button.onclick=()=>request('enroll',invitation);notice.after(button);
}else request('status');
