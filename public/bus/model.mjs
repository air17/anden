export const fold=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export function parseStops(catalogue){
 if(catalogue?.version!==1||!Array.isArray(catalogue.stops))throw Error('catalogue');
 return catalogue.stops.filter(r=>Array.isArray(r)&&/^[68]_\d+$/.test(r[0])&&(r[2]===null||typeof r[2]==='string')&&Number.isFinite(r[3])&&Number.isFinite(r[4])&&Array.isArray(r[6])).map(([id,code,name,lat,lon,bearing,routes])=>({id,network:id[0],code,name:name||('№ '+(code||id)),key:fold(name),lat,lon,bearing,routes}));
}
export function searchStops(stops,query,max=30){
 let q=fold(query);if(!q)return [];
 const net=/^(emt|interurbanos?|interurban|interurbains?|пригородные|приміські|城际公交)(?: |$)/u.exec(q);
 if(net){const network=net[1]==='emt'?'6':'8';stops=stops.filter(s=>s.network===network||s.members?.some(m=>m.network===network));q=q.slice(net[0].length);if(!q)return stops.filter(s=>!s.hubId).slice(0,max);}
 const numeric=/^\d+$/.test(q),words=q.split(' ');const matches=[];
 for(const s of stops){
  const sharedMatch=numeric&&!net&&s.directional&&s.members&&new Set(s.members.filter(m=>m.code&&Number(m.code)===Number(q)).map(m=>m.network)).size>1;
  if(numeric&&s.members&&!sharedMatch||!numeric&&s.hubId)continue;
  const aliases=[...(s.aliases||[]),...(s.formerAliases||[])];
  const rank=numeric?(sharedMatch?0:s.code&&Number(s.code)===Number(q)?0:String(s.code||'').startsWith(q)?2:9):aliases.includes(q)||s.key===q?0:s.key.startsWith(q)||aliases.some(a=>a.startsWith(q))?1:words.every(w=>s.key.includes(w))?2:9;
  if(rank<9)matches.push([rank,s]);
 }
 return matches.sort((a,b)=>a[0]-b[0]||Number(!!b[1].members)-Number(!!a[1].members)||a[1].name.localeCompare(b[1].name,'es')||a[1].id.localeCompare(b[1].id)).slice(0,max).map(x=>x[1]);
}
export const liveCode=s=>s.code?s.network+'_'+s.code:null;
export function distance(lat1,lon1,lat2,lon2){
 const r=Math.PI/180,dy=(lat2-lat1)*r,dx=(lon2-lon1)*r;
 const a=Math.sin(dy/2)**2+Math.cos(lat1*r)*Math.cos(lat2*r)*Math.sin(dx/2)**2;
 return 12742000*Math.asin(Math.min(1,Math.sqrt(a)));
}
export function nearby(stops,lat,lon){
 if(!stops.length)return [];
 const ranked=stops.map(s=>({stop:s,meters:distance(lat,lon,s.lat,s.lon)})).sort((a,b)=>a.meters-b.meters||a.stop.id.localeCompare(b.stop.id));
 const pin=ranked[0].stop;
 // The radius is anchored to the NEAREST STOP, not to the device.
 return ranked.filter(({stop:s})=>distance(pin.lat,pin.lon,s.lat,s.lon)<=200);
}
export function topDirections(s){
 const groups=new Map();
 for(const [line,dest] of s.routes){if(!dest||!line)continue;
  if(!groups.has(dest))groups.set(dest,new Set());groups.get(dest).add(line);}
 return [...groups].sort((a,b)=>b[1].size-a[1].size||a[0].localeCompare(b[0],'es')).slice(0,3)
  .map(([dest,lines])=>({dest,lines:[...lines].sort((a,b)=>a.localeCompare(b,'es',{numeric:true}))}));
}

export function stopById(stops,id){
 if(typeof id!=='string'||!id)return null;
 const exact=stops.find(s=>s.id===id);
 if(exact)return exact;
 // A previously shared microgroup may receive a new ID when the catalogue
 // changes or an equal-number pair is added. Resolve its original physical post.
 if(id.startsWith('hub-near-')){
  const post=stops.find(s=>s.id===id.slice('hub-near-'.length));
  if(post)return stops.find(s=>s.id===post.hubId)||post;
 }
 return null;
}
export function initialStop(stops,linked,saved){
 return stopById(stops,linked)||stopById(stops,saved)||stops.find(s=>s.id==='6_785'&&s.code==='5703')||stops.find(s=>s.network==='6'&&s.code==='5703')||null;
}
