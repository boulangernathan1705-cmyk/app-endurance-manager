// The windows of the « Planning » page: « ＋ » on a day, « Publier », and what the forms of its events share.
import {formSheet} from './event-form-shell.mjs';
import {parisStart,parisToday} from './event-departure-fields.mjs';
import {app,state,activeGame,esc,api,can,foreignSite,load,notifyRender,showError} from './core.mjs';
import {otherEndurances} from './week-view.mjs';
import {isSolo} from './solo.mjs';
import {timeAt} from '../dates.mjs';
import {timeInput} from './solo-form-fields.mjs';
import {draftById} from './plan-data.mjs';
import {dateOf,dayMonth,firstStart,longDay,mondayOf,month,openPlanning,parisDate,plural,renderPlanning,shiftMonth,upcoming} from './plan-page.mjs';
import {addDays} from '../../shared/start-times.mjs';

// « ＋ »: one question.
export function renderPlanNew(date){
  const row=(kind,title,text)=>`<button type="button" class="plan-row" data-plan-kind="${kind}"><span><strong>${title}</strong><small>${text}</small></span><i aria-hidden="true">›</i></button>`;
  if(!state.soloRaces)return renderPlanEndurance(date);
  const types=state.eventTdz?state.eventTypes:[],races=[...new Set(endurancesOf(date).map(({event})=>event.name))];
  formSheet(null,longDay(date),'planning').innerHTML=`<div class="form-panel event-creation plan-sheet" data-plan-date="${date}"><p class="form-label">Tu fais quoi avec ta commu ?</p>
    ${types.length?`<div class="plan-types">${types.map(type=>`<button type="button" class="plan-type" data-plan-kind="event" data-type="${esc(type)}">${esc(type)}</button>`).join('')}</div>`:''}
    <div class="plan-rows">${types.length?'':row('event','Event','Une soirée de course, une inscription par pilote')}${row('endurance','Endurance',races.length?`Streamer ${esc(races.length>1?`une des ${races.length} du jour`:races[0])}, ou créer la vôtre`:'Une endurance à vous, avec équipages')}${state.lmuWeeklySolo||state.manager?row('lmu-solo','LMU Solo ensemble','Un Daily ou un championnat du jour'):''}${row('stream','Stream sans course','Anniversaire, Téléthon, discussion…')}</div></div>`;
  notifyRender();
}
// The endurances of a day that can still be entered, both simulators, one row per start.
function endurancesOf(date){
  // Those of the other simulator may still be loading: the open window is drawn again with them.
  const races=[...state.events,...otherEndurances(()=>{if(app.querySelector(`[data-plan-endurance][data-plan-date="${date}"]`))renderPlanEndurance(date);})];
  return [...new Map(races.map(event=>[event.id,event])).values()].filter(event=>!isSolo(event)&&!event.schedulePending&&!foreignSite(event))
    .flatMap(event=>(event.departures||[]).filter(start=>!start.tbd&&start.startsAt>Date.now()&&parisDate(start.startsAt)===date).map(departure=>({event,departure})))
    .sort((a,b)=>a.departure.startsAt-b.departure.startsAt);
}
// He streams one of them (his entry opens, the stream ticked), or creates one of the community. It is created in its
// simulator's space, where its circuits and categories are.
function renderPlanEndurance(date){
  const races=endurancesOf(date),entered=start=>(start.availability||[]).some(reg=>reg.mine&&reg.status!=='unavailable');
  const row=({event,departure})=>`<button type="button" class="plan-row" data-plan-stream="${esc(event.id)}:${esc(departure.id)}"><span><strong>${esc(event.name)}</strong><small>${[SIM_SHORT[event.otherGame||activeGame],departure.hideClock?'horaire à définir':`départ ${timeAt(departure.startsAt)}`,entered(departure)&&'tu es inscrit'].filter(Boolean).join(' · ')}</small></span><i aria-hidden="true">›</i></button>`;
  formSheet(null,`Endurance · ${longDay(date)}`,'planning').innerHTML=`<div class="form-panel event-creation plan-sheet" data-plan-endurance data-plan-date="${date}">
    ${races.length?`<p class="form-label">Streamer une endurance du jour</p><div class="plan-rows">${races.map(row).join('')}</div><p class="creation-help">Ton inscription s’ouvre, stream déjà coché.</p>`:''}
    <p class="form-label">${races.length?'Ou créer la vôtre':'Sur quel jeu ?'}</p>
    <div class="plan-types"><button type="button" class="plan-type" data-plan-kind="lmu">LMU</button><button type="button" class="plan-type" data-plan-kind="iracing">iRacing</button></div></div>`;
  notifyRender();
}
const SIM_SHORT={lmu:'LMU',iracing:'iRacing'};
function streamEndurance(eventId,departureId){
  const event=otherEndurances().find(item=>item.id===eventId);
  if(event?.otherGame&&event.otherGame!==activeGame){location.href=`/${event.otherGame}/#planning=stream:${eventId}:${departureId}`;return;}
  document.dispatchEvent(new CustomEvent('endurance:stream-entry',{detail:{eventId,departureId}}));
}
async function startKind(kind,date,type=''){
  if(kind==='endurance')return renderPlanEndurance(date);
  if(kind==='lmu'||kind==='iracing'){
    if(kind!==activeGame){location.href=`/${kind}/#planning=endurance:${date}`;return;}
    state.listFormat='endurance';return (await import('./event-form.mjs')).renderEventForm(null,{date});
  }
  if(kind==='lmu-solo')return (await import('./plan-solo-form.mjs')).renderPlanSolo(null,date);
  if(kind==='stream')return (await import('./stream-form.mjs')).renderStreamForm(null,{date});
  return (await import('./plan-event-form.mjs')).renderPlanEvent(null,{date,type});
}
export async function editDraft(id){
  const event=draftById(id);if(!event)throw Error('Cet event n’est plus dans le planning.');
  if(event.otherGame){location.href=`/${event.otherGame}/#planning=${id}`;return;}
  if(event.format!=='solo')return (await import('./event-form.mjs')).renderEventForm(event);
  if(event.details?.join)return (await import('./plan-solo-form.mjs')).renderPlanSolo(event);
  if(event.sim==='stream')return (await import('./stream-form.mjs')).renderStreamForm(event);
  if(event.sim==='acrally')return (await import('./rally-form.mjs')).renderRallyEventForm(event);
  return (await import('./plan-event-form.mjs')).renderPlanEvent(event);
}
// Opened by its address: #planning, or from the other simulator's space #planning=<prepared event>, =endurance:<date> or
// =stream:<endurance>:<start>.
export async function openPlanningRoute(target=''){
  await openPlanning();
  const [kind,date,start]=target.split(':');
  if(kind==='stream'&&start)return streamEndurance(date,start);
  if(kind==='endurance'&&/^\d{4}-\d{2}-\d{2}$/.test(date||''))return startKind(activeGame,date);
  if(target&&draftById(target))return editDraft(target);
}

// « Publier »: what (whole weeks), and when.
const weekKey=event=>dateOf(mondayOf(parisDate(firstStart(event))));
function publishWeeks(){
  const weeks=new Map();
  for(const event of upcoming()){const key=weekKey(event);if(!weeks.has(key))weeks.set(key,[]);weeks.get(key).push(event);}
  return [...weeks].sort(([a],[b])=>a.localeCompare(b));
}
export function renderPlanPublish(){
  const weeks=publishWeeks(),timed=upcoming().map(event=>event.draft.publishAt).filter(Boolean).sort((a,b)=>a-b)[0],tomorrow=addDays(parisToday(),1);
  // The coming Sunday at 18h when nothing was chosen yet.
  const sunday=dateOf(mondayOf(parisToday())+6),date=timed?parisDate(timed):sunday<tomorrow?addDays(sunday,7):sunday;
  const row=([monday,events])=>{
    const ready=events.filter(event=>!event.draft.missing),left=events.length-ready.length,on=ready.length&&(events.some(event=>event.draft.publishAt)||(!timed&&events.some(event=>parisDate(firstStart(event)).startsWith(month()))));
    const text=[ready.length&&`${plural(ready.length,'event')} prêt${ready.length>1?'s':''}`,left&&`${left} à compléter (circuit)`].filter(Boolean).join(' · ');
    return `<label class="plan-row plan-tick"><input type="checkbox" name="planWeek" value="${monday}" ${on?'checked':''} ${ready.length?'':'disabled'}><span><strong>Du ${esc(dayMonth(monday))} au ${esc(dayMonth(addDays(monday,6)))}</strong><small${left?' class="is-warn"':''}>${esc(text)}</small></span></label>`;
  };
  const when=(value,label)=>`<label class="sim-option"><input type="radio" name="planWhen" value="${value}" ${(value==='later')===Boolean(timed)?'checked':''}><span>${label}</span></label>`;
  formSheet(null,'Publier le planning','planning').innerHTML=`<form class="form-panel event-creation plan-sheet" data-kind="plan-publish" novalidate><p class="plan-error" role="alert" data-plan-error hidden></p>
    <p class="form-label">Quoi ?</p><div class="plan-rows">${weeks.map(row).join('')}</div>
    <fieldset class="sim-options"><legend class="form-label">Quand ?</legend><div class="sim-option-row">${when('now','Maintenant')}${when('later','Plus tard')}</div></fieldset>
    <div class="solo-form-row" data-plan-later><label class="form-label">Jour<input name="planDate" type="date" min="${parisToday()}" value="${date}" data-date-picker></label>${timeInput('planTime','Heure (Paris)',timed?timeOf(timed):'18:00')}</div>
    <div class="creation-actions registration-step-nav">${timed?'<button type="button" class="secondary-button registration-back" data-plan-unplan>Ne plus programmer</button>':''}<button type="submit" class="primary-button registration-next" data-plan-send></button></div></form>`;
  syncPublish(app.querySelector('form[data-kind="plan-publish"]'));notifyRender();
}
const timeOf=at=>new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Paris',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(at);
function syncPublish(form){
  const later=form.elements.planWhen.value==='later';
  form.querySelector('[data-plan-later]').hidden=!later;form.querySelector('[data-plan-send]').textContent=later?'Programmer':'Publier';
}
// What is missing is said under the title, not in a window.
export function planError(form,message){const box=form.querySelector('[data-plan-error]');box.textContent=message;box.hidden=!message;if(message)box.scrollIntoView({block:'center'});}
export async function submitPublish(form){
  const chosen=new Set([...form.querySelectorAll('[name="planWeek"]:checked')].map(input=>input.value));
  const ids=upcoming().filter(event=>!event.draft.missing&&chosen.has(weekKey(event))).map(event=>event.id);
  if(!ids.length)return planError(form,'Choisis au moins une semaine.');
  const later=form.elements.planWhen.value==='later',at=later?parisStart(form.elements.planDate.value,form.elements.planTime.value):'now';
  if(later&&!(at>Date.now()))return planError(form,'Choisis un moment à venir.');
  try{
    // A week unticked while it was planned waits again.
    const freed=later?upcoming().filter(event=>event.draft.publishAt&&!ids.includes(event.id)).map(event=>event.id):[];
    await api('/api/planning/publish','POST',{ids,at});
    if(freed.length)await api('/api/planning/publish','POST',{ids:freed,at:null});
  }catch(error){return planError(form,error.message);}
  if(!later)await load();
  await openPlanning({message:later?'':`${plural(ids.length,'event')} en ligne.`});
}

if(typeof document!=='undefined'){
  const run=task=>Promise.resolve().then(task).catch(showError);
  document.addEventListener('click',event=>{
    const target=event.target.closest?.('[data-plan-new],[data-plan-stream],[data-plan-edit],[data-plan-kind],[data-plan-publish],[data-plan-unplan],[data-plan-remove],[data-action="plan-month"]');
    if(!target||!app.contains(target)||!can('create_race'))return;
    const {planNew,planStream,planEdit,planKind,type}=target.dataset;
    if(planNew)renderPlanNew(planNew);
    else if(planStream)streamEndurance(...planStream.split(':'));
    else if(planEdit)run(()=>editDraft(planEdit));
    else if(planKind)run(()=>startKind(planKind,target.closest('[data-plan-date]').dataset.planDate,type));
    else if('planPublish' in target.dataset)renderPlanPublish();
    else if('planUnplan' in target.dataset)run(async()=>{await api('/api/planning/publish','POST',{ids:upcoming().filter(item=>item.draft.publishAt).map(item=>item.id),at:null});await openPlanning();});
    else if('planRemove' in target.dataset)run(async()=>{const editing=state.editingEvent;await api(`/api/planning/${editing.id}`,'DELETE',{version:editing.draft.version});await openPlanning();});
    else {state.planning.month=shiftMonth(month(),Number(target.dataset.by));renderPlanning();}
  });
  document.addEventListener('change',event=>{const form=event.target.closest?.('form[data-kind="plan-publish"]');if(form&&event.target.name==='planWhen')syncPublish(form);});
}
// Step-by-step forms (endurance, rally): the same way out for a prepared event.
export const removeDraft=event=>event?.draft?'<button type="button" class="link-button plan-remove" data-plan-remove>Retirer du planning</button>':'';
// The end of a form of the planning: « Retirer » for a prepared event, then the button that saves.
export const planActions=event=>`<div class="creation-actions registration-step-nav">${event?'<button type="button" class="secondary-button registration-back" data-plan-remove>Retirer</button>':''}<button type="submit" class="primary-button registration-next">${event?'Enregistrer':'Ajouter au planning'}</button></div>`;
