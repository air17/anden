import {displayArrivals} from './utils.mjs';
import {displayRenfeArrivals} from './renfe-utils.mjs';

export function filterBoard(arrivals,network,lines=null,now=Date.now()){
 const selected=lines===null?null:new Set(lines.map(line=>String(line).toUpperCase()));
 const input=arrivals.filter(a=>selected===null||selected.has(String(a.line).toUpperCase()));
 if(network==='renfe'){
  // Filter raw departures before grouping: the secondary train has the same horizon.
  const within=input.filter(a=>Date.parse(a.departureAt)-now<=30*60000);
  const groups=displayRenfeArrivals(within,now);
  if(groups.length<=3)return groups;
  const key=a=>JSON.stringify([a.line,a.destination,a.platform??null]);
  const liveDirections=new Set(within.filter(a=>a.realtime===true&&Date.parse(a.departureAt)>=now).map(key));
  return groups.filter(a=>liveDirections.has(key(a))||Date.parse(a.departureAt)-now<5*60000);
 }
 return displayArrivals(input,now).filter(a=>!Number.isFinite(a.minutes)||a.minutes<=30)
  .map(a=>({...a,nextMinutes:Number.isFinite(a.nextMinutes)&&a.nextMinutes>30?null:a.nextMinutes}));
}
