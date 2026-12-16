import {lines,names} from './metro-lines.mjs?v=41';
import {normalize} from './utils.mjs?v=41';
const key=name=>normalize(name).replace(/[^a-z0-9]/g,'');
export function metroRoute(a,station){
 const raw=String(a.line).toUpperCase().replace(/^L(?=\d)/,'');
 const line=({0:'R',51:'ML1',52:'ML2',53:'ML3'})[raw]||raw;
 if(!Object.hasOwn(lines,line))return null;
 const ids=lines[line],i=ids.indexOf(String(station));
 if(i<0)return null;
 const stops=ids.map(id=>names[id]);
 const end=stops.findIndex(name=>key(name)===key(a.destination));
 if(line==='6'||line==='12'){
  const platform=String(a.platform),boundary=line==='6'?27:8;
  const step=platform==='1'?1:platform==='2'?-1:end===boundary?1:end===(boundary+1)%ids.length?-1:0;
  if(!step)return null;
  return {current:0,stops:Array.from({length:ids.length+1},(_,j)=>stops[(i+step*j+ids.length)%ids.length])};
 }
 if(end<0||end===i)return null;
 return end>i?{current:i,stops:stops.slice(0,end+1)}:{current:ids.length-1-i,stops:stops.slice(end).reverse()};
}
const copy={
 ru:['Схема линии','Маршрут по расписанию','Выбранная станция','Маршрут недоступен'],
 es:['Esquema de línea','Recorrido previsto','Estación seleccionada','Recorrido no disponible'],
 en:['Line diagram','Scheduled route','Selected station','Route unavailable'],
 fr:['Plan de la ligne','Itinéraire prévu','Gare sélectionnée','Itinéraire indisponible'],
 uk:['Схема лінії','Маршрут за розкладом','Вибрана станція','Маршрут недоступний'],
 zh:['线路图','计划路线','所选车站','暂无路线信息']
};
export function routeView(a,data,renfe,lang,el){
 const labels=copy[lang]||copy.en;
 const path=renfe?data.routes?.[a.routeIndex]:metroRoute(a,data.station?.id);
 const panel=el('span','route-panel');
 if(!Array.isArray(path?.stops)||!Number.isInteger(path.current)||!path.stops[path.current]){
  panel.textContent=labels[3];return panel;
 }
 panel.append(el('span','route-title',labels[renfe?1:0]));
 const list=el('span','route-list');
 path.stops.forEach((name,index)=>{
  const stop=el('span','route-stop'+(index<path.current?' prior':''));
  stop.append(el('span','route-name',name));
  if(index===path.current){stop.setAttribute('aria-current','step');stop.append(el('span','route-selected',labels[2]));}
  list.append(stop);
 });
 panel.append(list);return panel;
}
