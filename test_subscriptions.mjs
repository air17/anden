import test from 'node:test';
import assert from 'node:assert/strict';
import {readSubscriptionState,SUBSCRIPTIONS_KEY,addLineSubscription,removeLineSubscription,orderLineChoices,addStationSubscription,derivedLines,emptySubscriptions,HOUR,WEEK,lineFamilies,lineCodes,recordView,reconcileCatalog,removeStationSubscription,watches} from './public/subscriptions.mjs';
const atochaMetro={id:'432',name:'Atocha',lines:['1']};
const atochaRenfe={id:'18000',name:'Atocha',lines:['C1','C2','C3','C4','C4a','C4b','C5','C7','C8','C8a','C8b','C10']};
const branch={id:'22',name:'Branch',lines:['C4','C4a','C4b','C5','C8a']};
const base=1900000000000;
test('exactly four qualified visits at hourly boundaries add Metro Atocha, but not Cercanías',()=>{
 const s=emptySubscriptions();for(let i=0;i<4;i++){
  assert.equal(recordView(s,'metro',atochaMetro,base+i*HOUR),i===3);
  assert.equal(recordView(s,'renfe',atochaRenfe,base+i*HOUR),false);
 }
 assert.equal(s.stations['metro:432'].auto,true);
 assert.equal(s.stations['renfe:18000'],undefined);
});
test('recent views only, minimum interval, and family count rather than raw branch count',()=>{
 const s=emptySubscriptions();
 assert.deepEqual(lineFamilies('renfe',branch.lines),['C4','C5','C8']);
 assert.deepEqual(lineCodes('renfe',branch.lines),['C4a','C4b','C5','C8a']);
 recordView(s,'renfe',branch,base);
 recordView(s,'renfe',branch,base+HOUR-1);
 assert.equal(s.views['renfe:22'].length,1);
 for(let i=0;i<3;i++)assert.equal(recordView(s,'renfe',branch,base+WEEK+1+i*HOUR),false);
 assert.equal(s.views['renfe:22'].length,3);
 assert.equal(recordView(s,'renfe',branch,base+WEEK+1+3*HOUR),true);
 assert.equal(recordView(s,'metro',{id:'3',name:'Hub',lines:['1','2','3','4']},base),false);
});
test('manual deletion suppresses all future auto additions until manually re-added',()=>{
 const s=emptySubscriptions();addStationSubscription(s,'metro',atochaMetro);
 removeStationSubscription(s,'metro:432');
 for(let i=0;i<9;i++)assert.equal(recordView(s,'metro',atochaMetro,base+i*HOUR),false);
 assert.equal(s.removed['metro:432'],true);
 assert.equal(addStationSubscription(s,'metro',atochaMetro),true);assert.equal(s.removed['metro:432'],undefined);
});
test('manually added hub watches every distinct line, with independent branch and station switches',()=>{
 const s=emptySubscriptions();addStationSubscription(s,'metro',atochaMetro);addStationSubscription(s,'renfe',atochaRenfe);
 addStationSubscription(s,'renfe',{id:'222',name:'Other',lines:['C4a','C5']});
 assert.equal(derivedLines(s).filter(line=>line.network==='renfe').length,10);
 assert.ok(watches(s).lines.includes('renfe:C4a'));
 assert.ok(!watches(s).lines.includes('renfe:C4'));
 s.stations['renfe:18000'].enabled=false;s.lines['renfe:C4a']=false;
 assert.ok(watches(s).lines.includes('renfe:C4b'));
 assert.ok(!watches(s).lines.includes('renfe:C4a'));
 assert.ok(!watches(s).stations.includes('renfe:18000'));
 assert.ok(watches(s).stations.includes('metro:432'));
 removeStationSubscription(s,'renfe:18000');
 assert.deepEqual(watches(s).lines,['metro:1','renfe:C5']);
 addStationSubscription(s,'renfe',atochaRenfe);
 assert.ok(!watches(s).lines.includes('renfe:C4a'));
});

test('generic parent cannot bypass independent muted branches across favorite stations',()=>{
 const s=emptySubscriptions();
 addStationSubscription(s,'renfe',{id:'100',name:'Family',lines:['C4']});
 assert.deepEqual(watches(s).lines,['renfe:C4']);
 addStationSubscription(s,'renfe',{id:'101',name:'Branch only',lines:['C4a']});
 assert.deepEqual(watches(s).lines,['renfe:C4a','renfe:C4b']);
 s.lines['renfe:C4a']=false;
 assert.deepEqual(watches(s).lines,['renfe:C4b']);
 removeStationSubscription(s,'renfe:101');
 assert.deepEqual(watches(s).lines,['renfe:C4b']);
 s.lines['renfe:C4a']=true;
 assert.deepEqual(watches(s).lines,['renfe:C4a','renfe:C4b']);
});


test('successful catalog refresh removes stale stations and updates current ones without touching the other network',()=>{
 const s=emptySubscriptions();
 addStationSubscription(s,'metro',atochaMetro,true);
 addStationSubscription(s,'metro',{id:'999',name:'Retired',lines:['9']});
 addStationSubscription(s,'renfe',atochaRenfe);
 s.stations['metro:432'].enabled=false;s.lines['metro:1']=false;s.removed['metro:123']=true;
 assert.equal(reconcileCatalog(s,'metro',[]),false);
 assert.equal(reconcileCatalog(s,'metro',[{id:'432',name:'Invalid'}]),false);
 assert.ok(s.stations['metro:999']);
 assert.equal(reconcileCatalog(s,'metro',[{...atochaMetro,name:'Atocha updated',lines:['1','2']}]),true);
 assert.equal(s.stations['metro:999'],undefined);
 assert.equal(s.stations['metro:432'].name,'Atocha updated');
 assert.equal(s.stations['metro:432'].enabled,false);
 assert.equal(s.stations['metro:432'].auto,true);
 assert.ok(s.stations['renfe:18000']);
 assert.equal(s.lines['metro:1'],false);
 assert.equal(s.removed['metro:123'],true);
 assert.equal(s.removed['metro:999'],undefined);
 assert.deepEqual(watches(s).lines.filter(line=>line.startsWith('metro:')),['metro:2']);
});

test('migration is idempotent and preserves previous choices and the active push ownership record',()=>{
 const legacy={stations:{'renfe:1':{name:'Central',lines:['C4'],auto:true,enabled:false}},lines:{'renfe:C4b':false},views:{'metro:44':[25,80]},removed:{'metro:42':true}};
 const push='{"active":true,"token":"old-owner","endpoint":"https://push.example.test/device"}';
 const storage=new Map([['anden-favorites-v1',JSON.stringify(legacy)],['anden-push-v1',push]]);
 let writes=0;globalThis.localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>{writes++;storage.set(k,v);}};
 try{
  const s=readSubscriptionState();assert.deepEqual(watches(s),{stations:[],lines:['renfe:C4a']});assert.equal(writes,1);
  assert.deepEqual(s.views['metro:44'],[25,80]);assert.equal(s.removed['metro:42'],true);assert.equal(s.stations['renfe:1'].auto,true);
  removeLineSubscription(s,'renfe:C4a');storage.set(SUBSCRIPTIONS_KEY,JSON.stringify(s));assert.deepEqual(watches(readSubscriptionState()).lines,[]);
  assert.equal(writes,1);assert.equal(storage.get('anden-push-v1'),push);
  assert.equal(storage.get('anden-favorites-v1'),JSON.stringify(legacy));
 }finally{delete globalThis.localStorage}
});
test('deleted line stays absent across catalog refresh and automatic station add; manual station add restores it',()=>{
 const s=emptySubscriptions(),station={id:1,name:'Central',lines:['C4','C5']};addStationSubscription(s,'renfe',station);
 removeLineSubscription(s,'renfe:C5');removeLineSubscription(s,'renfe:C4a');assert.deepEqual(watches(s).lines,['renfe:C4b']);
 reconcileCatalog(s,'renfe',[{...station,name:'Renamed'},{id:2,name:'Other',lines:['C5']}]);
 addStationSubscription(s,'renfe',{id:2,name:'Other',lines:['C5']},true);assert.deepEqual(watches(s).lines,['renfe:C4b']);
 addLineSubscription(s,'renfe','C4a');assert.deepEqual(watches(s).lines,['renfe:C4a','renfe:C4b']);
 removeStationSubscription(s,'renfe:1');assert.deepEqual(watches(s).lines,['renfe:C4a']);addStationSubscription(s,'renfe',station);
 assert.deepEqual(watches(s).lines,['renfe:C4a','renfe:C4b','renfe:C5']);
});
test('restoring one branch after trashing the family does not re-enable its sibling or permanently pin a derived watch',()=>{
 const s=emptySubscriptions();addStationSubscription(s,'renfe',{id:1,name:'Parent',lines:['C4']});removeLineSubscription(s,'renfe:C4');
 addStationSubscription(s,'renfe',{id:2,name:'Branch',lines:['C4a']});assert.deepEqual(watches(s).lines,['renfe:C4a']);
 removeStationSubscription(s,'renfe:1');removeStationSubscription(s,'renfe:2');assert.deepEqual(watches(s).lines,[]);
 addStationSubscription(s,'renfe',{id:1,name:'Parent',lines:['C4']});assert.deepEqual(watches(s).lines,['renfe:C4']);
});
test('pausing differs from deletion; sort enabled codes then natural order without modifying board filters',()=>{
 const s=emptySubscriptions();addStationSubscription(s,'metro',{id:1,name:'One',lines:['2','10','3']});
 s.lines['metro:2']=false;removeLineSubscription(s,'metro:3');
 assert.deepEqual(derivedLines(s).map(x=>[x.key,x.enabled]),[['metro:2',false],['metro:10',true]]);
 const codes=['2','10','1','3'];assert.deepEqual(orderLineChoices(s,'metro',codes),['10','1','2','3']);assert.deepEqual(codes,['2','10','1','3']);
 addLineSubscription(s,'renfe','C10');assert.deepEqual(orderLineChoices(s,'renfe',['C4b','C2','C4a','C10']),['C10','C2','C4a','C4b']);
 assert.deepEqual(watches(s),{stations:['metro:1'],lines:['metro:10','renfe:C10']});
});
