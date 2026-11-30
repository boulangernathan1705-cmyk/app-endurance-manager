// Lap times are integer milliseconds, not decimal seconds.
export function parseLap(value) {
  const match = /^(\d{1,2}):([0-5]\d)[.,](\d{3})$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const ms = Number(match[1])*60000 + Number(match[2])*1000 + Number(match[3]);
  return ms > 0 ? ms : null;
}
export function lapLabel(ms) {
  return Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0')+'.'+String(ms%1000).padStart(3,'0');
}
export function rankLaps(entries) {
  const sorted = [...entries].sort((a,b)=>a.ms-b.ms || String(a.id).localeCompare(String(b.id)));
  return sorted.map((entry,index)=>({...entry,rank:index && entry.ms===sorted[index-1].ms ? sorted.findIndex(item=>item.ms===entry.ms)+1 : index+1,gap:entry.ms-sorted[0].ms,relative:index ? entry.ms-sorted[index-1].ms : null}));
}
