import {connectDevice,takeInvitation} from '/device.mjs?v=113';

const $=selector=>document.querySelector(selector);
const notice=$('#notice');
const labels={
 catalogues:['Каталоги метро и Cercanías','Станции, пересадки и цвета · раз в неделю'],
 bus_catalogues:['Каталог автобусов','EMT и Interurbanos · раз в неделю, только при изменениях'],
 gtfs:['Расписание Cercanías','Рейсы и остановки · дважды в день'],
 board:['Табло','Сбросить кэш прогнозов обеих сетей']
};
const clock=value=>value?new Intl.DateTimeFormat('ru',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Madrid'}).format(new Date(value)):'';
let invitation=takeInvitation(),send,busy=false,timer,latest,shownMapVersion,shownArrivalCache;

const metricNumber=n=>n.toLocaleString('ru-RU');
const percent=(n,total)=>total?(100*n/total).toLocaleString('ru-RU',{maximumFractionDigits:2})+'%':'—';
const madrid=(seconds,detail=false)=>new Date(seconds*1000).toLocaleTimeString('ru-RU',{
 timeZone:'Europe/Madrid',hour:'2-digit',minute:'2-digit',...(detail?{second:'2-digit'}:{})});
function drawMonitor(data){
 const size=Number($('#monitor-window').value),w=data.windows[size];
 const series=data.series.slice(-size),max=Math.max(...series.map(r=>r[0]));
 const state=$('#monitor-state'),metrics=$('#monitor-metrics'),nets=$('#monitor-nets');
 const trouble=w.errors||w.limited||w.metro.failed||w.renfe.failed||w.metro.stale||w.renfe.stale||w.bus_emt?.failed||w.bus_regional?.failed;
 renderBusStatus(data.bus);
 const sources={...w.metro.sources,...w.renfe.sources};
 const fallback=Object.values(sources).some(s=>s.attempts>s.success);
 state.textContent=trouble?'Есть сбои':fallback?'Сбои источников':w.total?'Без сбоев':'Нет запросов';
 state.dataset.warn=String(!!trouble||fallback);
 $('#monitor-stamp').textContent=`${madrid(data.now,true)} · Мадрид · ${size===60?'1 ч':'15 мин'}`;
 $('#monitor-data').hidden=false;
 metrics.replaceChildren();nets.replaceChildren();
 function pair(parent,label,value){
  const box=document.createElement('div'),key=document.createElement('span'),val=document.createElement('strong');
  key.textContent=label;val.textContent=value;box.append(key,val);parent.append(box);
 }
 pair(metrics,'Запросы',metricNumber(w.total));
 pair(metrics,'В секунду',(w.total/w.seconds).toLocaleString('ru-RU',{maximumFractionDigits:2}));
 pair(metrics,'Ответ · p95',w.p95===null?'—':metricNumber(w.p95)+' мс');
 pair(metrics,'Ошибки 5xx',percent(w.errors,w.total));
 const chart=$('#monitor-chart');chart.replaceChildren();
 const start=(Math.floor(data.now/60)-size+1)*60;
 series.forEach(([total,errors,limited],i)=>{
  const bar=document.createElement('i');bar.style.height=(max?100*total/max:0)+'%';
  if(errors||limited)bar.className='warn';
  bar.title=`${madrid(start+60*i)} · ${total} запросов · ${errors} ошибок 5xx · ${limited} ограничено`;
  chart.append(bar);
 });
 $('#monitor-from').textContent=madrid(start);
 $('#monitor-peak').textContent=`Пик: ${metricNumber(max)}`;
 chart.setAttribute('aria-label',`Запросы по минутам, пик ${max}, за текущую минуту ${series.at(-1)[0]}`);
 $('#monitor-errors').textContent=`5xx: ${w.errors} (из них 503: ${w.busy}) · Лимит 429: ${w.limited} · Другие 4xx: ${w.bad}`;
 for(const [key,name] of [['metro','Metro'],['renfe','Cercanías'],['bus_emt','EMT'],['bus_regional','Interurbanos']]){
  const n=w[key]||{total:0,hits:0,joined:0,calls:0,failed:0,stale:0,errors:0},box=document.createElement('div'),title=document.createElement('strong');
  title.textContent=name;box.append(title);nets.append(box);
  pair(box,'Запросы табло',metricNumber(n.total));
  pair(box,'Из свежего кеша',percent(n.hits,n.total));
  pair(box,'Объединено',metricNumber(n.joined));
  pair(box,'Обновления табло',metricNumber(n.calls));
  pair(box,'Не удалось обновить',metricNumber(n.failed));
  pair(box,'Устаревшие ответы',metricNumber(n.stale));
  pair(box,'Ошибки 5xx',metricNumber(n.errors));
 }
 function renderSources(selector,labels){
 const providers=$(selector);providers.replaceChildren();
 const errors={unavailable:'Источник недоступен',outdated:'Устаревшие данные',connection:'Обрыв или ошибка соединения',timeout:'Тайм-аут',tls:'Ошибка TLS',invalid:'Некорректный ответ',empty:'Нет прогнозов'};
 for(const [key,title] of labels){
  const s=sources[key],card=document.createElement('article');
  const line=document.createElement('div'),label=document.createElement('strong'),result=document.createElement('span');
  line.className='line';label.textContent=title;
  result.textContent=s?.attempts?percent(s.success,s.attempts):'Нет запросов';
  line.append(label,result);card.append(line);providers.append(card);
  if(!s?.attempts)continue;
  const note=text=>{const el=document.createElement('small');el.textContent=text;card.append(el);};
  note(`Успешно: ${metricNumber(s.success)} из ${metricNumber(s.attempts)} · В среднем ${metricNumber(s.avgMs)} мс`);
  if(s.last)note(`${madrid(s.last[0],true)} · ${errors[s.last[1]]||s.last[1]||'Успешно'}`);
  if(s.attempts>s.success){
   card.className='degraded';
   if(s.attempts-s.success>1)note(Object.entries(s.errors).map(([reason,n])=>`${errors[reason]||reason}: ${metricNumber(n)}`).join(' · '));
  }
 }
 }
 renderSources('#metro-sources',[['en','Сайт · EN'],['es','Сайт · ES'],['xml','Приложение · XML'],['crtm','CRTM'],['ok','OK Transporte']]);
 renderSources('#renfe-sources',[['renfe_board','Renfe'],['renfe_gtfs','Резерв · GTFS']]);
 $('#monitor-queue').textContent=`Сейчас в обработке: ${data.active}`+(data.queue===null?'':` · Очередь статистики: ${data.queue} · Потеряно с запуска: ${data.dropped}`);
 $('#monitor-note').textContent=`Обновление каждые 15 с. Данные с ${clock(new Date(data.started*1000))} по Мадриду, до перезапуска. p95 — за это время API обработал 95% запросов. Статика и админка исключены. Оранжевый на графике — 5xx или 429.`;
}
function startMonitor(panel){
 let data,pending=false;
 const tick=async()=>{
  if(!panel.isConnected||pending||document.hidden)return;
  pending=true;
  try{
   const next=await send('monitor');
   if(panel.isConnected){data=next;$('#monitor-window').disabled=false;drawMonitor(data);}
  }catch(error){
   if(!panel.isConnected)return;
   if(error.message==='403'){panel.remove();latest=null;notice.textContent='Нет доступа.';return;}
   $('#monitor-state').textContent='Нет связи';$('#monitor-state').dataset.warn='true';
   $('#monitor-stamp').textContent=data?'Последние данные: '+madrid(data.now,true)+' · Мадрид':'Повтор через 15 с';
   $('#monitor-window').disabled=true;
  }finally{pending=false;}
 };
 $('#monitor-window').onchange=()=>{if(data)drawMonitor(data);else tick();};
 const id=setInterval(()=>{if(!panel.isConnected)clearInterval(id);else tick();},15000);
 document.addEventListener('visibilitychange',tick);
 tick();
}

function mount(){
 const panel=document.createElement('div');
 panel.id='anden-admin';
 // Only static markup here. All API text is assigned via textContent.
 panel.innerHTML=`
  <details id="network-overview" class="admin-card overview-card">
   <summary><span class="admin-card-heading"><span class="admin-card-title">Состояние сети</span><small>Время по Мадриду</small></span><span id="network-summary" class="admin-card-status"></span></summary>
   <div id="networks" class="admin-card-body"></div>
  </details>
  <nav class="admin-jump" aria-label="Разделы управления">
   <a href="#analysis">Происшествия</a><a href="#updates">Обновления</a><a href="#emt">Автобусы EMT</a><a href="#map-settings">Карта</a><a href="#monitor" id="monitor-link">Мониторинг</a>
  </nav>
  <details id="monitor">
   <summary><span>Мониторинг API<small id="monitor-stamp">Загрузка…</small></span><strong id="monitor-state"></strong></summary>
   <div id="monitor-body">
    <div class="line"><label for="monitor-window">Публичный API</label><select id="monitor-window"><option value="15">15 минут</option><option value="60">1 час</option></select></div>
    <div id="monitor-data" hidden>
     <div id="monitor-metrics"></div>
     <div class="line"><small>Запросы в минуту</small><small id="monitor-peak"></small></div>
     <div id="monitor-chart" role="img"></div>
     <div class="line"><small id="monitor-from"></small><small>Сейчас</small></div>
     <p id="monitor-errors"></p>
     <div id="monitor-nets"></div>
     <strong>Источники Metro</strong>
     <small>Сайт EN → сайт ES → XML → CRTM → OK Transporte. Резерв используется только при сбое предыдущего источника.</small>
     <div id="metro-sources"></div>
     <strong>Источники Cercanías</strong>
     <small>Табло Renfe → резерв GTFS при сбое или устаревшем прогнозе.</small>
     <div id="renfe-sources"></div>
     <p id="monitor-queue"></p>
     <small id="monitor-note"></small>
    </div>
   </div>
  </details>
  <div class="columns">
   <details id="analysis" class="admin-card">
    <summary><span class="admin-card-heading"><span class="eyebrow">Metro · Cercanías</span><span class="admin-card-title">Происшествия</span></span><span id="analysis-summary" class="admin-card-status"></span></summary>
    <div class="admin-card-body">
    <p>По расписанию: 05:00, 11:00 и 16:30 по Мадриду · GPT-6.2 Sol (medium). Вручную — DeepSeek Flash, возможна плата за запросы.</p>
    <div class="result" role="status">
     <div class="line"><strong id="state"></strong><small id="time"></small></div>
     <p id="message"></p><strong id="count"></strong><div id="sources"></div>
    </div>
    <button id="analyze">Запустить анализ</button>
    <div class="admin-secondary-actions"><button class="outline" hidden id="view-changes">Итоги анализа</button>
    <button class="outline" id="view-current">Все объявления</button></div>
    <dialog id="changes" aria-labelledby="changes-title">
     <div class="line"><h2 id="changes-title">Итоги анализа</h2><button aria-label="Закрыть">×</button></div>
     <div class="report-tabs"><button id="tab-diff">Изменения</button><button id="tab-current">Все текущие</button></div>
     <div id="change-list"></div>
    </dialog>
    <form autocomplete="off">
     <h3>Ручной анализ · DeepSeek</h3><div class="line"><label for="secret">API-ключ</label><span class="admin-status" id="configured"></span></div>
     <input type="password" id="secret" autocomplete="off" required spellcheck="false" autocapitalize="none" placeholder="Введи ключ DeepSeek">
     <div class="line"><button id="save" class="outline"></button><button type="button" id="delete">Удалить ключ</button></div>
     <small id="receipt" role="status">Ключ хранится только на сервере.</small>
    </form>
   </div></details>
   <details id="emt" class="admin-card">
    <summary><span class="admin-card-heading"><span class="eyebrow">Autobuses · EMT Madrid</span><span class="admin-card-title">Прогнозы синих автобусов</span></span><span id="emt-summary" class="admin-card-status"></span></summary>
    <div class="admin-card-body">
    <p>Для прогноза EMT в реальном времени подключи приложение MobilityLabs (Protected). До подключения используем прогнозы OKTransit, если они доступны.</p><div class="result emt-result" role="status"><small>Состояние подключения</small><strong id="emt-state"></strong></div>
    <form id="emt-form" autocomplete="off"><h3>Данные приложения</h3><small>Не пароль личного аккаунта. Проверка при открытии автобусного табло.</small>
     <label for="emt-client">X-ClientId</label><input id="emt-client" type="password" maxlength="256" required autocomplete="off" spellcheck="false">
     <label for="emt-pass">passKey</label><input id="emt-pass" type="password" maxlength="256" required autocomplete="off" spellcheck="false">
     <div class="line"><button class="outline" id="emt-save">Сохранить</button><button type="button" class="outline" id="emt-delete">Удалить</button></div>
     <small>Оба значения хранятся только на сервере. Сохранённые ключи не отображаются.</small>
    </form>
   </div></details>
   <details id="updates" class="admin-card">
    <summary><span class="admin-card-heading"><span class="eyebrow">Andén</span><span class="admin-card-title">Обновление данных</span></span><span id="updates-summary" class="admin-card-status"></span></summary>
    <div class="admin-card-body"><p>Управление расписаниями, каталогами и кэшем. Можно обновлять по отдельности.</p>
    <div id="jobs"></div>
    <button class="outline" id="view-catalogue" hidden>Изменения каталогов</button>
    <button id="all">Обновить всё</button>
    <form class="override-setting" id="arrival-cache-form">
     <label for="arrival-cache-seconds">Кэш прогнозов, секунд</label>
     <input id="arrival-cache-seconds" type="number" min="5" max="120" step="1" required disabled>
     <small>Для всех табло Metro, Cercanías и Bus. По умолчанию 10 с. Меньший интервал увеличивает нагрузку на API источников.</small>
     <button class="outline" type="submit" id="arrival-cache-save" disabled>Сохранить</button>
     <small id="arrival-cache-status" role="status"></small>
    </form>
    <div class="override-setting">
     <div class="line"><strong id="refresh-override-label">Обход ограничений обновления</strong><button id="refresh-override" type="button" class="admin-switch" role="switch" aria-checked="false" aria-labelledby="refresh-override-label" disabled></button></div>
     <small>Только для этого админ-устройства и ручного обновления табло. Обычные посетители, лимиты источников и защита сервера не меняются.</small>
     <small id="refresh-override-status" role="status"></small>
    </div>
    <dialog id="catalogue-changes" aria-labelledby="catalogue-title">
     <div class="line"><h2 id="catalogue-title">Изменения каталогов</h2><button aria-label="Закрыть">×</button></div>
     <div id="catalogue-list"></div>
    </dialog>
   </div></details>
   <details id="map-settings" class="admin-card">
    <summary><span class="admin-card-heading"><span class="eyebrow">Autobuses · BiciMAD</span><span class="admin-card-title">Версия карты</span></span><span id="map-summary" class="admin-card-status"></span></summary>
    <div class="admin-card-body">
     <p>Применяется для всех посетителей при следующей загрузке карты. Версию 1.9.4 можно вернуть без нового релиза.</p>
     <label class="map-version-label" for="map-version">Leaflet</label>
     <select id="map-version"><option value="2.0.0-beta.6">2.0 beta.6 · новая</option><option value="1.9.4">1.9.4 · стабильная</option></select>
     <button id="map-save" type="button">Применить версию</button>
     <small id="map-version-status" role="status"></small>
    </div>
   </details>
  </div>
  <aside id="run-progress" hidden>
   <div role="status" aria-atomic="true"><div class="line"><strong></strong><span></span></div><p></p></div>
   <ol aria-label="Этапы анализа"><li>Сбор</li><li>DeepSeek</li><li>Проверка</li><li>Сохранение</li></ol>
  </aside>`;
 $('main').append(panel);
 startMonitor(panel);
 // Result dialogs must remain visible even if their source card is closed
 // while a job is running. Native details keeps focus and keyboard semantics.
 panel.append($('#changes'),$('#catalogue-changes'));
 for(const link of panel.querySelectorAll('.admin-jump a'))link.addEventListener('click',()=>{
  const target=document.getElementById(link.hash.slice(1));if(target?.tagName==='DETAILS')target.open=true;
 });
 for(const [key,[title,hint]] of Object.entries(labels)){
  const row=document.createElement('div');row.className='job line';
  row.innerHTML='<div><strong></strong><small></small><span></span></div><button class="outline" type="button">Обновить</button>';
  row.querySelector('strong').textContent=title;
  row.querySelector('small').textContent=hint;
  const button=row.querySelector('button');button.dataset.job=key;
  button.setAttribute('aria-label','Обновить: '+title);
  button.onclick=()=>request(key);if(key==='bus_catalogues'){const detail=document.createElement('small');detail.id='bus-catalogue-detail';row.firstElementChild.append(detail);}$('#jobs').append(row);
 }
 $('#catalogue-changes button').onclick=()=>$('#catalogue-changes').close();
 $('#view-catalogue').onclick=()=>showCatalogue(latest.catalogueReport);
 $('#all').onclick=()=>request('all');
 $('#arrival-cache-seconds').oninput=controls;
 $('#arrival-cache-form').onsubmit=e=>{e.preventDefault();if(!$('#arrival-cache-save').disabled)request('setArrivalCache',String(Number($('#arrival-cache-seconds').value)));};
 $('#refresh-override').onclick=()=>request('setRefreshOverride',latest?.refreshOverride===true?'0':'1');
 $('#analyze').onclick=()=>request('analyze');
 $('#view-changes').onclick=()=>showChanges(latest.ai);
 $('#view-current').onclick=()=>request('status').then(()=>{if(latest?.ai)showChanges(latest.ai,true);});
 $('#tab-current').onclick=()=>showChanges(latest.ai,true);
 $('#tab-diff').onclick=()=>showChanges(latest.ai);
 $('#changes button').onclick=()=>$('#changes').close();
 $('#secret').oninput=controls;
 $('#map-version').onchange=controls;
 $('#map-save').onclick=()=>request('setMapVersion',$('#map-version').value);
 $('#emt-form').onsubmit=e=>{
  e.preventDefault();if($('#emt-save').disabled)return;
  const raw=JSON.stringify({clientId:$('#emt-client').value.trim(),passKey:$('#emt-pass').value.trim()});
  $('#emt-form').reset();request('saveEmt',raw);
 };
 $('#emt-client').oninput=$('#emt-pass').oninput=controls;
 $('#emt-delete').onclick=()=>{if(confirm('Удалить данные приложения EMT?')){$('#emt-form').reset();request('deleteEmt');}};
 $('#analysis form').onsubmit=event=>{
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
 const model=ai.model==='gpt-6.2-sol'?'GPT-6.2 Sol':'DeepSeek';
 dock.querySelector('li:nth-child(2)').textContent=model==='DeepSeek'?model:'Sol';
 const heading=(failed?'Ошибка · ':'')+(step===1?'Разбор '+model:stageNames[step]);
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
 $('#emt-save').disabled=busy||!$('#emt-client').value.trim()||!$('#emt-pass').value.trim();
 $('#emt-delete').disabled=busy;
 $('#map-version').disabled=busy;
 $('#map-save').disabled=busy||!latest.mapVersion||$('#map-version').value===latest.mapVersion;
 $('#all').disabled=busy||Object.values(jobs).includes('running');
 const cacheInput=$('#arrival-cache-seconds');
 cacheInput.disabled=busy||!Number.isInteger(latest.arrivalCacheSeconds);
 $('#arrival-cache-save').disabled=cacheInput.disabled||!cacheInput.validity.valid||Number(cacheInput.value)===latest.arrivalCacheSeconds;
 $('#refresh-override').disabled=busy||typeof latest.refreshOverride!=='boolean';
 for(const button of document.querySelectorAll('[data-job]'))button.disabled=busy||jobs[button.dataset.job]==='running';
}

const fields={oldPlatform:'Прежняя платформа',newPlatform:'Новая платформа',directionId:'Направление',networkWide:'Вся сеть',closing:'Закрытие',opening:'Открытие',kind:'Тип',lines:'Линии',stations:'Закрытые станции',affected:'Затронутые станции',segment:'Участок',bus:'Замещающий автобус',planned:'Запланировано',start:'Начало',end:'Окончание',text:'Исходный текст',url:'Источник'};
const kinds={shortTurn:'Сокращённый маршрут',platform:'Смена платформы',skipStop:'Без остановки',transferOnly:'Только пересадка · выхода нет',lift:'Лифт',escalator:'Эскалатор',closure:'Закрытие',suspension:'Нет движения',accessibility:'Доступность',change:'Изменение движения',notice:'Объявление'};
function value(k,v){
 if(typeof v==='boolean')return v?'Да':'Нет';
 if(Array.isArray(v))return v.join(k==='segment'?' → ':', ')||'—';
 if(k==='kind')return kinds[v]||v;
 if(k==='start'||k==='end')return v?new Date(v).toLocaleString('ru',{timeZone:'Europe/Madrid'}):'—';
 return v||'—';
}
function showChanges(ai,current=false){
 const all=ai.current||[],list=$('#change-list');list.replaceChildren();
 const r=current?{active:all.filter(a=>!a.planned),planned:all.filter(a=>a.planned).sort((a,b)=>Date.parse(a.start)-Date.parse(b.start))}:ai.report;
 $('#changes-title').textContent=current?'Все объявления':'Итоги анализа';
 $('#tab-diff').disabled=!ai.report;
 $('#tab-diff').setAttribute('aria-pressed',String(!current));
 $('#tab-current').setAttribute('aria-pressed',String(current));
 $('#tab-current').textContent=`Все текущие · ${all.length}`;
 function add(parent,tag,text){
  const node=document.createElement(tag);node.textContent=text;parent.append(node);return node;
 }
 if(current){
  add(list,'small','Metro и Cercanías · включая объявления без изменений');
  if(!all.length)add(list,'p','В доступных данных нет объявлений.');
 }else{
 add(list,'small',ai.lastModel==='gpt-6.2-sol'?'GPT-6.2 Sol · medium · по расписанию':ai.lastModel==='gpt-6.3-astra'?'GPT-6.3 Astra · по расписанию':'DeepSeek Flash · вручную');
 add(list,'small',r.since?`${clock(r.since)} → ${clock(ai.updatedAt)}`:`Первый анализ · ${clock(ai.updatedAt)}`);
 if(r.partial||r.skipped)add(list,'p',[r.partial?'Часть источников недоступна.':'',r.skipped?`Пропущено объявлений: ${r.skipped}.`:''].join(' '));
 if(!r.added.length&&!r.changed.length&&!r.removed.length)add(list,'p',r.since?'Изменений нет.':'Объявлений нет.');
 }
 for(const [key,title] of current?[['active','Действуют сейчас'],['planned','Запланированы']]:[['added','Новые'],['changed','Изменённые'],['removed','Больше нет в разборе']]){
  const group=add(list,'div','');group.className=key;
  add(group,'h3',`${title} · ${r[key].length}`);
  if(key==='removed'&&r.removed.length)add(group,'small','Отсутствие объявления не подтверждает восстановление движения.');
  for(const a of r[key]){
   const card=add(group,'article','');
   add(card,'strong',`${a.network==='metro'?'Metro':'Cercanías'} · ${a.networkWide?'Вся сеть':value('lines',a.lines)} · ${value('kind',a.kind)}`);
   if(a.stale)add(card,'small','Данные источника устарели');
   add(card,'p',a.summary?.ru||a.text);
   for(const k of ['opening','closing','oldPlatform','newPlatform','directionId','segment','stations','affected','bus','planned','start','end']){
    if(a[k]&&value(k,a[k])!=='—'&&!a.diff?.[k])add(card,'small',fields[k]+': '+value(k,a[k]));
   }
   for(const [k,[before,after]] of Object.entries(a.diff||{})){
    const folded=k==='text'||k.startsWith('summary:')&&k!=='summary:ru';
    const block=add(card,folded?'details':'div','');
    add(block,folded?'summary':'b',fields[k]||'Описание · '+k.slice(8).toUpperCase());
    add(block,'div','Было: '+value(k,before)).className='before';
    add(block,'div','Стало: '+value(k,after)).className='after';
   }
   if(a.summary?.ru&&!a.diff?.text){const d=add(card,'details','');add(d,'summary','Оригинал');add(d,'p',a.text);}
  }
 }
 if(!$('#changes').open)$('#changes').showModal();
 list.scrollTop=0;
}
function showCatalogue(report){
 const list=$('#catalogue-list'),dialog=$('#catalogue-changes');
 list.replaceChildren();
 const labels={name:'Название',lines:'Линии и пересадки',lat:'Широта',lon:'Долгота',appId:'ID приложения',route:'Порядок станций',color:'Цвет'};
 const value=v=>Array.isArray(v)?v.join(', ')||'—':v??'—';
 function add(parent,tag,text){
  const node=document.createElement(tag);node.textContent=text;parent.append(node);return node;
 }
 add(list,'small',`${report.since?clock(report.since):'Базовый каталог'} → ${clock(report.updatedAt)}`);
 if(!report.items.length)add(list,'p','Изменений нет.');
 for(const [kind,title] of [['added','Добавлено'],['changed','Изменено'],['removed','Удалено']]){
  const items=report.items.filter(item=>item.kind===kind);
  if(!items.length)continue;
  const group=add(list,'div','');group.className=kind;
  add(group,'h3',`${title} · ${items.length}`);
  for(const item of items){
   const card=add(group,'article','');
   const network=item.network==='metro'?'Metro':'Cercanías';
   add(card,'strong',`${network} · ${item.station||'Линия '+item.line}`);
   for(const [key,[a,b]] of Object.entries(item.fields)){
    const field=key==='route'?add(card,'details',''):card;
    if(key==='route')add(field,'summary',labels.route);
    if(key==='route'&&kind==='changed'){
     add(field,'p','Было: '+a).className='before';
     add(field,'p','Стало: '+b).className='after';
    }else{
     const change=kind==='changed'?`${value(a)} → ${value(b)}`:value(kind==='added'?b:a);
     add(field,'p',`${labels[key]}: ${change}`);
    }
   }
  }
 }
 list.scrollTop=0;
 if(!dialog.open)dialog.showModal();
}

let waiting=false,waitingCatalogue=false;
function renderBusStatus(bus){
 const container=$('#networks');if(!container||!bus)return;
 for(const [key,name] of [['bus_emt','EMT · Автобусы'],['bus_regional','Interurbanos']]){
  const n=bus[key]||{},id='network-'+key;
  let card=document.getElementById(id);
  if(!card){card=document.createElement('div');card.id=id;card.className=key;card.innerHTML='<strong></strong><span></span><small></small>';container.append(card);}
  card.dataset.stale=String(n.state==='error');
  card.querySelector('strong').textContent=name;
  card.querySelector('span').textContent=Number.isInteger(n.stops)?'Остановок: '+metricNumber(n.stops):'Каталог недоступен';
  const date=n.catalogueDate,cat=date?'Каталог: '+date.slice(6,8)+'.'+date.slice(4,6)+'.'+date.slice(0,4):'';
  const provider=n.source==='emt'?'EMT':n.source==='ok'?'OKTransit':n.source==='crtm'?'CRTM':'';
  const state={ok:'Ответ получен',error:'Ошибка запроса',old:'Нет свежей проверки',unknown:'Ещё не проверено'}[n.state]||'Нет данных';
  card.querySelector('small').textContent=[state,provider,clock(n.lastCheck),cat].filter(Boolean).join(' · ');
 }
 const badge=$('#network-summary'),railWarning=Array.from(container.children).some(card=>card.dataset.stale==='true');
 const unchecked=Object.values(bus).some(n=>['unknown','old'].includes(n.state));
 badge.textContent=railWarning?'Есть сбои или устаревшие данные':unchecked?'Не все источники проверены':'Актуально';
 badge.dataset.warn=String(railWarning);
}
function renderBusCatalogue(info){
 const detail=$('#bus-catalogue-detail');if(!info){detail.textContent='Нет данных о проверках';return;}
 const state={unknown:'Ещё не проверяли',updated:'Каталог обновлён',unchanged:'Без изменений',error:'Ошибка: сохранён предыдущий каталог'}[info.state]||'Нет данных';
 detail.dataset.state=info.state==='error'?'error':'';
 const counts=info.counts||{},changes=info.changes||{},date=info.observedSources||info.sources||{};
 const sourceDate=s=>/^\d{8}$/.test(s||'')?`${s.slice(6,8)}.${s.slice(4,6)}.${s.slice(0,4)}`:'';
 const when=[state,info.checkedAt?'Проверка: '+clock(info.checkedAt):'',info.changedAt?'Изменён: '+clock(info.changedAt):'Из релиза'].filter(Boolean).join(' · ');
 detail.textContent=[when,...[['6','EMT'],['8','Interurbanos']].map(([key,title])=>{const c=changes[key];return `${title}: ${Number.isInteger(counts[key])?metricNumber(counts[key]):'—'}${sourceDate(date[key])?' · '+sourceDate(date[key]):''}${c&&info.state==='updated'?` · +${c.added} / −${c.removed} / ~${c.modified}`:''}`;})].join('\n');
}
function render({networks,jobs,updated,ai,catalogueReport,bus,busCatalogue,mapVersion,refreshOverride,arrivalCacheSeconds}){
 if(!$('#anden-admin')){shownMapVersion=shownArrivalCache=undefined;mount();}
 if(mapVersion&&shownMapVersion!==mapVersion){$('#map-version').value=mapVersion;shownMapVersion=mapVersion;}
 $('#map-summary').textContent=mapVersion||'Нет данных';
 if(Number.isInteger(arrivalCacheSeconds)&&shownArrivalCache!==arrivalCacheSeconds){$('#arrival-cache-seconds').value=arrivalCacheSeconds;shownArrivalCache=arrivalCacheSeconds;}
 $('#arrival-cache-status').textContent=Number.isInteger(arrivalCacheSeconds)?'Текущий интервал: '+arrivalCacheSeconds+' с':'Недоступен';
 $('#refresh-override').setAttribute('aria-checked',String(refreshOverride===true));
 $('#refresh-override-status').textContent=refreshOverride===true?'Включён':refreshOverride===false?'Выключен':'Недоступен';
 $('#map-version-status').textContent=mapVersion?'Используется Leaflet '+mapVersion:'Версия пока неизвестна';
 const view=$('#view-catalogue');
 view.hidden=!catalogueReport;
 if(catalogueReport)view.textContent=`Последние изменения каталогов · ${catalogueReport.items.length}`;
 if(jobs.catalogues==='running')waitingCatalogue=true;
 else if(waitingCatalogue){
  waitingCatalogue=false;
  if(jobs.catalogues==='success'&&catalogueReport)showCatalogue(catalogueReport);
 }
 progress(ai);
 $('#view-changes').hidden=!ai?.report;
 $('#view-current').textContent=`Все объявления · ${ai?.current?.length||0}`;
 if(ai?.state==='running')waiting=true;
 else if(waiting){
  waiting=false;
  if(ai?.stage==='done'&&ai.state==='success'&&ai.report)showChanges(ai);
 }
 $('#networks').replaceChildren();
 const stale=Object.values(networks).some(n=>n.stale||!n.updated);
 $('#network-summary').textContent=stale?'Есть устаревшие данные':'Актуально';$('#network-summary').dataset.warn=String(stale);
 for(const [key,title] of [['metro','Metro'],['renfe','Cercanías']]){
  const n=networks[key],card=document.createElement('div');
  card.innerHTML='<strong></strong><span></span><small></small>';
  card.querySelector('strong').textContent=title;
  card.querySelector('span').textContent=`Станций: ${n.stations} · Событий: ${n.count}`;
  card.dataset.stale=String(!!n.stale||!n.updated);
  card.querySelector('small').textContent=[n.stale?'Данные устарели':'',clock(n.updated)].filter(Boolean).join(' · ')||'Нет данных';
  $('#networks').append(card);
 }
 renderBusStatus(bus);renderBusCatalogue(busCatalogue);
 for(const key of Object.keys(labels)){
  const status=$(`[data-job="${key}"]`).parentElement.querySelector('span');
  status.dataset.state=jobs[key]||'';
  const state={success:'Готово',running:'Обновляем…',error:'Не удалось обновить'}[jobs[key]];
  status.textContent=[state,clock(updated[key])].filter(Boolean).join(' · ');
 }
 const jobStates=Object.values(jobs),jobRunning=jobStates.includes('running'),jobError=jobStates.includes('error')||busCatalogue?.state==='error';
 $('#updates-summary').textContent=jobRunning?'Обновляем…':jobError?'Есть ошибки':(jobStates.includes('success')||busCatalogue?.checkedAt)?'Готово':'Нет обновлений';
 $('#updates-summary').dataset.warn=String(jobError);
 const emt=latest.emt||{};
 $('#emt-save').textContent=emt.configured?'Заменить':'Сохранить';$('#emt-delete').hidden=!emt.configured;
 $('#emt-state').dataset.state=emt.state==='ok'?'success':['missing','untested'].includes(emt.state)?'idle':'error';
 $('#emt-state').textContent=({missing:'Нет данных приложения',untested:'Сохранено, прогноз пока не проверен',ok:'Прогнозы EMT доступны',auth:'EMT не принял авторизацию',quota:'Достигнут лимит запросов',busy:'Много запросов, повторим позже',storage_error:'Не удалось прочитать данные приложения',unavailable:'EMT временно недоступен'})[emt.state]||'Нет данных';
 $('#emt-summary').textContent=({ok:'Подключено',missing:'Не подключено',untested:'Ожидает проверки',auth:'Ошибка доступа',quota:'Лимит',busy:'Ожидание',unavailable:'Нет связи',storage_error:'Ошибка'})[emt.state]||'Нет данных';
 $('#emt-summary').dataset.warn=String(!['ok','missing','untested'].includes(emt.state));
 $('#configured').textContent=ai?.configured?'Ключ сохранён':'Нет ключа';
 $('#configured').dataset.state=ai?.configured?'success':'idle';
 $('#save').textContent=ai?.configured?'Заменить ключ':'Сохранить ключ';
 $('#delete').hidden=!ai?.configured;
 $('#analyze').textContent=ai?.state==='running'?'Анализируем…':'Запустить анализ';
 $('#state').dataset.state=ai?.state||'error';
 $('#state').textContent={running:'Идёт анализ',success:'Готово',error:'Ошибка',idle:ai?.configured?'Можно запускать':'Добавь API-ключ'}[ai?.state]||'Анализ недоступен';
 $('#analysis-summary').textContent=$('#state').textContent;
 $('#analysis-summary').dataset.warn=String(ai?.state==='error');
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
  if(action==='analyze')waiting=true;
  invitation=null;$('#enroll')?.remove();notice.textContent='';
  render(latest);
  if(action==='setRefreshOverride'){
   try{localStorage.setItem('anden-admin-refresh-revision',String(Date.now()));}catch{}
  }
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
 if($('#secret'))$('#secret').value='';$('#emt-form')?.reset();
});
addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
if(invitation){
 notice.textContent='Привяжи только свой браузер. Ссылка станет недействительной, а предыдущий браузер потеряет доступ.';
 const button=document.createElement('button');button.id='enroll';button.textContent='Привязать этот браузер';
 button.onclick=()=>request('enroll',invitation);notice.after(button);
}else request('status');
