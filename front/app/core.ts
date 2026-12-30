import {openSite, rememberSites} from '../app-site.ts';
import type {AppState, Departure, EventFocus, RaceEvent, Registration, Row} from '../types.ts';
import {eventHref, eventTarget} from '../event-links.ts';
import {linksTo, readRacePath} from '../../shared/race-link.ts';
import {api} from './api-client.ts';
import {readGameSession} from '../initial-session.ts';
import {createRaceService} from './race-service.ts';
import {dropLaunchReads, rememberLaunchReads} from './launch-reads.ts';
import {CATEGORIES, EVENT_TYPES, CIRCUITS, categories, CARS, lmp2Car, gameForEvent, catalogForGame} from '../../shared/catalog.ts';
import {countdown, dateLabel, groupEvents} from '../schedule.ts';
import {waiting} from '../week-days.ts';
import {renderAvailabilityTimeline} from '../timeline.ts';
import {circuitMapConfig, circuitMapSource} from '../../shared/circuit-maps.ts';
import {officialBadge} from './official-badge.ts';
import {accentLook} from '../../shared/accent.ts';
import {carBrand, carModelName} from '../../shared/car-brands.ts';

export {
  api,
  CATEGORIES,
  EVENT_TYPES,
  CIRCUITS,
  categories,
  CARS,
  lmp2Car,
  countdown,
  dateLabel,
  groupEvents,
  renderAvailabilityTimeline,
  officialBadge
};

export const app = document.getElementById('app');
export const nav = document.getElementById('navigation');
export const activeGame = (globalThis as any).__ENDURANCE_GAME__ === 'iracing' ? 'iracing' : 'lmu';
// The race named by the address when the page opened (a link from a community's Discord, or shared): on an official
// race, that address's community is ticked for him to confirm (registration.mjs).
const openedLink = readRacePath(globalThis.location?.pathname || ''),
  openedEvent = eventTarget(globalThis.location?.hash || '')?.eventId;
export const openedByLink = (eventId: string | null) =>
  Boolean(eventId && (openedEvent ? openedEvent === eventId : linksTo(openedLink, eventId)));

export const state: AppState = {
  events: [],
  user: null,
  discordReady: false,
  currentEventId: null,
  page: 'home',
  editingEvent: null,
  access: 'anonymous',
  permissions: [],
  community: null,
  communities: [],
  entryChoice: {},
  elsewhere: [],
  platformDiscordUrl: null,
  drafts: {},
  busy: false,
  participants: [],
  flash: '',
  eventFilter: 'upcoming',
  listFormat: 'endurance',
  soloLabel: 'EVENT TDZ',
  eventTypes: [],
  soloRaces: false,
  eventTdz: false,
  grindfest: false,
  combos: false,
  selectedDepartureId: null,
  openDepartures: new Set(),
  eventSection: 'race',
  pilotName: '',
  registrationOpen: new Set(),
  pendingCrewJoin: null,
  archiveLoaded: false,
  participantsLoaded: false,
  loaded: false,
  // « Demander un équipage »: the open requests (all of them for the organisers, his own for a pilot).
  crewRequests: [],
  crewsFocus: '',
  crewsDeparture: ''
};
try {
  state.pilotName = localStorage.getItem('em_pilot_name') || '';
} catch {}

export const esc = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    c => (({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}) as Record<string, string>)[c]
  );
// The API only supplies alternate nicknames from the reader's accessible communities.
export const pilotNameTip = (reg: Registration) =>
  reg.otherNames?.length ? `data-tip="${esc(reg.otherNames.map((item: Row) => `${item.name} · ${item.communityName}`).join('\n'))}"` : '';
// Permissions of the player in this community (their Discord roles, server/access.ts).
export const can = (permission: string) => Boolean(state.permissions?.includes(permission));
export const canManage = () => can('create_race') || can('manage_races');
export const isAdmin = () => can('admin');
// Important actions name the community they apply to (a player may belong to several).
export const inCommunity = () => (state.community?.name && !state.openSite ? `\n\nCommunauté : ${state.community.name}` : '');
// An official race (common to every community) is changed by the platform managers only.
export const canEditRace = (event: RaceEvent) =>
  event?.official ? state.manager === true : can('manage_races') || (can('create_race') && Boolean(event?.createdByMe));
// Community of an entry or a crew on an official race (common to every community): its Discord logo, or its short
// name (FMT, TDZ…) in its colour.
export const communityTag = (item: Row) => {
  const community = item?.community;
  if (!community) return '';
  const tip = `data-tip="Communauté ${esc(community.name)}" aria-label="Communauté ${esc(community.name)}"`;
  return community.logoUrl
    ? `<span class="community-tag has-logo" ${tip}><img src="${esc(community.logoUrl)}" alt=""></span>`
    : `<span class="community-tag" translate="no" style="--tag:${esc(community.accent ? accentLook(community.accent).text : '#8e9996')}" ${tip}>${esc(String(community.shortName || community.name).slice(0, 4))}</span>`;
};
// Vision pilote: the community of a race in the pilot's calendar (several communities): its logo or short name.
// An official race (common to every community, visible everywhere) says its kind instead (officialBadge).
export const siteBadge = (event: RaceEvent, {official = false} = {}) =>
  event?.official
    ? official
      ? officialBadge(event, 'community-tag')
      : ''
    : event?.site && (state.communities || []).length > 1
      ? communityTag({community: event.site})
      : '';
// A race of another of his communities opens on its own address (its rights, its crews, its administration there).
// TDZ events (artwork, OPEN/SAFE, types) follow the race's own community, never official races.
export const tdzEvent = (event: RaceEvent) => (event?.official ? false : event?.site ? event.site.eventTdz === true : state.eventTdz);
export const foreignSite = (event: RaceEvent) =>
  event?.site && !event.official && event.site.id !== state.community?.id && /^https?:\/\//.test(event.site.url || '') ? event.site : null;
export const siteEventHref = (event: RaceEvent, game: string, focus: EventFocus = {}) =>
  (foreignSite(event)?.url || '').replace(/\/$/, '') + eventHref(game, event.id, focus);
// Communities the player may enter an official race with (the site's first).
export const entryCommunities = (event = state.events.find((item: Row) => item.id === state.currentEventId)) => {
  const list = (state.communities || []).filter(
    (item: Row) =>
      item.id &&
      (!event?.official || gameForEvent(event) !== 'iracing' || item[event.format === 'solo' ? 'iracingSolo' : 'iracingImport'] !== false)
  );
  const here = list.find((item: Row) => item.id === state.community?.id);
  return here ? [here, ...list.filter((item: Row) => item !== here)] : list;
};
// The community of his next entry on an official race: the only one possible, the one he just chose, or the one he always
// enters with. Empty: he is asked.
export function entryCommunityId(event: RaceEvent) {
  if (!event.official || !state.user) return '';
  const list = entryCommunities(event);
  if (list.length === 1) return list[0].id;
  const wanted = state.entryChoice[event.id] ?? state.user.entryCommunityId;
  return list.some((item: Row) => item.id === wanted) ? wanted : '';
}
// His choice for this race; « Toujours avec celle-ci » keeps it on his account for the next ones, unticked it is forgotten.
export async function chooseEntryCommunity(event: RaceEvent, communityId: string, always: boolean) {
  state.entryChoice[event.id] = communityId;
  const saved = state.user!.entryCommunityId || '',
    wanted = always ? communityId : saved === communityId ? '' : saved;
  if (wanted === saved) return;
  await api('/api/me/entry-community', 'PUT', {communityId: wanted});
  state.user!.entryCommunityId = wanted;
}
// Choice of the community, first step of an entry or a crew on an official race: one button per community.
export function communityChoice(
  options: Row[],
  {action, attrs = '', selected = '', title = 'Avec quelle communauté ?', help = '', remember = false}: Row
) {
  return `<div class="community-choice"><span class="form-label">${esc(title)}</span>${help ? `<p class="registration-step-help">${esc(help)}</p>` : ''}<div class="community-choice-list">${options.map((item: Row) => `<button type="button" class="community-choice-button${item.id === selected ? ' active' : ''}" data-action="${action}" data-community="${esc(item.id)}" ${attrs} aria-pressed="${item.id === selected}">${item.logoUrl ? `<img src="${esc(item.logoUrl)}" alt="">` : `<span class="community-choice-short" style="--tag:${esc(item.accent || '#8e9996')}">${esc(String(item.shortName || item.name).slice(0, 4))}</span>`}<strong>${esc(item.name)}</strong></button>`).join('')}</div>${
    remember
      ? `<label class="community-always"><input type="checkbox" name="entryAlways" ${selected && selected === state.user?.entryCommunityId ? 'checked' : ''}><span>Toujours avec celle-ci<small>Le site ne te demandera plus. Tu pourras changer dans l’inscription.</small></span></label>`
      : ''
  }</div>`;
}

export function notifyRender() {
  // The page shown (home, event, week) on <html>: the race page has a thin banner.
  document.documentElement.dataset.view = state.page;
  queueMicrotask(() =>
    document.dispatchEvent(
      new CustomEvent('endurance:render', {detail: {page: state.page, eventId: state.currentEventId, list: state.listFormat}})
    )
  );
}
export function notifyNav() {
  queueMicrotask(() => document.dispatchEvent(new CustomEvent('endurance:nav')));
}

export function logo(category: string, game = activeGame, alt = '') {
  const config = catalogForGame(game).categories[category];
  return config?.image
    ? `<img class="category-logo" src="/images/${esc(config.badgeImage || config.image)}" alt="${esc(alt)}">`
    : `<span class="category-text-logo" aria-hidden="true">${esc(category)}</span>`;
}
// Small brand logo (or initials) before a car name; nothing when the car is not chosen.
export function carLogo(car: string) {
  const brand = carBrand(car);
  if (!brand) return '';
  return brand.logo
    ? `<img class="car-brand" src="/images/brands/${brand.logo}.webp" alt="${esc(brand.name)}" title="${esc(brand.name)}" width="40" height="24" loading="lazy" decoding="async">`
    : `<span class="car-brand car-brand-text" aria-hidden="true">${esc(brand.initials)}</span>`;
}
// Logo + short car name (full name in the info bubble), or the fallback text when no car is chosen.
export function carLabel(car: string, fallback: any) {
  if (!car) return esc(fallback);
  const short = carModelName(car);
  return `${carLogo(car)}${short === car ? esc(car) : `<span title="${esc(car)}">${esc(short)}</span>`}`;
}
// LMU class artwork already identifies the category; only the distinctions it
// cannot express on its own (ELMS/WEC, Innovative) need a visible label.
function categoryBadgePresentation(category: string, game: string, compact = false) {
  if (game === 'lmu' && catalogForGame(game).categories[category]?.image) {
    if (category === 'LMP2 ELMS') return {label: 'ELMS', alt: 'P2', mark: true};
    if (category === 'LMP2 WEC') return {label: 'WEC', alt: 'P2', mark: true};
    if (['Hypercar', 'LMP3', 'GT3', 'GTE'].includes(category)) return {label: '', alt: category, mark: true};
    if (category === 'Innovative') return {label: category, alt: '', mark: true};
  }
  return {label: compact ? {'LMP2 P217': 'LMP2', 'LMP3 P320': 'LMP3'}[category] || category : category, alt: '', mark: false};
}
export function badge(
  category: string,
  game = activeGame,
  {compact = false, count = null}: {compact?: boolean; count?: number | null} = {}
) {
  if (game !== 'lmu' && game !== 'iracing') game = activeGame;
  const config = catalogForGame(game).categories[category];
  const {label, alt, mark} = categoryBadgePresentation(category, game, compact);
  const title = compact || mark ? ` title="${esc(category)}"` : '';
  const picture = !compact || config?.image ? logo(category, game, alt) : '';
  const markClass = mark ? ` lmu-category-mark${label ? '' : ' is-logo-only'}` : '';
  const countMarkup =
    compact && count !== null && count > 0
      ? `<em class="calendar-category-count" aria-label="${count} inscrit${count > 1 ? 's' : ''}">${count}</em>`
      : '';
  return `<span${title} class="event-category-badge ${config?.css || ''}${markClass}">${picture}${label ? `<span${compact ? ' class="calendar-category-name"' : ''}>${esc(label)}</span>` : ''}${countMarkup}</span>`;
}
// Info bubbles (data-tip, see front/tooltip.ts) of the race badges.
const EVENT_TYPE_TIPS: Record<string, string> = {
  special: 'Course officielle ponctuelle, souvent sur un week-end, avec ses propres créneaux de départ.',
  private: 'Course organisée par ta communauté.'
};
export function eventTypeBadge(type: string, game = activeGame) {
  const catalog = catalogForGame(game),
    types = catalog.eventTypes,
    key = types[type] ? type : 'private',
    item = types[key];
  const tip = key === 'lmu' ? `Manche du championnat officiel de ${catalog.name}.` : EVENT_TYPE_TIPS[key] || '';
  return `<span class="event-type-badge ${item.css}" data-tip="${esc(tip)}">${esc(item.label)}</span>`;
}
export function schedulePendingBadge(event: RaceEvent) {
  if (event?.officialScheduleStatus)
    return `<span class="event-schedule-badge">${event.officialScheduleStatus === 'cancelled' ? 'Annulée par iRacing' : 'Reportée par iRacing'}</span>`;
  return event?.schedulePending
    ? '<span class="event-schedule-badge" data-tip="Les horaires officiels ne sont pas encore connus : inscris-toi et forme ton équipage, chacun choisira son départ quand ils seront publiés.">Horaires à confirmer</span>'
    : '';
}
// Pilots of a category on the whole race: a pilot entered on several starts counts once.
export function eventCategoryCount(event: RaceEvent, category: string) {
  return pilotCount(
    event.departures.flatMap((departure: Departure) => departure.availability.filter((reg: Registration) => reg.category === category))
  );
}
export function eventBadge(category: string, count: number | undefined, game = activeGame) {
  const config = catalogForGame(game).categories[category];
  const {label, alt, mark} = categoryBadgePresentation(category, game);
  return `<span class="event-category-badge ${config?.css || ''}${mark ? ' lmu-category-mark' : ''}" data-tip="${count} pilote${count! > 1 ? 's' : ''} inscrit${count! > 1 ? 's' : ''} en ${esc(category)}, tous départs confondus.">${config?.image ? logo(category, game, alt) : ''}<span class="event-category-copy">${label ? `<strong>${esc(label)}</strong>` : ''}<small>${count} inscrit${count! > 1 ? 's' : ''}</small></span></span>`;
}
export function pilotCount(registrations: Registration[]) {
  return new Set(
    registrations.filter((reg: Registration) => reg.status !== 'unavailable').map((reg: Registration) => reg.participantId || reg.id)
  ).size;
}
export function circuitInfo(id: string, game = activeGame) {
  return catalogForGame(game).circuits.find(circuit => circuit.id === id) || null;
}
export function circuitLabel(id: string, game = activeGame) {
  return circuitInfo(id, game)?.name || 'Circuit à préciser';
}
export function circuitVisual(id: string, compact = false) {
  // The weekly dashboard includes races from both simulators, regardless of the active game.
  const circuit = circuitInfo(id) || catalogForGame(gameForEvent({circuit: id})).circuits.find(item => item.id === id);
  if (!circuit) return '';
  const map = circuitMapConfig(id);
  const src = map ? circuitMapSource(map.file) : `/images/circuits/${circuit.file}`;
  const attrs = map
    ? ` data-circuit-source="commons" data-circuit-map="${esc(map.key)}" style="--circuit-scale:${map.scale};--circuit-x:${map.x}%;--circuit-y:${map.y}%;--circuit-mobile-scale:${map.mobileScale};--circuit-mobile-x:${map.mobileX}%;--circuit-mobile-y:${map.mobileY}%"`
    : '';
  return `<span class="circuit-visual ${compact ? 'compact' : ''}" data-tip="${esc(circuit.name)}"><img data-circuit="${esc(circuit.id)}" src="${esc(src)}" alt="Plan du ${esc(circuit.name)}" loading="lazy"${attrs}></span>`;
}
export function button(action: string, label: string, extra = '', css = 'secondary-button') {
  return `<button type="button" class="${css}" data-action="${action}" ${extra}>${label}</button>`;
}

export function carPreferenceChoices(category: string, selected: string | string[] = [], any = false, title = 'Voiture(s) souhaitée(s)') {
  if (lmp2Car(category)) return '';
  const values = Array.isArray(selected) ? selected : selected ? [selected] : [];
  return `<fieldset class="car-preference-panel"><legend class="form-label">${title}</legend><label class="car-any-option" data-tip="Tu t’adaptes à la voiture que choisira ton équipage."><input type="checkbox" name="carAny" ${any ? 'checked' : ''}><span>Peu importe la voiture</span></label><div class="car-preference-grid">${(CARS[category] || []).map(car => `<label class="car-preference-option"><input type="checkbox" name="carPreference" value="${esc(car)}" ${values.includes(car) && !any ? 'checked' : ''} ${any ? 'disabled' : ''}><span>${esc(car)}</span></label>`).join('')}</div><p class="car-preference-help">Choisis un ou plusieurs modèles, ou coche « Peu importe la voiture ». Ces souhaits aident à former les équipages.</p></fieldset>`;
}
export function registrationCarLabel(reg: Registration) {
  return reg.carAny ? 'N’importe quelle voiture' : (reg.cars?.length ? reg.cars.join(' · ') : reg.car) || 'Pas de préférence';
}
// Crews of a departure in display order (category order of the event, then name); the position gives the crew its color.
export function sortedCrews(event: RaceEvent, departure: Departure) {
  return [...(departure.crews || [])].sort(
    (a, b) =>
      event.categories.indexOf(a.category) - event.categories.indexOf(b.category) ||
      String(a.name).localeCompare(String(b.name), 'fr', {sensitivity: 'base', numeric: true})
  );
}
export function coversHour(reg: Registration, index: number) {
  return (
    reg.status === 'whole' ||
    String(reg.status || '')
      .split(',')
      .includes(`h${index + 1}`)
  );
}

const races = createRaceService(activeGame);
export const {otherGameEvent, invalidateOtherEndurances, otherGameEndurances} = races;

// Common start of a race whose time is not known yet ("Horaire à définir"): its time reads "à définir"
// everywhere; the stored time stays in departure.clock (event form).
function markUndefinedStarts(events: RaceEvent[]) {
  for (const event of events) {
    // Also every start of a race marked "Horaires à confirmer": its time is only a placeholder.
    const pending = waiting(event);
    for (const departure of event.departures || []) {
      if ((departure.tbd || pending) && !departure.clock) {
        departure.clock = departure.time;
        departure.time = 'à définir';
        departure.hideClock = true;
      }
    }
  }
  return events;
}
// Official slots a crew or a pilot of the common start can pick.
export function pickableSlots(event: RaceEvent, departure: Departure) {
  if (!departure?.tbd) return [];
  return (event.departures || []).filter((item: Row) => !item.tbd && item.startsAt > Date.now());
}
function mergeEvents(...lists: RaceEvent[][]) {
  const byId = new Map();
  for (const event of lists.flat()) byId.set(event.id, event);
  return [...byId.values()];
}
// Only upcoming races are loaded at start and on every refresh; the archive is fetched
// the first time it is needed (Archivés filter, link to a past race) and then kept fresh.
let timeAttackSessionKey: string | null = null,
  timeAttackDeferred = false,
  deferredTimeAttackRead: {scope: string | null; previous: unknown; promise: Promise<void>} | null = null,
  participantsRequest: {scope: string | null; promise: Promise<Row[]>} | null = null;
const readTimeAttack = (knownMonth?: string) =>
  api(knownMonth ? `/api/time-attack?active=1&knownMonth=${encodeURIComponent(knownMonth)}` : '/api/time-attack').catch(error => ({
    error: error.message
  }));
const hidesTimeAttack = () => ['event', 'crews'].includes(state.page);

// Load the members list on demand when a registration form opens, deduplicated per session scope.
export async function ensureParticipants(): Promise<Row[]> {
  if (state.participantsLoaded) return state.participants;
  if (!state.user || state.access !== 'member') {
    state.participants = [];
    state.participantsLoaded = true;
    return state.participants;
  }
  const scope = timeAttackSessionKey;
  if (participantsRequest?.scope === scope) return participantsRequest.promise;
  const request = {scope, promise: Promise.resolve<Row[]>([])};
  request.promise = api('/api/participants')
    .then(result => {
      const list = Array.isArray(result?.participants) ? result.participants : [];
      if (timeAttackSessionKey === scope) {
        state.participants = list;
        state.participantsLoaded = true;
      }
      return list;
    })
    .finally(() => {
      if (participantsRequest === request) participantsRequest = null;
    });
  participantsRequest = request;
  return request.promise;
}

// After a skipped background read, refresh before exposing the shortcut or
// management/archives again. Never reuse a response across access scopes.
export async function ensureTimeAttackFresh() {
  if (!state.timeAttackLive || !timeAttackDeferred) return;
  const scope = timeAttackSessionKey,
    previous = state.timeAttackData;
  if (deferredTimeAttackRead?.scope === scope && deferredTimeAttackRead.previous === previous) return deferredTimeAttackRead.promise;
  const request = {scope, previous, promise: Promise.resolve()};
  request.promise = readTimeAttack()
    .then(data => {
      if (timeAttackSessionKey === scope && state.timeAttackData === previous && timeAttackDeferred) {
        state.timeAttackData = data;
        timeAttackDeferred = false;
      }
    })
    .finally(() => {
      if (deferredTimeAttackRead === request) deferredTimeAttackRead = null;
    });
  deferredTimeAttackRead = request;
  return request.promise;
}

// The first drawing of the calendar waits this long, at most, for the past races and the other simulator's.
const LAUNCH_WAIT_MS = 300;
let launchArchive: Promise<RaceEvent[]> | null = null;

// home: the page opens on the calendar, drawn once with everything it shows.
export async function load({background = false, home = false} = {}) {
  // The community is only open to the members of its Discord server: nothing else is loaded otherwise.
  const session = await readGameSession('app');
  // Account, community settings or permissions changed: discard both private representations.
  const {crewRequests, ...accessSession} = session;
  const sessionKey = JSON.stringify(accessSession);
  races.setSession(sessionKey, {
    pilotCalendar: session.access === 'member' && Array.isArray(session.communities) && session.communities.length >= 2
  });
  const accessChanged = state.access !== session.access;
  state.access = session.access;
  state.permissions = session.permissions || [];
  state.manager = session.manager === true;
  state.community = session.community || null;
  state.communities = Array.isArray(session.communities) ? session.communities : [];
  state.openSite = session.openSite === true;
  state.platformDiscordUrl = session.platformDiscordUrl || null;
  state.elsewhere = Array.isArray(session.elsewhere) ? session.elsewhere : [];
  rememberSites([...state.communities, ...state.elsewhere]);
  const member = session.access === 'member';
  // Vision pilote: every address leads a signed-in pilot to his calendar. Not a member here: his main community's
  // address (else his first one), with the same page and race.
  if (session.user && ['not-member', 'forbidden'].includes(session.access) && /^https:\/\//.test(state.elsewhere[0]?.url || '')) {
    openSite(state.elsewhere[0].url!.replace(/\/$/, '') + location.pathname + location.search + location.hash, {replace: true});
    return {sessionChanged: false};
  }
  const userChanged = (session.user?.id || null) !== (state.user?.id || null);
  const sameTimeAttackScope = timeAttackSessionKey === sessionKey;
  if (userChanged || accessChanged || !member || !sameTimeAttackScope) {
    state.participants = [];
    state.participantsLoaded = false;
    participantsRequest = null;
  }
  if (!sameTimeAttackScope || session.timeAttackLive !== true) {
    timeAttackDeferred = false;
    state.timeAttackData = null;
  }
  timeAttackSessionKey = sessionKey;
  const skipTimeAttack =
    background &&
    member &&
    session.timeAttackLive === true &&
    sameTimeAttackScope &&
    hidesTimeAttack() &&
    state.timeAttackData &&
    !state.timeAttackData.error;
  if (skipTimeAttack) timeAttackDeferred = true;
  const knownTimeAttackMonth =
    background &&
    sameTimeAttackScope &&
    state.timeAttackData &&
    !state.timeAttackData.error &&
    typeof state.timeAttackData.month === 'string'
      ? state.timeAttackData.month
      : undefined;
  // These reads depend on the authenticated session, not on each other's results.
  const beside = home && member ? loadBeside() : null;
  let [upcoming, archived, timeAttackData] = await Promise.all([
    member ? races.fetchEvents('upcoming') : [],
    member && state.archiveLoaded ? races.fetchArchive({background}) : [],
    session.timeAttackLive === true && !skipTimeAttack ? readTimeAttack(knownTimeAttackMonth) : null
  ]);
  if (beside) {
    const past = await Promise.race([beside, new Promise<null>(resolve => setTimeout(resolve, LAUNCH_WAIT_MS, null))]);
    if (past) {
      archived = past;
      state.archiveLoaded = true;
    }
  }
  state.user = session.user;
  state.discordReady = session.discordReady;
  // Solo races and SAFE drivers only where the site enables them (dev for now).
  state.soloRaces = session.soloRaces === true;
  state.iracingImport = session.iracingImport === true;
  // Vision pilote: the events of any of his communities are in his calendar (creating one stays this address's module).
  state.soloVisible = state.soloRaces || state.communities.some((item: Row) => item.soloRaces === true);
  // « Inscription par catégorie » (module): one entry for the race, its categories and starts; the TM makes the crews.
  state.categoryEntry = session.categoryEntry === true;
  state.eventReviews = session.eventReviews === true;
  if (typeof session.soloLabel === 'string' && session.soloLabel) state.soloLabel = session.soloLabel;
  state.eventTypes = Array.isArray(session.eventTypes) ? session.eventTypes : [];
  // EVENT TDZ (types, OPEN / SAFE); elsewhere EVENT SOLO, open to the « Endurances » permission.
  state.eventTdz = session.eventTdz === true;
  state.timeAttackPreview = session.timeAttackPreview === true;
  state.timeAttackLive = session.timeAttackLive === true;
  state.lmuWeeklySolo = session.lmuWeeklySolo === true;
  state.lmuSoloAvailable = session.lmuSoloAvailable === true;
  if (!skipTimeAttack) {
    if (timeAttackData?.activeOnly && state.timeAttackData && !state.timeAttackData.error)
      state.timeAttackData = {...state.timeAttackData, ...timeAttackData, activeOnly: false};
    else state.timeAttackData = timeAttackData;
    timeAttackDeferred = false;
  }
  state.grindfest = session.grindfest === true;
  // EVENT TDZ: the season chosen by the organisers (first month, length), for the calendar.
  state.tdzSeason = session.tdzSeason && typeof session.tdzSeason === 'object' ? session.tdzSeason : null;
  // The community's stream link (Discord setting « Annonce du jour »): the events it streams link to it.
  state.mayStream = session.mayStream === true;
  state.communityStreamUrl = typeof session.communityStreamUrl === 'string' ? session.communityStreamUrl : '';
  state.combos = session.combos === true;
  state.safeGuideUrl = typeof session.safeGuideUrl === 'string' ? session.safeGuideUrl : '';
  if (!state.soloVisible) state.listFormat = 'endurance';
  // A race just started is in both lists: the upcoming one, always read again, is the one kept.
  const current = new Set(upcoming.map((event: RaceEvent) => event.id));
  state.events = markUndefinedStarts(
    mergeEvents(
      upcoming,
      archived.filter((event: RaceEvent) => !current.has(event.id))
    )
  );
  if (!member) {
    state.page = 'home';
    state.currentEventId = null;
    state.drafts = {};
    state.registrationOpen.clear();
  }
  if (state.user && !state.pilotName) state.pilotName = state.user.name.slice(0, 32);
  state.crewRequests = member && state.user ? (crewRequests ?? ((await api('/api/crew-requests').catch(() => null))?.requests || [])) : [];
  state.loaded = true;
  const paths = races.launchPaths();
  rememberLaunchReads(
    activeGame,
    member && state.user
      ? {
          always: [paths.upcoming, ...(session.timeAttackLive === true ? ['/api/time-attack'] : [])],
          home: paths.home
        }
      : null
  );
  dropLaunchReads();
  return {sessionChanged: !sameTimeAttackScope};
}
// The past races, once the other simulator's are here too; null when they could not be read (the calendar asks again).
async function loadBeside() {
  launchArchive = races.fetchArchive().finally(() => {
    launchArchive = null;
  });
  const [past] = await Promise.all([launchArchive.catch(() => null), races.otherGameReady('upcoming'), races.otherGameReady('archived')]);
  return past;
}
export async function loadArchive() {
  if (state.archiveLoaded) return;
  const archived = await (launchArchive ?? races.fetchArchive());
  state.events = markUndefinedStarts(mergeEvents(state.events, archived));
  state.archiveLoaded = true;
}

export function showError(error: any) {
  const message = error?.message || String(error || 'Action impossible.');
  const previous = document.querySelector('[data-ux-error-modal]');
  const returnFocus = previous?.returnFocus || document.activeElement;
  previous?.remove();
  const overlay: any = document.createElement('div');
  overlay.className = 'ux-error-overlay';
  overlay.dataset.uxErrorModal = 'true';
  overlay.innerHTML = `<section class="ux-error-dialog" role="alertdialog" aria-modal="true" aria-labelledby="ux-error-title" aria-describedby="ux-error-message"><span class="ux-error-icon" aria-hidden="true">!</span><h2 id="ux-error-title">Action impossible</h2><p id="ux-error-message">${esc(message)}</p><button type="button" class="primary-button" data-action="dismiss-error">OK, j’ai compris</button></section>`;
  const closeButton = overlay.querySelector('button');
  overlay.returnFocus = returnFocus;
  overlay.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key !== 'Escape' && event.key !== 'Tab') return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') closeButton.click();
    else closeButton.focus();
  });
  document.body.append(overlay);
  closeButton.focus();
}
