import type {Crew, Departure, RaceEvent, Registration, Row} from '../types.ts';
import {state, esc, pilotNameTip, button, logo, sortedCrews, api, pickableSlots, communityTag} from './core.ts';
import {crewColors} from './crew-colors.ts';
import {shortDateLabel, timeLabel as clockLabel} from '../dates.ts';
import {renderRegistration} from './registration.ts';
import {hoursAxis, hoursBar, coverage as hoursCoverage, absenceText, pilotAbsence, uncoveredText} from './crews-page.ts';
import {pilotName, pilotCars, pilotNote, byPilot} from './pilot-card.ts';
import {crewHead} from './crew-head.ts';
import {gameForEvent, gameEnteredLabel} from '../../shared/catalog.ts';

// « Mes inscriptions »: one thin bar per pilot under the hours of the race, then « Couverture » with the hours nobody drives.
export function pilotLines(event: RaceEvent, departure: Departure, regs: Registration[]) {
  return (
    hoursAxis(event, departure) +
    regs
      .map(
        (reg: Registration) =>
          `<div class="crews-line${reg.mine ? ' is-mine' : ''}"><span>${(state.communities || []).length > 1 ? communityTag(reg) : ''}<span class="pilot-name" ${pilotNameTip(reg)}>${esc(reg.name)}</span>${reg.soloDriver ? SOLO_BADGE : ''}${originInfo(reg)}</span>${hoursBar(event, departure, reg)}</div>`
      )
      .join('')
  );
}
export function crewAvailability(event: RaceEvent, departure: Departure, regs: Registration[]) {
  if (!regs.length) return '<p class="empty crew-empty-roster">Aucun pilote n’a encore rejoint cet équipage.</p>';
  return `<section class="crew-pilot-lines" aria-label="Heures de chaque pilote">${pilotLines(event, departure, regs)}${hoursCoverage(event, departure, regs)}</section>`;
}
const SOLO_BADGE = '<span class="solo-driver-badge" data-tip="Fait la course seul, sans équipier.">SOLO</span>';
const originInfo = (reg: Registration) =>
  reg.addedByName
    ? `<span class="registration-origin-info" data-tip="Inscription ajoutée par ${esc(reg.addedByName)}" aria-label="Inscription ajoutée par ${esc(reg.addedByName)}">ⓘ</span>`
    : '';

// Once a start has begun, crews are frozen by the server: they stay visible without any action.
const startHasBegun = (departure: Departure) => Number(departure.startsAt) <= Date.now();
const categoryMode = (event: RaceEvent) =>
  state.categoryEntry === true &&
  event?.format !== 'solo' &&
  (event?.departures || []).filter((d: Row) => !d.tbd && Number(d.startsAt) > Date.now()).length > 1;
// "Choisir notre départ": select of the official slots, for a crew (or a pilot without crew) of the common start.
export function slotPicker(event: RaceEvent, departure: Departure, {kind, id, version, label}: Row) {
  const slots =
    kind === 'crew' && !departure.tbd
      ? (event.departures || []).filter((d: Row) => d.id !== departure.id && !d.tbd && Number(d.startsAt) > Date.now())
      : pickableSlots(event, departure);
  if (!slots.length) return '';
  return `<label class="slot-picker"><span>${esc(label)}</span><select data-slot-picker data-kind="${kind}" data-id="${id}" data-version="${version}" data-departure="${departure.id}"><option value="">Choisir…</option>${slots.map(slot => `<option value="${slot.id}">${esc(shortDateLabel(slot.startsAt))} · ${esc(clockLabel(slot.time))}</option>`).join('')}</select></label>`;
}
function crewActions(
  crew: Crew,
  departure: Departure,
  entered: string,
  ownMember: Registration | null,
  joinRegistration: Registration | null,
  memberElsewhere: boolean,
  event: RaceEvent,
  otherCommunity = false
) {
  if (startHasBegun(departure) || event.officialScheduleStatus) return '';
  const actions = [];
  const slots = crew.canManage
    ? slotPicker(event, departure, {
        kind: 'crew',
        id: crew.id,
        version: crew.version,
        label: departure.tbd ? 'Choisir notre départ' : 'Changer de départ'
      })
    : '';
  if (slots && departure.tbd) actions.push(slots);
  // « Inscription par catégorie »: the TM places the pilots, they don't join by themselves.
  if (
    !ownMember &&
    !memberElsewhere &&
    !otherCommunity &&
    !crew.gameEntered &&
    state.user &&
    (crew.selfJoinAllowed ?? (!categoryMode(event) || crew.canManage))
  ) {
    const registration = joinRegistration?.id || '';
    actions.push(
      button(
        'join-crew',
        'Rejoindre',
        `data-id="${crew.id}" data-departure="${departure.id}" data-registration="${registration}" data-version="${crew.version}" aria-label="Rejoindre l’équipage ${esc(crew.name)}"`,
        'primary-button crew-join-button'
      )
    );
  }
  if (ownMember)
    actions.push(
      button(
        'leave-crew',
        'Quitter',
        `data-id="${crew.id}" data-departure="${departure.id}" data-registration="${ownMember.id}" data-version="${crew.version}" aria-label="Quitter l’équipage ${esc(crew.name)}"`,
        'link-button crew-leave-button'
      )
    );
  // Every authorized manager can act directly on the race page.
  if (crew.canManage) {
    const managerActions = [];
    actions.push(
      button(
        'edit-crew',
        'Gérer',
        `data-id="${crew.id}" data-departure="${departure.id}" aria-label="Gérer l’équipage ${esc(crew.name)}"`,
        'link-button crew-manage-button'
      )
    );
    if (slots && !departure.tbd) managerActions.push(slots);
    // « Inscrit dans LMU »: said, or taken back, from the menu.
    const mark = (label: string, css: string) =>
      button('crew-entered', label, `data-id="${crew.id}" data-departure="${departure.id}" data-version="${crew.version}"`, css);
    if (crew.gameEntered) managerActions.push(mark(`Retirer « ${entered} »`, 'link-button'));
    else if (crew.registrationIds?.length) managerActions.push(mark(`Marquer « ${entered} »`, 'link-button'));
    managerActions.push(
      button(
        'delete-crew',
        '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg><span>Supprimer</span>',
        `data-id="${crew.id}" data-departure="${departure.id}" data-version="${crew.version}" aria-label="Supprimer l’équipage ${esc(crew.name)}"`,
        'danger-link crew-delete-button'
      )
    );
    actions.push(
      `<details class="crew-event-menu" id="crew-menu-${esc(crew.id)}"><summary aria-label="Actions de ${esc(crew.name)}">⋯</summary><div class="crew-event-menu-items">${managerActions.join('')}</div></details>`
    );
  }
  return actions.length ? `<div class="crew-self-actions">${actions.join('')}</div>` : '';
}

// The crews a pilot without a crew can be put in, in one of his categories; communities never mix.
function assignControl(departure: Departure, regs: Registration[], crews: Crew[]) {
  const targets = crews.flatMap(crew => {
    const reg =
      crew.canManage && regs.find(item => item.category === crew.category && (item.community?.id || '') === (crew.community?.id || ''));
    return reg ? [`<option value="${crew.id}" data-registration="${reg.id}">${esc(crew.name)} · ${esc(crew.category)}</option>`] : [];
  });
  return targets.length
    ? `<label class="crew-event-pilot-control"><span class="sr-only">Affecter ${esc(regs[0].name)} à un équipage</span><select data-event-crew-pilot data-departure="${departure.id}"><option value="">Affecter à…</option>${targets.join('')}</select></label>`
    : '';
}
function crewCard(event: RaceEvent, departure: Departure, crew: Crew, color: string, unassigned: Registration[], allCrews: Crew[]) {
  const regs = (crew.registrationIds || []).map(id => departure.availability.find(reg => reg.id === id)).filter(reg => reg !== undefined);
  const names = regs.map((reg: Registration) => reg.name).join(' · ') || 'Aucun pilote affecté';
  const ownMember = regs.find((reg: Registration) => reg.mine) || null;
  const sameCommunity = (reg: Registration) => (reg.community?.id || '') === (crew.community?.id || '');
  const ownRegistrationIds = new Set(
    (departure.availability || []).filter((reg: Registration) => reg.mine && sameCommunity(reg)).map((reg: Registration) => reg.id)
  );
  const memberElsewhere = allCrews.some(
    (other: Row) => other.id !== crew.id && (other.registrationIds || []).some((id: string) => ownRegistrationIds.has(id))
  );
  // Official race: entered with another community, the player never joins this crew (no mixed crews).
  const ownEntries = (departure.availability || []).filter((reg: Registration) => reg.mine && reg.status !== 'unavailable');
  const otherCommunity = Boolean(event.official) && ownEntries.length > 0 && !ownEntries.some(sameCommunity);
  const joinRegistration =
    ownMember || memberElsewhere
      ? null
      : unassigned.find((reg: Registration) => reg.mine && reg.category === crew.category && sameCommunity(reg)) || null;
  const entered = gameEnteredLabel(gameForEvent(event)),
    missing = regs.length ? uncoveredText(event, departure, regs) : '';
  const ownerBadge = crew.ownedByMe
    ? '<span class="crew-owner-badge" data-tip="Tu as créé cet équipage : tu gères ses pilotes, sa voiture et son inscription dans le jeu.">Responsable</span>'
    : '';
  const actions = crewActions(crew, departure, entered, ownMember, joinRegistration, memberElsewhere, event, otherCommunity);
  return `<div class="crew-card-shell crew-box ${color}">
    <article id="crew-card-${esc(crew.id)}" class="crew-tile" data-crew-id="${crew.id}" aria-label="${esc(crew.name)} · ${esc(names)} · ${esc(crew.car || 'Voiture à choisir')}">
      ${crewHead(event, crew, {mine: Boolean(ownMember), badges: ownerBadge, noCar: 'Voiture à choisir'})}
      <div class="crew-tile-pilots">${
        regs.length
          ? regs
              .map(reg => {
                const absence = absenceText(event, departure, reg);
                return `<div class="crew-tile-pilot">${pilotName(reg, {tag: event.mixedCommunities && !crew.community})}${originInfo(reg)}${absence ? `<span class="pilot-absence">${esc(absence)}</span>` : ''}</div>`;
              })
              .join('')
          : '<span class="is-empty">Aucun pilote</span>'
      }</div>
      ${missing ? `<p class="crew-tile-missing">${esc(missing)}</p>` : ''}
    </article>
    ${actions}
  </div>`;
}

// A pilot entered in several categories on a start shows once, with all of them (his widest hours first).
export function groupByPilot(list: Row[], event: RaceEvent) {
  return byPilot(list as Registration[]).map((regs): Row => {
    if (regs.length === 1) return regs[0];
    const main = regs.find((reg: Registration) => reg.status === 'whole') || regs[0];
    const cars = [...new Set(regs.flatMap((reg: Registration) => (reg.carAny ? [] : reg.cars || [])))];
    return {
      ...main,
      groupCategories: event.categories.filter((category: string) => regs.some((reg: Registration) => reg.category === category)),
      cars,
      carAny: !cars.length
    };
  });
}

// Pilots without a crew (Nathan 2026-12-22): one card per pilot whatever his number of categories, the viewer first.
// His actions (his entry, a crew, a start) are in « ··· ».
function freePilotCard(event: RaceEvent, departure: Departure, regs: Registration[], crews: Crew[]) {
  const [reg] = regs,
    absence = pilotAbsence(event, departure, regs),
    running = startHasBegun(departure);
  const editable = running ? undefined : regs.find(item => item.canEdit),
    edit = editable
      ? button('edit-registration', 'Modifier l’inscription', `data-id="${editable.id}" data-departure="${departure.id}"`, 'link-button')
      : '';
  const assign = running || event.officialScheduleStatus ? '' : assignControl(departure, regs, crews);
  const movable = running ? undefined : regs.find(item => item.canEdit),
    start = movable
      ? slotPicker(event, departure, {kind: 'registration', id: movable.id, version: movable.version, label: 'Choisir le départ'})
      : '';
  const actions = edit + assign + start;
  return `<article class="free-pilot${reg.mine ? ' is-mine' : ''}">
    <div class="free-pilot-head">${pilotName(reg, {tag: event.mixedCommunities})}${reg.mine ? '<span class="free-pilot-you">Toi</span>' : ''}${regs.some(item => item.soloDriver) ? SOLO_BADGE : ''}${originInfo(reg)}${absence ? `<span class="pilot-absence">${esc(absence)}</span>` : ''}${pilotCars(regs)}</div>
    ${pilotNote(regs)}
    ${actions ? `<details class="free-pilot-menu" id="pilot-menu-${esc(reg.id)}"><summary aria-label="Actions pour ${esc(reg.name)}">···</summary><div class="free-pilot-menu-items">${actions}</div></details>` : ''}
  </article>`;
}
// From this many pilots without a crew, one button per category sorts them.
const FILTER_FROM = 12;
const freeCategory = new Map<string, string>();
export function filterFreePilots(departureId: string, category: string) {
  freeCategory.set(departureId, category);
}

export function renderPilots(event: RaceEvent, departure: Departure, options: {crewAction?: {attrs: string; label: string} | null} = {}) {
  const colorOf = crewColors(event),
    crews = sortedCrews(event, departure);
  const assigned = new Set(crews.flatMap(crew => crew.registrationIds || []));
  const unassigned = (departure.availability || [])
    .filter((reg: Registration) => reg.status !== 'unavailable' && !assigned.has(reg.id))
    .sort(
      (a: Row, b: Row) =>
        event.categories.indexOf(a.category) - event.categories.indexOf(b.category) ||
        String(a.name).localeCompare(String(b.name), 'fr', {sensitivity: 'base'})
    );
  const unavailable = (departure.availability || []).filter((reg: Registration) => reg.status === 'unavailable');
  const crewCards = crews.length
    ? crews.map(crew => crewCard(event, departure, crew, colorOf(crew), unassigned, crews)).join('')
    : '<p class="empty">Aucun équipage pour ce départ.</p>';
  const free = byPilot(unassigned).sort(
    ([a], [b]) =>
      Number(Boolean(b.mine)) - Number(Boolean(a.mine)) || String(a.name).localeCompare(String(b.name), 'fr', {sensitivity: 'base'})
  );
  const present = event.categories.filter((category: string) => unassigned.some(reg => reg.category === category));
  const filterable = free.length >= FILTER_FROM && present.length > 1,
    wanted = freeCategory.get(departure.id) || '',
    category = filterable && present.includes(wanted) ? wanted : '';
  const filterButton = (value: string, label: string, count: number) =>
    button(
      'free-category',
      `${label} <small>${count}</small>`,
      `data-value="${esc(value)}" data-departure="${departure.id}" aria-pressed="${value === category}"`,
      'event-filter-button'
    );
  const filters = filterable
    ? `<div class="free-pilots-filter event-filter" role="group" aria-label="Catégorie des pilotes">${filterButton('', 'Toutes', free.length)}${present.map((item: string) => filterButton(item, esc(item), free.filter(regs => regs.some(reg => reg.category === item)).length)).join('')}</div>`
    : '';
  const shown = category ? free.filter(regs => regs.some(reg => reg.category === category)) : free;
  const pilots = free.length
    ? `${filters}<div class="free-pilots">${shown.map(regs => freePilotCard(event, departure, regs, crews)).join('')}</div>`
    : `<p class="empty">${departure.availability.length ? 'Tous les pilotes disponibles ont déjà un équipage.' : 'Aucun pilote inscrit sur ce départ.'}</p>`;
  const unavailableHtml = unavailable.length
    ? `<details class="ux-crew-bucket ux-unavailable-bucket"><summary><span>Pilotes indisponibles</span><strong>${unavailable.length}</strong></summary><div class="ux-crew-bucket-body">${unavailable.map((reg: Registration) => renderRegistration(reg, departure, event)).join('')}</div></details>`
    : '';
  const action = options.crewAction;
  const createCrew = action
    ? `<button type="button" class="primary-button crew-builder-open crew-section-create" ${action.attrs}>${esc(action.label)}</button>`
    : '';
  const tbdNotice = departure.tbd
    ? `<p class="tbd-notice" role="note">${
        pickableSlots(event, departure).length
          ? 'Horaires connus : le responsable de chaque équipage choisit son horaire, un pilote sans équipage choisit le sien.'
          : 'Horaire pas encore connu : inscris-toi et forme ton équipage ici. Quand les horaires seront publiés, chaque équipage choisira son départ.'
      }</p>`
    : '';
  return `<div class="pilot-section">${tbdNotice}<div class="ux-course-overview ux-course-split-overview">
    <section class="ux-course-crews-block"><div class="ux-course-crews-heading"><span class="ux-course-crews-title" role="heading" aria-level="4">Équipages <strong>${crews.length}</strong></span>${createCrew}</div><div class="ux-course-crews-body">${crewCards}</div></section>
    <section class="ux-course-pilots" id="pilots-${departure.id}"><div class="ux-course-crews-heading"><span class="ux-course-crews-title" role="heading" aria-level="4">Cherchent un équipage <strong>${free.length}</strong></span></div>${pilots}${unavailableHtml}</section>
  </div></div>`;
}

// Moves a crew (or a pilot without crew) from the common start to the chosen official slot.
export async function pickSlot(select: any) {
  if (!select.value) return false;
  const path = select.dataset.kind === 'crew' ? `/api/crews/${select.dataset.id}` : `/api/registrations/${select.dataset.id}/departure`;
  if (
    select.dataset.kind === 'crew' &&
    !confirm('Déplacer cet équipage avec tous ses pilotes ? Les disponibilités du nouveau départ seront vérifiées.')
  ) {
    select.value = '';
    return false;
  }
  await api(path, 'PATCH', {departureId: select.value, version: Number(select.dataset.version)});
  if (select.dataset.kind === 'crew') {
    state.selectedDepartureId = select.value;
    state.eventLinkFocus = {departureId: select.value, crewId: select.dataset.id};
    state.planningDay = null;
    state.planningWindow = null;
  }
  return true;
}
// « Inscrit dans LMU » on or off (one click: it can be taken back).
export async function toggleCrewEntered(crew: Crew) {
  await api(`/api/crews/${crew.id}`, 'PATCH', {gameEntered: !crew.gameEntered, version: crew.version});
}
