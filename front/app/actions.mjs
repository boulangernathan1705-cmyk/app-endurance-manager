import {renderTimeAttack} from './time-attack-preview.mjs';
import {renderLmuWeeklySolo} from './lmu-weekly-solo.mjs';
import {parisMonth} from '../../shared/season.mjs';
import {fusedTdzHome,setHomeView,resetHomeDate,toggleHomeAdvanced,resetHomeAdvanced,clearAllHomeFilters} from './tdz-home-state.mjs';
import {renderTdzCalendar} from './home-view.mjs';
import {entryCommunities,ensureTimeAttackFresh,foreignSite,siteEventHref} from './core.mjs';
import {app,state,api,load,loadArchive,showError,countdown,CARS,inCommunity,can,activeGame} from './core.mjs';
import {renderNav,renderHome,setCalendarView,toggleRaceFilter,resetRaceFilters,simChosen,openSimChooser} from './home-view.mjs';
import {renderEvent,togglePlanningCommunity} from './event-view.mjs';
import {showPlanningDay,scrollPlanning,goToDeparture,setPlanningSpan,toggleQuickMenu} from './planning.mjs';
import {renderMyEntries} from './entries-view.mjs';
import {renderReviewsPage} from './after-race.mjs';
import {renderWeek,toggleWeekFilter,otherGameEvent} from './week-view.mjs';
import {renderCrewsPage,crewsAction} from './crews-page.mjs';
import {openCrewRequest,cancelCrewRequest} from './crew-request.mjs';
import {readRaceInfo} from './race-info.mjs';

// Organiser forms are loaded on demand so regular pilots do not download them on calendar load.
let eventFormMod=null,soloFormMod=null,streamFormMod=null,rallyFormMod=null,streamLinkMod=null;
const loadEventForm=()=>eventFormMod||(eventFormMod=import('./event-form.mjs').catch(error=>{eventFormMod=null;throw error;}));
const loadSoloForm=()=>soloFormMod||(soloFormMod=import('./solo-form.mjs').catch(error=>{soloFormMod=null;throw error;}));
const loadStreamForm=()=>streamFormMod||(streamFormMod=import('./stream-form.mjs').catch(error=>{streamFormMod=null;throw error;}));
const loadStreamLink=()=>streamLinkMod||(streamLinkMod=import('./stream-link.mjs').catch(error=>{streamLinkMod=null;throw error;}));
const loadRallyForm=()=>rallyFormMod||(rallyFormMod=import('./rally-form.mjs').catch(error=>{rallyFormMod=null;throw error;}));
const renderEventFormLazy=async(...args)=>(await loadEventForm()).renderEventForm(...args);
import {refresh,refreshAfterSave} from './refresh.mjs';
import {confirmMakeOfficial} from './make-official.mjs';
import {draftFor,registrationDraft,ownRegistrations,rerenderRegistrationSection,submitRegistration,registrationStep,lastRegistrationStep,canEnterInOneClick,enterInOneClick,enterRound,editRound,skipRound} from './registration.mjs';
import {updateCrewState,pickSlot} from './crews.mjs';
import {openCategoryEntry,categoryEntryAction,saveCategoryEntry,withdrawCategoryEntry,categoryEntryBoardFilter} from './category-entry.mjs';
import {installRouter,routeFromLocation,applyRoute} from './router.mjs';
import {eventHref} from '../event-links.mjs';
import {installAutoRefresh} from './auto-refresh.mjs';
import {introduceCommunitiesOnce} from '../community-intro.mjs';
import {scrollBehavior} from '../motion.mjs';

// After an entry: the place on the waiting list when the event (or the round) is full.
function enteredMessage(eventId,departureId,round,done){
  const reg=state.events.find(item=>item.id===eventId)?.departures.find(item=>item.id===departureId)?.availability?.find(item=>item.mine&&item.status!=='unavailable');
  const position=round==null?reg?.waitlistPosition:reg?.roundWaitlist?.[round]||reg?.waitlistPosition;
  return position?`C’est complet : tu es en liste d’attente (${position}${position===1?'er':'e'}).`:done;
}

// The registration panel opens over the race: move keyboard and screen-reader focus into it.
function revealRegistration(departureId){
  // The first entry: how communities work, explained once.
  introduceCommunitiesOnce(state.openSite?'':state.community?.name||'',(state.communities||[]).length,state.user?.communityIntroSeen===true);
  requestAnimationFrame(()=>document.getElementById(`departure-${departureId}`)?.querySelector('.fold-registration:not([hidden]) h2[tabindex]')?.focus({preventScroll:true}));
}

// Moving forward in the step-by-step registration checks the current step first.
function validateRegistrationStep(draft,step){
  if(draft.soloEvent){
    // Solo race: steps 1..rounds are the rounds (category + car), then the summary.
    if(step===1&&draft.forOther&&!draft.id&&!draft.participantUserId&&!draft.manualOther)throw Error('Choisis un pilote.');
    if(step===1&&draft.manualOther&&!String(draft.name||'').trim())throw Error('Indique le pseudo du pilote.');
    if(step===1&&draft.gridfest){
      if(!String(draft.gameName||'').trim())throw Error('Indique ton nom exact dans le jeu.');
      if(!draft.streamerId)throw Error('Choisis le streamer que tu représentes.');
    }
    const round=draft.shownRounds?.[step-1]??step-1,choice=draft.choices?.[round];
    if(!choice||choice.skip)return;
    const where=(draft.shownRounds||[]).length>1?` pour la manche ${round+1}`:'';
    if(!choice.category)throw Error(`Choisis une catégorie${where}.`);
    return;
  }
  if(step===1){
    if(draft.forOther&&!draft.id&&draft.mode!=='category'&&!draft.participantUserId&&!draft.manualOther)throw Error('Choisis un pilote.');
    if((draft.manualOther||(!draft.forOther&&!state.user))&&!String(draft.name||'').trim())throw Error(draft.forOther?'Indique le pseudo du pilote.':'Indique ton pseudo pilote.');
    if(!draft.category)throw Error('Choisis une catégorie.');
  }
  if(step===1&&!draft.carAny&&!(draft.cars||[]).length)throw Error('Choisis au moins une voiture, ou « Peu importe la voiture ».');
  if(step===2&&!draft.status)throw Error('Choisis au moins une heure de présence.');
}
function goToRegistrationStep(event,departure,target){
  const draft=draftFor(departure),last=lastRegistrationStep(event,departure,draft),current=registrationStep(draft,last),wanted=Number(target.dataset.step);
  const solo=draft.solo,soloCurrent=solo?Math.min(Math.max(Number(draft.step)||(draft.id?solo+1:1),1),solo+1):current;
  // Something missing in the step: said under its title, not in a window over the page (audit 2026-11-09).
  const sheet=document.getElementById(`departure-${departure.id}`)?.querySelector('.registration-stepper');
  sheet?.querySelector('.registration-step-error')?.remove();
  try{if(wanted>soloCurrent)for(let step=soloCurrent;step<Math.min(wanted,solo?solo+1:last);step++)validateRegistrationStep(draft,step);}
  catch(error){
    const label=sheet?.querySelector('.registration-step-label');
    if(!label)throw error;
    const note=document.createElement('p');note.className='registration-step-error';note.setAttribute('role','alert');note.textContent=error.message;
    label.after(note);note.scrollIntoView?.({block:'nearest'});
    return;
  }
  if(target.dataset.edit)draft.returnToSummary=true;
  else if(wanted===(solo?solo+1:last)||wanted<soloCurrent)draft.returnToSummary=false;
  draft.step=wanted;
  rerenderRegistrationSection(event,departure,'',renderEvent);
  const section=document.getElementById(`departure-${departure.id}`)?.querySelector('.fold-registration');
  section?.querySelector('.registration-sheet')?.scrollTo?.(0,0);
  section?.querySelector('h2[tabindex]')?.focus({preventScroll:true});
}

// A choice that answers its step on its own (a category, « Peu importe la voiture », « Toute la course ») moves on by
// itself (Nathan 2026-11-03): no « Continuer » to press. Back to the summary when the pilot came from it to change it.
// Nothing moves while the step still misses something (another pilot not chosen yet).
function advanceRegistration(event,departure,from,to=from+1){
  const draft=draftFor(departure);
  if(!event||draft.solo)return false;
  const last=lastRegistrationStep(event,departure,draft);
  if(registrationStep(draft,last)!==from)return false;
  try{for(let step=from;step<Math.min(to,last);step++)validateRegistrationStep(draft,step);}catch{return false;}
  goToRegistrationStep(event,departure,{dataset:{step:String(draft.returnToSummary?last:Math.min(to,last))}});
  return true;
}

async function submitEvent(form){
  const {formDurationMinutes}=await loadEventForm();
  const data={name:form.elements.eventName.value.trim(),durationMinutes:formDurationMinutes(form),...(form.elements.eventDriverChange?{driverChangeRequired:form.elements.eventDriverChange.checked}:{}),eventType:form.elements.eventType.value,circuit:form.elements.eventCircuit.value,schedulePending:form.elements.eventSchedulePending.checked,details:readRaceInfo(form),categories:[...form.querySelectorAll('[name="eventCategory"]:checked')].map(input=>input.value),departures:[...form.querySelectorAll('.departure-field')].map(row=>({id:row.dataset.id||undefined,date:row.querySelector('[name="date"]').value,time:row.querySelector('[name="time"]').value,tbd:row.dataset.tbd==='true'})),version:state.editingEvent?.version,...(!state.editingEvent&&form.elements.eventOfficial?.checked?{official:true}:{})};
  if(!data.categories.length)throw Error('Sélectionne au moins une catégorie.'); if(!data.circuit)throw Error('Sélectionne le circuit de la course.');
  const editing=!!state.editingEvent; const result=await api(editing?`/api/races/${state.editingEvent.id}`:'/api/races',editing?'PATCH':'POST',data);
  if(editing){state.currentEventId=state.editingEvent.id;state.page='event';}else{state.page='home';state.currentEventId=null;}
  await refreshAfterSave(editing?'Événement modifié.':'Événement créé.',result.id);
}

function beginCrewJoin(event,departure,crew){
  if(!state.user)throw Error('Connecte-toi avec Discord pour rejoindre un équipage.');
  const assigned=new Set((departure.crews||[]).flatMap(item=>item.registrationIds||[]));
  // A crew never mixes communities: the entry joining it is of the crew's community.
  const source=ownRegistrations(departure).find(reg=>reg.status!=='unavailable'&&!assigned.has(reg.id)&&(reg.community?.id||'')===(crew.community?.id||''));
  state.pendingCrewJoin={eventId:event.id,departureId:departure.id,crewId:crew.id};
  state.selectedDepartureId=departure.id;
  state.drafts[departure.id]=source
    ? {...registrationDraft(source),category:crew.category,cars:[],carAny:false,id:null,version:null,mode:'category',forOther:false}
    : {name:state.user.name?.slice(0,32)||state.pilotName,status:'',preferredPilot:'',forOther:false,participantUserId:null,participantId:null,category:crew.category,cars:[],carAny:false,id:null,version:null,mode:'pilot',communityId:crew.community?.id||''};
  state.registrationOpen.add(departure.id);
  renderEvent();
  document.getElementById(`departure-${departure.id}`)?.scrollIntoView({block:'start',behavior:scrollBehavior()});
  introduceCommunitiesOnce(state.openSite?'':state.community?.name||'',(state.communities||[]).length,state.user?.communityIntroSeen===true);
}

async function finishPendingCrewJoin(departureId,registrationId){
  const pending=state.pendingCrewJoin;
  if(!pending||pending.departureId!==departureId||!registrationId)return false;
  try{
    await load();
    const event=state.events.find(item=>item.id===pending.eventId);
    const departure=event?.departures.find(item=>item.id===pending.departureId);
    const crew=departure?.crews.find(item=>item.id===pending.crewId);
    if(!crew)throw Error('Cet équipage n’existe plus.');
    await api(`/api/crews/${crew.id}/members`,'POST',{registrationId,version:crew.version,selfJoin:true});
    state.crewManagementOpen.add(crew.id);
    state.pendingCrewJoin=null;
    await refreshAfterSave(`Inscription enregistrée · équipage « ${crew.name} » rejoint.`);
    return true;
  }catch(error){
    state.pendingCrewJoin=null;
    await refresh();
    throw Error(`Ton inscription est bien enregistrée, mais tu n’as pas pu rejoindre l’équipage : ${error.message}`);
  }
}

async function perform(action,target){
  if(['home','week','time-attack','tdz-home-view','close-form'].includes(action))await ensureTimeAttackFresh();
  const event=state.events.find(item=>item.id===state.currentEventId);
  switch(action){
    case 'dismiss-error': {
      const overlay = document.querySelector('[data-ux-error-modal]');
      overlay?.remove();
      if (overlay?.returnFocus?.isConnected) overlay.returnFocus.focus();
      break;
    }
    case 'time-attack': if(state.timeAttackPreview)renderTimeAttack();break;
    case 'lmu-solo': if(state.access==='member'&&activeGame==='lmu'&&(state.lmuWeeklySolo===true||state.manager===true))await renderLmuWeeklySolo();break;
    case 'home': if(target.dataset.list==='solo'&&fusedTdzHome()){resetHomeDate();renderWeek();break;} if(target.dataset.list==='endurance'&&state.soloRaces&&!simChosen()){openSimChooser();break;} if(target.dataset.list)state.listFormat=target.dataset.list; renderHome(); break;
    case 'planning-community': togglePlanningCommunity(target.dataset.community||''); renderEvent(); break;
    // EVENT TDZ calendar (season-calendar.mjs): a month of the season, another season, a day on the phone, my entries.
    case 'tdz-home-view': if(fusedTdzHome()){setHomeView(target.dataset.view);renderWeek();}break;
    case 'cal-month': state.calendarMonth=target.dataset.month; state.calendarDay=null; if(fusedTdzHome()&&state.page==='week')renderTdzCalendar();else renderHome(); break;
    case 'cal-season': state.calendarShift=(state.calendarShift||0)+Number(target.dataset.shift||0); state.calendarMonth=null; state.calendarDay=null; if(fusedTdzHome()&&state.page==='week')renderTdzCalendar();else renderHome(); break;
    case 'cal-day': {
      state.calendarDay = target.dataset.day;
      if(fusedTdzHome()&&state.page==='week')renderTdzCalendar();else renderHome();
      const side = app.querySelector('.cal-side');
      if (side && getComputedStyle(side).gridColumnStart !== '8') {
        const dayHeading = side?.querySelector('h3');
        dayHeading?.focus({preventScroll:true});
        (dayHeading || side)?.scrollIntoView({block:'nearest', behavior:scrollBehavior()});
      } else {
        app.querySelector('.cal-num[aria-pressed="true"]')?.focus({preventScroll:true});
      }
      break;
    }
    case 'cal-today': state.calendarShift=0; state.calendarMonth=parisMonth(); state.calendarDay=null; state.calendarStep=0; if(fusedTdzHome()&&state.page==='week')renderTdzCalendar();else renderHome(); break;
    case 'cal-step': state.calendarStep=Number(target.dataset.step)||0; state.calendarDay=null; if(fusedTdzHome()&&state.page==='week')renderTdzCalendar();else renderHome(); break;
    case 'cal-view': setCalendarView(state.listFormat==='solo',target.dataset.view); renderHome(); break;
    case 'cal-mine': state.calendarMine=!state.calendarMine; renderHome(); break;
    case 'cal-kind': state.calendarKind=target.dataset.kind; state.calendarMine=false; renderHome(); break;
    case 'cal-season-edit': state.calendarSeasonOpen=!state.calendarSeasonOpen; if(fusedTdzHome()&&state.page==='week')renderTdzCalendar();else renderHome(); if(state.calendarSeasonOpen)app.querySelector('.cal-season-panel')?.scrollIntoView({block:'nearest', behavior:scrollBehavior()}); break;
    case 'home-advanced-toggle': state.homeAdvancedOpen=!state.homeAdvancedOpen;renderWeek();break;
    case 'home-advanced-filter': toggleHomeAdvanced(target.dataset.group,target.dataset.value);renderWeek();break;
    case 'home-advanced-reset': resetHomeAdvanced();renderWeek();break;
    case 'race-filter-toggle': if(fusedTdzHome()&&state.page==='week')break; state.raceFilterOpen=!state.raceFilterOpen;renderHome();break;
    case 'race-filter': if(fusedTdzHome()&&state.page==='week')break;toggleRaceFilter(target.dataset.group,target.dataset.value);renderHome();break;
    case 'race-filter-reset': if(fusedTdzHome()&&state.page==='week')break;resetRaceFilters();renderHome();break;
    case 'event-filter': state.eventFilter=target.dataset.filter||'upcoming'; if(state.eventFilter==='archived')await loadArchive(); renderHome(); break;
    case 'refresh': await refresh(); break;
    case 'open': { const targetEvent=state.events.find(event=>event.id===target.dataset.id)||otherGameEvent(target.dataset.id); if(foreignSite(targetEvent)){location.href=siteEventHref(targetEvent,targetEvent.otherGame||activeGame,{departureId:target.dataset.departure});break;} if(!state.events.some(event=>event.id===target.dataset.id)&&targetEvent?.otherGame){location.href=eventHref(targetEvent.otherGame,target.dataset.id,{departureId:target.dataset.departure});break;} state.currentEventId=target.dataset.id; state.selectedDepartureId=target.dataset.departure||null;state.eventLinkFocus={departureId:target.dataset.departure};state.planningDay=null;state.planningWindow=null; state.eventSection='race'; state.drafts={}; state.pendingCrewJoin=null; state.registrationOpen.clear(); renderEvent(); break; }
    case 'event-section': state.eventSection='race'; renderEvent(); break;
    case 'choose-start': {const card=document.getElementById('departure-'+target.dataset.departure);if(card){card.open=true;const own=target.dataset.id&&card.querySelector(`[data-slot-picker][data-id="${target.dataset.id}"]`),pick=own||card.querySelector('[data-slot-picker][data-kind="crew"]')||card.querySelector('[data-slot-picker]');for(let fold=pick?.closest('details');fold&&card.contains(fold);fold=fold.parentElement?.closest('details'))fold.open=true;pick?.scrollIntoView({block:'center'});pick?.focus();}break;}
    case 'my-registration': { state.pendingCrewJoin=null; state.selectedDepartureId=target.dataset.departure; const oneClick=event?.departures.find(item=>item.id===target.dataset.departure); if(oneClick&&canEnterInOneClick(event,oneClick)){await enterInOneClick(event,oneClick,api); await refreshAfterSave(()=>enteredMessage(event.id,oneClick.id,null,'Tu es inscrit.')); break;} delete state.drafts[state.selectedDepartureId]; state.registrationOpen.add(state.selectedDepartureId); renderEvent(); revealRegistration(state.selectedDepartureId); break; }
    case 'round-enter': { const departure=event.departures.find(item=>item.id===target.dataset.departure); state.selectedDepartureId=departure.id; if(await enterRound(event,departure,Number(target.dataset.round),api)){await refreshAfterSave(()=>enteredMessage(event.id,departure.id,Number(target.dataset.round),'Tu es inscrit à cette manche.'));break;} renderEvent(); revealRegistration(departure.id); break; }
    case 'round-edit': { const departure=event.departures.find(item=>item.id===target.dataset.departure); state.selectedDepartureId=departure.id; editRound(event,departure,Number(target.dataset.round)); renderEvent(); revealRegistration(departure.id); break; }
    case 'round-skip': { const departure=event.departures.find(item=>item.id===target.dataset.departure); if(await skipRound(event,departure,Number(target.dataset.round),api))await refreshAfterSave('Tu es désinscrit de cette manche.'); break; }
    case 'event-absence': await api(`/api/events/${target.dataset.id}/absence`,'PUT'); await refreshAfterSave('C’est noté : tu seras absent.'); break;
    case 'event-absence-cancel': await api(`/api/events/${target.dataset.id}/absence`,'DELETE'); await refreshAfterSave('Tu n’es plus noté absent.'); break;
    case 'make-official': { if(!event||!state.manager)break; const made=await confirmMakeOfficial(event); if(!made)return; if(made.mergedInto)state.currentEventId=made.mergedInto; await refreshAfterSave(made.mergedInto?'Course fusionnée avec l’officielle.':'Course rendue officielle.'); break; }
    case 'registration-community': {
      const departure=event.departures.find(item=>item.id===target.dataset.departure),draft=draftFor(departure),communityId=target.dataset.community||'';
      if(!communityId){draft.communityId='';state.registrationOpen.add(departure.id);rerenderRegistrationSection(event,departure,'',renderEvent);break;}
      const form=target.closest('form');if(!form)break;
      form.dataset.selectedCommunity=communityId;
      form.querySelectorAll('[data-action="registration-community"]').forEach(choice=>{const selected=choice.dataset.community===communityId;choice.classList.toggle('active',selected);choice.setAttribute('aria-pressed',String(selected));});
      form.querySelector('[data-action="registration-community-confirm"]').disabled=false;
      break;
    }
    case 'registration-community-confirm': {
      const form=target.closest('form'),communityId=form?.dataset.selectedCommunity;
      if(!entryCommunities().some(item=>item.id===communityId))throw Error('Choisis une communauté.');
      const departure=event.departures.find(item=>item.id===target.dataset.departure);draftFor(departure).communityId=communityId;
      state.registrationOpen.add(departure.id);rerenderRegistrationSection(event,departure,'',renderEvent);break;
    }
    case 'registration-step': { const departure=event.departures.find(item=>item.id===target.dataset.departure); goToRegistrationStep(event,departure,target); break; }
    case 'event-step': (await loadEventForm()).goToEventStep(target.closest('form'),target.dataset.step); break;
    case 'close-registration': if(state.pendingCrewJoin?.departureId===target.dataset.departure)state.pendingCrewJoin=null;state.registrationOpen.delete(target.dataset.departure); renderEvent(); break;
    case 'new-registration': {
      state.pendingCrewJoin=null;state.selectedDepartureId=target.dataset.departure; const departure=event.departures.find(item=>item.id===target.dataset.departure); const categoryMode=target.dataset.mode==='category'; const existing=departure.availability.find(reg=>reg.id===target.dataset.registration)||ownRegistrations(departure)[0];
      state.drafts[departure.id]={...(categoryMode&&existing?registrationDraft(existing):{name:'',status:'',preferredPilot:'',forOther:!!state.user,participantUserId:null}),category:'',cars:[],carAny:false,id:null,version:null,mode:categoryMode?'category':'pilot'}; if(target.dataset.round){const round=Number(target.dataset.round);state.roundFocus={...(state.roundFocus||{}),[departure.id]:round};const draft=state.drafts[departure.id],count=(event.rounds||[]).length;draft.onlyRound=round;draft.choices=Array.from({length:count},(_,index)=>index===round?{category:(event.rounds[round]?.randomCategory||!(event.rounds[round]?.categories?.length||event.categories.length))?'*':'',cars:[],carAny:true}:{skip:true});} state.registrationOpen.add(departure.id); renderEvent(); revealRegistration(departure.id); break;
    }
    case 'edit-registration': { state.pendingCrewJoin=null; const departure=event.departures.find(item=>item.id===target.dataset.departure),reg=departure.availability.find(item=>item.id===target.dataset.id); if(!reg?.canEdit)throw Error('Tu n’as pas l’autorisation de modifier cette inscription.'); state.selectedDepartureId=departure.id; state.drafts[departure.id]=registrationDraft(reg); state.registrationOpen.add(departure.id); state.eventSection='race'; renderEvent(); revealRegistration(departure.id); break; }
    case 'solo-driver': {
      // "Je la fais tout seul": the whole race, without a team-mate.
      const departure=event.departures.find(item=>item.id===target.dataset.departure),draft=draftFor(departure); state.registrationOpen.add(departure.id);
      draft.soloDriver=!draft.soloDriver; if(draft.soloDriver)draft.status='whole';
      rerenderRegistrationSection(event,departure,'[data-action="solo-driver"]',renderEvent); break;
    }
    case 'availability': {
      const departure=event.departures.find(item=>item.id===target.dataset.departure),draft=draftFor(departure),value=target.dataset.value; state.registrationOpen.add(departure.id);
      draft.soloDriver=false;
      if(value==='whole')draft.status='whole'; else {const duration=event.durationHours||6,parts=new Set(draft.status==='whole'?Array.from({length:duration},(_,i)=>`h${i+1}`):String(draft.status||'').split(',').filter(part=>/^h\d+$/.test(part)));parts.has(value)?parts.delete(value):parts.add(value);draft.status=parts.size===duration?'whole':[...parts].sort((a,b)=>Number(a.slice(1))-Number(b.slice(1))).join(',');}
      if(value==='whole'&&advanceRegistration(event,departure,2,lastRegistrationStep(event,departure,draft)))break;
      rerenderRegistrationSection(event,departure,`[data-action="availability"][data-value="${value}"]`,renderEvent); break;
    }
    case 'solo-skip': { const departure=event.departures.find(item=>item.id===target.dataset.departure),draft=draftFor(departure),choice=draft.choices?.[Number(target.dataset.round)]; if(!choice)break; choice.skip=target.dataset.value==='1'; rerenderRegistrationSection(event,departure,'',renderEvent); break; }
    case 'solo-category': { const departure=event.departures.find(item=>item.id===target.dataset.departure),draft=draftFor(departure),choice=draft.choices?.[Number(target.dataset.round)]; if(!choice)break; choice.category=target.dataset.value; choice.cars=[]; choice.carAny=true; rerenderRegistrationSection(event,departure,'',renderEvent); break; }
    case 'category': { const departure=event.departures.find(item=>item.id===target.dataset.departure),draft=draftFor(departure); draft.category=target.dataset.value; draft.cars=(draft.cars||[]).filter(car=>CARS[draft.category]?.includes(car)); draft.carAny=false; rerenderRegistrationSection(event,departure,'[data-action="category"][aria-pressed="true"]',renderEvent); break; }
    case 'delete-registration': { state.pendingCrewJoin=null; const departure=event.departures.find(item=>item.id===target.dataset.departure),reg=departure.availability.find(item=>item.id===target.dataset.id); if(!reg)throw Error('Inscription introuvable.'); if(!confirm(`Supprimer l’inscription de ${reg.name} pour ce départ ?${inCommunity()}`))return; await api(`/api/registrations/${reg.id}`,'DELETE',{version:reg.version}); delete state.drafts[departure.id]; state.registrationOpen.delete(departure.id); await refreshAfterSave('Inscription supprimée.'); break; }
    case 'category-entry-open': openCategoryEntry(event); break;
    case 'category-entry-board': categoryEntryBoardFilter(event,target); renderEvent(); break;
    case 'category-entry-peek': categoryEntryAction(event,action,target); renderEvent(); break;
    case 'category-entry-close': case 'category-entry-step': case 'category-entry-category': case 'category-entry-start': case 'category-entry-whole': case 'category-entry-hour': case 'category-entry-car': categoryEntryAction(event,action,target); break;
    case 'category-entry-save': await saveCategoryEntry(event); await refreshAfterSave('Inscription enregistrée.'); break;
    case 'category-entry-withdraw': if(await withdrawCategoryEntry(event))await refreshAfterSave('Inscription retirée de tous les départs.'); break;
    case 'join-crew': {
      const departure=event?.departures.find(item=>item.id===target.dataset.departure);const crew=departure?.crews.find(item=>item.id===target.dataset.id);const reg=departure?.availability.find(item=>item.id===target.dataset.registration);
      if(!crew||crew.locked||crew.selfJoinAllowed===false)throw Error('Cet équipage ne peut plus être rejoint librement. Actualise la page.');
      state.selectedDepartureId=departure.id;
      if(!reg){beginCrewJoin(event,departure,crew);break;}
      const result=await api(`/api/crews/${crew.id}/members`,'POST',{registrationId:reg.id,version:crew.version,selfJoin:true});state.crewManuallyClosed?.delete(crew.id);state.crewManagementOpen.add(crew.id);
      await refreshAfterSave(`Tu as rejoint « ${crew.name} ».`);break;
    }
    case 'leave-crew': {
      const departure=event?.departures.find(item=>item.id===target.dataset.departure);const crew=departure?.crews.find(item=>item.id===target.dataset.id);const reg=departure?.availability.find(item=>item.id===target.dataset.registration);
      if(!crew||!reg)throw Error('Équipage ou inscription introuvable. Actualise la page.');
      if(!confirm(`Quitter « ${crew.name} » ? Ton inscription à la course sera conservée.${inCommunity()}`))return;
      await api(`/api/crews/${crew.id}/members/${reg.id}`,'DELETE',{version:crew.version});state.crewManagementOpen.delete(crew.id);await refreshAfterSave(`Tu as quitté « ${crew.name} ».`);break;
    }
    case 'add-crew-pilot': case 'remove-crew-pilot': case 'delete-crew': {
      const departure=event.departures.find(item=>item.id===target.dataset.departure); const crew=departure.crews.find(item=>item.id===target.dataset.id); if(!crew)throw Error('Équipage introuvable.');
      state.selectedDepartureId=departure.id;
      if(action==='delete-crew'){if(!confirm(`Supprimer « ${crew.name} » ? Les inscriptions des pilotes seront conservées.${inCommunity()}`))return; await api(`/api/crews/${crew.id}`,'DELETE',{version:crew.version});}
      else if(action==='add-crew-pilot'){const registrationId=target.dataset.registration;if(!registrationId)throw Error('Choisis un pilote.');const result=await api(`/api/crews/${crew.id}/members`,'POST',{registrationId,version:crew.version});state.crewManagementOpen.add(crew.id);await refreshAfterSave(`Pilote affecté. ${result.removedRegistrations||0} autre(s) inscription(s) retirée(s) pour ce départ.`);return;}
      else {if(!confirm(`Retirer ce pilote de l’équipage ? Son inscription sera conservée.${inCommunity()}`))return;await api(`/api/crews/${crew.id}/members/${target.dataset.registration}`,'DELETE',{version:crew.version});state.crewManagementOpen.add(crew.id);}
      await refreshAfterSave('Équipages mis à jour.'); break;
    }
    case 'iracing-import': {
      // Admins: official iRacing calendars updated at once (also synchronized periodically).
      const label=target.textContent;target.disabled=true;target.textContent='Mise à jour…';
      let result;
      try{result=await api('/api/admin/iracing-import','POST',{});}finally{target.disabled=false;target.textContent=label;}
      const parts=[result.repaired?`${result.repaired} circuit${result.repaired>1?'s':''} complété${result.repaired>1?'s':''}`:'',result.updated?`${result.updated} course${result.updated>1?'s':''} mise${result.updated>1?'s':''} à jour`:'',result.created?`${result.created} course${result.created>1?'s':''} ajoutée${result.created>1?'s':''}`:'',result.completed?`${result.completed} horaire${result.completed>1?'s':''} complété${result.completed>1?'s':''}`:''].filter(Boolean);
      await refreshAfterSave(result.disabled?'La synchronisation iRacing est désactivée.':result.partial?'Calendrier iRacing partiellement mis à jour.':parts.length?`Calendrier iRacing mis à jour : ${parts.join(', ')}.`:'Calendrier iRacing déjà à jour.');
      break;
    }
    case 'create-endurance': {const game=target.dataset.game;if(!can('create_race')||!['lmu','iracing'].includes(game))break;if(game!==activeGame){location.href=`/${game}/#nouvelle-endurance`;break;}state.listFormat='endurance';await renderEventFormLazy();break;}
    case 'create': if(target.dataset.format)state.listFormat=target.dataset.format; await renderEventFormLazy(); break;
    case 'create-stream': if(!can('create_race'))throw Error('Tu n’as pas l’autorisation d’annoncer un stream.'); state.listFormat='solo'; (await loadStreamLink()).renderStreamStart(); break;
    case 'edit-event': { const {details}=await api(`/api/events/${event.id}/edit-details`);await renderEventFormLazy({...event,details},{focusPassword:target.hasAttribute('data-focus-password')});break; }
    case 'close-form': { const edited=state.events.find(item=>item.id===target.dataset.id); if(edited){state.currentEventId=edited.id;renderEvent();}else renderHome(); break; }
    case 'add-departure': {const {departureFields,updateRemoveButtons}=await loadEventForm();if(app.querySelectorAll('.departure-field').length>=30)throw Error('Maximum 30 départs par événement.');{const rows=document.querySelectorAll('#departureFields .departure-field'),last=rows[rows.length-1];/* A new start copies the previous start's date and time: several starts often share a day. */document.getElementById('departureFields').insertAdjacentHTML('beforeend',departureFields(last?{date:last.querySelector('[name="date"]').value,time:last.querySelector('[name="time"]').value}:{}));/* Real times added next to the common start: they are no longer "à confirmer". */const pending=target.closest('form')?.elements.eventSchedulePending;if(pending?.checked&&document.querySelector('#departureFields [data-tbd="true"]'))pending.checked=false;}updateRemoveButtons();break;}
    case 'bulk-departures': {
      const {bulkPreview,departureFields,updateRemoveButtons}=await loadEventForm();
      const form=target.closest('form'),starts=bulkPreview(form),list=document.getElementById('departureFields');
      if(!starts.length)throw Error('Coche au moins un jour et une heure de départ.');
      // Empty starts (no date yet) are replaced; the others are kept.
      for(const row of list.querySelectorAll('.departure-field:not([data-tbd="true"])'))if(!row.querySelector('[name="date"]').value)row.remove();
      const existing=new Set([...list.querySelectorAll('.departure-field')].map(row=>`${row.querySelector('[name="date"]').value} ${row.querySelector('[name="time"]').value}`));
      const added=starts.filter(start=>!existing.has(`${start.date} ${start.time}`));
      if(list.querySelectorAll('.departure-field').length+added.length>30)throw Error('Maximum 30 départs par événement : réduis le nombre de jours ou d’heures.');
      list.insertAdjacentHTML('beforeend',added.map(departureFields).join(''));
      form.querySelector('[data-bulk-departures]').open=false;
      updateRemoveButtons();break;
    }
    case 'planning-day': showPlanningDay(target);break;
    case 'planning-scroll': scrollPlanning(target);break;
    case 'planning-span': setPlanningSpan(target);break;
    case 'quick-menu': toggleQuickMenu(target);break;
    case 'goto-departure': goToDeparture(target.dataset.departure);break;
    case 'bulk-week': (await loadEventForm()).shiftBulkWeek(target.closest('[data-bulk-departures]'),Number(target.dataset.shift));break;
    case 'remove-departure': if(app.querySelectorAll('.departure-field').length>1)target.closest('.departure-field').remove();(await loadEventForm()).updateRemoveButtons();break;
    case 'delete-event': if(!confirm(`Supprimer « ${event.name} » et toutes ses inscriptions ? Cette suppression est définitive.${inCommunity()}`))return;await api(`/api/races/${event.id}`,'DELETE',{version:event.version});state.page='home';await refreshAfterSave('Événement supprimé.');break;
    case 'my-entries': await load();renderNav();renderMyEntries();break;
    // « Semaine »: from the bar, this week; its arrows move a week back or forward.
    case 'week': if(target.dataset.offset===undefined){resetHomeDate();renderWeek();break;} state.weekOffset=target.dataset.offset==='0'?0:(Number(state.weekOffset)||0)+Number(target.dataset.offset);renderWeek();break;
    case 'week-filter': toggleWeekFilter(target.dataset.filter||'all');renderWeek();break;
    case 'week-reset-filters': if(fusedTdzHome())clearAllHomeFilters();else toggleWeekFilter('all');renderWeek();break;
    // « Équipages » (organisers): the page, on a start when the race page's « Former les équipages » leads there.
    case 'crews-page': await load();renderNav();if(target.dataset.departure&&target.dataset.game&&target.dataset.game!==activeGame){location.href=`/${target.dataset.game}/#equipages=${target.dataset.departure}`;break;}renderCrewsPage(target.dataset.departure||'');break;
    case 'crews-view': case 'crews-sim': case 'crews-category': case 'crews-see': case 'crew-request-refuse': if(await crewsAction(action,target)==='refresh')await refreshAfterSave('Demande refusée. Le pilote est prévenu.');break;
    case 'crews-delete': if(await crewsAction(action,target)==='refresh')await refreshAfterSave('Équipage supprimé.');break;
    case 'crews-lock': if(await crewsAction(action,target)==='refresh')await refreshAfterSave(target.dataset.locked==='1'?'Équipage rouvert.':'Équipage marqué complet.');break;
    // « Demander un équipage » (pilots).
    case 'crew-request': openCrewRequest(event,target.dataset.departure);break;
    case 'crew-request-cancel': if(await cancelCrewRequest(target.dataset.id))await refreshAfterSave('Demande annulée.');break;
    case 'share-event': { const link=`${location.origin}${location.pathname}#event=${target.dataset.id}`; try{await navigator.clipboard.writeText(link);}catch{window.prompt('Copie le lien de la course :',link);break;} target.textContent='Lien copié ✓'; setTimeout(()=>{if(target.isConnected)target.textContent='Copier le lien de la course';},2500); break; }
  }
}

document.addEventListener('input',event=>{const field=event.target;if(field.dataset.departure&&state.drafts[field.dataset.departure]){if(field.name==='pilotName')state.drafts[field.dataset.departure].name=field.value;}});
document.addEventListener('change',async event=>{
  const field=event.target;
  if(field.matches?.('[data-event-crew-pilot],[data-event-crew-add]')){
    if(!field.value||state.busy)return;
    const event=state.events.find(item=>item.id===state.currentEventId),departure=event?.departures.find(item=>item.id===field.dataset.departure);
    const add=field.matches('[data-event-crew-add]'),source=departure?.crews.find(item=>item.id===field.dataset.source);
    const registrationId=add?field.value:field.dataset.registration;
    const target=departure?.crews.find(item=>item.id===(add?field.dataset.crewId:field.value));
    const reg=departure?.availability.find(item=>item.id===registrationId);
    if(!reg||(!source&&!target)||(source&&!source.canManage)||(target&&!target.canManage)){field.value='';showError(Error('Affectation indisponible. Actualise la page.'));return;}
    const question=source?(target?`Transférer ${reg.name} vers « ${target.name} » ?`:`Retirer ${reg.name} de « ${source.name} » ? Son inscription sera conservée.`):`Affecter ${reg.name} à « ${target.name} » ? Ses autres inscriptions concurrentes pourront être retirées.`;
    if(!confirm(question)){field.value='';return;}
    state.busy=true;field.disabled=true;
    try{
      if(source&&target)await api(`/api/crews/${source.id}/members/${registrationId}`,'PATCH',{version:source.version,targetCrewId:target.id,targetVersion:target.version});
      else if(source)await api(`/api/crews/${source.id}/members/${registrationId}`,'DELETE',{version:source.version});
      else await api(`/api/crews/${target.id}/members`,'POST',{registrationId,version:target.version});
      state.selectedDepartureId=departure.id;
      if(target)state.crewManagementOpen.add(target.id);
      if(source)state.crewManagementOpen.add(source.id);
      await refreshAfterSave('Équipages mis à jour.');
    }catch(error){showError(error);}finally{state.busy=false;if(field.isConnected){field.value='';field.disabled=false;}}
    return;
  }
  if(field.matches?.('[data-slot-picker]')){try{if(await pickSlot(field))await refreshAfterSave('Départ choisi.');}catch(error){showError(error);}return;}
  if(field.matches?.('[data-crew-state-select]')){try{await updateCrewState(field);await refreshAfterSave('Équipage mis à jour.');}catch(error){showError(error);}return;}
  if(field.name==='participant'){const draft=state.drafts[field.dataset.departure],participant=state.participants.find(item=>item.id===field.value);if(draft){draft.participantUserId=participant?.id||null;draft.participantId=participant?.participantId||null;draft.name=participant?.name||'';draft.category='';draft.cars=[];draft.carAny=false;state.registrationOpen.add(field.dataset.departure);renderEvent();}return;}
  const departureId=field.form?.dataset.departure;if(departureId&&state.drafts[departureId]&&(field.name==='carPreference'||field.name==='carAny')){const draft=state.drafts[departureId];draft.cars=[...field.form.querySelectorAll('[name="carPreference"]:checked')].map(input=>input.value);draft.carAny=!!field.form.elements.carAny?.checked;if(draft.carAny)draft.cars=[];for(const input of field.form.querySelectorAll('[name="carPreference"]')){input.disabled=draft.carAny;if(draft.carAny)input.checked=false;}if(field.name==='carAny'&&draft.carAny){const event=state.events.find(item=>item.id===state.currentEventId),departure=event?.departures.find(item=>item.id===departureId);if(departure)advanceRegistration(event,departure,1);}}
});
document.addEventListener('endurance:refresh',()=>{refresh().catch(showError);});
// Registration panel: Enter moves to the next step, Escape or a click beside the panel closes it.
document.addEventListener('submit',event=>{const form=event.target;if(form.dataset.kind==='rally-event'&&form.dataset.step!=='4'){event.preventDefault();event.stopImmediatePropagation();form.querySelector('[data-rally-step="next"]')?.click();return;}if(form.matches?.('[data-kind="registration"].registration-stepper,[data-kind="event"].event-stepper')&&form.dataset.step!==(form.dataset.lastStep||'4')){event.preventDefault();event.stopImmediatePropagation();form.querySelector('.registration-next')?.click();}},true);
document.addEventListener('click',event=>{if(event.target.matches?.('.fold-registration'))event.target.querySelector('.registration-close-button')?.click();});
document.addEventListener('keydown',event=>{if(event.key!=='Escape'||document.querySelector('[data-ux-error-modal]'))return;document.querySelector('.fold-registration:not([hidden]) .registration-close-button, .form-sheet [data-action="close-form"]')?.click();});
document.addEventListener('toggle',event=>{const details=event.target;if(!(details instanceof HTMLDetailsElement)||!details.isConnected||!details.matches('.crew-unified-card[data-crew],.crew-management-accordion[data-crew]'))return;state.crewManuallyClosed??=new Set();if(details.open){state.crewManuallyClosed.delete(details.dataset.crew);state.crewManagementOpen.add(details.dataset.crew);}else{state.crewManuallyClosed.add(details.dataset.crew);state.crewManagementOpen.delete(details.dataset.crew);}},true);
// Keyboard on a button of a start's heading (inside <summary>): the button acts, the start does not fold or unfold.
const inSummary=target=>target?.matches?.('summary button, summary [role="button"]');
document.addEventListener('keydown',event=>{if((event.key===' '||event.key==='Enter')&&inSummary(event.target)){event.preventDefault();if(!event.repeat)event.target.click();}},true);
document.addEventListener('keyup',event=>{if(event.key===' '&&inSummary(event.target))event.preventDefault();},true);
// Closing a window (registration, form, error) gives the focus back to the button that opened it, once the page is
// drawn again: a keyboard user goes on where they were instead of starting from the top of the page.
const CLOSERS=new Set(['close-registration','close-form','dismiss-error']);
let opener=null;
const locate=target=>['action','departure','id','round','mode'].map(key=>target.dataset[key]!==undefined?`[data-${key}="${CSS.escape(target.dataset[key])}"]`:'').join('');
function restoreFocus(){const selector=opener;opener=null;if(!selector)return;requestAnimationFrame(()=>{const back=document.querySelector(selector);if(back&&!back.closest('[hidden]'))back.focus({preventScroll:false});});}
document.addEventListener('click',async event=>{const target=event.target.closest?.('[data-action]');if(!target||target.disabled)return;if(target.dataset.action==='edit-crew')return;event.preventDefault();if(state.busy&&target.dataset.action!=='dismiss-error')return;const action=target.dataset.action;if(!CLOSERS.has(action)&&!target.closest('[role="dialog"],[role="alertdialog"],.form-sheet'))opener=locate(target);state.busy=true;target.disabled=true;try{await perform(action,target);if(CLOSERS.has(action))restoreFocus();}catch(error){showError(error);}finally{state.busy=false;if(target.isConnected)target.disabled=false;if(document.getElementById('departureFields'))void loadEventForm().then(mod=>mod.updateRemoveButtons());}});
// The organisers' season (EVENT TDZ calendar): its first month and length.
document.addEventListener('submit',async event=>{const form=event.target;if(!form.matches?.('[data-season-form]'))return;event.preventDefault();if(state.busy)return;state.busy=true;
  try{state.tdzSeason=await api('/api/community/season','PUT',{start:form.elements.seasonStart.value,months:Number(form.elements.seasonMonths.value),version:state.tdzSeason?.version||0});state.calendarSeasonOpen=false;state.calendarShift=0;state.calendarMonth=null;if(fusedTdzHome()&&state.page==='week')renderTdzCalendar('Saison enregistrée.');else renderHome('Saison enregistrée.');}
  catch(error){showError(error);}finally{state.busy=false;}});
document.addEventListener('submit',async event=>{const form=event.target;if(!form.dataset.kind)return;event.preventDefault();if(state.busy)return;state.busy=true;const submit=form.querySelector('[type="submit"]');if(submit)submit.disabled=true;try{if(form.dataset.kind==='event')await submitEvent(form);else if(form.dataset.kind==='rally-event')await (await loadRallyForm()).submitRallyEvent(form);else if(form.dataset.kind==='stream-event')await (await loadStreamForm()).submitStreamEvent(form);else if(form.dataset.kind==='stream-pick')await (await loadStreamLink()).submitStreamPick(form);else if(form.dataset.kind==='solo-event')await (await loadSoloForm()).submitSoloEvent(form);else if(form.dataset.kind==='registration'){const departureId=form.dataset.departure;const result=await submitRegistration(form,api);if(!(await finishPendingCrewJoin(departureId,result.id)))await refreshAfterSave(result.notice||'Inscription enregistrée.');}}catch(error){showError(error);}finally{state.busy=false;if(submit?.isConnected)submit.disabled=false;}});
document.addEventListener('error',event=>{const image=event.target;if(image instanceof HTMLImageElement&&image.matches('.circuit-visual img'))image.remove();},true);
setInterval(()=>document.querySelectorAll('[data-countdown]').forEach(element=>{element.textContent=countdown(Number(element.dataset.countdown));}),1000);

async function focusEventTarget(event,departure,route){
  if(route.view==='availability'&&state.user&&(event.departures||[]).some(d=>(d.availability||[]).some(reg=>reg.mine&&reg.status!=='unavailable'))){
    const button=document.querySelector('[data-action="category-entry-open"]');
    if(button){openCategoryEntry(event);return;}
  }
  if(departure&&route.registrationId&&Number(departure.startsAt)>Date.now()){
    const reg=(departure.availability||[]).find(item=>item.id===route.registrationId);
    if(reg?.canEdit){await perform('edit-registration',{dataset:{departure:departure.id,id:reg.id}});return;}
  }
  if(!departure)return;
  requestAnimationFrame(()=>{
    const start=document.getElementById('departure-'+departure.id);
    if(!start)return;
    for(let fold=start.closest('details');fold;fold=fold.parentElement?.closest('details'))fold.open=true;
    goToDeparture(departure.id);
    const crew=route.crewId?start.querySelector('[data-crew-id="'+CSS.escape(route.crewId)+'"]'):null;
    if(crew?.matches('details'))crew.open=true;
    (crew||(route.view==='crews'?start.querySelector('.ux-course-crews-block'):null)||start).scrollIntoView({block:'center',behavior:scrollBehavior()});
  });
}

async function start(){
  try{const authError=new URLSearchParams(location.search).get('auth');if(authError){history.replaceState(null,'',location.pathname);state.flash='La connexion Discord n’a pas abouti. Tu peux réessayer.';}await load();renderNav();installRouter({renderReviewsPage,renderHome,renderEvent,renderMyEntries,renderWeek,renderCrewsPage,renderTimeAttack,renderLmuWeeklySolo,renderEventForm:renderEventFormLazy,focusEventTarget});await applyRoute(routeFromLocation(),state.flash);installAutoRefresh(refresh);}catch(error){app.innerHTML='<h1 class="page-title">ENDURANCE MANAGER</h1>';showError(error);}
}
start();


// « Je streame une course publique » (stream-link.mjs): an endurance opens the streamer's entry, « Je streame ce départ »
// ticked with the chosen times; an event he created or streams, with « Je roule », enters him (one click when nothing to choose).
export function openEntryWindow(eventId,departureId,{stream=null}={}){
  const event=state.events.find(item=>item.id===eventId),departure=event?.departures?.find(item=>item.id===departureId);
  if(!event||!departure)return false;
  state.page='event';state.currentEventId=event.id;state.selectedDepartureId=departure.id;state.eventSection='race';state.pendingCrewJoin=null;
  // « Inscription par catégorie »: skip its two-button gate, the streamer goes straight to this start's entry.
  state.categoryEntryPeek=event.id;
  const draft=draftFor(departure);if(stream)draft.stream=stream;
  state.registrationOpen.add(departure.id);renderEvent();revealRegistration(departure.id);
  return true;
}
document.addEventListener('endurance:stream-entry',event=>{const {eventId,departureId,times}=event.detail;try{openEntryWindow(eventId,departureId,{stream:times});}catch(error){showError(error);}});
document.addEventListener('endurance:enter-created',async event=>{
  const {eventId,departureId,quiet}=event.detail,race=state.events.find(item=>item.id===eventId),departure=race?.departures?.find(item=>item.id===departureId);
  if(!race||!departure)return;
  try{
    if(canEnterInOneClick(race,departure)){await enterInOneClick(race,departure,api);state.page=quiet?state.page:'event';if(!quiet)state.currentEventId=race.id;await refreshAfterSave(quiet?'Stream annoncé, tu es inscrit.':'Tu es inscrit.');return;}
    openEntryWindow(eventId,departureId);
  }catch(error){showError(error);}
});
