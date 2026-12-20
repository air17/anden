import {translate} from './i18n.mjs?v=41';
export const normalize = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
export const filterStations = (stations, query) => {const q=normalize(query);return stations.filter(s=>normalize(s.name).includes(q)||(s.lines||[]).some(l=>normalize(l)===q));};
export const isStale = (date,now=Date.now()) => !Number.isFinite(Date.parse(date)) || now-Date.parse(date)>90000;

const metroClock=new Intl.DateTimeFormat('en-GB',{
 timeZone:'Europe/Madrid',hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit',
});
// Published standard hours are 06:00–01:30. This is a hint, not live service status.
export function isLikelyMetroClosed(now=Date.now()){
 const [hours,minutes,seconds]=metroClock.formatToParts(now)
  .filter(({type})=>type!=='literal').map(({value})=>Number(value));
 const localMinutes=hours*60+minutes+(seconds+new Date(now).getUTCMilliseconds()/1000)/60;
 const closesAt=1*60+30,opensAt=6*60,buffer=20;
 return localMinutes>closesAt+buffer&&localMinutes<opensAt-buffer;
}
export function nearestStation(stations,lat,lon) {
 const valid=(a,b)=>typeof a==='number'&&typeof b==='number'&&Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a)<=90&&Math.abs(b)<=180;
 if(!valid(lat,lon))return null;
 const rad=n=>n*Math.PI/180;
 let best=null;
 for(const station of stations){
  if(!valid(station.lat,station.lon))continue;
  const a=Math.sin(rad(station.lat-lat)/2)**2+Math.cos(rad(lat))*Math.cos(rad(station.lat))*Math.sin(rad(station.lon-lon)/2)**2;
  const distance=6371000*2*Math.asin(Math.sqrt(Math.min(1,Math.max(0,a))));
  if(!best||distance<best.distance)best={station,distance};
 }
 return best;
}
// Always use the operator's timestamp and timezone, including across midnight.
export function forecastAsOf(iso,lang,now=Date.now()){
 const ms=Date.parse(iso);if(!Number.isFinite(ms))return null;
 const zone='Europe/Madrid';
 const fullDay=new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
 const otherDay=fullDay.format(ms)!==fullDay.format(now);
 const opts={timeZone:zone,hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'};
 if(otherDay)Object.assign(opts,{year:'numeric',month:'2-digit',day:'2-digit'});
 return new Intl.DateTimeFormat(lang,opts).format(ms);
}
export function forecastHint(arrival,lang='ru'){
 const value=arrival.generatedAt;
 if(!value||!Number.isFinite(Date.parse(value)))return translate(lang,'unknownGenerated');
 const date=new Intl.DateTimeFormat(lang,{timeZone:'Europe/Madrid',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date(value));
 return translate(lang,'generated',{date});
}
export function groupArrivals(arrivals){
 const result=[];
 for(const a of arrivals){
  if(/^(?:2nd|2[º°]?|segundo)\s*(?:train|tren)/i.test(a.label||'')){
   const first=result.find(b=>b.line===a.line&&b.destination===a.destination&&b.platform===a.platform);
   if(first){first.nextMinutes=a.minutes;continue;}
  }
  result.push({...a});
 }
 for(const a of result){
  if((a.minutes===null||a.minutes===undefined)&&Number.isFinite(a.nextMinutes)){
   a.minutes=a.nextMinutes;
   a.nextMinutes=null;
  }
 }
 return result;
}
export function displayArrivals(arrivals,now=Date.now()){
 const adjusted=groupArrivals(arrivals).map(a=>{
  if(Number.isFinite(Date.parse(a.arrivalAt))){
   const until=iso=>{
    const ms=Date.parse(iso)-now;
    return ms>=0?Math.floor(ms/60000):null;
   };
   return {...a,minutes:until(a.arrivalAt),nextMinutes:until(a.nextArrivalAt)};
  }
  const baseline=a.generatedAt??a.boardUpdatedAt;
  const generated=Date.parse(baseline);
  if(!Number.isFinite(generated)||!isStale(baseline,now))return a;
  const elapsed=Math.max(0,Math.floor((now-generated)/60000));
  const remaining=value=>Number.isFinite(value)?(value-elapsed>=0?value-elapsed:null):null;
  return {...a,minutes:remaining(a.minutes),nextMinutes:remaining(a.nextMinutes)};
 });
 // Once the first estimate expires, the remaining following train becomes primary.
 return groupArrivals(adjusted);
}
export function waitParts(minutes,lang){
 const hour={ru:'ч',uk:'год',zh:'小时'}[lang]??'h';
 return [[Math.floor(minutes/60),hour],[minutes%60,translate(lang,'minutes')]];
}
// Inline translations supply the final minute unit themselves.
export function waitValue(minutes,lang){
 if(minutes<=60)return String(minutes);
 const [[hours,unit],[rest]]=waitParts(minutes,lang);
 return `${hours} ${unit} ${rest}`;
}
export const timeLabel = (minutes,lang='ru') => minutes===null||minutes===undefined?translate(lang,'noForecast'):minutes===0?translate(lang,'arriving'):minutes>60?`${waitValue(minutes,lang)} ${translate(lang,'minutes')}`:String(minutes);
