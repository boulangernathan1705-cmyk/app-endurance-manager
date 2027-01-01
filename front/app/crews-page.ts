import {communitySwitch} from '../community-switch.ts';
import type {Crew, CrewGroup, CrewStart, Departure, RaceEvent, Registration, Row} from '../types.ts';
import {commitStaticHtml, invalidateStaticHtml} from './static-render.ts';
import {helpContext} from '../context-help.ts';
// « Équipages » (#equipages): the organisers' page (permission « Équipages », Nathan 2026-11-01, redone 2026-12-23).
// One line of races, then the pilots to place on the left and the crews of the start on the right. The organiser takes
// a pilot's card and drops it in a crew, in another one, back in the list, or on « Nouvel équipage » (crews-board.ts).
// This file draws the page, and holds the hours of a pilot and of a crew used by the race page too.
import {pilotName, pilotCars, pilotNote} from './pilot-card.ts';
import {activeGame, app, state, esc, coversHour, can, logo, notifyRender, carLabel, otherGameEndurances, foreignSite} from './core.ts';
import {gameForEvent, gameEnteredLabel, catalogForGame, lmp2Car} from '../../shared/catalog.ts';
import {carModelName} from '../../shared/car-brands.ts';
import {eventHref} from '../event-links.ts';
import {eventMinutes, raceFinishAt} from '../../shared/duration.ts';
import {raceDayGroups, LONG_RACE_HOURS} from '../timeline.ts';
import {waitingCrewEntries, belongsToCommunity} from '../admin-todo.ts';
import {crewColors} from './crew-colors.ts';
import {eventFlag} from './solo.ts';
import {crewReady, groupStarts, pilotKey, rosterAt} from '../crews-overview.ts';
import {callOf, readCalls} from './crew-call.ts';

const DAY = 86400000,
  HORIZON = 14 * DAY,
  // The red number of the tab counts the races of the coming month; the page shows every race that has entries.
  COUNT_HORIZON = 30 * DAY;
// Des heures qui se suivent : de la 2e à la 5e, {start:1,end:5}.
interface HourRange {
  start: number;
  end: number;
}
const SIM_NAME: Record<string, string> = {lmu: 'LMU', iracing: 'iRacing'};
const dateFormat = new Intl.DateTimeFormat('fr-FR', {timeZone: 'Europe/Paris', weekday: 'short', day: 'numeric', month: 'short'});
const clock = new Intl.DateTimeFormat('fr-FR', {timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit'});
export const hour = (at: number) =>
  clock
    .format(at)
    .replace(':', 'h')
    .replace(/h00$/, 'h')
    .replace(/^0(?=\d)/, '');
export const day = (at: number) => dateFormat.format(at).replace(/\./g, '');
// The clock at an hour of the race; hours of race (« 2 h ») while the start time is not known.
const hourAt = (departure: Departure, offset: number) =>
  departure.tbd || departure.hideClock ? `${offset} h` : hour(Number(departure.startsAt) + offset * 3600000);

function otherEndurances() {
  return otherGameEndurances('crews', () => {
    if (state.page === 'crews' && !state.busy && !organiserIsBusy()) renderCrewsPage(state.crewsFocus, {scroll: false});
    document.dispatchEvent(new CustomEvent('endurance:crews-count'));
  });
}

// Entries and crews of this community only (an official race shows those of the viewer's other communities too).
const ourCrew = (crew: Crew) => belongsToCommunity(crew, state.community?.id || '');
const hoursOf = (event: RaceEvent) => Math.max(1, Math.ceil(eventMinutes(event) / 60));
// The end of the race reads as the real finish (start + 30 min + duration), like everywhere else on the site.
const raceOffset = (event: RaceEvent, departure: Departure, index: number) => {
  const minutes = Math.min(eventMinutes(event), index * 60);
  if (departure.tbd || departure.hideClock) return formatMinutes(minutes);
  return hour(
    minutes >= eventMinutes(event) ? raceFinishAt(Number(departure.startsAt), minutes) : Number(departure.startsAt) + minutes * 60000
  );
};
// A pilot entered in several categories shows once, with all of them.
function pilotsAlone(departure: Departure) {
  const byPilot = new Map();
  for (const reg of waitingCrewEntries(departure)) {
    const key = reg.participantId || `reg:${reg.id}`;
    if (!byPilot.has(key)) byPilot.set(key, []);
    byPilot.get(key).push(reg);
  }
  return [...byPilot.values()].map(regs => ({main: regs.find((reg: Registration) => reg.status === 'whole') || regs[0], regs}));
}

// Every start of the next two weeks with pilots or a request, the soonest first.
export function crewStarts(now = Date.now(), horizon = HORIZON, {includeEmpty = false, focus = ''} = {}) {
  const requests = state.crewRequests || [];
  const events = [...state.events.filter(event => !event.archived), ...otherEndurances()].filter(
    event => event.format !== 'solo' && !foreignSite(event)
  );
  const starts = [];
  for (const event of events) {
    const game = gameForEvent(event);
    for (const departure of event.departures || []) {
      const startsAt = Number(departure.startsAt);
      if (!Number.isFinite(startsAt) || startsAt <= now || (startsAt > now + horizon && departure.id !== focus)) continue;
      const asked = requests.filter(item => item.departureId === departure.id);
      const alone = pilotsAlone(departure),
        crews = (departure.crews || []).filter(ourCrew);
      if (!includeEmpty && !alone.length && !crews.length && !asked.length) continue;
      starts.push({event, game, departure, startsAt, alone, crews, requests: asked});
    }
  }
  return starts.sort((a, b) => a.startsAt - b.startsAt);
}
// The pilots nobody has placed yet: a pilot of a request is shown in the crew he asks for, not twice.
export function pilotsToPlace(start: CrewStart) {
  const asked = new Set(start.requests.flatMap((request: Row) => request.registrationIds).map(String));
  return start.alone.filter((pilot: Row) => !pilot.regs.some((reg: Registration) => asked.has(String(reg.id))));
}
// The red number of the « Équipages » tab: pilots to place, and the requests.
export function crewsTodoCount() {
  if (!can('crews') || state.access !== 'member') return 0;
  return crewStarts(Date.now(), COUNT_HORIZON).reduce((sum, start) => sum + pilotsToPlace(start).length + start.requests.length, 0);
}

// The days of a long race (an evening race that ends after midnight stays one block).
const dayGroups = (event: RaceEvent, departure: Departure) =>
  hoursOf(event) > LONG_RACE_HOURS ? raceDayGroups({...departure, startsAt: Number(departure.startsAt)}, hoursOf(event)) : [];
// The first hour of each following day of a race: {index: « dim. »}. The bars leave a gap there, the axis names the day.
function dayStarts(event: RaceEvent, departure: Departure) {
  return Object.fromEntries(
    dayGroups(event, departure)
      .slice(1)
      .map(group => [group.hours[0], group.short])
  );
}
const cellClass = (names: string, isDay: boolean) => {
  const list = [names, isDay ? 'day' : ''].filter(Boolean).join(' ');
  return list ? ` class="${list}"` : '';
};
// The hours of a pilot, one cell per hour of the race (the race page's bar, in small).
export function hoursBar(event: RaceEvent, departure: Departure, reg: Registration) {
  const days = dayStarts(event, departure);
  const cells = Array.from(
    {length: hoursOf(event)},
    (_, index) => `<i${cellClass(coversHour(reg, index) ? 'on' : '', index in days)}></i>`
  ).join('');
  return `<span class="crews-bar" style="--hours:${hoursOf(event)}" role="img" aria-label="${esc(hoursText(event, departure, reg))}">${cells}</span>`;
}
export function hoursText(event: RaceEvent, departure: Departure, reg: Registration) {
  if (reg.status === 'whole') return 'Toute la course';
  return (
    hourRanges(event, departure, index => coversHour(reg, index))
      .map(range => `${range.day}${range.from}–${range.to}`)
      .join(', ') || 'Aucune heure'
  );
}
// Only what the crew must know (Nathan 2026-12-22): « Absent 17h–19h », nothing for a pilot there all along. A pilot
// there for a short while in a long race reads better the other way round: « Présent 20h–22h ».
export function absenceText(event: RaceEvent, departure: Departure, reg: Registration) {
  if (reg.status === 'whole') return '';
  const away = hourRanges(event, departure, index => !coversHour(reg, index)),
    there = hourRanges(event, departure, index => coversHour(reg, index));
  if (!away.length) return '';
  if (!there.length) return 'Absent toute la course';
  const [word, ranges] = there.length < away.length ? ['Présent', there] : ['Absent', away];
  return `${word} ${ranges.map(range => `${range.day}${range.from}–${range.to}`).join(', ')}`;
}
// One pilot entered in several categories: said once, or category by category when his hours differ.
export function pilotAbsence(event: RaceEvent, departure: Departure, regs: Registration[]) {
  const texts = regs.map(reg => absenceText(event, departure, reg));
  return new Set(texts).size < 2
    ? texts[0] || ''
    : regs.flatMap((reg, index) => (texts[index] ? [`${reg.category} : ${texts[index]}`] : [])).join(' · ');
}
// The hours nobody of a crew drives: « Personne 18h–19h », nothing when the race is covered.
export function uncoveredText(event: RaceEvent, departure: Departure, regs: Registration[]) {
  const holes = hourRanges(event, departure, index => !regs.some(reg => coversHour(reg, index)));
  return holes.length ? `Personne ${holes.map(range => `${range.day}${range.from}–${range.to}`).join(', ')}` : '';
}
// The hours that match, in a row: « sam. 16h–20h » (the day is named on a race over several days).
function hourRanges(event: RaceEvent, departure: Departure, keep: (index: number) => boolean) {
  const ranges: HourRange[] = [];
  for (let index = 0; index < hoursOf(event); index++) {
    if (!keep(index)) continue;
    const last = ranges.at(-1);
    if (last && last.end === index) last.end = index + 1;
    else ranges.push({start: index, end: index + 1});
  }
  const groups = dayGroups(event, departure);
  const dayOf = (offset: number) => (groups.length > 1 ? `${groups.find(group => group.hours.includes(offset))?.short || ''} ` : '');
  return ranges.map(range => ({
    day: dayOf(range.start),
    from: raceOffset(event, departure, range.start),
    to: raceOffset(event, departure, range.end)
  }));
}
// The hours nobody of a group drives: « de 19h à 21h30 ».
function gaps(event: RaceEvent, departure: Departure, regs: Registration[]) {
  return hourRanges(event, departure, index => !regs.some(reg => coversHour(reg, index))).map(
    range => `de ${range.day}${range.from} à ${range.to}`
  );
}
// The hours of the race over the bars, one label every few hours on long races.
export function hoursAxis(event: RaceEvent, departure: Departure) {
  const total = hoursOf(event),
    step = Math.ceil(total / 8);
  const days = dayStarts(event, departure);
  // Hours count again from each day's name, and never sit right before it.
  const starts = [0, ...Object.keys(days).map(Number)];
  const label = (index: number) => {
    const from = starts.findLast(start => start <= index),
      next = starts.find(start => start > index);
    return (index - from!) % step === 0 && (next === undefined || next - index >= Math.min(step, 2));
  };
  const cells = Array.from(
    {length: total},
    (_, index) =>
      `<span${cellClass('', index in days)}>${index in days ? `<b>${esc(days[index])}</b>` : label(index) ? esc(hourAt(departure, index)) : ''}</span>`
  ).join('');
  return `<div class="crews-line crews-axis" aria-hidden="true"><span></span><span class="crews-bar" style="--hours:${total}">${cells}</span></div>`;
}
// A crew's hours put together: the hours nobody of it can drive in hatched red (Nathan 2026-11-01).
export function coverage(event: RaceEvent, departure: Departure, regs: Registration[]) {
  const total = hoursOf(event);
  const days = dayStarts(event, departure);
  const cells = Array.from(
    {length: total},
    (_, index) => `<i${cellClass(regs.some((reg: Registration) => coversHour(reg, index)) ? 'on' : 'hole', index in days)}></i>`
  ).join('');
  const holes = gaps(event, departure, regs);
  const text = holes.length ? `⚠ Personne ${holes.join(', ')}` : `✓ ${formatMinutes(eventMinutes(event))} couvertes`;
  return `<div class="crews-line crews-coverage"><span>Couverture</span><span class="crews-bar is-coverage" style="--hours:${total}" role="img" aria-label="${esc(text)}">${cells}</span></div><p class="crews-coverage-text ${holes.length ? 'is-hole' : 'is-ok'}">${esc(text)}</p>`;
}
const formatMinutes = (minutes: number) =>
  minutes % 60 ? `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}` : `${minutes / 60}h`;
const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? 's' : ''}`;

// What the organiser is doing on the page (crews-board.ts writes it): the pilot he touched, and the crew he is
// creating (its category is still to choose), with the pilot dropped there if any.
export const board: {selected: string; choosing: {pilot: string; categories: string[]} | null; naming: string} = {
  selected: '',
  choosing: null,
  naming: ''
};
// A card in the air, a pilot being placed, a name being typed or the crew window: nothing redraws the page under him.
export const organiserIsBusy = () =>
  Boolean(
    board.selected ||
    board.choosing ||
    document.documentElement.matches('.crews-dragging,.crews-saving') ||
    document.activeElement?.matches?.('.crews-page input,.crews-page select') ||
    document.querySelector('.crews-more[open],[data-crew-builder-panel],[data-crews-register-drawer]')
  );

// Entries closed by the simulator, or a crew the organiser may not touch: its cards stay in place.
export const isLocked = (start: CrewStart) => Boolean(start.event.officialScheduleStatus);

// The races of the page: every one to come with an entry, a crew or a request, and the one that was opened.
function raceGroups(focus = ''): CrewGroup[] {
  return groupStarts(crewStarts(Date.now(), Infinity, {includeEmpty: true}) as CrewStart[]).filter(group =>
    group.starts.some(start => start.alone.length || start.crews.length || start.requests.length || start.departure.id === focus)
  );
}
const toDo = (starts: CrewStart[]) => starts.reduce((sum, start) => sum + pilotsToPlace(start).length + start.requests.length, 0);
// The start on screen: the one opened by a link, else the last one shown, else the first with something to do.
export function currentStart(groups = raceGroups(state.crewsFocus)): CrewStart | null {
  const starts = groups.flatMap(group => group.starts);
  return (
    starts.find(start => start.departure.id === state.crewsFocus) ||
    starts.find(start => start.departure.id === state.crewsDeparture) ||
    starts.find(start => toDo([start])) ||
    starts[0] ||
    null
  );
}

// The crew's hours in one bar. With `extra`, the hours a pilot held over it would add.
export function crewBar(event: RaceEvent, departure: Departure, regs: Registration[], extra?: Registration) {
  const days = dayStarts(event, departure);
  const cells = Array.from({length: hoursOf(event)}, (_, index) => {
    const name = regs.some(reg => coversHour(reg, index)) ? 'on' : extra && coversHour(extra, index) ? 'gain' : 'hole';
    return `<i${cellClass(name, index in days)}></i>`;
  }).join('');
  return `<span class="crews-bar is-coverage" style="--hours:${hoursOf(event)}" aria-hidden="true">${cells}</span>`;
}
// What placing this pilot brings to a crew, in a few words.
export function gainText(event: RaceEvent, departure: Departure, regs: Registration[], reg: Registration) {
  if (!regs.length) return 'Premier pilote';
  const texts = (keep: (index: number) => boolean) =>
    hourRanges(event, departure, keep)
      .map(range => `${range.day}${range.from}–${range.to}`)
      .join(', ');
  const free = (index: number) => !regs.some(other => coversHour(other, index));
  const added = texts(index => free(index) && coversHour(reg, index)),
    left = texts(index => free(index) && !coversHour(reg, index));
  return !left ? (added ? 'Toute la course couverte' : 'Pilote en plus') : added ? `Couvre ${added}` : `Reste vide ${left}`;
}
function crewState(start: CrewStart, crew: Crew, regs: Registration[]) {
  if (!regs.length) return ['Aucun pilote', 'is-hole'];
  const holes = uncoveredText(start.event, start.departure, regs);
  if (holes) return [holes, 'is-hole'];
  const sim = start.game === 'iracing' ? 'iRacing' : 'LMU';
  if (crew.gameEntered) return [`✓ ${gameEnteredLabel(start.game)}`, 'is-ok'];
  return crewReady(start.event, start.departure, crew) ? [`À inscrire dans ${sim}`, 'is-warn'] : ['Voiture à choisir', 'is-warn'];
}

const wishedCars = (reg: Registration): string[] => (reg.carAny ? [] : reg.cars?.length ? reg.cars : reg.car ? [reg.car] : []);
// In a crew, the category is known: only the cars he wants, to choose the crew's (Nathan 2026-12-23).
function carWish(reg: Registration) {
  const cars = lmp2Car(reg.category) ? [] : wishedCars(reg);
  return cars.length
    ? `<span class="crews-wish">${cars.map(car => `<span class="crew-car">${carLabel(car, '')}</span>`).join('')}</span>`
    : '';
}

// A pilot's card, the same in the list and in a crew: the list says all his categories.
function pilotCard(start: CrewStart, regs: Registration[], {inCrew = false, still = false} = {}) {
  const main = regs[0],
    key = pilotKey(main),
    absence = pilotAbsence(start.event, start.departure, regs);
  const content = `<span class="crews-card-head">${pilotName(main)}${main.firstRace ? '<span class="crews-first">1re course</span>' : ''}${absence ? `<span class="pilot-absence">${esc(absence)}</span>` : ''}</span>${inCrew ? carWish(main) : `${pilotCars(regs, start.game as 'lmu' | 'iracing')}${pilotNote(regs)}`}`;
  return still
    ? `<div class="crews-card is-still">${content}</div>`
    : `<button type="button" class="crews-card" data-crews-pilot="${esc(key)}" aria-pressed="${board.selected === key}">${content}</button>`;
}

function carChoice(start: CrewStart, crew: Crew, regs: Registration[]) {
  if (lmp2Car(crew.category)) return '';
  const cars = [...new Set([crew.car, ...(catalogForGame(start.game).cars[crew.category] || [])].filter(Boolean))] as string[];
  const wanted = (car: string) => regs.filter(reg => wishedCars(reg).includes(car)).length;
  const options = (list: string[]) =>
    list
      .map(
        car =>
          `<option value="${esc(car)}" ${car === crew.car ? 'selected' : ''}>${esc(car)}${wanted(car) ? ` · voulue par ${wanted(car)}` : ''}</option>`
      )
      .join('');
  const first = cars.filter(wanted).sort((a, b) => wanted(b) - wanted(a)),
    rest = cars.filter(car => !wanted(car));
  return `<select class="crews-car${crew.car ? '' : ' is-todo'}" data-crews-car="${esc(crew.id)}" aria-label="${esc(`Voiture de ${crew.name}`)}"><option value="">Choisir la voiture</option>${first.length ? `<optgroup label="Voulues par les pilotes">${options(first)}</optgroup><optgroup label="Autres">${options(rest)}</optgroup>` : options(rest)}</select>`;
}

// D6 (Nathan 2027-01-01): ready-to-paste Discord summary, with LMU driver names when available.
export function crewDiscordSummary(start: CrewStart, crew: Crew, originUrl = globalThis.location?.origin || ''): string {
  const regs = rosterAt(start.departure, crew);
  const car = crew.car || lmp2Car(crew.category) || 'Voiture à choisir';
  const pilots = regs.length
    ? regs
        .map(reg => {
          const lmu = start.game === 'lmu' ? String((reg as {lmuName?: string}).lmuName || '').trim() : '';
          return lmu && lmu !== reg.name ? `${reg.name} (LMU : ${lmu})` : reg.name;
        })
        .join(', ')
    : 'Aucun pilote';
  const href = eventHref(start.game, start.event.id, {departureId: start.departure.id, view: 'crews'});
  const link = originUrl ? new URL(href, originUrl).href : href;
  return [
    `🏎️ **${crew.name}** · ${crew.category}`,
    `📅 ${start.event.name} · ${startLabel(start)}`,
    `🚗 ${car}`,
    `👥 ${pilots}`,
    `🔗 ${link}`
  ].join('\n');
}

export function crewCard(start: CrewStart, crew: Crew, color: string) {
  const {event, departure, game} = start,
    regs = rosterAt(departure, crew),
    id = esc(crew.id),
    name = esc(crew.name);
  const open = Boolean(crew.canManage) && !isLocked(start);
  const [text, tone] = crewState(start, crew, regs),
    entered = gameEnteredLabel(game),
    looking = open && !departure.tbd && !departure.hideClock && uncoveredText(event, departure, regs) ? callOf(crew.id) : '';
  const call = looking
    ? `<button type="button" class="${looking === 'open' ? 'link-button' : 'secondary-button'} crews-call" data-crews-do="call" data-id="${id}">${looking === 'open' ? 'Recherche en cours' : 'Chercher un pilote'}</button>`
    : '';
  // Two readiness checks (Nathan 2026-12-31): car and game entry (coverage stays in the bar below).
  const carOk = Boolean(crew.car || lmp2Car(crew.category));
  const entryCheck =
    open && (regs.length || crew.gameEntered)
      ? `<button type="button" class="crew-check crew-check-btn ${crew.gameEntered ? 'is-ok' : 'is-warn'}" data-crews-do="entered" data-id="${id}">${crew.gameEntered ? '✓' : '○'} ${esc(entered)}</button>`
      : `<span class="crew-check ${crew.gameEntered ? 'is-ok' : 'is-warn'}">${crew.gameEntered ? '✓' : '○'} ${esc(entered)}</span>`;
  const checks = `<div class="crew-readiness crews-card-checks" aria-label="Préparation de l’équipage"><span class="crew-check ${carOk ? 'is-ok' : 'is-warn'}">${carOk ? '✓' : '○'} Voiture</span>${entryCheck}</div>`;
  // Direct validate button as soon as at least 2 pilots are in the crew (coverage does not gate it).
  const enterBtn =
    open && !crew.gameEntered && regs.length >= 2
      ? `<button type="button" class="secondary-button crews-enter-btn" data-crews-do="entered" data-id="${id}">Marquer « ${esc(entered)} »</button>`
      : '';
  // Another start of the race, for the whole crew.
  const others = open
    ? (event.departures || []).filter(item => item.id !== departure.id && !item.tbd && Number(item.startsAt) > Date.now())
    : [];
  const menu = crew.canManage
    ? `<details class="crews-more"><summary aria-label="Autres actions pour ${name}">⋯</summary><div>
        <button type="button" data-action="edit-crew" data-id="${id}" data-event="${esc(event.id)}" data-game="${game}">Gérer</button>
        <button type="button" data-crews-do="copy-discord" data-id="${id}">Copier pour Discord</button>
        ${regs.length || crew.gameEntered ? `<button type="button" data-crews-do="entered" data-id="${id}">${crew.gameEntered ? 'Retirer' : 'Marquer'} « ${entered} »</button>` : ''}
        ${others.map(item => `<button type="button" data-crews-do="start" data-id="${id}" data-departure="${esc(item.id)}">Passer au ${esc(day(item.startsAt))} · ${esc(hour(item.startsAt))}</button>`).join('')}
        <button type="button" class="is-danger" data-crews-do="delete" data-id="${id}">Supprimer</button></div></details>`
    : '';
  return `<article class="crew-box crews-crew ${color}" ${open ? `data-crews-drop="${id}"` : ''}>
    <div class="crews-crew-head">${logo(crew.category, game, crew.category)}${open ? `<input class="crews-name" data-crews-name="${id}" value="${name}" maxlength="60" aria-label="Nom de l’équipage" autocomplete="off">` : `<strong class="crews-name" translate="no">${name}</strong>`}${menu}</div>
    ${checks}
    ${open ? carChoice(start, crew, regs) : `<span class="crew-car">${carLabel(crew.car || '', 'Voiture à choisir')}</span>`}
    <div class="crews-cards">${regs.map(reg => pilotCard(start, [reg], {inCrew: true, still: !open})).join('') || '<p class="crews-empty">Glisse un pilote ici</p>'}</div>
    <div data-crews-bar>${crewBar(event, departure, regs)}</div>
    <p class="crews-state ${tone}" data-crews-state>${esc(text)}</p>${enterBtn}${call}
  </article>`;
}

// A pilot's request (« Demander un équipage »): the crew as it would be, to create or to refuse.
function requestCard(start: CrewStart, request: Row) {
  const {event, departure, game, alone} = start,
    wanted = new Set(request.registrationIds.map(String));
  const regs = alone.flatMap((pilot: Row) => pilot.regs.filter((reg: Registration) => wanted.has(String(reg.id))));
  const [text, tone] = crewState(start, {...request, registrationIds: request.registrationIds} as unknown as Crew, regs);
  return `<article class="crews-crew crews-request" id="request-${esc(request.id)}">
    <div class="crews-crew-head">${logo(request.category, game, request.category)}<strong class="crews-name" translate="no">${esc(request.name)}</strong></div>
    <p class="crews-asked">Demande de ${esc(request.requester)}${request.car ? ` · ${esc(carModelName(request.car))}` : ''}</p>
    <div class="crews-cards">${regs.map((reg: Registration) => pilotCard(start, [reg], {inCrew: true, still: true})).join('')}</div>
    <div>${crewBar(event, departure, regs)}</div>
    <p class="crews-state ${tone}">${esc(text)}</p>
    <div class="crews-request-actions"><button type="button" class="primary-button" data-crews-do="accept" data-id="${esc(request.id)}" ${isLocked(start) ? 'disabled' : ''}>Créer</button><button type="button" class="secondary-button" data-crews-do="refuse" data-id="${esc(request.id)}">Refuser</button></div>
  </article>`;
}

function newCrewCard(start: CrewStart) {
  if (isLocked(start)) return '';
  if (!board.choosing)
    return '<button type="button" class="crews-new" data-crews-do="new" data-crews-drop="new"><strong>＋ Nouvel équipage</strong><small>ou glisse un pilote ici</small></button>';
  return `<div class="crews-new" role="group" aria-label="Catégorie de l’équipage"><strong>Quelle catégorie ?</strong><div class="crews-categories">${board.choosing.categories.map(category => `<button type="button" class="secondary-button" data-crews-do="category" data-category="${esc(category)}">${logo(category, start.game)}<span>${esc(category)}</span></button>`).join('')}</div><button type="button" class="link-button" data-crews-do="cancel">Annuler</button></div>`;
}

// Without a mouse: the pilot is touched, then his crew is chosen here.
export const crewRegs = (start: CrewStart, crew: Crew) => rosterAt(start.departure, crew);
export const crewOf = (start: CrewStart, key: string) => start.crews.find(crew => crewRegs(start, crew).some(reg => pilotKey(reg) === key));
// The pilot's entries on this start: all his categories, or the one of his crew.
export function pilotRegs(start: CrewStart, key: string): Registration[] {
  const crew = crewOf(start, key);
  if (crew) return crewRegs(start, crew).filter(reg => pilotKey(reg) === key);
  return start.alone.find((pilot: Row) => pilotKey(pilot.main) === key)?.regs || [];
}
export const isTarget = (start: CrewStart, crew: Crew, regs: Registration[]) =>
  Boolean(crew.canManage) && !isLocked(start) && regs.some(reg => reg.category === crew.category);
function placeBar(start: CrewStart | null) {
  const regs = start && board.selected ? pilotRegs(start, board.selected) : [];
  if (!start || !regs.length) return '<div class="crews-place" hidden></div>';
  const from = crewOf(start, board.selected),
    targets = start.crews.filter(crew => crew !== from && isTarget(start, crew, regs));
  return `<div class="crews-place" role="region" aria-label="Placer le pilote"><strong>Placer ${esc(regs[0].name)}</strong><div class="crews-place-list">${targets
    .map(
      crew =>
        `<button type="button" class="secondary-button" data-crews-to="${esc(crew.id)}"><span translate="no">${esc(crew.name)}</span><small>${esc(
          gainText(
            start.event,
            start.departure,
            crewRegs(start, crew),
            regs.find(reg => reg.category === crew.category)!
          )
        )}</small></button>`
    )
    .join(
      ''
    )}<button type="button" class="secondary-button" data-crews-to="new">＋ Nouvel équipage</button>${from ? '<button type="button" class="secondary-button" data-crews-to="pool">Retirer</button>' : ''}</div><button type="button" class="link-button" data-crews-to="">Annuler</button></div>`;
}

const waitingText = (starts: CrewStart[]) => {
  const pilots = starts.reduce((sum, start) => sum + pilotsToPlace(start).length, 0),
    requests = starts.reduce((sum, start) => sum + start.requests.length, 0);
  const placed = starts.some(start => start.crews.length);
  return [
    pilots ? `<em class="is-hole">${pilots} à placer</em>` : requests || !placed ? '' : '<em class="is-ok">Tous placés</em>',
    requests ? `<em>${plural(requests, 'demande')}</em>` : ''
  ].filter(Boolean);
};
const dateOf = (start: CrewStart) => (start.departure.tbd ? 'Date à confirmer' : day(start.startsAt));
const startLabel = (start: CrewStart) =>
  start.departure.tbd
    ? 'Horaire à définir'
    : `${day(start.startsAt)} · ${start.departure.hideClock ? 'horaire à définir' : hour(start.startsAt)}`;

// D8 (Nathan 2027-01-01): manageable unentered crews with at least 2 pilots, ready to copy into the simulator.
export const crewsToRegister = (start: CrewStart): Crew[] =>
  isLocked(start)
    ? []
    : start.crews.filter(crew => Boolean(crew.canManage) && !crew.gameEntered && rosterAt(start.departure, crew).length >= 2);

export function renderCrewsPage(focus = state.crewsFocus || '', {scroll = true} = {}) {
  if (state.access !== 'member' || !can('crews')) {
    state.page = 'home';
    return false;
  }
  state.page = 'crews';
  void readCalls(() => state.page === 'crews' && !organiserIsBusy() && renderCrewsPage(state.crewsFocus, {scroll: false}));
  state.currentEventId = null;
  state.crewsFocus = focus;
  const groups = raceGroups(focus),
    start = currentStart(groups),
    group = groups.find(item => start && item.starts.includes(start));
  if (start?.departure.id !== state.crewsDeparture) {
    board.selected = '';
    board.choosing = null;
  }
  state.crewsDeparture = start?.departure.id || '';
  if (scroll || state.busy) invalidateStaticHtml(app);
  const pool = start ? pilotsToPlace(start) : [],
    colors = start ? crewColors(start.event) : () => '';
  const pendingToRegister = start ? crewsToRegister(start) : [];
  const registerBtn = pendingToRegister.length
    ? `<button type="button" class="secondary-button crews-register-btn" data-crews-do="register-drawer">Inscrire dans ${start!.game === 'iracing' ? 'iRacing' : 'LMU'} (${pendingToRegister.length})</button>`
    : '';
  const kept = app.querySelector('.crews-pool')?.scrollTop || 0;
  const races = groups
    .map(item => {
      const first = item.starts.find(entry => toDo([entry])) || item.starts[0];
      return `<button type="button" class="crews-race" data-crews-start="${esc(first.departure.id)}" data-sim-color="${item.game}" aria-pressed="${item === group}"><strong><i title="${SIM_NAME[item.game] || ''}"></i>${eventFlag(item.event)}${esc(item.event.name)}</strong><small>${[esc(dateOf(item.starts[0])), ...waitingText(item.starts)].join(' · ')}</small></button>`;
    })
    .join('');
  const starts =
    group && group.starts.length > 1
      ? group.starts
          .map(
            item =>
              `<button type="button" class="event-filter-button" data-crews-start="${esc(item.departure.id)}" aria-pressed="${item === start}">${[esc(startLabel(item)), ...waitingText([item])].join(' · ')}</button>`
          )
          .join('')
      : '';
  commitStaticHtml(
    app,
    `<div class="crews-page" data-crews-page>
    <div class="crews-head"><h1 class="page-title">ÉQUIPAGES</h1>${helpContext('crews')}<span class="crews-head-actions">${registerBtn}${start ? `<a class="link-button" href="${esc(eventHref(start.game, start.event.id, {departureId: start.departure.id, view: 'crews'}))}">Voir la course →</a>` : ''}</span></div>
    ${communitySwitch(state.communities, 'manageCrews', `/${activeGame}/#equipages`)}
    <div class="crews-races" role="group" aria-label="Courses">${races}</div>
    <div class="crews-starts" role="group" aria-label="Départs" ${starts ? '' : 'hidden'}>${starts}</div>
    <div class="crews-board">${
      start
        ? `<section class="crews-pool" data-crews-drop="pool"><h2>À placer <span>${pool.length}</span></h2><div class="crews-cards">${pool.map((pilot: Row) => pilotCard(start, pilot.regs, {still: isLocked(start)})).join('') || `<p class="crews-empty">${start.crews.length || start.requests.length ? 'Tout le monde a un équipage' : 'Aucun inscrit'}</p>`}</div></section>
      <section class="crews-teams" aria-label="Équipages">${isLocked(start) ? '<p class="crews-locked">Les inscriptions sont suspendues par iRacing pour cette course.</p>' : ''}${start.requests.map((request: Row) => requestCard(start, request)).join('')}${start.crews.map(crew => crewCard(start, crew, colors(crew))).join('')}${newCrewCard(start)}</section>`
        : '<p class="crews-empty">Aucune endurance à venir avec des inscrits.</p>'
    }</div>
    ${placeBar(start)}
    <div id="crew-builder-root"></div>
  </div>`,
    JSON.stringify([state.access, state.user?.id, state.community?.id, state.permissions, state.manager]),
    {regions: '.crews-races,.crews-starts,.crews-pool,.crews-crew,.crews-new,.crews-place'}
  );
  const list = app.querySelector('.crews-pool');
  if (list && kept) list.scrollTop = kept;
  // A crew just created: its name is ready to be typed.
  const name = board.naming ? app.querySelector(`[data-crews-name="${CSS.escape(board.naming)}"]`) : null;
  if (name) {
    board.naming = '';
    name.focus({preventScroll: true});
    name.select();
    name.scrollIntoView({block: 'nearest'});
  }
  notifyRender();
  return true;
}
