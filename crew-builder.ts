import type {Crew, Departure, RaceEvent, Registration, Row, Session} from './front/types.ts';
import {helpContext} from './front/context-help.ts';
import {lmp2Car} from './shared/catalog.ts';
import {crewBuilderCars, crewBuilderCommunityOptions, crewBuilderGame} from './front/crew-builder-logic.ts';
import {shortDateLabel, timeLabel} from './front/dates.ts';
import {hoursAxis, hoursBar, coverage as hoursCoverage} from './front/app/crews-page.ts';
import {carLabel, communityTag, logo} from './front/app/core.ts';
import {confirmDialog} from './front/app/confirm-dialog.ts';
import {trapFocus} from './front/focus-trap.ts';
import {introduceCommunitiesOnce} from './front/community-intro.ts';

const app = document.getElementById('app');
let eventsCache: RaceEvent[] | null = null;
let sessionCache: any = null,
  // Read again at the next opening; an open window keeps the session it was drawn with.
  sessionStale = false;
let builderState: any = null;
let builderPanel: any = null;
let pendingMessage: any = null;
let submitting = false;
// Opened from the organisers' « Équipages » page (front/app/crews-page.ts): the race and its simulator, as the
// page lists several races of both simulators.
let context: any = null;

const esc = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    char => (({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}) as Record<string, string>)[char]
  );

async function api(path: string, method = 'GET', data?: Row) {
  const response = await fetch(path, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: method === 'GET' ? {} : {'Content-Type': 'application/json'},
    body: method === 'GET' ? undefined : JSON.stringify(data || {})
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'Cette action a échoué.');
  return result;
}

async function loadSession() {
  if (!sessionCache || sessionStale) {
    sessionCache = await api('/api/session');
    sessionStale = false;
  }
  return sessionCache;
}

const currentFallbackGame = () => ((globalThis as any).__ENDURANCE_GAME__ === 'iracing' ? 'iracing' : 'lmu');
let eventsCacheGame = '';
async function loadEvents(force = false) {
  if (!force && app?.querySelector('[data-event-id]') && app.eventViewData) return app.eventViewData.events;
  // Crews are only built for upcoming starts of the current simulator (or of the race opened from « Équipages »).
  const game = context?.game || currentFallbackGame();
  if (!force && eventsCache && eventsCacheGame === game) return eventsCache;
  eventsCacheGame = game;
  const result = await api(`/api/races?game=${game}&scope=upcoming`);
  eventsCache = Array.isArray(result.events) ? result.events : [];
  // Common start whose time is not known yet: "à définir", as on the race page (front/app/core.ts).
  for (const event of eventsCache!)
    for (const departure of event.departures || [])
      if ((departure.tbd || event.schedulePending) && !departure.clock) {
        departure.clock = departure.time;
        departure.time = 'à définir';
        departure.hideClock = true;
      }
  return eventsCache;
}

function currentEventId() {
  return app?.querySelector('[data-event-id]')?.dataset.eventId || context?.eventId || '';
}

function futureDepartures(event: RaceEvent) {
  return (event?.departures || []).filter((departure: Departure) => Number(departure.startsAt) > Date.now());
}

function currentOpenDepartureId() {
  const open = app?.querySelector('.departure-fold[open][id]');
  return open?.id?.replace(/^departure-/, '') || '';
}

function defaultDeparture(event: RaceEvent, preferredId = '') {
  const future = futureDepartures(event);
  const visibleId = preferredId || currentOpenDepartureId();
  return future.find((departure: Departure) => departure.id === visibleId) || (preferredId ? null : future[0]) || null;
}

function assignedIds(departure: Departure, exceptCrewId = null) {
  return new Set(
    (departure?.crews || []).filter((crew: Crew) => crew.id !== exceptCrewId).flatMap((crew: Crew) => crew.registrationIds || [])
  );
}

// On an official race (common to every community), a crew belongs to one community and never mixes them: only the
// entries of the crew's community are offered.
const communityOf = (registration: Registration) => registration?.community?.id || sessionCache?.community?.id || '';
const inCrewCommunity = (registration: Registration) =>
  !builderState?.communityId || communityOf(registration) === builderState.communityId;

function ownAvailableRegistrations(departure: Departure) {
  const assigned = assignedIds(departure);
  return (departure?.availability || []).filter(
    (registration: Registration) =>
      registration.mine && registration.status !== 'unavailable' && !assigned.has(registration.id) && inCrewCommunity(registration)
  );
}

function availableCandidates(event: RaceEvent, departure: Departure, category: string, editingCrewId = null) {
  if (!departure) return [];
  const registrations = departure.availability || [];
  const otherCrews = (departure.crews || []).filter((crew: Crew) => crew.id !== editingCrewId);
  const assignedRegistrationIds = new Set(otherCrews.flatMap((crew: Crew) => crew.registrationIds || []));
  const assignedParticipants = new Set(
    registrations
      .filter((registration: Registration) => assignedRegistrationIds.has(registration.id) && registration.participantId)
      .map((registration: Registration) => registration.participantId)
  );
  const seen = new Set();
  return registrations.filter((registration: Registration) => {
    if (registration.status === 'unavailable' || registration.category !== category || !inCrewCommunity(registration)) return false;
    if (assignedRegistrationIds.has(registration.id)) return false;
    if (registration.participantId && assignedParticipants.has(registration.participantId)) return false;
    const key = registration.participantId || registration.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const selectedRegistrations = (departure: Departure): Registration[] =>
  (departure?.availability || []).filter((registration: Registration) => (builderState?.registrationIds || []).includes(registration.id));

// How many of the ticked pilots want each car, on the car itself: chosen from what the crew wants (Nathan 2026-12-23).
function carWish(departure: Departure, car: string) {
  const names = selectedRegistrations(departure)
    .filter((registration: Registration) => registration.cars?.includes(car))
    .map((registration: Registration) => registration.name);
  const who = `Voulue par ${names.join(', ')}`;
  return names.length ? `<b data-tip="${esc(who)}" aria-label="${esc(who)}">${names.length}</b>` : '';
}
const wishHint = (departure: Departure) =>
  selectedRegistrations(departure).some((registration: Registration) => registration.cars?.length)
    ? 'Le chiffre : pilotes cochés qui la veulent.'
    : '';

// The crew's hours put together, under those of its pilots.
function coverageMarkup(event: RaceEvent, departure: Departure) {
  const selected = selectedRegistrations(departure);
  return selected.length ? hoursCoverage(event, departure, selected) : '';
}

// One pilot per line: who he is and what he wishes, then his hours under the same scale as the others.
function pilotLine(event: RaceEvent, departure: Departure, registration: Registration, required = false) {
  const checked = builderState.registrationIds.includes(registration.id);
  const cars =
    !lmp2Car(registration.category) && registration.cars?.length
      ? registration.cars.map((car: string) => `<span class="pilot-cars-item">${carLabel(car, '')}</span>`).join('')
      : '';
  const wishes = [
    required ? 'Responsable' : '',
    registration.preferredPilot ? `Avec ${registration.preferredPilot}` : '',
    registration.comment ? `« ${registration.comment} »` : ''
  ]
    .filter(Boolean)
    .join(' · ');
  return `<label class="crew-builder-pilot ${checked ? 'is-selected' : ''}${required ? ' is-locked' : ''}">
    <input type="checkbox" name="builderPilot" value="${registration.id}" ${checked ? 'checked' : ''} ${required ? 'disabled' : ''}>
    <span class="crew-builder-pilot-who"><strong translate="no">${communityTag(registration)}${esc(registration.name)}</strong>${cars || wishes ? `<small>${cars}${wishes ? `<span>${esc(wishes)}</span>` : ''}</small>` : ''}</span>
    ${hoursBar(event, departure, registration)}
  </label>`;
}

function submitLabel() {
  const count = builderState?.registrationIds?.length || 0;
  return `${builderState?.mode === 'edit' ? 'Enregistrer' : 'Créer l’équipage'}${count ? ` · ${count} pilote${count > 1 ? 's' : ''}` : ''}`;
}

function createCategories(event: RaceEvent, departure: Departure) {
  if (builderState.manager) return event.categories;
  return [...new Set(ownAvailableRegistrations(departure).map((reg: Registration) => reg.category))];
}

// First step of a crew on an official race: the community it belongs to, any of the player's communities
// whatever the site he is on (then its entries only, and his rights there).
function communityOptions(event: RaceEvent, departure: Departure, session: Session) {
  return crewBuilderCommunityOptions(event, departure, session, context?.game, currentFallbackGame());
}
// TDZ enters its crews in the game as « TONDEUZ AGAZON - name »: a reminder in front of the field, for whoever fills it in.
// Never saved, nor shown on the site or Discord (Nathan 2026-12-22).
function gamePrefix(field: string) {
  const id = builderState.communityId,
    site = sessionCache?.community?.id || '';
  const tdz =
    !id || id === site
      ? sessionCache?.eventTdz === true
      : (sessionCache?.communities || []).some((item: Row) => item.id === id && item.slug === 'tdz');
  return tdz
    ? `<span class="crew-game-prefix" data-tip="À écrire devant le nom dans le jeu. Pas affiché sur le site ni sur Discord."><span>TONDEUZ AGAZON -</span>${field}</span>`
    : field;
}
function chooseCommunity(event: RaceEvent, departure: Departure, id: string) {
  const siteManager = builderState.siteManager;
  const site = sessionCache?.community?.id || '';
  const option = (builderState.communityOptions || []).find((item: Row) => item.id === id);
  builderState.communityId = id;
  builderState.manager = !id || id === site ? siteManager : Boolean(option?.manageCrews);
  const own = ownAvailableRegistrations(departure);
  builderState.category = builderState.manager ? event.categories[0] || '' : own[0]?.category || '';
  builderState.ownerRegistrationId = builderState.manager
    ? null
    : own.find((reg: Registration) => reg.category === builderState.category)?.id || null;
  builderState.registrationIds = builderState.ownerRegistrationId ? [builderState.ownerRegistrationId] : [];
}
function communityMarkup(event: RaceEvent, departure: Departure) {
  const options = builderState.communityOptions || [];
  return `<div class="crew-builder-overlay" data-crew-builder-overlay><section class="crew-builder-panel registration-sheet" data-crew-builder-panel role="dialog" aria-modal="true" aria-labelledby="crew-builder-title">
    <div class="registration-workspace-head"><div class="registration-workspace-title"><h2 id="crew-builder-title" tabindex="-1">${builderState.siteManager ? 'Créer un nouvel équipage' : 'Créer mon équipage'}</h2><p>${esc(event.name)} · ${esc(shortDateLabel(departure.startsAt))} · ${esc(timeLabel(departure.time))}</p></div><span class="registration-workspace-actions">${helpContext('crew')}<button type="button" class="secondary-button registration-close-button" data-crew-builder-cancel>Fermer</button></span></div>
    <div class="registration-stepper"><p class="registration-step-label">Communauté</p>
      <div class="community-choice"><span class="form-label">Pour quelle communauté ?</span><p class="registration-step-help">Course officielle : un équipage réunit les pilotes d’une seule communauté.</p>
      <div class="community-choice-list">${options.map((item: Row) => `<button type="button" class="community-choice-button" data-crew-builder-community="${esc(item.id)}">${item.logoUrl ? `<img src="${esc(item.logoUrl)}" alt="">` : `<span class="community-choice-short" style="--tag:${esc(item.accent || '#8e9996')}">${esc(String(item.shortName || item.name).slice(0, 4))}</span>`}<strong>${esc(item.name)}</strong></button>`).join('')}</div></div>
    </div>
  </section></div>`;
}

function panelMarkup(event: RaceEvent) {
  const editMode = builderState.mode === 'edit';
  const departure = futureDepartures(event).find((item: Departure) => item.id === builderState.departureId);
  if (departure && !editMode && !builderState.communityId && builderState.communityOptions?.length > 1)
    return communityMarkup(event, departure);
  if (!departure)
    return `<section class="crew-builder-panel"><div class="crew-builder-heading"><div><span class="creation-kicker">FORMATION D’ÉQUIPAGE</span><h2>Aucun départ disponible</h2></div><button type="button" class="secondary-button" data-crew-builder-cancel>Fermer</button></div><p class="creation-help">Ce départ est déjà passé.</p></section>`;
  const categories = editMode ? event.categories : createCategories(event, departure);
  if (!categories.includes(builderState.category)) builderState.category = categories[0] || '';
  const game = crewBuilderGame(event, context?.game, currentFallbackGame());
  const allCars = crewBuilderCars(event, builderState.category, context?.game, currentFallbackGame());
  if (!allCars.includes(builderState.car)) builderState.car = lmp2Car(builderState.category);
  if (!builderState.category)
    return `<section class="crew-builder-panel"><div class="crew-builder-heading"><div><span class="creation-kicker">FORMATION D’ÉQUIPAGE</span><h2>Inscription nécessaire</h2><p>Inscris-toi d’abord sur ce départ${builderState.communityId && builderState.communityOptions?.length > 1 ? ' avec cette communauté' : ''} pour pouvoir créer ton équipage.</p></div>${builderState.communityOptions?.length > 1 ? '<button type="button" class="secondary-button" data-crew-builder-community="">Changer de communauté</button>' : ''}<button type="button" class="secondary-button" data-crew-builder-cancel>Fermer</button></div></section>`;
  const candidates = availableCandidates(event, departure, builderState.category, editMode ? builderState.crewId : null);
  const ownerRegistration = !builderState.manager && !editMode ? candidates.find((reg: Registration) => reg.mine) : null;
  if (ownerRegistration) builderState.ownerRegistrationId = ownerRegistration.id;
  {
    builderState.registrationIds = builderState.registrationIds.filter((id: string) => candidates.some(candidate => candidate.id === id));
    if (builderState.pendingRegistrationId && candidates.some(candidate => candidate.id === builderState.pendingRegistrationId)) {
      if (!builderState.registrationIds.includes(builderState.pendingRegistrationId))
        builderState.registrationIds.push(builderState.pendingRegistrationId);
      builderState.pendingRegistrationId = null;
    }
    if (
      builderState.ownerRegistrationId &&
      candidates.some(candidate => candidate.id === builderState.ownerRegistrationId) &&
      !builderState.registrationIds.includes(builderState.ownerRegistrationId)
    )
      builderState.registrationIds.unshift(builderState.ownerRegistrationId);
  }
  const memberCategoryLocked = editMode && builderState.originalRegistrationIds.length > 0;
  const title = editMode
    ? `Gérer « ${esc(builderState.name || 'Équipage')} »`
    : builderState.manager
      ? 'Créer un nouvel équipage'
      : 'Créer mon équipage';
  const enteredNote = builderState.gameEntered
    ? '<p class="crew-builder-warning">Pense à reporter tes changements dans le jeu. Si tu modifies les pilotes ou la voiture, un gestionnaire devra confirmer à nouveau dans EM.</p>'
    : '';
  const categoryNote = memberCategoryLocked
    ? '<small class="crew-builder-help">Pour changer, retire d’abord tous les pilotes.</small>'
    : '';

  const foreign = Boolean(builderState.communityId && builderState.communityId !== (sessionCache?.community?.id || ''));
  // Locked by its pilots: only the crew's category, nothing else to choose.
  const categoryChips = (memberCategoryLocked ? [builderState.category] : categories)
    .map((category: string) => {
      const count = availableCandidates(event, departure, category, editMode ? builderState.crewId : null).length,
        active = category === builderState.category;
      return `<button type="button" class="race-filter-chip${active ? ' active' : ''}" data-crew-builder-category="${esc(category)}" aria-pressed="${active}" ${memberCategoryLocked ? 'disabled' : ''}>${logo(category, game)}<span>${esc(category)}</span><small aria-label="${count} pilote${count > 1 ? 's' : ''} disponible${count > 1 ? 's' : ''}">${count}</small></button>`;
    })
    .join('');
  const wantedCars = new Set(
    allCars.filter((car: string) => selectedRegistrations(departure).some((reg: Registration) => reg.cars?.includes(car)))
  );
  const shownMobile = new Set(['', ...(builderState.car ? [builderState.car] : []), ...wantedCars]);
  const extraCount = allCars.filter((car: string) => !shownMobile.has(car)).length;
  const carChips = ['', ...allCars]
    .map((car: string) => {
      const extra = car && !shownMobile.has(car) ? ' is-extra-car' : '';
      return `<label class="race-filter-chip${extra}" data-crew-builder-car="${esc(car)}"><input type="radio" name="builderCar" value="${esc(car)}" aria-label="${esc(car || 'À définir')}" ${car === builderState.car ? 'checked' : ''}>${carLabel(car, 'À définir')}<span data-crew-builder-wish="${esc(car)}">${car ? carWish(departure, car) : ''}</span></label>`;
    })
    .join('');
  const moreCarsBtn = extraCount
    ? `<button type="button" class="race-filter-chip crew-cars-more" data-crew-builder-more-cars aria-expanded="${Boolean(builderState.showAllCars)}">+ ${extraCount} autre${extraCount > 1 ? 's' : ''} voiture${extraCount > 1 ? 's' : ''}</button>`
    : '';
  // The crew's pilots first, as it was when the window opened: a line never moves under the pointer.
  const original = new Set([builderState.ownerRegistrationId, ...builderState.originalRegistrationIds]);
  const pilots = [...candidates].sort((a: Registration, b: Registration) => Number(original.has(b.id)) - Number(original.has(a.id)));
  return `<div class="crew-builder-overlay" data-crew-builder-overlay><section class="crew-builder-panel registration-sheet" data-crew-builder-panel data-crew-foreign="${foreign}" role="dialog" aria-modal="true" aria-labelledby="crew-builder-title">
    <div class="registration-workspace-head"><div class="registration-workspace-title"><h2 id="crew-builder-title" tabindex="-1">${title}</h2><p>${esc(event.name)} · ${esc(shortDateLabel(departure.startsAt))} · ${esc(timeLabel(departure.time))}</p></div><span class="registration-workspace-actions">${helpContext('crew')}<button type="button" class="secondary-button registration-close-button" data-crew-builder-cancel>Fermer</button></span></div>
    <form class="crew-builder-form" data-crew-builder-form>
      ${enteredNote}
      <div class="crew-builder-fields">
        <label class="crew-builder-name"><span class="form-label">Nom de l’équipage</span>${gamePrefix(`<input name="builderName" maxlength="60" required value="${esc(builderState.name)}" placeholder="Ex. Équipage Alpha">`)}</label>
        <div role="group" aria-label="Catégorie"><span class="form-label">Catégorie${categoryNote}</span><input type="hidden" name="builderCategory" value="${esc(builderState.category)}"><div class="entry-car-list">${categoryChips}</div></div>
      </div>
      ${lmp2Car(builderState.category) ? '' : `<fieldset class="crew-builder-cars${builderState.showAllCars || !extraCount ? ' is-all-cars' : ''}"><legend class="form-label">Voiture<small class="crew-builder-help" data-crew-builder-wish-hint>${wishHint(departure)}</small></legend><div class="entry-car-list">${carChips}${moreCarsBtn}</div></fieldset>`}
      <section class="crew-builder-lineup"><div class="crew-builder-lineup-top"><div class="crew-builder-lineup-head"><span class="form-label">Pilotes</span></div>${pilots.length ? hoursAxis(event, departure) : ''}</div>
        ${pilots.length ? `<div class="crew-builder-pilots">${pilots.map((registration: Registration) => pilotLine(event, departure, registration, registration.id === builderState.ownerRegistrationId)).join('')}</div>` : '<p class="crew-builder-empty">Aucun pilote disponible dans cette catégorie.</p>'}
        <div data-crew-builder-coverage>${coverageMarkup(event, departure)}</div>
      </section>
      <p class="creation-error crew-builder-error" data-crew-builder-error hidden></p>
      <div class="registration-step-nav"><button type="submit" class="primary-button registration-next" data-crew-builder-submit>${submitLabel()}</button></div>
    </form>
  </section></div>`;
}

let releaseBuilderTrap: (() => void) | null = null;
function renderPanel(event: RaceEvent, {scroll = false} = {}) {
  const root = app?.querySelector('#crew-builder-root');
  if (!root) return;
  releaseBuilderTrap?.();
  releaseBuilderTrap = null;
  root.innerHTML = panelMarkup(event);
  builderPanel = root.querySelector('[data-crew-builder-panel]');
  if (builderPanel instanceof HTMLElement) releaseBuilderTrap = trapFocus(builderPanel, {returnFocus: null});
  document.dispatchEvent(new CustomEvent('crew-builder:rendered'));
  if (scroll) builderPanel?.querySelector('#crew-builder-title')?.focus({preventScroll: true});
}

function selectBuilderCategory(event: RaceEvent, category: string) {
  if (!builderState || (builderState.mode === 'edit' && builderState.originalRegistrationIds.length)) return;
  const departure = event.departures.find((item: Row) => item.id === builderState.departureId);
  if (!departure || !event.categories.includes(category)) return;
  builderState.category = category;
  builderState.car = '';
  builderState.showAllCars = false;
  builderState.ownerRegistrationId =
    !builderState.manager && builderState.mode === 'create'
      ? ownAvailableRegistrations(departure).find((reg: Registration) => reg.category === category)?.id || null
      : null;
  builderState.registrationIds = builderState.ownerRegistrationId ? [builderState.ownerRegistrationId] : [];
  renderPanel(event);
  builderPanel?.querySelector('[data-crew-builder-category][aria-pressed="true"]')?.focus({preventScroll: true});
}

function updateCoverage(event: RaceEvent) {
  const departure = event?.departures?.find((item: Departure) => item.id === builderState?.departureId);
  const coverage = builderPanel?.querySelector('[data-crew-builder-coverage]');
  if (coverage && departure) coverage.innerHTML = coverageMarkup(event, departure);
  if (departure) {
    const wanted = new Set(selectedRegistrations(departure).flatMap((registration: Registration) => registration.cars || []));
    let extraCount = 0;
    for (const chip of builderPanel?.querySelectorAll('[data-crew-builder-car]') || []) {
      const car = chip.dataset.crewBuilderCar || '';
      const isExtra = Boolean(car && car !== builderState.car && !wanted.has(car));
      chip.classList.toggle('is-extra-car', isExtra);
      if (isExtra) extraCount++;
    }
    const more = builderPanel?.querySelector('[data-crew-builder-more-cars]');
    if (more) {
      more.textContent = `+ ${extraCount} autre${extraCount > 1 ? 's' : ''} voiture${extraCount > 1 ? 's' : ''}`;
      more.hidden = extraCount === 0 || Boolean(builderState.showAllCars);
    }
    for (const wish of builderPanel?.querySelectorAll('[data-crew-builder-wish]') || [])
      wish.innerHTML = wish.dataset.crewBuilderWish ? carWish(departure, wish.dataset.crewBuilderWish) : '';
    const hint = builderPanel?.querySelector('[data-crew-builder-wish-hint]');
    if (hint) hint.textContent = wishHint(departure);
  }
  const submit = builderPanel?.querySelector('[data-crew-builder-submit]');
  if (submit) submit.textContent = submitLabel();
}

function showBuilderError(message: string) {
  const box = builderPanel?.querySelector('[data-crew-builder-error]');
  if (!box) return;
  box.textContent = message;
  box.hidden = false;
}

// What the window holds, to know whether closing it would lose something.
let openedWith = '',
  opener: HTMLElement | null = null;
const contents = () =>
  JSON.stringify([builderState?.name, builderState?.category, builderState?.car, [...(builderState?.registrationIds || [])].sort()]);
async function askToClose() {
  if (submitting) return;
  if (contents() !== openedWith && !(await confirmDialog('Fermer sans enregistrer ?', 'Tes changements seront perdus.', 'Fermer'))) return;
  closeBuilder();
  if (opener?.isConnected) opener.focus({preventScroll: true});
}

function closeBuilder() {
  releaseBuilderTrap?.();
  releaseBuilderTrap = null;
  builderState = null;
  const root = app?.querySelector('#crew-builder-root');
  if (root) root.replaceChildren();
  builderPanel = null;
}

function insertPendingMessage() {
  if (!pendingMessage) return;
  const root = app?.querySelector('#crew-builder-root');
  if (!root) return;
  const message = document.createElement('p');
  message.dataset.crewBuilderMessage = 'true';
  message.className = pendingMessage.error ? 'creation-error crew-builder-result' : 'creation-success crew-builder-result';
  message.textContent = pendingMessage.text;
  root.replaceChildren(message);
  pendingMessage = null;
}

function decorateEventView() {
  // Outside a race page, the builder lives on the « Équipages » page only.
  if (context && !app?.querySelector('[data-crews-page]')) context = null;
  const eventId = currentEventId();
  if (!eventId) {
    builderState = null;
    builderPanel = null;
    return;
  }
  insertPendingMessage();
  if (builderState && builderState.eventId !== eventId) {
    closeBuilder();
    return;
  }
  if (builderState?.eventId === eventId && !app.querySelector('[data-crew-builder-panel]')) {
    loadEvents()
      .then(events => {
        const event = events.find((item: Departure) => item.id === builderState?.eventId);
        if (event && currentEventId() === event.id && builderState?.eventId === event.id) renderPanel(event);
      })
      .catch(() => {});
  }
}

async function refreshMainView() {
  sessionStale = true;
  eventsCache = null;
  // The race page reloads its data and re-renders (front/app/actions.ts listens for this).
  document.dispatchEvent(new CustomEvent('endurance:refresh'));
}

// `options` (« Équipages » page): {eventId, game, registrationIds, name, category, car, requestId}, a crew
// already filled in (a pilot's request, or the pilots ticked on the page).
async function openBuilder(crewId = null, preferredDepartureId = '', preset: Row = {}) {
  if (preset.eventId) {
    context = {eventId: preset.eventId, game: preset.game === 'iracing' ? 'iracing' : 'lmu'};
    eventsCache = null;
  }
  const eventId = preset.eventId || currentEventId();
  if (!eventId) return;
  try {
    const [events, session] = await Promise.all([loadEvents(), loadSession()]);
    const event = events.find((item: Row) => item.id === eventId);
    if (!event) throw new Error('Événement introuvable. Actualise la page.');
    if (!session.user) throw new Error('Connecte-toi avec Discord pour gérer un équipage.');
    // "Gérer tous les équipages" in this community (Discord roles).
    // The organisers (« Équipages ») compose crews for others: they are not put in the crew they create.
    const manager = (session.permissions || []).includes('manage_registrations') || (session.permissions || []).includes('crews');

    if (crewId) {
      let found = null;
      for (const departure of event.departures || []) {
        const crew = (departure.crews || []).find((item: Row) => item.id === crewId);
        if (crew) {
          found = {departure, crew};
          break;
        }
      }
      if (!found) throw new Error('Équipage introuvable. Actualise la page.');
      if (!found.crew.canManage) throw new Error('Tu n’es pas responsable de cet équipage.');
      if (found.departure.startsAt <= Date.now()) throw new Error('Ce départ est passé. L’équipage est verrouillé.');
      builderState = {
        mode: 'edit',
        eventId,
        manager,
        siteManager: manager,
        communityId: found.crew.community?.id || '',
        crewId: found.crew.id,
        version: found.crew.version,
        departureId: found.departure.id,
        category: found.crew.category,
        car: found.crew.car || '',
        name: found.crew.name,
        gameEntered: !!found.crew.gameEntered,
        ownerRegistrationId: null,
        registrationIds: [...(found.crew.registrationIds || [])],
        originalRegistrationIds: [...(found.crew.registrationIds || [])]
      };
    } else {
      const departure = defaultDeparture(event, preferredDepartureId);
      if (!departure) throw new Error('Ce départ n’est plus disponible. Actualise la page.');
      const own = ownAvailableRegistrations(departure);
      const options = communityOptions(event, departure, session);
      if (event.official && crewBuilderGame(event, context?.game, currentFallbackGame()) === 'iracing' && !options.length)
        throw new Error('Aucune de tes communautés n’affiche les courses iRacing.');
      if (!manager && !own.length && !options.some((item: Row) => item.manageCrews))
        throw new Error('Inscris-toi d’abord sur ce départ avant de créer ton équipage.');
      builderState = {
        mode: 'create',
        eventId,
        manager,
        siteManager: manager,
        communityOptions: options,
        communityId: '',
        departureId: departure.id,
        category: '',
        car: '',
        name: '',
        gameEntered: false,
        ownerRegistrationId: null,
        registrationIds: [],
        originalRegistrationIds: []
      };
      const prefilled = Boolean(preset.registrationIds?.length || preset.category);
      // Only one possible community (always, on a race of the site's community): chosen already. Prefilled from the
      // « Équipages » page: the site's community, whose pilots they are (asking would wipe the request).
      if (options.length <= 1) chooseCommunity(event, departure, options[0]?.id || '');
      else if (prefilled)
        chooseCommunity(
          event,
          departure,
          options.some((item: Row) => item.id === session.community?.id) ? session.community?.id || '' : options[0]?.id || ''
        );
      // Prefilled (« Équipages » page): the request's or the ticked pilots, its name, category and car.
      if (prefilled) {
        if (preset.category && event.categories.includes(preset.category)) builderState.category = preset.category;
        builderState.name = preset.name || builderState.name;
        builderState.car = preset.car || '';
        builderState.registrationIds = [...(preset.registrationIds || [])];
        builderState.requestId = preset.requestId || null;
      }
    }

    renderPanel(event, {scroll: true});
    openedWith = contents();
    // The first crew: how communities work, explained once.
    if (!crewId) introduceCommunitiesOnce(session.communities || [], session.user?.communityIntroSeen === true);
  } catch (error) {
    pendingMessage = {error: true, text: error?.message || 'Impossible d’ouvrir l’éditeur d’équipage.'};
    insertPendingMessage();
  }
}

async function createCrew() {
  const result = await api(`/api/races/${builderState.eventId}/departures/${builderState.departureId}/crews`, 'POST', {
    name: builderState.name,
    category: builderState.category,
    car: builderState.car,
    registrationIds: builderState.registrationIds,
    ...(builderState.manager ? {join: false} : {}),
    ...(builderState.communityId && builderState.communityId !== sessionCache?.community?.id ? {communityId: builderState.communityId} : {})
  });
  const createdId = result.id,
    removedRegistrations = Number(result.removedRegistrations) || 0;
  // A pilot's request (« Demander un équipage »): done, the pilot is told.
  if (builderState.requestId) await api(`/api/crew-requests/${builderState.requestId}/accept`, 'POST', {crewId: createdId});
  return {createdId, removedRegistrations};
}

async function editCrew() {
  const events = await loadEvents(true);
  const event = events.find((item: Departure) => item.id === builderState.eventId);
  const departure = event?.departures?.find((item: Departure) => item.id === builderState.departureId);
  const crew = departure?.crews?.find((item: Departure) => item.id === builderState.crewId);
  if (!crew) throw new Error('Équipage introuvable. Actualise la page.');
  if (!crew.canManage) throw new Error('Tu n’es pas responsable de cet équipage.');

  await api(`/api/crews/${crew.id}`, 'PATCH', {
    name: builderState.name,
    category: builderState.category,
    car: builderState.car,
    version: crew.version
  });

  // A closed crew remains editable by its manager.

  let version = crew.version + 1;
  const current = new Set(crew.registrationIds || []);
  const wanted = new Set(builderState.registrationIds || []);
  let removedRegistrations = 0;

  for (const registrationId of wanted) {
    if (current.has(registrationId)) continue;
    const memberResult = await api(`/api/crews/${crew.id}/members`, 'POST', {registrationId, version});
    removedRegistrations += Number(memberResult.removedRegistrations) || 0;
    version += 1;
  }
  for (const registrationId of current) {
    if (wanted.has(registrationId)) continue;
    await api(`/api/crews/${crew.id}/members/${registrationId}`, 'DELETE', {version});
    version += 1;
  }
  return {removedRegistrations};
}

async function submitBuilder(form: HTMLFormElement) {
  if (submitting || !builderState) return;
  submitting = true;
  const submit = form.querySelector('[data-crew-builder-submit]');
  if (submit) submit.disabled = true;
  const mode = builderState.mode;
  try {
    builderState.name = (form.elements.builderName?.value ?? builderState.name).trim();
    builderState.car = form.elements.builderCar?.value ?? builderState.car;
    if (!builderState.name) throw new Error('Indique le nom de l’équipage.');
    const current = (await loadEvents()).find((event: RaceEvent) => event.id === builderState.eventId);
    const dep = current?.departures?.find((d: Departure) => d.id === builderState.departureId);
    const selected = (dep?.availability || []).filter(
      (reg: Registration) => builderState.registrationIds.includes(reg.id) && !builderState.originalRegistrationIds.includes(reg.id)
    );
    const selectedIds = new Set(selected.map((reg: Registration) => reg.id)),
      participants = new Set(selected.map((reg: Registration) => reg.participantId).filter(Boolean));
    const date = (at: number) =>
      new Intl.DateTimeFormat('fr-FR', {
        timeZone: 'Europe/Paris',
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit'
      }).format(at);
    const sameDay = (at: number) => new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Paris'}).format(at);
    const removed = (current?.departures || []).flatMap((d: Departure) => {
      if (d.id !== dep?.id && !sessionCache?.categoryEntry && sameDay(d.startsAt) !== sameDay(dep.startsAt)) return [];
      const assigned = assignedIds(d);
      return (d.availability || [])
        .filter(
          (reg: Registration) =>
            participants.has(reg.participantId) && inCrewCommunity(reg) && !selectedIds.has(reg.id) && !assigned.has(reg.id)
        )
        .map((reg: Registration) => `${reg.name} · ${reg.category} · ${date(d.startsAt)}`);
    });
    if (removed.length && !(await confirmDialog('Retirer les autres inscriptions ?', removed.join(' ; '), 'Continuer'))) return;
    const result = mode === 'edit' ? await editCrew() : await createCrew();
    const suffix = result.removedRegistrations
      ? ` ${result.removedRegistrations} autre(s) inscription(s) des pilotes ont été retirées.`
      : '';
    pendingMessage = {
      error: false,
      text: mode === 'edit' ? `Équipage « ${builderState.name} » mis à jour.${suffix}` : `Équipage « ${builderState.name} » créé.${suffix}`
    };
    closeBuilder();
    await refreshMainView();
  } catch (error) {
    showBuilderError(error?.message || `Impossible de ${mode === 'edit' ? 'modifier' : 'créer'} cet équipage.`);
  } finally {
    submitting = false;
    if (submit?.isConnected) submit.disabled = false;
  }
}

document.addEventListener('click', (event: any) => {
  const create = event.target.closest('[data-crew-builder-open]');
  if (create) {
    event.preventDefault();
    const data = create.dataset;
    opener = create;
    void openBuilder(
      null,
      data.departure || '',
      data.event
        ? {
            eventId: data.event,
            game: data.game,
            registrationIds: (data.registrations || '').split(',').filter(Boolean),
            name: data.name || '',
            category: data.category || '',
            car: data.car || '',
            requestId: data.request || ''
          }
        : {}
    );
    return;
  }
  const edit = event.target.closest('[data-action="edit-crew"]');
  if (edit) {
    event.preventDefault();
    event.stopPropagation();
    opener = edit;
    void openBuilder(edit.dataset.id, '', edit.dataset.event ? {eventId: edit.dataset.event, game: edit.dataset.game} : {});
    return;
  }
  if (event.target.closest('[data-crew-builder-cancel]') || event.target.matches?.('[data-crew-builder-overlay]')) {
    event.preventDefault();
    void askToClose();
    return;
  }
  const communityButton = event.target.closest('[data-crew-builder-community]');
  if (communityButton && builderState) {
    event.preventDefault();
    loadEvents()
      .then(events => {
        const current = events.find((item: Departure) => item.id === builderState?.eventId);
        const departure = current?.departures?.find((item: Departure) => item.id === builderState.departureId);
        if (!departure) return;
        chooseCommunity(current, departure, communityButton.dataset.crewBuilderCommunity);
        renderPanel(current, {scroll: true});
        openedWith = contents();
      })
      .catch(() => {});
    return;
  }
  const moreCarsButton = event.target.closest('[data-crew-builder-more-cars]');
  if (moreCarsButton && builderState) {
    event.preventDefault();
    builderState.showAllCars = true;
    moreCarsButton.closest('.crew-builder-cars')?.classList.add('is-all-cars');
    moreCarsButton.setAttribute('aria-expanded', 'true');
    moreCarsButton.hidden = true;
    return;
  }
  const categoryButton = event.target.closest('[data-crew-builder-category]');
  if (categoryButton && builderState) {
    event.preventDefault();
    if (categoryButton.disabled) return;
    const category = categoryButton.dataset.crewBuilderCategory;
    loadEvents()
      .then(events => {
        const current = events.find((item: Row) => item.id === builderState?.eventId);
        if (current) selectBuilderCategory(current, category);
      })
      .catch(() => {});
    return;
  }
});

document.addEventListener('keydown', (event: any) => {
  if (
    event.key === 'Escape' &&
    builderState &&
    app?.querySelector('[data-crew-builder-panel]') &&
    !document.querySelector('[data-ux-error-modal], [data-community-intro], dialog[open]')
  ) {
    event.preventDefault();
    void askToClose();
  }
  // The page behind stays out of reach of the keyboard while the window is open.
  if (
    event.key === 'Tab' &&
    builderPanel?.isConnected &&
    !document.querySelector('[data-registration-modal], [data-community-intro], dialog[open]')
  ) {
    const stops = [
      ...builderPanel.querySelectorAll('button:not(:disabled), input:not(:disabled):not([type="hidden"]):not([type="radio"]:not(:checked))')
    ].filter((item: any) => item.offsetParent);
    const inside = builderPanel.contains(document.activeElement),
      end = event.shiftKey ? stops[0] : stops.at(-1);
    if (!inside || document.activeElement === end) {
      event.preventDefault();
      (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
    }
  }
});

document.addEventListener('input', (event: any) => {
  if (!builderState || !event.target.closest('[data-crew-builder-form]')) return;
  if (event.target.name === 'builderName') builderState.name = event.target.value;
});

document.addEventListener('change', async (event: any) => {
  const field = event.target;
  if (!builderState || !field.closest('[data-crew-builder-form]')) return;
  const events = await loadEvents().catch(() => []);
  const currentEvent = events.find((item: Departure) => item.id === builderState.eventId);
  if (!currentEvent) return;
  if (field.name === 'builderCategory') {
    selectBuilderCategory(currentEvent, field.value);
    return;
  }
  if (field.name === 'builderCar') {
    builderState.car = field.value;
    return;
  }
  if (field.name === 'builderPilot') {
    const ids = new Set(builderState.registrationIds);
    field.checked ? ids.add(field.value) : ids.delete(field.value);
    if (builderState.ownerRegistrationId) ids.add(builderState.ownerRegistrationId);
    builderState.registrationIds = [...ids];
    field.closest('.crew-builder-pilot')?.classList.toggle('is-selected', field.checked);
    updateCoverage(currentEvent);
  }
});

document.addEventListener('submit', (event: any) => {
  const form = event.target.closest('[data-crew-builder-form]');
  if (!form) return;
  event.preventDefault();
  void submitBuilder(form);
});

document.addEventListener('endurance:render', decorateEventView);
document.addEventListener('endurance:refresh', () => {
  sessionStale = true;
  eventsCache = null;
});
window.addEventListener('pageshow', () => {
  sessionStale = true;
});
document.addEventListener('crew-builder:pilot-registered', (event: any) => {
  if (!builderState || builderState.departureId !== event.detail?.departureId) return;
  builderState.pendingRegistrationId = event.detail.registrationId;
  eventsCache = null;
});
if (app) queueMicrotask(decorateEventView);
