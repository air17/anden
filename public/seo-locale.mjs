// A locale in an explicit search landing URL takes precedence over device/saved
// settings. Ordinary board URLs remain locale-adaptive, as before.
const languages=new Set(['es','en','fr','ru','uk','zh']);
export const seoLocale=lang=>languages.has(lang)?lang:null;
export const boardPath=(network,lang)=>`/${seoLocale(lang)?lang+'/':''}${network}/`;

// These are ordinary crawlable links in the initial document. On adaptive
// board URLs, switch the destinations and labels to the language actually in use.
const infoLabels={
 es:['Estaciones y paradas','Sobre Andén','Horario de servicio','Incidencias','Horarios','Frecuencias'],
 en:['Stations and stops','About Andén','Operating hours','Service alerts','Timetables','Frequencies'],
 fr:['Stations et arrêts','À propos d’Andén','Horaires de service','Perturbations','Horaires','Fréquences'],
 ru:['Станции и остановки','Об Andén','Часы работы','Изменения движения','Расписание','Интервалы'],
 uk:['Станції та зупинки','Про Andén','Години роботи','Зміни руху','Розклад','Інтервали'],
 zh:['车站与公交站点','关于 Andén','运营时间','运营变更','时刻表','发车间隔']
};
export const siteInfoIds=['site-guide-link','site-about-link','site-hours-link','site-incidents-link','site-timetable-link'];
export function siteInfoLinks(lang,network='metro'){
 const l=seoLocale(lang)||'es';
 return [
  {href:'/api/guide/'+l+'/',label:infoLabels[l][0]},
  {href:'/'+l+'/about/',label:infoLabels[l][1]},
  {href:'/'+l+'/'+network+'/hours/',label:infoLabels[l][2]},
  {href:'/api/guide/'+l+'/'+network+'/incidents/',label:infoLabels[l][3]},
  ...(network==='renfe'?[{href:'/api/guide/'+l+'/renfe/timetable/',label:infoLabels[l][4]}]:network==='bus'?[{href:'/api/guide/'+l+'/bus/intervals/',label:infoLabels[l][5]}]:[{href:'/'+l+'/metro/intervals/',label:infoLabels[l][5]}])
 ];
}
export function localizeSiteInfo(lang,network,root=document){
 const links=siteInfoLinks(lang,network);
 for(const [i,id] of siteInfoIds.entries()){
  const a=root.getElementById(id);if(!a||!links[i])continue;
  a.href=links[i].href;a.textContent=links[i].label;
 }
}
