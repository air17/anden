import {displayArrivals} from './utils.mjs?v=75';
import {currentTrain,displayRenfeArrivals} from './renfe-utils.mjs?v=87';

// Heuristic display suppression, not proof that two source rows are one train.
function suppressFamilyDuplicates(arrivals,now){
 const line=a=>String(a.line??'').trim().toUpperCase();
 const family=a=>/^(C\d+)[AB]?$/.exec(line(a))?.[1];
 const key=a=>{
  const destination=String(a.destination??'').normalize('NFC').trim().replace(/\s+/g,' ').toUpperCase();
  return family(a)&&destination?JSON.stringify([family(a),destination]):null;
 };
 const live=new Map();
 for(const a of arrivals){
  const time=Date.parse(a.departureAt),group=key(a);
  if(a.realtime!==true||!group||!Number.isFinite(time)||time<now)continue;
  if(!live.has(group))live.set(group,[]);
  live.get(group).push({line:line(a),time});
 }
 return arrivals.filter(a=>a.positionOnly||a.movement?.here||a.realtime===true||a.prediction==='estimated'||!(live.get(key(a))??[]).some(b=>b.line!==line(a)&&Math.abs(b.time-Date.parse(a.departureAt))<=300_000));
}

export function filterBoard(arrivals,network,lines=null,now=Date.now()){
 const selected=lines===null?null:new Set(lines.map(line=>String(line).toUpperCase()));
 const input=arrivals.filter(a=>selected===null||selected.has(String(a.line).toUpperCase()));
 if(network==='renfe'){
  // Every direction keeps its nearest train. Only the following train is capped.
  return displayRenfeArrivals(suppressFamilyDuplicates(input.map(a=>currentTrain(a,now)),now),now).map(a=>a.nextArrival&&Date.parse(a.nextArrival.departureAt)-now>30*60000
   ?{...a,nextMinutes:null,nextArrival:null}:a);
 }
 return displayArrivals(input,now);
}

export function renfeBoardPage(directions,expanded=false){
 // filterBoard returns chronological directions, not individual platform cards.
 const hidden=directions.slice(6);
 return {visible:expanded?directions:directions.slice(0,6),hiddenCount:hidden.length,nextHidden:hidden[0]??null};
}