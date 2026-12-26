// Localize only marked text-only elements and three safe attributes in our own
// checked-in templates. Never translate station names, operator names or URLs.
import {translateNetwork} from '../public/renfe-i18n.mjs';
import {subscriptionWords} from '../public/subscription-i18n.mjs';
import {busIntro,dictionary,mapControlText} from '../public/bus/strings.mjs';
import {bikeText} from '../public/bus/bike-copy.mjs';
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
export function localizeShell(html,lang,route) {
 const t=key=>translateNetwork(lang,key,{},route);
 const bus=route==='bus'?dictionary(lang):{},bike=route==='bus'?bikeText(lang):{},sub=subscriptionWords(lang);
 const lookup=(key)=>{
  const [ns,k]=key.split('.');
  const translated=k?({sub,bus:{...bus,auto:busIntro[lang][3]},bike,map:{hide:mapControlText[lang][1]}})[ns]?.[k]:t(key);
  if(typeof translated!=='string'||!translated.trim()||translated===key)throw Error('Missing shell translation: '+lang+' / '+route+' / '+key);
  return translated;
 };
 for(const [marker,prefix] of [['data-i18n',''],['data-b','bus.'],['data-bike','bike.'],['data-static-text','']]){
  const re=new RegExp('(<[a-z][^<>]*\\b'+marker+'="([^"<>]+)"[^<>]*>)([^<>]*)(<\\/[a-z][^<>]*>)','g');
  html=html.replace(re,(_,open,key,text,close)=>open+esc(lookup(prefix+key))+close);
 }
 html=html.replace(/<[a-z][^<>]*>/g,open=>{
  for(const [suffix,attr] of [['label','aria-label'],['title','title'],['placeholder','placeholder']]){
   const key=open.match(new RegExp(' data-(?:i18n|static)-'+suffix+'="([^"]+)"'))?.[1];
   if(!key)continue;
   const replacement=' '+attr+'="'+esc(lookup(key))+'"';
   const re=new RegExp(' '+attr+'="[^"]*"');
   open=re.test(open)?open.replace(re,()=>replacement):open.slice(0,-1)+replacement+'>';
  }
  return open;
 });
 if(route==='bus')for(const [i,id] of ['bus-hero-first','bus-hero-last','bus-subtitle'].entries()){
  html=html.replace(new RegExp('(id="'+id+'">)[^<]*'),(_,open)=>open+esc(busIntro[lang][i]));
 }
 return html;
}
