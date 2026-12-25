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
async function send(pair,action,token=''){
 const pub=encode(await crypto.subtle.exportKey('raw',pair.publicKey));
 const nonce=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
 const ts=Math.floor(Date.now()/1000);
 const bytes=new TextEncoder().encode(`anden:1:${action}:${ts}:${nonce}:${pub}:${token}`);
 const signature=encode(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},pair.privateKey,bytes));
 const res=await fetch('/api/admin',{method:'POST',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000),headers:{'Content-Type':'application/json'},body:JSON.stringify({action,ts,nonce,public:pub,token,signature})});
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
 return (action,token)=>send(pair,action,token);
}

export function takeInvitation(){
 const token=activation();
 if(token)history.replaceState(null,'','/admin/');
 return token;
}

export async function setupAdmin(){
 if(activation()){
  location.replace('/admin/'+location.hash);
  return;
 }
 try{
  const request=await connectDevice();
  await request('status');
 }catch{return;}
 const link=document.createElement('a');
 link.id='admin-open';link.className='aa-launch';link.href='/admin/';
 const labels={es:'Panel de administración',en:'Admin panel',fr:'Panneau d’administration',ru:'Админ-панель',uk:'Адмін-панель',zh:'管理面板'};
 const localize=()=>{const lang=document.documentElement.lang.split('-')[0];link.lang=Object.hasOwn(labels,lang)?lang:'en';link.textContent=labels[link.lang];};
 localize();new MutationObserver(localize).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
 document.querySelector('main').append(link);
}
