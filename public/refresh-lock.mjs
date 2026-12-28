// The server's monotonic cache expiry is authoritative; operator timestamps
// and the age of persisted browser snapshots are not suitable for this purpose.
export const REFRESH_HEADER='X-Anden-Refresh-After-Ms';
export function refreshDeadline(response,now=Date.now()){
 const raw=response.headers.get(REFRESH_HEADER);
 // A previous backend release or a failed response must not strand the button.
 if(!response.ok||raw===null||!/^\d+$/.test(raw))return 0;
 const remaining=Number(raw);
 return Number.isSafeInteger(remaining)&&remaining>0&&remaining<=120000?now+remaining:0;
}
export function refreshLock(button,{onBusy=()=>{},now=Date.now,schedule=setTimeout,cancel=clearTimeout}={}){
 let busy=false,bypass=false,until=0,timer=null;
 function sync(){
  if(timer!==null){cancel(timer);timer=null;}
  const remaining=Math.max(0,until-now());
  button.disabled=busy||(!bypass&&remaining>0);
  button.setAttribute('aria-busy',String(busy));
  onBusy(busy);
  if(!busy&&!bypass&&remaining>0)timer=schedule(sync,remaining);
 }
 return {
  start(){busy=true;until=0;sync();},
  finish(deadline=0){busy=false;until=deadline;sync();},
  reset(){busy=false;until=0;sync();},
  sync,
  setBypass(enabled){bypass=!!enabled;sync();},
  available(){return !busy&&(bypass||now()>=until);}
 };
}

// An override is an opt-in signature for a single manual arrival request.
// Fail closed on revocation, key rotation, or old backends; never retry
// operator/network failures or follow redirects with signed credentials.
export async function refreshFetch(url,options,sign,onForbidden=()=>{}){
 if(!sign)return fetch(url,options);
 let authorization;
 try{authorization=await sign(url);}catch{onForbidden();return fetch(url,options);}
 const headers=new Headers(options.headers);
 headers.set('X-Anden-Refresh-Authorization',authorization);
 const response=await fetch(url,{...options,headers,redirect:'error'});
 if(response.status!==403)return response;
 onForbidden();
 if(options.signal?.aborted)return response;
 return fetch(url,options);
}
