// Only the public key leaves this browser. Sign each individual operation.
const algorithm={name:'ECDSA',namedCurve:'P-256'};
const encode=data=>btoa(String.fromCharCode(...new Uint8Array(data)));
async function store(value){
 return new Promise((resolve,reject)=>{
  const open=indexedDB.open('anden-device',1);
  open.onupgradeneeded=()=>open.result.createObjectStore('keys');
  open.onerror=()=>reject(open.error);
  open.onsuccess=()=>{
   const db=open.result,tx=db.transaction('keys',value?'readwrite':'readonly');
   const keys=tx.objectStore('keys'),req=value?keys.put(value,'owner'):keys.get('owner');
   tx.oncomplete=()=>{db.close();resolve(req.result);};
   tx.onabort=()=>{db.close();reject(tx.error);};
  };
 });
}
async function signed(pair,action,token=''){
 const pub=encode(await crypto.subtle.exportKey('raw',pair.publicKey));
 const nonce=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
 const ts=Math.floor(Date.now()/1000);
 const bytes=new TextEncoder().encode(`anden:1:${action}:${ts}:${nonce}:${pub}:${token}`);
 const signature=encode(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},pair.privateKey,bytes));
 return {action,ts,nonce,public:pub,token,signature};
}
async function send(pair,action,token=''){
 const payload=await signed(pair,action,token);
 const res=await fetch('/api/admin',{method:'POST',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000),headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
 if(!res.ok)throw Error(String(res.status));
 return res.json();
}
const activation=()=>location.hash.match(/^#activate=([A-Za-z0-9_-]{43})$/)?.[1];

export async function connectDevice(enroll=false){
 let pair=await store();
 if(!pair&&enroll){
  await store(await crypto.subtle.generateKey(algorithm,false,['sign','verify']));
  pair=await store();
 }
 if(!pair)throw Error('403');
 const request=(action,token)=>send(pair,action,token);
 request.signRefresh=async url=>{
  const target=new URL(url,location.origin);
  if(target.origin!==location.origin||!['/api/arrivals','/api/renfe/arrivals','/api/bus/arrivals'].includes(target.pathname))throw Error('invalid refresh route');
  return JSON.stringify(await signed(pair,'refreshBoard',target.pathname+target.search));
 };
 return request;
}

export function takeInvitation(){
 const token=activation();
 if(token)history.replaceState(null,'','/admin/');
 return token;
}

export async function setupAdmin(onOverride=()=>{}){
 if(activation()){
  location.replace('/admin/'+location.hash);
  return;
 }
 let request;
 try{request=await connectDevice();}catch{return;}
 let checking=false,link=document.getElementById('admin-open');
 const labels={es:'Panel de administración',en:'Admin panel',fr:'Panneau d’administration',ru:'Админ-панель',uk:'Адмін-панель',zh:'管理面板'};
 async function check(){
  if(checking)return;
  checking=true;
  try{
   const status=await request('status');
   onOverride(status.refreshOverride===true?request.signRefresh:null);
   if(!link||!link.isConnected){
    link=document.createElement('a');
    link.id='admin-open';link.className='aa-launch';link.href='/admin/';
    const node=link;
    const localize=()=>{const lang=document.documentElement.lang.split('-')[0];node.lang=Object.hasOwn(labels,lang)?lang:'en';node.textContent=labels[node.lang];};
    localize();new MutationObserver(localize).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
    document.querySelector('main').append(link);
   }
  }catch{onOverride(null);link?.remove();link=null;}
  finally{checking=false;}
 }
 await check();
 // A storage event is only a hint to re-check the signed server setting; it
 // can never grant permission. Restore from browser history checks again.
 window.addEventListener('storage',e=>{if(e.key==='anden-admin-refresh-revision')void check();});
 window.addEventListener('pageshow',e=>{if(e.persisted)void check();});
}
