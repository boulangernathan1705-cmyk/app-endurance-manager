// Scoped to discussions and Time Attack.
export const roleColor=row=>/^#[0-9a-f]{6}$/i.test(row?.roleColor||'')?row.roleColor:'';
export function roleStyle(row) {
  const color=roleColor(row);
  return color?' style="--pilot-role-color:'+color+'"':'';
}
export function roleTextStyle(row) {
  const color=roleColor(row);
  if(!color)return '';
  let rgb=[1,3,5].map(i=>parseInt(color.slice(0+i,i+2),16));
  const luminance=()=>rgb.map(n=>{const s=n/255;return s<=.04045?s/12.92:((s+.055)/1.055)**2.4;}).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
  while(luminance()<.42)rgb=rgb.map(n=>Math.ceil(n+(255-n)*.12));
  return ' style="color:#'+rgb.map(n=>n.toString(16).padStart(2,'0')).join('')+'"';
}
export const initials=name=>String(name||'?').trim().split(/\s+/u).slice(0,2).map(word=>Array.from(word)[0]||'').join('').toLocaleUpperCase('fr')||'?';
