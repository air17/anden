// A locale in an explicit search landing URL takes precedence over device/saved
// settings. Ordinary board URLs remain locale-adaptive, as before.
const languages=new Set(['es','en','fr','ru','uk','zh']);
export const seoLocale=lang=>languages.has(lang)?lang:null;
export const boardPath=(network,lang)=>`/${seoLocale(lang)?lang+'/':''}${network}/`;

// These are ordinary crawlable links in the initial document. On adaptive
// board URLs, switch the destinations and labels to the language actually in use.
const infoLabels={
 es:['Estaciones y paradas','Sobre Andén'],
 en:['Stations and stops','About Andén'],
 fr:['Stations et arrêts','À propos d’Andén'],
 ru:['Станции и остановки','Об Andén'],
 uk:['Станції та зупинки','Про Andén'],
 zh:['车站与公交站点','关于 Andén']
};
export function siteInfoLinks(lang){
 const l=seoLocale(lang)||'es';
 return [
  {href:'/api/guide/'+l+'/',label:infoLabels[l][0]},
  {href:'/'+l+'/about/',label:infoLabels[l][1]}
 ];
}
export function localizeSiteInfo(lang,root=document){
 const links=siteInfoLinks(lang);
 for(const [i,id] of ['site-guide-link','site-about-link'].entries()){
  const a=root.getElementById(id);if(!a)continue;
  a.href=links[i].href;a.textContent=links[i].label;
 }
}
