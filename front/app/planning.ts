// Race over several days (special events: Friday to Sunday, sometimes a whole week): the starts as a planning,
// one column per race day; on a phone, one day at a time with a tab per day. The days on screen always fit the
// window (three by default, five or seven by choice, fewer when the window is narrow); the arrows move them by
// one day. A start opens where it is and its day widens so its crews sit side by side.
import type {Crew, Departure, RaceEvent, Registration, Row} from '../types.ts';
import {timeLabel, timeAt, weekdayLabel, weekdayLong, dayMonthLong, dayMonthShort, dateRangeBlock} from '../dates.ts';
import {eventMinutes, raceFinishAt} from '../../shared/duration.ts';
import {raceDays, parisDayKey as dayKey} from '../../shared/start-times.ts';
import {state, esc, categories, logo, sortedCrews, pilotCount, pickableSlots} from './core.ts';
import {crewColors} from './crew-colors.ts';
import {pilotName, byPilot} from './pilot-card.ts';
import {crewHead} from './crew-head.ts';
import {isSolo, soloFill} from './solo.ts';
import {scrollBehavior} from '../motion.ts';

export const CHEVRON =
  '<svg class="planning-chevron" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="m6 9 6 6 6-6"/></svg>';

// The race days with their starts: every race and event uses the planning, over one day or several. A start
// still to define (« Horaires à confirmer ») sits on its day like the others, without its end time.
// Un jour de course et ses départs (index : leur place dans la course).
export interface PlanningDay {
  key: string;
  items: {departure: Departure; index: number}[];
}
export function planningDays(event: RaceEvent): PlanningDay[] {
  const departures = event.departures || [];
  if (!departures.some((departure: Departure) => departure.tbd)) return raceDays(departures, {minDays: 1});
  if (!departures.every((departure: Departure) => Number.isFinite(Number(departure.startsAt)))) return [];
  const days = new Map<string, {departure: Departure; index: number}[]>();
  departures.forEach((departure: Departure, index: number) => {
    const key = dayKey(departure.startsAt);
    if (!days.has(key)) days.set(key, []);
    days.get(key)!.push({departure, index});
  });
  return [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, items]) => ({key, items}));
}

// Date block of a race: the span of its days when it runs over several days.
export function raceRangeBlock(event: RaceEvent) {
  const days = planningDays(event);
  if (days.length < 2) return '';
  return dateRangeBlock(days[0].items[0].departure.startsAt, days.at(-1)!.items[0].departure.startsAt);
}

// The pilots of a crew on a closed start: Discord photo and colour; their community, if it shows, is before the
// crew's name (Nathan 2026-12-22).
const pilotNames = (regs: Registration[]) => `<span class="planning-pilot-names">${regs.map(reg => pilotName(reg)).join('')}</span>`;

function startCard(event: RaceEvent, departure: Departure, body: any, {minutes, now, open, quick = '', tableRow = 0}: Row) {
  const start = Number(departure.startsAt),
    end = raceFinishAt(start, minutes),
    done = end <= now,
    live = !departure.tbd && start <= now && !done;
  const colorOf = crewColors(event),
    crews = sortedCrews(event, departure),
    assigned = new Set(crews.flatMap(crew => crew.registrationIds || []));
  const present = (departure.availability || []).filter((reg: Registration) => reg.status !== 'unavailable');
  const pilots = pilotCount(departure.availability || []),
    mine = present.some((reg: Registration) => reg.mine);
  const compact = !open && (done || !pilots);
  const endDay = dayKey(end) !== dayKey(start) ? ` le ${weekdayLabel(end)}` : '';
  // « Inscription par catégorie »: before the TM places him, the pilot is only « dispo » on his possible starts.
  const pending =
    mine &&
    state.categoryEntry &&
    (event.departures || []).filter((item: Row) => !item.tbd).length > 1 &&
    !present.some((reg: Registration) => reg.mine && assigned.has(reg.id));
  // Waiting start once the real times are known: its pilots and crews still have to pick one.
  const waiting = departure.tbd && pickableSlots(event, departure).length > 0;
  const tags = compact
    ? ''
    : `${mine ? `<span class="planning-tag is-mine">${waiting ? 'Horaire à choisir' : pending ? 'Dispo' : 'Ton départ'}</span>` : ''}${live ? '<span class="planning-tag is-live">En cours</span>' : ''}`;
  const head = `<span class="planning-start-head"><strong role="heading" aria-level="3">${waiting ? 'Sans horaire' : esc(timeLabel(departure.time))}</strong>${compact ? (done ? '<span class="planning-start-state">Terminé</span>' : '') : isSolo(event) || departure.tbd ? '' : `<span class="planning-start-end">fin ${esc(timeAt(end))}${esc(endDay)}</span>`}${tags}</span>`;
  // Pilots without a crew: one small card per pilot, his name then the logos of all his categories. Opening
  // the start shows the full cards, with the cars they want (Nathan 2026-12-22).
  const free = byPilot(present.filter((reg: Registration) => !assigned.has(reg.id)))
    .map(regs => ({pilot: regs[0], own: event.categories.filter((category: string) => regs.some(reg => reg.category === category))}))
    .filter(({own}) => own.length)
    .sort((a, b) => event.categories.indexOf(a.own[0]) - event.categories.indexOf(b.own[0]) || a.own.length - b.own.length);
  // Who takes part, without opening the start (Nathan 2026-11-03): one line per crew (name in its colour,
  // then its pilots), then the pilots without a crew.
  const row = (content: string, extra = '', palette = '') =>
    `<span class="planning-row${palette ? ` ${palette}` : ''}"${extra}>${content}</span>`;
  const byId = new Map(present.map((reg: Registration) => [reg.id, reg]));
  const crewLine = crews
    .map(crew => {
      const regs = (crew.registrationIds || []).map((id: string) => byId.get(id)).filter(reg => reg !== undefined);
      return row(
        `${crewHead(event, crew, {mine: regs.some(reg => reg.mine)})}${pilotNames(regs)}`,
        ' data-crew-line',
        `crew-box ${colorOf(crew)}`
      );
    })
    .join('');
  const freeLine = free.length
    ? row(
        `<span class="planning-no-crew">Sans équipage<span class="planning-free-count"> · ${free.length}</span></span><span class="planning-pilot-names">${free.map(({pilot, own: pilotCategories}) => `<span class="planning-free-pilot">${pilotName(pilot, {tag: event.mixedCommunities})}${pilotCategories.map(category => logo(category)).join('')}</span>`).join('')}</span>`,
        ' data-free-pilots'
      )
    : '';
  // Solo event: no crews, the number of participants (and places) instead.
  const details = compact
    ? ''
    : isSolo(event)
      ? row(soloFill(event, departure))
      : `${crewLine ? `<span class="planning-crews">${crewLine}</span>` : ''}${freeLine}`;
  // Table of a race over several days: a finished or empty start shows no names, only how many.
  const count =
    isSolo(event) || !compact
      ? ''
      : `<span class="planning-count">${pilots ? `${crews.length ? `${crews.length} équipage${crews.length > 1 ? 's' : ''} · ` : ''}${pilots} pilote${pilots > 1 ? 's' : ''}` : 'Personne'}</span>`;
  // The title line holds buttons, so it is a group for a screen reader; its arrow is the button that opens the start.
  const label = [
    waiting ? 'Sans horaire' : `Départ ${timeLabel(departure.time)}`,
    crews.length ? `${crews.length} équipage${crews.length > 1 ? 's' : ''}` : '',
    pilots ? `${pilots} pilote${pilots > 1 ? 's' : ''}` : 'personne'
  ]
    .filter(Boolean)
    .join(', ');
  const toggle = `<button type="button" class="planning-toggle" aria-expanded="${Boolean(open)}" aria-label="Détail : ${esc(label)}">${CHEVRON}</button>`;
  return `<details class="planning-start race-start${compact ? ' is-compact' : ''}${done ? ' is-done' : ''}${mine ? ' is-mine' : ''}${!pilots ? ' is-empty' : ''}${quick ? ' has-quick' : ''}" id="departure-${departure.id}"${tableRow ? ` style="--row:${tableRow}"` : ''} ${open ? 'open' : ''}><summary role="group" tabindex="-1" aria-label="${esc(label)}">${head}${details}${count}${quick}${toggle}</summary><div class="departure-fold planning-body">${body}</div></details>`;
}

// `body(departure, index)`: what an opened start shows (buttons, registration, crews and pilots), as in the list.
// `actions`: the race's own buttons (link, edit, delete), on the heading line of the planning.
// `cards(departure)`: when it returns something, the start is shown as those cards (an event in rounds: one
// card per round) instead of one start card.
export function renderPlanning(
  event: RaceEvent,
  days: PlanningDay[],
  body: (departure: Departure, index: number) => string,
  {
    actions = '',
    quick = (_departure: Departure): string => '',
    cards = (_departure: Departure): string => '',
    absence = '',
    dayHead = true
  } = {}
) {
  const minutes = eventMinutes(event),
    now = Date.now();
  // A race over several days is a table on a computer: one row per start time, aligned from one day to the next.
  const custom = new Map(days.flatMap(day => day.items.map(({departure}: Row) => [departure.id, cards(departure)])));
  const table = days.length > 1 && !isSolo(event) && ![...custom.values()].some(Boolean);
  // Many crews on a start (Nathan 2026-12-23): every closed start of the race writes one line per crew.
  const dense = !isSolo(event) && days.some(day => day.items.some(({departure}: Row) => (departure.crews || []).length >= DENSE_FROM));
  const times = [
    ...new Set(days.flatMap(day => day.items.map(({departure}: Row) => (departure.tbd ? '' : String(departure.time || '')))))
  ].sort();
  const rowOf = (departure: Departure) => (table ? times.indexOf(departure.tbd ? '' : String(departure.time || '')) + 2 : 0);
  const finished = (day: PlanningDay) => day.items.every(({departure}) => raceFinishAt(departure.startsAt, minutes) <= now);
  // Several starts can stay open (Nathan 2026-12-23); the one just chosen by an action or a link joins them.
  const inRace = (id: string | null) => days.some(day => day.items.some((item: Row) => item.departure.id === id));
  const chosen = [state.selectedDepartureId, ...state.registrationOpen].filter(id => id && inRace(id)) as string[],
    opened = chosen.find(id => !state.openDepartures.has(id));
  for (const id of chosen) state.openDepartures.add(id);
  const dayOf = (id?: string) => days.find(day => day.items.some((item: Row) => item.departure.id === id));
  if (opened) state.planningDay = state.planningShow = dayOf(opened)!.key;
  const active = days.find(day => day.key === state.planningDay) || dayOf(chosen[0]) || days.find(day => !finished(day)) || days[0];
  // One day only: no day tabs on phones, the day heading below already gives the date.
  const tabs = days
    .map(day => {
      const first = day.items[0].departure.startsAt,
        mine = day.items.some(({departure}: Row) =>
          (departure.availability || []).some((reg: Registration) => reg.mine && reg.status !== 'unavailable')
        );
      return `<button type="button" class="planning-tab${day === active ? ' is-active' : ''}" data-action="planning-day" data-day="${day.key}" aria-pressed="${day === active}"><small>${esc(weekdayLabel(first))}</small><strong>${esc(dayMonthShort(first))}</strong><small>${finished(day) ? 'terminé' : `${day.items.length} départ${day.items.length > 1 ? 's' : ''}`}</small>${mine ? '<i class="planning-tab-mine" aria-label="ton départ"></i>' : ''}</button>`;
    })
    .join('');
  const columns = days
    .map(day => {
      const first = day.items[0].departure.startsAt,
        pilots = pilotCount(day.items.flatMap(({departure}: Row) => departure.availability || [])),
        today = dayKey(now) === day.key;
      return `<section class="planning-day${finished(day) ? ' is-past' : ''}${day === active ? ' is-active' : ''}" data-day="${day.key}" aria-label="${esc(weekdayLong(first))} ${esc(dayMonthLong(first))}">${dayHead ? `<div class="planning-day-head"><span class="planning-day-name" role="heading" aria-level="2"><strong>${esc(weekdayLong(first))}</strong><span>${esc(dayMonthLong(first))}</span></span>${today ? '<span class="planning-today">Aujourd’hui</span>' : `<small>${finished(day) ? 'Terminé' : `${day.items.length} départ${day.items.length > 1 ? 's' : ''} · ${pilots} pilote${pilots > 1 ? 's' : ''}`}</small>`}</div>` : ''}${day.items.map(({departure, index}: Row) => custom.get(departure.id) || startCard(event, departure, body(departure, index), {minutes, now, open: state.openDepartures.has(departure.id), quick: quick(departure), tableRow: rowOf(departure)})).join('')}</section>`;
    })
    .join('');
  const span = planningSpan(days.length);
  // More than three days: three on screen by default, or five or seven at once (remembered on this browser).
  const spans = days.length > 3 ? [...new Set([...SPANS.filter(count => count < days.length), days.length])] : [];
  const spanChoice = spans.length
    ? `<span class="planning-span" role="group" aria-label="Jours affichés">${spans.map(count => `<button type="button" data-action="planning-span" data-span="${count}" aria-pressed="${count === span}">${count} jours</button>`).join('')}</span>`
    : '';
  const offset = state.planningWindow?.event === event.id ? state.planningWindow.offset : days.indexOf(active);
  return `<section class="departure-planning${table ? ' is-table' : ''}${dense ? ' is-dense' : ''}" style="--days:${days.length};--rows:${times.length}" data-span="${span}" data-offset="${offset}" data-event="${event.id}" aria-label="Départs de la course"><div class="planning-heading"${days.length <= 3 && !actions ? ' hidden' : ''}>${spanChoice}${actions ? `<span class="planning-race-actions">${actions}</span>` : ''}<span class="planning-arrows"><button type="button" data-action="planning-scroll" data-step="-1" aria-label="Jour précédent">‹</button><button type="button" data-action="planning-scroll" data-step="1" aria-label="Jour suivant">›</button></span></div>${absence ? `<div class="planning-absence">${absence}</div>` : ''}${days.length > 1 ? `<div class="planning-tabs" role="group" aria-label="Jour de course">${tabs}</div>` : ''}<div class="planning-scroll"><div class="planning-days">${columns}</div></div></section>`;
}

const DENSE_FROM = 5;
const SPANS = [3, 5, 7],
  GAP = 16;
function planningSpan(count: number) {
  if (count <= 3) return count;
  let chosen = state.planningSpan;
  if (!chosen)
    try {
      chosen = Number(globalThis.localStorage?.getItem('em_planning_span')) || 3;
    } catch {
      chosen = 3;
    }
  return Math.min(chosen, count);
}

// The days on screen: as many as chosen, fewer when the window is too narrow for them (a day stays readable,
// one with an opened start keeps room for its buttons and crews). The day of a start that has just been opened
// (`planningShow`, used once) is among them; the arrows then move freely, whatever is open.
const DAY_MIN = 210,
  OPEN_MIN = 300;
const isOpen = (day: any) => Boolean(day.querySelector('.planning-start[open]'));
function planningWindow(planning: any) {
  const days = [...planning.querySelectorAll('.planning-day')],
    width = planning.querySelector('.planning-scroll').clientWidth,
    open = days.filter(isOpen).length;
  let span = Math.min(Number(planning.dataset.span) || days.length, days.length);
  const needed = () => Math.min(open, span) * OPEN_MIN + Math.max(0, span - open) * DAY_MIN + (span - 1) * GAP;
  while (span > 1 && needed() > width) span--;
  let offset = Math.max(0, Math.min(Number(planning.dataset.offset) || 0, days.length - span));
  const show = days.findIndex(day => day.dataset.day === state.planningShow);
  state.planningShow = null;
  if (show >= 0 && (show < offset || show >= offset + span)) offset = Math.min(show, days.length - span);
  return {days, span, offset};
}
// Shows the days of the window, their widths and the arrows. The days share the width equally, opened or not
// (Nathan 2026-12-23): opening a start moves nothing beside it. Only a finished day is narrower.
export function syncPlanning(root = globalThis.document) {
  for (const planning of root?.querySelectorAll?.('.departure-planning') || []) {
    const {days, span, offset} = planningWindow(planning);
    planning.dataset.offset = offset;
    state.planningWindow = {event: planning.dataset.event, offset};
    const shown = days.filter((day, index) => {
      const inside = index >= offset && index < offset + span;
      day.classList.toggle('is-out', !inside);
      return inside;
    });
    // A finished day is narrower than the others; when every shown day is finished they share the full width
    // (a lone .75fr track would stop the page at three quarters).
    const narrowPast = shown.some(day => !day.classList.contains('is-past'));
    planning.querySelector('.planning-days').style.setProperty(
      '--cols',
      shown
        .map(day => {
          const past = day.classList.contains('is-past');
          return `minmax(${isOpen(day) ? OPEN_MIN : past ? 170 : DAY_MIN}px,${past && narrowPast ? '.75fr' : '1fr'})`;
        })
        .join(' ')
    );
    planning.classList.toggle('has-more', span < days.length);
    const [previous, next] = planning.querySelectorAll('[data-action="planning-scroll"]');
    if (previous) previous.disabled = offset <= 0;
    if (next) next.disabled = offset + span >= days.length;
  }
}
export function setPlanningSpan(button: HTMLElement) {
  const planning = button.closest('.departure-planning');
  state.planningSpan = Number(button.dataset.span);
  try {
    globalThis.localStorage?.setItem('em_planning_span', button.dataset.span);
  } catch {}
  planning.dataset.span = button.dataset.span;
  for (const item of planning.querySelectorAll('[data-action="planning-span"]')) item.setAttribute('aria-pressed', String(item === button));
  syncPlanning();
}

// Phone: shows one day (the tab pressed).
export function showPlanningDay(button: HTMLElement) {
  const planning = button.closest('.departure-planning');
  state.planningDay = button.dataset.day;
  for (const item of planning.querySelectorAll('[data-day]')) item.classList.toggle('is-active', item.dataset.day === button.dataset.day);
  for (const tab of planning.querySelectorAll('.planning-tab'))
    tab.setAttribute('aria-pressed', String(tab.dataset.day === button.dataset.day));
}
// Arrows: the window moves by one day.
export function scrollPlanning(button: HTMLElement) {
  const planning = button.closest('.departure-planning');
  planning.dataset.offset = Math.max(0, (Number(planning.dataset.offset) || 0) + Number(button.dataset.step));
  syncPlanning();
}
// The next `syncPlanning` puts the day of this start on screen.
function showDayOf(start: any) {
  state.planningShow = start.closest('.planning-day')?.dataset.day || null;
}
// "Ton départ" of the race header: opens that start (its day on a phone) and brings it on screen.
export function goToDeparture(departureId: string) {
  const start = document.getElementById(`departure-${departureId}`);
  if (!start) return;
  const tab = start
    .closest('.departure-planning')
    ?.querySelector(`.planning-tab[data-day="${start.closest('.planning-day')?.dataset.day}"]`);
  if (tab) showPlanningDay(tab);
  start.open = true;
  showDayOf(start);
  syncPlanning();
  start.scrollIntoView({behavior: scrollBehavior(), block: 'center'});
}

// « Inscription » menu of a start: opens under its square; a click elsewhere or Escape closes it.
export function toggleQuickMenu(button: HTMLElement) {
  const menu = button.parentElement!.querySelector('.planning-quick-menu'),
    opening = menu.hidden;
  closeQuickMenus();
  menu.hidden = !opening;
  button.setAttribute('aria-expanded', String(opening));
  if (opening) menu.querySelector('button')?.focus({preventScroll: true});
}
function closeQuickMenus() {
  for (const menu of globalThis.document?.querySelectorAll?.('.planning-quick-menu:not([hidden])') || []) {
    menu.hidden = true;
    menu.parentElement.querySelector('[aria-expanded]')?.setAttribute('aria-expanded', 'false');
  }
}
// A quick action in a start's title line never opens or closes the start itself.
globalThis.document?.addEventListener(
  'click',
  event => {
    if (event.target?.closest?.('.planning-quick')) event.preventDefault();
    const toggle = event.target?.closest?.('.planning-toggle'),
      start = toggle?.closest('.planning-start');
    if (start) {
      event.preventDefault();
      start.open = !start.open;
    }
    if (!event.target?.closest?.('.planning-quick-menu-wrap')) closeQuickMenus();
  },
  true
);
globalThis.document?.addEventListener('keydown', event => {
  if (event.key === 'Escape') closeQuickMenus();
});

// Every start opens and closes on its own; it stays as the viewer left it when the page is drawn again.
globalThis.document?.addEventListener(
  'toggle',
  event => {
    const start = event.target;
    if (!start?.isConnected || !(start as HTMLElement).classList?.contains('planning-start')) return;
    start.querySelector('.planning-toggle')?.setAttribute('aria-expanded', String(start.open));
    // The rounds of an event stay open together.
    if (start.dataset.roundKey) {
      syncPlanning();
      return;
    }
    const id = start.id.replace('departure-', '');
    if (start.open && !state.openDepartures.has(id)) {
      state.openDepartures.add(id);
      state.selectedDepartureId = id;
      showDayOf(start);
    } else if (!start.open) {
      state.openDepartures.delete(id);
      if (state.selectedDepartureId === id) state.selectedDepartureId = null;
    }
    syncPlanning();
  },
  true
);
globalThis.addEventListener?.('resize', () => syncPlanning());
// The line of the pilots without a crew opens the start on that list, under the crews.
globalThis.document?.addEventListener(
  'click',
  event => {
    const line = event.target?.closest?.('[data-free-pilots]');
    const start = line?.closest('.planning-start');
    if (!start) return;
    event.preventDefault();
    start.open = true;
    const pilots = start.querySelector('.ux-course-pilots');
    if (pilots) requestAnimationFrame(() => pilots.scrollIntoView({behavior: scrollBehavior(), block: 'nearest'}));
  },
  true
);
