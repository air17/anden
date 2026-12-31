const CACHE='anden-shell-v115';const ASSETS=['/','/metro/','/renfe/','/theme.js?v=98','/theme.css?v=98','/style.css?v=112','/routes.mjs?v=111','/incidents.mjs?v=93','/incidents.css?v=92','/device.mjs?v=113','/device.css?v=86','/metro-lines.mjs?v=41','/app.mjs?v=115','/refresh-lock.mjs?v=114','/fare-zones.mjs?v=66','/utils.mjs?v=41','/utils.mjs?v=75','/location-utils.mjs?v=42','/board-filters.mjs?v=88','/wide-route.mjs?v=91','/subscriptions.mjs?v=99','/subscription-i18n.mjs?v=96','/install-ios.mjs?v=96','/install-ios.css?v=2','/network-copy.mjs','/seo-locale.mjs','/search-copy.mjs','/operator-emt-blue.png','/operator-emt-white.png','/operator-metro.png','/operator-cercanias.svg','/i18n.mjs?v=41','/zh-i18n.mjs?v=41','/zh-i18n.mjs?v=72','/renfe-i18n.mjs?v=72','/renfe-utils.mjs?v=87','/line-colors.mjs?v=47','/manifest.webmanifest','/icon-train-board.svg','/icon-train-board-192.png','/icon-train-board-512.png','/icon-train-board-maskable.png'];
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(c=>c.addAll([...new Set([...ASSETS,'/metro/'])].filter(path=>!path.includes('/bus/')&&!path.includes('/rail-map/')&&!path.endsWith('/sitemap.xml')).map(path=>new Request(path,{cache:'reload'})))).then(()=>self.skipWaiting()));});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==self.location.origin||url.pathname.includes('/bus/')||url.pathname==='/bus'||url.pathname.startsWith('/admin')||url.pathname.startsWith('/api/'))return;
 const regional=url.pathname.match(/^\/(es|en|fr|ru|uk|zh)\/(metro|renfe)\/?$/);
 const shell=regional?.[2]==='renfe'||url.pathname==='/renfe'||url.pathname.startsWith('/renfe/')?'/renfe/':'/metro/';
 const baseShell=()=>caches.match(shell).then(hit=>hit||(shell==='/metro/'?caches.match('/'):undefined));
 const cachedShell=()=>regional?caches.match(`/${regional[1]}${shell}`).then(hit=>hit||baseShell()):baseShell();
 const shellNavigation=request.mode==='navigate'&&(!!regional||['/','/metro','/metro/','/renfe','/renfe/'].includes(url.pathname));
 event.respondWith(fetch(request,{cache:url.pathname.startsWith('/assets/')?'default':'no-cache'}).then(async response=>{
  if(response.ok){
   const copy=response.clone();event.waitUntil(caches.open(CACHE).then(c=>c.put(request,copy)));
  }else if(response.status>=500&&shellNavigation){
   try{return (await cachedShell())||response;}catch{return response;}
  }
  return response;
 }).catch(()=>caches.match(request).then(cached=>cached||(request.mode==='navigate'?cachedShell():Response.error()))));
});

// Push messages contain display text and typed station references, never a URL to follow.
function boardForNotice(data) {
 const renfe=data?.network==='renfe';
 const target=new URL(renfe?'/renfe/':'/metro/',self.location.origin);
 const station=data?.station;
 if(typeof station==='string' && (renfe?/^[0-9]{5}$/:/^[0-9]{1,8}$/).test(station))target.searchParams.set('station',station);
 return target.href;
}
self.addEventListener('push',event=>{
 let msg;
 try { msg=event.data?.json(); } catch { return; }
 if(!msg || !['metro','renfe'].includes(msg.network) || typeof msg.body!=='string' || !msg.body.trim())return;
 const data={network:msg.network,station:msg.station};
 const title=typeof msg.title==='string'&&msg.title.trim()?msg.title.slice(0,120):'Andén';
 const tag=typeof msg.tag==='string'&&msg.tag?msg.tag.slice(0,160):undefined;
 event.waitUntil(self.registration.showNotification(title,{
  body:msg.body.slice(0,480),icon:'/icon-train-board-192.png',tag,data
 }));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 const target=boardForNotice(event.notification.data);
 event.waitUntil((async()=>{
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  // Do not navigate an unrelated board or an admin tab away from its current work.
  for(const client of windows)if((client.url===target || target===new URL('/metro/',self.location.origin).href&&client.url===new URL('/',self.location.origin).href) && 'focus' in client)return client.focus();
  return self.clients.openWindow(target);
 })());
});
