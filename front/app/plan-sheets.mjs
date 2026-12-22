// The windows of the « Planning » page: « ＋ » on a day, « Publier », and what the forms of its events share.
import {formSheet} from './event-form-shell.mjs';
import {parisToday} from './event-departure-fields.mjs';
import {app,state,activeGame,esc,api,can,foreignSite,load,notifyRender,showError} from './core.mjs';
import {otherEndurances} from './week-view.mjs';
import {isSolo} from './solo.mjs';
import {timeAt} from '../dates.mjs';
import {timeInput} from './solo-form-fields.mjs';
import {draftById,loadPlanning} from './plan-data.mjs';
import {dateOf,dayMonth,firstStart,longDay,mondayOf,month,openPlanning,parisDate,plural,renderPlanning,shiftMonth,upcoming} from './plan-page.mjs';
import {addDays,parisStart} from '../../shared/start-times.mjs';
import {simForEvent} from '../../shared/catalog.mjs';
import {isStream,streamJoin} from '../../shared/stream.mjs';

// « ＋ »: one question, four answers.
export function renderPlanNew(date){
  const row=(kind,title,text)=>`<button type="button" class="plan-row" data-plan-kind="${kind}"><span><strong>${title}</strong><small>${text}</small></span><i aria-hidden="true">›</i></button>`;
  if(!state.soloRaces)return renderPlanEndurance(date);
  const types=state.eventTdz?state.eventTypes:[];
  formSheet(null,longDay(date),'planning').innerHTML=`<div class="form-panel event-creation plan-sheet" data-plan-date="${date}"><p class="form-label">${types.length?'Événement communautaire':'Tu prévois quoi ?'}</p>
    ${types.length?`<div class="plan-types">${types.map(type=>`<button type="button" class="plan-type" data-plan-kind="event" data-type="${esc(type)}">${esc(type)}</button>`).join('')}</div>`:''}
    <div class="plan-rows">${types.length?'':row('event','Événement communautaire','Une soirée de course, une inscription par pilote')}${row('endurance','Endurance communautaire','Avec équipages')}${row('official','Course officielle',state.planning.lmuSolo?'Endurance, Daily, Hebdo ou championnat du jour':'Une endurance du jour')}${row('stream','Stream libre','Sans course : anniversaire, Téléthon, discussion…')}</div></div>`;
  notifyRender();
}
// The endurances of a day that can still be entered, both simulators, one row per start.
function endurancesOf(date){
  // Those of the other simulator may still be loading: the open window is drawn again with them.
  const races=[...state.events,...otherEndurances(()=>{const day=app.querySelector(`[data-plan-day][data-plan-date="${date}"]`)?.dataset.planDay;if(day)(day==='official'?renderPlanOfficial:renderPlanEndurance)(date);})];
  return [...new Map(races.map(event=>[event.id,event])).values()].filter(event=>!isSolo(event)&&!event.schedulePending&&!foreignSite(event))
    .flatMap(event=>(event.departures||[]).filter(start=>!start.tbd&&start.startsAt>Date.now()&&parisDate(start.startsAt)===date).map(departure=>({event,departure})))
    .sort((a,b)=>a.departure.startsAt-b.departure.startsAt);
}
const SIM_SHORT={lmu:'LMU',iracing:'iRacing'};
// The day's endurances to stream: his entry opens, the stream ticked.
function dayRaces(date){
  const entered=start=>(start.availability||[]).some(reg=>reg.mine&&reg.status!=='unavailable'),races=endurancesOf(date);
  const row=({event,departure})=>`<button type="button" class="plan-row" data-plan-stream="${esc(event.id)}:${esc(departure.id)}"><span><strong>${esc(event.name)}</strong><small>${[SIM_SHORT[event.otherGame||activeGame],departure.hideClock?'horaire à définir':`départ ${timeAt(departure.startsAt)}`,entered(departure)&&'tu es inscrit'].filter(Boolean).join(' · ')}</small></span><i aria-hidden="true">›</i></button>`;
  return races.length?`<p class="form-label">Streamer une endurance du jour</p><div class="plan-rows">${races.map(row).join('')}</div><p class="creation-help">Ton inscription s’ouvre, stream déjà coché.</p>`:'';
}
const daySheet=(date,title,kind,content)=>{formSheet(null,`${title} · ${longDay(date)}`,'planning').innerHTML=`<div class="form-panel event-creation plan-sheet" data-plan-day="${kind}" data-plan-date="${date}">${content}</div>`;notifyRender();};
// The community's own endurance is created in its simulator's space, where its circuits and categories are; the day's
// endurances stay at hand (Nathan 2026-12-22).
function renderPlanEndurance(date){
  const races=dayRaces(date);
  daySheet(date,'Endurance','endurance',`${races}<p class="form-label">${races?'Ou créer la vôtre':'Sur quel jeu ?'}</p>
    <div class="plan-types"><button type="button" class="plan-type" data-plan-kind="lmu">LMU</button><button type="button" class="plan-type" data-plan-kind="iracing">iRacing</button></div>`);
}
// An official race of the day: its endurances and, with the module, the LMU solo programme.
function renderPlanOfficial(date){
  const races=dayRaces(date),solo=state.planning.lmuSolo;
  if(solo&&!races)return startKind('lmu-solo',date);
  daySheet(date,'Course officielle','official',`${races||'<p class="creation-help">Aucune endurance ce jour-là.</p>'}${solo?'<p class="form-label">LMU Solo</p><div class="plan-rows"><button type="button" class="plan-row" data-plan-kind="lmu-solo"><span><strong>Daily, Hebdo ou championnat</strong><small>Ta commu s’inscrit pour rouler avec toi</small></span><i aria-hidden="true">›</i></button></div>':''}`);
}
function streamEndurance(eventId,departureId){
  const event=otherEndurances().find(item=>item.id===eventId);
  if(event?.otherGame&&event.otherGame!==activeGame){location.href=`/${event.otherGame}/#planning=stream:${eventId}:${departureId}`;return;}
  document.dispatchEvent(new CustomEvent('endurance:stream-entry',{detail:{eventId,departureId}}));
}
async function startKind(kind,date,type=''){
  if(kind==='endurance')return renderPlanEndurance(date);
  if(kind==='official')return renderPlanOfficial(date);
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
  return editSoloEvent(event);
}
// An event of the calendar (solo format), prepared or published: the page that made it.
export async function editSoloEvent(event,options={}){
  if(simForEvent(event)==='acrally')return (await import('./rally-form.mjs')).renderRallyEventForm(event);
  if(streamJoin(event))return (await import('./plan-solo-form.mjs')).renderPlanSolo(event);
  if(isStream(event))return (await import('./stream-form.mjs')).renderStreamForm(event);
  return (await import('./plan-event-form.mjs')).renderPlanEvent(event,options);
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

// « Publier »: what (each event, or a whole week at once), and when. Only the chosen events ever change.
const weekKey=event=>dateOf(mondayOf(parisDate(firstStart(event))));
function publishWeeks(){
  const weeks=new Map();
  for(const event of upcoming()){const key=weekKey(event);if(!weeks.has(key))weeks.set(key,[]);weeks.get(key).push(event);}
  return [...weeks].sort(([a],[b])=>a.localeCompare(b));
}
const stateLine=event=>{
  const {missing,publishAt,streamer,mine}=event.draft;
  return [missing||(publishAt?`Programmé ${planMoment(publishAt)}`:'Prêt'),!missing&&state.planning.changes?.get(event.id),!mine&&streamer.name].filter(Boolean).join(' · ');
};
const planMoment=at=>`${dayMonth(parisDate(at))} à ${timeAt(at)}`;
export function renderPlanPublish(chosen=null){
  // Already chosen: what is ready this month and has no date yet, or what was ticked before the planning was read again.
  const preset=new Set(upcoming().filter(event=>!event.draft.missing&&(chosen?chosen.ids.has(event.id):!event.draft.publishAt&&parisDate(firstStart(event)).startsWith(month()))).map(event=>event.id));
  const first=Math.min(...upcoming().filter(event=>preset.has(event.id)).map(firstStart)),tomorrow=addDays(parisToday(),1);
  // The coming Sunday at 18h, or tomorrow when something starts before.
  const next=dateOf(mondayOf(parisToday())+6),sunday=next<tomorrow?addDays(next,7):next,date=parisStart(sunday,'18:00')<first?sunday:tomorrow;
  const tick=event=>{
    const start=firstStart(event),{missing}=event.draft;
    return `<label class="plan-row plan-tick"><input type="checkbox" name="planEvent" value="${esc(event.id)}" ${preset.has(event.id)?'checked':''} ${missing?'disabled':''}><span><strong>${esc(event.name)}</strong><small>${esc(`${longDay(parisDate(start))} · ${timeAt(start)}`)}</small><small${missing||state.planning.changes?.get(event.id)?' class="is-warn"':''}>${esc(stateLine(event))}</small></span></label>`;
  };
  const week=([monday,events])=>`<fieldset class="plan-publish-week"><legend><label class="plan-week-tick"><input type="checkbox" data-plan-week ${events.some(event=>!event.draft.missing)?'':'disabled'}><strong>Du ${esc(dayMonth(monday))} au ${esc(dayMonth(addDays(monday,6)))}</strong></label></legend>${events.map(tick).join('')}</fieldset>`;
  const when=(value,label)=>`<label class="sim-option"><input type="radio" name="planWhen" value="${value}" ${value===(chosen?.when||'now')?'checked':''}><span>${label}</span></label>`;
  formSheet(null,'Publier le planning','planning').innerHTML=`<form class="form-panel event-creation plan-sheet" data-kind="plan-publish" novalidate><p class="plan-error" role="alert" data-plan-error hidden></p>
    ${publishWeeks().map(week).join('')}
    <fieldset class="sim-options"><legend class="form-label">Quand ?</legend><div class="sim-option-row">${when('now','Maintenant')}${when('later','Plus tard')}</div></fieldset>
    <div class="solo-form-row" data-plan-later><label class="form-label">Jour<input name="planDate" type="date" min="${parisToday()}" value="${chosen?.date||date}" data-date-picker></label>${timeInput('planTime','Heure (Paris)',chosen?.time||'18:00')}</div>
    <div class="creation-actions registration-step-nav"><button type="button" class="secondary-button registration-back" data-plan-unplan hidden>Ne plus programmer</button><button type="submit" class="primary-button registration-next" data-plan-send></button></div></form>`;
  syncPublish(app.querySelector('form[data-kind="plan-publish"]'));notifyRender();
}
const ticked=form=>[...form.querySelectorAll('[name="planEvent"]:checked')].map(input=>draftById(input.value)).filter(Boolean);
function syncPublish(form,changed=null){
  // A week ticks its events; its box follows them.
  if(changed?.matches('[data-plan-week]'))changed.closest('fieldset').querySelectorAll('[name="planEvent"]:enabled').forEach(input=>{input.checked=changed.checked;});
  for(const box of form.querySelectorAll('[data-plan-week]')){
    const events=[...box.closest('fieldset').querySelectorAll('[name="planEvent"]:enabled')],on=events.filter(input=>input.checked).length;
    box.checked=Boolean(on)&&on===events.length;box.indeterminate=on>0&&on<events.length;
  }
  const later=form.elements.planWhen.value==='later',chosen=ticked(form),send=form.querySelector('[data-plan-send]');
  form.querySelector('[data-plan-later]').hidden=!later;
  send.textContent=`${later?'Programmer':'Publier'}${chosen.length?` ${plural(chosen.length,'event')}`:''}`;
  form.querySelector('[data-plan-unplan]').hidden=!chosen.some(event=>event.draft.publishAt);
}
// What is missing is said under the title, not in a window.
export function planError(form,message){const box=form.querySelector('[data-plan-error]');box.textContent=message;box.hidden=!message;if(message)box.scrollIntoView({block:'center'});}
const versions=events=>events.map(event=>({id:event.id,version:event.draft.version}));
async function sendPublish(form,events,at,message){
  try{await api('/api/planning/publish','POST',{events:versions(events),at});}
  catch(error){
    // Another organiser was there first: the planning is read again, with the same choices.
    if(error.status===409){
      const {planWhen,planDate,planTime}=form.elements,chosen={ids:new Set(events.map(event=>event.id)),when:planWhen.value,date:planDate.value,time:planTime.value};
      await loadPlanning();renderPlanPublish(chosen);form=app.querySelector('form[data-kind="plan-publish"]');
    }
    return planError(form,error.message);
  }
  if(at==='now')await load();
  await openPlanning({message});
}
export async function submitPublish(form){
  const events=ticked(form),later=form.elements.planWhen.value==='later',at=later?parisStart(form.elements.planDate.value,form.elements.planTime.value):'now';
  if(!events.length)return planError(form,'Choisis au moins un event.');
  if(later&&!(at>Date.now()))return planError(form,'Choisis un moment à venir.');
  const late=later?events.filter(event=>firstStart(event)<=at):[];
  if(late.length)return planError(form,`Commence avant la publication : ${late.map(event=>event.name).join(', ')}.`);
  return sendPublish(form,events,at,later?`${plural(events.length,'event')} programmé${events.length>1?'s':''} pour le ${planMoment(at)}.`:`${plural(events.length,'event')} en ligne.`);
}
// Taking away what someone else prepared is asked twice, on the button itself.
function removePlanned(button){
  const {id,draft}=state.editingEvent;
  if(!draft.createdByMe&&!button.dataset.sure){button.dataset.sure='1';button.textContent=`Retirer l’event de ${draft.creator||'quelqu’un d’autre'} ?`;button.classList.add('is-sure');return;}
  return api(`/api/planning/${id}`,'DELETE',{version:draft.version}).then(()=>openPlanning());
}

if(typeof document!=='undefined'){
  const run=task=>Promise.resolve().then(task).catch(showError);
  document.addEventListener('click',event=>{
    const target=event.target.closest?.('[data-plan-new],[data-plan-stream],[data-plan-edit],[data-plan-kind],[data-plan-publish],[data-plan-unplan],[data-plan-remove],[data-plan-filter],[data-plan-whose],[data-plan-channel],[data-plan-past],[data-action="plan-month"]');
    if(!target||!app.contains(target)||!can('create_race'))return;
    const {planNew,planStream,planEdit,planKind,type}=target.dataset;
    if(planNew)renderPlanNew(planNew);
    else if(planStream)streamEndurance(...planStream.split(':'));
    else if(planEdit)run(()=>editDraft(planEdit));
    else if(planKind)run(()=>startKind(planKind,target.closest('[data-plan-date]').dataset.planDate,type));
    else if('planPublish' in target.dataset)renderPlanPublish();
    else if('planUnplan' in target.dataset)run(()=>{const form=target.form;return sendPublish(form,ticked(form).filter(item=>item.draft.publishAt),null,'Programmation annulée.');});
    else if('planRemove' in target.dataset)run(()=>removePlanned(target));
    else if('planFilter' in target.dataset){state.planning.filter=target.dataset.planFilter;renderPlanning();}
    else if(target.dataset.planWhose){state.planning.mineOnly=target.dataset.planWhose==='mine';renderPlanning();}
    else if('planPast' in target.dataset){state.planning.showPast=!state.planning.showPast;renderPlanning();}
    else if('planChannel' in target.dataset)run(async()=>(await import('./plan-streamer.mjs')).renderChannel());
    else {state.planning.month=shiftMonth(month(),Number(target.dataset.by));renderPlanning();}
  });
  document.addEventListener('change',event=>{const form=event.target.closest?.('form[data-kind="plan-publish"]');if(form){planError(form,'');syncPublish(form,event.target);}});
}
// Step-by-step forms (endurance, rally): the same way out for a prepared event.
export const removeDraft=event=>event?.draft?'<button type="button" class="link-button plan-remove" data-plan-remove>Retirer du planning</button>':'';
// The end of a form of the planning: « Retirer » for a prepared event, then the button that saves.
export const planActions=event=>`<div class="creation-actions registration-step-nav">${event?.draft?'<button type="button" class="secondary-button registration-back" data-plan-remove>Retirer</button>':''}<button type="submit" class="primary-button registration-next">${event?'Enregistrer':'Ajouter au planning'}</button></div>`;
