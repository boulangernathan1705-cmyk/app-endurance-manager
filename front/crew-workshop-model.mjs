import {compositionPreview,availableMinutes} from './crews-overview.mjs';
const id=x=>String(x??'');
const person=r=>id(r.participantId||r.id);
export const pairKey=(departureId,category)=>JSON.stringify([id(departureId),category]);
export function buildWorkshop(group,communityId){
  const people=new Map(),teams=[],departures=new Map(),assignments=new Map(),blocked=new Set();
  for(const start of group.starts){
    const d=start.departure;departures.set(id(d.id),d);
    const regs=new Map((d.availability||[]).map(r=>[id(r.id),r]));
    for(const r of regs.values()){
      if(r.foreign||(communityId&&r.community?.id&&r.community.id!==communityId)||r.status==='unavailable'||!availableMinutes(group.event,r))continue;
      const key=person(r);if(!people.has(key))people.set(key,{id:key,name:r.name,options:[]});
      people.get(key).options.push({departureId:id(d.id),category:r.category,reg:r});
    }
    const ours=new Set(start.crews.map(c=>id(c.id)));
    for(const c of d.crews||[]){
      const members=[],missing=[];
      for(const rid of c.registrationIds||[]){
        const reg=regs.get(id(rid));
        if(!reg||reg.foreign||(communityId&&reg.community?.id&&reg.community.id!==communityId)||!availableMinutes(group.event,reg)||!people.has(person(reg))){missing.push(id(rid));continue;}
        const key=person(reg);
        if(!ours.has(id(c.id))){blocked.add(key);continue;}
        members.push(key);
        if(!assignments.has(key))assignments.set(key,[]);
        assignments.get(key).push(id(c.id));
      }
      if(ours.has(id(c.id)))teams.push({id:id(c.id),name:c.name,category:c.category,departureId:id(d.id),car:c.car||'',locked:!!c.locked,editable:!!c.canManage&&!group.event.officialScheduleStatus&&!missing.length,members:[...new Set(members)],missing:missing.length,existing:true});
    }
  }
  for(const [key,ids] of assignments)if(ids.length>1)blocked.add(key);
  for(const team of teams){if(team.members.some(k=>blocked.has(k)))team.editable=false;}
  return {event:group.event,people,teams,departures,blocked};
}
export function compatiblePairs(model,members){
  if(!members.length)return [];
  const first=model.people.get(members[0])?.options||[];
  const seen=new Set();
  return first.filter(o=>{
    const key=pairKey(o.departureId,o.category);
    if(seen.has(key))return false;seen.add(key);
    return members.every(k=>model.people.get(k)?.options.some(x=>pairKey(x.departureId,x.category)===key));
  }).map(({departureId,category})=>({departureId,category}));
}
export function teamPreview(model,team){
  const regs=team.members.map(k=>model.people.get(k)?.options.find(o=>o.departureId===team.departureId&&o.category===team.category)?.reg).filter(Boolean);
  return compositionPreview(model.event,regs);
}
export function freePilots(model,teams){
  const assigned=new Set(teams.flatMap(t=>t.members));
  return [...model.people.values()].filter(p=>!assigned.has(p.id)&&!model.blocked.has(p.id)).sort((a,b)=>a.name.localeCompare(b.name,'fr'));
}
export function movePilot(model,teams,pilotId,targetId){
  if(model.blocked.has(pilotId)||!model.people.has(pilotId)||model.event.officialScheduleStatus)return {error:'Pilote non modifiable.'};
  const source=teams.find(t=>t.members.includes(pilotId));
  if(source&&!source.editable)return {error:'Équipage non modifiable.'};
  if(targetId===source?.id)return {teams};
  const target=teams.find(t=>t.id===targetId);
  if(targetId&&(!target||!target.editable))return {error:'Équipage non modifiable.'};
  let members=target?[...target.members,pilotId]:[];
  const pairs=target?compatiblePairs(model,members).filter(p=>!target.category||p.category===target.category):[];
  if(target&&!pairs.length)return {error:'Aucun départ commun dans cette catégorie.'};
  const keep=target&&pairs.find(p=>p.departureId===target.departureId&&p.category===target.category);
  const next=teams.map(t=>t.id===source?.id?{...t,members:t.members.filter(k=>k!==pilotId)}:t.id===targetId?{...t,members,departureId:keep?.departureId||(pairs.length===1?pairs[0].departureId:''),category:keep?.category||(pairs.length===1?pairs[0].category:t.category)}:t);
  return {teams:next};
}

export function assessPilot(model,teams,pilotId,targetId){
 const target=teams.find(t=>t.id===targetId),moved=movePilot(model,teams,pilotId,targetId);
 if(moved.error)return {error:moved.error};
 if(!target||target.members.includes(pilotId))return {error:'Déjà dans cet équipage.'};
 const next=moved.teams.find(t=>t.id===targetId);
 const options=compatiblePairs(model,next.members).filter(p=>!target.category||p.category===target.category).map(pair=>{
  const before=teamPreview(model,{...target,...pair}),after=teamPreview(model,{...next,...pair});
  return {...pair,gain:after.covered-before.covered,relief:before.fragile-after.fragile,covered:after.covered,total:after.total,missing:after.missing,fragile:after.fragile};
 }).sort((a,b)=>a.missing-b.missing||a.fragile-b.fragile||b.gain-a.gain);
 const current=options.find(p=>p.departureId===target.departureId&&p.category===target.category);
 return {options,preferred:current||options[0],changesDeparture:!!target.departureId&&!current,requiresChoice:!current&&options.length>1};
}
export function workshopProgress(model,teams){
 const assigned=new Set(teams.flatMap(t=>t.members)),total=model.people.size,placed=[...assigned].filter(k=>model.people.has(k)).length,free=freePilots(model,teams).length;
 const ready=teams.filter(t=>t.car&&t.members.length&&!t.missing&&compatiblePairs(model,t.members).some(p=>p.departureId===t.departureId&&p.category===t.category)&&teamPreview(model,t).missing===0).length;
 return {total,placed,free,ready,teams:teams.length,incomplete:teams.length-ready,protected:Math.max(0,total-placed-free)};
}
