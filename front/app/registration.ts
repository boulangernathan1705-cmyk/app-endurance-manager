import type {Crew, Departure, RaceEvent, Registration, Round, Row} from '../types.ts';
import {contextHelpMarker as helpContext} from './core.ts';
import {isGrindfest,streamersOf} from '../../shared/grindfest.ts';
import {streamerChoice} from './grindfest.ts';
import {isSolo,ANY_CATEGORY,soloCounts,eventCircuitName} from './solo.ts';
import {raceHourLabel,raceEndLabel,raceDayGroups,LONG_RACE_HOURS} from '../timeline.ts';
import {shortDateLabel,timeLabel,weekdayLabel} from '../dates.ts';
import {durationLabel,eventMinutes,driverChangeRequired} from '../../shared/duration.ts';
import {isAdmin,state,esc,pilotNameTip,button,carPreferenceChoices,registrationCarLabel,renderAvailabilityTimeline,notifyRender,logo,categories,communityTag,entryCommunities,communityChoice,linkEventId} from './core.ts';
import {getLocale} from '../i18n.ts';
import {timeInput} from './solo-form-fields.ts';
import {streamIcon} from './stream-mark.ts';
import {entryStreamEndWrong,streamSpan,streamUrl} from '../../shared/stream.ts';
import {raceFinishAt} from '../../shared/duration.ts';
import {hoursAxis,hoursBar,hoursText} from './crews-page.ts';
import {addPreferred,preferredPilotField} from './registration-preferences.ts';

// The player's own entries (on an official race, possibly made with another of his communities).
export function ownRegistrations(departure: Departure) { return departure.availability.filter((reg: Registration) => reg.mine); }
export function ownRegistration(departure: Departure) { return ownRegistrations(departure)[0]; }
export function registrationDraft(reg: Row) {
  return {name:reg.name,gameName:reg.gameName||'',streamerId:reg.streamerId||'',category:reg.category,cars:reg.cars||[],carAny:!!reg.carAny,status:reg.status,preferredPilot:reg.preferredPilot||'',comment:reg.comment||'',stream:reg.streamTime?{start:reg.streamTime,end:reg.streamEnd||''}:null,soloDriver:!!reg.soloDriver,id:reg.id,version:reg.version,participantId:reg.participantId,participantUserId:reg.participantUserId||null,discordLinked:!!reg.discordLinked,mine:reg.mine,forOther:!reg.mine,manualOther:!reg.mine&&!reg.participantUserId&&!reg.discordLinked,communityId:reg.community?.id||''};
}
// Official race: the player first chooses the community he enters with (one of his, when he has several).
// Solo event with nothing to choose (no category): one click enters the pilot, no form.
export function canEnterInOneClick(event: RaceEvent,departure: Departure){
  return Boolean(isSolo(event)&&!isGrindfest(event)&&state.user?.name&&!soloRounds(event).length&&!ownRegistrations(departure).length&&!(event.official&&entryCommunities().length>1));
}
export async function enterInOneClick(event: RaceEvent,departure: Departure,api: any){
  return api(`/api/races/${event.id}/departures/${departure.id}/registrations`,'POST',{name:state.user!.name.slice(0,32),choices:[],forOther:false});
}
export function needsCommunityChoice(event: RaceEvent,departure: Departure,stateDraft: Row){
  return Boolean(event.official&&state.user&&!stateDraft.id&&!stateDraft.forOther&&stateDraft.mode!=='category'&&!stateDraft.communityId&&entryCommunities().length>1&&!ownRegistrations(departure).length);
}
// Vision pilote: nothing is chosen for him. Opened from a link of a community's Discord (the race's address), that
// community is ticked and he confirms it.
function renderCommunityStep(departure: Departure,stateDraft: Row){
  const suggested=entryCommunities().find(item=>item.id===stateDraft.suggestedCommunityId);
  const help=suggested?`Tu viens du Discord ${suggested.shortName||suggested.name} : confirme ou change.`:'Course officielle : chaque pilote y court avec l’une de ses communautés, et rejoint les équipages de celle-ci.';
  return `<form class="form-section registration-form registration-stepper" data-kind="registration" data-departure="${departure.id}" data-step="0"${suggested?` data-selected-community="${esc(suggested.id)}"`:''}>
<p class="registration-step-label">Étape 1 · Communauté</p>
${communityChoice(entryCommunities(),{action:'registration-community',attrs:`data-departure="${departure.id}"`,selected:suggested?.id||'',help})}
<div class="registration-step-nav">${button('registration-community-confirm','Continuer',`data-departure="${departure.id}"${suggested?'':' disabled'}`,'primary-button registration-next')}</div>
</form>`;
}
// Community of the entry, above its first step (changeable until it is saved).
function communityLine(event: RaceEvent,departure: Departure,stateDraft: Row){
  if(!event.official||!stateDraft.communityId)return '';
  const community=entryCommunities().find(item=>item.id===stateDraft.communityId);
  if(!community)return '';
  const change=!stateDraft.id&&stateDraft.mode!=='category'&&!state.pendingCrewJoin&&entryCommunities().length>1?button('registration-community','Changer',`data-departure="${departure.id}" data-community=""`,'link-button'):'';
  return `<p class="registration-community-line"><span>Communauté</span>${communityTag({community})}<strong>${esc(community.name)}</strong>${change}</p>`;
}
export function draftFor(departure: Departure) {
  if (!state.drafts[departure.id]) {
    const mine=ownRegistration(departure);
    state.drafts[departure.id]=mine ? registrationDraft(mine) : {name:state.user?.name?.slice(0,32)||state.pilotName,category:'',cars:[],carAny:false,status:'',preferredPilot:'',soloDriver:false,id:null,version:null,forOther:false};
    // One community: it is his. Several: he chooses (the address's one ticked when he came from its Discord link).
    const choices=entryCommunities(),here=choices.some(community=>community.id===state.community?.id);
    if(!mine&&state.user&&here&&choices.length===1)state.drafts[departure.id].communityId=state.community!.id;
    else if(!mine&&state.user&&here&&linkEventId===state.currentEventId)state.drafts[departure.id].suggestedCommunityId=state.community!.id;
  }
  return state.drafts[departure.id];
}

// A pilot's card: his hours as a thin bar under the hours of the race, as in the crews.
export function renderRegistration(reg: Registration & {groupCategories?: string[]},departure: Departure,event: RaceEvent,showCarPreference=true) {
  const locked=departure.startsAt<=Date.now();
  const origin=reg.addedByName?` <span class="registration-origin-info" title="Inscription ajoutée par ${esc(reg.addedByName)}" aria-label="Inscription ajoutée par ${esc(reg.addedByName)}">ⓘ</span>`:'';
  const timeline=reg.status==='unavailable'?'':`<div class="pilot-hours">${hoursAxis(event,departure)}${hoursBar(event,departure,reg)}<small>${esc(hoursText(event,departure,reg))}</small></div>`;
  // One card per pilot: his entries in several categories on this start show together.
  const cats=reg.groupCategories||(reg.category?[reg.category]:[]);
  return `<div class="pilot-row${reg.mine?' ux-current-pilot':''}"><div class="pilot-main"><span class="pilot-name" ${pilotNameTip(reg)}>${communityTag(reg)}${esc(reg.name)}${origin}</span>${reg.soloDriver?'<span class="solo-driver-badge" data-tip="Fait la course seul, sans équipier.">SOLO</span>':''}<span class="pilot-category-logo${cats.length>1?' is-several':''}" title="${esc(cats.join(' ou ')||'Catégorie')}" aria-label="${esc(cats.join(' ou ')||'Catégorie')}">${cats.length?cats.map((category: string)=>logo(category)).join(''):'—'}</span>${showCarPreference?`<span class="pilot-car">${esc(registrationCarLabel(reg))}</span>`:''}${reg.status==='unavailable'?'<span class="registration-status">Indisponible</span>':''}${reg.preferredPilot?`<span class="pilot-preference">Souhaite rouler avec : <strong>${esc(reg.preferredPilot)}</strong></span>`:''}${reg.comment?`<span class="pilot-preference pilot-comment">« ${esc(reg.comment)} »</span>`:''}${reg.streamTime?`<span class="pilot-preference">📺 Stream ${esc(streamSpan(reg.streamTime,reg.streamEnd))}</span>`:''}</div>${timeline}${reg.canEdit&&!locked?button('edit-registration','Modifier',`data-id="${reg.id}" data-departure="${departure.id}"`,'edit-button ux-pilot-edit'):''}</div>`;
}

function identityFields(stateDraft: Row,departure: Departure,categoryMode: boolean,manualOther: boolean,linkedOther: boolean,guestSelf: boolean,withPreferred=true) {
  if(categoryMode)return '';
  const fields=[];
  if(!stateDraft.id&&stateDraft.forOther&&state.user){
    const options=state.participants.filter(participant=>participant.id!==state.user?.id);
    const english=getLocale()==='en';
    const manualSelected=manualOther&&!linkedOther;
    fields.push(`<label class="registration-identity-field"><span class="form-label">Pilote</span><select name="participant" data-departure="${departure.id}" required><option value="" disabled ${!linkedOther&&!manualSelected?'selected':''}>${english?'Choose a driver':'Choisir un pilote'}</option>${options.map(participant=>`<option value="${esc(participant.id)}" ${stateDraft.participantUserId===participant.id?'selected':''}>${esc(participant.name)}</option>`).join('')}<option value="__manual__" ${manualSelected?'selected':''}>${english?'Other driver':'Autre pilote'}</option></select></label>`);
  } else if(stateDraft.forOther&&linkedOther) fields.push(`<div class="registration-identity-field registration-identity-readonly"><span class="form-label">Pilote</span><strong>${esc(stateDraft.name||'Pilote Discord')}</strong></div>`);
  if(manualOther||guestSelf) fields.push(`<label class="registration-identity-field"><span class="form-label">${manualOther?'Pseudo de l’autre pilote':'Pseudo pilote'}</span><input name="pilotName" data-departure="${departure.id}" value="${esc(stateDraft.name)}" maxlength="32" required autocomplete="nickname"></label>`);
  if(withPreferred)fields.push(preferredPilotField(stateDraft,departure));
  if(!fields.length)return '';
  return `<div class="registration-identity-grid ${stateDraft.forOther?'is-other':'is-self'}">${fields.join('')}</div>`;
}

function registrationContext(event: RaceEvent,departure: Departure,stateDraft: Row) {
  const selected=departure.availability.find((reg: Registration)=>reg.id===stateDraft.id);
  const same=departure.availability.filter((reg: Registration)=>stateDraft.participantId&&reg.participantId===stateDraft.participantId);
  const assigned=(departure.crews||[]).some((crew: Crew)=>crew.registrationIds.some((id: string)=>same.some((reg: Registration)=>reg.id===id)));
  const source=selected||same[0]||(!stateDraft.forOther?ownRegistrations(departure)[0]:null);
  const canAdd=!!source&&!assigned&&stateDraft.mode!=='category'&&event.categories.some((category: string)=>!same.some((reg: Registration)=>reg.category===category));
  return {selected,same,assigned,source,canAdd};
}

function renderAddCategoryAction(event: RaceEvent,departure: Departure,stateDraft: Row) {
  if(isSolo(event))return '';
  const {source,canAdd}=registrationContext(event,departure,stateDraft);
  return canAdd?button('new-registration','Ajouter une catégorie',`data-departure="${departure.id}" data-mode="category" data-registration="${source.id}"`,'secondary-button registration-nav-button category-add-button'):'';
}

export function renderRegistrationForm(event: RaceEvent,departure: Departure,stateDraft=draftFor(departure)) {
  const duration=event.durationHours||6;
  const {selected,same,assigned,source}=registrationContext(event,departure,stateDraft);
  const contextName=stateDraft.name||source?.name||(!stateDraft.forOther?state.user?.name:'')||'';
  const categoryMode=stateDraft.mode==='category'; const otherMode=stateDraft.forOther&&!categoryMode;
  const linkedOther=stateDraft.forOther&&!!(stateDraft.participantUserId||stateDraft.discordLinked);
  const manualOther=stateDraft.forOther&&!linkedOther&&!categoryMode&&!!stateDraft.manualOther; const guestSelf=!stateDraft.forOther&&!state.user;
  const title=registrationTitle(event,departure,stateDraft);
  const banner=categoryMode?`<div class="registration-context-banner category"><span>AJOUT D’UNE CATÉGORIE</span><strong>${esc(contextName||'Pilote')}</strong></div>`:otherMode?`<div class="registration-context-banner other"><span>${stateDraft.id?'INSCRIPTION GÉRÉE':'AUTRE PILOTE'}</span>${contextName?`<strong>${esc(contextName)}</strong>`:''}</div>`:(contextName||state.user?.name?`<div class="registration-context-banner self"><span>PILOTE</span><strong>${esc(contextName||state.user!.name)}</strong></div>`:'');
  return `<form class="form-section registration-form" data-kind="registration" data-departure="${departure.id}"><h3 class="form-title">${title}</h3>${banner}${identityFields(stateDraft,departure,categoryMode,manualOther,linkedOther,guestSelf)}<div class="registration-choices"><span class="form-label">Heures de présence (${durationLabel(eventMinutes(event))})</span><p class="availability-hint">Clique sur les créneaux où tu es disponible.</p>${renderAvailabilityTimeline({departure,duration,status:stateDraft.status,interactive:true,label:'Heures de présence'})}<div class="special-availability">${button('availability','TOUTE LA COURSE',`data-departure="${departure.id}" data-value="whole" aria-pressed="${stateDraft.status==='whole'}"`,`special-button whole ${stateDraft.status==='whole'?'active':''}`)}</div></div>${stateDraft.status==='unavailable'?'':`<div class="category-area"><span class="form-label">Catégorie</span><div class="categories">${event.categories.map((category: string)=>button('category',`${logo(category)}<span>${esc(category)}</span>`,`data-departure="${departure.id}" data-value="${esc(category)}" ${((assigned&&stateDraft.id&&!categoryMode&&category!==stateDraft.category)||same.some((reg: Registration)=>reg.id!==stateDraft.id&&reg.category===category))?'disabled':''} aria-pressed="${stateDraft.category===category}"`,`category-button ${categories[category]?.css||''} ${stateDraft.category===category?'active':''}`)).join('')}</div>${stateDraft.category?carPreferenceChoices(stateDraft.category,stateDraft.cars,stateDraft.carAny):''}</div>`}<div class="save-row"><button type="submit" class="save-button">${stateDraft.id?'ENREGISTRER':stateDraft.forOther?'INSCRIRE LE PILOTE':'S’INSCRIRE'}</button>${stateDraft.id?button('delete-registration',stateDraft.forOther?'Supprimer l’inscription':'Se désinscrire',`data-id="${stateDraft.id}" data-departure="${departure.id}"`,'danger-button'):''}</div></form>`;
}

// Step-by-step version of the same form, used in the registration panel of a departure:
// 1 identity + category and its cars (Nathan 2026-12-21: the cars of the category show under it), 2 hours, 3 summary. Every field stays in the form (hidden steps
// are only hidden), so submitRegistration reads it exactly like the one-page form.
// A race with other starts open to the same entry gets one more step before the summary: 4 other starts, 5 summary.
// Opened from the « Planning » page (plan-entry.mjs): the streamer's own window, the card on top, his stream with his hours.
const fromPlanning=(departure: Departure)=>state.page==='form'&&state.planEntry?.departureId===departure.id;
export const REGISTRATION_STEPS=['Catégorie et voiture','Heures de présence','Récapitulatif'];
export function registrationStep(stateDraft: Row,last=3){
  const step=Number(stateDraft.step)||(stateDraft.id?last:1);
  return Math.min(last,Math.max(1,step));
}
// "Je la fais tout seul": allowed everywhere; a warning when the race requires a driver change
// (always on LMU, iRacing races over 4 h unless the organizer decided otherwise).
function soloDriverNotice(event: RaceEvent,stateDraft: Row){
  if(!stateDraft.soloDriver)return '';
  return driverChangeRequired(event)
    ?'<p class="solo-driver-warning" role="alert"><span aria-hidden="true">⚠</span> Attention : changement de pilote obligatoire sur cette course. Si tu la fais en solo, ta course ne comptera pas au classement.</p>'
    :'<p class="solo-driver-note">Tu rouleras seul toute la course, sans équipier.</p>';
}
function hoursSummary(status: string,departure: Departure,duration: number){
  if(status==='whole')return `Toute la course (${durationLabel(Number(departure?.endsAt)?(departure.endsAt-departure.startsAt)/60000:duration*60)})`;
  const hours=String(status||'').split(',').filter(part=>/^h\d+$/.test(part)).map(part=>Number(part.slice(1))).sort((a,b)=>a-b);
  if(!hours.length)return 'Aucune heure choisie';
  // Same hour labels as the timeline (minutes of the start and clock changes included).
  const clock=(offset: number)=>offset===duration&&Number(departure.endsAt)?raceEndLabel(departure):raceHourLabel(departure,offset);
  const ranges=[];let first=hours[0],previous=first;
  // A long race names the day of each range: « sam. 16h–20h, dim. 8h–12h ».
  const days=duration>LONG_RACE_HOURS?raceDayGroups(departure,duration):[];
  const dayOf=(offset: number)=>days.length>1?`${days.find(group=>group.hours.includes(offset))?.short||''} `:'';
  for(const hour of [...hours.slice(1),null]){
    if(hour!==null&&hour===previous+1){previous=hour;continue;}
    ranges.push(`${dayOf(first-1)}${clock(first-1)}–${clock(previous)}`);first=hour!;previous=hour!;
  }
  // The last slot of a race with minutes is shorter (2 h 30: the third slot lasts 30 min).
  const total=Number(departure.endsAt)?(departure.endsAt-departure.startsAt)/60000:duration*60;
  return `${ranges.join(', ')} (${durationLabel(hours.reduce((sum,hour)=>sum+Math.max(0,Math.min(60,total-(hour-1)*60)),0))})`;
}
// Solo race: one step per round (category and car on the same screen), then the summary.
// draft.choices holds one {category,cars,carAny} per round; draft.solo is the number of rounds.
export function soloRounds(event: RaceEvent){
  const rounds: Partial<Round>[]=event.rounds?.length?event.rounds:[{circuit:event.circuit,durationMinutes:0,categories:event.categories}];
  const list=rounds.map(round=>({...round,categories:round.randomCategory?[]:round.categories?.length?round.categories:event.categories}));
  // No category offered (AMS2, ACE, or none ticked): a simple entry, straight to the summary, unless there are
  // several rounds (the pilot picks the ones he does).
  return list.length<2&&list.every((round)=>!round.categories?.length)?[]:list;
}
function initSoloDraft(event: RaceEvent,departure: Departure,stateDraft: Row){
  const rounds=soloRounds(event);
  stateDraft.solo=rounds.length;stateDraft.soloEvent=true;stateDraft.status='whole';
  stateDraft.gridfest=isGrindfest(event);
  if(!Array.isArray(stateDraft.choices)||stateDraft.choices.length!==rounds.length){
    const mine=stateDraft.id?(departure.availability||[]).find((reg: Registration)=>reg.id===stateDraft.id):null;
    const saved=mine?.roundChoices?.length?mine.roundChoices:mine?[{category:mine.category,cars:mine.cars||[],carAny:mine.carAny}]:[];
    // A round with a single category has it chosen already.
    stateDraft.choices=rounds.map((round: Row,index: number)=>saved[index]?.skip?{skip:true,category:ANY_CATEGORY,cars:[],carAny:true}:saved[index]&&round.categories.length?{...saved[index],cars:[...(saved[index].cars||[])]}:!round.categories.length?{category:ANY_CATEGORY,cars:[],carAny:true}:{category:round.categories.length===1?round.categories[0]:'',cars:[],carAny:true});
  }
  return rounds;
}
function soloChoiceLabel(choice: Row,round: Row){
  if(choice?.skip)return 'Ne fait pas cette manche';
  if(round&&!round.categories.length)return round.randomCategory?'Je la fais · catégorie aléatoire':'Je la fais';
  if(!choice?.category)return '—';
  if(choice.category===ANY_CATEGORY)return 'Peu importe';
  return `${logo(choice.category)} ${esc(choice.category)}`;
}
function renderSoloStepper(event: RaceEvent,departure: Departure,stateDraft: Row){
  const rounds=initSoloDraft(event,departure,stateDraft);
  const gridfest=stateDraft.gridfest;
  if(gridfest){delete stateDraft.onlyRound;stateDraft.choices.forEach((choice: Row)=>{choice.skip=false;if(!choice.category)choice.category=ANY_CATEGORY;});}
  // Opened from a round (« Manche 2 »): that round only; the others are entered on their own.
  const only=Number.isInteger(stateDraft.onlyRound)&&rounds[stateDraft.onlyRound],shown=only?[stateDraft.onlyRound]:rounds.map((_,index: number)=>index);
  stateDraft.solo=shown.length;stateDraft.shownRounds=shown;
  // Gridfest always starts with pilot + streamer, even when the round has no category to choose.
  const total=gridfest?Math.max(shown.length,1)+1:shown.length+1;
  const first=gridfest&&(!String(stateDraft.gameName||'').trim()||!stateDraft.streamerId)?1:stateDraft.id?total:1;
  const step=Math.min(Math.max(Number(stateDraft.step)||first,1),total);
  const linkedOther=stateDraft.forOther&&!!(stateDraft.participantUserId||stateDraft.discordLinked);
  const manualOther=stateDraft.forOther&&!linkedOther&&!!stateDraft.manualOther;
  const gameLabel=event.sim==='lmu'?'Nom sur LMU':'Nom en jeu';
  const identity=identityFields(stateDraft,departure,false,manualOther,linkedOther,false,false)+(gridfest?`<div class="registration-identity-grid"><label class="registration-identity-field"><span class="form-label">${gameLabel} <small>(obligatoire)</small></span><input name="gridfestGameName" data-departure="${departure.id}" value="${esc(stateDraft.gameName||'')}" maxlength="64" required autocomplete="off" placeholder="Nom exact affiché dans le jeu"></label></div>${streamerChoice(event,departure,stateDraft)}<p class="registration-step-help">Une seule inscription pour ${(event.rounds||[]).length>1?'toutes les manches':'la manche'}, avec le même streamer.</p>`:'');
  const stepName=(n: number)=>n===total?'Récapitulatif':rounds.length>1?`Manche ${shown[n-1]+1}`:'Catégorie';
  const pane=(n: number,content: string)=>`<section class="registration-step" data-step="${n}" ${n===step?'':'hidden'}>${content}</section>`;
  const roundPane=(index: number,position: number)=>{
    const round=rounds[index],n=position+1;
    const choice=stateDraft.choices[index];
    // A single category is already chosen: no question, straight to the cars.
    const single=round.categories.length===1;
    const buttons=(single?[]:[...round.categories,ANY_CATEGORY]).map(category=>{
      const any=category===ANY_CATEGORY,active=choice.category===category;
      const label=any?`<span class="solo-any-logo" aria-hidden="true">✱</span><span class="registration-category-copy"><strong>Peu importe</strong><small>N’importe quelle catégorie</small></span>`:`${logo(category)}<span class="registration-category-copy"><strong>${esc(category)}</strong></span>`;
      return button('solo-category',label,`data-departure="${departure.id}" data-round="${index}" data-value="${esc(category)}" aria-pressed="${active}"`,`category-button ${any?'':categories[category]?.css||''} ${active?'active':''}`);
    }).join('');
    // Several rounds: the pilot does this one or not.
    const toggle=!gridfest&&rounds.length>1&&!only?`<div class="solo-round-toggle" role="group" aria-label="Manche ${index+1}">${[false,true].map(skip=>button('solo-skip',skip?'Je ne la fais pas':'Je la fais',`data-departure="${departure.id}" data-round="${index}" data-value="${skip?1:0}" aria-pressed="${!!choice.skip===skip}"`,`secondary-button ${!!choice.skip===skip?'active':''}`)).join('')}</div>`:'';
    const heading=rounds.length>1?`<p class="solo-round-heading">Manche ${index+1} · ${esc(eventCircuitName(event,round.circuit!))}${round.durationMinutes?` · ${round.durationMinutes} min`:''}</p>${toggle}`:'';
    if(choice.skip)return pane(n,`${n===1?communityLine(event,departure,stateDraft)+identity:''}${heading}<p class="registration-step-help">${stateDraft.forOther?'Ce pilote ne fait pas':'Tu ne fais pas'} cette manche.</p>`);
    // Random circuit and category: nothing to choose for this round.
    if(!round.categories.length)return pane(n,`${n===1?communityLine(event,departure,stateDraft)+identity:''}${heading}${round.randomCategory?'<p class="registration-step-help">Circuit et catégorie aléatoires : rien à choisir pour cette manche.</p>':''}`);
    return pane(n,`${n===1?communityLine(event,departure,stateDraft)+identity:''}${heading}${single?`<p class="solo-single-category">${logo(round.categories[0])}<strong>${esc(round.categories[0])}</strong></p>`:`<div class="category-area"><span class="form-label">Dans quelle catégorie ${stateDraft.forOther?'ce pilote veut-il':'veux-tu'} rouler ?</span><div class="categories registration-category-list">${buttons}</div></div>`}`);
  };
  const summaryRow=(n: number,label: string,value: unknown)=>`<button type="button" class="registration-summary-row" data-action="registration-step" data-departure="${departure.id}" data-step="${n}" data-edit="true"><span>${label}</span><strong>${value}</strong><em>Modifier</em></button>`;
  const pilot=stateDraft.name||(!stateDraft.forOther?state.user?.name:'')||'';
  const {confirmed,waiting,capacity}=soloCounts(event,departure);
  const waitNotice=!isGrindfest(event)&&!stateDraft.id&&capacity&&confirmed>=capacity?`<p class="solo-wait-notice">La course est complète : ${stateDraft.forOther?'ce pilote sera':'tu seras'} en liste d’attente (${waiting+1}${waiting===0?'er':'e'}). En cas de désistement, la place revient automatiquement au premier en attente.</p>`:'';
  const streamer=gridfest?streamersOf(event).find(item=>item.id===stateDraft.streamerId):null;
  const gridSummary=gridfest?summaryRow(1,gameLabel,esc(stateDraft.gameName||'À compléter'))+summaryRow(1,'Streamer',esc(streamer?.name||'À choisir')):'';
  const summary=`<div class="registration-summary">${pilot?`<div class="registration-summary-row is-static"><span>Pilote</span><strong>${esc(pilot)}</strong></div>`:''}${gridSummary}${shown.map((index: number,position: number)=>summaryRow(position+1,rounds.length>1?`Manche ${index+1}`:'Catégorie',soloChoiceLabel(stateDraft.choices[index],rounds[index]))).join('')}</div>${waitNotice}${stateDraft.id&&!only?`<div class="registration-danger-zone">${button('delete-registration',stateDraft.forOther?'Supprimer l’inscription':'Se désinscrire',`data-id="${stateDraft.id}" data-departure="${departure.id}"`,'danger-button')}</div>`:''}`;
  const next=step<total?button('registration-step',stateDraft.returnToSummary?'Revenir au récapitulatif':'Continuer',`data-departure="${departure.id}" data-step="${stateDraft.returnToSummary?total:step+1}"`,'primary-button registration-next'):`<button type="submit" class="save-button registration-next">${stateDraft.id?'ENREGISTRER':stateDraft.forOther?'INSCRIRE LE PILOTE':'JE PARTICIPE'}</button>`;
  return `<form class="form-section registration-form registration-stepper" data-kind="registration" data-departure="${departure.id}" data-step="${step}" data-last-step="${total}">
<div class="registration-progress" aria-hidden="true">${Array.from({length:total},(_,index)=>`<span class="${index<step?'done':''}"></span>`).join('')}</div>
<p class="registration-step-label">Étape ${step} sur ${total} · ${step===1&&gridfest?'Pilote et streamer':step===1&&identity?(rounds.length?'Pilote et catégorie':'Pilote'):stepName(step)}</p>
${shown.map(roundPane).join('')}
${gridfest&&!rounds.length?pane(1,communityLine(event,departure,stateDraft)+identity):''}
${pane(total,`${rounds.length||gridfest?'':communityLine(event,departure,stateDraft)+identity}${summary}`)}
<div class="registration-step-nav">${step>1?button('registration-step','Retour',`data-departure="${departure.id}" data-step="${step-1}"`,'secondary-button registration-back'):''}${next}</div>
</form>`;
}
// A new entry of one's own on a race with several starts: the same entry can be added to other starts.
export function otherStartsFor(event: RaceEvent,departure: Departure,stateDraft: Row){
  if(stateDraft.id||stateDraft.forOther||stateDraft.mode==='category'||stateDraft.status==='unavailable'||!stateDraft.category)return [];
  return (event.departures||[]).filter((item: Row)=>item.id!==departure.id&&!item.tbd&&Number(item.startsAt)>Date.now()
    &&!(item.availability||[]).some((reg: Registration)=>reg.mine&&reg.category===stateDraft.category))
    .sort((a: Row,b: Row)=>Number(a.startsAt)-Number(b.startsAt));
}
const startLabel=(item: Row)=>`${weekdayLabel(item.startsAt)} ${String(item.time||'').replace(/^0?(\d+):00$/,'$1h').replace(':','h')}`;
// Three steps (category and cars, hours, summary): the other starts of the race are offered in the summary
// (Nathan 2026-11-03, one screen less; 2026-12-21, category and cars on one screen).
export function lastRegistrationStep(){return 3;}
function otherStartsField(event: RaceEvent,departure: Departure,stateDraft: Row){
  const starts=otherStartsFor(event,departure,stateDraft);
  if(!starts.length)return '';
  const chosen=new Set(stateDraft.copyDepartures||[]);
  return `<fieldset class="registration-other-starts"><legend class="form-label">Ajouter d’autres horaires ?</legend><p class="registration-step-help">Même catégorie, mêmes voitures et même présence.</p><div class="registration-other-starts-list">${starts.map((item: Row)=>`<label class="registration-other-start"><input type="checkbox" name="copyDeparture" value="${item.id}" data-departure="${departure.id}" ${chosen.has(item.id)?'checked':''}><span>${esc(startLabel(item))}</span></label>`).join('')}</div></fieldset>`;
}
// « Je streame ce départ » (Nathan 2026-11-02): an admin entering himself says he streams this start, from the start to
// the finish by default; the morning poster then pings @everyone, and the week shows 📺 with the community's link.
const paris=(at: number)=>new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(at);
// The community's streamer (« Nom du streamer » in Admin › Discord) too, admin or not.
export const canStream=(event: RaceEvent,stateDraft: Row)=>Boolean(state.user&&(isAdmin()||state.mayStream)&&!stateDraft.forOther&&!isSolo(event));
export function defaultStream(event: RaceEvent,departure: Departure){
  const start=Number(departure.startsAt);
  return Number.isFinite(start)?{start:paris(start),end:paris(raceFinishAt(start,eventMinutes(event)))}:{start:'21:00',end:''};
}
function streamField(event: RaceEvent,departure: Departure,stateDraft: Row){
  if(!canStream(event,stateDraft))return '';
  const on=Boolean(stateDraft.stream),times=stateDraft.stream||defaultStream(event,departure),url=streamUrl(state.communityStreamUrl);
  return `<div class="registration-stream" data-registration-stream data-departure="${departure.id}"><label class="registration-other-start"><input type="checkbox" name="registrationStream" data-departure="${departure.id}" ${on?'checked':''}><span>${streamIcon(url||'')}Je streame ce départ</span></label>
    <div data-registration-stream-times ${on?'':'hidden'}><div class="solo-form-row">${timeInput('registrationStreamStart','Début du stream',times.start)}${timeInput('registrationStreamEnd','Fin du stream',times.end)}</div>
    <p class="registration-step-help stream-choice-link">${url?`Lien : <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url.replace(/^https:\/\/(www\.)?/,''))}</a>`:'Aucun lien de stream réglé : ajoute-le dans Administration › Discord.'}</p></div></div>`;
}
export function checkEntryStream(event: RaceEvent,draft: Row){if(draft.stream&&entryStreamEndWrong(draft.stream.start,draft.stream.end,eventMinutes(event)))throw Error('La fin du stream doit être après son début.');}
const clockValue=(box: HTMLElement,name: string)=>{const clock=box.querySelector(`[name="${name}"]`)?.closest('[data-clock]');return clock?`${clock.querySelector('[data-clock-hour]').value}:${clock.querySelector('[data-clock-minute]').value}`:'';};
function syncStreamDraft(box: HTMLElement){
  const draft=state.drafts[box.dataset.departure];if(!draft)return;
  const on=box.querySelector('[name="registrationStream"]').checked;
  box.querySelector('[data-registration-stream-times]').hidden=!on;
  draft.stream=on?{start:clockValue(box,'registrationStreamStart'),end:clockValue(box,'registrationStreamEnd')}:null;
}
if(typeof document!=='undefined')document.addEventListener('change',event=>{
  const box=event.target!.closest?.('[data-registration-stream]');if(box)syncStreamDraft(box);
});
export function renderSteppedRegistration(event: RaceEvent,departure: Departure,stateDraft=draftFor(departure)) {
  if(needsCommunityChoice(event,departure,stateDraft))return renderCommunityStep(departure,stateDraft);
  if(isSolo(event))return renderSoloStepper(event,departure,stateDraft);
  const last=lastRegistrationStep();
  const duration=event.durationHours||6,step=registrationStep(stateDraft,last);
  const planning=fromPlanning(departure)&&canStream(event,stateDraft),steps=planning?[REGISTRATION_STEPS[0],'Stream et présence',REGISTRATION_STEPS[2]]:REGISTRATION_STEPS;
  const {same,assigned}=registrationContext(event,departure,stateDraft);
  const categoryMode=stateDraft.mode==='category';
  const linkedOther=stateDraft.forOther&&!!(stateDraft.participantUserId||stateDraft.discordLinked);
  const manualOther=stateDraft.forOther&&!linkedOther&&!categoryMode&&!!stateDraft.manualOther; const guestSelf=!stateDraft.forOther&&!state.user;
  const pane=(n: number,content: string)=>`<section class="registration-step" data-step="${n}" ${n===step?'':'hidden'}>${content}</section>`;
  const categoryButtons=event.categories.map((category: string)=>{
    const disabled=(assigned&&stateDraft.id&&!categoryMode&&category!==stateDraft.category)||same.some((reg: Registration)=>reg.id!==stateDraft.id&&reg.category===category);
    const count=departure.availability.filter((reg: Registration)=>reg.category===category&&reg.status!=='unavailable').length;
    return button('category',`${logo(category)}<span class="registration-category-copy"><strong>${esc(category)}</strong><small>${count} inscrit${count>1?'s':''}</small></span>`,`data-departure="${departure.id}" data-value="${esc(category)}" ${disabled?'disabled':''} aria-pressed="${stateDraft.category===category}"`,`category-button ${categories[category]?.css||''} ${stateDraft.category===category?'active':''}`);
  }).join('');
  const identity=identityFields(stateDraft,departure,categoryMode,manualOther,linkedOther,guestSelf,false);
  const summaryRow=(n: number,label: string,value: unknown)=>`<button type="button" class="registration-summary-row" data-action="registration-step" data-departure="${departure.id}" data-step="${n}" data-edit="true"><span>${label}</span><strong>${value}</strong><em>Modifier</em></button>`;
  const cars=stateDraft.carAny?'Peu importe':(stateDraft.cars||[]).length?esc(stateDraft.cars.join(', ')):'—';
  const pilot=stateDraft.name||(!stateDraft.forOther?state.user?.name:'')||'';
  // « Continuer » on every step (Nathan 2026-12-21): a choice never moves on by itself, the pilot checks it first.
  const next=step<last?button('registration-step',stateDraft.returnToSummary?'Revenir au récapitulatif':'Continuer',`data-departure="${departure.id}" data-step="${stateDraft.returnToSummary?last:step+1}"`,'primary-button registration-next'):`<button type="submit" class="save-button registration-next">${stateDraft.id?'ENREGISTRER':stateDraft.forOther?'INSCRIRE LE PILOTE':'VALIDER MON INSCRIPTION'}</button>`;
  return `<form class="form-section registration-form registration-stepper" data-kind="registration" data-departure="${departure.id}" data-step="${step}" data-last-step="${last}">
<div class="registration-progress" aria-hidden="true">${steps.map((_,index)=>`<span class="${index<step?'done':''}"></span>`).join('')}</div>
<p class="registration-step-label">Étape ${step} sur ${last} · ${step===1&&identity?'Pilote et catégorie':steps[step-1]}</p>
${pane(1,`${communityLine(event,departure,stateDraft)}${identity}<div class="category-area"><span class="form-label">Dans quelle catégorie ${stateDraft.forOther?'ce pilote veut-il':'veux-tu'} rouler ?</span><div class="categories registration-category-list is-compact">${categoryButtons}</div></div>${stateDraft.category?`<div class="registration-category-cars">${carPreferenceChoices(stateDraft.category,stateDraft.cars,stateDraft.carAny,`Voiture(s) en ${esc(stateDraft.category)}`)}</div>`:''}`)}
${pane(2,`${planning?streamField(event,departure,stateDraft):''}<div class="registration-choices"><span class="form-label">Heures de présence (${durationLabel(eventMinutes(event))})</span><p class="availability-hint">Touche les heures où tu seras là.</p>${renderAvailabilityTimeline({departure,duration,status:stateDraft.status,interactive:true,label:'Heures de présence'})}<div class="special-availability">${button('availability','TOUTE LA COURSE',`data-departure="${departure.id}" data-value="whole" aria-pressed="${stateDraft.status==='whole'}"`,`special-button whole ${stateDraft.status==='whole'&&!stateDraft.soloDriver?'active':''}`)}${button('solo-driver','JE LA FAIS TOUT SEUL',`data-departure="${departure.id}" aria-pressed="${!!stateDraft.soloDriver}"`,`special-button solo-driver ${stateDraft.soloDriver?'active':''}`)}</div><p class="registration-step-help">${esc(hoursSummary(stateDraft.status,departure,duration))}${stateDraft.soloDriver?'<span class="solo-driver-tag">en solo</span>':''}</p>${soloDriverNotice(event,stateDraft)}</div>`)}
${pane(last,`<div class="registration-summary">${pilot?`<div class="registration-summary-row is-static"><span>Pilote</span><strong>${esc(pilot)}</strong></div>`:''}${summaryRow(1,'Catégorie',stateDraft.category?`${logo(stateDraft.category)} ${esc(stateDraft.category)}`:'—')}${summaryRow(1,'Voiture(s)',cars)}${summaryRow(2,'Présence',esc(hoursSummary(stateDraft.status,departure,duration))+(stateDraft.soloDriver?'<span class="solo-driver-tag">en solo</span>':''))}${planning?summaryRow(2,'Stream',stateDraft.stream?esc(streamSpan(stateDraft.stream.start,stateDraft.stream.end).replace(/\b0(?=\d)/g,'')):'Non'):''}</div>${otherStartsField(event,departure,stateDraft)}${soloDriverNotice(event,stateDraft)}${planning?'':streamField(event,departure,stateDraft)}${preferredPilotField(stateDraft,departure)}${stateDraft.id?`<div class="registration-danger-zone">${button('delete-registration',stateDraft.forOther?'Supprimer l’inscription':'Se désinscrire',`data-id="${stateDraft.id}" data-departure="${departure.id}"`,'danger-button')}</div>`:''}`)}
<div class="registration-step-nav">${step>1?button('registration-step','Retour',`data-departure="${departure.id}" data-step="${step-1}"`,'secondary-button registration-back'):''}${next}</div>
</form>`;
}

function registrationTitle(event: RaceEvent,departure: Departure,stateDraft: Row){
  const {source}=registrationContext(event,departure,stateDraft);
  const contextName=stateDraft.name||source?.name||(!stateDraft.forOther?state.user?.name:'')||'';
  if(stateDraft.mode==='category')return `Ajouter une catégorie · ${esc(contextName||'Pilote')}`;
  if(stateDraft.forOther)return stateDraft.id?`Modifier l’inscription · ${esc(contextName||'Pilote')}`:'Inscrire un autre pilote';
  return stateDraft.id?'Modifier ton inscription':'Ton inscription';
}

export function renderRegistrationWorkspace(event: RaceEvent,departure: Departure) {
  const stateDraft=draftFor(departure);
  const planning=fromPlanning(departure),addCategory=planning?'':renderAddCategoryAction(event,departure,stateDraft);
  const last=lastRegistrationStep(),step=registrationStep(stateDraft,last);
  const helpTopic=isGrindfest(event)?'grindfest':event.sim==='acrally'?'rally':isSolo(event)?'solo':step===last?'entry-summary':['entry-category','entry-hours'][step-1];
  const when=`${esc(event.name)} · ${esc(shortDateLabel(departure.startsAt))} · ${esc(timeLabel(departure.time))}`;
  return `<div class="registration-sheet" role="dialog" aria-modal="true" aria-labelledby="registration-title-${departure.id}"><div class="registration-workspace-head"><div class="registration-workspace-title"><h2 id="registration-title-${departure.id}" tabindex="-1">${registrationTitle(event,departure,stateDraft)}</h2><p>${when}</p></div><span class="registration-workspace-actions">${helpContext(helpTopic)}${addCategory}${button('close-registration','Fermer',`data-departure="${departure.id}" aria-label="Fermer l’inscription"`,'secondary-button registration-close-button')}</span></div>${planning?'<div class="plan-preview event-agenda tdz-agenda" data-plan-preview inert></div>':''}${renderSteppedRegistration(event,departure,stateDraft)}</div>`;
}

export function rerenderRegistrationSection(event: RaceEvent,departure: Departure,focusSelector='',fallback=()=>{}) {
  const section=document.getElementById('departure-'+departure.id)?.querySelector('.fold-registration');
  if(!section){fallback();return;}
  const x=window.scrollX,y=window.scrollY;
  const timelineOffsets=[...section.querySelectorAll('.presence-timeline')].map(timeline=>timeline.scrollLeft);
  section.innerHTML=renderRegistrationWorkspace(event,departure);
  const restoreTimelineOffsets=()=>section.querySelectorAll('.presence-timeline').forEach((timeline: HTMLElement,index: number)=>{const offset=timelineOffsets[index];if(Number.isFinite(offset))timeline.scrollLeft=offset;});
  restoreTimelineOffsets();
  if(focusSelector)section.querySelector(focusSelector)?.focus({preventScroll:true});
  restoreTimelineOffsets();
  window.scrollTo(x,y);
  notifyRender();
  requestAnimationFrame(restoreTimelineOffsets);
}

if(typeof document!=='undefined')document.addEventListener('change',event=>{
  const field=event.target;
  if(field?.name==='copyDeparture'&&field.dataset?.departure){
    const draft=state.drafts[field.dataset.departure];
    if(draft)draft.copyDepartures=[...field.form.querySelectorAll('[name="copyDeparture"]:checked')].map(input=>input.value);
    return;
  }
  if(field?.name!=='participant'||!field.dataset?.departure)return;
  const draft=state.drafts[field.dataset.departure];
  if(draft)draft.manualOther=field.value==='__manual__';
},true);

// A new own entry made with another of the player's communities (official race).
const entryCommunity=(draft: Row)=>!draft.id&&!draft.forOther&&draft.communityId&&draft.communityId!==state.community?.id?{communityId:draft.communityId}:{};
export async function submitRegistration(form: HTMLFormElement,api: any) {
  const departureId=form.dataset.departure; const event=state.events.find(item=>item.id===state.currentEventId)!; const departure=event.departures.find(item=>item.id===departureId)!; const draft=draftFor(departure);
  if(draft.forOther&&!draft.id&&!draft.participantUserId&&!draft.manualOther)throw Error('Choisis un pilote.');
  draft.name=form.elements.pilotName?.value.trim()||draft.name||(!draft.forOther?state.user?.name?.slice(0,32):'');
  if(!draft.name)throw Error(draft.forOther?'Indique le pseudo du pilote.':'Ton compte Discord ne contient pas de nom utilisable.');
  if(draft.soloEvent){
    // Solo race: one category / car choice per round.
    if(draft.choices.length&&draft.choices.every((choice: Row)=>choice.skip))throw Error('Choisis au moins une manche.');
    if (isGrindfest(event)) {
      draft.gameName = form.elements.gridfestGameName?.value.trim() || '';
      if (!draft.gameName) throw Error('Indique ton nom exact dans le jeu.');
      draft.streamerId = form.elements.registrationStreamer?.value || draft.streamerId;
      const rounds=soloRounds(event);
      draft.choices=rounds.map((round: Row,index: number)=>({category:form.elements[`grindfestCategory${index}`]?.value || draft.choices[index]?.category || (round.categories.length===1?round.categories[0]:ANY_CATEGORY),cars:[],carAny:true}));
    }
    if (isGrindfest(event) && !draft.streamerId) throw Error('Choisis le streamer que tu représentes.');
    const payload={name:draft.name,...(isGrindfest(event)?{gameName:draft.gameName}:{}),streamerId:draft.streamerId,choices:draft.choices.map((choice: Row)=>choice.skip?{skip:true}:({category:choice.category,cars:[],carAny:true})),version:draft.version,participantId:draft.participantId,participantUserId:draft.participantUserId,forOther:!!draft.forOther,...entryCommunity(draft)};
    const result=await api(draft.id?`/api/registrations/${draft.id}`:`/api/races/${event.id}/departures/${departure.id}/registrations`,draft.id?'PATCH':'POST',payload);
    if(!draft.forOther){state.pilotName=draft.name;try{localStorage.setItem('em_pilot_name',state.pilotName);}catch{}}
    delete state.drafts[departureId]; state.registrationOpen.delete(departureId); return result;
  }
  if(!draft.status)throw Error('Choisis ta disponibilité.'); if(draft.status!=='unavailable'&&!draft.category)throw Error('Choisis ta catégorie.');
  draft.cars=[...form.querySelectorAll('[name="carPreference"]:checked')].map(input=>input.value); draft.carAny=!!form.elements.carAny?.checked;
  if(draft.status!=='unavailable'&&!draft.carAny&&!draft.cars.length)throw Error('Choisis au moins une voiture, ou coche « Peu importe la voiture ».');
  const entry=form.elements.preferredPilotEntry;
  if(entry?.value.trim()&&!addPreferred(entry))throw Error('Coéquipiers souhaités : liste trop longue.');
  const payload: Row={name:draft.name,status:draft.status,category:draft.category,cars:draft.cars,carAny:draft.carAny,preferredPilot:draft.soloDriver?'':draft.preferredPilot||'',comment:(draft.comment||'').trim(),soloDriver:!!draft.soloDriver,version:draft.version,participantId:draft.participantId,participantUserId:draft.participantUserId,forOther:!!draft.forOther,...entryCommunity(draft)};
  // Only an admin's own entry carries the stream; the other starts ticked are entered without it.
  if(canStream(event,draft)){
    const box=form.querySelector('[data-registration-stream]');if(box)syncStreamDraft(box);
    checkEntryStream(event,draft);
    payload.stream=draft.stream||null;
  }
  const copies=new Set([...form.querySelectorAll('[name="copyDeparture"]:checked')].map(input=>input.value));
  const others=otherStartsFor(event,departure,draft).filter((item: Row)=>copies.has(item.id));
  const result=await api(draft.id?`/api/registrations/${draft.id}`:`/api/races/${event.id}/departures/${departure.id}/registrations`,draft.id?'PATCH':'POST',payload);
  if(!draft.forOther){state.pilotName=draft.name;try{localStorage.setItem('em_pilot_name',state.pilotName);}catch{}}
  delete state.drafts[departureId]; state.registrationOpen.delete(departureId);
  // The same entry on the other starts ticked in the summary.
  const failed=[];
  for(const other of others){
    try{await api(`/api/races/${event.id}/departures/${other.id}/registrations`,'POST',{...payload,stream:undefined,version:undefined});}
    catch{failed.push(timeLabel(other.time));}
  }
  if(others.length)result.notice=failed.length?`Inscription enregistrée, sauf sur ${failed.length>1?'les départs':'le départ'} de ${failed.join(', ')}.`:`Inscription enregistrée sur ${others.length+1} départs.`;
  return result;
}

// An event in several rounds: entering one round, or leaving it. A round with nothing to choose is done in one
// click; one with categories opens the registration on that round (the others kept as they are, or skipped).
function choicesOf(event: RaceEvent,reg: Registration){
  const rounds=soloRounds(event);
  return rounds.map((round: Row,index: number)=>{
    const saved=reg?.roundChoices?.[index];
    if(!reg||saved?.skip)return {skip:true};
    if(!round.categories.length||!saved?.category)return {category:ANY_CATEGORY,cars:[],carAny:true};
    return {category:saved.category,cars:saved.cars||[],carAny:!!saved.carAny};
  });
}
export async function enterRound(event: RaceEvent,departure: Departure,index: number,api: any){
  const rounds=soloRounds(event),own=ownRegistration(departure),choices=choicesOf(event,own);
  state.roundFocus={...(state.roundFocus||{}),[departure.id]:index};
  if(!isGrindfest(event)&&rounds[index].categories.length<2&&!(event.official&&!own&&entryCommunities().length>1)){
    choices[index]={category:rounds[index].categories[0]||ANY_CATEGORY,cars:[],carAny:true};
    const body={name:own?.name||state.user!.name.slice(0,32),choices,forOther:false,...(own?{version:own.version}:{})};
    await api(own?`/api/registrations/${own.id}`:`/api/races/${event.id}/departures/${departure.id}/registrations`,own?'PATCH':'POST',body);
    return true;
  }
  // Categories to choose: the registration opens on this round.
  const draft=own?registrationDraft(own):{name:'',status:'',preferredPilot:'',forOther:false,participantUserId:null,category:'',cars:[],carAny:false,id:null,version:null};
  choices[index]={category:rounds[index].categories.length===1?rounds[index].categories[0]:'',cars:[],carAny:true};
  state.drafts[departure.id]={...draft,choices,step:1,onlyRound:index};
  state.registrationOpen.add(departure.id);
  return false;
}
export function editRound(event: RaceEvent,departure: Departure,index: number){
  const own=ownRegistration(departure);
  state.roundFocus={...(state.roundFocus||{}),[departure.id]:index};
  state.drafts[departure.id]={...registrationDraft(own),choices:choicesOf(event,own),step:1,onlyRound:index};
  state.registrationOpen.add(departure.id);
}
// « Absent » on a round the pilot does: he leaves it; on his only round, he leaves the event.
export async function skipRound(event: RaceEvent,departure: Departure,index: number,api: any){
  const own=ownRegistration(departure),choices=choicesOf(event,own);
  choices[index]={skip:true};
  if(choices.every((choice: Row)=>choice.skip)){
    if(!confirm('Te désinscrire de cette manche ? C’était ta seule manche de l’événement.'))return false;
    await api(`/api/registrations/${own.id}`,'DELETE',{version:own.version});
    return true;
  }
  await api(`/api/registrations/${own.id}`,'PATCH',{name:own.name,version:own.version,choices,forOther:false});
  return true;
}

