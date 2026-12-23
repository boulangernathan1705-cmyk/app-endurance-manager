// Calendar display only: the API already resolves a stream's endurance crew.
// Keep original events/registrations immutable and never link by a coincidental time alone.
import type {CalendarStream, Departure, RaceEvent, Registration, Row} from './types.ts';
import {isStream, streamDetails, streamRaceSim, streamDuringEndurance, joinableStream} from '../shared/stream.ts';
import {simForEvent} from '../shared/catalog.ts';
import {parisDay} from './week-days.ts';

export const departureCalendarStreams = (departure: Departure) => {
  const registered = (departure?.availability || []).filter((reg: Registration) => reg.status !== 'unavailable' && reg.streamTime);
  const items: CalendarStream[] = [];
  const sameTime = (a: Row, b: Row) => a.streamTime === b.streamTime && (a.streamEnd || '') === (b.streamEnd || '');
  // Merge an announcement with a unique matching registration, but never
  // collapse two identified broadcasters solely because their hours agree.
  for (const entry of [...(registered as CalendarStream[]), ...(departure?.calendarStreams || [])]) {
    const matches = items
      .map((other, index) => ({other, index}))
      .filter(
        ({other}) =>
          sameTime(other, entry) &&
          !(other.name && entry.name && other.name !== entry.name) &&
          !(other.streamUrl && entry.streamUrl && other.streamUrl !== entry.streamUrl) &&
          !(other.participantId && entry.participantId && other.participantId !== entry.participantId) &&
          !(other.calendarStreamId && entry.calendarStreamId && other.calendarStreamId !== entry.calendarStreamId)
      );
    if (matches.length === 1) {
      const {other, index} = matches[0];
      items[index] = {...other, ...entry, streamUrl: entry.streamUrl || other.streamUrl || '', name: entry.name || other.name};
    } else items.push({...entry});
  }
  return items;
};
const sameScope = (stream: RaceEvent, race: RaceEvent) =>
  race.official || !stream.site?.id || !race.site?.id || stream.site.id === race.site.id;
const validStart = (d: Departure) => d?.startsAt != null && Number.isFinite(Number(d.startsAt)) && !d.tbd && !d.hideClock;
export function calendarEventsWithStreams(events: RaceEvent[]) {
  const races = events.filter((event: RaceEvent) => event.format !== 'solo' && !isStream(event));
  const links = new Map(),
    hidden = new Set();
  // A streamed Daily or championship round is a case pilots enter: never folded into another race.
  for (const stream of events.filter((event: RaceEvent) => isStream(event) && !joinableStream(event))) {
    const info = streamDetails(stream),
      start = stream.departures?.[0],
      crew = stream.streamCrew;
    if (!validStart(start)) continue;
    if (crew?.eventId) {
      const candidates = races.filter(
        (race: RaceEvent) =>
          race.id === crew.eventId && sameScope(stream, race) && (!info.raceSim || info.raceSim === (race.otherGame || simForEvent(race)))
      );
      if (candidates.length !== 1) continue;
      const race = candidates[0];
      const departures = (race.departures || []).filter(
        (d: Departure) =>
          validStart(d) && (crew.departureId ? d.id === crew.departureId : parisDay(d.startsAt) === parisDay(start.startsAt))
      );
      if (departures.length !== 1) continue;
      const departure = departures[0];
      // The server identifies the departure; do not attach stale or remote-day metadata.
      if (Math.abs(Number(departure.startsAt) - Number(start.startsAt)) > 86400000) continue;
      const key = JSON.stringify([race.id, departure.id]);
      if (!links.has(key)) links.set(key, []);
      links.get(key).push({
        ...info,
        name: info.streamerName || stream.name,
        calendarAnnounced: true,
        calendarStreamId: stream.id,
        calendarCrew: crew,
        ...(stream.site ? {community: stream.site} : {})
      });
      hidden.add(stream.id);
      continue;
    }
    // Historical duplicate announcements: only a known streamed registration on
    // the same simulator, in the same scope, with a unique overlapping departure.
    const sim = info.raceSim || streamRaceSim(info.activity);
    if (!sim) continue;
    const matches = races
      .filter((r: RaceEvent) => sameScope(stream, r) && (r.otherGame || simForEvent(r)) === sim)
      .flatMap((r: RaceEvent) =>
        (r.departures || []).filter(
          (d: Departure) => validStart(d) && departureCalendarStreams(d).length && streamDuringEndurance(start.startsAt, [d])
        )
      );
    if (matches.length === 1) hidden.add(stream.id);
  }
  return events
    .filter((event: RaceEvent) => !hidden.has(event.id))
    .map((event: RaceEvent) => {
      let changed = false;
      const departures = (event.departures || []).map((d: Departure) => {
        const additions = links.get(JSON.stringify([event.id, d.id]));
        if (!additions) return d;
        changed = true;
        return {...d, calendarStreams: [...(d.calendarStreams || []), ...additions]};
      });
      return changed ? {...event, departures} : event;
    });
}
