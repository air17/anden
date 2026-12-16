import {nearestStation} from './utils.mjs?v=41';

// A sufficient (conservative) test: within the reported accuracy radius,
// the closest station cannot swap with the runner-up if the gap exceeds 2r.
// Browser accuracy is an estimate, not a guarantee of the user's location.
export function assessPosition(stations,coords){
 const nearest=nearestStation(stations,coords.latitude,coords.longitude);
 if(!nearest)return {nearest:null,confident:false};
 const runnerUp=nearestStation(stations.filter(s=>s!==nearest.station),coords.latitude,coords.longitude);
 const radius=coords.accuracy;
 const confident=Number.isFinite(radius)&&radius>=0&&(!runnerUp||runnerUp.distance-nearest.distance>2*radius);
 return {nearest,confident};
}
