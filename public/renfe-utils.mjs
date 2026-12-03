// Renfe publishes absolute departures. Never age its estimates as Metro minutes.
export const isRenfeSourceStale=(timestamp,now=Date.now())=>{
 const source=Date.parse(timestamp);
 return !Number.isFinite(source)||now-source>300_000;
};
export function departureClock(timestamp,lang='en'){
 const time=Date.parse(timestamp);
 return Number.isFinite(time)?new Intl.DateTimeFormat(lang,{timeZone:'Europe/Madrid',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(time):null;
}
export function displayRenfeArrivals(arrivals,now=Date.now()){
 const groups=new Map();
 const upcoming=arrivals.filter(a=>Number.isFinite(Date.parse(a.departureAt))&&Date.parse(a.departureAt)>=now)
  .slice().sort((a,b)=>Date.parse(a.departureAt)-Date.parse(b.departureAt));
 for(const a of upcoming){
  // An unspecified platform must never be merged into a known platform.
  const key=JSON.stringify([a.line,a.destination,a.platform??null]);
  if(!groups.has(key))groups.set(key,[]);
  const group=groups.get(key);if(group.length<2)group.push(a);
 }
 const minutes=a=>Math.max(0,Math.ceil((Date.parse(a.departureAt)-now)/60_000));
 return Array.from(groups.values(),([first,next])=>({...first,minutes:minutes(first),nextMinutes:next?minutes(next):null,nextArrival:next?{...next,minutes:minutes(next)}:null}));
}
