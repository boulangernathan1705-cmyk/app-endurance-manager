import {commitStaticHtml,invalidateStaticHtml} from './static-render.mjs';
import {memoHref} from '../../shared/memo-links.mjs';
import {enduranceHeader, enduranceSim} from '../endurance-card.mjs';
import {contextHelpMarker as helpContext,carLabel} from './core.mjs';
import {simForEvent,catalogForGame} from '../../shared/catalog.mjs';
import {renderHome} from './home-view.mjs';
import {isSolo,eventAccessLogo,accessBadge,soloCardMeta,renderSoloEntries,ANY_CATEGORY} from './solo.mjs';
import {dateBlock,timeLabel} from '../dates.mjs';
import {upcomingEntries} from '../race-filters.mjs';
import {
  app,
  state,
  esc,
  eventTypeBadge,
  badge,
  circuitLabel,
  notifyRender,
  logo,
  categories,
  circuitVisual,
  otherGameEndurances
} from './core.mjs';
import {crewAvailability,pilotLines,groupByPilot} from './crews.mjs';
import {getLocale,localeTag} from '../i18n.mjs';


// Same date block as the race cards, for this entry's own start.
const departureDateBlock = departure => dateBlock(departure.startsAt);

function categoryIndex(event, category) {
  const index = event.categories.indexOf(category);
  return index === -1 ? 99 : index;
}

function pilotSort(event) {
  const locale=getLocale()==='en'?'en':'fr';
  return (a,b) => categoryIndex(event,a.category) - categoryIndex(event,b.category)
    || String(a.name || '').localeCompare(String(b.name || ''),locale,{sensitivity:'base'});
}

function crewSort(event) {
  const locale=getLocale()==='en'?'en':'fr';
  return (a,b) => categoryIndex(event,a.category) - categoryIndex(event,b.category)
    || String(a.name || '').localeCompare(String(b.name || ''),locale,{sensitivity:'base',numeric:true});
}

// The entry body: own crew first, then the other crews and the pilots without a crew, folded (no nested frames).
function column(title,count,body) {
  return `<section class="my-entry-column"><h3 class="my-entry-column-title">${esc(title)} <span>${count}</span></h3>${body}</section>`;
}

function compactCrew(departure,crew,game) {
  const names = (crew.registrationIds || [])
    .map(id => departure.availability.find(reg => String(reg.id) === String(id))?.name)
    .filter(Boolean);
  return `<article class="ux-my-other-crew ${catalogForGame(game).categories[crew.category]?.css||''}">
    <div class="ux-my-other-crew-main">${logo(crew.category,game)}<div><strong>${esc(crew.name)}</strong><span>${carLabel(crew.car,'Voiture à définir')}</span></div></div>
    <small>${names.length?esc(names.join(' · ')):'Aucun pilote affecté'}</small>
  </article>`;
}

// Solo race entry: same header as an endurance entry, then the participants and the waiting list.
function soloCard({event,departure,reg}, grouped=false) {
  const category = reg.category === ANY_CATEGORY ? '<span class="event-category-badge">Peu importe</span>' : reg.category ? badge(reg.category) : '';
  const situation = reg.waitlistPosition
    ? `<span class="departure-mine-badge is-waiting">Liste d’attente · ${reg.waitlistPosition}${reg.waitlistPosition === 1 ? 'er' : 'e'}</span>`
    : '<span class="departure-mine-badge is-crew">✓ Inscrit</span>';
  if(grouped)return slotCard(departure,reg,`${category}${situation}`,renderSoloEntries(event,departure));
  return `<details class="native-my-entry-card race-card my-entry-race is-solo is-solo-${event.access||'open'} sim-${simForEvent(event)}" id="entry-${reg.id}">
    <summary class="native-my-entry-header">
      <span class="native-my-entry-toggle" aria-hidden="true">+</span><span class="sr-only">Détails du départ</span>
      <span class="race-card-top"><span class="endurance-card-aside">${departureDateBlock(departure)}${enduranceHeader(event)}</span><span class="race-head">
        ${reg.managed?`<strong class="ux-managed-entry-name">${esc(reg.name)}</strong>`:''}
        <h2 class="event-name">${esc(event.name)}</h2>
        <span class="race-meta">${soloCardMeta(event)}</span>
        <span class="race-badges">${accessBadge(event)}${category}<span class="race-start">${esc(departureLabel(departure))}</span>${situation}</span>
      </span>${eventAccessLogo(event)||circuitVisual(event.circuit,true)}</span>
      <button type="button" class="primary-button native-my-entry-open-event" data-action="open" data-id="${event.id}" data-departure="${departure.id}">Voir l’événement</button>
    </summary>
    <div class="native-my-entry-body">${renderSoloEntries(event,departure)}</div>
  </details>`;
}

function card({event,departure,reg}, grouped=false) {
  if (isSolo(event)) return soloCard({event,departure,reg},grouped);
  const game=enduranceSim(event);
  const crew = (departure.crews||[]).find(item => (item.registrationIds||[]).some(id => String(id) === String(reg.id)));
  const assigned = new Set((departure.crews||[]).flatMap(item => (item.registrationIds||[]).map(String)));
  const pilotKey = pilot => pilot.participantId || `name:${String(pilot.name).toLowerCase()}`;
  const unassigned = (departure.availability||[])
    .filter(pilot => pilot.status !== 'unavailable' && !assigned.has(String(pilot.id)) && pilotKey(pilot) !== pilotKey(reg))
    .sort(pilotSort(event));
  const freePilots = groupByPilot(unassigned, event);
  const members = crew
    ? (crew.registrationIds||[]).map(id => departure.availability.find(pilot => String(pilot.id) === String(id))).filter(Boolean)
    : [];
  const otherCrews = (departure.crews||[]).filter(item => item.id !== crew?.id).sort(crewSort(event));

  const ownCrewBody = crew?`<article class="ux-my-own-crew ${catalogForGame(game).categories[crew.category]?.css||''}">
    <div class="ux-my-own-crew-head">
      <div class="ux-my-own-crew-identity">${logo(crew.category,game)}<div><strong>${esc(crew.name)}</strong><span>${carLabel(crew.car,'Voiture à définir')}</span></div></div>
      <span class="ux-my-crew-state">${crew.locked?'Équipage complet':'Équipage ouvert'}</span>
    </div>
    ${state.combos && memoHref(event,crew.car,crew.id)?`<a class="secondary-button" href="${esc(memoHref(event,crew.car,crew.id))}">Fiche mémo</a>`:''}
    ${crewAvailability(event,departure,members,{editable:false})}
  </article>`:`<article class="ux-my-awaiting-crew">
    <div class="ux-my-awaiting-copy"><strong>En attente d’affectation</strong><span>Cette inscription n’est pas encore rattachée à un équipage.</span></div>
    <section class="crew-pilot-lines">${pilotLines(event,departure,[reg],{editable:false})}</section>
  </article>`;

  const otherCrewsBody = otherCrews.length
    ? `<div class="ux-my-other-crews-grid">${otherCrews.map(item=>compactCrew(departure,item,game)).join('')}</div>`
    : '<p class="muted">Aucun autre équipage sur ce départ.</p>';

  const unassignedBody = unassigned.length
    ? `<section class="crew-pilot-lines">${pilotLines(event,departure,freePilots,{editable:false})}</section>`
    : '<p class="empty">Aucun autre pilote sans équipage sur ce départ.</p>';

  const situation = crew
    ? `<span class="departure-mine-badge is-crew">✓ Équipage ${esc(crew.name)}</span>`
    : '<span class="departure-mine-badge is-waiting">En attente d’équipage</span>';
  // Your situation first, with what to do next; the rest of the start (other crews, pilots without a crew) folded
  // underneath (audit R23 / AUD-14).
  const next = crew ? '' : `<p class="my-entry-next"><strong>À faire :</strong> rejoins un équipage ou crée le tien.
    <button type="button" class="secondary-button" data-action="open" data-id="${event.id}" data-departure="${departure.id}">Voir les équipages</button></p>`;
  const others = `<details class="my-entry-collective"><summary>Le reste du départ · ${otherCrews.length} équipage${otherCrews.length>1?'s':''} · ${freePilots.length} pilote${freePilots.length>1?'s':''} sans équipage</summary>
    <div class="my-entry-columns is-two">${column('Autres équipages',otherCrews.length,otherCrewsBody)}${column('Pilotes sans équipage',freePilots.length,unassignedBody)}</div></details>`;
  const body = `${next}${column('Mon équipage',members.length,ownCrewBody)}${others}`;
  if(grouped)return slotCard(departure,reg,`${(reg.groupCategories||[reg.category]).map(category=>badge(category,game)).join('')}${situation}`,body,true);
  return `<details class="native-my-entry-card race-card my-entry-race is-endurance endurance-sim-${enduranceSim(event)} event-type-${event.eventType||'private'}" id="entry-${reg.id}">
    <summary class="native-my-entry-header">
      <span class="native-my-entry-toggle" aria-hidden="true">+</span><span class="sr-only">Détails du départ</span>
      <span class="race-card-top"><span class="endurance-card-aside">${departureDateBlock(departure)}${enduranceHeader(event)}</span><span class="race-head">
        ${reg.managed?`<strong class="ux-managed-entry-name">${esc(reg.name)}</strong>`:''}
        <h2 class="event-name">${esc(event.name)}</h2>
        <span class="race-meta">${esc(circuitLabel(event.circuit,enduranceSim(event)))}</span>
        <span class="race-badges">${eventTypeBadge(event.eventType,game)}${(reg.groupCategories||[reg.category]).map(category=>badge(category,game)).join('')}<span class="race-start">${esc(departureLabel(departure))}</span>${situation}</span>
      </span>${circuitVisual(event.circuit,true)}</span>
      <button type="button" class="primary-button native-my-entry-open-event" data-action="open" data-id="${event.id}" data-departure="${departure.id}">Voir la course</button>
    </summary>
    <div class="native-my-entry-body my-entry-focus">${body}</div>
  </details>`;
}

// Keep each start's crew and entry status together inside a single race card.
function departureLabel(departure) {
  return departure.hideClock || departure.tbd ? 'Créneau à choisir' : `Départ ${timeLabel(departure.time)}`;
}

function slotCard(departure,reg,badges,body,columns=false){
  return `<section class="my-entry-slot" id="entry-${reg.id}" data-entry-departure="${departure.id}">
    <h3 class="my-entry-slot-heading"><span>${esc(new Date(departure.startsAt).toLocaleDateString(localeTag(),{timeZone:'Europe/Paris',weekday:'short',day:'numeric',month:'short'}))} · ${esc(departureLabel(departure))}</span><span class="race-badges">${badges}</span></h3>
    <div class="native-my-entry-body${columns?' my-entry-focus':''}">${body}</div>
  </section>`;
}

function raceCards(list){
  const groups=new Map();
  for(const item of list){
    const pilot=item.reg.mine?'mine':item.reg.participantId||item.reg.participantUserId||String(item.reg.name).toLowerCase();
    const key=`${item.event.id}|${pilot}`;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(item);
  }
  return [...groups.values()].map(items=>{
    if(items.length===1)return card(items[0]);
    const {event,departure,reg}=items[0],solo=isSolo(event);
    const starts=[...new Map(items.map(item=>[item.departure.id,item.departure])).values()];
    return `<details class="native-my-entry-card race-card my-entry-race my-entry-grouped ${solo?`is-solo is-solo-${event.access||'open'} sim-${simForEvent(event)}` :`is-endurance endurance-sim-${enduranceSim(event)} event-type-${event.eventType||'private'}`}" data-entry-event="${event.id}">
      <summary class="native-my-entry-header"><span class="native-my-entry-toggle" aria-hidden="true">+</span><span class="sr-only">Détails du départ</span>
        <span class="race-card-top">${solo?departureDateBlock(departure):`<span class="endurance-card-aside">${departureDateBlock(departure)}${enduranceHeader(event)}</span>`}<span class="race-head">
          ${reg.managed?`<strong class="ux-managed-entry-name">${esc(reg.name)}</strong>`:''}
          <h2 class="event-name">${esc(event.name)}</h2>
          <span class="race-meta">${solo?soloCardMeta(event):esc(circuitLabel(event.circuit,enduranceSim(event)))}</span>
          <span class="race-badges">${solo?accessBadge(event):eventTypeBadge(event.eventType,enduranceSim(event))}${[...new Set(items.flatMap(item=>item.reg.groupCategories||[item.reg.category]))].filter(Boolean).map(category=>badge(category,enduranceSim(event))).join('')}<span class="race-start">${starts.length} créneau${starts.length>1?'x':''}</span>${starts.map(start=>`<span class="race-start">${esc(new Date(start.startsAt).toLocaleDateString(localeTag(),{timeZone:'Europe/Paris',day:'numeric',month:'short'}))} · ${esc(departureLabel(start))}</span>`).join('')}</span>
        </span>${solo?eventAccessLogo(event)||circuitVisual(event.circuit,true):circuitVisual(event.circuit,true)}</span>
        <button type="button" class="primary-button native-my-entry-open-event" data-action="open" data-id="${event.id}">Voir ${solo?'l’événement':'la course'}</button>
      </summary>
      <div class="my-entry-slots">${items.map(item=>card(item,true)).join('')}</div>
    </details>`;
  }).join('');
}

export function renderMyEntries() {
  if(state.access!=='member'){renderHome();return;}
  state.page='my-entries';
  // Past races live in the Archivés list; this page is about what is coming up.
  const now=Date.now();
  const all=[...new Map([...state.events,...otherGameEndurances('my-entries',()=>{if(state.page==='my-entries')renderMyEntries();})].map(event=>[event.id,event])).values()];
  const entries=upcomingEntries(all,now)
    .sort((a,b)=>Number(a.departure.startsAt)-Number(b.departure.startsAt));
  // A pilot entered in several categories on a start, still without a crew: one card with all of them.
  const inCrew=({departure,reg})=>(departure.crews||[]).some(crew=>(crew.registrationIds||[]).some(id=>String(id)===String(reg.id)));
  const groups=new Map();
  for(const item of entries){
    const key=isSolo(item.event)||inCrew(item)?item.reg.id:`${item.departure.id}|${item.reg.participantId||String(item.reg.name).toLowerCase()}`;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(item);
  }
  const cards=[...groups.values()].map(list=>list.length===1?list[0]:{...list[0],reg:groupByPilot(list.map(item=>item.reg),list[0].event)[0]});
  // One title when the pilot only has his own entries; the two groups are named only when he also manages others'.
  const managed=cards.some(item=>item.reg.managed);
  const section=(title,list)=>`<section class="native-my-entries-group">
    ${managed?`<div class="native-my-entries-group-heading"><h2>${title}</h2><span>${list.length} inscription${list.length>1?'s':''}</span></div>`:''}
    ${list.length?`<div class="native-my-entry-list">${raceCards(list)}</div>`:'<p class="empty">Aucune inscription.</p>'}
  </section>`;
  if(state.busy||app.querySelector('form,[data-crew-builder-panel]'))invalidateStaticHtml(app);
  commitStaticHtml(app,`<div class="native-my-entries-heading"><h1 class="page-title">MES INSCRIPTIONS</h1>${helpContext('entries')}</div>
    ${section('Mes inscriptions personnelles',cards.filter(item=>item.reg.mine))}
    ${managed?section('Inscriptions que je gère',cards.filter(item=>item.reg.managed)):''}`,JSON.stringify([state.access,state.user?.id,state.community?.id,state.permissions,state.manager]),{regions:'.native-my-entry-list > .native-my-entry-card'});
  notifyRender();
}

