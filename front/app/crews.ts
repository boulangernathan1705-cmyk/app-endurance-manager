import type {Crew, Departure, RaceEvent, Registration, Row} from '../types.ts';
import {state,esc,pilotNameTip,button,logo,registrationCarLabel,crewColorClass,sortedCrews,pilotCount,api,pickableSlots,communityTag,carLabel} from './core.ts';
import {shortDateLabel,timeLabel as clockLabel} from '../dates.ts';
import {renderRegistration} from './registration.ts';
import {hoursAxis,hoursBar,coverage as hoursCoverage} from './crews-page.mjs';

function contentSummary(title: string,count: number){return `<summary class="ux-content-accordion-summary"><span class="ux-content-accordion-title">${esc(title)}</span><span class="ux-content-accordion-count">${count}</span><span class="ux-content-accordion-chevron" aria-hidden="true">›</span></summary>`;}
function statusPill(crew: Crew){return `<span class="crew-compact-status ${crew.locked?'is-complete':'is-open'}" data-tip="${crew.locked?'Les pilotes ne peuvent plus rejoindre librement cet équipage. Le responsable peut toujours le modifier.':'Équipage ouvert ; les affectations respectent le mode d’inscription de la communauté.'}">${crew.locked?'Fermé':'Ouvert'}</span>`;}
// Opened crew: one thin bar per pilot under the hours of the race, then « Couverture » with the hours nobody drives.
// A name is a link when the viewer may change that entry (the pilot himself, an organiser).
// tag:false inside a crew that already shows its community before its name.
// note: the pilot's wishes (cars, partner, comment) in small under his bar, for the pilots without a crew.
export function pilotLines(event: RaceEvent,departure: Departure,regs: Registration[],{editable=true,tag=true,note=false,controls=(_reg: Registration): string=>''}={}){
  const locked=departure.startsAt<=Date.now();
  return hoursAxis(event,departure)+regs.map((reg: Registration)=>{
    const origin=reg.addedByName?`<span class="registration-origin-info" data-tip="Inscription ajoutée par ${esc(reg.addedByName)}" aria-label="Inscription ajoutée par ${esc(reg.addedByName)}">ⓘ</span>`:'';
    const name=`${tag?communityTag(reg):''}<span class="pilot-name" ${pilotNameTip(reg)}>${esc(reg.name)}</span>`;
    const label=editable&&reg.canEdit&&!locked?button('edit-registration',name,`data-id="${reg.id}" data-departure="${departure.id}" aria-label="Modifier l’inscription de ${esc(reg.name)}"`,'link-button crews-line-edit'):name;
    return `<div class="crews-line${reg.mine?' is-mine':''}"><span>${label}${reg.soloDriver?'<span class="solo-driver-badge" data-tip="Fait la course seul, sans équipier.">SOLO</span>':''}${origin}</span>${hoursBar(event,departure,reg)}${note?pilotNote(reg):''}${controls(reg)}</div>`;
  }).join('');
}
function pilotNote(reg: Registration){
  const parts=[registrationCarLabel(reg),reg.preferredPilot?`Souhaite rouler avec <strong>${esc(reg.preferredPilot)}</strong>`:'',reg.comment?`« ${esc(reg.comment)} »`:''].filter(Boolean);
  return parts.length?`<small class="crews-line-note">${parts.map(part=>part.includes('<')?part:esc(part)).join(' · ')}</small>`:'';
}
export function crewAvailability(event: RaceEvent,departure: Departure,regs: Registration[],{editable=true,tag=true,controls=(_reg: Registration): string=>''}={}){
  if(!regs.length)return '<p class="empty crew-empty-roster">Aucun pilote n’a encore rejoint cet équipage.</p>';
  return `<section class="crew-pilot-lines" aria-label="Heures de chaque pilote">${pilotLines(event,departure,regs,{editable,tag,controls})}${hoursCoverage(event,departure,regs)}</section>`;
}

function stateControl(crew: Crew,departure: Departure){return `<div class="crew-state-control"><span class="crew-state-lock" aria-hidden="true">${crew.locked?'🔒':'🔓'}</span><label class="crew-state-select-wrap"><span class="sr-only">État de l’équipage</span><select class="crew-state-select" data-crew-state-select data-crew-id="${crew.id}" data-departure="${departure.id}" data-version="${crew.version}"><option value="open" ${crew.locked?'':'selected'}>Ouvert</option><option value="locked" ${crew.locked?'selected':''}>Fermé</option></select><span class="crew-state-chevron" aria-hidden="true">▾</span></label></div>`;}

// Once a start has begun, crews are locked by the server: they stay visible without any action.
const startHasBegun=(departure: Departure)=>Number(departure.startsAt)<=Date.now();
const categoryMode=(event: RaceEvent)=>state.categoryEntry===true&&event?.format!=='solo'&&(event?.departures||[]).filter((d: Row)=>!d.tbd&&Number(d.startsAt)>Date.now()).length>1;
// "Choisir notre départ": select of the official slots, for a crew (or a pilot without crew) of the common start.
export function slotPicker(event: RaceEvent,departure: Departure,{kind,id,version,label}: Row){
  const slots=kind==='crew'&&!departure.tbd?(event.departures||[]).filter((d: Row)=>d.id!==departure.id&&!d.tbd&&Number(d.startsAt)>Date.now()):pickableSlots(event,departure);
  if(!slots.length)return '';
  return `<label class="slot-picker"><span>${esc(label)}</span><select data-slot-picker data-kind="${kind}" data-id="${id}" data-version="${version}" data-departure="${departure.id}"><option value="">Choisir…</option>${slots.map(slot=>`<option value="${slot.id}">${esc(shortDateLabel(slot.startsAt))} · ${esc(clockLabel(slot.time))}</option>`).join('')}</select></label>`;
}
function crewActions(crew: Crew,departure: Departure,ownMember: Registration | null,joinRegistration: Registration | null,memberElsewhere: boolean,event: RaceEvent,otherCommunity=false){
  if(startHasBegun(departure)||event.officialScheduleStatus)return '';
  const actions=[];
  const slots=crew.canManage?slotPicker(event,departure,{kind:'crew',id:crew.id,version:crew.version,label:departure.tbd?'Choisir notre départ':'Changer de départ'}):'';
  if(slots&&departure.tbd)actions.push(slots);
  // « Inscription par catégorie »: the TM places the pilots, they don't join by themselves.
  if(!ownMember&&!memberElsewhere&&!otherCommunity&&!crew.locked&&state.user&&(crew.selfJoinAllowed??(!categoryMode(event)||crew.canManage))){
    const registration=joinRegistration?.id||'';
    actions.push(button('join-crew','Rejoindre',`data-id="${crew.id}" data-departure="${departure.id}" data-registration="${registration}" data-version="${crew.version}" aria-label="Rejoindre l’équipage ${esc(crew.name)}"`,'primary-button crew-join-button'));
  }
  if(ownMember)actions.push(button('leave-crew','Quitter',`data-id="${crew.id}" data-departure="${departure.id}" data-registration="${ownMember.id}" data-version="${crew.version}" aria-label="Quitter l’équipage ${esc(crew.name)}"`,'link-button crew-leave-button'));
  // Every authorized manager can act directly on the race page.
  if(crew.canManage){
    const managerActions=[];
    actions.push(button('edit-crew','Gérer',`data-id="${crew.id}" data-departure="${departure.id}" aria-label="Gérer l’équipage ${esc(crew.name)}"`,'link-button crew-manage-button'));
    if(slots&&!departure.tbd)managerActions.push(slots);
    managerActions.push(stateControl(crew,departure));
    managerActions.push(button('delete-crew','<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg><span>Supprimer</span>',`data-id="${crew.id}" data-departure="${departure.id}" data-version="${crew.version}" aria-label="Supprimer l’équipage ${esc(crew.name)}"`,'danger-link crew-delete-button'));
    actions.push(`<details class="crew-event-menu" id="crew-menu-${esc(crew.id)}"><summary aria-label="Actions de ${esc(crew.name)}">⋯</summary><div class="crew-event-menu-items">${managerActions.join('')}</div></details>`);
  }
  return actions.length?`<div class="crew-self-actions">${actions.join('')}</div>`:'';
}

// Compact, accessible native selectors reuse the existing pilot lines and never mix communities.
function compatibleCrew(crew: Crew,reg: Registration){return crew.canManage&&crew.category===reg.category&&(crew.community?.id||'')===(reg.community?.id||'');}
function pilotCrewControl(event: RaceEvent,departure: Departure,reg: Registration,crews: Crew[],source: Crew | null=null){
  if(startHasBegun(departure)||event.officialScheduleStatus||(source&&!source.canManage))return '';
  const targets=crews.filter((crew: Crew)=>crew.id!==source?.id&&compatibleCrew(crew,reg));
  if(!source&&!targets.length)return '';
  return `<label class="crew-event-pilot-control"><span class="sr-only">Gérer l’affectation de ${esc(reg.name)}</span><select data-event-crew-pilot data-departure="${departure.id}" data-registration="${reg.id}" data-source="${source?.id||''}"><option value="">${source?'Actions pilote…':'Affecter à…'}</option>${source?'<option value="remove">Retirer de l’équipage</option>':''}${targets.map((crew: Crew)=>`<option value="${crew.id}">${source?'Transférer vers ':'Affecter à '}${esc(crew.name)}</option>`).join('')}</select></label>`;
}
function addPilotControl(event: RaceEvent,departure: Departure,crew: Crew,unassigned: Registration[]){
  if(!crew.canManage||startHasBegun(departure)||event.officialScheduleStatus)return '';
  const candidates=unassigned.filter((reg: Registration)=>compatibleCrew(crew,reg));
  if(!candidates.length)return '';
  return `<label class="crew-event-pilot-control"><span class="sr-only">Ajouter un pilote à ${esc(crew.name)}</span><select data-event-crew-add data-departure="${departure.id}" data-crew-id="${crew.id}"><option value="">+ Ajouter un pilote</option>${candidates.map((reg: Registration)=>`<option value="${reg.id}">${esc(reg.name)}</option>`).join('')}</select></label>`;
}
function crewCard(event: RaceEvent,departure: Departure,crew: Crew,index: number,unassigned: Registration[],allCrews: Crew[]){
  const regs=(crew.registrationIds||[]).map(id=>departure.availability.find(reg=>reg.id===id)).filter(reg=>reg!==undefined);
  const names=regs.map((reg: Registration)=>reg.name).join(' · ')||'Aucun pilote affecté';
  const ownMember=regs.find((reg: Registration)=>reg.mine)||null;
  const sameCommunity=(reg: Registration)=>(reg.community?.id||'')===(crew.community?.id||'');
  const ownRegistrationIds=new Set((departure.availability||[]).filter((reg: Registration)=>reg.mine&&sameCommunity(reg)).map((reg: Registration)=>reg.id));
  const memberElsewhere=allCrews.some((other: Row)=>other.id!==crew.id&&(other.registrationIds||[]).some((id: string)=>ownRegistrationIds.has(id)));
  // Official race: entered with another community, the player never joins this crew (no mixed crews).
  const ownEntries=(departure.availability||[]).filter((reg: Registration)=>reg.mine&&reg.status!=='unavailable');
  const otherCommunity=Boolean(event.official)&&ownEntries.length>0&&!ownEntries.some(sameCommunity);
  const joinRegistration=ownMember||memberElsewhere?null:unassigned.find((reg: Registration)=>reg.mine&&reg.category===crew.category&&sameCommunity(reg))||null;
  const open=state.crewManagementOpen.has(crew.id)||(ownMember&&!state.crewManuallyClosed?.has(crew.id));
  const ownerBadge=crew.ownedByMe?'<span class="crew-owner-badge" data-tip="Tu as créé cet équipage : tu gères ses pilotes, sa voiture et son verrouillage.">Responsable</span>':'';
  const actions=crewActions(crew,departure,ownMember,joinRegistration,memberElsewhere,event,otherCommunity);
  return `<div class="crew-card-shell ${crewColorClass(crew.id,index)} ${crew.locked?'is-complete':'is-open'}${ownMember?' is-mine':''}">
    <details id="crew-card-${esc(crew.id)}" class="crew-pilot-group crew-pilot-accordion crew-unified-card ${crew.locked?'is-complete':'is-open'}" data-crew="${crew.id}" data-crew-id="${crew.id}" data-crew-locked="${Boolean(crew.locked)}" data-crew-mine="${Boolean(ownMember)}" data-crew-team="${esc(crew.name)}" ${open?'open':''}>
      <summary class="crew-pilot-accordion-summary crew-tile-summary" aria-label="${esc(crew.name)} · ${esc(names)} · ${esc(crew.car||'Voiture à choisir')}">
        <span class="crew-tile-head">${communityTag(crew)}<span class="crew-compact-category" aria-hidden="true">${logo(crew.category)}</span><span class="crew-compact-team"><strong>${esc(crew.name)}</strong></span><span class="crew-compact-chevron" aria-hidden="true">›</span></span>
        ${ownMember||ownerBadge?`<span class="crew-tile-badges">${ownMember?'<span class="crew-mine-badge">Ton équipage</span>':''}${ownerBadge}</span>`:''}
        <span class="crew-compact-pilots">${regs.length?regs.map((reg: Registration)=>`<span ${pilotNameTip(reg)}>${esc(reg.name)}</span>`).join(''):'<span class="is-empty">Aucun pilote</span>'}</span>
        <span class="crew-tile-foot"><span class="crew-compact-car"${crew.car?'':' data-tip="Le responsable choisit la voiture dans « Gérer »."'}>${carLabel(crew.car,'Voiture à choisir')}</span>${statusPill(crew)}</span>
      </summary>
      <div class="crew-pilot-accordion-body crew-unified-body">
        ${crewAvailability(event,departure,regs,{tag:!crew.community,editable:false})}
      </div>
    </details>
    ${actions}
  </div>`;
}

// A pilot entered in several categories on a start shows once, with all of them (his widest hours first).
export function groupByPilot(list: Row[],event: RaceEvent){
  const groups=new Map();
  for(const reg of list){
    const key=reg.participantId||`name:${String(reg.name).toLowerCase()}`;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(reg);
  }
  return [...groups.values()].map(regs=>{
    if(regs.length===1)return regs[0];
    const main=regs.find((reg: Registration)=>reg.status==='whole')||regs[0];
    const cars=[...new Set(regs.flatMap((reg: Registration)=>reg.carAny?[]:reg.cars||[]))];
    return {...main,groupCategories:event.categories.filter((category: string)=>regs.some((reg: Registration)=>reg.category===category)),cars,carAny:!cars.length};
  });
}

export function renderPilots(event: RaceEvent,departure: Departure,options: {crewAction?: {attrs: string; label: string} | null}={}){
  const crews=sortedCrews(event,departure);
  const assigned=new Set(crews.flatMap(crew=>crew.registrationIds||[]));
  const unassigned=(departure.availability||[]).filter((reg: Registration)=>reg.status!=='unavailable'&&!assigned.has(reg.id)).sort((a: Row,b: Row)=>event.categories.indexOf(a.category)-event.categories.indexOf(b.category)||String(a.name).localeCompare(String(b.name),'fr',{sensitivity:'base'}));
  const unavailable=(departure.availability||[]).filter((reg: Registration)=>reg.status==='unavailable');
  const crewCards=crews.length?crews.map((crew,index)=>crewCard(event,departure,crew,index,unassigned,crews)).join(''):'<p class="empty">Aucun équipage pour ce départ.</p>';
  // Pilots without a crew (Nathan 2026-11-10): the same thin lines as in the crews, by category.
  const picker=(reg: Registration)=>reg.canEdit&&!startHasBegun(departure)?slotPicker(event,departure,{kind:'registration',id:reg.id,version:reg.version,label:reg.mine?'Choisir mon départ':`Choisir le départ de ${reg.name}`}):'';
  const groups=event.categories.map((category: string)=>[category,unassigned.filter(reg=>reg.category===category)] as const).filter(([,regs])=>regs.length);
  const pilots=unassigned.length?`<section class="ux-unassigned-section">${groups.map(([category,regs])=>`<div class="crew-pilot-lines free-pilots-group"><h4 class="free-pilots-title">${logo(category)}<span>${esc(category)}</span><small>${regs.length}</small></h4>${pilotLines(event,departure,regs,{note:true,controls:(reg: Registration): string=>{const assign=pilotCrewControl(event,departure,reg,crews),slot=picker(reg);return assign||slot?`<details class="crew-pilot-options"><summary>Actions · ${esc(reg.name)}</summary>${assign}${slot}</details>`:'';}})}</div>`).join('')}</section>`:`<section class="ux-unassigned-section"><p class="empty">${departure.availability.length?'Tous les pilotes disponibles ont déjà un équipage.':'Aucun pilote inscrit sur ce départ.'}</p></section>`;
  const unavailableHtml=unavailable.length?`<details class="ux-crew-bucket ux-unavailable-bucket"><summary><span>Pilotes indisponibles</span><strong>${unavailable.length}</strong></summary><div class="ux-crew-bucket-body">${unavailable.map((reg: Registration)=>renderRegistration(reg,departure,event)).join('')}</div></details>`:'';
  const action=options.crewAction;
  const createCrew=action?`<button type="button" class="primary-button crew-builder-open crew-section-create" ${action.attrs}>${esc(action.label)}</button>`:'';
  const tbdNotice=departure.tbd?`<p class="tbd-notice" role="note">${pickableSlots(event,departure).length
    ?'Horaires connus : le responsable de chaque équipage choisit son horaire, un pilote sans équipage choisit le sien.'
    :'Horaire pas encore connu : inscris-toi et forme ton équipage ici. Quand les horaires seront publiés, chaque équipage choisira son départ.'}</p>`:'';
  return `<div class="pilot-section">${tbdNotice}<div class="ux-course-overview ux-course-split-overview">
    <section class="ux-course-crews-block"><div class="ux-course-crews-heading"><span class="ux-course-crews-title">Équipages <strong>${crews.length}</strong></span>${createCrew}</div><div class="ux-course-crews-body">${crewCards}</div></section>
    <details class="ux-course-pilots-accordion" id="pilots-${departure.id}" ${crews.length||!unassigned.length?'':'open'}>${contentSummary('Pilotes sans équipage',pilotCount(unassigned))}<div class="ux-course-pilots-body">${pilots}${unavailableHtml}</div></details>
  </div></div>`;
}


// Moves a crew (or a pilot without crew) from the common start to the chosen official slot.
export async function pickSlot(select: any){
  if(!select.value)return false;
  const path=select.dataset.kind==='crew'?`/api/crews/${select.dataset.id}`:`/api/registrations/${select.dataset.id}/departure`;
  if(select.dataset.kind==='crew'&&!confirm('Déplacer cet équipage avec tous ses pilotes ? Les disponibilités du nouveau départ seront vérifiées.')){select.value='';return false;}
  await api(path,'PATCH',{departureId:select.value,version:Number(select.dataset.version)});
  if(select.dataset.kind==='crew'){state.selectedDepartureId=select.value;state.eventLinkFocus={departureId:select.value,crewId:select.dataset.id};state.planningDay=null;state.planningWindow=null;}
  return true;
}
export async function updateCrewState(select: any){
  const event=state.events.find((item: Row)=>item.id===state.currentEventId);const departure=event?.departures.find((item: Row)=>item.id===select.dataset.departure);const crew=departure?.crews.find((item: Row)=>item.id===select.dataset.crewId);if(!crew)throw Error('Équipage introuvable. Actualise la page.');if(!crew.canManage)throw Error('Tu n’as pas l’autorisation de modifier cet équipage.');const locked=select.value==='locked';if(locked===!!crew.locked)return;if(locked&&!confirm(`Fermer « ${crew.name} » aux inscriptions libres ? Les responsables pourront toujours modifier sa composition.`)){select.value=crew.locked?'locked':'open';return;}select.disabled=true;try{await api(`/api/crews/${crew.id}`,'PATCH',{locked,version:crew.version});state.crewManagementOpen.add(crew.id);}finally{if(select.isConnected)select.disabled=false;}
}

