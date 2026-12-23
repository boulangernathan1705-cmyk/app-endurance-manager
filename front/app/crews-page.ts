import type {Crew, CrewGroup, CrewStart, CrewStats, Departure, RaceEvent, Registration, Row} from '../types.ts';
import {renderCrewWorkshop} from './crew-workshop.ts';
import {commitStaticHtml, invalidateStaticHtml} from './static-render.ts';
// « Équipages » (#equipages): the organisers' page (permission « Équipages », Nathan 2026-11-01). Every endurance of
// the next two weeks, LMU and iRacing together (a simulator filter kept in the browser), one card per start: its
// crews on one side, its pilots without a crew on the other, each with the bar of their hours. The organiser ticks
// pilots and creates a crew (the usual crew window, filled in), puts a pilot in an open crew (« Ajouter à… »), or
// checks a pilot's request (« Demander un équipage ») before creating it. Pilots only see their race pages.
import {pilotName, pilotCars, pilotNote} from './pilot-card.ts';
import {
  app,
  state,
  esc,
  button,
  api,
  coversHour,
  can,
  logo,
  notifyRender,
  showError,
  communityTag,
  carLabel,
  otherGameEndurances,
  invalidateOtherEndurances,
  foreignSite
} from './core.ts';
import {gameForEvent, gameEnteredLabel} from '../../shared/catalog.ts';
import {eventHref} from '../event-links.ts';
import {eventMinutes, raceFinishAt} from '../../shared/duration.ts';
import {raceDayGroups, LONG_RACE_HOURS} from '../timeline.ts';
import {waitingCrewEntries, belongsToCommunity} from '../admin-todo.ts';
import {scrollBehavior} from '../motion.ts';
import {
  crewReady,
  startStats,
  groupStarts,
  overviewStats,
  groupMatches,
  compareAvailability,
  compositionPreview,
  crewSuggestions,
  remainingAvailability,
  concurrentEntries,
  departureCoverage,
  proposeComposition,
  rosterAt,
  movePreview
} from '../crews-overview.ts';

const DAY = 86400000,
  HORIZON = 14 * DAY;
// Use only the data from the currently authorised render for previews.
let renderedStarts = new Map();
// Des heures qui se suivent : de la 2e à la 5e, {start:1,end:5}.
interface HourRange {
  start: number;
  end: number;
}
const PERIOD_KEY = 'em-crews-period',
  PERIODS = ['14', '30', '60', 'all'];
function chosenPeriod() {
  try {
    const v = localStorage.getItem(PERIOD_KEY);
    if (v && PERIODS.includes(v)) return v;
  } catch {}
  return '30';
}
function savePeriod(value: string) {
  if (PERIODS.includes(value))
    try {
      localStorage.setItem(PERIOD_KEY, value);
    } catch {}
}
const periodHorizon = () => (chosenPeriod() === 'all' ? Infinity : Number(chosenPeriod()) * DAY);
const SIM_NAME: Record<string, string> = {lmu: 'LMU', iracing: 'iRacing'};
const SIMS_KEY = 'em-crews-sims',
  CATS_KEY = 'em-crews-categories';
const dateFormat = new Intl.DateTimeFormat('fr-FR', {timeZone: 'Europe/Paris', weekday: 'short', day: 'numeric', month: 'short'});
const clock = new Intl.DateTimeFormat('fr-FR', {timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit'});
const dayOf = new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit'});
const endDay = new Intl.DateTimeFormat('fr-FR', {timeZone: 'Europe/Paris', weekday: 'short'});
const hour = (at: number) =>
  clock
    .format(at)
    .replace(':', 'h')
    .replace(/h00$/, 'h')
    .replace(/^0(?=\d)/, '');
const day = (at: number) => dateFormat.format(at).replace(/\./g, '');
// The clock at an hour of the race; hours of race (« 2 h ») while the start time is not known.
const hourAt = (departure: Departure, offset: number) =>
  departure.tbd || departure.hideClock ? `${offset} h` : hour(Number(departure.startsAt) + offset * 3600000);

function otherEndurances() {
  return otherGameEndurances('crews', () => {
    if (state.page === 'crews' && !state.busy && !app.querySelector('[data-crews-pick]:checked,[data-crew-builder-panel]')) {
      renderCrewsPage(state.crewsFocus, {scroll: false});
    }
    document.dispatchEvent(new CustomEvent('endurance:crews-count'));
  });
}

// Simulators shown, kept in the browser (« si on veut toujours voir qu'une simu »).
function chosenSims() {
  try {
    const saved = JSON.parse(localStorage.getItem(SIMS_KEY) || 'null');
    if (Array.isArray(saved) && saved.length) return saved.filter(sim => SIM_NAME[sim]);
  } catch {}
  return ['lmu', 'iracing'];
}
function toggleSim(sim: string) {
  const sims = new Set(chosenSims());
  sims.has(sim) ? sims.delete(sim) : sims.add(sim);
  // Never none: unticking the last one shows both again.
  try {
    localStorage.setItem(SIMS_KEY, JSON.stringify(sims.size ? [...sims] : ['lmu', 'iracing']));
  } catch {}
}

// Categories shown (none chosen = all), kept in the browser like the simulators.
function chosenCategories() {
  try {
    const saved = JSON.parse(localStorage.getItem(CATS_KEY) || 'null');
    if (Array.isArray(saved)) return saved.filter(item => typeof item === 'string');
  } catch {}
  return [];
}
function toggleCategory(category: string) {
  const chosen = new Set(chosenCategories());
  if (!category) chosen.clear();
  else chosen.has(category) ? chosen.delete(category) : chosen.add(category);
  try {
    localStorage.setItem(CATS_KEY, JSON.stringify([...chosen]));
  } catch {}
}
// A start seen through the category filter: its crews, pilots and requests of those categories only.
function inCategories(start: CrewStart, categories: string[]) {
  if (!categories.length) return start;
  const keep = new Set(categories);
  const alone = start.alone
    .map((pilot: Row) => {
      const regs = pilot.regs.filter((reg: Registration) => keep.has(reg.category));
      return {regs, main: regs.find((reg: Registration) => reg.status === 'whole') || regs[0]};
    })
    .filter((pilot: Row) => pilot.regs.length);
  return {
    ...start,
    alone,
    crews: start.crews.filter((crew: Crew) => keep.has(crew.category)),
    requests: start.requests.filter((item: Row) => keep.has(item.category))
  };
}

// Entries and crews of this community only (an official race shows those of the viewer's other communities too).
const ours = (reg: Registration) => !reg.foreign && reg.status !== 'unavailable';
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
// The red number of the « Équipages » tab: pilots waiting for a crew, and the requests.
export function crewsTodoCount() {
  if (!can('crews') || state.access !== 'member') return 0;
  return crewStarts(Date.now(), periodHorizon()).reduce((sum, start) => sum + start.alone.length + start.requests.length, 0);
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
// Name of a pilot on a line of hours, after his community's mark on an official race (same on every page).
export const pilotLabel = (reg: Registration) => `${communityTag(reg)}${esc(reg.name)}`;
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
// Where a start stands, in one line: placed pilots (green), pilots in a request (yellow), the rest.
function gauge(start: CrewStart) {
  const {departure, alone, crews, requests} = start;
  const inCrew = new Set();
  for (const crew of crews)
    for (const id of crew.registrationIds || []) {
      const reg = (departure.availability || []).find((item: Row) => String(item.id) === String(id));
      if (reg && ours(reg)) inCrew.add(reg.participantId || `reg:${reg.id}`);
    }
  const asked = new Set(requests.flatMap((item: Row) => item.registrationIds).map(String));
  const waiting = alone.filter((pilot: Row) => pilot.regs.some((reg: Registration) => asked.has(String(reg.id)))).length;
  const placed = inCrew.size,
    total = placed + alone.length;
  const pct = (value: number) => (total ? Math.round((value * 100) / total) : 0);
  const entered = crews.filter((crew: Crew) => crew.gameEntered).length;
  const parts = [
    `<strong>${placed} / ${total}</strong> pilotes placés`,
    crews.length
      ? `<strong>${crews.length}</strong> ${crews.length > 1 ? 'équipages' : 'équipage'}${entered ? `, dont ${entered} ${entered > 1 ? 'inscrits' : 'inscrit'} dans ${SIM_NAME[start.game]}` : ''}`
      : 'aucun équipage',
    requests.length
      ? `<span class="is-ask"><strong>${requests.length}</strong> ${requests.length > 1 ? 'demandes' : 'demande'}</span>`
      : '',
    alone.length
      ? `<span class="is-alert"><strong>${alone.length}</strong> sans équipage</span>`
      : '<span class="is-ok">✓ Tout le monde a un équipage</span>'
  ].filter(Boolean);
  return `<div class="crews-gauge"><span class="crews-gauge-bar" role="img" aria-label="${placed} pilotes placés sur ${total}"><i style="width:${pct(placed)}%"></i><u style="width:${pct(waiting)}%"></u></span><span class="crews-gauge-text">${parts.join('<span class="crews-dot" aria-hidden="true">·</span>')}</span></div>`;
}
const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? 's' : ''}`;

function crewCard(start: CrewStart, crew: Crew) {
  const {event, game, departure} = start;
  const regs = (crew.registrationIds || [])
    .map((id: string) => (departure.availability || []).find((reg: Registration) => String(reg.id) === String(id)))
    .filter(reg => reg !== undefined);
  // « Inscrit dans LMU » (Nathan 2026-12-22): the manager says it in one click, and can take it back in « ⋯ ».
  const entered = gameEnteredLabel(game),
    enteredData = `data-action="crews-entered" data-id="${esc(crew.id)}" data-version="${esc(crew.version)}" data-entered="${crew.gameEntered ? '1' : '0'}"`;
  const status = crew.gameEntered
    ? `<span class="crews-chip is-ok">✓ ${entered}</span>`
    : crew.canManage && regs.length
      ? `<button type="button" class="link-button crews-manage" ${enteredData} aria-label="${esc(`Marquer ${crew.name} : ${entered}`)}">Marquer « ${entered} »</button>`
      : '';
  const manage = crew.canManage
    ? `<button type="button" class="link-button crews-manage" data-action="edit-crew" data-id="${esc(crew.id)}" data-event="${esc(event.id)}" data-game="${game}" aria-label="Gérer l’équipage ${esc(crew.name)}">Gérer</button><details class="crews-more"><summary aria-label="Autres actions pour ${esc(crew.name)}">⋯</summary>${crew.gameEntered ? `<button type="button" class="link-button crews-manage" ${enteredData}>Retirer « ${entered} »</button>` : ''}<button type="button" class="danger-link crews-manage" data-action="crews-delete" data-id="${esc(crew.id)}" data-version="${esc(crew.version)}" data-name="${esc(crew.name)}" aria-label="Supprimer l’équipage ${esc(crew.name)}">Supprimer</button></details>`
    : '';
  // A complete crew that covers the race is done: on a phone it keeps its names and « Couverture », without the bars.
  const done = crewReady(event, departure, crew);
  const readiness = `<span class="crews-chip ${done ? 'is-ok' : 'is-warn'}">${done ? 'Prêt' : 'À compléter'}</span>`;
  const preview = compositionPreview(event, regs);
  const reasons = [
    !regs.length ? 'Aucun pilote' : null,
    !crew.car ? 'Voiture à choisir' : null,
    preview.missing ? formatMinutes(preview.missing) + ' non couvertes' : null
  ].filter(Boolean);
  const moveTargets =
    crew.canManage && !event.officialScheduleStatus
      ? (event.departures || []).filter((d: Row) => d.id !== departure.id && !d.tbd && Number(d.startsAt) > Date.now())
      : [];
  const move = moveTargets.length
    ? `<label class="crews-add"><span class="sr-only">Changer le départ de ${esc(crew.name)}</span><select data-crews-move data-id="${esc(crew.id)}" data-version="${esc(crew.version)}"><option value="">Changer de départ…</option>${moveTargets.map((d: Row) => `<option value="${esc(d.id)}">${esc(day(d.startsAt))} · ${esc(hour(d.startsAt))}</option>`).join('')}</select></label>`
    : '';
  const transferEnabled = typeof crew.selfJoinAllowed === 'boolean' && crew.canManage && !event.officialScheduleStatus;
  const targets = start.crews.filter((target: any) => target.id !== crew.id && target.canManage && target.category === crew.category);
  const transfer = (reg: Registration) =>
    transferEnabled
      ? `<label class="crews-add crews-roster-action"><span class="crews-roster-name"> ${esc(reg.name)}</span><select aria-label="Affectation de ${esc(reg.name)}" data-crews-transfer data-source="${esc(crew.id)}" data-version="${crew.version}" data-registration="${esc(reg.id)}"><option value="">Actions pilote…</option><option value="remove">Retirer de l’équipage</option>${targets.map((target: any) => `<option value="${esc(target.id)}|${target.version}">Transférer vers ${esc(target.name)}</option>`).join('')}</select></label>`
      : '';
  return `<article class="crews-crew${done ? ' is-done' : ''}" ${crew.canManage && !event.officialScheduleStatus && (!crew.gameEntered || transferEnabled) ? `data-crews-drop="${esc(crew.id)}"` : ''}>
    <div class="crews-crew-head">${communityTag(crew)}<span class="crews-cat">${logo(crew.category, game)}</span><strong>${esc(crew.name)}</strong><small>${carLabel(crew.car, 'Voiture à choisir')}</small>${status}${readiness}${manage}</div>
    ${done ? `<p class="crews-names">${esc(regs.map((reg: Registration) => reg.name).join(' · '))}</p>` : ''}
    ${reasons.length ? `<p class="crews-work-note">${esc(reasons.join(' · '))}</p>` : ''}
    ${regs.length ? `<p class="crews-roster-summary">${esc(regs.map((reg: Registration) => reg.name).join(' · '))}</p><details class="crews-roster-details"><summary>Disponibilités des pilotes</summary>${hoursAxis(event, departure)}${regs.map((reg: Registration) => `<div class="crews-line"><span>${crew.community ? esc(reg.name) : pilotLabel(reg)}</span>${hoursBar(event, departure, reg)}</div>`).join('')}</details>${coverage(event, departure, regs)}<details class="crews-risk"><summary>${esc(formatMinutes(preview.fragile))} avec un seul pilote</summary>${slotMarkup(preview, departure, event)}<p class="crews-empty">Disponibilités déclarées, pas un plan de relais.</p></details>` : '<p class="crews-empty">Aucun pilote</p>'}
  ${move || transferEnabled ? `<details class="crews-secondary-actions"><summary>Autres actions</summary>${move}${regs.map(transfer).join('')}</details>` : ''}
  </article>`;
}
function pilotCard(start: CrewStart, {main, regs}: Row) {
  const {event, departure, crews} = start;
  const categories = regs.map((reg: Registration) => reg.category),
    absence = pilotAbsence(event, departure, regs);
  // « Ajouter à… »: the open crews of one of his categories.
  const open = event.officialScheduleStatus
    ? []
    : crews.filter(
        (crew: Crew) =>
          (!crew.gameEntered || typeof crew.selfJoinAllowed === 'boolean') && crew.canManage && categories.includes(crew.category)
      );
  const add = open.length
    ? `<label class="crews-add"><span class="sr-only">Ajouter ${esc(main.name)} à un équipage</span><select data-crews-add>${[
        '<option value="">Ajouter à…</option>',
        ...open.map((crew: Crew) => {
          const reg = regs.find((item: Row) => item.category === crew.category);
          return `<option value="${esc(crew.id)}|${esc(reg.id)}|${crew.version}">${esc(crew.name)} · ${esc(crew.category)}</option>`;
        })
      ].join('')}</select></label>`
    : '';
  return `<div class="crews-pilot" ${open.length ? 'draggable="true" data-crews-drag' : ''}>
    <label class="crews-pick"><input type="checkbox" ${event.officialScheduleStatus ? 'disabled' : ''} data-crews-pick value="${esc(regs.map((reg: Registration) => reg.id).join(','))}" data-category="${esc(main.category)}" data-categories="${esc(JSON.stringify(categories))}" data-crews-options="${esc(JSON.stringify(regs.map((reg: Registration) => ({id: reg.id, participantId: reg.participantId, category: reg.category, status: reg.status, carAny: reg.carAny, cars: reg.cars, car: reg.car, name: reg.name, preferredPilot: reg.preferredPilot, community: reg.community}))))}">${pilotName(main)}</label>
    ${add}
    ${absence ? `<span class="pilot-absence">${esc(absence)}</span>` : ''}
    <div class="crews-pilot-cars">${pilotCars(regs, start.game as 'lmu' | 'iracing')}</div>
    ${hoursBar(event, departure, main)}
    ${pilotNote(regs)}
  </div>`;
}
// A pilot's request, to check before creating it: its crew, its pilots' hours, the hours nobody drives and the
// pilots of the start who would stay alone (Nathan: « qu'on puisse vérifier que personne n'est oublié »).
function requestRecap(start: CrewStart, request: Row) {
  const {event, game, departure, alone} = start;
  const regs = request.registrationIds
    .map((id: string) => (departure.availability || []).find((reg: Registration) => String(reg.id) === String(id)))
    .filter(Boolean);
  const holes = gaps(event, departure, regs);
  const left = alone.filter((pilot: Row) => !pilot.regs.some((reg: Registration) => request.registrationIds.includes(reg.id)));
  const notes = [
    holes.length ? `Personne ${holes.join(', ')}.` : '',
    left.length
      ? `${left.map((pilot: Row) => `${pilot.main.name} (${pilot.regs.map((reg: Registration) => reg.category).join(', ')})`).join(', ')} ${left.length > 1 ? 'restent' : 'reste'} sans équipage sur ce départ.`
      : ''
  ].filter(Boolean);
  const preset = `data-crew-builder-open data-event="${esc(event.id)}" data-game="${game}" data-departure="${esc(departure.id)}" data-registrations="${esc(request.registrationIds.join(','))}" data-name="${esc(request.name)}" data-category="${esc(request.category)}" data-car="${esc(request.car)}" data-request="${esc(request.id)}"`;
  return `<section class="crews-request" id="request-${esc(request.id)}">
    <h4>Demande de ${esc(request.requester)} · ${esc(ago(request.createdAt))}</h4>
    <dl><div><dt>Équipage</dt><dd>${esc(request.name)}</dd></div><div><dt>Catégorie</dt><dd>${esc(request.category)}</dd></div><div><dt>Voiture</dt><dd>${esc(request.car || 'À choisir')}</dd></div><div><dt>Pilotes</dt><dd>${esc(regs.map((reg: Registration) => reg.name).join(', '))}</dd></div></dl>
    ${regs.map((reg: Registration) => `<div class="crews-line"><span>${pilotLabel(reg)}</span>${hoursBar(event, departure, reg)}</div>`).join('')}
    ${notes.length ? `<p class="crews-note">⚠ ${esc(notes.join(' '))}</p>` : ''}
    <div class="crews-actions"><button type="button" class="primary-button" ${preset} data-step="3">Créer cet équipage</button><button type="button" class="secondary-button" ${preset} data-step="1">Modifier</button>${button('crew-request-refuse', 'Refuser', `data-id="${esc(request.id)}" data-name="${esc(request.requester)}"`, 'link-button crews-refuse')}</div>
  </section>`;
}
function ago(seconds: number) {
  const minutes = Math.max(0, Math.round((Date.now() / 1000 - Number(seconds)) / 60));
  if (minutes < 1) return 'à l’instant';
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `il y a ${hours} h` : `il y a ${Math.round(hours / 24)} j`;
}
function when(start: CrewStart) {
  const {departure, event, startsAt} = start;
  if (departure.hideClock) return `${day(startsAt)} · horaire à définir`;
  const end = raceFinishAt(startsAt, eventMinutes(event));
  return `${day(startsAt)} · ${hour(startsAt)} → ${dayOf.format(end) !== dayOf.format(startsAt) ? `${endDay.format(end).replace('.', '')} ` : ''}${hour(end)}`;
}
function startCard(start: CrewStart, focus: string) {
  const {event, game, departure, alone, crews, requests} = start;
  const stats = startStats(start),
    todo = stats.pilots + stats.requests + stats.incomplete;
  const open = `<a class="link-button" href="${esc(eventHref(game, event.id, {departureId: departure.id, view: 'crews'}))}">Ouvrir ce départ →</a>`;
  const pick = event.officialScheduleStatus
    ? ''
    : `<button type="button" class="primary-button crews-create" data-crews-create data-crew-builder-open data-event="${esc(event.id)}" data-game="${game}" data-departure="${esc(departure.id)}">Créer un équipage</button>`;
  return `<details class="crews-start is-${game}${focus === departure.id ? ' is-focus' : ''}" id="crews-${esc(departure.id)}" open>
    <summary><strong class="crews-when">${esc(when(start))}</strong>${gauge(start)}<span class="crews-start-readiness">${stats.incomplete ? esc(plural(stats.incomplete, 'équipage') + ' à compléter') : ''}${stats.ready ? ` · ${esc(plural(stats.ready, 'équipage') + ' prêt' + (stats.ready > 1 ? 's' : ''))}` : ''}</span></summary>
    <div class="crews-work-toolbar">${pick}${open}</div>
    <div class="crews-work-tabs" role="group" aria-label="Atelier de composition"><button type="button" data-crews-tab="pilots" aria-pressed="false">Pilotes · ${alone.length}</button><button type="button" data-crews-tab="teams" aria-pressed="false">Équipages · ${crews.length}</button>${requests.length ? `<button type="button" data-crews-tab="requests" aria-pressed="false">Demandes · ${requests.length}</button>` : ''}</div>
    <div class="crews-cols" data-crews-mobile-view="${crews.length ? 'teams' : 'pilots'}">
      <section><h3>Sans équipage · ${alone.length}</h3>${pick && alone.length > 1 ? '<button type="button" class="secondary-button crews-propose" data-crews-propose>Proposer une composition</button><div data-crews-proposals hidden></div>' : ''}${alone.map((pilot: Row) => pilotCard(start, pilot)).join('') || '<p class="crews-empty">Personne.</p>'}
        ${pick ? `<div class="crews-draft-preview" data-crews-preview data-minutes="${eventMinutes(event)}" hidden></div>` : ''}</section>
      <section><h3>Équipages · ${crews.length}</h3>${crews.length ? crews.map((crew: Crew) => crewCard(start, crew)).join('') : '<p class="crews-empty">Aucun équipage pour l’instant.</p>'}</section>
    </div>
    <section class="crews-departure-requests" data-crews-requests>${requests.map((request: Row) => requestRecap(start, request)).join('')}</section>
    ${pick ? `<div class="crews-mobile-actions" data-crews-mobile-actions hidden><span data-crews-mobile-summary></span><button type="button" class="primary-button" data-crews-mobile-create>Créer</button><button type="button" data-crews-clear>Effacer</button></div>` : ''}
  </details>`;
}

const formatMinutes = (minutes: number) =>
  minutes % 60 ? `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}` : `${minutes / 60}h`;
function compareTable(group: Row, category: string) {
  const result = compareAvailability(
    group.event,
    group.starts.map((start: CrewStart) => start.departure),
    category
  );
  if (!result.rows.length) return '<p class="crews-empty">Aucune disponibilité renseignée dans cette catégorie.</p>';
  const labels: Record<string, string> = {
    whole: 'Course entière',
    partial: 'Disponibilité partielle',
    unavailable: 'Indisponible',
    unknown: 'Non renseigné'
  };
  const chunks = [];
  const coverageByStart = departureCoverage(group.event, result.starts, category);
  for (let offset = 0; offset < result.starts.length; offset += 3) {
    const starts = result.starts.slice(offset, offset + 3);
    chunks.push(
      `<table class="crews-compare-table"><caption class="sr-only">Disponibilités – ${esc(category)}</caption><thead><tr><th scope="col">Pilotes</th>${starts.map(dep => `<th scope="col">${esc(day(dep.startsAt))}<br>${esc(hour(dep.startsAt))}</th>`).join('')}</tr></thead><tbody>${result.rows
        .map(
          row =>
            `<tr><th scope="row">${esc(row.name)}</th>${row.cells
              .slice(offset, offset + 3)
              .map(
                cell =>
                  `<td><span class="crews-compare-cell is-${cell.kind}" title="${labels[cell.kind]}" aria-label="${labels[cell.kind]}${cell.kind === 'unknown' ? '' : ', ' + formatMinutes(cell.minutes)}">${cell.kind === 'unknown' ? '—' : formatMinutes(cell.minutes)}</span></td>`
              )
              .join('')}</tr>`
        )
        .join('')}</tbody><tfoot><tr><th scope="row">Disponibles</th>${result.totals
        .slice(offset, offset + 3)
        .map(total => `<td>${total.pilots}</td>`)
        .join('')}</tr><tr><th scope="row">Total heures</th>${result.totals
        .slice(offset, offset + 3)
        .map(total => `<td>${formatMinutes(total.minutes)}</td>`)
        .join('')}</tr><tr><th scope="row">Sans pilote libre</th>${coverageByStart
        .slice(offset, offset + 3)
        .map(item => `<td>${esc(formatMinutes(item.available.missing))}</td>`)
        .join('')}</tr><tr><th scope="row">Un seul pilote libre</th>${coverageByStart
        .slice(offset, offset + 3)
        .map(item => `<td>${esc(formatMinutes(item.available.fragile))}</td>`)
        .join('')}</tr></tfoot></table>`
    );
  }
  return (
    chunks.join('') +
    '<p class="crews-compare-legend"><span>Entière</span><span>Partielle</span><span>Indisponible (0h)</span><span>Non renseigné (—)</span></p><p class="crews-empty">Le total d’heures ne garantit pas la couverture de la course. Les deux dernières lignes concernent uniquement les pilotes libres, pas un équipage constitué.</p>'
  );
}
function comparison(group: Row) {
  const timed = group.starts.filter((start: CrewStart) => !start.departure.tbd && !start.departure.hideClock);
  if (timed.length < 2) return '';
  const categories = group.event.categories || [];
  if (!categories.length) return '';
  const key = group.game + ':' + group.event.id,
    remembered = state.crewsCompareCategories?.[key];
  const category = categories.includes(remembered)
    ? remembered
    : categories.find((c: string) => chosenCategories().includes(c)) || categories[0];
  return `<details class="crews-comparison" id="crews-compare-${esc(group.event.id)}"><summary>Comparer les disponibilités</summary><label class="crews-compare-filter">Catégorie <select data-crews-compare data-event="${esc(group.event.id)}" data-game="${group.game}">${categories.map((c: string) => `<option value="${esc(c)}" ${c === category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label><div data-crews-compare-body>${compareTable(group, category)}</div></details>`;
}
function eventCard(group: CrewGroup, focus: string) {
  const {event, game, starts, stats} = group;
  const todo = stats.pilots + stats.requests + stats.incomplete;
  const id = 'crews-event-' + event.id;
  const open = true;
  return `<details class="crews-event is-${game}" id="${esc(id)}" ${open ? 'open' : ''}><summary><span class="crews-sim">${SIM_NAME[game]}</span><strong>${esc(event.name)}</strong><span class="crews-event-meta">${esc(plural(starts.length, 'départ'))} · ${esc(plural(stats.pilots, 'pilote'))} à affecter · ${stats.incomplete} à compléter · ${stats.ready} prêts${stats.requests ? ` · ${stats.requests} demandes` : ''}</span></summary><div class="crews-event-body"><label class="crews-departure-select">Départ<select data-crews-departure>${starts.map((start: CrewStart) => `<option value="${esc(start.departure.id)}">${esc(when(start))}</option>`).join('')}</select></label>${comparison(group)}${starts.map((start: CrewStart) => startCard(start, focus)).join('')}</div></details>`;
}

export function renderCrewsPage(focus = state.crewsFocus || '', {scroll = true} = {}) {
  if (state.access !== 'member' || !can('crews')) {
    renderedStarts.clear();
    state.page = 'home';
    return false;
  }
  state.page = 'crews';
  state.currentEventId = null;
  state.crewsFocus = focus;
  // Dev rehearsal only: existing APIs and the classic workspace remain untouched.
  const previewHost =
    globalThis.location?.hostname === 'dev.endurance-manager.app' ||
    (['localhost', '127.0.0.1'].includes(globalThis.location?.hostname) &&
      new URLSearchParams(globalThis.location.search).get('crewWorkshop') === '1');
  if (previewHost && state.crewsClassic !== true) {
    const starts = crewStarts(Date.now(), Infinity, {includeEmpty: true, focus});
    return renderCrewWorkshop(groupStarts(starts as CrewStart[]), {
      focus,
      onClassic: () => {
        state.crewsClassic = true;
        renderCrewsPage('');
      }
    });
  }
  const savedFolds = new Map([...app.querySelectorAll('.crews-page details[id]')].map(fold => [fold.id, fold.open]));
  const mobileViews = new Map(
    [...app.querySelectorAll('.crews-start')].map(card => [card.id, card.querySelector('.crews-cols')?.dataset.crewsMobileView])
  );
  const view = state.crewsView || 'todo',
    sims = chosenSims(),
    all = crewStarts(Date.now(), periodHorizon(), {includeEmpty: true, focus});
  renderedStarts = new Map(all.map(start => [start.departure.id, start]));
  const simStarts = all.filter(start => sims.includes(start.game));
  const categoryList = [...new Set(simStarts.flatMap(start => start.event.categories || []))];
  const categories = chosenCategories().filter(category => categoryList.includes(category));
  const shownSims = simStarts
    .filter(start => !categories.length || (start.event.categories || []).some(c => categories.includes(c)))
    .map(start => inCategories(start, categories));
  const groups = groupStarts(shownSims),
    stats = overviewStats(groups),
    todo = groups.filter(group => groupMatches(group, 'todo'));
  const starts = groups.filter(group => groupMatches(group, view) || group.starts.some(start => start.departure.id === focus));
  const kpis = (
    [
      ['pilots', 'Pilotes à affecter'],
      ['requests', 'Demandes en attente'],
      ['incomplete', 'Équipages à compléter'],
      ['ready', 'Équipages prêts']
    ] as [keyof CrewStats, string][]
  )
    .map(
      ([key, label]) =>
        `<button type="button" class="crews-kpi ${view === key ? 'is-on' : ''}" data-action="crews-view" data-view="${view === key ? 'all' : key}" aria-pressed="${view === key}"><strong>${stats[key]}</strong><span>${label}</span></button>`
    )
    .join('');
  const requests = shownSims.flatMap(start => start.requests.map((request: Row) => ({request, start})));
  const chip = (action: string, label: string, pressed: boolean, extra = '') =>
    button(action, label, `${extra} aria-pressed="${pressed}"`, `event-filter-button crews-filter${pressed ? ' is-on' : ''}`);
  const list =
    requests.length && (view === 'todo' || view === 'all' || view === 'requests')
      ? `<details class="crews-requests" aria-label="Demandes d’équipage" ${view === 'requests' ? 'open' : ''}><summary>Demandes d’équipage · ${requests.length}</summary>${requests.map(({request, start}) => `<div class="crews-request-row"><span><strong>${esc(request.requester)}</strong> demande l’équipage <strong>« ${esc(request.name)} »</strong> · ${esc(request.category)}${request.car ? ` · ${esc(request.car)}` : ''}<small>${esc(start.event.name)} · ${esc(when(start))} · ${esc(ago(request.createdAt))}</small></span>${button('crews-see', 'Voir', `data-departure="${esc(start.departure.id)}" data-request="${esc(request.id)}"`, 'primary-button')}</div>`).join('')}</details>`
      : '';
  if (scroll || state.busy || app.querySelector('[data-crews-pick]:checked,[data-crew-builder-panel],form')) invalidateStaticHtml(app);
  commitStaticHtml(
    app,
    `<div class="crews-page" data-crews-page>
    <div class="crews-head"><h1 class="page-title">ÉQUIPAGES</h1><p class="crews-lead">Organiser les prochaines endurances de ta communauté.</p>${previewHost ? '<button type="button" class="secondary-button" data-cw-reopen>Tester le nouvel atelier</button>' : ''}</div><div class="crews-kpis">${kpis}</div>
    <div class="event-filter crews-filters" role="group" aria-label="Filtrer les départs">${chip('crews-view', `À traiter · ${todo.length}`, view === 'todo', 'data-view="todo"')}${chip('crews-view', `Toutes les courses · ${groups.length}`, view === 'all', 'data-view="all"')}<label class="crews-period"><span class="sr-only">Période</span><select data-crews-period>${PERIODS.map(v => `<option value="${v}" ${v === chosenPeriod() ? 'selected' : ''}>${v === 'all' ? 'Toutes les dates' : v + ' jours'}</option>`).join('')}</select></label><span class="crews-sep" aria-hidden="true"></span>${['lmu', 'iracing'].map(sim => chip('crews-sim', `<i aria-hidden="true"></i>${SIM_NAME[sim]}`, sims.includes(sim), `data-sim="${sim}" data-sim-color="${sim}"`)).join('')}${categoryList.length > 1 ? `<span class="crews-sep" aria-hidden="true"></span>${chip('crews-category', 'Toutes catégories', !categories.length, 'data-category=""')}${categoryList.map(category => chip('crews-category', esc(category), categories.includes(category), `data-category="${esc(category)}"`)).join('')}` : ''}<span class="crews-filters-hint">Tes filtres sont gardés pour la prochaine fois.</span></div>
    ${list}
    ${starts.length ? `<div class="crews-workspace"><aside class="crews-course-nav" aria-label="Courses"><h2>Courses</h2><label class="crews-course-mobile">Course<select data-crews-course>${starts.map(group => `<option value="${esc(group.event.id)}">${esc(group.event.name)} · ${esc(SIM_NAME[group.game])}</option>`).join('')}</select></label><div class="crews-course-list">${starts.map(group => `<button type="button" data-crews-course-button="${esc(group.event.id)}"><strong>${esc(group.event.name)}</strong><small>${esc(day(group.starts[0].startsAt))} · ${esc(SIM_NAME[group.game])} · ${group.stats.pilots} libres</small></button>`).join('')}</div></aside><div class="crews-workspace-main">${starts.map(group => eventCard(group, focus)).join('')}</div></div>` : '<p class="crews-done">Aucune course ne correspond à ces filtres.</p>'}
    <div id="crew-builder-root"></div>
  </div>`,
    JSON.stringify([state.access, state.user?.id, state.community?.id, state.permissions, state.manager]),
    {regions: '.crews-kpis,.crews-filters,.crews-requests,.crews-workspace'}
  );
  for (const fold of app.querySelectorAll('.crews-page details[id]')) if (savedFolds.has(fold.id)) fold.open = savedFolds.get(fold.id);
  for (const card of app.querySelectorAll('.crews-start')) {
    const view = mobileViews.get(card.id) || card.querySelector('.crews-cols').dataset.crewsMobileView;
    setMobileView(card, view === 'all' ? 'pilots' : view);
  }
  selectWorkspace(focus || state.crewsWorkspaceDeparture || '');
  if (focus) {
    const target = document.getElementById('crews-' + focus);
    if (target) {
      target.open = true;
      const group = target.closest('.crews-event');
      if (group) group.open = true;
    }
  }
  notifyRender();
  if (focus && scroll)
    requestAnimationFrame(() => document.getElementById(`crews-${focus}`)?.scrollIntoView({block: 'start', behavior: scrollBehavior()}));
  return true;
}

function selectWorkspace(departureId = '', eventId = '') {
  const groups = [...app.querySelectorAll('.crews-workspace-main > .crews-event')];
  if (!groups.length) return;
  const group =
    groups.find(g => departureId && [...g.querySelectorAll('.crews-start')].some(card => card.id === 'crews-' + departureId)) ||
    groups.find(g => g.id === 'crews-event-' + eventId) ||
    groups[0];
  const cards = [...group.querySelectorAll('.crews-start')];
  const card = cards.find(c => c.id === 'crews-' + departureId) || cards[0];
  if (!card) return;
  const selected = card.id.slice(6),
    event = group.id.slice('crews-event-'.length);
  state.crewsWorkspaceDeparture = selected;
  for (const item of groups) {
    item.hidden = item !== group;
    if (item === group) item.open = true;
  }
  for (const item of cards) {
    item.hidden = item !== card;
    item.open = item === card;
  }
  const course = app.querySelector('[data-crews-course]');
  if (course) course.value = event;
  const dep = group.querySelector('[data-crews-departure]');
  if (dep) dep.value = selected;
  for (const btn of app.querySelectorAll('[data-crews-course-button]'))
    btn.setAttribute('aria-pressed', String(btn.dataset.crewsCourseButton === event));
}
export async function crewsAction(action: string, target: any) {
  if (action === 'crews-view') {
    state.crewsView = target.dataset.view;
    state.crewsFocus = '';
    renderCrewsPage('');
    return true;
  }
  if (action === 'crews-sim') {
    toggleSim(target.dataset.sim);
    renderCrewsPage('');
    return true;
  }
  if (action === 'crews-category') {
    toggleCategory(target.dataset.category || '');
    renderCrewsPage('');
    return true;
  }
  if (action === 'crews-entered') {
    target.disabled = true;
    try {
      await api(`/api/crews/${target.dataset.id}`, 'PATCH', {
        gameEntered: target.dataset.entered !== '1',
        version: Number(target.dataset.version)
      });
    } catch (error) {
      target.disabled = false;
      throw error;
    }
    invalidateOtherEndurances();
    return 'refresh';
  }
  if (action === 'crews-see') {
    renderCrewsPage(target.dataset.departure);
    const card = document.getElementById('crews-' + target.dataset.departure);
    if (card) setMobileView(card, 'requests');
    requestAnimationFrame(() =>
      document.getElementById(`request-${target.dataset.request}`)?.scrollIntoView({block: 'center', behavior: scrollBehavior()})
    );
    return true;
  }
  if (action === 'crew-request-refuse') {
    if (!confirm(`Refuser la demande de ${target.dataset.name} ? Le pilote reçoit une notification sur le site.`)) return true;
    await api(`/api/crew-requests/${target.dataset.id}/refuse`, 'POST', {});
    return 'refresh';
  }
  if (action === 'crews-delete') {
    if (!confirm(`Supprimer « ${target.dataset.name} » ? Les inscriptions des pilotes seront conservées.`)) return true;
    await api(`/api/crews/${target.dataset.id}`, 'DELETE', {version: Number(target.dataset.version)});
    invalidateOtherEndurances();
    return 'refresh';
  }
  return false;
}

function slotMarkup(result: any, departure: Departure, event: RaceEvent) {
  return `<div class="crews-draft-bar" style="--hours:${result.slots.length}" role="img" aria-label="${esc('Couverture : ' + formatMinutes(result.covered) + ' sur ' + formatMinutes(result.total))}">${result.slots.map((slot: any) => `<i class="${slot.count === 0 ? 'hole' : slot.count === 1 ? 'fragile' : 'safe'}" title="${esc((departure ? raceOffset(event, departure, slot.index) + ' – ' + raceOffset(event, departure, slot.index + 1) + ' : ' : '') + plural(slot.count, 'pilote') + ' disponible' + (slot.count > 1 ? 's' : ''))}">${slot.count}</i>`).join('')}</div>`;
}
function startForCard(card: Row) {
  if (state.page !== 'crews' || state.access !== 'member' || !can('crews') || !card) return null;
  return renderedStarts.get(card.id.slice('crews-'.length)) || null;
}
function setMobileView(card: Row, view: string) {
  card.querySelector('.crews-cols').dataset.crewsMobileView = view;
  card.dataset.crewsView = view;
  card
    .querySelectorAll('[data-crews-tab]')
    .forEach((item: Row) => item.setAttribute('aria-pressed', String(item.dataset.crewsTab === view)));
}
function cardOptions(card: Row) {
  return [...card.querySelectorAll('[data-crews-pick]:not(:disabled)')].flatMap(item => JSON.parse(item.dataset.crewsOptions));
}
function proposeForCard(card: Row) {
  const start = startForCard(card),
    root = card.querySelector('[data-crews-proposals]');
  if (!start || !root) return;
  const proposals = proposeComposition(start.event, cardOptions(card)).slice(0, 3);
  root.hidden = false;
  root.innerHTML = `<div class="crews-suggestions"><strong>Compositions possibles</strong>${proposals.length ? proposals.map(item => `<button type="button" data-crews-apply-proposal="${esc(item.regs.map(reg => reg.id).join(','))}" data-category="${esc(item.category)}"><strong>${esc(item.regs.map(reg => reg.name).join(' + '))}</strong><small>${esc(item.category + ' · ' + formatMinutes(item.preview.covered) + ' couvertes · ' + formatMinutes(item.preview.fragile) + ' fragiles · ' + item.remaining.count + ' pilote(s) libre(s)' + (item.conflict ? ' · préférences voiture différentes' : '') + (item.wishes ? ' · souhait de coéquipier' : ''))}</small></button>`).join('') : '<p class="crews-empty">Aucune proposition disponible.</p>'}<p class="crews-empty">Suggestions indicatives, sans affectation ni optimisation globale.</p></div>`;
}
function updateDraftPreview(card: HTMLElement, changedField?: any, requestedCategory?: string) {
  const create = card?.querySelector('[data-crews-create]'),
    preview = card?.querySelector('[data-crews-preview]');
  if (!create || !preview) return;
  let picked = [...card.querySelectorAll('[data-crews-pick]:checked')];
  const common = (items: Row[]) =>
    items.length
      ? JSON.parse(items[0].dataset.categories).filter((c: string) =>
          items.every((item: Row) => JSON.parse(item.dataset.categories).includes(c))
        )
      : [];
  if (picked.length && !common(picked).length && changedField) {
    changedField.checked = false;
    picked = [...card.querySelectorAll('[data-crews-pick]:checked')];
    showError(Error('Sélectionne des pilotes ayant au moins une catégorie en commun.'));
  }
  const categories = common(picked);
  create.textContent = picked.length ? `Créer un équipage avec ${plural(picked.length, 'pilote')}` : 'Créer un équipage';
  const mobile = card.querySelector('[data-crews-mobile-actions]');
  if (mobile) {
    mobile.hidden = !picked.length;
    mobile.querySelector('[data-crews-mobile-summary]').textContent =
      plural(picked.length, 'pilote') + ' sélectionné' + (picked.length > 1 ? 's' : '');
  }
  if (!picked.length || !categories.length) {
    delete create.dataset.registrations;
    delete create.dataset.category;
    delete create.dataset.step;
    preview.hidden = true;
    preview.replaceChildren();
    return;
  }
  const preferred = requestedCategory || create.dataset.category;
  const category = categories.includes(preferred) ? preferred : categories[0];
  const regs = picked
    .map(item => JSON.parse(item.dataset.crewsOptions).find((reg: Registration) => reg.category === category))
    .filter(Boolean);
  create.dataset.registrations = regs.map(reg => reg.id).join(',');
  create.dataset.category = category;
  create.dataset.step = '1';
  const start = startForCard(card),
    event = start?.event || {durationMinutes: Number(preview.dataset.minutes)},
    departure = start?.departure;
  const result = compositionPreview(event, regs);
  const options = cardOptions(card);
  const suggestions = crewSuggestions(event, options, regs, category).slice(0, 3);
  const remaining = remainingAvailability(event, options, regs, category);
  const conflicts = start
    ? concurrentEntries(event, departure, regs, {categoryEntry: state.categoryEntry, communityId: state.community?.id})
    : [];
  const carText = !result.hasCarPreferences
    ? 'Aucune préférence de voiture déclarée.'
    : result.commonCars.length
      ? 'Préférences communes : ' + result.commonCars.join(', ')
      : 'Pas de voiture commune dans les préférences déclarées.';
  preview.hidden = false;
  preview.innerHTML = `<div class="crews-draft-head"><strong>Composition en cours · ${esc(plural(picked.length, 'pilote'))}</strong>${categories.length > 1 ? `<label>Catégorie <select data-crews-draft-category>${categories.map((c: string) => `<option value="${esc(c)}" ${c === category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>` : `<span>${esc(category)}</span>`}</div>${slotMarkup(result, departure, event)}<p class="crews-draft-summary" aria-live="polite">${esc(formatMinutes(result.covered) + ' / ' + formatMinutes(result.total) + ' couvertes')} · ${esc(formatMinutes(result.missing) + ' non couvertes')} · ${esc(formatMinutes(result.fragile) + ' avec un seul pilote')}</p><p class="crews-draft-legend"><span>0 : absent</span><span>1 : fragile</span><span>2+ : plusieurs pilotes</span></p><p class="crews-draft-cars">${esc(carText)}</p><p class="crews-work-note">${esc(plural(remaining.count, 'pilote'))} libre${remaining.count > 1 ? 's' : ''} dans cette catégorie après sélection${remaining.count ? ` · ${esc(formatMinutes(remaining.missing))} non couvertes par ce groupe restant` : ''}.</p>${suggestions.length ? `<div class="crews-suggestions"><strong>Compléter la sélection</strong>${suggestions.map(({reg, gain, relief, wishes, carConflict}) => `<button type="button" data-crews-suggest="${esc(reg.id)}"><strong>${esc(reg.name)}</strong><small>${esc([gain ? '+' + formatMinutes(gain) + ' de couverture' : relief > 0 ? formatMinutes(relief) + ' moins fragiles' : 'Disponibilité supplémentaire', wishes ? 'Souhait de coéquipier' : '', carConflict ? 'Préférences voiture différentes' : ''].filter(Boolean).join(' · '))}</small></button>`).join('')}</div>` : ''}${conflicts.length ? `<details class="crews-risk"><summary>${conflicts.length} inscription(s) concurrente(s) repérée(s)</summary><ul>${conflicts.map(({reg, departure: dep}) => `<li>${esc(reg.name + ' · ' + reg.category + ' · ' + day(dep.startsAt) + ' ' + hour(dep.startsAt))}</li>`).join('')}</ul><p class="crews-empty">Prévision selon les données chargées. Le serveur confirme lors de la création.</p></details>` : ''}<p class="crews-empty">Disponibilités déclarées, pas un plan de relais.</p>`;
}

// Ticking pilots previews the selected category before opening the existing crew builder.
if (typeof document !== 'undefined') {
  document.addEventListener('change', async event => {
    const field = event.target!;
    if (field.matches?.('[data-crews-course]')) {
      state.crewsFocus = '';
      selectWorkspace('', field.value);
      return;
    }
    if (field.matches?.('[data-crews-departure]')) {
      state.crewsFocus = '';
      selectWorkspace(field.value);
      return;
    }
    if (field.matches?.('[data-crews-period]')) {
      savePeriod(field.value);
      renderCrewsPage('');
      return;
    }
    if (field.matches?.('[data-crews-compare]')) {
      state.crewsCompareCategories ??= {};
      state.crewsCompareCategories[field.dataset.game + ':' + field.dataset.event] = field.value;
      const starts = crewStarts(Date.now(), periodHorizon(), {includeEmpty: true, focus: state.crewsFocus}).filter(
        start => start.game === field.dataset.game && start.event.id === field.dataset.event
      );
      if (starts.length)
        field.closest('.crews-comparison').querySelector('[data-crews-compare-body]').innerHTML = compareTable(
          {event: starts[0].event, starts},
          field.value
        );
      return;
    }
    if (field.matches?.('[data-crews-move]') && field.value) {
      const start = startForCard(field.closest('.crews-start')),
        crew = start?.crews.find((item: Row) => String(item.id) === field.dataset.id),
        target = start?.event.departures?.find((dep: Departure) => String(dep.id) === field.value);
      const estimate = start && crew && target && !start.departure.tbd ? movePreview(start.event, start.departure, crew, target) : null;
      if (
        !confirm(
          'Déplacer cet équipage et tous ses pilotes ?' +
            (estimate
              ? '\n\n' +
                (estimate.blocked.length ? 'Disponibilités à vérifier : ' + estimate.blocked.join(', ') + '. ' : '') +
                formatMinutes(estimate.preview.covered) +
                ' couvertes au nouveau départ · ' +
                formatMinutes(estimate.preview.fragile) +
                ' fragiles.'
              : '') +
            '\nLes disponibilités seront vérifiées par le serveur.'
        )
      ) {
        field.value = '';
        return;
      }
      field.disabled = true;
      state.busy = true;
      try {
        await api('/api/crews/' + field.dataset.id, 'PATCH', {departureId: field.value, version: Number(field.dataset.version)});
        state.crewsFocus = field.value;
        invalidateOtherEndurances();
        document.dispatchEvent(new CustomEvent('endurance:refresh'));
      } catch (error) {
        showError(error);
      } finally {
        state.busy = false;
        field.disabled = false;
        field.value = '';
      }
      return;
    }
    if (field.matches?.('[data-crews-transfer]') && field.value) {
      const [targetCrewId, targetVersion] = field.value.split('|');
      const start = startForCard(field.closest('.crews-start')),
        source = start?.crews.find((item: Row) => String(item.id) === field.dataset.source),
        target = start?.crews.find((item: Row) => String(item.id) === targetCrewId);
      const member = source && rosterAt(start.departure, source).find(reg => String(reg.id) === field.dataset.registration);
      const remaining = member
        ? compositionPreview(
            start.event,
            rosterAt(start.departure, source).filter(reg => reg !== member)
          )
        : null;
      const arriving = member && target ? compositionPreview(start.event, [...rosterAt(start.departure, target), member]) : null;
      const note = remaining ? '\n\nÉquipage de départ : ' + formatMinutes(remaining.missing) + ' non couvertes après retrait.' : '';
      const destNote = arriving
        ? '\nÉquipage d’arrivée : ' + formatMinutes(arriving.missing) + ' non couvertes · ' + formatMinutes(arriving.fragile) + ' fragiles.'
        : '';
      if (
        !confirm(
          (targetCrewId === 'remove' ? 'Retirer ce pilote ? Son inscription sera conservée.' : 'Transférer ce pilote vers cet équipage ?') +
            note +
            destNote
        )
      ) {
        field.value = '';
        return;
      }
      field.disabled = true;
      state.busy = true;
      try {
        const path = `/api/crews/${field.dataset.source}/members/${field.dataset.registration}`,
          version = Number(field.dataset.version);
        await api(
          path,
          targetCrewId === 'remove' ? 'DELETE' : 'PATCH',
          targetCrewId === 'remove' ? {version} : {version, targetCrewId, targetVersion: Number(targetVersion)}
        );
        invalidateOtherEndurances();
        document.dispatchEvent(new CustomEvent('endurance:refresh'));
      } catch (error) {
        showError(error);
      } finally {
        state.busy = false;
        field.disabled = false;
        field.value = '';
      }
      return;
    }
    if (field.matches?.('[data-crews-draft-category]')) {
      updateDraftPreview(field.closest('.crews-start'), null, field.value);
      return;
    }
    if (field.matches?.('[data-crews-pick]')) {
      updateDraftPreview(field.closest('.crews-start'), field);
      return;
    }
    if (field.matches?.('[data-crews-add]') && field.value) {
      const [crewId, registrationId, version] = field.value.split('|');
      const start = startForCard(field.closest('.crews-start'));
      const reg = start?.departure.availability?.find((item: Row) => String(item.id) === registrationId);
      const conflicts =
        start && reg
          ? concurrentEntries(start.event, start.departure, [reg], {categoryEntry: state.categoryEntry, communityId: state.community?.id})
          : [];
      const details = conflicts.map(
        ({reg, departure}) => reg.name + ' · ' + reg.category + ' · ' + day(departure.startsAt) + ' ' + hour(departure.startsAt)
      );
      const target = start?.crews.find((crew: Crew) => String(crew.id) === crewId);
      const impact = start && reg && target ? compositionPreview(start.event, [...rosterAt(start.departure, target), reg]) : null;
      const impactNote = impact
        ? '\n\nAprès affectation : ' + formatMinutes(impact.missing) + ' non couvertes · ' + formatMinutes(impact.fragile) + ' fragiles.'
        : '';
      if (
        !confirm(
          'Affecter ce pilote ?' +
            impactNote +
            (details.length ? '\n\nInscriptions concurrentes repérées :\n' + details.join('\n') : '') +
            '\n\nLes données du serveur restent la référence.'
        )
      ) {
        field.value = '';
        return;
      }
      field.disabled = true;
      state.busy = true;
      try {
        await api(`/api/crews/${crewId}/members`, 'POST', {registrationId, version: Number(version)});
        invalidateOtherEndurances();
        document.dispatchEvent(new CustomEvent('endurance:refresh'));
      } catch (error) {
        field.disabled = false;
        field.value = '';
        showError(error);
      } finally {
        state.busy = false;
      }
    }
  });
  document.addEventListener('click', event => {
    if (event.target!.closest?.('[data-cw-reopen]')) {
      state.crewsClassic = false;
      renderCrewsPage('');
      return;
    }
    if (event.target!.closest?.('.crews-start > summary,.crews-event > summary')) {
      event.preventDefault();
      return;
    }
    const course = event.target!.closest?.('[data-crews-course-button]');
    if (course) {
      state.crewsFocus = '';
      selectWorkspace('', course.dataset.crewsCourseButton);
      return;
    }
    const control = event.target!.closest?.(
      '[data-crews-tab],[data-crews-suggest],[data-crews-clear],[data-crews-mobile-create],[data-crews-propose],[data-crews-apply-proposal]'
    );
    const card = control?.closest('.crews-start');
    if (!card) return;
    if (control.hasAttribute('data-crews-tab')) {
      setMobileView(card, control.dataset.crewsTab);
      return;
    }
    if (control.hasAttribute('data-crews-propose')) {
      proposeForCard(card);
      return;
    }
    if (control.hasAttribute('data-crews-apply-proposal')) {
      const ids = new Set(control.dataset.crewsApplyProposal.split(','));
      for (const field of card.querySelectorAll('[data-crews-pick]'))
        field.checked = !field.disabled && JSON.parse(field.dataset.crewsOptions).some((reg: Registration) => ids.has(String(reg.id)));
      updateDraftPreview(card, null, control.dataset.category);
      return;
    }
    if (control.hasAttribute('data-crews-clear')) {
      card.querySelectorAll('[data-crews-pick]:checked').forEach((item: Row) => (item.checked = false));
      updateDraftPreview(card);
      return;
    }
    if (control.hasAttribute('data-crews-mobile-create')) {
      card.querySelector('[data-crews-create]')?.click();
      return;
    }
    const field = [...card.querySelectorAll('[data-crews-pick]')].find(
      item =>
        !item.disabled && JSON.parse(item.dataset.crewsOptions).some((reg: Registration) => String(reg.id) === control.dataset.crewsSuggest)
    );
    if (field) {
      field.checked = true;
      updateDraftPreview(card, field);
    }
  });
  let dragged: any = null;
  document.addEventListener('dragstart', event => {
    const pilot = event.target!.closest?.('[data-crews-drag]');
    if (!pilot) return;
    if (!event.dataTransfer || !matchMedia('(pointer:fine)').matches) {
      event.preventDefault();
      return;
    }
    const select = pilot.querySelector('[data-crews-add]');
    if (!select) return;
    dragged = {select, start: pilot.closest('.crews-start')};
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', 'em-crew-pilot');
  });
  function dropOption(event: Event) {
    const target = event.target!.closest?.('[data-crews-drop]');
    if (!dragged || !target || target.closest('.crews-start') !== dragged.start) return null;
    const option = [...dragged.select.options].find(item => item.value.split('|')[0] === target.dataset.crewsDrop);
    return option ? {target, option} : null;
  }
  document.addEventListener('dragover', event => {
    const match = dropOption(event);
    if (match) {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      match.target.classList.add('is-drop-target');
    }
  });
  document.addEventListener('dragleave', event => event.target!.closest?.('[data-crews-drop]')?.classList.remove('is-drop-target'));
  const clearDrag = () => {
    dragged = null;
    document.querySelectorAll('.crews-page .is-drop-target').forEach(item => item.classList.remove('is-drop-target'));
  };
  document.addEventListener('dragend', clearDrag);
  document.addEventListener('drop', event => {
    const match = dropOption(event);
    if (!match) return;
    event.preventDefault();
    const select = dragged.select;
    select.value = match.option.value;
    clearDrag();
    select.dispatchEvent(new Event('change', {bubbles: true}));
  });
}
