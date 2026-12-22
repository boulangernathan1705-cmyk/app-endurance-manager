// « LMU Solo ensemble » (Nathan 2026-12-21): a Daily or a championship race of LMU that the streamer races with his
// community. It becomes a card of the calendar that the pilots enter (a stream with details.join, shared/stream.mjs).
import {formSheet} from './event-form-shell.mjs';
import {parisStart} from './event-departure-fields.mjs';
import {state,esc,api,circuitLabel,notifyRender} from './core.mjs';
import {endBefore,timeInput} from './solo-form-fields.mjs';
import {block,kindOf} from './week-view.mjs';
import {championshipStarts,rankFromRequirement,shortTrack,trackTitle,translateRaceName} from './lmu-weekly-solo.mjs';
import {drafts,saveEvent} from './plan-data.mjs';
import {longDay} from './plan-page.mjs';
import {planActions,planError} from './plan-sheets.mjs';
import {calendarDayItems} from '../week-days.mjs';
import {timeAt} from '../dates.mjs';
import {addDays} from '../../shared/start-times.mjs';

const LEVELS=[['bronze','Bronze'],['silver','Argent'],['gold','Or']];
const parisDate=at=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(at);
// The Dailies of that week by level, and only the championships that race on that day.
export function racesOfDay(data,date){
  const week=(data?.weeks||[]).find(item=>item.weekStart<=date&&date<addDays(item.weekStart,7));
  const daily=Object.fromEntries(LEVELS.map(([rank,level])=>[rank,(week?.daily?.[rank]?.races||[]).map((race,index)=>{
    const name=translateRaceName(race.name||race.title),circuit=trackTitle(race);
    return {key:`${rank}:${index}`,name,text:circuit,join:{kind:'daily',label:`Daily ${level} · ${name}`,race:name,circuit,circuitId:race.circuit||'',category:(race.categories||[]).join(', '),rank}};
  })]));
  const championships=(data?.season?.soloChampionships||[]).flatMap((series,index)=>(series.rounds||[]).flatMap(round=>{
    const starts=championshipStarts(series,round,true).filter(at=>parisDate(at)===date);
    if(!starts.length)return [];
    const circuit=round.circuit?circuitLabel(round.circuit,'lmu'):shortTrack(round);
    return [{key:`championship:${index}`,name:series.name,text:`${circuit} · ${starts.map(timeAt).join(', ')}`,starts,
      join:{kind:'championship',label:`${series.name} · Manche ${round.weekNumber||''}`.trim(),race:series.name,circuit,circuitId:round.circuit||'',category:(series.categories||[]).join(', '),rank:rankFromRequirement(series.requirement,'platinum')}}];
  }));
  return {daily,championships};
}
let races={daily:{},championships:[]};
const generic=rank=>({kind:'daily',label:`Daily ${LEVELS.find(([key])=>key===rank)[1]}`,rank});
function chosenJoin(form){
  const kind=form.elements.soloKind.value;
  if(!kind)return null;
  if(kind.startsWith('championship:'))return races.championships.find(race=>race.key===kind)?.join||JSON.parse(form.dataset.join||'null');
  const key=form.elements.soloRace?.value;
  return (races.daily[kind]||[]).find(race=>race.key===key)?.join||(key==='kept'?JSON.parse(form.dataset.join):generic(kind));
}
export async function renderPlanSolo(event=null,date=event?.departures[0].date){
  const body=formSheet(null,`LMU Solo · ${longDay(date)}`,'planning');
  state.editingEvent=event;notifyRender();
  races=racesOfDay(await api('/api/lmu/weekly-solo').catch(()=>null),date);
  if(!body.isConnected)return;
  const join=event?.details.join,last=drafts().filter(item=>item.details?.join&&item!==event).at(-1)?.details,details=event?.details||{streamTime:last?.streamTime||'20:30',streamEnd:last?.streamEnd||'22:30'};
  const current=join&&(join.kind==='daily'?join.rank:races.championships.find(race=>race.join.label===join.label)?.key||'championship:kept');
  const option=(value,title,text,css='')=>`<label class="plan-row plan-tick${css}"><input type="radio" name="soloKind" value="${esc(value)}" ${value===current?'checked':''}><span><strong>${esc(title)}</strong><small>${esc(text)}</small></span></label>`;
  const kept=current==='championship:kept'?[{key:current,name:join.race||join.label,text:join.circuit||''}]:[];
  body.innerHTML=`<form class="form-panel event-creation plan-sheet plan-event" data-kind="plan-solo" data-date="${esc(date)}" data-join="${esc(JSON.stringify(join||null))}" novalidate><p class="plan-error" role="alert" data-plan-error hidden></p>
    <div class="plan-preview event-agenda tdz-agenda" data-plan-preview inert></div>
    <p class="form-label">Un Daily</p><div class="plan-types is-levels">${LEVELS.map(([rank,label])=>`<label class="sim-option is-${rank}"><input type="radio" name="soloKind" value="${rank}" ${current===rank?'checked':''}><span>${label}</span></label>`).join('')}</div>
    <div class="plan-rows" data-plan-races></div>
    ${races.championships.length||kept.length?`<p class="form-label">Un championnat ce jour-là</p><div class="plan-rows">${[...races.championships,...kept].map(race=>option(race.key,race.name,race.text)).join('')}</div>`:''}
    <div class="solo-form-row">${timeInput('streamStart','Début du stream',details.streamTime)}${timeInput('streamEnd','Fin du stream',details.streamEnd)}</div>
    <p class="creation-help">Les pilotes de ta commu pourront s’inscrire pour rouler avec toi.</p>${planActions(event)}</form>`;
  const form=body.querySelector('form');
  form.addEventListener('change',change=>{if(change.target.name==='soloKind')drawRaces(form);sync(form);});
  drawRaces(form);sync(form);
}
// The races of the chosen level; none has to be chosen (he may decide on stream).
function drawRaces(form){
  const rank=form.elements.soloKind.value,list=races.daily[rank],join=JSON.parse(form.dataset.join||'null'),box=form.querySelector('[data-plan-races]');
  if(!list){box.innerHTML='';return;}
  const saved=join?.kind==='daily'&&join.rank===rank?list.find(race=>race.join.label===join.label)?.key||(join.race?'kept':''):null;
  const rows=[...list,...(saved==='kept'?[{key:'kept',name:join.race,text:join.circuit||''}]:[]),{key:'',name:'On verra en stream',text:list.length?'':'Les Daily de cette semaine ne sont pas encore annoncés'}];
  const checked=saved??rows[0].key;
  box.innerHTML=rows.map(race=>`<label class="plan-row plan-tick"><input type="radio" name="soloRace" value="${esc(race.key)}" ${race.key===checked?'checked':''}><span><strong>${esc(race.name)}</strong>${race.text?`<small>${esc(race.text)}</small>`:''}</span></label>`).join('');
}
function formEvent(form){
  const join=chosenJoin(form),start=form.elements.streamStart.value,end=form.elements.streamEnd.value,kept=state.editingEvent?.details||{};
  return {name:join.label,format:'solo',sim:'stream',access:'open',rounds:[{circuit:'',durationMinutes:60,categories:[]}],categories:[],
    details:{streamTime:start,streamEnd:end,isRace:false,activity:'Le Mans Ultimate',streamerName:kept.streamerName||state.user?.name?.slice(0,60)||'',streamUrl:kept.streamUrl||state.communityStreamUrl||'',join},
    departures:[{date:form.dataset.date,time:start,tbd:false}]};
}
function sync(form){
  const box=form.querySelector('[data-plan-preview]');
  if(!chosenJoin(form)){box.innerHTML='';box.hidden=true;return;}
  const data=formEvent(form),event={...data,id:'preview',durationMinutes:60,departures:data.departures.map(departure=>({...departure,id:'preview',startsAt:parisStart(departure.date,departure.time),availability:[],crews:[]}))};
  const [item]=[...calendarDayItems([event]).values()].flat();
  box.hidden=false;box.innerHTML=block({...item,kind:kindOf(event),pending:false},Date.now());
}
export async function submitPlanSolo(form){
  if(!chosenJoin(form))return planError(form,'Choisis un Daily ou un championnat.');
  if(endBefore(form.elements.streamStart.value,form.elements.streamEnd.value))return planError(form,'La fin du stream doit être après son début.');
  try{await saveEvent(formEvent(form),'Stream modifié.');}catch(error){planError(form,error.message);}
}
