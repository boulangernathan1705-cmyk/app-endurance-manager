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

const normName=value=>String(value||'').trim().normalize('NFKC').toLocaleLowerCase('fr');
// Advisory only: never invent eligibility or treat preferences as sporting restrictions.
export function crewSuggestions(event,options,selected=[],category=''){
  const picked=selected.filter(Boolean), selectedKeys=new Set(picked.map(pilotKey));
  const candidates=options.filter(reg=>reg&&!reg.foreign&&reg.status!=='unavailable'&&(!category||reg.category===category)&&!selectedKeys.has(pilotKey(reg))&&availableMinutes(event,reg)>0);
  const base=compositionPreview(event,picked);
  return candidates.map(reg=>{
    const preview=compositionPreview(event,[...picked,reg]);
    const wishes=picked.filter(other=>normName(other.preferredPilot)===normName(reg.name)||normName(reg.preferredPilot)===normName(other.name)).length;
    const gain=preview.covered-base.covered, relief=base.fragile-preview.fragile;
    const carConflict=preview.hasCarPreferences&&!preview.commonCars.length;
    return {reg,preview,gain,relief,wishes,carConflict};
  }).sort((a,b)=>b.gain-a.gain||Number(a.carConflict)-Number(b.carConflict)||b.wishes-a.wishes||b.relief-a.relief||String(a.reg.name).localeCompare(String(b.reg.name),'fr'));
}
export function remainingAvailability(event,options,selected,category){
  const keys=new Set(selected.map(pilotKey));
  const rest=options.filter(reg=>reg.category===category&&!keys.has(pilotKey(reg))&&!reg.foreign&&reg.status!=='unavailable');
  return {count:new Set(rest.map(pilotKey)).size, ...compositionPreview(event,rest)};
}
// Mirrors the known server deletion scope, but the live API is authoritative.
const parisDay=at=>Number.isFinite(Number(at))?new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris'}).format(Number(at)):'';
export function concurrentEntries(event,departure,selected,{categoryEntry=false,communityId=''}={}){
  if(!departure)return [];
  const selectedIds=new Set(selected.map(reg=>String(reg.id)));
  const people=new Set(selected.map(reg=>reg.participantId).filter(Boolean).map(String));
  const matches=[];
  for(const dep of event.departures||[]){
    const same=dep.id===departure.id;
    if(!same&&!categoryEntry&&(!parisDay(dep.startsAt)||parisDay(dep.startsAt)!==parisDay(departure.startsAt)))continue;
    const assigned=new Set((dep.crews||[]).flatMap(crew=>(crew.registrationIds||[]).map(String)));
    for(const reg of dep.availability||[]){
      if(reg.foreign||selectedIds.has(String(reg.id))||!people.has(String(reg.participantId)))continue;
      if(communityId&&reg.community?.id&&reg.community.id!==communityId)continue;
      if(!same&&assigned.has(String(reg.id)))continue;
      matches.push({reg,departure:dep});
    }
  }
  return matches;
}
export function departureCoverage(event,departures,category){
  return departures.map(dep=>{
    const assigned=new Set((dep.crews||[]).flatMap(crew=>(crew.registrationIds||[]).map(String)));
    const regs=(dep.availability||[]).filter(reg=>reg.category===category&&!reg.foreign&&!assigned.has(String(reg.id))&&reg.status!=='unavailable');
    return {departureId:dep.id,available:compositionPreview(event,regs)};
  });
}

// Bounded heuristic, not a global assignment solver.
export function proposeComposition(event,options){
  const categories=[...new Set(options.filter(reg=>reg&&!reg.foreign&&availableMinutes(event,reg)>0).map(reg=>reg.category))];
  const proposals=[];
  for(const category of categories){
    const pool=[...new Map(options.filter(reg=>reg.category===category&&!reg.foreign&&availableMinutes(event,reg)>0).map(reg=>[pilotKey(reg),reg])).values()].sort((a,b)=>availableMinutes(event,b)-availableMinutes(event,a)||String(a.name).localeCompare(String(b.name),'fr'));
    if(!pool.length)continue;
    const shortlist=pool.slice(0,40);
    let best=null;
    const score=regs=>{
      const preview=compositionPreview(event,regs),remaining=remainingAvailability(event,pool,regs,category);
      const wishes=regs.filter(reg=>reg.preferredPilot&&regs.some(other=>other!==reg&&normName(other.name)===normName(reg.preferredPilot))).length;
      return {category,regs,preview,remaining,wishes,conflict:preview.hasCarPreferences&&!preview.commonCars.length};
    };
    const rank=(a,b)=>a.preview.missing-b.preview.missing||Number(a.conflict)-Number(b.conflict)||Number(a.remaining.count===1)-Number(b.remaining.count===1)||b.wishes-a.wishes||a.preview.fragile-b.preview.fragile||a.regs.length-b.regs.length;
    for(let i=0;i<shortlist.length;i++){
      const first=shortlist[i];
      if(shortlist.length===1){best=score([first]);break;}
      for(let j=i+1;j<shortlist.length;j++){
        const candidate=score([first,shortlist[j]]);
        if(!best||rank(candidate,best)<0)best=candidate;
      }
    }
    if(!best)continue;
    while(best.preview.missing&&best.regs.length<4){
      const next=crewSuggestions(event,pool,best.regs,category)[0];
      if(!next||next.gain<=0)break;
      best=score([...best.regs,next.reg]);
    }
    proposals.push(best);
  }
  return proposals.sort((a,b)=>a.preview.missing-b.preview.missing||Number(a.conflict)-Number(b.conflict)||Number(a.remaining.count===1)-Number(b.remaining.count===1)||b.wishes-a.wishes||a.preview.fragile-b.preview.fragile);
}
export function rosterAt(departure,crew){
  const ids=new Set((crew?.registrationIds||[]).map(String));
  return (departure?.availability||[]).filter(reg=>ids.has(String(reg.id)));
}
export function movePreview(event,source,crew,target){
  const regs=rosterAt(source,crew),targetRegs=[],blocked=[];
  const targetAssigned=new Set((target?.crews||[]).flatMap(item=>rosterAt(target,item).map(pilotKey)));
  for(const reg of regs){
    const match=(target?.availability||[]).find(item=>!item.foreign&&pilotKey(item)===pilotKey(reg)&&item.category===crew.category);
    if(!match||!match.status||match.status==='unavailable'||targetAssigned.has(pilotKey(reg)))blocked.push(reg.name);
    else targetRegs.push(match);
  }
  return {blocked,preview:compositionPreview(event,targetRegs)};
}
