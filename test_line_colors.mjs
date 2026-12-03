import test from 'node:test';
import assert from 'node:assert/strict';
import {applyLineColor} from './public/line-colors.mjs';

const styles=line=>{
  const values=new Map();
  applyLineColor({style:{setProperty:(name,value)=>values.set(name,value)}},line);
  return [values.get('--line'),values.get('--line-ink')];
};
const luminance=color=>[.2126,.7152,.0722].reduce((sum,weight,i)=>{
  const p=parseInt(color.slice(1+i*2,3+i*2),16)/255;
  return sum+weight*(p<=.04045?p/12.92:((p+.055)/1.055)**2.4);
},0);

test('Madrid line 3 and 5 use the official SVG colors',()=>{
  assert.equal(styles('L3')[0],'#FDD700');
  assert.equal(styles('5')[0],'#98BE13');
});
test('line badges meet WCAG AA text contrast without tinting the line fill',()=>{
  for(const line of [1,2,3,4,5,6,7,8,9,10,11,12,'R','ML1','ML2','ML3','other','C1','C2','C3','C4','C4a','C4b','C5','C7','C8','C8a','C8b','C9','C10']){
    const [a,b]=styles(line).map(luminance);
    assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5,`line ${line}`);
  }
});
