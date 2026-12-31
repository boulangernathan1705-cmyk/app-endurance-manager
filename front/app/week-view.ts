import {hasPlace} from '../../shared/solo-entry.ts';
import type {Crew, Departure, EventStart, RaceEvent, Registration, Row} from '../types.ts';
import {trackFlag} from '../../shared/circuit-flags.ts';
import {shortCircuitName, calendarWeather, calendarOwnEntry, startsWithoutCrew} from '../calendar-card-labels.ts';
import {afterRaceBox, afterRaceCard, loadAfterRace} from './after-race.ts';
import {commitStaticHtml} from './static-render.ts';
import {
  fusedTdzHome,
  homeView,
  homeViewSwitch,
  homeWeekNav,
  homeFilters,
  homeFilterBar,
  selectHomeFilter,
  filterHomeEvents,
  homePriority,
  homeAdvanced,
  homeAdvancedPanel,
  shortWeekRange,
  hasActiveHomeFilters
} from './tdz-home-state.ts';
import {timeAttackHomeCard} from './time-attack-preview.ts';
import {SIDE_LINES, SIM_NAME, hour, hoursOf, myRacesBox, sideHead, sideMore, simOf, when} from './my-races.ts';
import {
  enduranceArtwork,
  enduranceCardDuration,
  enduranceCardIdentity,
  enduranceSim,
  endurancePreviewClass,
  enduranceStartIcon,
  eventBackdrop
} from '../endurance-card.ts';
// « Accueil » (audit R25 + R26): the week at a glance, the pilot's next race beside it (none if signed up nowhere), and
// for those who may create races the « event » and « stream » buttons. The week: Monday to Sunday (Paris), every start of the community: its events (every simulator,
// Gridfest, streams) and the endurances of LMU and iRacing together. A view only: a click opens the race's own page
// (the other simulator's races in its own space), nothing is entered here. On a phone the days follow each other in
// a list.
import {calendarType} from './season-calendar.ts';
import {app, state, esc, button, notifyRender, activeGame, can, otherGameEndurances, loadArchive, siteBadge, tdzEvent} from './core.ts';
import {gameForEvent} from '../../shared/catalog.ts';
import {isSolo, isOfficialSolo, eventAccessLogo, eventFlag, soloCardMeta, streamPanel, eventCircuitName} from './solo.ts';
import {calendarEventsWithStreams, departureCalendarStreams} from '../calendar-streams.ts';
import {isStream, streamDetails, streamJoin, streamSpan, streamPlatform, streamUrl} from '../../shared/stream.ts';
import {calCard, RANK_LABEL} from './race-card.ts';
import {trackOutline} from './solo-look.ts';
import {streamMark} from './stream-mark.ts';
import {isGrindfest} from '../../shared/grindfest.ts';
import {simForEvent, SIMS, simCatalog, isTraining, trainingSpan} from '../../shared/catalog.ts';
import {parisDay, undatedEvents, weekStart, weekDays, type DayItem} from '../week-days.ts';
import {durationLabel} from '../../shared/duration.ts';
import {TRACK_LIMITS} from '../../shared/catalog.ts';
import {crewStarts} from './crews-page.ts';
import {eventHref} from '../event-links.ts';
import {communityTag, foreignSite, siteEventHref, badge as categoryBadge} from './core.ts';
import {soloEventCounts} from '../solo-card-counts.ts';
import {streamersOf} from '../../shared/grindfest.ts';
import {streamerLogo} from './grindfest.ts';

const DAY = 86400000;
const dateOf = (day: number) => new Date(day * DAY);
export {otherGameEvent} from './core.ts';
export function otherEndurances(
  onLoad = () => {
    if (state.page === 'week') renderWeek();
  }
) {
  return otherGameEndurances('calendar', onLoad);
}
const dayName = new Intl.DateTimeFormat('fr-FR', {timeZone: 'UTC', weekday: 'long'});
const dayShort = new Intl.DateTimeFormat('fr-FR', {timeZone: 'UTC', weekday: 'short', day: 'numeric'});
const monthDayRaw = new Intl.DateTimeFormat('fr-FR', {timeZone: 'UTC', day: 'numeric', month: 'long'});
// « 1er novembre », as written in French.
const monthDay = {format: (date: Date) => monthDayRaw.format(date).replace(/^1 /, '1er ')};
const clock = new Intl.DateTimeFormat('fr-FR', {timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit'});

// What kind of race a start is: the colour of its block and the filter it answers to.
export function kindOf(event: RaceEvent) {
  if (isStream(event)) return {key: 'stream', label: 'Stream'};
  if (isGrindfest(event)) return {key: 'gridfest', label: 'Gridfest'};
  if (isOfficialSolo(event)) return {key: 'endurance', label: 'Solo'};
  if (isSolo(event))
    return {
      key: 'event',
      label:
        event.details?.type ||
        (event.site && !event.official ? (event.site.eventTdz ? 'EVENT TDZ' : 'EVENT SOLO') : state.soloLabel) ||
        'Event'
    };
  return {key: 'endurance', label: 'Endurance'};
}
// Every start of the week, by day, each with the kind of its race.
export const weekStarts = (events: RaceEvent[], monday: number) =>
  weekDays(events, monday, {includeArchived: true}).map(day => ({
    ...day,
    items: day.items.map(item => ({
      ...item,
      kind: kindOf(item.event),
      pending: item.starts.every(start => start.departure.hideClock === true)
    }))
  }));

// A small outline weather icon, with the original forecast in the accessible label.
const WEATHER_ICONS: Record<string, string> = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/>',
  dry: '<path d="M12 3C9 7 6 10 6 14a6 6 0 0 0 10 4.5M18 14c0-3-2-6-4-9M3 3l18 18"/>',
  cloud: '<path d="M6 17a4 4 0 1 1 1-7.9 6 6 0 0 1 11 .9 3.5 3.5 0 1 1 0 7H6Z"/>',
  storm: '<path d="M6 14a4 4 0 1 1 1-7.9 6 6 0 0 1 11 .9 3.5 3.5 0 1 1 0 7H6Zm7-1-4 5h4l-2 4"/>',
  rain: '<path d="M6 14a4 4 0 1 1 1-7.9 6 6 0 0 1 11 .9 3.5 3.5 0 1 1 0 7H6Zm3 3-2 4m7-4-2 4m7-4-2 4"/>',
  partly: '<path d="M3 9a4 4 0 0 1 7-3M6 1v2M1 4l2 2M5 18a4 4 0 1 1 1-7.9A6 6 0 0 1 17 11a3.5 3.5 0 1 1 0 7H5Z"/>',
  mixed: '<path d="M3 9a4 4 0 0 1 7-3M6 1v2M1 4l2 2M5 17a4 4 0 1 1 1-7.9A6 6 0 0 1 17 10a3.5 3.5 0 1 1 0 7H5Zm5 3-1 2m6-2-1 2"/>'
};
function weatherIcon(event: RaceEvent, {rich = false} = {}) {
  const weather = calendarWeather(event.details);
  if (!weather) return '';
  const icon = `<svg class="calendar-weather-icon is-${weather.kind}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Météo : ${esc(weather.label)}"><title>${esc(weather.label)}</title>${WEATHER_ICONS[weather.kind]}</svg>`;
  if (!rich) return icon;
  const note = String(event.details?.weatherNote || '').trim();
  return `${icon}<span class="calendar-weather-label">${esc(weather.label)}${note ? ` · ${esc(note)}` : ''}</span>`;
}
const myReg = (departure: Departure) =>
  (departure.availability || []).find((reg: Registration) => reg.mine && reg.status !== 'unavailable') || null;

// The event's logo (OPEN or SAFE of its simulator, Gridfest), as on its card.
// A stream shows its own logo (else the streamer's initials), as on its page.
const logoOf = (event: RaceEvent) =>
  isStream(event)
    ? streamPanel(event)
    : isGrindfest(event)
      ? '<img class="event-access-logo" src="/images/event-access/gridfest-stacked.png" alt="Gridfest" width="308" height="320" loading="lazy" decoding="async">'
      : eventAccessLogo(event);

// When the stream is live, in small, with its link (Nathan 2026-11-02): « 📺 19h45–23h · ▶ Twitch ». A stream has its own
// link; an event the community streams (« Début du stream ») takes the community's stream link. The card is a button: the
// link is a span that opens the stream in a new tab without opening the race.
function eventStreamUrl(event: RaceEvent) {
  // Streamed on another channel than the community's.
  if (event.details?.streamUrl) return event.details.streamUrl;
  return event.site && event.site.id !== state.community?.id ? event.site.streamUrl || '' : state.communityStreamUrl;
}
function streamLine(event: RaceEvent, starts: EventStart[] = []) {
  // An endurance: the start an admin streams (« Je streame ce départ »), with the community's link.
  const streamer = isSolo(event)
    ? null
    : starts.flatMap(start => start.departure.availability || []).find(reg => reg.streamTime && reg.status !== 'unavailable');
  const stream = isStream(event),
    info: Row = streamer
      ? {streamTime: streamer.streamTime, streamEnd: streamer.streamEnd, streamUrl: streamer.streamUrl, foreign: streamer.foreign}
      : stream
        ? streamDetails(event)
        : event.details || {};
  const span = streamSpan(info.streamTime, info.streamEnd);
  if (!span) return '';
  const url = streamUrl(info.streamUrl || (info.foreign ? '' : stream ? info.streamUrl : eventStreamUrl(event))) || '';
  const race = stream && info.raceTime ? ` · 🏁 ${streamSpan(info.raceTime)}` : '';
  const link = url
    ? `<span class="week-stream-link" role="link" tabindex="0" data-stream-url="${esc(url)}">▶ ${esc(streamPlatform(url))}</span>`
    : '';
  return `<span class="week-block-stream"><span>📺 ${esc(span)}${esc(race)}</span>${link}</span>`;
}

// The card's schedule on a phone (Nathan 2026-11-02, option G): one line per moment, start → end: the stream (with its
// link), then the race, each round set or each start of an endurance, without its finish time.
const parisMinutes = (timestamp: number) => {
  const [h, m] = clock.format(timestamp).split(':').map(Number);
  return h * 60 + m;
};
const clockMinutes = (time: string) => {
  const [h, m] = String(time || '')
    .split(':')
    .map(Number);
  return Number.isFinite(h) ? h * 60 + (m || 0) : 0;
};
const shortClock = (time: string) =>
  String(time || '')
    .replace(':', 'h')
    .replace(/h00$/, 'h')
    .replace(/^0(?=\d)/, '');
function calendarStreamIcon(url: string) {
  return `<span class="calendar-platform-link" aria-hidden="true">${streamMark(url)}</span>`;
}
function calendarStreamAttrs(url: string) {
  return url ? ` role="link" tabindex="0" aria-label="Ouvrir ${esc(streamPlatform(url))}" data-stream-url="${esc(url)}"` : '';
}
function calendarStreamLink(url: string) {
  return url ? `<span class="week-stream-link"${calendarStreamAttrs(url)}>${calendarStreamIcon(url)}</span>` : '';
}
function planOf(item: Row, {rich = false, selectedDeparture = false} = {}) {
  const {event, starts, kind} = item,
    stream = isStream(event),
    officialSolo = isOfficialSolo(event),
    rows: Row[] = [];
  // An endurance start a member streams (« Je streame ce départ »): its times come with that registration.
  const streamed = stream
    ? []
    : starts.flatMap((start: Row) =>
        departureCalendarStreams(start.departure).map(entry => {
          const crew = (start.departure.crews || []).find((c: Row) => (c.registrationIds || []).includes(entry.id));
          const crewLabel = entry.calendarCrew?.crew || crew?.name || '';
          const pilots =
            entry.calendarCrew?.pilots ||
            (crew?.registrationIds || [])
              .map((id: string) => (start.departure.availability || []).find((reg: Registration) => reg.id === id)?.name)
              .filter(Boolean);
          return {
            ...entry,
            calendarCrewLabel: crewLabel,
            calendarCrewPilots: pilots,
            calendarDeparture: start.departure.hideClock ? 'à définir' : hour(start.startsAt)
          };
        })
      );
  const info: Row = stream ? streamDetails(event) : event.details || {};
  const streamInfos = [info, ...streamed]
    .filter(item => item.streamTime || item.streamEnd || item.calendarAnnounced)
    .filter(
      (item, index, all) =>
        all.findIndex(
          other =>
            other.streamTime === item.streamTime &&
            other.streamEnd === item.streamEnd &&
            other.name === item.name &&
            other.streamUrl === item.streamUrl &&
            other.calendarStreamId === item.calendarStreamId
        ) === index
    );
  const showCommunityTag = event.official && (state.communities || []).length > 1 && homeAdvanced().communities.length !== 1;
  for (const entry of streamInfos) {
    const url = streamUrl(entry.streamUrl || (entry.foreign ? '' : stream ? info.streamUrl : eventStreamUrl(event))) || '';
    const community = showCommunityTag && entry.community ? communityTag({community: entry.community}) : '';
    rows.push({
      key: clockMinutes(entry.streamTime || entry.streamEnd),
      cls: 'is-stream',
      icon: '📺',
      label: 'Stream',
      from: shortClock(entry.streamTime),
      to: shortClock(entry.streamEnd),
      community,
      name: entry.name || entry.streamerName || '',
      crew: entry.calendarCrewLabel || '',
      crewPilots: entry.calendarCrewPilots || [],
      departure: entry.calendarDeparture || '',
      link: calendarStreamLink(url),
      url
    });
  }
  if (stream) {
    if (info.raceTime) rows.push({key: clockMinutes(info.raceTime), icon: '🏁', label: 'Course', from: shortClock(info.raceTime), to: ''});
  } else {
    const solo = isSolo(event) && !officialSolo,
      rounds = (event.rounds || []).length,
      name = solo ? (/training/i.test(String(kind.label)) ? 'Training' : 'Course') : 'Départ';
    starts.forEach((start: Row, index: number) => {
      const pending = start.departure.hideClock === true;
      const slotPilots =
        rich && !isSolo(event) && starts.length > 1
          ? (start.departure.availability || []).filter((r: Row) => r.status !== 'unavailable').length
          : 0;
      rows.push({
        key: pending ? 1e4 + index : parisMinutes(start.startsAt),
        icon: solo ? '🏁' : '',
        label: solo ? (starts.length > 1 ? `Course ${index + 1}` : name) : '',
        from: pending ? 'à définir' : hour(start.startsAt),
        to: !solo || pending || !start.endsAt ? '' : hour(start.endsAt),
        slotPilots
      });
    });
  }
  if (!rows.length)
    return {
      plan: '<span class="week-block-plan"><span class="calendar-stream-line"></span><span class="calendar-race-line">Horaire à définir</span></span>',
      band: '',
      live: ''
    };
  rows.sort((a, b) => a.key - b.key);
  const time = (row: Row, withSlot = false) =>
    `<span class="week-plan-time"><b>${esc(row.from || '')}</b>${row.to ? ` <i aria-hidden="true">→</i> <b>${esc(row.to)}</b>` : ''}${withSlot && row.slotPilots ? ` <em class="calendar-slot-count" title="${row.slotPilots} inscrit${row.slotPilots > 1 ? 's' : ''}">${row.slotPilots}</em>` : ''}</span>`;
  // On a phone: one line per moment, the stream's link at the end of its own line (Nathan 2026-11-02).
  const streams = rows.filter(row => row.cls === 'is-stream'),
    raceRows = rows.filter(row => row.cls !== 'is-stream');
  const full = raceRows.map(row => [row.label, row.from, row.to ? '– ' + row.to : ''].filter(Boolean).join(' ')).join(' · ');
  const compact = raceRows;
  const line = compact
    .map(
      row => `<span class="week-plan-row" title="${esc([row.label, row.from, row.to].filter(Boolean).join(' '))}">${time(row, true)}</span>`
    )
    .join('');
  const streamRow = streams[0];
  const streamMarkup = streams.length
    ? streams
        .map(
          row =>
            `<span class="calendar-stream-line${row.url ? ' week-stream-link' : ''}"${calendarStreamAttrs(row.url)} title="${esc([row.url && 'Ouvrir ' + streamPlatform(row.url), row.name && `Stream de ${row.name}`, row.departure && `Départ ${row.departure}`, row.crew && `Équipage ${row.crew}`, ...row.crewPilots, [row.from, row.to].filter(Boolean).join(' – ') || 'Horaire à définir'].filter(Boolean).join(' · '))}"><span class="week-plan-row is-stream">${calendarStreamIcon(row.url)}${row.community || ''}<span class="week-plan-time"><b>${esc(row.from && row.to ? `${row.from} – ${row.to}` : row.from || (row.to ? `jusqu’à ${row.to}` : 'Horaire à définir'))}</b></span></span>${selectedDeparture && row.crew ? `<small class="calendar-stream-crew">${esc([/^\d{1,3}$/.test(row.crew) ? `Équipage ${row.crew}` : row.crew, ...new Set([row.name, ...row.crewPilots].filter(Boolean))].join(' · '))}</small>` : ''}</span>`
        )
        .join('')
    : '<span class="calendar-stream-line"></span>';
  const plan = `<span class="week-block-plan${streamRow ? ' has-stream' : ''}">${streamMarkup}<span class="calendar-race-line" title="${esc(full)}">${raceRows.length ? `<span class="calendar-race-label">${isTraining(event) ? '🏁 Entraînement' : isSolo(event) && !officialSolo ? '🏁 Course' : '🏁'}</span><span class="calendar-time-wide" data-departure-count="${raceRows.length}">${line}${raceRows.length > compact.length ? `<span class="calendar-more">+${raceRows.length - compact.length}</span>` : ''}</span>${selectedDeparture ? '' : `<span class="calendar-time-narrow">${time(raceRows[0], false)}${raceRows.length > 1 ? ` <span class="calendar-more">+${raceRows.length - 1}</span>` : ''}</span>`}${weatherIcon(event, {rich})}` : ''}</span></span>`;
  // On a computer (option P1): the race's times in the coloured band on top, the start big; the stream in its own
  // purple line with its link on the same line.
  const live = rows.find(row => row.cls === 'is-stream'),
    races = rows.filter(row => row !== live),
    shown = races.length ? races : [live!];
  const band = `<span class="week-block-band${shown.length > 1 ? ' is-many' : ''}">${shown.map(row => `<span><b>${esc(row.from || '')}</b>${row.to ? `<small> → ${esc(row.to)}</small>` : ''}</span>`).join('')}</span>`;
  const pill =
    live && races.length
      ? `<span class="week-block-live"><i aria-hidden="true"></i><b>${esc(live.from || '')}${live.to ? ` → ${live.to}` : ''}</b>${live.link || ''}</span>`
      : '';
  return {plan, band, live: pill};
}
// « dans 3 h », « dans 20 min », « en cours »: how long before the day's next start, on today's heading.
export function soonOf(items: Row[], now: number) {
  if (
    items.some((item: Row) =>
      item.starts.some(
        (start: Row) => start.departure.hideClock !== true && start.startsAt <= now && (start.endsAt || start.startsAt) >= now
      )
    )
  )
    return 'en cours';
  const next = items
    .flatMap((item: Row) => item.starts)
    .filter((start: Row) => start.departure.hideClock !== true && start.startsAt > now)
    .map((start: Row) => start.startsAt)
    .sort((a: number, b: number) => a - b)[0];
  if (!next) return '';
  const minutes = Math.round((next - now) / 60000);
  return minutes < 60 ? `dans ${Math.max(minutes, 1)} min` : `dans ${Math.round(minutes / 60)} h`;
}

const LIST_EVENT_TYPES: Record<string, string> = {special: 'Spéciale', lmu: 'Championnat', private: 'Privée'};
function listRaceMeta(event: RaceEvent, solo: boolean, stream: boolean) {
  if (stream) return '';
  const parts = [];
  if (!solo) {
    const info = event.details || {};
    if (TRACK_LIMITS[info.trackLimits || '']) parts.push(info.trackLimits === 'strict' ? 'Limites strictes' : 'Limites normales');
    if (info.tyres) parts.push(esc(`${info.tyres} pneus`));
    if (info.grid) parts.push(esc(`${info.grid} voitures`));
    if (typeof info.fairShare === 'boolean') parts.push(`Fair share : ${info.fairShare ? 'oui' : 'non'}`);
  } else if (simForEvent(event) !== 'acrally') {
    const rounds = event.rounds || [];
    if (rounds.length > 1) {
      const tracks = rounds
        .map((r: Row) => [r.circuit, shortCircuitName(r.circuit, eventCircuitName(event, r.circuit))])
        .filter(([, name]: string[]) => name);
      if (tracks.length) parts.push(tracks.map(([id, name]: string[]) => trackFlag(id) + esc(name)).join(' · '));
    } else {
      const round = rounds[0] || {durationMinutes: event.durationMinutes};
      if (Number(round.practice) > 0) parts.push(`Essais ${durationLabel(round.practice)}`);
      if (Number(round.qualifying) > 0) parts.push(`Qualifs ${durationLabel(round.qualifying)}`);
      if (Number(round.durationMinutes) > 0) parts.push(`Course ${durationLabel(round.durationMinutes)}`);
    }
  }
  return parts.length ? `<span class="calendar-list-meta">${parts.map(html => `<span>${html}</span>`).join('')}</span>` : '';
}
function enduranceCategoryCounts(starts: EventStart[]) {
  const byCategory = new Map();
  for (const {departure} of starts) {
    for (const reg of departure.availability || []) {
      if (reg.status === 'unavailable' || !reg.category) continue;
      if (!byCategory.has(reg.category)) byCategory.set(reg.category, new Set());
      byCategory.get(reg.category).add(reg.participantId || reg.id);
    }
  }
  return new Map([...byCategory].map(([cat, set]) => [cat, set.size]));
}
function enduranceCrewHint(starts: EventStart[]) {
  let openCrews = 0;
  const assigned = new Set(),
    allPilots = new Set();
  for (const {departure} of starts) {
    const assignedRegIds = new Set();
    for (const crew of departure.crews || []) {
      if (!crew.gameEntered) openCrews++;
      for (const id of crew.registrationIds || []) assignedRegIds.add(String(id));
    }
    for (const reg of departure.availability || []) {
      if (reg.status === 'unavailable') continue;
      const key = String(reg.participantId || reg.id);
      allPilots.add(key);
      if (assignedRegIds.has(String(reg.id))) assigned.add(key);
    }
  }
  const soloPilots = [...allPilots].filter(key => !assigned.has(key)).length;
  const parts = [
    openCrews ? `${openCrews} équipage${openCrews > 1 ? 's' : ''} à rejoindre` : '',
    soloPilots ? `${soloPilots} pilote${soloPilots > 1 ? 's' : ''} seul${soloPilots > 1 ? 's' : ''}` : ''
  ].filter(Boolean);
  return parts.length ? `<span class="calendar-list-crew-hint">${esc(parts.join(' · '))}</span>` : '';
}

// A Daily or a championship round the streamer races with the community (shared/stream.ts, details.join): the race's own
// card, as on Courses Solo, with his stream and the pilots who come along (Nathan 2026-12-21). Its outline is the game's,
// as every event's; the SR asked is written on it (Nathan 2026-12-22).
function joinedRaceCard({event, startsAt, endsAt, mine, pilots}: Row, join: any, now: number) {
  const {streamTime, streamEnd, streamerName, raceTime, streamUrl: channel} = streamDetails(event),
    end = endsAt || startsAt,
    url = streamUrl(channel) || '';
  const label = `${hour(startsAt)} · ${event.name}${mine ? ' · tu es inscrit' : ''}`;
  return calCard({
    item: {circuit: join.circuitId || ''},
    rank: join.rank,
    kind: JOIN_KINDS[join.kind],
    sr: RANK_LABEL[join.rank] || '',
    extra: ` is-joined${mine ? ' is-mine' : ''}${end < now ? ' is-past' : startsAt <= now ? ' is-live' : ''}`,
    attrs: `data-action="open" data-id="${esc(event.id)}" aria-label="${esc(label)}"`,
    name: join.race || event.name,
    track: join.circuit || 'Circuit à voir en stream',
    flag: trackFlag(join.circuitId || join.circuit),
    list: String(join.category || '')
      .split(', ')
      .filter(Boolean),
    meta: [],
    // His stream, violet and clickable as on every card, then the official start he takes.
    when: `<span class="calendar-stream-line${url ? ' week-stream-link' : ''}"${calendarStreamAttrs(url)} title="${esc(`Stream${streamerName ? ` de ${streamerName}` : ''}`)}"><span class="week-plan-row is-stream">${calendarStreamIcon(url)}<span class="week-plan-time"><b>${esc([streamTime, streamEnd].filter(Boolean).map(shortClock).join(' – '))}</b></span></span></span>${raceTime ? `<span class="calendar-race-line"><span class="calendar-race-label">🏁 Départ officiel</span><span class="week-plan-time"><b>${esc(shortClock(raceTime))}</b></span></span>` : ''}`,
    stream: true,
    after: `${pilots} pilote${pilots !== 1 ? 's' : ''} avec ${streamerName ? esc(streamerName) : 'le streamer'}${mine ? '<span class="week-chip is-ok">✓ Inscrit</span>' : ''}`
  });
}
const JOIN_KINDS: Record<string, string> = {daily: 'Daily', weekly: 'Hebdo', championship: 'Championnat'};

export function block(item: Row, now: number, {rich = false, selectedDeparture = false} = {}) {
  const {event, startsAt, endsAt, kind, mine, pilots, pending, starts} = item;
  const join = streamJoin(event);
  if (join) return joinedRaceCard(item, join, now);
  const past = !pending && !starts.some((start: Row) => start.departure.hideClock) && (endsAt || startsAt) < now,
    solo = isSolo(event),
    officialSolo = isOfficialSolo(event),
    trackCard = !solo || officialSolo,
    stream = isStream(event);
  const live =
    !pending &&
    starts.some((start: Row) => start.departure.hideClock !== true && start.startsAt <= now && (start.endsAt || start.startsAt) >= now);
  // Several starts the same day: one card with every start time, no end time (Nathan 2026-11-01).
  const several = starts.length > 1;
  // Each time in its own span: on a phone they stack in the time column, on a computer they follow each other.
  // Simulator on top, then the start time(s), the name and its circuit: no end time, the circuit tells the weekend's
  // many endurances apart (Nathan 2026-11-01).
  // An event with several rounds says so in its chips, with the pilots (« 2 manches · 11 pilotes »).
  const roundsChip =
    solo && !officialSolo && !stream && simForEvent(event) !== 'acrally' && (event.rounds || []).length > 1
      ? `${event.rounds.length} manches`
      : '';
  const circuit =
    stream || roundsChip
      ? ''
      : solo && !officialSolo
        ? soloCardMeta(event).replace('Circuit à préciser', '')
        : esc(
            simCatalog(event.otherGame || gameForEvent(event) || activeGame)?.circuits.find(item => item.id === event.circuit)?.name || ''
          );
  const trackKey = solo && !officialSolo ? (event.rounds?.[0]?.circuit ?? event.circuit) : event.circuit;
  const fullName =
    solo && !officialSolo
      ? eventCircuitName(event, trackKey)
      : simCatalog(event.otherGame || gameForEvent(event) || activeGame)?.circuits.find(item => item.id === trackKey)?.name;
  const shortCircuit =
    stream || roundsChip || simForEvent(event) === 'acrally' ? circuit : esc(shortCircuitName(trackKey, fullName) || '') || circuit;
  const sim = solo
    ? stream
      ? ''
      : SIMS.find(item => item.id === simForEvent(event))?.short || ''
    : SIM_NAME[event.otherGame || activeGame];
  // Endurances and official solo races share the compact simulator/duration header; community logos stay unchanged.
  const enduSim = event.otherGame || (officialSolo ? simForEvent(event) : gameForEvent(event) || activeGame);
  const badge = solo && !officialSolo ? kind.label : '',
    logo = solo && !officialSolo ? logoOf(event) : '';
  // Who is there: the crews of an endurance, else its pilots (Nathan 2026-11-01, option B).
  const crews = solo ? 0 : starts.reduce((sum: number, start: Row) => sum + (start.departure.crews || []).length, 0);
  // A grouped day may contain several own registrations: prefer an actual crew
  // over an unassigned registration on another departure.
  const ownEntry = calendarOwnEntry(starts, solo);
  const assigned = ownEntry?.crew ? {...ownEntry, crew: ownEntry.crew} : null;
  // In a crew on one start, still without one on another of the same day: both are said (Nathan 2026-12-23).
  const lonely = assigned ? startsWithoutCrew(starts, now) : [];
  const lonelyChip = lonely.length
    ? `<span class="week-chip is-alert">${esc(lonely.map(start => (start.departure.hideClock ? 'horaire à définir' : hour(Number(start.departure.startsAt)))).join(', '))} sans équipage</span>`
    : '';
  const ownCar = rich && assigned?.crew?.car ? `<span class="calendar-own-car"> · ${esc(assigned.crew.car)}</span>` : '';
  const waiting = solo && ownEntry && !hasPlace(ownEntry.reg, event.rounds);
  const situation =
    !mine || !ownEntry
      ? ''
      : solo
        ? waiting
          ? '<span class="week-chip is-warn">Liste d’attente</span>'
          : '<span class="week-chip is-ok">✓ Inscrit</span>'
        : assigned
          ? `<span class="week-chip is-ok" title="Ton équipage">✓ ${esc(assigned.crew.name)}${ownCar} · ${esc(hoursOf(assigned.departure, assigned.reg, event))}</span>${lonelyChip}`
          : '<span class="week-chip is-alert" title="Ton inscription personnelle">Tu es sans équipage</span>';
  const forecast = calendarWeather(event.details);
  const label = `${pending ? 'Horaire à définir' : several ? starts.map((start: Row) => (start.departure.hideClock ? 'à définir' : hour(start.startsAt))).join(', ') : hour(startsAt)} · ${event.name}${forecast ? ' · Météo : ' + forecast.label : ''}${waiting ? ' · en liste d’attente' : mine ? ' · tu es inscrit' : ''}`;
  // An event takes its simulator's colour, as its card on the events page (Nathan 2026-11-01).
  const sim2 = trackCard ? ` is-${enduSim}` : kind.key === 'event' ? ` sim-${simForEvent(event)}` : stream ? ' sim-stream' : '';
  // Keep the kind for format-specific details. TDZ race artwork follows the simulator; a stream takes the same card,
  // in the streams' colour (Nathan 2026-11-29).
  const tdzArtwork = (tdzEvent(event) && kind.key === 'event') || stream ? ' tdz-event-artwork' : '';
  const type = trackCard
    ? event.eventType === 'special'
      ? 'special'
      : event.eventType === 'lmu'
        ? 'championnat'
        : ''
    : tdzEvent(event) || isGrindfest(event) || stream
      ? calendarType(event)
      : '';
  const rawBackdrop = tdzArtwork && !stream ? eventBackdrop(event) : null;
  const backdrop = rawBackdrop?.panorama ? rawBackdrop : null;
  const panorama = trackCard ? endurancePreviewClass(event, enduSim) : '';
  const cls = `week-block calendar-universal-card is-${kind.key}${sim2}${panorama}${tdzArtwork}${backdrop ? ' has-tdz-preview' : ''}${type ? ` t-${type}` : ''}${mine ? ' is-mine' : ''}${past ? ' is-past' : ''}${live ? ' is-live' : ''}`;
  const previewStyle = backdrop ? ` style="--tdz-preview-pano:url('${esc(backdrop.panorama)}')"` : '';
  // Multi-start cards and special details may grow: never hide an actual start.
  const simple =
    starts.length === 1 &&
    !stream &&
    !isTraining(event) &&
    !event.details?.streamTime &&
    !starts.some((s: Row) => departureCalendarStreams(s.departure).length) &&
    !mine;
  const foreign = foreignSite(event),
    departureId = selectedDeparture ? item.departure?.id : null;
  const destination = departureId ? {departureId} : {};
  const open = foreign
    ? `<a class="${cls}" data-id="${esc(event.id)}" href="${esc(siteEventHref(event, event.otherGame || gameForEvent(event), destination))}" aria-label="${esc(label)}" data-week-simple="${simple}"${previewStyle}>`
    : event.otherGame
      ? `<a class="${cls}" data-id="${esc(event.id)}" href="${esc(eventHref(event.otherGame, event.id, destination))}" aria-label="${esc(label)}" data-week-simple="${simple}"${previewStyle}>`
      : `<button type="button" class="${cls}" data-action="open" data-id="${esc(event.id)}"${departureId ? ` data-departure="${esc(departureId)}"` : ''} aria-label="${esc(label)}" data-week-simple="${simple}"${previewStyle}>`;
  // « LMU · Training », « iRacing · Endurance », « Stream »: above the name on a phone.
  const access = tdzEvent(event) && solo && !stream ? (event.access === 'safe' ? 'SAFE' : 'OPEN') : '';
  const kindLine = [sim, solo ? kind.label : 'Endurance', access]
    .filter(Boolean)
    .filter((text, index, list) => list.findIndex(other => String(other).toLowerCase() === String(text).toLowerCase()) === index)
    .join(' · ');
  const plan = planOf(item, {rich, selectedDeparture});
  const community = event.official ? siteBadge(event, {official: true}) : communityTag({community: event.site || state.community});
  const cats = [
    ...new Set<string>(
      solo
        ? (event.rounds || []).flatMap((r: Row) =>
            r.randomCategory ? ['Aléatoire'] : r.categories?.length ? r.categories : [r.category].filter(Boolean)
          )
        : event.categories || []
    )
  ];
  const dayDepartures = starts.map((s: Row) => ({...s.departure, startsAt: s.startsAt}));
  const {confirmed} = solo && !stream ? soloEventCounts({...event, departures: dayDepartures}, {archived: true, now}) : {confirmed: 0};
  const allStreamers = isGrindfest(event) ? streamersOf(event) : [];
  const catCounts = rich && !solo ? enduranceCategoryCounts(starts) : null;
  const compactCategory = (cat: string) =>
    categoryBadge(cat, solo && ['lmu', 'iracing'].includes(simForEvent(event)) ? simForEvent(event) : enduSim, {
      compact: true,
      count: catCounts?.get(cat) || null
    });
  const categoryLine = allStreamers.length
    ? `<span class="calendar-card-streamers" title="${esc(allStreamers.map(s => s.name).join(' · '))}">${allStreamers
        .slice(0, 3)
        .map(s => streamerLogo(s))
        .join('')}${allStreamers.length > 3 ? ` +${allStreamers.length - 3}` : ''}</span>`
    : cats.length
      ? `<span class="calendar-card-categories" title="${esc(cats.join(' · '))}">${cats.map(compactCategory).join('')}</span>`
      : '';
  const facts = stream
    ? ''
    : solo
      ? `${confirmed} participant${confirmed !== 1 ? 's' : ''}`
      : `${pilots} pilote${pilots !== 1 ? 's' : ''}${crews ? ` · ${crews} équipage${crews !== 1 ? 's' : ''}` : ''}`;
  const rally =
    simForEvent(event) === 'acrally' && event.details?.rallyEstimatedMinutes ? `~${event.details.rallyEstimatedMinutes} min` : '';
  const extra = [roundsChip, rally, past && 'Terminé', stream && streamDetails(event).description].filter(Boolean).join(' · ');
  const liveStatus = live ? '<span class="week-chip is-live">● En cours</span>' : '';
  const listEventType =
    rich && trackCard && !event.official && LIST_EVENT_TYPES[event.eventType]
      ? `<span class="calendar-list-event-type is-${esc(event.eventType)}">${esc(LIST_EVENT_TYPES[event.eventType])}</span>`
      : '';
  const richMeta = rich ? listRaceMeta(event, solo, stream) : '';
  const crewHint = rich && !solo && !past ? enduranceCrewHint(starts) : '';
  const mark = logo ? `<span class="week-block-logo">${logo}</span>` : badge ? `<span class="week-badge">${esc(badge)}</span>` : '';
  // On a phone the card is an agenda row: the time on the left, the logo (or length) on the right, the rest between
  // them (Nathan 2026-11-01, option B); on a computer the body's lines follow the head as before.
  // The events of TDZ: their circuit behind the logo, in the colour of the simulator. A stream keeps its own background.
  const head = backdrop
    ? `<span class="week-block-head has-backdrop${backdrop.night ? ' is-night' : ''}" style="--backdrop:url('${esc(backdrop.photo)}')">`
    : '<span class="week-block-head">';
  return `${open}
    ${trackCard ? enduranceArtwork(event, enduSim) : `${head}<span class="week-block-sim">${esc(sim)}</span>${mark || '<span class="week-badge">🏁</span>'}</span>`}
    <span class="week-block-body">
      <span class="calendar-card-top"><span class="calendar-card-identity">${community}<span class="calendar-card-type">${trackCard ? enduranceCardIdentity(event, enduSim) : esc(kindLine)}</span>${listEventType}${liveStatus}</span>${trackCard ? enduranceCardDuration(event) : ''}</span>
      <span class="calendar-card-main"><span class="week-block-title"><span translate="no" class="week-block-name${event.name.length > 30 ? ' is-long-title' : ''}" title="${esc(event.name)}">${esc(event.name)}</span>
      ${circuit ? `<span class="week-block-circuit" title="${circuit}"><span class="week-circuit-short">${simForEvent(event) === 'acrally' ? '' : trackFlag(trackKey)}${shortCircuit}</span></span>` : stream ? `<span class="week-block-circuit">${esc([streamDetails(event).streamerName, streamDetails(event).activity].filter(Boolean).join(' · '))}</span>` : ''}</span>
      <span class="calendar-card-detail">${categoryLine}${extra ? `<span class="calendar-card-extra" title="${esc(extra)}">${esc(extra)}</span>` : ''}</span>${richMeta}</span>
      <span class="week-endurance-schedule">${plan.plan}</span>
      ${trackCard ? trackOutline(event.circuit) : ''}
      ${facts || situation || crewHint ? `<span class="week-block-facts"${facts ? ` title="${esc(facts)}"` : ''}>${facts ? `<span class="calendar-card-count"><svg class="calendar-count-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M15 3.13a4 4 0 0 1 0 7.75"/><circle cx="9" cy="7" r="4"/></svg>${esc(facts)}</span>` : ''}${crewHint}${situation}</span>` : ''}
    </span>
  ${foreign || event.otherGame ? '</a>' : '</button>'}`;
}

// Both layouts use CSS natural heights. Clear any old inherited measurement
// after an in-place render; no viewport resize measurement is needed.
export function fitCalendarCards(root = app) {
  if (!root?.querySelectorAll) return;
  for (const scope of root.querySelectorAll('.home-week,.event-agenda.tdz-agenda')) scope.style.removeProperty('--calendar-equal-height');
}

export function pendingCalendarCard(event: RaceEvent, now: number, options = {}) {
  const departure: Departure = {...(event.departures?.[0] || ({} as Departure)), hideClock: true};
  const start = {departure, startsAt: now, endsAt: null};
  return block(
    {
      event,
      departure,
      startsAt: now,
      endsAt: null,
      kind: kindOf(event),
      mine: Boolean(myReg(departure)),
      pilots: (departure.availability || []).filter((r: Row) => r.status !== 'unavailable').length,
      pending: true,
      starts: [start]
    },
    now,
    options
  );
}

if (typeof document !== 'undefined') {
  const openStream = (event: MouseEvent | KeyboardEvent) => {
    const link = event.target!.closest?.('[data-stream-url]');
    if (!link) return;
    if (event instanceof KeyboardEvent && event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    event.stopPropagation();
    window.open(link.dataset.streamUrl, '_blank', 'noopener,noreferrer');
  };
  document.addEventListener('click', openStream, true);
  document.addEventListener('keydown', openStream, true);
}

const FILTERS = [
  ['all', 'Tout'],
  ['mine', 'Mes courses'],
  ['lmu', 'Endurance LMU'],
  ['iracing', 'Endurance iRacing'],
  ['event', 'Events']
];
// Several filters at once (Nathan 2026-11-02): the kinds ticked add up (« Events » + « Endurance LMU »), « Mes courses »
// keeps only the pilot's own among them; none ticked = « Tout ». The choice is kept in this browser.
const FILTERS_KEY = 'em_week_filters';
const kindKey = (item: Row) => (item.kind.key === 'endurance' ? simOf(item.event) : 'event');
// A streamed endurance (« Je streame ce départ ») is also a stream: « Events » keeps it (Nathan, 2026-11-08).
const streamedItem = (item: Row) =>
  item.kind.key === 'endurance' && item.starts.some((start: Row) => departureCalendarStreams(start.departure).length);
const keep = (item: Row, chosen: Set<string>) =>
  (!chosen.has('mine') || item.mine) &&
  (![...chosen].some(key => key !== 'mine') ||
    chosen.has(kindKey(item)) ||
    (chosen.has('event') && streamedItem(item)) ||
    (chosen.has('stream') && (item.kind.key === 'stream' || streamedItem(item) || Boolean(item.event.details?.streamTime))));
export function weekFilters() {
  if (fusedTdzHome()) return homeFilters();
  if (!(state.weekFilters instanceof Set)) {
    let saved = [];
    try {
      saved = JSON.parse(localStorage.getItem(FILTERS_KEY) || '[]');
    } catch {}
    state.weekFilters = new Set(
      (Array.isArray(saved) ? saved : []).filter(key => FILTERS.some(([known]) => known === key && key !== 'all'))
    );
  }
  return state.weekFilters;
}
export function toggleWeekFilter(key: string) {
  if (fusedTdzHome()) {
    selectHomeFilter(key);
    return;
  }
  const chosen = weekFilters();
  if (key === 'all') chosen.clear();
  else if (chosen.has(key)) chosen.delete(key);
  else chosen.add(key);
  try {
    localStorage.setItem(FILTERS_KEY, JSON.stringify([...chosen]));
  } catch {}
}

// « Équipages à former » (organisers): the starts where pilots wait for a crew or ask for one, and the way to the
// « Équipages » page (Nathan 2026-11-01).
function crewsBox() {
  if (!can('crews')) return '';
  const starts = crewStarts().filter(start => start.alone.length || start.requests.length);
  const row = (start: Row) =>
    `<li>${button('crews-page', `<span><strong>${eventFlag(start.event)}${esc(start.event.name)}</strong><small>${esc(when(start.startsAt))}${start.departure.hideClock ? '' : ` · ${esc(hour(start.startsAt))}`}</small></span><span class="week-chip ${start.requests.length ? 'is-warn' : 'is-alert'}">${start.requests.length ? `${start.requests.length} demande${start.requests.length > 1 ? 's' : ''}` : `${start.alone.length} seul${start.alone.length > 1 ? 's' : ''}`}</span>`, `data-departure="${esc(start.departure.id)}" data-game="${esc(gameForEvent(start.event))}"`, 'home-crews-row')}</li>`;
  const count = starts.length;
  // Every pilot has a crew: no box, « Équipages » stays in the menu.
  if (!count) return '';
  const compact = button(
    'crews-page',
    `<span><strong>Équipages à former</strong></span><span class="week-chip is-warn">${count} à traiter ›</span>`,
    '',
    'home-crews-row home-crews-compact'
  );
  return `<aside class="side-box home-crews-box">${compact}${sideHead('Équipages à former', button('crews-page', sideMore(count), '', 'side-box-link'))}
    <ul>${starts.slice(0, SIDE_LINES).map(row).join('')}</ul></aside>`;
}

export function homeSideBox(all: RaceEvent[], now: number) {
  const side = myRacesBox(all, now) + crewsBox() + timeAttackHomeCard() + afterRaceBox();
  return side ? `<div class="home-side">${side}</div>` : '';
}
export function weekQuietBanner(filteredQuiet: boolean) {
  return `<p class="week-quiet-banner" role="status"><span>${filteredQuiet ? 'Aucune course ne correspond aux filtres cette semaine.' : 'Aucune course prévue cette semaine.'}</span>${filteredQuiet ? button('week-reset-filters', 'Effacer les filtres', '', 'secondary-button') : button('week', 'Voir la semaine suivante →', 'data-offset="1"', 'secondary-button')}</p>`;
}

// The home view composes the optional TDZ month/list and advanced filters. Register those renderers
// from home-view rather than importing it here: the weekly calendar remains an independent module.
let tdzViews: any;
export function configureTdzViews(views: any) {
  tdzViews = views;
}

// What « Partager la semaine » draws (front/app/share-window.ts): the races shown, but those of the other communities.
let shared: {monday: number; items: DayItem[]} = {monday: 0, items: []};
export const sharedWeek = () => shared;

export function renderWeek(message = '') {
  if (state.access !== 'member') {
    state.page = 'home';
    return;
  }
  state.page = 'week';
  state.currentEventId = null;
  if (fusedTdzHome() && tdzViews && homeView() !== 'week') {
    tdzViews.renderCalendar(message);
    return;
  }
  const offset = Number(state.weekOffset) || 0,
    chosen = new Set([...weekFilters()].filter(key => key !== 'event' || state.soloVisible)),
    now = Date.now();
  const monday = weekStart(now, offset),
    today = parisDay(now);
  // The upcoming list keeps races until a day after their last start: a week reaching further back (its Monday,
  // or any earlier week) also needs the archive, loaded once as for the month, so its finished races stay listed.
  // What is still loading draws the week again: the message just shown stays.
  const rerender = () => {
    if (state.page === 'week') renderWeek(message);
  };
  const past = monday * DAY < now - DAY;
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
    ...new Map(
      [...state.events, ...otherEndurances(rerender), ...(past ? otherGameEndurances('week-archive', rerender, 'archived') : [])].map(
        event => [event.id, event]
      )
    ).values()
  ];
  const all = calendarEventsWithStreams(races);
  const tdz = fusedTdzHome();
  const priority = (item: Row) => homePriority({...item.event, departures: item.starts.map((start: Row) => start.departure)});
  const days = weekStarts(tdz ? filterHomeEvents(all) : all, monday).map(day => {
    const items = day.items.filter(item => tdz || keep(item, chosen));
    // Stable sort preserves the existing chronological order within each group.
    if (state.soloVisible) items.sort((a, b) => priority(a) - priority(b));
    return {...day, items};
  });
  const range = `du ${monthDay.format(dateOf(monday))} au ${monthDay.format(dateOf(monday + 6))}`;
  const filters = FILTERS.filter(([key]) => key !== 'event' || state.soloVisible)
    .map(([key, label]) =>
      button(
        'week-filter',
        `${key === 'all' ? '' : '<i aria-hidden="true"></i>'}${label}`,
        `data-filter="${key}" aria-pressed="${key === 'all' ? !chosen.size : chosen.has(key)}"`,
        `event-filter-button week-filter is-${key}`
      )
    )
    .join('');
  // Finished races remain visible in their original day, just like upcoming races.
  const hasItems = days.some(day => day.items.length);
  const shown = days.map(day => ({
    ...day,
    shown: day.items,
    soon: day.day === today ? soonOf(day.items, now) : '',
    weight: day.items.length ? 1 : 0.3
  }));
  shared = {monday, items: days.flatMap(day => day.items.filter(item => !foreignSite(item.event)))};
  const shareWeek = shared.items.length
    ? `<p class="week-share">${button('share-week', '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3m-5 5 5-5 5 5M4 13v7h16v-7"/></svg>Partager la semaine', '', 'secondary-button')}</p>`
    : '';
  const columns = shown
    .map(
      day => `<section class="week-day${day.day === today ? ' is-today' : ''}${day.day < today ? ' is-past' : ''}${day.items.length ? '' : ' is-empty'}${day.shown.length > 2 ? ' is-busy' : ''}" aria-labelledby="week-day-${day.day}">
      <h3 class="week-day-head" id="week-day-${day.day}"><span class="week-day-top"><span class="week-day-name">${esc(dayName.format(dateOf(day.day)))}</span>${day.shown.length > 1 ? `<span class="week-day-count" aria-label="${day.shown.length} courses">${day.shown.length}</span>` : ''}</span><span class="week-day-sub"><small>${esc(monthDay.format(dateOf(day.day)))}</small>${day.day === today ? `<span class="week-today">Aujourd’hui${day.soon ? `<span class="week-soon"> · ${esc(day.soon)}</span>` : ''}</span>` : ''}</span></h3>
      <div class="week-day-list">${day.shown.map(item => afterRaceCard(item.event, block(item, now), {departures: item.starts.map(start => start.departure), now})).join('')}${day.items.length ? '' : '<p class="week-empty">—</p>'}</div>
    </section>`
    )
    .join('');
  const widths = shown.map(day => `minmax(${day.items.length ? 0 : 76}px,${hasItems ? day.weight : 1}fr)`).join(' ');
  const filteredQuiet = !hasItems && (tdz ? hasActiveHomeFilters() : chosen.size > 0);
  const quietBanner = hasItems ? '' : weekQuietBanner(filteredQuiet);
  const name = String(state.user?.name || '')
      .trim()
      .split(/\s+/)[0],
    box = homeSideBox(all, now);
  const pending = undatedEvents(filterHomeEvents(all), {from: monday, to: monday + 6, current: offset === 0});
  const pendingBlock = pending.length
    ? `<section class="tdz-agenda-day tdz-agenda tdz-agenda-pending"><h2 class="tdz-agenda-date">Dates à confirmer</h2><div class="event-list">${pending.map(event => pendingCalendarCard(event, now)).join('')}</div></section>`
    : '';
  const weekLabel =
    offset === 0
      ? 'Cette semaine'
      : offset === 1
        ? 'La semaine prochaine'
        : offset === -1
          ? 'La semaine dernière'
          : `Semaine du ${monthDay.format(dateOf(monday))}`;
  commitStaticHtml(
    app,
    `<div class="page-head home-head"><h1 class="page-title">${name ? `SALUT ${esc(name.toLocaleUpperCase('fr-FR'))}` : 'CALENDRIER'}</h1>${fusedTdzHome() ? homeViewSwitch() : ''}
      ${fusedTdzHome() ? homeWeekNav() : `<div class="week-nav" role="group" aria-label="Changer de semaine">${button('week', '‹', 'data-offset="-1" aria-label="Semaine précédente"', 'secondary-button week-step')}<span class="week-label">${esc(weekLabel)}<small>${esc(range)}</small><small class="week-range-short">${esc(shortWeekRange(monday))}</small></span>${button('week', '›', 'data-offset="1" aria-label="Semaine suivante"', 'secondary-button week-step')}${offset ? button('week', 'Revenir à cette semaine', 'data-offset="0"', 'link-button week-back') : ''}</div>`}</div>
    ${message ? `<p class="creation-success" role="status">${esc(message)}</p>` : ''}<div class="home-layout${box ? '' : ' is-full'}">
      <div class="week-toolbar">${shareWeek}${fusedTdzHome() ? homeFilterBar() : `<div class="event-filter week-filters" role="group" aria-label="Filtrer la semaine">${filters}</div>`}</div>
      ${fusedTdzHome() ? homeAdvancedPanel() : ''}
      <section class="home-week" aria-label="${esc(weekLabel)}">
        <div class="week-grid${hasItems ? '' : ' is-quiet'}" style="--week-columns:${widths}">${columns}</div>
        ${quietBanner}
      ${pendingBlock}</section>
      ${box}
    </div>`,
    JSON.stringify([state.access, state.user?.id, state.community?.id]),
    {regions: '.week-day,.home-side > *,.tdz-agenda-pending', shell: '.week-grid', rebuildOnShellChange: true}
  );
  notifyRender();
  fitCalendarCards();
  loadAfterRace(rerender);
}
