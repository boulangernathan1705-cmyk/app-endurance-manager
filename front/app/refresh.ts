import type {Row} from '../types.ts';
import {invalidateOtherEndurances} from './core.ts';
import {revealCreatedEvent} from './tdz-home-state.ts';
import {renderTimeAttack} from './time-attack-preview.ts';
import {state, load, ensureTimeAttackFresh, can} from './core.ts';
import {renderNav, renderHome} from './home-view.ts';
import {renderEvent} from './event-view.ts';
import {renderMyEntries} from './entries-view.ts';
import {renderWeek} from './week-view.ts';
import {renderCrewsPage} from './crews-page.ts';
import {renderReviewsPage} from './after-race.ts';
import {renderLmuWeeklySolo} from './lmu-weekly-solo.ts';
// `message` may be a function, read once the races are loaded again (« en liste d'attente »).
export async function refreshAfterSave(message: string | (() => string), firstId?: string | null) {
  invalidateOtherEndurances();
  await load();
  if (typeof message === 'function') message = message();
  renderNav();
  state.drafts = {};
  if (firstId) {
    state.events.sort((a: Row, b: Row) => (a.id === firstId ? -1 : b.id === firstId ? 1 : 0));
    if (state.page === 'home') revealCreatedEvent(state.events.find(e => e.id === firstId)!);
  }
  if (state.page === 'form' && state.planEntry) {
    const {date} = state.planEntry,
      entered = state.currentEventId || '';
    const page = await import('./plan-page.ts');
    await page.reloadPlanning();
    page.showPlanningDay(date, message, entered);
  } else if (state.page === 'event') renderEvent(message);
  else if (state.page === 'my-entries') renderMyEntries();
  else if (state.page === 'week') renderWeek(message);
  else if (state.page === 'time-attack' && state.timeAttackPreview) renderTimeAttack();
  else if (state.page === 'lmu-solo' && state.access === 'member') renderLmuWeeklySolo();
  else if (state.page === 'crews' && renderCrewsPage()) return;
  else if (state.page === 'reviews') renderReviewsPage();
  else if (state.page === 'planning') await (await import('./plan-page.ts')).openPlanning({message});
  else renderHome(message);
}
// Recheck interactions after asynchronous reads, not only before starting them.
// A changed access/session scope must always update the UI, even if a form is open.
export async function refresh({background = false, canRender = () => true}: {background?: boolean; canRender?: () => boolean} = {}) {
  const {sessionChanged} = await load({background});
  const defer = () => background && !sessionChanged && !canRender();
  if (defer()) return false;
  if (
    !['event', 'my-entries', 'crews', 'reviews', 'lmu-solo', 'planning'].includes(state.page) ||
    (state.page === 'crews' && (state.access !== 'member' || !can('crews')))
  )
    await ensureTimeAttackFresh();
  // The planning's prepared events may have gone online, or another admin changed them.
  const planning = state.page === 'planning' && state.access === 'member' && can('create_race') ? await import('./plan-page.ts') : null;
  if (planning) await planning.reloadPlanning();
  if (defer()) return false;
  renderNav();
  state.drafts = {};
  if (state.page === 'event') renderEvent();
  else if (state.page === 'my-entries') renderMyEntries();
  else if (state.page === 'week') renderWeek();
  else if (state.page === 'time-attack' && state.timeAttackPreview) renderTimeAttack();
  else if (state.page === 'lmu-solo' && state.access === 'member') renderLmuWeeklySolo();
  else if (state.page === 'crews' && renderCrewsPage(state.crewsFocus, {scroll: false})) {
  } else if (state.page === 'reviews') renderReviewsPage();
  else if (planning) planning.renderPlanning();
  else renderHome();
  return sessionChanged ? 'session-changed' : true;
}
