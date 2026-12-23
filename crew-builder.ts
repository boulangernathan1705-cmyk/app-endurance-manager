import type {Crew, Departure, RaceEvent, Registration, Row, Session} from './front/types.ts';
import {helpContext} from './front/context-help.ts';
import {CARS, lmp2Car, categories as categoryCatalog} from './shared/catalog.ts';
import {shortDateLabel, timeLabel} from './front/dates.ts';
import {hoursAxis, hoursBar, hoursText, coverage as hoursCoverage} from './front/app/crews-page.ts';
import {communityTag} from './front/app/core.ts';
import {introduceCommunitiesOnce} from './front/community-intro.ts';

const app = document.getElementById('app');
let eventsCache: RaceEvent[] | null = null;
let sessionCache: any = null;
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
  if (!sessionCache) sessionCache = await api('/api/session');
  return sessionCache;
}

let eventsCacheGame = '';
async function loadEvents(force = false) {
  if (!force && app?.querySelector('[data-event-id]') && app.eventViewData) return app.eventViewData.events;
  // Crews are only built for upcoming starts of the current simulator (or of the race opened from « Équipages »).
  const game = context?.game || ((globalThis as any).__ENDURANCE_GAME__ === 'iracing' ? 'iracing' : 'lmu');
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

function registrationCarLabel(registration: Registration) {
  if (registration?.carAny) return 'N’importe quelle voiture';
  if (registration?.cars?.length) return registration.cars.join(' · ');
  return registration?.car || 'Pas de préférence';
}

function coversHour(registration: Registration, index: number) {
  return (
    registration?.status === 'whole' ||
    String(registration?.status || '')
      .split(',')
      .includes(`h${index + 1}`)
  );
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

function coverageData(event: RaceEvent, departure: Departure, registrationIds: string[]) {
  const duration = Number(event?.durationHours) || 6;
  const registrations = (registrationIds || [])
    .map((id: string) => departure?.availability?.find((registration: Registration) => registration.id === id))
    .filter(registration => registration !== undefined);
  const counts = Array.from(
    {length: duration},
    (_, index) => registrations.filter((registration: Registration) => coversHour(registration, index)).length
  );
  const covered = counts.filter(Boolean).length;
  return {duration, registrations, counts, covered, missing: Math.max(0, duration - covered)};
}

function coverageMarkup(event: RaceEvent, departure: Departure) {
  const coverage = coverageData(event, departure, builderState?.registrationIds || []);
  const selectedCount = coverage.registrations.length;
  const message = !selectedCount
    ? 'Aucun pilote sélectionné.'
    : coverage.missing
      ? `${coverage.missing} h de course ${coverage.missing > 1 ? 'ne sont' : 'n’est'} pas encore couverte${coverage.missing > 1 ? 's' : ''}.`
      : 'Toutes les heures de course sont couvertes par la sélection actuelle.';
  return `<div class="crew-builder-coverage-heading"><div><span class="crew-builder-step-label">COUVERTURE PRÉVUE</span><strong>${coverage.covered}/${coverage.duration} h couvertes</strong></div><span>${selectedCount} pilote${selectedCount > 1 ? 's' : ''}</span></div>
    ${selectedCount ? `<div class="crew-builder-coverage-bars">${hoursAxis(event, departure)}${coverage.registrations.map((registration: Registration) => `<div class="crews-line"><span>${esc(registration.name)}</span>${hoursBar(event, departure, registration)}</div>`).join('')}${hoursCoverage(event, departure, coverage.registrations)}</div>` : `<p class="crew-builder-coverage-message">${esc(message)}</p>`}`;
}

function pilotCard(event: RaceEvent, departure: Departure, registration: Registration, disabled = false, required = false) {
  const checked = builderState.registrationIds.includes(registration.id);
  const lock = disabled || required;
  return `<label class="crew-builder-pilot ${checked ? 'is-selected' : ''}${lock ? ' is-locked' : ''}">
    <span class="crew-builder-pilot-head"><input type="checkbox" name="builderPilot" value="${registration.id}" ${checked ? 'checked' : ''} ${lock ? 'disabled' : ''}><span>${communityTag(registration)}<strong>${esc(registration.name)}</strong>${required ? '<em>Responsable de l’équipage</em>' : ''}<small>${esc(registrationCarLabel(registration))}</small></span></span>
    <span class="crew-builder-pilot-wish">Coéquipier souhaité : <strong>${esc(registration.preferredPilot || 'aucune préférence')}</strong></span>${registration.comment ? `<span class="crew-builder-pilot-wish">« ${esc(registration.comment)} »</span>` : ''}
    <span class="pilot-hours">${hoursAxis(event, departure)}${hoursBar(event, departure, registration)}<small>${esc(hoursText(event, departure, registration))}</small></span>
  </label>`;
}

function submitLabel() {
  const count = builderState?.registrationIds?.length || 0;
  if (builderState?.mode === 'edit') return `Enregistrer l’équipage${count ? ` · ${count} pilote${count > 1 ? 's' : ''}` : ''}`;
  return `Créer l’équipage${count ? ` · ${count} pilote${count > 1 ? 's' : ''}` : ''}`;
}

function createCategories(event: RaceEvent, departure: Departure) {
  if (builderState.manager) return event.categories;
  return [...new Set(ownAvailableRegistrations(departure).map((reg: Registration) => reg.category))];
}

// First step of a crew on an official race: the community it belongs to, any of the player's communities
// whatever the site he is on (then its entries only, and his rights there).
function communityOptions(event: RaceEvent, departure: Departure, session: Session) {
  if (!event.official) return [];
  const list = Array.isArray(session.communities) ? session.communities.filter((item: Row) => item.id) : [];
  if (list.length > 1) return list;
  // One community only: the site's one, or the one of his entry.
  const site = session.community?.id || '';
  const ids = new Set([
    ...((session.permissions || []).includes('crews') ? [site] : []),
    ...(departure?.availability || []).filter((reg: Registration) => reg.mine && reg.status !== 'unavailable').map(communityOf)
  ]);
  return [...ids].filter(Boolean).map(id => ({id, name: session.community?.id === id ? session.community.name : 'Communauté'}));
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
    <div class="registration-stepper"><p class="registration-step-label">Étape 1 · Communauté</p>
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
  if (!(CARS[builderState.category] || []).includes(builderState.car)) builderState.car = lmp2Car(builderState.category);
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
  const categoryDisabled = memberCategoryLocked;
  const title = editMode
    ? `Gérer « ${esc(builderState.name || 'Équipage')} »`
    : builderState.manager
      ? 'Créer un nouvel équipage'
      : 'Créer mon équipage';
  const description = editMode
    ? 'Modifie le nom, la voiture et la composition.'
    : builderState.manager
      ? 'Crée l’équipage sur ce départ puis choisis les pilotes déjà inscrits.'
      : 'Tu deviens responsable de l’équipage et tu y es ajouté automatiquement.';
  const enteredNote = builderState.gameEntered
    ? '<p class="crew-builder-warning">Cet équipage est déjà inscrit dans le jeu : pense à y faire aussi tes changements.</p>'
    : '';
  const categoryNote = memberCategoryLocked
    ? '<p class="crew-builder-help">Pour changer de catégorie, retire d’abord tous les pilotes de cet équipage.</p>'
    : '';

  const step = Math.min(3, Math.max(1, Number(builderState.step) || 1));
  const pane = (n: number, content: string) =>
    `<section class="crew-builder-step" data-builder-step="${n}" ${editMode ? (n === 3 ? 'hidden' : '') : n === step ? '' : 'hidden'}>${content}</section>`;
  const selected = (builderState.registrationIds || [])
    .map((id: string) => departure.availability.find((reg: Registration) => reg.id === id))
    .filter(Boolean);
  const coverage = coverageData(event, departure, builderState.registrationIds || []);
  const summaryRow = (n: number, label: string, value: unknown) =>
    `<button type="button" class="registration-summary-row" data-crew-builder-step="${n}"><span>${label}</span><strong>${value}</strong><em>Modifier</em></button>`;
  const nav = editMode
    ? `<div class="registration-step-nav"><button type="submit" class="primary-button registration-next" data-crew-builder-submit>Enregistrer les modifications</button></div>`
    : `<div class="registration-step-nav">${step > 1 ? `<button type="button" class="secondary-button registration-back" data-crew-builder-step="${step - 1}">Retour</button>` : ''}${step < 3 ? `<button type="button" class="primary-button registration-next" data-crew-builder-step="${step + 1}">Continuer</button>` : `<button type="submit" class="primary-button registration-next" data-crew-builder-submit>${submitLabel()}</button>`}</div>`;
  const steps = ['Équipage', 'Pilotes', 'Récapitulatif'];
  const foreign = Boolean(builderState.communityId && builderState.communityId !== (sessionCache?.community?.id || ''));
  const categoryCards = categories
    .map((category: string) => {
      const config = categoryCatalog[category],
        image = config?.image ? `<img class="category-logo" src="/images/${esc(config.image)}" alt="">` : '';
      const count = availableCandidates(event, departure, category, editMode ? builderState.crewId : null).length;
      return `<button type="button" class="category-button ${config?.css || ''} ${category === builderState.category ? 'active' : ''}" data-crew-builder-category="${esc(category)}" aria-pressed="${category === builderState.category}" ${categoryDisabled ? 'disabled' : ''}>${image}<span class="registration-category-copy"><strong>${esc(category)}</strong><small>${count} pilote${count > 1 ? 's' : ''} disponible${count > 1 ? 's' : ''}</small></span></button>`;
    })
    .join('');
  const carCards = ['', ...(CARS[builderState.category] || [])]
    .map(
      car =>
        `<label class="car-preference-option"><input type="radio" name="builderCar" value="${esc(car)}" ${car === builderState.car ? 'checked' : ''}><span>${esc(car || 'Voiture à définir')}</span></label>`
    )
    .join('');
  return `<div class="crew-builder-overlay" data-crew-builder-overlay><section class="crew-builder-panel registration-sheet" data-crew-builder-panel data-crew-foreign="${foreign}" role="dialog" aria-modal="true" aria-labelledby="crew-builder-title">
    <div class="registration-workspace-head"><div class="registration-workspace-title"><h2 id="crew-builder-title" tabindex="-1">${title}</h2><p>${esc(event.name)} · ${esc(shortDateLabel(departure.startsAt))} · ${esc(timeLabel(departure.time))}</p></div><span class="registration-workspace-actions">${helpContext('crew')}<button type="button" class="secondary-button registration-close-button" data-crew-builder-cancel>Fermer</button></span></div>
    <form class="crew-builder-form registration-stepper" data-crew-builder-form data-step="${step}">
      ${editMode ? '' : `<div class="registration-progress" aria-hidden="true">${steps.map((_, index) => `<span class="${index < step ? 'done' : ''}"></span>`).join('')}</div><p class="registration-step-label">Étape ${step} sur 3 · ${steps[step - 1]}</p>`}
      ${pane(
        1,
        `<p class="registration-step-help">${description}</p>
        <div class="crew-builder-fields">
          <div class="category-area"><span class="form-label">Catégorie</span><input type="hidden" name="builderCategory" value="${esc(builderState.category)}"><div class="categories registration-category-list">${categoryCards}</div></div>
          <label>Nom de l’équipage${gamePrefix(`<input name="builderName" maxlength="60" required value="${esc(builderState.name)}" placeholder="Ex. Équipage Alpha">`)}</label>
          ${lmp2Car(builderState.category) ? '' : `<fieldset class="car-preference-panel"><legend class="form-label">Voiture</legend><div class="car-preference-grid">${carCards}</div></fieldset>`}
        </div>${categoryNote}`
      )}
      ${pane(
        2,
        `${enteredNote}<p class="registration-step-help">${editMode ? 'Coche ou décoche les pilotes que tu veux dans cet équipage.' : 'Choisis les pilotes inscrits en ' + esc(builderState.category) + ' sur ce départ. Tu peux aussi le faire plus tard.'}</p>
        <div class="crew-builder-pilots">${candidates.length ? candidates.map((registration: Registration) => pilotCard(event, departure, registration, false, registration.id === builderState.ownerRegistrationId)).join('') : '<p class="crew-builder-empty">Aucun pilote disponible dans cette catégorie.</p>'}</div>
        <section class="crew-builder-coverage" data-crew-builder-coverage>${coverageMarkup(event, departure)}</section>
        ${!builderState.gameEntered ? '<p class="registration-step-help">Un pilote ne peut appartenir qu’à un équipage sur un même départ. Son affectation remplace ses autres inscriptions de catégorie sur ce départ.</p>' : ''}`
      )}
      ${pane(
        3,
        `<div class="registration-summary">${summaryRow(1, 'Équipage', esc(builderState.name || '—'))}${summaryRow(1, 'Catégorie', esc(builderState.category || '—'))}${summaryRow(1, 'Voiture', esc(builderState.car || 'À définir'))}${summaryRow(2, 'Pilotes', selected.length ? esc(selected.map((reg: Registration) => reg.name).join(', ')) : 'Aucun pour l’instant')}${summaryRow(2, 'Couverture', `${coverage.covered}/${coverage.duration} h`)}</div>
        <p class="registration-step-help">Les inscriptions des pilotes restent conservées lorsqu’ils quittent un équipage.</p>`
      )}
      <p class="creation-error crew-builder-error" data-crew-builder-error hidden></p>
      ${nav}
    </form>
  </section></div>`;
}

function renderPanel(event: RaceEvent, {scroll = false} = {}) {
  const root = app?.querySelector('#crew-builder-root');
  if (!root) return;
  root.innerHTML = panelMarkup(event);
  builderPanel = root.querySelector('[data-crew-builder-panel]');
  document.dispatchEvent(new CustomEvent('crew-builder:rendered'));
  if (scroll) builderPanel?.querySelector('#crew-builder-title')?.focus({preventScroll: true});
}

function selectBuilderCategory(event: RaceEvent, category: string) {
  if (!builderState || (builderState.mode === 'edit' && builderState.originalRegistrationIds.length)) return;
  const departure = event.departures.find((item: Row) => item.id === builderState.departureId);
  if (!departure || !event.categories.includes(category)) return;
  builderState.category = category;
  builderState.car = '';
  builderState.ownerRegistrationId =
    !builderState.manager && builderState.mode === 'create'
      ? ownAvailableRegistrations(departure).find((reg: Registration) => reg.category === category)?.id || null
      : null;
  builderState.registrationIds = builderState.ownerRegistrationId ? [builderState.ownerRegistrationId] : [];
  renderPanel(event);
}

function updateCoverage(event: RaceEvent) {
  const departure = event?.departures?.find((item: Departure) => item.id === builderState?.departureId);
  const coverage = builderPanel?.querySelector('[data-crew-builder-coverage]');
  if (coverage && departure) coverage.innerHTML = coverageMarkup(event, departure);
  const submit = builderPanel?.querySelector('[data-crew-builder-submit]');
  if (submit) submit.textContent = submitLabel();
}

function showBuilderError(message: string) {
  const box = builderPanel?.querySelector('[data-crew-builder-error]');
  if (!box) return;
  box.textContent = message;
  box.hidden = false;
}

function closeBuilder() {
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
  eventsCache = null;
  // The race page reloads its data and re-renders (front/app/actions.ts listens for this).
  document.dispatchEvent(new CustomEvent('endurance:refresh'));
}

// `options` (« Équipages » page): {eventId, game, registrationIds, name, category, car, step, requestId}, a crew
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
        originalRegistrationIds: [...(found.crew.registrationIds || [])],
        step: 3
      };
    } else {
      const departure = defaultDeparture(event, preferredDepartureId);
      if (!departure) throw new Error('Ce départ n’est plus disponible. Actualise la page.');
      const own = ownAvailableRegistrations(departure);
      const options = communityOptions(event, departure, session);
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
        originalRegistrationIds: [],
        step: 1
      };
      const prefilled = Boolean(preset.registrationIds?.length || preset.category);
      // Only one possible community (always, on a race of the site's community): chosen already. Prefilled from the
      // « Équipages » page: the site's community, whose pilots they are (asking would wipe the request).
      if (options.length <= 1) chooseCommunity(event, departure, options[0]?.id || '');
      else if (prefilled) chooseCommunity(event, departure, session.community?.id || '');
      // Prefilled (« Équipages » page): the request's or the ticked pilots, its name, category and car.
      if (prefilled) {
        if (preset.category && event.categories.includes(preset.category)) builderState.category = preset.category;
        builderState.name = preset.name || builderState.name;
        builderState.car = preset.car || '';
        builderState.registrationIds = [...(preset.registrationIds || [])];
        builderState.requestId = preset.requestId || null;
        builderState.step = Math.min(3, Math.max(1, Number(preset.step) || 1));
      }
    }

    renderPanel(event, {scroll: true});
    // The first crew: how communities work, explained once.
    if (!crewId)
      introduceCommunitiesOnce(
        session.openSite ? '' : session.community?.name || '',
        (session.communities || []).length,
        session.user?.communityIntroSeen === true
      );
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
    if (removed.length && !confirm('Ces inscriptions concurrentes seront retirées :\n\n' + removed.join('\n') + '\n\nContinuer ?')) return;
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
            step: data.step,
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
    void openBuilder(edit.dataset.id, '', edit.dataset.event ? {eventId: edit.dataset.event, game: edit.dataset.game} : {});
    return;
  }
  if (event.target.closest('[data-crew-builder-cancel]') || event.target.matches?.('[data-crew-builder-overlay]')) {
    event.preventDefault();
    closeBuilder();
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
      })
      .catch(() => {});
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
  const stepButton = event.target.closest('[data-crew-builder-step]');
  if (stepButton && builderState) {
    event.preventDefault();
    const form = stepButton.closest('[data-crew-builder-form]');
    const wanted = Number(stepButton.dataset.crewBuilderStep);
    const current = Number(builderState.step) || 1;
    if (form?.elements.builderName) builderState.name = form.elements.builderName.value.trim();
    if (wanted > current && !builderState.name) {
      showBuilderError('Indique le nom de l’équipage.');
      form?.elements.builderName?.focus();
      return;
    }
    builderState.step = wanted;
    loadEvents()
      .then(events => {
        const current = events.find((item: Departure) => item.id === builderState?.eventId);
        if (current) renderPanel(current, {scroll: true});
      })
      .catch(() => {});
  }
});

document.addEventListener('keydown', (event: any) => {
  if (
    event.key === 'Escape' &&
    builderState &&
    app?.querySelector('[data-crew-builder-panel]') &&
    !document.querySelector('[data-ux-error-modal]')
  )
    closeBuilder();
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
  if (builderState?.mode !== 'edit' && (Number(builderState?.step) || 1) < 3) {
    form.querySelector('.registration-next')?.click();
    return;
  }
  void submitBuilder(form);
});

document.addEventListener('endurance:render', decorateEventView);
document.addEventListener('crew-builder:pilot-registered', (event: any) => {
  if (!builderState || builderState.departureId !== event.detail?.departureId) return;
  builderState.pendingRegistrationId = event.detail.registrationId;
  eventsCache = null;
});
if (app) queueMicrotask(decorateEventView);
