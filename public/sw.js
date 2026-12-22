const CACHE='anden-shell-v88-ios1';const ASSETS=['/','/renfe/','/theme.js?v=86','/theme.css?v=86','/style.css?v=86','/routes.mjs?v=84','/incidents.mjs?v=79','/incidents.css?v=86','/device.mjs?v=54','/device.css?v=86','/metro-lines.mjs?v=41','/app.mjs?v=88-ios1','/install-ios.mjs?v=1','/install-ios.css?v=1','/fare-zones.mjs?v=66','/utils.mjs?v=41','/utils.mjs?v=75','/location-utils.mjs?v=41','/board-filters.mjs?v=88','/operator-metro.png','/operator-cercanias.svg','/i18n.mjs?v=41','/zh-i18n.mjs?v=41','/zh-i18n.mjs?v=72','/renfe-i18n.mjs?v=72','/renfe-utils.mjs?v=87','/line-colors.mjs?v=47','/manifest.webmanifest','/icon-train-board.svg','/icon-train-board-192.png','/icon-train-board-512.png','/icon-train-board-maskable.png'];
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS.map(path=>new Request(path,{cache:'reload'})))).then(()=>self.skipWaiting()));});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/admin')||url.pathname.startsWith('/api/'))return;
 const shell=url.pathname==='/renfe'||url.pathname.startsWith('/renfe/')?'/renfe/':'/';
 const shellNavigation=request.mode==='navigate'&&['/','/renfe','/renfe/'].includes(url.pathname);
 event.respondWith(fetch(request,{cache:url.pathname.startsWith('/assets/')?'default':'no-cache'}).then(async response=>{
  if(response.ok){
   const copy=response.clone();event.waitUntil(caches.open(CACHE).then(c=>c.put(request,copy)));
  }else if(response.status>=500&&shellNavigation){
   try{return (await caches.match(shell))||response;}catch{return response;}
  }
  return response;
 }).catch(()=>caches.match(request).then(cached=>cached||(request.mode==='navigate'?caches.match(shell):Response.error()))));
});
