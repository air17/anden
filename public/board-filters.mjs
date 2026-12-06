import {displayArrivals} from './utils.mjs';
import {displayRenfeArrivals} from './renfe-utils.mjs';

function declutterRenfe(rows,now){
 const groups=displayRenfeArrivals(rows,now);
 if(groups.length<=3)return groups;
 const key=a=>JSON.stringify([a.line,a.destination,a.platform??null]);
 const liveDirections=new Set(rows.filter(a=>a.realtime===true).map(key));
 return groups.filter(a=>liveDirections.has(key(a))||Date.parse(a.departureAt)-now<5*60000);
}

export function filterBoard(arrivals,network,lines=null,now=Date.now()){
 const selected=lines===null?null:new Set(lines.map(line=>String(line).toUpperCase()));
 const input=arrivals.filter(a=>selected===null||selected.has(String(a.line).toUpperCase()));
 if(network==='renfe'){
  const upcoming=input.filter(a=>Number.isFinite(Date.parse(a.departureAt))&&Date.parse(a.departureAt)>=now);
  const near=declutterRenfe(upcoming.filter(a=>Date.parse(a.departureAt)-now<=30*60000),now);
  if(near.length)return near;
  // Avoid a blank board when the next available trains are further away.
  const later=declutterRenfe(upcoming,now);
  return later.length?later:displayRenfeArrivals(upcoming,now);
 }
 // Metro forecasts have no time horizon; preserve primary and following trains.
 return displayArrivals(input,now);
}
