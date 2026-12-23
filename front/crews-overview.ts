// Pure calculations shared by the organiser overview and its tests. No network or browser access.
import type {Crew, CrewGroup, CrewStart, Departure, RaceEvent, Registration} from './types.ts';
import {eventMinutes} from '../shared/duration.ts';

export const pilotKey = (reg: Registration) => reg.participantId || `reg:${reg.id}`;
const hourAvailable = (reg: Registration, index: number) =>
  reg?.status === 'whole' ||
  String(reg?.status || '')
    .split(',')
    .includes(`h${index + 1}`);
export function availableMinutes(event: RaceEvent, reg: Registration) {
  if (!reg || reg.status === 'unavailable') return 0;
  const total = eventMinutes(event);
  let minutes = 0;
  for (let offset = 0; offset < total; offset += 60) if (hourAvailable(reg, offset / 60)) minutes += Math.min(60, total - offset);
  return minutes;
}
export function crewReady(event: RaceEvent, departure: Departure, crew: Crew) {
  const ids = new Set(crew.registrationIds || []);
  const regs = (departure.availability || []).filter(
    (reg: Registration) => ids.has(reg.id) && !reg.foreign && reg.status !== 'unavailable'
  );
  const total = eventMinutes(event);
  return Boolean(
    String(crew.car || '').trim() &&
    regs.length &&
    total > 0 &&
    Array.from({length: Math.ceil(total / 60)}, (_, i) => regs.some((reg: Registration) => hourAvailable(reg, i))).every(Boolean)
  );
}
// The starts of a same race together, in the order given.
export function groupStarts(starts: CrewStart[]): CrewGroup[] {
  const groups = new Map<string, CrewGroup>();
  for (const start of starts) {
    const key = `${start.game}:${start.event.id}`;
    if (!groups.has(key)) groups.set(key, {event: start.event, game: start.game, starts: []});
    groups.get(key)!.starts.push(start);
  }
  return [...groups.values()];
}
// Mirrors the known server deletion scope, but the live API is authoritative.
const parisDay = (at: number) =>
  Number.isFinite(Number(at)) ? new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Paris'}).format(Number(at)) : '';
export function concurrentEntries(
  event: RaceEvent,
  departure: Departure,
  selected: Registration[],
  {categoryEntry = false, communityId = ''} = {}
) {
  if (!departure) return [];
  const selectedIds = new Set(selected.map((reg: Registration) => String(reg.id)));
  const people = new Set(
    selected
      .map((reg: Registration) => reg.participantId)
      .filter(Boolean)
      .map(String)
  );
  const matches = [];
  for (const dep of event.departures || []) {
    const same = dep.id === departure.id;
    if (!same && !categoryEntry && (!parisDay(dep.startsAt) || parisDay(dep.startsAt) !== parisDay(departure.startsAt))) continue;
    const assigned = new Set((dep.crews || []).flatMap((crew: Crew) => (crew.registrationIds || []).map(String)));
    for (const reg of dep.availability || []) {
      if (reg.foreign || selectedIds.has(String(reg.id)) || !people.has(String(reg.participantId))) continue;
      if (communityId && reg.community?.id && reg.community.id !== communityId) continue;
      if (!same && assigned.has(String(reg.id))) continue;
      matches.push({reg, departure: dep});
    }
  }
  return matches;
}
export function rosterAt(departure: Departure, crew: Crew) {
  const ids = new Set((crew?.registrationIds || []).map(String));
  return (departure?.availability || []).filter((reg: Registration) => ids.has(String(reg.id)));
}
// The pilots who cannot follow their crew to another start: not entered there in its category, away, or already in a crew.
export function blockedPilots(source: Departure, crew: Crew, target: Departure) {
  const taken = new Set((target.crews || []).flatMap(item => rosterAt(target, item).map(pilotKey)));
  return rosterAt(source, crew)
    .filter(reg => {
      const match = (target.availability || []).find(
        item => !item.foreign && pilotKey(item) === pilotKey(reg) && item.category === crew.category
      );
      return !match?.status || match.status === 'unavailable' || taken.has(pilotKey(reg));
    })
    .map(reg => reg.name);
}
