// The « Planning » tab of those who create the races (Nathan 2026-12-21): the exact month, cut in real weeks, with the
// calendar's cards. Official races are there by themselves; « ＋ » on a day adds an event of the community, « Pas publié »
// until the planning is published, at once or at a chosen time. Everyone who creates the races sees the same planning:
// each card says where it stands and, with several streamers, whose it is.
import {communitySwitch} from '../community-switch.ts';
import {helpContext} from '../context-help.ts';
import type {Departure, RaceEvent, Registration, Row} from '../types.ts';
import {monthWeeks, parisDay} from '../week-days.ts';
import {activeGame, app, state, button, esc, foreignSite, loadArchive, notifyRender, otherGameEndurances} from './core.ts';
import {commitStaticHtml} from './static-render.ts';
import {block, fitCalendarCards, otherEndurances, weekStarts} from './week-view.ts';
import {homeMatches, kindChip, kindFilters} from './tdz-home-state.ts';
import {drafts, loadPlanning} from './plan-data.ts';
import {filterSelection, filterStorageKey, readFilterState, writeFilterState} from '../filter-state.ts';
import {timeAt} from '../dates.ts';
import {calendarEventsWithStreams} from '../calendar-streams.ts';
import {gameForEvent} from '../../shared/catalog.ts';
import {parisMonth} from '../../shared/season.ts';
import {streamJoin} from '../../shared/stream.ts';

const DAY = 86400000;
const numberOf = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY;
export const mondayOf = (date: string) => numberOf(date) - ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7);
export const dateOf = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);
const format = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('fr-FR', {...options, timeZone: 'UTC'}).format(new Date(`${date}T12:00:00Z`));
const capital = (text: string) => text.replace(/^./, letter => letter.toUpperCase());
export const dayMonth = (date: string) => format(date, {day: 'numeric', month: 'long'}).replace(/^1 /, '1er ');
export const longDay = (date: string) => capital(format(date, {weekday: 'long', day: 'numeric', month: 'long'}).replace(/ 1 /, ' 1er '));
export const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? 's' : ''}`;
export const parisDate = (at: number) =>
  new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit'}).format(at);
const moment = (at: number) => `${format(parisDate(at), {weekday: 'long', day: 'numeric'})} · ${timeAt(at)}`;
export const firstStart = (event: RaceEvent) => Math.min(...event.departures.map((departure: Departure) => departure.startsAt));
const lastStart = (event: RaceEvent) => Math.max(...event.departures.map((departure: Departure) => departure.startsAt));
export const upcoming = () => drafts().filter((event: RaceEvent) => lastStart(event) > Date.now());

export const month = () => state.planning?.month || parisMonth();
export const shiftMonth = (value: string, by: number) => {
  const [year, number] = value.split('-').map(Number);
  return new Date(Date.UTC(year, number - 1 + by, 1)).toISOString().slice(0, 7);
};

// Where an event stands: said on its card.
export const statusOf = (event: RaceEvent) =>
  event.draft ? (event.draft.missing ? 'todo' : event.draft.publishAt ? 'planned' : 'ready') : 'online';
const changeOf = (event: RaceEvent) => state.planning.changes?.get(event.id) || '';
const others = () =>
  new Set(drafts().map((event: RaceEvent) => event.draft.streamer.id)).size > 1 || (state.planning.streamers || []).length > 1;
// Prepared by him, streamed by him, or a start he streams.
const isMine = (event: RaceEvent) =>
  event.draft
    ? event.draft.mine || event.draft.createdByMe
    : Boolean(event.createdByMe && !event.official) ||
      (event.departures || []).some((start: Row) => (start.availability || []).some((reg: Registration) => reg.mine && reg.streamTime));
// The calendar's filters, by the same names (Nathan 2026-12-22), but here none pressed is a blank month, that fills as he
// adds: what is not published always shows. At first: what the community does and streams, not every race of the games. Kept in this browser.
const storageKey = () => filterStorageKey('planning', {communityId: state.community?.id, userId: state.user?.id});
const chosenKinds = () =>
  filterSelection(
    readFilterState(storageKey(), {kinds: state.soloVisible ? ['event', 'stream'] : ['lmu', 'iracing']}).kinds,
    kindFilters().map(([key]) => key)
  );
const keepKinds = (kinds: string[]) => writeFilterState(storageKey(), {kinds});
const his = (event: RaceEvent) =>
  isMine(event) || (event.departures || []).some((start: Row) => (start.availability || []).some((reg: Registration) => reg.mine));
function shown(event: RaceEvent, kinds: string[]) {
  if (kinds.includes('mine') && !his(event)) return false;
  if (event.draft) return true;
  if (!kinds.length) return false;
  const types = new Set(kinds.filter(key => key !== 'all' && key !== 'mine'));
  return (event.departures || []).some((start: Departure) => homeMatches(event, start, types));
}
export function togglePlanFilter(key: string) {
  const kinds = chosenKinds(),
    on = kinds.includes(key);
  keepKinds(key === 'all' ? (on ? [] : ['all']) : on ? kinds.filter(item => item !== key) : [...kinds.filter(item => item !== 'all'), key]);
}
// What was just published or entered is never hidden: its own filter is pressed.
export function reveal(event?: RaceEvent) {
  const kinds = chosenKinds();
  if (!event || shown(event, kinds)) return;
  const kind =
    event.format === 'solo' && !event.official
      ? 'event'
      : shown(event, ['stream']) && state.soloVisible
        ? 'stream'
        : gameForEvent(event) === 'iracing'
          ? 'iracing'
          : 'lmu';
  keepKinds([...new Set([...kinds, kind])]);
}
// Only what waits says so: a race online is a plain card, unless its official programme changed.
function tagOf(event: RaceEvent) {
  const status = statusOf(event),
    change = changeOf(event);
  if (!event.draft) return change ? {text: change, css: 'is-missing', who: ''} : null;
  const text = status === 'todo' ? event.draft.missing : change || (status === 'planned' ? capital(moment(event.draft.publishAt)) : 'Prêt');
  return {text, css: status === 'todo' || change ? 'is-missing' : `is-${status}`, who: others() ? event.draft.streamer.name : ''};
}
// The calendar's card and its state under it. Not published: dashed, and the whole of it opens the event to change it.
function planCard(item: Row, now: number) {
  const {event} = item,
    tag = tagOf(event);
  if (!tag || (!event.draft && (item.endsAt || item.startsAt) < now)) return block(item, now);
  const foot = `<span class="plan-tag ${tag.css}">${tag.who ? `<small>${esc(tag.who)}</small>` : ''}<b>${esc(tag.text)}</b></span>`;
  return event.draft
    ? `<div class="plan-draft"><div inert>${block(item, now)}</div>${foot}<button type="button" class="plan-draft-open" data-plan-edit="${esc(event.id)}" aria-label="Modifier ${esc([event.name, tag.who, tag.text].filter(Boolean).join(', '))}"></button></div>`
    : `<div class="plan-online">${block(item, now)}${foot}</div>`;
}
function weekMarkup(week: Row, events: RaceEvent[], now: number, showPast: boolean, said: {date?: string; message?: string} = {}) {
  const today = parisDay(now),
    known = new Map(weekStarts(events, mondayOf(week[0])).map(day => [day.day, day.items]));
  const items = (date: string) => known.get(numberOf(date)) || [];
  // The days of the other months are left out: the first and last weeks keep their place in the grid.
  const lead = numberOf(week[0]) - mondayOf(week[0]),
    tail = 7 - week.length - lead,
    gap = '<span class="plan-void" aria-hidden="true"></span>';
  const days = week
    .map((date: string) => {
      const day = numberOf(date),
        list = day < today && !showPast ? [] : items(date);
      return `<section class="week-day${day === today ? ' is-today' : ''}${day < today ? ' is-past' : ''}${list.length ? '' : ' is-empty'}" data-date="${date}" aria-labelledby="plan-day-${date}">
      <h3 class="week-day-head" id="plan-day-${date}"><span class="week-day-top"><span class="week-day-name">${esc(format(date, {weekday: 'long'}))}</span>${day >= today ? `<button type="button" class="plan-day-add" data-plan-new="${date}" aria-label="Ajouter un event ${esc(longDay(date).toLowerCase())}">＋</button>` : ''}</span><span class="week-day-sub"><small>${esc(dayMonth(date))}</small></span></h3>
      ${said.date === date ? done(said.message) : ''}<div class="week-day-list">${list.map(item => planCard(item, now)).join('')}</div></section>`;
    })
    .join('');
  return `<section class="plan-week${numberOf(week.at(-1)) < today ? ' is-past' : ''}"><h2 class="plan-week-title">${week.length > 1 ? `Du ${esc(dayMonth(week[0]).split(' ')[0])} au ${esc(dayMonth(week.at(-1)))}` : esc(dayMonth(week[0]))}</h2><div class="week-grid">${gap.repeat(lead)}${days}${gap.repeat(tail)}</div></section>`;
}
const WEEKDAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const done = (message?: string) => (message ? `<p class="creation-success" role="status">${esc(message)}</p>` : '');
// One line above the month: the calendar's filters, then the past days and one's channel.
const toolbar = (
  kinds: string[],
  pastLink: string
) => `<div class="event-filter week-filters" role="group" aria-label="Filtrer le planning">${kindFilters()
  .map(kind => kindChip('plan-filter', kind, kinds.includes(kind[0])))
  .join('')}</div>
    <div class="plan-links">${pastLink}<button type="button" class="link-button" data-plan-channel>Ma chaîne</button></div>`;
// One bar says where the planning stands.
function bar() {
  const list = upcoming(),
    open = list.filter((event: RaceEvent) => statusOf(event) !== 'planned'),
    timed = list.filter((event: RaceEvent) => statusOf(event) === 'planned');
  if (!list.length) return '';
  const times = [...new Set<number>(timed.map((event: RaceEvent) => event.draft.publishAt))].sort((a, b) => a - b);
  const planned = timed.length
    ? `${plural(timed.length, 'event')} en ligne ${times.length > 1 ? 'à partir de ' : ''}${moment(times[0]).replace(' · ', ' à ')}`
    : '';
  if (!open.length)
    return `<div class="plan-bar"><span><b>${esc(planned)}</b></span><button type="button" class="secondary-button" data-plan-publish>Changer</button></div>`;
  return `<div class="plan-bar"><span><b>${plural(open.length, 'event')} pas publié${open.length > 1 ? 's' : ''}</b><small>${esc(planned || 'Visible seulement des admins')}</small></span><button type="button" class="primary-button" data-plan-publish>Publier</button></div>`;
}
// The official programme may have changed since a race was announced: read once the page is there, then said on its card.
async function checkOfficial(events: RaceEvent[], rerender: () => void) {
  const joined = events.filter((event: RaceEvent) => streamJoin(event) && lastStart(event) > Date.now()),
    key = joined.map((event: RaceEvent) => `${event.id}:${event.version || event.draft?.version}`).join();
  if (!joined.length || state.planning.checked === key) return;
  state.planning.checked = key;
  const {officialProgramme, officialChange} = await import('./plan-official.ts'),
    data = await officialProgramme();
  const changes = new Map(joined.map((event: RaceEvent) => [event.id, officialChange(event, data)] as const).filter(([, text]) => text));
  const before = state.planning.changes?.size || 0;
  state.planning.changes = changes;
  if (changes.size || before) rerender();
}

// `date`: the message is said on that day, else above the month.
export function renderPlanning(message = '', date = '') {
  if (state.planEntry) {
    state.registrationOpen.delete(state.planEntry.departureId);
    state.planEntry = null;
  }
  state.planning ??= {};
  state.page = 'planning';
  state.currentEventId = null;
  state.editingEvent = null;
  const now = Date.now(),
    value = month(),
    current = parisMonth(),
    rerender = () => {
      if (state.page === 'planning') renderPlanning(message, date);
    };
  // The past days are only read once asked for.
  const thisMonth = value === current,
    showPast = thisMonth && Boolean(state.planning.showPast),
    past = value < current || showPast;
  if (past && !state.archiveLoaded && !state.archiveLoading) {
    state.archiveLoading = true;
    loadArchive()
      .then(() => {
        state.archiveLoading = false;
        rerender();
      })
      .catch(() => {
        state.archiveLoading = false;
      });
  }
  const races = [
    ...state.events,
    ...otherEndurances(rerender),
    ...(past ? otherGameEndurances('planning-archive', rerender, 'archived') : [])
  ].filter(event => !foreignSite(event));
  // Prepared events keep their own card; a start « à définir » stays on its day, without a time.
  const prepared = drafts().map((event: RaceEvent) => ({
    ...event,
    schedulePending: false,
    departures: event.departures.map((departure: Departure) =>
      departure.tbd || event.schedulePending ? {...departure, tbd: false, startsAt: null, hideClock: true} : departure
    )
  }));
  const everything = [...calendarEventsWithStreams([...new Map(races.map(event => [event.id, event])).values()]), ...prepared];
  const kinds = chosenKinds(),
    events = everything.filter(event => shown(event, kinds));
  const step = (by: number, symbol: string, label: string) =>
    button(
      'plan-month',
      symbol,
      `data-by="${by}" aria-label="${label}"${by < 0 && value <= current ? ' disabled' : ''}`,
      'secondary-button week-step'
    );
  commitStaticHtml(
    app,
    `${communitySwitch(state.communities, 'createRaces', `/${activeGame}/#planning`)}<div class="page-head home-head plan-head"><h1 class="page-title">PLANNING</h1><div class="week-nav" role="group" aria-label="Changer de mois">${step(-1, '‹', 'Mois précédent')}<span class="week-label">${esc(capital(format(`${value}-01`, {month: 'long', year: 'numeric'})))}</span>${step(1, '›', 'Mois suivant')}</div>${toolbar(kinds, thisMonth && parisDay(now) !== numberOf(`${value}-01`) ? `<button type="button" class="link-button" data-plan-past aria-expanded="${showPast}">${showPast ? 'Masquer' : 'Voir'} les jours passés</button>` : '')}${helpContext('planning')}</div>
    ${date ? '' : done(message)}
    <div class="plan-days" aria-hidden="true">${WEEKDAYS.map(name => `<span>${name}</span>`).join('')}</div>
    <div class="home-week plan-page${showPast ? ' has-past' : ''}">${monthWeeks(value)
      .map(week => weekMarkup(week, events, now, showPast, {date, message}))
      .join('')}</div>${bar()}`,
    JSON.stringify([state.access, state.user?.id, state.community?.id])
  );
  notifyRender();
  fitCalendarCards();
  checkOfficial(everything, rerender).catch(() => {});
}
// Back on a day of the planning: where he was, with what was just done.
export function showPlanningDay(date: string, message = '', entered = '') {
  state.planning ??= {};
  state.planning.month = date.slice(0, 7);
  reveal(state.events.find(event => event.id === entered));
  renderPlanning(message, date);
  app.querySelector(`[data-plan-new="${date}"]`)?.focus({preventScroll: true});
  app.querySelector(`.week-day[data-date="${date}"]`)?.scrollIntoView({block: 'center'});
}
// Reads the prepared events again, then shows the month of `date` on that day.
export async function openPlanning({date = '', message = ''} = {}) {
  // Its buttons answer from plan-sheets.mjs: there before the page, whichever way it is opened (its tab, its address).
  await Promise.all([loadPlanning(), import('./plan-sheets.ts')]);
  if (date) state.planning.month = date.slice(0, 7);
  if (state.planning.month < parisMonth()) state.planning.month = parisMonth();
  renderPlanning(message);
  if (message) return window.scrollTo?.({top: 0, behavior: 'instant'});
  // The day just filled.
  if (date) app.querySelector(`.week-day[data-date="${date}"]`)?.scrollIntoView({block: 'center'});
}

export {loadPlanning as reloadPlanning};
