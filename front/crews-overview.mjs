// Pure calculations shared by the organiser overview and its tests. No network or browser access.
import {eventMinutes} from '../shared/duration.mjs';

export const pilotKey=reg=>reg.participantId||`reg:${reg.id}`;
export const isOurRegistration=reg=>!reg.foreign;
const hourAvailable=(reg,index)=>reg?.status==='whole'||String(reg?.status||'').split(',').includes(`h${index+1}`);
export function availableMinutes(event,reg){
  if(!reg||reg.status==='unavailable')return 0;
  const total=eventMinutes(event);
  let minutes=0;
  for(let offset=0;offset<total;offset+=60)if(hourAvailable(reg,offset/60))minutes+=Math.min(60,total-offset);
  return minutes;
}
export function crewReady(event,departure,crew){
  const ids=new Set(crew.registrationIds||[]);
  const regs=(departure.availability||[]).filter(reg=>ids.has(reg.id)&&!reg.foreign&&reg.status!=='unavailable');
  const total=eventMinutes(event);
  return Boolean(crew.locked&&String(crew.car||'').trim()&&regs.length&&total>0&&Array.from({length:Math.ceil(total/60)},(_,i)=>regs.some(reg=>hourAvailable(reg,i))).every(Boolean));
}
export function startStats(start){
  const ready=start.crews.filter(crew=>crewReady(start.event,start.departure,crew)).length;
  return {pilots:start.alone.length,requests:start.requests.length,incomplete:start.crews.length-ready,ready};
}
export function groupStarts(starts){
  const groups=new Map();
  for(const start of starts){
    const key=`${start.game}:${start.event.id}`;
    if(!groups.has(key))groups.set(key,{event:start.event,game:start.game,starts:[]});
    groups.get(key).starts.push(start);
  }
  return [...groups.values()].map(group=>{
    const people=new Set(group.starts.flatMap(start=>start.alone.map(pilot=>pilotKey(pilot.main))));
    const stats=group.starts.map(startStats);
    return {...group,stats:{pilots:people.size,requests:stats.reduce((n,s)=>n+s.requests,0),incomplete:stats.reduce((n,s)=>n+s.incomplete,0),ready:stats.reduce((n,s)=>n+s.ready,0)}};
  });
}
export function overviewStats(groups){
  return groups.reduce((sum,group)=>Object.fromEntries(Object.keys(sum).map(key=>[key,sum[key]+group.stats[key]])),{pilots:0,requests:0,incomplete:0,ready:0});
}
export function groupMatches(group,view){
  const s=group.stats;
  return view==='all'||(view==='todo'?s.pilots+s.requests+s.incomplete>0:Boolean(s[view]));
}
export function compareAvailability(event,departures,category){
  const starts=departures.filter(dep=>!dep.tbd&&!dep.hideClock);
  const pilots=new Map();
  const byStart=starts.map(dep=>{
    const entries=new Map();
    for(const reg of dep.availability||[]){
      if(!isOurRegistration(reg)||reg.category!==category)continue;
      const key=pilotKey(reg);
      if(!pilots.has(key))pilots.set(key,reg.name);
      entries.set(key,reg);
    }
    return entries;
  });
  const duration=eventMinutes(event);
  const rows=[...pilots].map(([key,name])=>({key,name,cells:byStart.map(entries=>{
    const reg=entries.get(key);
    if(!reg)return {kind:'unknown',minutes:0};
    const minutes=availableMinutes(event,reg);
    return {kind:reg.status==='unavailable'?'unavailable':minutes===duration?'whole':minutes>0?'partial':'unavailable',minutes};
  })})).sort((a,b)=>a.name.localeCompare(b.name,'fr'));
  return {starts,rows,totals:starts.map((_,i)=>({pilots:rows.filter(row=>row.cells[i].minutes>0).length,minutes:rows.reduce((n,row)=>n+row.cells[i].minutes,0)}))};
}

// A draft is informational only: one driver per slot is coverage, not redundancy or a legal stint plan.
export function compositionPreview(event,registrations){
  const unique=new Map();
  for(const reg of registrations||[]){
    if(!reg||reg.foreign||reg.status==='unavailable')continue;
    const key=pilotKey(reg);
    if(!unique.has(key))unique.set(key,reg);
  }
  const regs=[...unique.values()],total=eventMinutes(event);
  const slots=Array.from({length:Math.ceil(total/60)},(_,index)=>({index,minutes:Math.min(60,total-index*60),count:regs.filter(reg=>hourAvailable(reg,index)).length}));
  const covered=slots.reduce((sum,slot)=>sum+(slot.count?slot.minutes:0),0);
  const fragile=slots.reduce((sum,slot)=>sum+(slot.count===1?slot.minutes:0),0);
  const preferences=regs.map(reg=>reg.carAny?null:[...new Set((reg.cars?.length?reg.cars:reg.car?[reg.car]:[]).filter(Boolean))]).filter(cars=>cars?.length);
  const commonCars=preferences.length?preferences[0].filter(car=>preferences.every(cars=>cars.includes(car))):[];
  return {slots,total,covered,missing:total-covered,fragile,commonCars,hasCarPreferences:preferences.length>0};
}
