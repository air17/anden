// The server's monotonic cache expiry is authoritative; operator timestamps
// and the age of persisted browser snapshots are not suitable for this purpose.
export const REFRESH_HEADER='X-Anden-Refresh-After-Ms';
export function refreshDeadline(response,now=Date.now()){
 const raw=response.headers.get(REFRESH_HEADER);
 // A previous backend release or a failed response must not strand the button.
 if(!response.ok||raw===null||!/^\d+$/.test(raw))return 0;
 const remaining=Number(raw);
 return Number.isSafeInteger(remaining)&&remaining>0&&remaining<=15000?now+remaining:0;
}
export function refreshLock(button,{onBusy=()=>{},now=Date.now,schedule=setTimeout,cancel=clearTimeout}={}){
 let busy=false,until=0,timer=null;
 function sync(){
  if(timer!==null){cancel(timer);timer=null;}
  const remaining=Math.max(0,until-now());
  button.disabled=busy||remaining>0;
  button.setAttribute('aria-busy',String(busy));
  onBusy(busy);
  if(!busy&&remaining>0)timer=schedule(sync,remaining);
 }
 return {
  start(){busy=true;until=0;sync();},
  finish(deadline=0){busy=false;until=deadline;sync();},
  reset(){busy=false;until=0;sync();},
  sync,
  available(){return !busy&&now()>=until;}
 };
}
