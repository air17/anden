// Route details are siblings of their trigger on wide screens, never grid content
// inside the arrival button. Reuse the same decorated stop nodes on both layouts.
export const wideRoute=matchMedia('(min-width:700px)');
const labels={
 en:['Previous stops','Next stops'],es:['Estaciones anteriores','Estaciones siguientes'],
 ru:['Предыдущие станции','Следующие станции'],uk:['Попередні станції','Наступні станції'],
 fr:['Arrêts précédents','Arrêts suivants'],zh:['上一组车站','下一组车站']
};
export function attachSheet(card,panel,{lang,line,destination,closeLabel,onClose,badge}){
 const board=card.parentElement;
 if(!wideRoute.matches||!board||card.routeSheet)return;
 const cards=[...board.querySelectorAll(':scope > .arrival')],i=cards.indexOf(card);
 if(i===-1)return;
 const sheet=document.createElement('section'),toolbar=document.createElement('div'),heading=document.createElement('div');
 const caption=document.createElement('span'),title=document.createElement('strong');
 sheet.className='wide-route-sheet';sheet.id='expanded-wide-route';sheet.dataset.column=String(i%2+1);
 sheet.style.setProperty('--line',card.style.getPropertyValue('--line'));
 sheet.setAttribute('aria-labelledby','wide-route-title');title.id='wide-route-title';
 toolbar.className='wide-route-toolbar';heading.className='wide-route-heading';caption.className='wide-route-caption';
 if(line)caption.append(badge(String(line)),' ');
 const kind=panel.querySelector('.route-title')?.textContent;if(kind)caption.append(kind);
 title.textContent=destination;heading.append(caption,title);toolbar.append(heading);
 const button=(key,symbol,label,action)=>{
  const b=document.createElement('button');b.type='button';b.dataset.routeAction=key;b.textContent=symbol;
  b.setAttribute('aria-label',label);b.title=label;b.addEventListener('click',action);return b;
 };
 const list=panel.querySelector('.route-list');
 if(list){
  list.tabIndex=0;
  const [prev,next]=labels[lang]??labels.en;
  const step=dir=>list.scrollBy({left:dir*list.clientWidth*.76,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  const back=button('back','←',prev,()=>step(-1)),forward=button('next','→',next,()=>step(1));
  // aria-disabled (rather than disabled) keeps keyboard focus at the boundary.
  const sync=()=>{back.setAttribute('aria-disabled',String(list.scrollLeft<2));forward.setAttribute('aria-disabled',String(list.scrollWidth-list.clientWidth-list.scrollLeft<2));};
  list.addEventListener('scroll',sync,{passive:true});const observer=new ResizeObserver(sync);observer.observe(list);
  sheet.cleanup=()=>observer.disconnect();toolbar.append(back,forward);
 }
 toolbar.append(button('close','×',closeLabel,onClose));sheet.append(toolbar,panel);
 (i%2===0&&cards[i+1]?cards[i+1]:card).after(sheet);
 card.routeSheet=sheet;card.setAttribute('aria-controls',sheet.id);
}
export function removeSheet(card){
 card?.routeSheet?.cleanup?.();card?.routeSheet?.remove();
 if(card){card.routeSheet=null;card.removeAttribute('aria-controls');}
}
export function positionRoute(list,saved){
 if(!list?.isConnected)return;
 const horizontal=!!list.closest('.wide-route-sheet');
 if(saved&&saved.horizontal===horizontal){list[horizontal?'scrollLeft':'scrollTop']=saved.value;return;}
 const selected=(horizontal?null:list.querySelector('.train-location'))??list.querySelector('[aria-current]');
 if(!selected)return;
 if(horizontal){
  // Start with a whole stop, not the last few letters of the preceding name.
  const first=selected.previousElementSibling??selected;
  list.scrollLeft+=first.getBoundingClientRect().left-list.getBoundingClientRect().left;
 }else list.scrollTop=Math.max(0,selected.offsetTop-list.clientHeight*.28);
}
export function routePosition(list){
 if(!list)return;
 const horizontal=!!list.closest('.wide-route-sheet');
 return {horizontal,value:list[horizontal?'scrollLeft':'scrollTop']};
}
