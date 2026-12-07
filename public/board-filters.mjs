import {displayArrivals} from './utils.mjs';
import {displayRenfeArrivals} from './renfe-utils.mjs';

export function filterBoard(arrivals,network,lines=null,now=Date.now()){
 const selected=lines===null?null:new Set(lines.map(line=>String(line).toUpperCase()));
 const input=arrivals.filter(a=>selected===null||selected.has(String(a.line).toUpperCase()));
 if(network==='renfe'){
  // Every direction keeps its nearest train. Only the following train is capped.
  return displayRenfeArrivals(input,now).map(a=>a.nextArrival&&Date.parse(a.nextArrival.departureAt)-now>30*60000
   ?{...a,nextMinutes:null,nextArrival:null}:a);
 }
 return displayArrivals(input,now);
}

export function renfeBoardPage(directions,expanded=false){
 // filterBoard returns chronological directions, not individual platform cards.
 const hidden=directions.slice(6);
 return {visible:expanded?directions:directions.slice(0,6),hiddenCount:hidden.length,nextHidden:hidden[0]??null};
}
