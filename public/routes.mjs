import {lines as fallbackLines,names as fallbackNames} from './metro-lines.mjs?v=41';
import {normalize} from './utils.mjs?v=41';
let lines=fallbackLines,names=fallbackNames;
export function loadMetroDiagram(order,stations){
 if(!order||!Array.isArray(stations))return;
 const byId=Object.fromEntries(stations.map(s=>[s.id,s.name]));
 if(!Array.isArray(order['3'])||!Object.values(order).every(ids=>Array.isArray(ids)&&ids.length&&ids.every(id=>Object.hasOwn(byId,id))))return;
 lines=order;names=byId;
}
const key=name=>normalize(name).replace(/[^a-z0-9]/g,'');
export function metroRoute(a,station){
 const raw=String(a.line).toUpperCase().replace(/^L(?=\d)/,'');
 const line=({0:'R',51:'ML1',52:'ML2',53:'ML3'})[raw]||raw;
 if(!Object.hasOwn(lines,line))return null;
 const ids=lines[line],i=ids.indexOf(String(station));
 if(i<0)return null;
 const diagram=(order,current)=>({
  current,stopIds:order,stops:order.map(id=>names[id]),
  transfers:order.map(id=>Object.keys(lines).filter(other=>other!==line&&lines[other].includes(id)))
 });
 const embedded=String(a.destination||'').match(/^(.+?)\s*[-–—]\s*(?:And[eé]n|Platform)\s+(\d+)$/i);
 const end=ids.findIndex(id=>key(names[id])===key(embedded?.[1]??a.destination));
 if(line==='6'||line==='12'){
  const platform=String(a.platform??embedded?.[2]),boundary=ids.findIndex(id=>names[id]===(line==='6'?'Lucero':'Manuela Malasaña'));
  const step=platform==='1'?1:platform==='2'?-1:line==='6'||boundary<0||end<0?0:end===boundary?1:end===(boundary+1)%ids.length?-1:0;
  if(!step)return {...diagram([...ids.slice(i),...ids.slice(0,i+1)],0),staticOnly:true};
  return diagram(Array.from({length:ids.length+1},(_,j)=>ids[(i+step*j+ids.length)%ids.length]),0);
 }
 if(end<0||end===i){
  // An endpoint has a single way out. Otherwise keep both sides of the station visible.
  if(i===0||i===ids.length-1){
   const path=diagram(i===0?ids:[...ids].reverse(),0);
   return {...path,terminus:path.stops.at(-1),staticOnly:true};
  }
  return {...diagram(ids,i),staticOnly:true};
 }
 return end>i?diagram(ids.slice(0,end+1),i):diagram(ids.slice(end).reverse(),ids.length-1-i);
}
const copy={
 ru:['Схема линии','Маршрут по расписанию','Выбранная станция','Маршрут недоступен'],
 es:['Esquema de línea','Recorrido previsto','Estación seleccionada','Recorrido no disponible'],
 en:['Line diagram','Scheduled route','Selected station','Route unavailable'],
 fr:['Plan de la ligne','Itinéraire prévu','Gare sélectionnée','Itinéraire indisponible'],
 uk:['Схема лінії','Маршрут за розкладом','Вибрана станція','Маршрут недоступний'],
 zh:['线路图','计划路线','所选车站','暂无路线信息']
};
export function renfeTransfers(lines=[],current){
 // Keep individual branches but do not repeat their shared family label.
 const family=line=>line.replace(/^(C[48])[ab]$/i,'$1');
 const branches=new Set(lines.filter(l=>family(l)!==l).map(family));
 return lines.filter(l=>l!==current&&!branches.has(l))
  .sort((a,b)=>a.localeCompare(b,'es',{numeric:true}));
}
export function routeView(a,data,renfe,lang,el,badge,stations){
 const labels=copy[lang]||copy.en;
 const path=renfe?(a.pinnedPath??data.routes?.[a.routeIndex]):metroRoute(a,data.station?.id);
 const panel=el('span','route-panel');
 if(!Array.isArray(path?.stops)||!Number.isInteger(path.current)||!path.stops[path.current]){
  panel.textContent=labels[3];return panel;
 }
 panel.append(el('span','route-title',labels[renfe?1:0]));
 const list=el('span','route-list');
 path.stops.forEach((name,index)=>{
  const stop=el('span','route-stop'+(!path.staticOnly&&index<path.current?' prior':''));
  stop.append(el('span','route-name',name));
  const transfers=renfe?renfeTransfers(stations.find(s=>s.id===path.stopIds?.[index])?.lines,a.line):path.transfers[index];
  if(transfers.length){
   const group=el('span','route-transfers');
   group.setAttribute('role','group');
   group.setAttribute('aria-label',({ru:'Пересадки',es:'Correspondencias',en:'Transfers',fr:'Correspondances',uk:'Пересадки',zh:'换乘'})[lang]);
   group.append(...transfers.map(badge));stop.append(group);
  }
  if(index===path.current){stop.setAttribute('aria-current','step');stop.append(el('span','route-selected',labels[2]));}
  list.append(stop);
 });
 panel.append(list);return panel;
}
