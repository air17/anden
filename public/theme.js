// Blocking head script: apply the stored palette before the first paint, even offline.
(()=>{
 const root=document.documentElement,key='anden-theme';
 const system=matchMedia('(prefers-color-scheme: dark)');
 const modes=['auto','light','dark'];
 const labels={
  es:['Tema','Automático','Claro','Oscuro'],en:['Theme','Auto','Light','Dark'],
  ru:['Тема','Авто','Светлая','Тёмная'],uk:['Тема','Авто','Світла','Темна'],
  fr:['Thème','Auto','Clair','Sombre'],zh:['主题','跟随系统','浅色','深色']
 };
 let mode,select,refreshThemeLabel=()=>{};
 function apply(value){
  mode=modes.includes(value)?value:'auto';
  const dark=mode==='auto'?system.matches:mode==='dark';
  root.dataset.theme=dark?'dark':'light';
  document.querySelector('meta[name="theme-color"]').content=dark?'#101b25':'#f6f5f1';
  if(select){select.value=mode;refreshThemeLabel();}
 }
 try{apply(localStorage.getItem(key));}catch{apply('auto');}
 system.addEventListener('change',()=>apply(mode));
 window.addEventListener('storage',e=>{if(e.key===key||e.key===null)apply(e.newValue);});
 document.addEventListener('DOMContentLoaded',()=>{
  const row=document.createElement('div');row.className='theme-control';
  row.innerHTML=`<label for="theme-select"><svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><path fill="currentColor" stroke="none" d="M12 3a9 9 0 0 0 0 18Z"/></svg><span></span></label><div><select id="theme-select"></select><span aria-hidden="true">⌄</span></div>`;
  select=row.querySelector('select');
  for(const value of modes)select.add(new Option('',value));
  select.value=mode;
  select.onchange=()=>{apply(select.value);try{localStorage.setItem(key,mode);}catch{}};
  // Keep the native list and the saved preference intact. A non-interactive
  // mirror covers only the closed value when Auto is selected, so the real
  // select still opens its unmodified options and works with the keyboard.
  function effectiveValue(control,resolve){
   const mirror=document.createElement('span');mirror.className='effective-select-value';mirror.setAttribute('aria-hidden','true');mirror.hidden=true;
   const text=document.createElement('span');mirror.append(text);control.after(mirror);
   const update=()=>{
    const option=Array.from(control.options).find(o=>o.value===resolve());
    const show=control.value==='auto'&&!!option&&option.value!=='auto';
    mirror.hidden=!show;text.textContent=show?option.textContent:'';
    if(show)control.setAttribute('aria-description',option.textContent);else control.removeAttribute('aria-description');
   };
   control.addEventListener('change',update);
   return update;
  }
  refreshThemeLabel=effectiveValue(select,()=>root.dataset.theme);
  const langSelect=document.getElementById('language-select');
  const refreshLanguageLabel=langSelect?effectiveValue(langSelect,()=>root.lang.split('-')[0]):()=>{};
  function localize(){
   const [label,...choices]=labels[root.lang.split('-')[0]]||labels.en;
   row.querySelector('label span').textContent=label;
   choices.forEach((text,i)=>select.options[i].textContent=text);
   refreshThemeLabel();refreshLanguageLabel();
  }
  localize();new MutationObserver(localize).observe(root,{attributes:true,attributeFilter:['lang']});
  const language=document.querySelector('.language-control');
  if(language){
   const group=document.createElement('div');group.className='preferences-panel';
   language.before(group);group.append(language,row);
  }else document.body.append(row);
 });
})();
