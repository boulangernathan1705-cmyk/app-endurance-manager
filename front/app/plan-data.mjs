// The planning's events « Pas publié » (server/planning.mjs), shaped as the calendar's events, and where every
// creation form sends what it holds.
import {activeGame,api,load,state} from './core.mjs';
import {gameForEvent} from '../../shared/catalog.mjs';

const shape=({id,event,...draft})=>{
  const game=event.format==='endurance'?gameForEvent(event):activeGame;
  return {...event,id,official:draft.official,draft,...(game&&game!==activeGame?{otherGame:game}:{}),
    departures:(event.departures||[]).map(departure=>({...departure,availability:[],crews:[]}))};
};
export async function loadPlanning(){
  const {drafts,models,published}=await api('/api/planning');
  state.planning={...state.planning,drafts:drafts.map(shape),models};
  // Their time had come: they are now among the races.
  if(published)await load({background:true});
}
export const drafts=()=>state.planning?.drafts||[];
export const draftById=id=>drafts().find(event=>event.id===id);
// « Déjà rempli comme ton dernier SAFE LMU »: the last one prepared, else the last one published.
export function lastLike(type,sim){
  // A stream without a race carries its streamer's name and logo: only one's own is reused.
  const prepared=drafts().filter(event=>event.format==='solo'&&event.sim===sim&&(sim!=='stream'||event.draft.mine)&&(event.details?.type||'')===type&&!event.details?.join&&event.rounds?.length)
    .sort((a,b)=>b.departures[0].startsAt-a.departures[0].startsAt)[0];
  if(prepared){const {password,note,description,...details}=prepared.details;return {type,sim,name:prepared.name,access:prepared.access,time:prepared.departures[0].time,rounds:prepared.rounds,details};}
  return (state.planning?.models||[]).find(model=>model.type===type&&model.sim===sim)||null;
}

// A published race changes at once; everything else goes to the planning, « Pas publié ».
export async function saveEvent(data,edited){
  const editing=state.editingEvent;
  if(editing&&!editing.draft){
    const result=await api(`/api/races/${editing.id}`,'PATCH',{...data,version:editing.version});
    state.currentEventId=editing.id;state.page='event';
    await (await import('./refresh.mjs')).refreshAfterSave(edited,result.id);return;
  }
  await api(editing?`/api/planning/${editing.id}`:'/api/planning',editing?'PATCH':'POST',{event:data,...(editing?{version:editing.draft.version}:{})});
  state.editingEvent=null;
  const {openPlanning}=await import('./plan-page.mjs');
  await openPlanning({date:data.departures[0].date});
}
