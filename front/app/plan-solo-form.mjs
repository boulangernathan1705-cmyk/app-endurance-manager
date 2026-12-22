// « LMU Solo ensemble » (Nathan 2026-12-21): a Daily or a championship race of LMU that the streamer races with his
// community. It becomes a card of the calendar that the pilots enter (a stream with details.join, shared/stream.mjs).
import {formSheet} from './event-form-shell.mjs';
import {state,esc,api,circuitLabel,notifyRender} from './core.mjs';
import {addMinutes,endBefore,setClock,timeInput} from './solo-form-fields.mjs';
import {previewBox,showPreview} from './plan-preview.mjs';
import {championshipStarts,rankFromRequirement,sessionMinutes,shortTrack,trackTitle,translateRaceName} from './lmu-weekly-solo.mjs';
import {drafts,saveEvent} from './plan-data.mjs';
import {longDay} from './plan-page.mjs';
import {planActions,planError} from './plan-sheets.mjs';
import {timeAt,timeLabel} from '../dates.mjs';
import {addDays} from '../../shared/start-times.mjs';

const LEVELS=[['bronze','Bronze'],['silver','Argent'],['gold','Or']];
const parisDate=at=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(at);
const parisClock=at=>new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Paris',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(at);
// Practice, qualifying and race of a round, to say when its stream ends.
const sessionLength=(series,round)=>{const {practice,quali}=sessionMinutes(series);return (Number(practice)||0)+(Number(quali)||0)+(Number(round.durationMinutes||series.durationMinutes)||60);};
// The Dailies of that week by level, and only the championships that race on that day.
export function racesOfDay(data,date){
  const week=(data?.weeks||[]).find(item=>item.weekStart<=date&&date<addDays(item.weekStart,7));
  const daily=Object.fromEntries(LEVELS.map(([rank,level])=>[rank,(week?.daily?.[rank]?.races||[]).map((race,index)=>{
    const name=translateRaceName(race.name||race.title),circuit=trackTitle(race);
    return {key:`${rank}:${index}`,name,text:circuit,join:{kind:'daily',label:`Daily ${level} · ${name}`,race:name,circuit,circuitId:race.circuit||'',category:(race.categories||[]).join(', '),rank}};
  })]));
  const championships=(data?.season?.soloChampionships||[]).flatMap((series,index)=>(series.rounds||[]).flatMap(round=>{
    const starts=championshipStarts(series,round,true).filter(at=>parisDate(at)===date&&at>Date.now());
    if(!starts.length)return [];
    const circuit=round.circuit?circuitLabel(round.circuit,'lmu'):shortTrack(round);
    return [{key:`championship:${index}`,name:series.name,text:`${circuit} · ${starts.map(timeAt).join(', ')}`,starts:starts.map(parisClock),minutes:sessionLength(series,round),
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
  const kept=current==='championship:kept'?[{key:current,name:join.race||join.label,text:join.circuit||'',starts:[]}]:[];
  body.innerHTML=`<form class="form-panel event-creation plan-sheet plan-event" data-kind="plan-solo" data-date="${esc(date)}" data-join="${esc(JSON.stringify(join||null))}" data-start="${esc(join?.kind==='championship'?details.raceTime||'':'')}" novalidate><p class="plan-error" role="alert" data-plan-error hidden></p>
    ${previewBox()}
    <p class="form-label">Un Daily</p><div class="plan-types is-levels">${LEVELS.map(([rank,label])=>`<label class="sim-option is-${rank}"><input type="radio" name="soloKind" value="${rank}" ${current===rank?'checked':''}><span>${label}</span></label>`).join('')}</div>
    <div class="plan-rows" data-plan-races></div>
    ${races.championships.length||kept.length?`<p class="form-label">Un championnat ce jour-là</p><div class="plan-rows">${[...races.championships,...kept].map(race=>option(race.key,race.name,race.text)).join('')}</div><div data-plan-starts></div>`:''}
    <div class="solo-form-row">${timeInput('streamStart','Début du stream',details.streamTime)}${timeInput('streamEnd','Fin du stream',details.streamEnd)}</div>
    <p class="creation-help">Les pilotes de ta commu pourront s’inscrire pour rouler avec toi.</p>${planActions(event)}</form>`;
  const form=body.querySelector('form');
  form.addEventListener('change',change=>{planError(form,'');if(change.target.name==='soloKind'){drawRaces(form);drawStarts(form);}if(change.target.name==='soloStart')streamAround(form);sync(form);});
  drawRaces(form);drawStarts(form);sync(form);
}
// A championship races at fixed times, with few attempts: he says which start he takes (Nathan 2026-12-22).
function drawStarts(form){
  const box=form.querySelector('[data-plan-starts]'),kind=form.elements.soloKind.value;if(!box)return;
  if(!kind.startsWith('championship:')){box.innerHTML='';return;}
  const race=races.championships.find(item=>item.key===kind),saved=!race||race.join.label===JSON.parse(form.dataset.join||'null')?.label?form.dataset.start:'';
  const starts=[...new Set([...(race?.starts||[]),saved].filter(Boolean))].sort(),chosen=saved||(starts.length===1?starts[0]:'');
  box.innerHTML=starts.length?`<fieldset class="sim-options"><legend class="form-label">Ton départ</legend><div class="sim-option-row">${starts.map(time=>`<label class="sim-option"><input type="radio" name="soloStart" value="${time}" ${time===chosen?'checked':''}><span>${timeLabel(time)}</span></label>`).join('')}</div></fieldset>`:'';
  if(chosen&&!saved)streamAround(form);
}
// The stream starts 30 minutes before that start and ends with the race, to change if needed.
function streamAround(form){
  const time=form.elements.soloStart.value,race=races.championships.find(item=>item.key===form.elements.soloKind.value);
  setClock(form.elements.streamStart,time<'00:30'?time:addMinutes(time,-30));
  if(race)setClock(form.elements.streamEnd,addMinutes(time,Math.ceil(race.minutes/15)*15));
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
  const join=chosenJoin(form),start=form.elements.streamStart.value,end=form.elements.streamEnd.value,kept=state.editingEvent?.details||{},raceTime=join.kind==='championship'?form.elements.soloStart?.value||'':'';
  return {name:join.label,format:'solo',sim:'stream',access:'open',rounds:[{circuit:'',durationMinutes:60,categories:[]}],categories:[],
    details:{streamTime:start,streamEnd:end,isRace:Boolean(raceTime),raceTime,activity:'Le Mans Ultimate',streamerName:kept.streamerName||state.user?.name?.slice(0,60)||'',streamUrl:kept.streamUrl||state.communityStreamUrl||'',join},
    departures:[{date:form.dataset.date,time:[start,raceTime].filter(Boolean).sort()[0],tbd:false}]};
}
function sync(form){
  const box=form.querySelector('[data-plan-preview]');
  if(!chosenJoin(form)){box.innerHTML='';box.hidden=true;return;}
  showPreview(form,formEvent(form));
}
export async function submitPlanSolo(form){
  if(!chosenJoin(form))return planError(form,'Choisis un Daily ou un championnat.');
  if(form.elements.soloStart&&!form.elements.soloStart.value)return planError(form,'Choisis ton départ.');
  if(endBefore(form.elements.streamStart.value,form.elements.streamEnd.value))return planError(form,'La fin du stream doit être après son début.');
  try{await saveEvent(formEvent(form),'Stream modifié.');}catch(error){planError(form,error.message);}
}
