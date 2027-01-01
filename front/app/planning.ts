// Race over several days (special events: Friday to Sunday, sometimes a whole week): the starts as a planning,
// one column per race day; on a phone, one day at a time with a tab per day. The days on screen always fit the
// window (three by default, five or seven by choice, fewer when the window is narrow); the arrows move them by
// one day. A start has a single view (Nathan 2026-12-23): its crews and pilots as small cards, each opening its window
// (start-window.ts). Only a finished start is folded on its title line.
import type {Departure, RaceEvent, Registration, Row} from '../types.ts';
import {timeLabel, timeAt, weekdayLabel, weekdayLong, dayMonthLong, dayMonthShort, dateRangeBlock} from '../dates.ts';
import {eventMinutes, raceFinishAt} from '../../shared/duration.ts';
import {raceDays, parisDayKey as dayKey} from '../../shared/start-times.ts';
import {state, esc, logo, sortedCrews, pilotCount, pickableSlots} from './core.ts';
import {crewColors} from './crew-colors.ts';
import {pilotName, byPilot, wishedCars} from './pilot-card.ts';
import {crewHead} from './crew-head.ts';
import {crewPlace, joinButton} from './crews.ts';
import {absenceText, pilotAbsence, uncoveredText} from './crews-page.ts';
import {isSolo, soloFill} from './solo.ts';
import {scrollBehavior} from '../motion.ts';

export const CHEVRON =
  '<svg class="planning-chevron" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="m6 9 6 6 6-6"/></svg>';

// The race days with their starts: every race and event uses the planning, over one day or several. A start
// still to define (« Horaires à confirmer ») sits on its day like the others, without its end time.
// What the viewer can do about the crews of a start: create one (« builder »), or ask for one (« request »).
export interface CrewAction {
  kind: 'builder' | 'request';
  label: string;
  attrs: string;
}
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

// A pilot on a card: Discord photo and colour (Nathan 2026-12-22). Away for a part of the race: a small clock beside his
// name, never under it; the hours are said on hover and in the window.
const CLOCK =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" d="M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M12 7.5v5l3 1.8"/></svg>';
const clock = (absence: string) =>
  absence ? `<span class="pilot-clock" data-tip="${esc(absence)}">${CLOCK}<span class="sr-only"> ${esc(absence)}</span></span>` : '';

// A category of a pilot without a crew; on hover, the cars he would like there.
const wishLogo = (category: string, regs: Registration[]) =>
  `<span class="pilot-wish" data-tip="${esc([category, ...regs.filter(reg => reg.category === category).flatMap(wishedCars)].join(' · '))}">${logo(category)}</span>`;

// The small cards of a start (Nathan 2026-12-23), the same whatever their number: one per crew with one pilot per line,
// « + Créer un équipage » for those who can, then the pilots without a crew, with their categories
// (every pilot of a solo event, under how many they are).
export function startCrews(event: RaceEvent, departure: Departure, crewAction: CrewAction | null = null) {
  const colorOf = crewColors(event),
    crews = sortedCrews(event, departure),
    assigned = new Set(crews.flatMap(crew => crew.registrationIds || []));
  const attrs = (id: string) => `data-action="start-window" data-departure="${departure.id}" data-id="${esc(id)}"`;
  const crewCards = crews
    .map(crew => {
      const {regs, entry} = crewPlace(event, departure, crew),
        missing = regs.length ? uncoveredText(event, departure, regs) : '';
      const pilots = regs
        .map(reg => `<span class="planning-pilot">${pilotName(reg, {link: true})}${clock(absenceText(event, departure, reg))}</span>`)
        .join('');
      return `<div class="planning-row crew-box ${colorOf(crew)}" data-crew-line data-crew-id="${esc(crew.id)}" ${attrs(crew.id)}>${crewHead(event, crew, {mine: regs.some(reg => reg.mine), open: attrs(crew.id)})}<div class="planning-pilot-names">${pilots || '<span class="planning-no-pilot">Aucun pilote</span>'}</div>${missing ? `<p class="crew-missing" data-tip="${esc(missing)}">${esc(missing)}</p>` : ''}${entry ? joinButton(departure, crew, entry) : ''}</div>`;
    })
    .join('');
  const create =
    crewAction?.kind === 'builder'
      ? `<button type="button" class="planning-row planning-new-crew" ${crewAction.attrs}>+ ${crewAction.label}</button>`
      : '';
  const free = byPilot((departure.availability || []).filter((reg: Registration) => reg.status !== 'unavailable' && !assigned.has(reg.id)))
    .map(regs => ({
      regs,
      own: event.categories.filter((category: string) => regs.some(reg => reg.category === category)),
      me: !isSolo(event) && regs.some(reg => reg.mine)
    }))
    // The viewer first, marked « Toi » (Nathan 2026-12-24): he finds his entry at once, however many they are.
    .sort(
      (a, b) =>
        Number(b.me) - Number(a.me) ||
        event.categories.indexOf(a.own[0]) - event.categories.indexOf(b.own[0]) ||
        a.own.length - b.own.length
    );
  const freePilots = free
    .map(
      ({regs, own, me}) =>
        `<button type="button" class="planning-pilot planning-free-pilot" ${attrs(regs[0].id)}>${pilotName(regs[0], {tag: event.mixedCommunities})}${me ? '<span class="planning-tag is-mine">Toi</span>' : ''}${own.map(category => wishLogo(category, regs)).join('')}${clock(pilotAbsence(event, departure, regs))}</button>`
    )
    .join('');
  const ask =
    crewAction?.kind === 'request' ? `<button type="button" class="planning-ask" ${crewAction.attrs}>${crewAction.label}</button>` : '';
  const freeCard = free.length
    ? `<div class="planning-row" data-free-pilots${free.length > FREE_COLUMN ? '="many"' : ''}>${isSolo(event) ? soloFill(event, departure) : `<span class="planning-no-crew">Sans équipage · ${free.length}</span>`}<div class="planning-pilot-names">${freePilots}</div>${ask}</div>`
    : '';
  // Nobody has a crew yet: who is there first, then the way to make one.
  const cards = crews.length ? `${crewCards}${create}${freeCard}` : `${freeCard}${create}`;
  return cards ? `<div class="planning-crews">${cards}</div>` : '';
}

function startCard(
  event: RaceEvent,
  departure: Departure,
  body: string,
  {minutes, now, open, quick = '', crewAction = null, tableRow = 0}: Row
) {
  const start = Number(departure.startsAt),
    end = raceFinishAt(start, minutes),
    done = end <= now,
    live = !departure.tbd && start <= now && !done;
  const crews = sortedCrews(event, departure),
    assigned = new Set(crews.flatMap(crew => crew.registrationIds || []));
  const present = (departure.availability || []).filter((reg: Registration) => reg.status !== 'unavailable');
  const pilots = pilotCount(departure.availability || []),
    mine = present.some((reg: Registration) => reg.mine);
  // Nobody yet, or over: its title line only. A finished start unfolds with its arrow.
  const compact = done ? !open : !pilots && !crews.length;
  const endDay = dayKey(end) !== dayKey(start) ? ` le ${weekdayLabel(end)}` : '';
  // « Inscription par catégorie »: before the TM places him, the pilot is only « dispo » on his possible starts.
  const pending =
    mine &&
    state.categoryEntry &&
    (event.departures || []).filter((item: Row) => !item.tbd).length > 1 &&
    !present.some((reg: Registration) => reg.mine && assigned.has(reg.id));
  // Waiting start once the real times are known: its pilots and crews still have to pick one.
  const waiting = departure.tbd && pickableSlots(event, departure).length > 0;
  // How many take part, beside the hour (Nathan 2026-12-23).
  const plural = (value: number, word: string) => `${value} ${word}${value > 1 ? 's' : ''}`,
    count = pilots
      ? [crews.length ? plural(crews.length, 'équipage') : '', plural(pilots, 'pilote')].filter(Boolean).join(' · ')
      : 'Personne';
  const tags = compact
    ? ''
    : `${mine ? `<span class="planning-tag is-mine">${waiting ? 'Horaire à choisir' : pending ? 'Dispo' : 'Ton départ'}</span>` : ''}${live ? '<span class="planning-tag is-live">En cours</span>' : ''}`;
  const head = `<span class="planning-start-head"><strong role="heading" aria-level="3">${waiting ? 'Sans horaire' : esc(timeLabel(departure.time))}</strong>${compact ? (done ? '<span class="planning-start-state">Terminé</span>' : '') : isSolo(event) || departure.tbd ? '' : `<span class="planning-start-end">fin ${esc(timeAt(end))}${esc(endDay)}</span>`}${isSolo(event) ? '' : `<span class="planning-count">${count.replace(/(\d) /g, '$1\u00a0')}</span>`}${tags}</span>`;
  const notice = departure.tbd
    ? `<p class="tbd-notice" role="note">${
        waiting
          ? 'Horaires connus : le responsable de chaque équipage choisit son horaire, un pilote sans équipage choisit le sien.'
          : 'Horaire pas encore connu : inscris-toi et forme ton équipage ici. Quand les horaires seront publiés, chaque équipage choisira son départ.'
      }</p>`
    : '';
  const cards = compact ? '' : `${notice}${startCrews(event, departure, crewAction)}`;
  const label = [
    waiting ? 'Sans horaire' : `Départ ${timeLabel(departure.time)}`,
    crews.length ? plural(crews.length, 'équipage') : '',
    pilots ? plural(pilots, 'pilote') : 'personne'
  ]
    .filter(Boolean)
    .join(', ');
  const toggle = done
    ? `<button type="button" class="planning-toggle" data-action="start-fold" data-departure="${departure.id}" aria-expanded="${Boolean(open)}" aria-label="Voir les équipages : ${esc(label)}">${CHEVRON}</button>`
    : '';
  return `<section class="planning-start race-start${compact ? ' is-compact' : ''}${done ? ' is-done' : ''}${mine ? ' is-mine' : ''}${!pilots ? ' is-empty' : ''}" id="departure-${departure.id}"${tableRow ? ` style="--row:${tableRow}"` : ''} aria-label="${esc(label)}"><div class="race-start-card"><div class="race-start-line">${head}${quick}${toggle}</div>${cards}</div>${body}</section>`;
}

// `body(departure)`: the entry window of a start. `crew(departure)`: what the viewer can do about its crews.
// `actions`: the race's own buttons (link, edit, delete), on the heading line of the planning.
// `cards(departure)`: when it returns something, the start is shown as those cards (an event in rounds: one
// card per round) instead of one start card.
export function renderPlanning(
  event: RaceEvent,
  days: PlanningDay[],
  body: (departure: Departure) => string,
  {
    actions = '',
    quick = (_departure: Departure): string => '',
    crew = (_departure: Departure): CrewAction | null => null,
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
  const times = [
    ...new Set(days.flatMap(day => day.items.map(({departure}: Row) => (departure.tbd ? '' : String(departure.time || '')))))
  ].sort();
  const rowOf = (departure: Departure) => (table ? times.indexOf(departure.tbd ? '' : String(departure.time || '')) + 2 : 0);
  const finished = (day: PlanningDay) => day.items.every(({departure}) => raceFinishAt(departure.startsAt, minutes) <= now);
  // The start just chosen by an action or a link: its day is shown, and it unfolds when it is over.
  const dayOf = (id?: string) => days.find(day => day.items.some((item: Row) => item.departure.id === id));
  const chosen = [state.selectedDepartureId, ...state.registrationOpen].filter(id => id && dayOf(id)) as string[],
    [target] = chosen;
  if (target && (target !== state.planningChosen || !state.planningDay)) {
    state.openDepartures.add(target);
    state.planningDay = state.planningShow = dayOf(target)!.key;
  }
  state.planningChosen = target || null;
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
      return `<section class="planning-day${finished(day) ? ' is-past' : ''}${day === active ? ' is-active' : ''}" data-day="${day.key}" aria-label="${esc(weekdayLong(first))} ${esc(dayMonthLong(first))}">${dayHead ? `<div class="planning-day-head"><span class="planning-day-name" role="heading" aria-level="2"><strong>${esc(weekdayLong(first))}</strong><span>${esc(dayMonthLong(first))}</span></span>${today ? '<span class="planning-today">Aujourd’hui</span>' : `<small>${finished(day) ? 'Terminé' : `${day.items.length} départ${day.items.length > 1 ? 's' : ''} · ${pilots} pilote${pilots > 1 ? 's' : ''}`}</small>`}</div>` : ''}${day.items.map(({departure}: Row) => custom.get(departure.id) || startCard(event, departure, body(departure), {minutes, now, open: state.openDepartures.has(departure.id), quick: quick(departure), crewAction: crew(departure), tableRow: rowOf(departure)})).join('')}</section>`;
    })
    .join('');
  const span = planningSpan(days.length);
  // More than three days: three on screen by default, or five or seven at once (remembered on this browser).
  const spans = days.length > 3 ? [...new Set([...SPANS.filter(count => count < days.length), days.length])] : [];
  const spanChoice = spans.length
    ? `<span class="planning-span" role="group" aria-label="Jours affichés">${spans.map(count => `<button type="button" data-action="planning-span" data-span="${count}" aria-pressed="${count === span}">${count} jours</button>`).join('')}</span>`
    : '';
  const offset = state.planningWindow?.event === event.id ? state.planningWindow.offset : days.indexOf(active);
  return `<section class="departure-planning${table ? ' is-table' : ''}" style="--days:${days.length};--rows:${times.length}" data-span="${span}" data-offset="${offset}" data-event="${event.id}" aria-label="Départs de la course"><div class="planning-heading"${days.length <= 3 && !actions ? ' hidden' : ''}>${spanChoice}${actions ? `<span class="planning-race-actions">${actions}</span>` : ''}<span class="planning-arrows"><button type="button" data-action="planning-scroll" data-step="-1" aria-label="Jour précédent">‹</button><button type="button" data-action="planning-scroll" data-step="1" aria-label="Jour suivant">›</button></span></div>${absence ? `<div class="planning-absence">${absence}</div>` : ''}${days.length > 1 ? `<div class="planning-tabs" role="group" aria-label="Jour de course">${tabs}</div>` : ''}<div class="planning-scroll"><div class="planning-days">${columns}</div></div></section>`;
}

// More pilots without a crew than this: their card takes the whole width, in columns.
const FREE_COLUMN = 4;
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

// The days on screen: as many as chosen, fewer when the window is too narrow for them (a day stays readable). The day of
// a start that has just been chosen (`planningShow`, used once) is among them; the arrows then move freely.
const DAY_MIN = 210;
function planningWindow(planning: any) {
  const days = [...planning.querySelectorAll('.planning-day')],
    width = planning.querySelector('.planning-scroll').clientWidth;
  let span = Math.min(Number(planning.dataset.span) || days.length, days.length);
  while (span > 1 && span * DAY_MIN + (span - 1) * GAP > width) span--;
  let offset = Math.max(0, Math.min(Number(planning.dataset.offset) || 0, days.length - span));
  const show = days.findIndex(day => day.dataset.day === state.planningShow);
  state.planningShow = null;
  if (show >= 0 && (show < offset || show >= offset + span)) offset = Math.min(show, days.length - span);
  return {days, span, offset};
}
// Shows the days of the window, their widths and the arrows. The days share the width equally (Nathan 2026-12-23); only a
// finished day is narrower.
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
          return `minmax(${past ? 170 : DAY_MIN}px,${past && narrowPast ? '.75fr' : '1fr'})`;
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
// "Ton départ" of the race header: shows that start (its day on a phone).
export function goToDeparture(departureId: string) {
  const start = document.getElementById(`departure-${departureId}`);
  if (!start) return;
  const tab = start
    .closest('.departure-planning')
    ?.querySelector(`.planning-tab[data-day="${start.closest('.planning-day')?.dataset.day}"]`);
  if (tab) showPlanningDay(tab);
  state.planningShow = start.closest('.planning-day')?.dataset.day || null;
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
globalThis.document?.addEventListener(
  'click',
  event => {
    if (!event.target?.closest?.('.planning-quick-menu-wrap')) closeQuickMenus();
  },
  true
);
globalThis.document?.addEventListener('keydown', event => {
  if (event.key === 'Escape') closeQuickMenus();
});
globalThis.addEventListener?.('resize', () => syncPlanning());
