// The calendar's real card on top of every creation form: a wrong day, circuit or category shows at once
// (Nathan 2026-12-22, for AC Rally and the endurances too).
import {parisStart} from './event-departure-fields.mjs';
import {block,kindOf} from './week-view.mjs';
import {calendarDayItems} from '../week-days.mjs';

export const previewBox=(css='')=>`<div class="plan-preview event-agenda tdz-agenda${css}" data-plan-preview inert></div>`;
// `data`: what the form would save. Several days: the first one's card, and how many follow.
export function showPreview(form,data){
  const box=form.querySelector('[data-plan-preview]'),rounds=data.rounds||[];
  const departures=(data?.departures||[]).filter(start=>start.date).map((start,index)=>({...start,id:`preview-${index}`,availability:[],crews:[],
    ...(start.tbd?{tbd:false,hideClock:true,startsAt:null}:{startsAt:parisStart(start.date,start.time)})}));
  const event={...data,id:'preview',name:data.name||'Nom à indiquer',schedulePending:false,departures,...(data.format==='solo'?{circuit:rounds[0]?.circuit||'',
    durationMinutes:rounds.reduce((sum,round)=>sum+(round.practice||0)+(round.qualifying||0)+(round.durationMinutes||0),0),
    categories:[...new Set(rounds.flatMap(round=>round.categories||[]))]}:{})};
  const days=[...calendarDayItems([event])].sort(([a],[b])=>a-b).map(([,items])=>items[0]),[first]=days;
  box.hidden=!first;
  box.innerHTML=first?block({...first,kind:kindOf(event),pending:first.starts.every(start=>start.departure.hideClock===true)},Date.now())
    +(days.length>1?`<p class="plan-same">+ ${days.length-1} autre${days.length>2?'s':''} jour${days.length>2?'s':''} de course</p>`:''):'';
}
// Follows the form. The fields made of several selects write their value on the document, after the form's own listeners.
export function livePreview(form,read){
  const draw=()=>showPreview(form,read(form));
  for(const type of ['input','change','click'])form.addEventListener(type,()=>setTimeout(()=>{if(form.isConnected)draw();}));
  draw();
}
