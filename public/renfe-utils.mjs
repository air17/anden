// Renfe publishes absolute departures. Never age its estimates as Metro minutes.
export const isRenfeSourceStale=(timestamp,now=Date.now())=>{
 const source=Date.parse(timestamp);
 return !Number.isFinite(source)||now-source>300_000;
};
export function departureClock(timestamp,lang='en'){
 const time=Date.parse(timestamp);
 return Number.isFinite(time)?new Intl.DateTimeFormat(lang,{timeZone:'Europe/Madrid',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(time):null;
}
export function currentTrain(a,now){
 let row=a;
 if(a.originalTime&&!(Date.parse(a.generatedAt)+120000>now)){
  row={...a,...a.originalTime,realtime:false,prediction:'schedule',originalTime:null};
 }
 if(row.movement&&(row.movement.source!=='coordinates'||!(Date.parse(row.movement.expiresAt)>now)))row={...row,movement:null};
 return row;
}
export function displayRenfeArrivals(arrivals,now=Date.now(),selectVisible=rows=>rows){
 const groups=new Map();
 // An expired or otherwise invisible position must never suppress a different branch.
 const visible=arrivals.map(a=>currentTrain(a,now)).filter(a=>a.movement?.here||(a.positionOnly&&a.delayed&&a.movement)||(!a.positionOnly&&Date.parse(a.departureAt)>=now));
 const upcoming=selectVisible(visible,now).sort((a,b)=>Number(!!b.movement?.here)-Number(!!a.movement?.here)||Date.parse(a.departureAt)-Date.parse(b.departureAt));
 for(const a of upcoming){
  // A direction is a line + destination; each departure retains its own platform.
  const key=JSON.stringify([a.line,a.destination]);
  if(!groups.has(key))groups.set(key,[]);
  const group=groups.get(key);if(group.length<2)group.push(a);
 }
 const minutes=a=>Math.max(0,Math.ceil((Date.parse(a.departureAt)-now)/60_000));
 return Array.from(groups.values(),([first,next])=>({...first,minutes:minutes(first),nextMinutes:next?minutes(next):null,nextArrival:next?{...next,minutes:minutes(next)}:null}));
}
