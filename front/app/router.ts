// Keeps the address bar in sync with the page, so a race can be shared as a link (/c/spa-9f1c3b, shared/race-link.ts)
// and the browser Back button returns to the previous page. What follows a # never reaches the server, so Discord cannot
// show it: the « Accueil » (/), Time Attack (/time-attack) and Courses Solo (/solo) have an address of their own too.
// The older links (/lmu/#event=<id>, /lmu/#accueil…) still open their page and take its new address.
// The events calendar (every sim) has its own address, /events/, so a copied link never names a sim.
import {openSite} from '../app-site.ts';
import type {Crew, RaceEvent, Route, Row} from '../types.ts';
import {fusedTdzHome, setHomeView, setHomeFilters, resetHomeDate, homeView, homeFilters} from './tdz-home-state.ts';
import {app, state, activeGame, loadArchive, showError, can, ensureTimeAttackFresh, foreignSite, siteEventHref} from './core.ts';

import {renderTopicDiscussion} from './event-review.ts';
import {eventTarget, focusHash, focusTarget} from '../event-links.ts';
import {linkedRace, linksTo, racePath, readRacePath} from '../../shared/race-link.ts';
import {previewView} from '../look-preview.ts';
const SOLO_HASH = '#solo';
// « Accueil » (#accueil); its first address, #semaine, and the former « Mes inscriptions » page still lead there.
const WEEK_HASH = '#accueil';
const OLD_WEEK_HASH = '#semaine';
const OLD_ENTRIES_HASH = '#inscriptions';
// The organisers' « Équipages » page, opened on a start with #equipages=<start id>.
const CREWS_HASH = /^#equipages(?:=([a-f0-9-]{36}))?$/i;
// Pilot profile page: #profil (own) or #profil=<participant id>.
const PILOT_HASH = /^#profil(?:=(me|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}))?$/i;
const EVENTS_PATH = '/events/';
const HOME_PATH = '/';
const TIME_ATTACK_PATH = '/time-attack';
const LMU_SOLO_PATH = '/solo';
const onPath = (path: string) => location.pathname.toLowerCase().replace(/(.)\/$/, '$1') === path.replace(/(.)\/$/, '$1');
const onEvents = () => onPath(EVENTS_PATH);
// The pages without an address of their own stay in the space of the simulator.
const gamePath = () => `/${activeGame}/${location.search}`;
const onHome = () => location.hash.toLowerCase() === WEEK_HASH || (onPath(HOME_PATH) && !location.hash);
// Les pages que l'adresse peut ouvrir (front/app/actions les fournit).
type Views = Record<string, (...args: any[]) => any>;
let views: Views;
let homeScroll = 0;
const homeScope = () => JSON.stringify([state.community?.id || '', state.user?.id || '']);
const homeSnapshot = () => ({
  scope: homeScope(),
  view: homeView(),
  filters: [...homeFilters()],
  weekOffset: state.weekOffset || 0,
  calendarShift: state.calendarShift || 0,
  calendarMonth: state.calendarMonth || null,
  calendarDay: state.calendarDay || null,
  scroll: scrollY
});
function saveHomeHistory() {
  if (onHome() && state.page === 'week') history.replaceState({...history.state, emHome: homeSnapshot()}, '', location.href);
}
function restoreHome(snapshot: Row) {
  setHomeView(snapshot.view);
  setHomeFilters(snapshot.filters);
  state.weekOffset = snapshot.weekOffset;
  state.calendarShift = snapshot.calendarShift;
  state.calendarMonth = snapshot.calendarMonth;
  state.calendarDay = snapshot.calendarDay;
  state.calendarStep = 0;
  homeScroll = snapshot.scroll || 0;
}

export function routeFromLocation() {
  const match = eventTarget(location.hash);
  if (match) return match;
  // Shared links are often typed by hand (#SOLO, #Accueil): the case does not matter.
  const hash = location.hash.toLowerCase();
  // Older links to the calendar (/lmu/#solo) show its own address.
  if (hash === SOLO_HASH) {
    history.replaceState(null, '', EVENTS_PATH + location.search);
    return {page: 'home', list: 'solo'};
  }
  if (hash === OLD_ENTRIES_HASH) {
    return {page: 'week'};
  }
  if (hash === OLD_WEEK_HASH) {
    return {page: 'week', forceWeek: true};
  }
  if (onHome()) {
    const back =
      (globalThis.performance?.getEntriesByType('navigation')?.[0] as PerformanceNavigationTiming | undefined)?.type === 'back_forward';
    return {page: 'week', restore: back ? history.state?.emHome : null};
  }
  // Those who create the races: #planning, a prepared event or a new endurance after « = » (plan-page.mjs).
  if (hash === '#planning' || hash.startsWith('#planning=')) return {page: 'planning', target: hash.slice(10)};
  if (hash === '#time-attack') return {page: 'time-attack'};
  if (hash === '#courses-solo' || hash.startsWith('#courses-solo=')) {
    const query = new URLSearchParams(location.hash.slice(1));
    return {page: 'lmu-solo', tab: query.get('courses-solo')?.toLowerCase() || '', target: query.get('detail') || ''};
  }
  if (hash.startsWith('#discussion=')) {
    let target = '';
    try {
      target = decodeURIComponent(location.hash.slice(12));
    } catch {}
    return {page: 'topic-discussion', target};
  }
  if (hash === '#avis') return {page: 'reviews'};
  const crews = location.hash.match(CREWS_HASH);
  if (crews) return {page: 'crews', departureId: crews[1] || ''};
  const pilot = location.hash.match(PILOT_HASH);
  if (pilot) return {page: 'pilot', pilotId: pilot[1] || 'me'};
  const link = readRacePath(location.pathname);
  if (link) return {page: 'event', link, ...focusTarget(location.hash)};
  if (onPath(TIME_ATTACK_PATH)) return {page: 'time-attack'};
  if (onPath(LMU_SOLO_PATH)) return {page: 'lmu-solo'};
  if (onEvents()) return {page: 'home', list: 'solo'};
  if (onPath(HOME_PATH)) return {page: 'week'};
  return {page: 'home', list: 'endurance'};
}

function addressFor(detail: Row) {
  // A visitor keeps the address he came with, to come back to it once signed in; so does the look's preview frame.
  if (previewView || state.access !== 'member') return null;
  const here = gamePath();
  if (detail.page === 'event' && detail.eventId) {
    const event = state.events.find(item => item.id === detail.eventId);
    return event ? racePath(event, state.events) + focusHash(state.eventLinkFocus || {}) : null;
  }
  if (detail.page === 'week') return HOME_PATH;
  if (detail.page === 'time-attack') return TIME_ATTACK_PATH;
  if (detail.page === 'lmu-solo')
    return `${LMU_SOLO_PATH}${state.lmuSoloTab === 'championships' ? '#courses-solo=championnats' : state.lmuSoloTarget ? '#courses-solo=daily' : ''}${state.lmuSoloTarget ? '&detail=' + encodeURIComponent(state.lmuSoloTarget) : ''}`;
  if (detail.page === 'topic-discussion') return here + '#discussion=' + encodeURIComponent(state.topicDiscussion || '');
  if (detail.page === 'reviews') return `${here}#avis`;
  if (detail.page === 'planning') return `${here}#planning`;
  if (detail.page === 'crews') return `${here}#equipages${state.crewsFocus ? `=${state.crewsFocus}` : ''}`;
  if (detail.page === 'pilot')
    return `${HOME_PATH}#profil${state.currentPilotId && state.currentPilotId !== 'me' ? `=${state.currentPilotId}` : ''}`;
  if (detail.page === 'home') return detail.list === 'solo' ? EVENTS_PATH + location.search : here;
  return null; // Event form: keep the current address.
}

// The address already names this page, in its older or a longer form: it is replaced, so that « Back » leaves the page.
function namesPage(detail: Row) {
  const hash = location.hash.toLowerCase();
  if (detail.page === 'event') {
    const target = eventTarget(location.hash);
    return target ? target.eventId === detail.eventId : linksTo(readRacePath(location.pathname), detail.eventId);
  }
  if (detail.page === 'week') return [WEEK_HASH, OLD_WEEK_HASH, OLD_ENTRIES_HASH].includes(hash);
  if (detail.page === 'time-attack') return hash === '#time-attack';
  if (detail.page === 'pilot') return PILOT_HASH.test(location.hash);
  return detail.page === 'lmu-solo' && (hash === '#courses-solo' || (hash.startsWith('#courses-solo=') && !onPath(LMU_SOLO_PATH)));
}

function bringPageIntoView() {
  if (app.getBoundingClientRect().top < 0) app.scrollIntoView({block: 'start'});
}

// The page asked for is not open to him: its address gives way to the home's, « Back » does not lead to it again.
function leaveAddress() {
  if (state.access === 'member') history.replaceState(null, '', fusedTdzHome() ? HOME_PATH : gamePath());
}

export async function applyRoute(route: Route, message = '') {
  if (['home', 'week', 'time-attack'].includes(route.page)) await ensureTimeAttackFresh();
  if (route.page === 'event') {
    if (state.access !== 'member') {
      views.renderHome(message);
      return;
    }
    const find = () => (route.link ? linkedRace(state.events, route.link) : state.events.find(item => item.id === route.eventId));
    // A shared link can point to a past race: fetch the archive before giving up.
    if (!find() && !state.archiveLoaded) await loadArchive();
    const event: RaceEvent | undefined = find();
    if (event) {
      // Vision pilote: a race of another of his communities is opened on its own address.
      if (foreignSite(event)) {
        openSite(
          siteEventHref(event, activeGame, {
            departureId: route.departureId,
            crewId: route.crewId,
            registrationId: route.registrationId,
            view: route.view
          }),
          {replace: true}
        );
        return;
      }
      const departure =
        (event.departures || []).find((d: Row) => route.crewId && (d.crews || []).some((c: Row) => c.id === route.crewId)) ||
        (event.departures || []).find((d: Row) => d.id === route.departureId);
      state.currentEventId = event.id;
      state.selectedDepartureId = departure?.id || null;
      state.eventSection = 'race';
      state.openDepartures.clear();
      state.planningDay = null;
      state.planningWindow = null;
      state.eventLinkFocus = {departureId: departure?.id, crewId: route.crewId, registrationId: route.registrationId, view: route.view};
      state.reviewFocusRequested = route.view === 'reviews';
      if (departure && route.crewId && (departure.crews || []).some((crew: Crew) => crew.id === route.crewId)) {
      }
      if (departure && can('crews')) state.categoryEntryPeek = event.id;
      state.drafts = {};
      state.pendingCrewJoin = null;
      state.registrationOpen.clear();
      views.renderEvent(message);
      if (departure || route.view) await views.focusEventTarget?.(event, departure, route);
      return;
    }
    leaveAddress();
    await ensureTimeAttackFresh();
    views.renderHome(message || 'Cette course n’est plus disponible.');
    return;
  }
  if (route.page === 'planning' && state.access === 'member' && can('create_race')) {
    await (await import('./plan-sheets.ts')).openPlanningRoute(route.target);
    return;
  }
  if (route.page === 'time-attack') {
    if (state.timeAttackPreview) {
      views.renderTimeAttack();
      return;
    }
    leaveAddress();
    views.renderHome(message);
    return;
  }
  if (
    route.page === 'lmu-solo' &&
    state.access === 'member' &&
    activeGame === 'lmu' &&
    (state.lmuWeeklySolo === true || (state.manager === true && state.lmuSoloAvailable === true))
  ) {
    await views.renderLmuWeeklySolo({tab: route.tab === 'championnats' ? 'championships' : 'weekly', target: route.target});
    return;
  }
  if (route.page === 'lmu-solo') leaveAddress();
  if (route.page === 'topic-discussion' && state.access === 'member' && state.eventReviews && route.target) {
    await renderTopicDiscussion(route.target);
    return;
  }
  if (route.page === 'reviews' && state.access === 'member' && state.eventReviews) {
    views.renderReviewsPage();
    return;
  }
  // A visitor (no access yet) sees the list of races.
  if (route.page === 'week' && state.access === 'member') {
    if (route.restore?.scope === homeScope()) restoreHome(route.restore);
    else {
      if (route.forceWeek) setHomeView('week');
      resetHomeDate();
    }
    views.renderWeek(message);
    return;
  }
  if (route.page === 'pilot') {
    if (state.access !== 'member') {
      views.renderHome(message || 'Connecte-toi avec Discord pour consulter une fiche pilote.');
      return;
    }
    await views.renderPilotProfile(route.pilotId || 'me', message);
    return;
  }
  if (route.page === 'crews' && views.renderCrewsPage(route.departureId)) return;
  if (route.page === 'crews') await ensureTimeAttackFresh();
  if (route.page === 'week') {
    views.renderHome(message);
    return;
  }
  if (route.list === 'solo' && fusedTdzHome()) {
    let saved = '';
    try {
      saved = localStorage.getItem('calendar-view:solo') || '';
    } catch {}
    setHomeView(saved === 'list' ? 'list' : 'month');
    resetHomeDate();
    setHomeFilters(state.soloVisible ? ['event'] : []);
    history.replaceState(null, '', HOME_PATH);
    views.renderWeek();
    return;
  }
  if (route.list === 'endurance' && fusedTdzHome()) {
    setHomeView('list');
    resetHomeDate();
    setHomeFilters([activeGame]);
    history.replaceState(null, '', HOME_PATH);
    views.renderWeek(message);
    return;
  }
  if (route.list) state.listFormat = route.list === 'solo' && !state.soloVisible ? 'endurance' : route.list;
  views.renderHome(message);
}

// A link to another page of this simulator's space opens in place: the browser would load the whole site again, the
// addresses no longer differing by their # only.
function followLink(event: MouseEvent) {
  const link = event.target!.closest('a[href]') as HTMLAnchorElement | null;
  if (!link || link.hasAttribute('data-action') || state.access !== 'member' || event.defaultPrevented || event.button) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || link.target || link.hasAttribute('download')) return;
  const url = new URL(link.href);
  const inPlace = [HOME_PATH, TIME_ATTACK_PATH].includes(url.pathname) || (url.pathname === `/${activeGame}/` && Boolean(url.hash));
  if (url.origin !== location.origin || url.search || !inPlace) return;
  event.preventDefault();
  if (url.href !== location.href) history.pushState(null, '', url.href);
  openAddress();
}
function openAddress() {
  const route = routeFromLocation();
  if (route.page === 'week' && history.state?.emHome) route.restore = history.state.emHome;
  applyRoute(route)
    .then(() => {
      if (['home', 'week'].includes(route.page)) requestAnimationFrame(() => scrollTo(0, homeScroll));
      else bringPageIntoView();
    })
    .catch(showError);
}

export function installRouter(renderers: Views) {
  views = renderers;
  let currentPage = state.page;
  document.addEventListener('click', saveHomeHistory, true);
  document.addEventListener('click', followLink);
  addEventListener('pagehide', saveHomeHistory);
  document.addEventListener('endurance:render', event => {
    const detail = event.detail || {};
    if (['home', 'week'].includes(currentPage) && !['home', 'week'].includes(detail.page!)) homeScroll = scrollY;
    const changedPage = detail.page !== currentPage;
    currentPage = detail.page!;
    const wanted = addressFor(detail);
    if (wanted === null) return;
    if (location.pathname + location.search + location.hash !== wanted)
      history[namesPage(detail) ? 'replaceState' : 'pushState'](null, '', wanted);
    else {
      if (detail.page === 'week') saveHomeHistory();
      return;
    }
    if (detail.page === 'week') saveHomeHistory();
    if (changedPage || detail.page === 'event') bringPageIntoView();
  });
  addEventListener('popstate', openAddress);
}
