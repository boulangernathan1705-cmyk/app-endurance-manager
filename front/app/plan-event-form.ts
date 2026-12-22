// An event of the community on one page (Nathan 2026-12-21): its real card on top, the simulator, circuit and categories
// to choose; the rest is filled like the last event of the same type and folded. Published, it changes on the same page.
import type {RaceEvent, Row} from '../types.ts';
import {formSheet} from './event-form-shell.ts';
import {departureFields} from './event-departure-fields.ts';
import {state,esc,notifyRender} from './core.ts';
import {accessType,formData,roundField,simChoice,syncEventForm,trainingEnd} from './solo-form.ts';
import {fold,setClock,streamChoice,timeInput,typeField} from './solo-form-fields.ts';
import {streamerFields} from './grindfest.ts';
import {renderRallyEventForm} from './rally-form.ts';
import {previewBox,showPreview} from './plan-preview.ts';
import {lastLike,saveEvent} from './plan-data.ts';
import {longDay} from './plan-page.ts';
import {planActions,planError} from './plan-sheets.ts';
import {myChannel,ownChannel,streamerField,streamerIn} from './plan-streamer.ts';
import {roundExtras} from './solo.ts';
import {timeLabel} from '../dates.ts';
import {EVENT_SIMS,SIMS,isTrainingType,simForEvent} from '../../shared/catalog.ts';
import {durationLabel} from '../../shared/duration.ts';
import {streamSpan} from '../../shared/stream.ts';
import {streamIcon} from './stream-mark.ts';

const shortSim=(id: string)=>SIMS.find(item=>item.id===id)?.short||'';
// A new event of this type: the last one's settings, its circuit and categories left to choose.
function startingEvent(type: string,sim: string,date: string): {like: string; event: Row}{
  const last=lastLike(type,sim),training=isTrainingType(type),mine=myChannel();
  // His last hours for this type, else his usual ones.
  const hours=last?.mine||training?{}:mine.streamTime?{streamTime:mine.streamTime,streamEnd:mine.streamEnd}:state.eventTdz?{streamTime:'20:00',streamEnd:'23:30'}:{};
  const rounds=(last?.rounds?.length?last.rounds:[{durationMinutes:120}]).map((round: Row)=>({...round,circuit:'',categories:[],category:'',car:''}));
  return {like:last?`${type||'event'} ${shortSim(sim)}`:'',event:{name:last?.name||[type||'EVENT',shortSim(sim)].join(' '),format:'solo',sim,access:last?.access||(type==='SAFE'?'safe':'open'),rounds,
    details:{type,...last?.details,...hours},departures:[{date,time:last?.time||(training?'20:00':'21:00')}]}};
}
export function renderPlanEvent(event: RaceEvent | null=null,{date='',type='',sim='lmu',focusPassword=false}={}){
  const fresh=event?null:startingEvent(type,sim,date),shown: Row=event||fresh!.event,details=shown.details||{},departure=shown.departures[0],chosenSim=event?simForEvent(event):sim;
  if(!event&&sim==='acrally')return renderRallyEventForm(null,{name:shown.name,type,access:shown.access,departure});
  const kind=details.type||'';
  const start=departureFields({id:departure.id,date:departure.date,time:departure.time}).replace(/<button[^>]*data-action="remove-departure"[^>]*>.*?<\/button>/,'');
  const stream=state.eventTdz?streamChoice(details,true)
    :`<div class="solo-form-row"><label class="form-label">Début du stream <small>(facultatif)</small><input name="eventStreamTime" type="time" value="${esc(details.streamTime||'')}"></label><label class="form-label">Fin du stream <small>(facultatif)</small><input name="eventStreamEnd" type="time" value="${esc(details.streamEnd||'')}"></label></div>`;
  const access=accessType(kind)||!state.eventTdz?'hidden':'';
  const body=formSheet(event?.draft?null:event,`${kind||'Event'} · ${longDay(departure.date)}`,'planning');
  state.editingEvent=event;
  body.innerHTML=`<form class="form-panel event-creation solo-event-form plan-sheet plan-event" data-kind="solo-event" data-type="${esc(kind)}" novalidate><p class="plan-error" role="alert" data-plan-error hidden></p>
    ${previewBox()}
    ${event?'':`<input type="hidden" name="eventType" value="${esc(kind)}">`}
    <fieldset class="sim-options"><legend class="form-label">Jeu</legend><div class="sim-option-row">${EVENT_SIMS.map(item=>simChoice(item,chosenSim)).join('')}</div></fieldset>
    <div class="solo-rounds" data-rounds>${(shown.rounds?.length?shown.rounds:[{circuit:shown.circuit,durationMinutes:shown.durationMinutes}]).map((round: Row,_: unknown,list: any[])=>roundField(chosenSim,round.capacity||list.length>1?round:{...round,capacity:event?.capacity})).join('')}</div>
    <button type="button" class="link-button plan-more" data-add-round>＋ Une 2e course</button>
    ${fresh?.like?`<p class="plan-same">Déjà rempli comme ton dernier ${esc(fresh.like)}</p>`:''}
    <div class="plan-folds">${fold('start',`<div class="solo-form-start">${start}${timeInput('eventEnd','Fin (Paris)',trainingEnd(kind,departure.time,shown.rounds?.[0]?.durationMinutes))}</div>`)}
    ${fold('stream',stream+streamerField(event))}
    ${fold('more',`<label class="form-label">Nom<input name="eventName" maxlength="100" value="${esc(shown.name)}" required></label>${event?typeField(kind):''}
      <label class="form-label">Mot de passe du serveur <small>(facultatif)</small><input name="eventPassword" maxlength="30" value="${esc(details.password||'')}" autocomplete="off"></label><div data-gridfest-password-tools hidden><p class="creation-help">30 caractères maximum, sans espace. Envoyé par MP Discord aux pilotes confirmés.</p></div>
      <fieldset class="solo-access" ${access}><legend class="form-label">Accès</legend><div class="sim-option-row">${['open','safe'].map(value=>`<label class="sim-option access-${value}"><input type="radio" name="eventAccess" value="${value}" ${shown.access===value?'checked':''}><span>${value.toUpperCase()}</span></label>`).join('')}</div></fieldset>
      <label class="form-label">Info <small>(facultatif)</small><input name="eventNote" maxlength="120" value="${esc(details.note||'')}" placeholder="Special event, BoP…"></label>${streamerFields(details)}`)}</div>
    ${planActions(event)}</form>`;
  const form=body.querySelector('form');
  form.addEventListener('plan:sync',()=>sync(form));
  // Another simulator: its last event of the same type (a prepared event keeps what it has).
  form.addEventListener('change',(change: Row)=>{
    if(change.target.name==='eventSim'&&!event)return renderPlanEvent(null,{date:form.querySelector('[name="date"]').value,type:kind,sim:change.target.value});
    // AC Rally asks for a lobby and its stages: its own form, with what is already said.
    if(change.target.name==='eventSim'&&change.target.value==='acrally'){const data=eventData(form);return renderRallyEventForm(event,{name:data.name,type:data.details.type,access:data.access,departure:data.departures[0]});}
    // Another streamer: his usual hours.
    if(change.target.name==='streamerId'){const channel=streamerIn(form);if(channel?.streamTime)for(const [name,time] of [['eventStreamTime',channel.streamTime],['eventStreamEnd',channel.streamEnd]])if(time)setTime(form.elements[name],time);}
    // The form's own handlers (solo-form.mjs) listen on the document, after this one.
    setTimeout(()=>{if(form.isConnected)sync(form);});
  });
  form.addEventListener('input',()=>sync(form));
  syncEventForm(form);sync(form);notifyRender();
  if(focusPassword){folded(form,'more').open=true;requestAnimationFrame(()=>form.elements.eventPassword.focus());}
}
const folded=(form: HTMLFormElement,name: string)=>form.querySelector(`[data-plan-fold="${name}"]`);
const setTime=(field: Row,time: string)=>{if(field.closest('[data-clock]'))setClock(field,time);else field.value=time;};
// The fields, and the channel of who streams it when it is not the community's.
function eventData(form: HTMLFormElement){const data=formData(form);if(data.details.streamTime)Object.assign(data.details,ownChannel(form));return data;}
const say=(box: HTMLElement,title: string,text='')=>{box.querySelector('summary strong').textContent=title;box.querySelector('summary small').textContent=text;};
// Each folded line says what it holds; the card on top follows.
function sync(form: HTMLFormElement){
  const data=eventData(form),{details}=data,[departure]=data.departures,training=isTrainingType(details.type),folds=(name: string)=>folded(form,name);
  form.querySelectorAll('[name="roundCircuit"]').forEach((field: Row)=>{field.required=false;});
  form.querySelector('.solo-round-title').hidden=data.rounds.length<2;
  form.querySelector('[data-add-round]').textContent=`＋ Une ${data.rounds.length+1}e course`;
  form.querySelectorAll('[data-plan-fold="round"]').forEach((box: HTMLElement,index: number)=>{
    const round=data.rounds[index];if(!round)return;
    say(box,[`Course ${durationLabel(round.durationMinutes)}`,round.practice&&`essais ${round.practice} min`,round.qualifying&&`qualifs ${round.qualifying} min`].filter(Boolean).join(' · '),[roundExtras(round),round.capacity&&`${round.capacity} places`].filter(Boolean).join(' · '));
  });
  say(folds('start'),training?`De ${timeLabel(departure.time)} à ${timeLabel(form.elements.eventEnd.value)}`:`Départ ${timeLabel(departure.time)}`,departure.date?longDay(departure.date):'');
  say(folds('stream'),details.streamTime?`Stream ${streamSpan(details.streamTime,details.streamEnd)}`:'Sans stream',form.elements.streamerId?`Avec ${form.elements.streamerId.selectedOptions[0].text}`:'');
  if(details.streamTime)folds('stream').querySelector('summary strong').insertAdjacentHTML('afterbegin',streamIcon(details.streamUrl||state.communityStreamUrl));
  say(folds('more'),data.name||'Nom à indiquer',[details.password?'Avec mot de passe':'',details.note].filter(Boolean).join(' · ')||'Mot de passe, info');
  showPreview(form,data);
}
export async function submitPlanEvent(form: HTMLFormElement){
  planError(form,'');
  const wrong=[...form.querySelectorAll('input,select')].find(field=>!field.checkValidity());
  if(wrong){
    for(let box=wrong.closest('details');box;box=box.parentElement.closest('details'))box.open=true;
    const label=wrong.closest('.form-label')?.querySelector('span')?.textContent||wrong.closest('.form-label')?.firstChild?.textContent?.trim()||wrong.closest('fieldset')?.querySelector('legend')?.textContent||'';
    return planError(form,wrong.validity.customError?wrong.validationMessage:`À corriger : ${label||'un champ'}.`);
  }
  try{await saveEvent(eventData(form),'Événement modifié.',form.elements.streamerId?.value);}catch(error){planError(form,error.message);}
}
