// Refreshes registrations and crews in the background, replacing the manual "Actualiser" button.
// It never runs while the pilot is typing, has a form or dialog open, or an action is in progress,
// and it keeps open sections and the scroll position.
import {app, state} from './core.ts';
import {isIdle, onWake} from '../idle.ts';
import {setBusyCheck} from '../lazy-load.ts';
import {syncPlanning} from './planning.ts';

const INTERVAL_MS = 60000;
const STALE_AFTER_MS = 20000;
let lastRefresh = Date.now();
let running = false;

export function pilotIsBusy() {
  if (state.busy || state.pendingCrewJoin || state.registrationOpen.size) return true;
  if (!['home', 'event', 'my-entries', 'week', 'crews', 'planning'].includes(state.page)) return true;
  if (state.page === 'crews' && app.querySelector('[data-crews-pick]:checked')) return true;
  const active = document.activeElement;
  if (active?.matches?.('input,select,textarea,[contenteditable="true"]')) return true;
  // Registration sheets are pre-rendered even when hidden; only visible dialogs block polling.
  if (
    [...document.querySelectorAll('[aria-modal="true"],dialog[open],[data-ux-error-modal]')].some(
      node => !node.closest('[hidden]') && node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden'
    )
  )
    return true;
  if (
    document.querySelector(
      '[data-crew-builder-panel],.event-review-reply-form:not(.review-composer-form),[data-review-dirty],[data-review-pending],.crew-event-menu[open],.crews-more[open],.planning-quick-menu:not([hidden]),.crews-page .is-drop-target'
    )
  )
    return true;
  return false;
}
setBusyCheck(pilotIsBusy);

function openSections(): [string, boolean][] {
  return [...app.querySelectorAll('details')].flatMap(details => {
    const selector = details.id
      ? `#${CSS.escape(details.id)}`
      : details.classList.contains('past-departures-fold')
        ? '.past-departures-fold'
        : null;
    return selector ? [[selector, details.open]] : [];
  });
}

// A newer version of the site is online: the page reloads itself (only when the pilot is not busy), so a
// phone that keeps the page open does not stay on the old one.
const build = document.querySelector('meta[name="em-build"]')?.content;
async function reloadIfNewVersion() {
  if (!build) return false;
  try {
    const response = await fetch('/front/version.json', {cache: 'no-store'});
    const online = response.ok ? (await response.json()).build : build;
    if (typeof online !== 'string' || !online || online === build) return false;
    if (document.hidden || isIdle() || pilotIsBusy()) return false;
    // Never twice for the same version (a page still served old would reload in a loop).
    if (sessionStorage.getItem('em_reloaded_for') === online) return false;
    sessionStorage.setItem('em_reloaded_for', online);
    location.reload();
    return true;
  } catch {
    return false;
  }
}

async function refreshInBackground(refresh: (options: {background: boolean; canRender: () => boolean}) => unknown) {
  if (running || document.hidden || isIdle() || pilotIsBusy()) return;
  running = true;
  try {
    if (await reloadIfNewVersion()) return;
    if (pilotIsBusy()) return;
    const view = state.page,
      eventId = state.currentEventId,
      root = app.firstChild;
    const sameView = () => state.page === view && state.currentEventId === eventId;
    // Ce qui était ouvert juste avant de redessiner.
    const kept: {sections?: [string, boolean][]; scroll: number} = {scroll: 0};
    const canRender = () => {
      if (!sameView() || app.firstChild !== root || document.hidden || isIdle() || pilotIsBusy()) return false;
      kept.sections = openSections();
      kept.scroll = scrollY;
      return true;
    };
    const result = await refresh({background: true, canRender});
    if (result === false) return;
    if (result !== 'session-changed' && sameView() && kept.sections) {
      for (const [selector, open] of kept.sections) {
        const details = app.querySelector(selector);
        if (details && details.open !== open) details.open = open;
      }
      if (state.page === 'event') syncPlanning(app);
      if (scrollY !== kept.scroll) scrollTo(0, kept.scroll);
    }
    lastRefresh = Date.now();
  } catch {
    // Network hiccup: the next tick retries silently.
  } finally {
    running = false;
  }
}

export function installAutoRefresh(refresh: (options: {background: boolean; canRender: () => boolean}) => unknown) {
  setInterval(() => refreshInBackground(refresh), INTERVAL_MS);
  const catchUp = () => {
    if (!document.hidden && Date.now() - lastRefresh > STALE_AFTER_MS) refreshInBackground(refresh);
  };
  document.addEventListener('visibilitychange', catchUp);
  onWake(catchUp);
}
