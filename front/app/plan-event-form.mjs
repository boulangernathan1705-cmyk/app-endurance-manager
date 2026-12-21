// An event of the community prepared on one page (Nathan 2026-12-21): its real card on top, the simulator, circuit and
// categories to choose; the rest is filled like the last event of the same type and folded.
import {formSheet} from './event-form-shell.mjs';
import {departureFields,parisStart} from './event-departure-fields.mjs';
import {state,esc,notifyRender} from './core.mjs';
import {accessType,formData,roundField,simChoice,syncEventForm,trainingEnd} from './solo-form.mjs';
import {fold,streamChoice,timeInput} from './solo-form-fields.mjs';
import {streamerFields} from './grindfest.mjs';
import {renderRallyEventForm} from './rally-form.mjs';
import {block,kindOf} from './week-view.mjs';
import {lastLike,saveEvent} from './plan-data.mjs';
import {longDay} from './plan-page.mjs';
import {planActions,planError} from './plan-sheets.mjs';
import {roundExtras} from './solo.mjs';
import {calendarDayItems} from '../week-days.mjs';
import {timeLabel} from '../dates.mjs';
import {EVENT_SIMS,SIMS,isTrainingType} from '../../shared/catalog.mjs';
import {durationLabel} from '../../shared/duration.mjs';
import {streamSpan} from '../../shared/stream.mjs';

const shortSim=id=>SIMS.find(item=>item.id===id)?.short||'';
// A new event of this type: the last one's settings, its circuit and categories left to choose.
function startingEvent(type,sim,date){
  const last=lastLike(type,sim),training=isTrainingType(type);
  const rounds=(last?.rounds?.length?last.rounds:[{durationMinutes:120}]).map(round=>({...round,circuit:'',categories:[],category:'',car:''}));
  return {like:last?`${type||'event'} ${shortSim(sim)}`:'',event:{name:last?.name||[type||'EVENT',shortSim(sim)].join(' '),format:'solo',sim,access:last?.access||(type==='SAFE'?'safe':'open'),rounds,
    details:last?.details||{type,...(state.eventTdz&&!training?{streamTime:'20:00',streamEnd:'23:30'}:{})},departures:[{date,time:last?.time||(training?'20:00':'21:00')}]}};
}
export function renderPlanEvent(event=null,{date='',type='',sim='lmu'}={}){
  const fresh=event?null:startingEvent(type,sim,date),shown=event||fresh.event,details=shown.details||{},departure=shown.departures[0];
  if(!event&&sim==='acrally')return renderRallyEventForm(null,{name:shown.name,type,access:shown.access,departure});
  const kind=details.type||'';
  const start=departureFields({date:departure.date,time:departure.time}).replace(/<button[^>]*data-action="remove-departure"[^>]*>.*?<\/button>/,'');
  const stream=state.eventTdz?streamChoice(details,true)
    :`<div class="solo-form-row"><label class="form-label">Début du stream <small>(facultatif)</small><input name="eventStreamTime" type="time" value="${esc(details.streamTime||'')}"></label><label class="form-label">Fin du stream <small>(facultatif)</small><input name="eventStreamEnd" type="time" value="${esc(details.streamEnd||'')}"></label></div>`;
  const access=accessType(kind)||!state.eventTdz?'hidden':'';
  const body=formSheet(null,`${kind||'Event'} · ${longDay(departure.date)}`,'planning');
  state.editingEvent=event;
  body.innerHTML=`<form class="form-panel event-creation solo-event-form plan-sheet plan-event" data-kind="solo-event" data-type="${esc(kind)}" novalidate><p class="plan-error" role="alert" data-plan-error hidden></p>
    <div class="plan-preview event-agenda tdz-agenda" data-plan-preview inert></div>
    <input type="hidden" name="eventType" value="${esc(kind)}">
    <fieldset class="sim-options"><legend class="form-label">Jeu</legend><div class="sim-option-row">${EVENT_SIMS.filter(item=>!event||item.id!=='acrally').map(item=>simChoice(item,shown.sim)).join('')}</div></fieldset>
    <div class="solo-rounds" data-rounds>${shown.rounds.map(round=>roundField(shown.sim,round.capacity||shown.rounds.length>1?round:{...round,capacity:event?.capacity},true)).join('')}</div>
    <button type="button" class="link-button plan-more" data-add-round>＋ Une 2e course</button>
    ${fresh?.like?`<p class="plan-same">Déjà rempli comme ton dernier ${esc(fresh.like)}</p>`:''}
    <div class="plan-folds">${fold('start',`<div class="solo-form-start">${start}${timeInput('eventEnd','Fin (Paris)',trainingEnd(kind,departure.time,shown.rounds[0]?.durationMinutes))}</div>`)}
    ${fold('stream',stream)}
    ${fold('more',`<label class="form-label">Nom<input name="eventName" maxlength="100" value="${esc(shown.name)}" required></label>
      <label class="form-label">Mot de passe du serveur <small>(facultatif)</small><input name="eventPassword" maxlength="30" value="${esc(details.password||'')}" autocomplete="off"></label><div data-gridfest-password-tools hidden></div>
      <fieldset class="solo-access" ${access}><legend class="form-label">Accès</legend><div class="sim-option-row">${['open','safe'].map(value=>`<label class="sim-option access-${value}"><input type="radio" name="eventAccess" value="${value}" ${shown.access===value?'checked':''}><span>${value.toUpperCase()}</span></label>`).join('')}</div></fieldset>
      <label class="form-label">Info <small>(facultatif)</small><input name="eventNote" maxlength="120" value="${esc(details.note||'')}" placeholder="Special event, BoP…"></label>${streamerFields(details)}`)}</div>
    ${planActions(event)}</form>`;
  const form=body.querySelector('form');
  form.addEventListener('plan:sync',()=>sync(form));
  // Another simulator: its last event of the same type (a prepared event keeps what it has).
  form.addEventListener('change',change=>{
    if(change.target.name==='eventSim'&&!event)return renderPlanEvent(null,{date:form.querySelector('[name="date"]').value,type:kind,sim:change.target.value});
    // The form's own handlers (solo-form.mjs) listen on the document, after this one.
    setTimeout(()=>{if(form.isConnected)sync(form);});
  });
  form.addEventListener('input',()=>sync(form));
  syncEventForm(form);sync(form);notifyRender();
}
const say=(box,title,text='')=>{box.querySelector('summary strong').textContent=title;box.querySelector('summary small').textContent=text;};
// Each folded line says what it holds; the card on top follows.
function sync(form){
  const data=formData(form),{details}=data,[departure]=data.departures,training=isTrainingType(details.type),folds=name=>form.querySelector(`[data-plan-fold="${name}"]`);
  form.querySelectorAll('[name="roundCircuit"]').forEach(field=>{field.required=false;});
  form.querySelector('.solo-round-title').hidden=data.rounds.length<2;
  form.querySelector('[data-add-round]').textContent=`＋ Une ${data.rounds.length+1}e course`;
  form.querySelectorAll('[data-plan-fold="round"]').forEach((box,index)=>{
    const round=data.rounds[index];if(!round)return;
    say(box,[`Course ${durationLabel(round.durationMinutes)}`,round.practice&&`essais ${round.practice} min`,round.qualifying&&`qualifs ${round.qualifying} min`].filter(Boolean).join(' · '),[roundExtras(round),round.capacity&&`${round.capacity} places`].filter(Boolean).join(' · '));
  });
  say(folds('start'),training?`De ${timeLabel(departure.time)} à ${timeLabel(form.elements.eventEnd.value)}`:`Départ ${timeLabel(departure.time)}`,departure.date?longDay(departure.date):'');
  say(folds('stream'),details.streamTime?`📺 Stream ${streamSpan(details.streamTime,details.streamEnd)}`:'Sans stream');
  say(folds('more'),data.name||'Nom à indiquer',[details.password?'Avec mot de passe':'',details.note].filter(Boolean).join(' · ')||'Mot de passe, info');
  if(departure.date&&departure.time)form.querySelector('[data-plan-preview]').innerHTML=previewCard(data);
}
function previewCard(data){
  const minutes=data.rounds.reduce((sum,round)=>sum+(round.practice||0)+(round.qualifying||0)+(round.durationMinutes||0),0);
  const event={...data,id:'preview',circuit:data.rounds[0].circuit,durationMinutes:minutes,categories:[...new Set(data.rounds.flatMap(round=>round.categories))],
    departures:data.departures.map(departure=>({...departure,id:'preview',startsAt:parisStart(departure.date,departure.time),availability:[],crews:[]}))};
  const [item]=[...calendarDayItems([event]).values()].flat();
  return item?block({...item,kind:kindOf(event),pending:false},Date.now()):'';
}
export async function submitPlanEvent(form){
  planError(form,'');
  const wrong=[...form.querySelectorAll('input,select')].find(field=>!field.checkValidity());
  if(wrong){
    for(let box=wrong.closest('details');box;box=box.parentElement.closest('details'))box.open=true;
    const label=wrong.closest('.form-label')?.querySelector('span')?.textContent||wrong.closest('.form-label')?.firstChild?.textContent?.trim()||'';
    return planError(form,wrong.validity.customError?wrong.validationMessage:`À corriger : ${label||'un champ'}.`);
  }
  try{await saveEvent(formData(form),'Événement modifié.');}catch(error){planError(form,error.message);}
}
