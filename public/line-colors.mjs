// Colors from the operator's line SVGs (metromadrid.es/themes/custom/buson8/images/icons-line/).
// Badge text contrasts with even the light yellow, green and pink fills.
const colors = {
  '1':'#67C0DD', '2':'#E0292F', '3':'#FDD700', '4':'#CF7700',
  '5':'#98BE13', '6':'#C0BAB0', '7':'#F19C0C', '8':'#EBA6C9',
  '9':'#9E2F8A', '10':'#005FA9', '11':'#009739', '12':'#AF9F00',
  R:'#005FA9', ML1:'#5F87C0', ML2:'#9E2F8A', ML3:'#E34A3A',
  // Official Renfe viewer, renfe-visor/lineas.geojson, Madrid nucleus 10.
  C1:'#75B2E0', C2:'#00943D', C3:'#952585',
  C4:'#2C2A86', C4A:'#2C2A86', C4B:'#2C2A86', C5:'#FECB00',
  C7:'#E5202A', C8:'#868584', C8A:'#868584', C8B:'#868584',
  C9:'#936037', C10:'#BCCF00',
};
const darkText = new Set(['1','3','4','5','6','7','8','11','12','ML1','ML3','C1','C2','C5','C8','C8A','C8B','C10']);

export function loadColors(palette){
 for(const [code,value] of Object.entries(palette||{})){
  if(!/^(?:C?\d+[AB]?|ML[123]|R)$/i.test(code)||!/^#[\da-f]{6}$/i.test(value))continue;
  const key=code.toUpperCase();
  if(colors[key]?.toUpperCase()===value.toUpperCase())continue;
  colors[key]=value;
  const [r,g,b]=value.slice(1).match(/../g).map(h=>parseInt(h,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
  if(.2126*r+.7152*g+.0722*b>.2)darkText.add(key);else darkText.delete(key);
 }
}
export function lineColor(line){
  const key=String(line).toUpperCase().replace(/^L(?=\d)/,'');
  return Object.hasOwn(colors,key)?colors[key]:'#52636F';
}
export function applyLineColor(node,line){
  const key=String(line).toUpperCase().replace(/^L(?=\d)/,'');
  node.style.setProperty('--line',lineColor(line));
  node.style.setProperty('--line-ink',darkText.has(key)?'#07131D':'#FFFFFF');
}
