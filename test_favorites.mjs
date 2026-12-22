import test from 'node:test';
import assert from 'node:assert/strict';
import {addFavorite,derivedLines,emptyFavorites,HOUR,WEEK,lineFamilies,lineCodes,recordView,reconcileCatalog,removeFavorite,watches} from './public/favorites.mjs';
const atochaMetro={id:'432',name:'Atocha',lines:['1']};
const atochaRenfe={id:'18000',name:'Atocha',lines:['C1','C2','C3','C4','C4a','C4b','C5','C7','C8','C8a','C8b','C10']};
const branch={id:'22',name:'Branch',lines:['C4','C4a','C4b','C5','C8a']};
const base=1900000000000;
test('exactly four qualified visits at hourly boundaries add Metro Atocha, but not Cercanías',()=>{
 const s=emptyFavorites();for(let i=0;i<4;i++){
  assert.equal(recordView(s,'metro',atochaMetro,base+i*HOUR),i===3);
  assert.equal(recordView(s,'renfe',atochaRenfe,base+i*HOUR),false);
 }
 assert.equal(s.stations['metro:432'].auto,true);
 assert.equal(s.stations['renfe:18000'],undefined);
});
test('recent views only, minimum interval, and family count rather than raw branch count',()=>{
 const s=emptyFavorites();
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
 const s=emptyFavorites();addFavorite(s,'metro',atochaMetro);
 removeFavorite(s,'metro:432');
 for(let i=0;i<9;i++)assert.equal(recordView(s,'metro',atochaMetro,base+i*HOUR),false);
 assert.equal(s.removed['metro:432'],true);
 assert.equal(addFavorite(s,'metro',atochaMetro),true);assert.equal(s.removed['metro:432'],undefined);
});
test('manually added hub watches every distinct line, with independent branch and station switches',()=>{
 const s=emptyFavorites();addFavorite(s,'metro',atochaMetro);addFavorite(s,'renfe',atochaRenfe);
 addFavorite(s,'renfe',{id:'222',name:'Other',lines:['C4a','C5']});
 assert.equal(derivedLines(s).filter(line=>line.network==='renfe').length,10);
 assert.ok(watches(s).lines.includes('renfe:C4a'));
 assert.ok(!watches(s).lines.includes('renfe:C4'));
 s.stations['renfe:18000'].enabled=false;s.lines['renfe:C4a']=false;
 assert.ok(watches(s).lines.includes('renfe:C4b'));
 assert.ok(!watches(s).lines.includes('renfe:C4a'));
 assert.ok(!watches(s).stations.includes('renfe:18000'));
 assert.ok(watches(s).stations.includes('metro:432'));
 removeFavorite(s,'renfe:18000');
 assert.deepEqual(watches(s).lines,['metro:1','renfe:C5']);
 addFavorite(s,'renfe',atochaRenfe);
 assert.ok(!watches(s).lines.includes('renfe:C4a'));
});

test('generic parent cannot bypass independent muted branches across favorite stations',()=>{
 const s=emptyFavorites();
 addFavorite(s,'renfe',{id:'100',name:'Family',lines:['C4']});
 assert.deepEqual(watches(s).lines,['renfe:C4']);
 addFavorite(s,'renfe',{id:'101',name:'Branch only',lines:['C4a']});
 assert.deepEqual(watches(s).lines,['renfe:C4a','renfe:C4b']);
 s.lines['renfe:C4a']=false;
 assert.deepEqual(watches(s).lines,['renfe:C4b']);
 removeFavorite(s,'renfe:101');
 assert.deepEqual(watches(s).lines,['renfe:C4b']);
 s.lines['renfe:C4a']=true;
 assert.deepEqual(watches(s).lines,['renfe:C4a','renfe:C4b']);
});


test('successful catalog refresh removes stale stations and updates current ones without touching the other network',()=>{
 const s=emptyFavorites();
 addFavorite(s,'metro',atochaMetro,true);
 addFavorite(s,'metro',{id:'999',name:'Retired',lines:['9']});
 addFavorite(s,'renfe',atochaRenfe);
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
