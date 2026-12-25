import {nearestStation} from './utils.mjs?v=41';

export const CLOSE_STATION_GAP=100;

// Distance is straight-line, not walking distance; preserve the existing
// conservative accuracy check for automatic selection. Close alternatives
// can instead be chosen explicitly, even when the closest is unambiguous.
export function assessPosition(stations,coords){
 const ranked=stations.map(station=>nearestStation([station],coords.latitude,coords.longitude))
  .filter(Boolean).sort((a,b)=>a.distance-b.distance);
 const nearest=ranked[0]??null;
 if(!nearest)return {nearest:null,confident:false,choices:[],choiceReady:false,accuracy:null};
 const radius=coords.accuracy,known=Number.isFinite(radius)&&radius>=0;
 const runnerUp=ranked[1];
 const confident=known&&(!runnerUp||runnerUp.distance-nearest.distance>2*radius);
 // Compare exact unrounded distances relative to the closest station.
 const choices=ranked.filter(candidate=>candidate.distance-nearest.distance<CLOSE_STATION_GAP);
 return {nearest,confident,choices,accuracy:known?radius:null,
  choiceReady:choices.length>1&&known&&radius<=CLOSE_STATION_GAP};
}
