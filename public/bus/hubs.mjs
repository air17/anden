// Curated CRTM boarding points, not a radius-based merge. See docs/bus-hubs.md.
export const hubDefinitions=[
 ["hospital-12-octubre","Hospital 12 de Octubre (Metro)",["Doce de Octubre","Hospital 12 de Octubre","Glorieta de Málaga"],["6_6270","6_767","6_6130","6_5212","8_1132","6_783","8_5380","6_5213"]],
 ["doce-de-octubre","Doce de Octubre (Cercanías)",["Doce de Octubre","Hospital 12 de Octubre","Tolosa Latour"],["6_7054","6_7055","6_7053"]],
 ["pavones","Pavones",["Área Intermodal de Pavones"],["6_5392","6_5396","6_5398","6_5399","6_5401","6_5402","6_6892","8_3027","8_3029","8_50061","8_50062","8_50063","8_50064","8_50066","8_50070"]],
 ["legazpi","Legazpi",["Plaza de Legazpi"],["8_07627","6_275","8_11729","6_763","6_5599","6_894","8_16735","8_16736","8_3201","8_2916","6_3138","6_3518","6_787","6_1537","6_5594","6_1836","8_3858"]],
 ["atocha","Estación de Atocha",["Atocha","Puerta de Atocha"],["6_6111","6_6112","6_6113","6_6114","6_6115","6_6117","6_6118","8_5705","8_5706","8_5707","8_5708","6_462","6_6325","6_6611","8_50011","8_50010","6_800"]],
 ["aluche","Aluche",["Intercambiador de Aluche"],["6_3379","6_3553","6_6082","6_6083","6_725","8_08380","6_2800","6_2823","6_3354","8_10866"]],
 ["castilla","Plaza de Castilla",["Intercambiador Plaza de Castilla"],["6_1050","6_6013","6_6014","6_6015","6_6016","6_6017","6_6018","6_6019","6_6020","6_6021","6_6022","6_6463","8_17470","8_17472","8_18074"]],
 ["moncloa","Moncloa",["Intercambiador de Moncloa","Plaza Moncloa"],["6_6069","6_6780","8_17480","8_06002","6_2305","6_3799","6_6779","6_25","6_5146","6_6612","8_740","8_11980","8_2419","8_06003"]],
 ["avenida-america","Avenida de América",["Intercambiador Avenida de América"],["6_6339","6_6340","6_6341","6_6342","8_12477","8_1279","8_1280","6_6193","6_569","6_570","6_578","6_7060"]],
 ["eliptica","Plaza Elíptica",["Intercambiador Plaza Elíptica"],["6_5768","8_17041","8_17042","8_07622","8_2543","6_1769","6_1565","6_1595","6_1843","6_5648","6_5649","8_3929","8_19224","6_6978","6_6109","6_6485","6_2780","6_2768"]],
 ["principe-pio","Príncipe Pío",["Intercambiador Príncipe Pío","Glorieta San Vicente"],["6_985","6_1022","6_1407","8_17051","8_16342","8_17052","6_1421","8_857","6_5839","6_5818","8_08372","8_4070","6_6811"]],
 ["canillejas","Canillejas",["Intercambiador Canillejas"],["6_6121","6_6122","6_6123","6_6570","8_4593","8_18095","6_6034","8_5617","6_2585","6_5052","8_07313","6_2165","6_2155"]],
 ["ciudad-lineal","Ciudad Lineal",["Intercambiador Ciudad Lineal"],["6_145","6_2175","6_1347","6_1332","8_07077"]],
 ["alsacia","Alsacia",["Área Intermodal Alsacia","Plaza de Alsacia"],["6_6502","6_6539","6_6660","8_4230","8_5747","6_6136","8_18510","6_2047","6_2548","6_6658","6_5025"]],
 ["cuatro-caminos","Cuatro Caminos",["Glorieta Cuatro Caminos"],["6_1431","6_1466","6_1897","6_2024","6_2412","6_2834","6_5252","6_3557","6_5251","6_6103"]],
 ["felipe-ii","Felipe II — Goya",["Área Intermodal Felipe II","Goya"],["6_5037","6_6732","6_6733","6_6738","6_6741","6_3111","6_3120","6_5998","6_6742","6_6743","6_5032","6_1029","6_1037"]],
 ["cibeles","Plaza de Cibeles",["Cibeles"],["6_16","6_5049","6_5974","6_5975","6_5976","6_187","6_234","6_3994","6_5978","6_6119","6_613"]],
 ["colonia-jardin","Colonia Jardín",["Intercambiador Colonia Jardín"],["6_2441","6_2442","8_08409","8_08410"]],
 ["villaverde-cruce","Villaverde Bajo–Cruce",["Villaverde Cruce","Intercambiador Villaverde Bajo Cruce"],["6_5660","8_16729","8_16730","8_16732","6_2952","8_1790"]],
 ["pitis","Estación de Pitis",["Pitis"],["6_6381","6_6566","6_6719"]],
 ["mendez-alvaro","Méndez Álvaro – Estación Sur",["Estación Sur de Autobuses","Méndez Álvaro"],["6_2498","6_2512","6_3606","6_6228","8_06165","8_50056","8_50057","8_50058","8_50059","8_50060"]],
 ["chamartin","Estación de Chamartín",["Chamartín","Chamartín Clara Campoamor"],["6_7058","6_7059","8_2788","8_50079","8_50080","8_51308"]],
 ["mostoles-central","Móstoles Central",["Estación Móstoles Central"],["8_08605","8_17099","8_19274","8_19275","8_21450","8_21451"]],
 ["torrejon","Torrejón de Ardoz – Plaza de España",["Estación Torrejón","Terminal Plaza de España"],["8_07430","8_15082","8_15084","8_15442","8_20266"]]
];

// Resolve the current catalogue rather than invent or retain a missing stop.
export function buildHubs(physical,fold,definitions=hubDefinitions){
 for(const s of physical)delete s.hubId;
 const by=new Map(physical.map(s=>[s.id,s])),owners=new Map(),groups=[];
 for(const [slug,name,aliases,ids] of definitions){
  const unique=new Set(),members=[];
  for(const id of ids){
   const s=by.get(id),code=s?.code&&s.network+'_'+s.code;
   if(!s||!code||!s.routes.length||unique.has(code)||owners.has(id))continue;
   unique.add(code);members.push(s);
  }
  // Fail closed on a future catalogue relocating a platform far away.
  // This guard never adds members; the reviewed IDs are the only membership rule.
  if(members.length<2||members.some(a=>members.some(b=>Math.hypot((a.lat-b.lat)*111195,(a.lon-b.lon)*111195*Math.cos(a.lat*Math.PI/180))>350)))continue;
  const id='hub-'+slug,networks=new Set(members.map(s=>s.network));
  const names=[name,...aliases].map(fold);
  const routes=[...new Map(members.flatMap(s=>s.routes).map(row=>[JSON.stringify(row),row])).values()];
  const average=k=>members.reduce((n,s)=>n+s[k],0)/members.length;
  const hub={id,name,network:networks.size===1?members[0].network:'mixed',code:'',key:[...names,...members.map(s=>s.key)].join(' '),aliases:names,lat:average('lat'),lon:average('lon'),bearing:null,routes,members};
  for(const s of members){s.hubId=id;owners.set(s.id,hub);}
  groups.push(hub);
 }
 return {groups,owners,display:[...groups,...physical.filter(s=>!owners.has(s.id))]};
}

export function collapseNearby(ranked,owners){
 const seen=new Set(),result=[];
 for(const {stop,meters} of ranked){
  const s=owners.get(stop.id)||stop;
  if(seen.has(s.id))continue;
  seen.add(s.id);result.push({stop:s,meters});
 }
 return result;
}

export const liveMembers=s=>s.members||[s];

export function combineHub(hub,boards,finished){
 const arrivals=boards.flatMap(({stop,board})=>board.arrivals.map(row=>({...row,postId:stop.id,postCode:stop.code,postNetwork:stop.network,source:board.source||'crtm'})));
 arrivals.sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)||a.postId.localeCompare(b.postId));
 // Timestamp the newest actual response; never invent a time for failed posts.
 const asOf=boards.map(({board})=>board.asOf).sort((a,b)=>Date.parse(b)-Date.parse(a))[0]||null;
 return {hub:true,stop:hub.id,asOf,arrivals,received:boards.length,finished,total:hub.members.length,
  hasEMT:boards.some(({board})=>board.source==='emt'),unconfirmed:boards.some(({stop,board})=>stop.network==='6'&&!['emt','ok'].includes(board.source))};
}

// Bounded, cancellable progressive loading. Each post still uses the normal
// existing server endpoint, cache and provider limits.
export async function collectHub(hub,fetchBoard,signal,onProgress=()=>{},concurrency=3){
 let cursor=0,finished=0;const boards=[];
 async function worker(){
  while(!signal.aborted&&cursor<hub.members.length){
   const stop=hub.members[cursor++];
   try{const board=await fetchBoard(stop);if(!signal.aborted)boards.push({stop,board});}catch{}
   if(signal.aborted)return;
   finished++;onProgress(combineHub(hub,boards,finished));
  }
 }
 await Promise.all(Array.from({length:Math.min(concurrency,hub.members.length)},worker));
 return combineHub(hub,boards,finished);
}
