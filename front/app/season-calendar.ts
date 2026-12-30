import type {Departure, RaceEvent, Row} from '../types.ts';
import {enduranceSim, enduranceArtwork, enduranceDuration} from '../endurance-card.ts';
// EVENT TDZ calendar (Nathan, 2026-11-07): the season's months as tabs (with their number of events), then the month
// as a grid. Each event sits in its day: logo, name, time, entries, ✓ when you are in, the stream in violet. The frame
// colour follows the simulator, except streams and Gridfest which retain their own identity. On a phone a day shows its logos and its
// time; a touch opens the day under its week. Events without a date go to « Date à confirmer ». The organisers set the
// season (first month, length); seasons then follow each other on their own (shared/season.ts).
import {state, esc, button, siteBadge, foreignSite, siteEventHref, circuitLabel, badge as categoryBadge, communityTag} from './core.ts';
import {eventHref} from '../event-links.ts';
import {mySituation} from '../race-filters.ts';
import {gameForEvent, normalizeTdzEventType, simForEvent, SIMS} from '../../shared/catalog.ts';
import {trackFlag} from '../../shared/circuit-flags.ts';
import {isGrindfest} from '../../shared/grindfest.ts';
import {isStream, streamDetails, streamJoin, hourLabel} from '../../shared/stream.ts';
import {eventAccessLogo, isSolo, isOfficialSolo, eventFlag, soloCardMeta, streamPanel} from './solo.ts';
import {parisMonth, seasonMonths} from '../../shared/season.ts';
import {calendarDayItems, undatedEvents, type DayItem} from '../week-days.ts';
import {departureCalendarStreams} from '../calendar-streams.ts';
import {homePriority} from './tdz-home-state.ts';
import {soloEventCounts} from '../solo-card-counts.ts';

// Un jour du calendrier : ce qui s'y passe ; la clé est la date (2026-12-22).
type DayEntry = DayItem & {departures: (Departure & {startsAt: number})[]};
type DayMap = Map<string, DayEntry[]>;
interface SeasonOptions {
  mineOnly?: boolean;
  canEdit?: boolean;
  setting?: Row | null;
  compactHeader?: boolean;
  // Une course du jour choisi, puis une course sans date.
  renderEntry?: (item: DayEntry) => string;
  renderPending?: (event: RaceEvent) => string;
  preview?: boolean;
}

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const DAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const LONG_DAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const monthNumber = (month: string) => Number(month.slice(5, 7)) - 1;
const monthName = (month: string, short = false) => (short ? SHORT : MONTHS)[monthNumber(month)];
const parisToday = () =>
  new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit'}).format(Date.now());
const pad = (value: unknown) => String(value).padStart(2, '0');

// The event type is retained for logos, labels, filtering and format-specific details.
// A streamed endurance keeps its simulator, its duration and its own identity.
const hasMonthStream = (event: RaceEvent) =>
  Boolean(event.details?.streamTime || event.details?.streamEnd || (event.departures || []).some(d => departureCalendarStreams(d).length));
const usesTrackArtwork = (event: RaceEvent) => !isSolo(event) || isOfficialSolo(event);
const daySituation = (event: RaceEvent, departures: Departure[]) =>
  mySituation(departures?.length ? {...event, departures} : event, {includePast: true});
export function calendarType(event: RaceEvent) {
  if (!isSolo(event)) return event.eventType === 'special' ? 'special' : event.eventType === 'lmu' ? 'championnat' : 'prive';
  if (isOfficialSolo(event)) return event.eventType === 'special' ? 'special' : event.eventType === 'lmu' ? 'championnat' : 'prive';
  if (isStream(event)) return 'stream';
  if (isGrindfest(event)) return 'gridfest';
  const type = String(normalizeTdzEventType(event.details?.type) || '').toUpperCase();
  if (type === 'TONDEUZ TRAINING') return 'training';
  if (type === 'BOULOULES') return 'bouloules';
  return event.access === 'safe' || type === 'SAFE' ? 'safe' : 'open';
}
// Colour identity is independent of the event type.
// A Daily or a championship round raced with the community takes the game's colour.
const calendarColor = (event: RaceEvent) =>
  streamJoin(event)
    ? 'lmu'
    : calendarType(event) === 'stream'
      ? 'stream'
      : isGrindfest(event)
        ? 'gridfest'
        : isSolo(event)
          ? simForEvent(event)
          : enduranceSim(event);
const colorClass = (event: RaceEvent) => `cal-color sim-${calendarColor(event)}`;
// First and last day of a month, as day numbers.
const monthDays = (month: string) => {
  const [year, number] = month.split('-').map(Number);
  return {from: Date.UTC(year, number - 1, 1) / 86400000, to: Date.UTC(year, number, 0) / 86400000};
};
// Use the same starts and counts as the other calendar views; view-specific decoration is day-scoped.
function entries(events: RaceEvent[]) {
  const byDay: DayMap = new Map();
  for (const [day, items] of calendarDayItems(events, {includeArchived: true})) {
    const list = items.map(item => {
      const departures = item.starts.map(start => ({...start.departure, startsAt: start.startsAt}));
      return {...item, event: {...item.event, departures}, departures};
    });
    list.sort((a, b) => homePriority(a.event) - homePriority(b.event) || a.startsAt - b.startsAt);
    byDay.set(new Date(day * 86400000).toISOString().slice(0, 10), list);
  }
  return byDay;
}
function timeOf(departure: Departure) {
  if (departure.hideClock) return '';
  if (departure.startsAt != null && Number.isFinite(Number(departure.startsAt)))
    return new Intl.DateTimeFormat('fr-FR', {timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit'})
      .format(Number(departure.startsAt))
      .replace(':', 'h')
      .replace(/h00$/, 'h')
      .replace(/^0(?=\d)/, '');
  return hourLabel(departure.time);
}
const opener = (event: RaceEvent, departure: Departure, cls: string, inner: string) =>
  foreignSite(event)
    ? `<a class="${cls}" href="${esc(siteEventHref(event, event.otherGame || gameForEvent(event), departure?.id ? {departureId: departure.id} : {}))}">${inner}</a>`
    : event.otherGame
      ? `<a class="${cls}" href="${esc(eventHref(event.otherGame, event.id, departure?.id ? {departureId: departure.id} : {}))}">${inner}</a>`
      : `<button type="button" class="${cls}" data-action="open" data-id="${esc(event.id)}" data-departure="${esc(departure.id)}">${inner}</button>`;
// Monthly artwork reuses the same assets as the weekly cards.
function monthArtwork(event: RaceEvent, mobile = false, compact = false) {
  if (usesTrackArtwork(event)) {
    const sim = enduranceSim(event),
      label = sim === 'iracing' ? (mobile || compact ? 'IR' : 'iRacing') : 'LMU';
    const mark = `<span class="cal-sim-mark">${label}</span>`;
    if (mobile && compact) return mark;
    return enduranceArtwork(event, sim, `<span class="cal-endurance-band">${mark}</span>`);
  }
  if (isGrindfest(event))
    return '<img class="event-access-logo" src="/images/event-access/gridfest-stacked.png" alt="" width="308" height="320" loading="lazy" decoding="async">';
  if (isStream(event)) return streamPanel(event);
  return eventAccessLogo(event) || '<span class="cal-logo-text" aria-hidden="true">🏁</span>';
}
// Duration never means a start time. Every departure is available in the selected day's shared card.
function monthShowsDuration(event: RaceEvent) {
  return usesTrackArtwork(event);
}
function monthTime(event: RaceEvent, departure: Departure, mobile = false) {
  if (monthShowsDuration(event)) return enduranceDuration(event, true) || '—';
  if (isStream(event))
    return (
      hourLabel(streamDetails(event).streamTime || streamDetails(event).raceTime || departure.time) || (mobile ? 'À déf.' : 'À définir')
    );
  return timeOf(departure) || (mobile ? 'À déf.' : 'À définir');
}
function cellHtml({event, departure, departures = []}: Row, featured = false) {
  const type = calendarType(event),
    trackCard = usesTrackArtwork(event),
    time = monthTime(event, departure);
  const confirmed = !isSolo(event) || isStream(event) || type === 'training' ? null : soloEventCounts(event, {archived: true}).confirmed;
  const info = confirmed === null ? '' : `${confirmed} participant${confirmed !== 1 ? 's' : ''}`;
  const count = departures.length;
  const streamMark =
    !isStream(event) && hasMonthStream(event)
      ? '<span class="cal-stream-mark" title="Stream associé" aria-label="Stream associé">📺</span>'
      : '';
  const mine = daySituation(event, departures) ? '<span class="cal-me" title="Tu es inscrit" aria-label="Tu es inscrit">✓</span>' : '';
  return opener(
    event,
    departure,
    `cal-cell t-${type} ${colorClass(event)}${featured || trackCard ? ' cal-feature' : ''}${featured ? '' : ' is-shared-day'}${trackCard ? ` is-endurance endurance-sim-${enduranceSim(event)}` : ''}`,
    `<span class="cal-art" aria-hidden="true">${monthArtwork(event)}</span><span class="cal-copy"><b translate="no" title="${esc(event.name)}">${siteBadge(event, {official: true})}${eventFlag(event)}${esc(event.name)}</b><small><strong${monthShowsDuration(event) ? ' class="cal-duration" title="Durée de la course"' : ''}>${esc(time)}</strong>${streamMark}${info ? `<span class="cal-count">${esc(info)}</span>` : ''}${count > 1 ? `<span class="cal-count">${count} départs</span>` : ''}${mine}</small></span>`
  );
}
const shortName = (name: string) => String(name || '').replace(/^(OPEN|SAFE|BOULOULES|Training|Stream)\s+/i, '');
function dots(list: Row[]) {
  const compact = list.length > 1,
    limit = 2;
  const line = ({event, departure, departures}: Row) =>
    `<i class="cal-line t-${calendarType(event)} ${colorClass(event)}${usesTrackArtwork(event) ? ` is-endurance endurance-sim-${enduranceSim(event)}` : ''}${!isStream(event) && hasMonthStream(event) ? ' has-stream' : ''}"><span class="cal-mobile-art">${monthArtwork(event, true, compact)}</span><span class="cal-mobile-foot"><b${monthShowsDuration(event) ? ' class="cal-duration" title="Durée de la course"' : ''}>${esc(monthTime(event, departure, true))}</b>${departures.length > 1 ? `<span class="cal-mobile-count" title="${departures.length} départs">×${departures.length}</span>` : ''}${daySituation(event, departures) ? '<span class="cal-mobile-me">✓</span>' : ''}</span><span class="cal-mobile-name">${esc(shortName(event.name))}</span></i>`;
  return `<span class="cal-dots${list.length > 1 ? ' is-multiple' : ''}" aria-hidden="true">${list.slice(0, limit).map(line).join('')}${list.length > limit ? `<em>+${list.length - limit}</em>` : ''}</span>`;
}

/* Dev-only V4: richer cells, same day data, artwork, simulator colors and event links.
   Keep the existing monthly cell renderer untouched for direct comparisons. */
function previewCategories(event: RaceEvent) {
  const rounds = isSolo(event)
    ? (event.rounds || []).flatMap((r: Row) =>
        r.randomCategory ? ['Aléatoire'] : r.categories?.length ? r.categories : [r.category].filter(Boolean)
      )
    : [];
  return [...new Set(rounds.length ? rounds : event.categories || [])];
}
function previewCellHtml({event, departure, departures, pilots}: Row, featured = false) {
  const type = calendarType(event),
    track = usesTrackArtwork(event),
    stream = isStream(event),
    associated = !stream && hasMonthStream(event);
  const sim = track ? enduranceSim(event) : simForEvent(event),
    simLabel = SIMS.find(s => s.id === sim)?.short || '';
  const categories = previewCategories(event);
  const circuit = event.circuit || event.rounds?.[0]?.circuit;
  // A solo event names its circuit when it runs on one only.
  const flag = track ? trackFlag(circuit) : eventFlag(event),
    circuitName = track ? circuit && esc(circuitLabel(circuit, gameForEvent(event))) : flag && soloCardMeta(event);
  const identity = siteBadge(event, {official: true}) || (!event.official ? communityTag({community: event.site || state.community}) : '');
  const label = stream
    ? 'Stream'
    : event.official
      ? ''
      : track
        ? event.eventType === 'special'
          ? 'Spéciale'
          : event.eventType === 'lmu'
            ? 'Championnat'
            : 'Privée'
        : type === 'gridfest'
          ? 'Gridfest'
          : type === 'training'
            ? 'Training'
            : type.toUpperCase();
  const count = stream || type === 'training' ? null : !isSolo(event) ? pilots : soloEventCounts(event, {archived: true}).confirmed;
  const info = count === null ? '' : count + ' ' + (!isSolo(event) ? 'pilote' : 'participant') + (count !== 1 ? 's' : '');
  const mark = associated ? '<span class="cal-stream-mark" title="Stream associé" aria-label="Stream associé">📺</span>' : '';
  const mine = daySituation(event, departures) ? '<span class="cal-me" title="Tu es inscrit" aria-label="Tu es inscrit">✓</span>' : '';
  return opener(
    event,
    departure,
    'cal-cell cal-v4-card t-' +
      type +
      ' ' +
      colorClass(event) +
      (featured ? ' cal-v4-feature' : '') +
      (track ? ' is-endurance endurance-sim-' + sim : ''),
    '<span class="cal-art cal-v4-art" aria-hidden="true">' +
      monthArtwork(event, false, false) +
      '</span><span class="cal-v4-copy">' +
      '<span class="cal-v4-id">' +
      identity +
      '<span>' +
      esc((!track && !stream && simLabel ? simLabel + ' · ' : '') + label) +
      '</span>' +
      mark +
      '</span>' +
      '<span class="cal-v4-title" title="' +
      esc(event.name) +
      '">' +
      esc(event.name) +
      '</span>' +
      (circuitName ? '<span class="cal-v4-circuit" title="' + circuitName + '">' + flag + circuitName + '</span>' : '') +
      (categories.length && !stream
        ? '<span class="cal-v4-categories">' + categories.map(c => categoryBadge(c, sim, {compact: true})).join('') + '</span>'
        : '') +
      '<span class="cal-v4-timing"><strong' +
      (track ? ' class="cal-duration" title="Durée de la course"' : '') +
      '>' +
      esc(monthTime(event, departure)) +
      '</strong>' +
      (track || departures.length > 1
        ? '<span class="cal-count">' + departures.length + ' départ' + (departures.length !== 1 ? 's' : '') + '</span>'
        : '') +
      '</span>' +
      (info || mine ? '<span class="cal-v4-count">' + esc(info) + mine + '</span>' : '') +
      '</span>'
  );
}
function previewDots(list: Row[]) {
  const line = ({event, departure, departures}: Row) => {
    const track = usesTrackArtwork(event),
      categories = previewCategories(event),
      associated = !isStream(event) && hasMonthStream(event);
    return (
      '<span class="cal-line cal-v4-mobile-card t-' +
      calendarType(event) +
      ' ' +
      colorClass(event) +
      (track ? ' is-endurance endurance-sim-' + enduranceSim(event) : '') +
      (associated ? ' has-stream' : '') +
      '">' +
      '<span class="cal-mobile-art">' +
      monthArtwork(event, true, false) +
      '</span>' +
      '<span class="cal-v4-mobile-title">' +
      esc(shortName(event.name)) +
      '</span>' +
      '<span class="cal-mobile-foot"><b' +
      (track ? ' class="cal-duration" title="Durée de la course"' : '') +
      '>' +
      esc(monthTime(event, departure, true)) +
      '</b>' +
      (departures.length > 1
        ? '<span class="cal-mobile-count" title="' + departures.length + ' départs">×' + departures.length + '</span>'
        : '') +
      (daySituation(event, departures) ? '<span class="cal-mobile-me">✓</span>' : '') +
      '</span>' +
      (categories.length && !isStream(event)
        ? '<span class="cal-v4-mobile-cats">' + esc(categories.length === 1 ? categories[0] : categories.length + ' cat.') + '</span>'
        : '') +
      '</span>'
    );
  };
  return (
    '<span class="cal-dots cal-v4-dots" aria-hidden="true">' +
    list.slice(0, 2).map(line).join('') +
    (list.length > 2 ? '<em>+' + (list.length - 2) + '</em>' : '') +
    '</span>'
  );
}

// The season shown (state.calendarShift: 0 the current one) and the month chosen in it. The arrows step one month
// (state.calendarStep), into the next or previous season when needed.
const stepMonth = (month: string, step: number) => {
  const value = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + step;
  return `${Math.floor(value / 12)}-${pad((value % 12) + 1)}`;
};
export function calendarMonths(setting = state.tdzSeason) {
  if (state.calendarStep && state.calendarMonth) {
    const target = stepMonth(state.calendarMonth, state.calendarStep);
    let shift = state.calendarShift || 0;
    for (let tries = 0; tries < 24 && !seasonMonths(setting, parisMonth(), shift).includes(target); tries++)
      shift += Math.sign(state.calendarStep);
    state.calendarShift = shift;
    state.calendarMonth = target;
  }
  state.calendarStep = 0;
  const months = seasonMonths(setting, parisMonth(), state.calendarShift || 0);
  if (!months.includes(state.calendarMonth)) state.calendarMonth = months.includes(parisMonth()) ? parisMonth() : months[0];
  return months;
}
const dayTitle = (date: string) => {
  const [year, month, day] = date.split('-').map(Number),
    column = (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7;
  return `${LONG_DAYS[column].replace(/^./, letter => letter.toUpperCase())} ${day} ${MONTHS[month - 1]}`;
};
// The day shown beside the month (Nathan 2026-11-07: everything on one screen, like an app): the one chosen, else
// today when it has events, else the month's next day with events, else today, else its first day with events.
function chosenDay(month: string, byDay: DayMap) {
  if (state.calendarDay?.startsWith(month)) return state.calendarDay;
  const today = parisToday(),
    dates = [...byDay.keys()].filter(date => date.startsWith(month)).sort();
  if (today.startsWith(month) && byDay.has(today)) return today;
  return dates.find(date => date >= today) || (today.startsWith(month) ? today : dates[0]) || `${month}-01`;
}
// The month: each day shows two events, or one and « +N » when it has more (the day opens beside the month). On a phone, the times
// as small chips coloured by simulator.
function grid(month: string, byDay: DayMap, selected: string, renderSide: (detailRow: number) => string, preview = false) {
  const [year, number] = month.split('-').map(Number);
  const first = new Date(Date.UTC(year, number - 1, 1)),
    lead = (first.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(year, number, 0)).getUTCDate(),
    weeks = Math.ceil((lead + days) / 7),
    today = parisToday();
  let cells = DAYS.map(day => `<div class="cal-dow">${day}</div>`).join(''),
    rows = '';
  const detailRow = weeks + 2;
  for (let week = 0; week < weeks; week++) {
    // A week without a race stays short, so the month needs less scrolling (Nathan 2026-11-07).
    const busy = Array.from({length: 7}, (_, column) => week * 7 + column - lead + 1).some(
      day => day >= 1 && day <= days && byDay.get(`${month}-${pad(day)}`)?.length
    );
    rows += busy ? ' minmax(150px,auto)' : ' 76px';
    const crowded = Array.from({length: 7}, (_, column) => byDay.get(`${month}-${pad(week * 7 + column - lead + 1)}`) || []).some(
      list => list.length > 2
    );
    const crowdedHeight = crowded ? ' is-crowded-week' : busy ? ' is-busy-week' : ' is-quiet-week';
    for (let column = 0; column < 7; column++) {
      const day = week * 7 + column - lead + 1;
      if (day < 1 || day > days) {
        cells += `<div class="cal-day out${crowdedHeight}" aria-hidden="true"></div>`;
        continue;
      }
      const date = `${month}-${pad(day)}`,
        list = byDay.get(date) || [];
      const css = [
        'cal-day' + crowdedHeight,
        date < today && 'past',
        date === today && 'today',
        list.length && 'has',
        date === selected && 'sel'
      ]
        .filter(Boolean)
        .join(' ');
      const label = `${LONG_DAYS[column]} ${day} ${monthName(month)}${list.length ? ` · ${list.length} événement${list.length > 1 ? 's' : ''} · ${list.map((item: Row) => item.event.name).join(' ; ')}` : ''}`;
      cells += `<div class="${css}"><button type="button" class="cal-num" data-action="cal-day" data-day="${date}" aria-label="${esc(label)}" aria-pressed="${date === selected}" aria-controls="cal-selected-day"><span>${day}</span></button>${list
        .slice(0, 2)
        .map((entry: Row) => (preview ? previewCellHtml : cellHtml)(entry, list.length === 1))
        .join(
          ''
        )}${list.length > 2 ? `<button type="button" class="cal-more" data-action="cal-day" data-day="${date}">+${list.length - 2} de plus</button>` : ''}<button type="button" class="cal-tap" data-action="cal-day" data-day="${date}" aria-label="${esc(label)}" aria-controls="cal-selected-day" tabindex="-1">${list.length ? (preview ? previewDots(list) : dots(list)) : ''}</button></div>`;
    }
  }
  return `<div class="cal-grid" role="group" style="--weeks:${weeks};--rows:${rows.trim()}" aria-label="${esc(`${monthName(month)} ${year}`)}">${cells}${renderSide(detailRow)}</div>`;
}
function seasonPanel(months: Row) {
  const start = state.tdzSeason?.start || months[0],
    length = state.tdzSeason?.months || months.length;
  const [year] = parisMonth().split('-').map(Number);
  const options = [year - 1, year, year + 1]
    .flatMap(item => MONTHS.map((name, index) => `${item}-${pad(index + 1)}`))
    .map(month => `<option value="${month}"${month === start ? ' selected' : ''}>${monthName(month)} ${month.slice(0, 4)}</option>`)
    .join('');
  const lengths = Array.from(
    {length: 12},
    (_, index) => `<option value="${index + 1}"${index + 1 === length ? ' selected' : ''}>${index + 1} mois</option>`
  ).join('');
  return `<form class="cal-season-panel" data-season-form><label>Début <select name="seasonStart">${options}</select></label><label>Durée <select name="seasonMonths">${lengths}</select></label><button type="submit" class="primary-button">Enregistrer</button>${button('cal-season-edit', 'Annuler', '', 'link-button')}<p>Les saisons suivantes s’enchaînent toutes seules.</p></form>`;
}

// The months for the page's head, and the body: grid, chosen day, undated events. events: the filtered events, upcoming and past.
// setting: the season (EVENT TDZ); without it, the calendar quarter (endurances).
export function seasonCalendar(
  events: RaceEvent[],
  {
    mineOnly = false,
    canEdit = false,
    setting = state.tdzSeason,
    compactHeader = false,
    renderEntry,
    renderPending,
    preview = false
  }: SeasonOptions = {}
) {
  const months = calendarMonths(setting),
    currentMonth = parisMonth(),
    list = mineOnly ? events.filter((event: RaceEvent) => mySituation(event, {includePast: true})) : events;
  const byDay = entries(list),
    count = (month: string) =>
      [...byDay.entries()].filter(([date]) => date.startsWith(month)).reduce((sum, [, items]) => sum + items.length, 0);
  const away = state.calendarMonth !== currentMonth;
  const tabs = months
    .map(month => {
      const active = month === state.calendarMonth;
      const year = month.slice(0, 4);
      return `<button type="button" class="cal-month${active ? ' on' : ''}${active && away ? ' is-away' : ''}" data-action="cal-month" data-month="${month}" aria-pressed="${active}"><span class="cal-long">${monthName(month).replace(/^./, letter => letter.toUpperCase())}</span><span class="cal-short">${monthName(month, true).replace(/^./, letter => letter.toUpperCase())} <span class="cal-short-year">${year}</span></span> <small>${count(month) || '–'}</small></button>`;
    })
    .join('');
  const shift = (step: number, label: string) =>
    `<button type="button" class="cal-shift" data-action="cal-step" data-step="${step}" aria-label="${label}">${step < 0 ? '‹' : '›'}</button>`;
  const later = undatedEvents(list, {...monthDays(state.calendarMonth), current: !away});
  const legend = [...SIMS.map(sim => [sim.id, sim.short]), ['gridfest', 'Gridfest']]
    .filter(([id]) => list.some((event: RaceEvent) => calendarColor(event) === id || (id === 'stream' && hasMonthStream(event))))
    .map(([id, label]) => `<span class="cal-color sim-${id}">${esc(label)}</span>`)
    .join('');
  const hasMine = list.some((event: RaceEvent) => mySituation(event, {includePast: true}));
  const selected = chosenDay(state.calendarMonth, byDay),
    day = byDay.get(selected) || [];
  const side = (detailRow: number) =>
    `<aside style="--detail-row:${detailRow}" id="cal-selected-day" class="cal-side tdz-agenda" aria-label="${esc(dayTitle(selected))}"><h3 tabindex="-1">${esc(dayTitle(selected))} <small>${day.length} événement${day.length > 1 ? 's' : ''}</small></h3>${day.length ? day.map(renderEntry!).join('') : '<p class="cal-none">Rien ce jour-là.</p>'}</aside>`;
  const pending = later.length
    ? `<section class="cal-pending tdz-agenda"><h3 class="cal-later-title">Dates à confirmer <small>${later.length}</small></h3>${later.map(renderPending!).join('')}</section>`
    : '';
  // The months go up in the page's head, on the line of the other choices (Nathan 2026-11-07: more room for the month).
  const seasonButton = canEdit
    ? button('cal-season-edit', 'Saison', `aria-expanded="${Boolean(state.calendarSeasonOpen)}"`, 'link-button cal-season-button')
    : '';
  const yearBadge = `<span class="cal-year" aria-hidden="true">${esc(state.calendarMonth.slice(0, 4))}</span>`;
  const todayButton = away
    ? button('cal-today', 'Ce mois-ci', 'aria-label="Revenir à ce mois-ci" title="Revenir à ce mois-ci"', 'link-button cal-today')
    : '';
  const head = `<div class="cal-tabs" role="group" aria-label="Mois">${shift(-1, 'Mois précédent')}<div class="cal-months">${tabs}</div>${shift(1, 'Mois suivant')}${yearBadge}${todayButton}${seasonButton}</div>`;
  const footItems = `${legend}${hasMine ? '<span class="cal-legend-me"><b>✓</b> Tu es inscrit</span>' : ''}${compactHeader && seasonButton ? `<span class="cal-season-mobile">${seasonButton}</span>` : ''}`;
  return {
    head,
    body: `<div class="cal${preview ? ' cal-v4' : ''}">
${canEdit && state.calendarSeasonOpen ? seasonPanel(months) : ''}
<div class="cal-body"><div class="cal-main">${grid(state.calendarMonth, byDay, selected, side, preview)}
${footItems ? `<div class="cal-legend">${footItems}</div>` : ''}</div></div>${pending}
</div>`
  };
}
