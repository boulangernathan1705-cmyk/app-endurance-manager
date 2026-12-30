// The week of the « Accueil » page (front/app/week-view.ts), Monday to Sunday in Paris time, without any page code
// (tested on its own).
import type {Departure, RaceEvent} from './types.ts';
import {eventMinutes, raceFinishAt} from '../shared/duration.ts';
import {isStream, streamMinutes} from '../shared/stream.ts';
import {gameForEvent} from '../shared/catalog.ts';

const DAY = 86400000;
const paris = new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit'});
// The Paris date of a moment, as a day number (days since 1970-01-01).
export const parisDay = (timestamp: number) => Date.parse(paris.format(timestamp) + 'T00:00:00Z') / DAY;
// The Monday of the week of a moment (offset: weeks after it), as a day number.
export function weekStart(timestamp = Date.now(), offset = 0) {
  const day = parisDay(timestamp),
    weekday = new Date(day * DAY).getUTCDay();
  return day - (weekday === 0 ? 6 : weekday - 1) + offset * 7;
}
const mineOn = (departure: Departure) => (departure.availability || []).some(reg => reg.mine && reg.status !== 'unavailable');
const pilotsOn = (departure: Departure) =>
  new Set((departure.availability || []).filter(reg => reg.status !== 'unavailable').map(reg => reg.participantId || reg.id)).size;
// Shared calendar grouping (week, list and month). One race per Paris day, including
// all its starts. A dated departure with no clock is kept, without inventing a visible time.
export function calendarDepartureDay(departure: Departure) {
  if (departure?.tbd) return null;
  if (departure.startsAt != null && Number.isFinite(Number(departure.startsAt))) return parisDay(Number(departure.startsAt));
  const date = String(departure.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const day = Date.parse(date + 'T00:00:00Z') / DAY;
  return Number.isFinite(day) && new Date(day * DAY).toISOString().slice(0, 10) === date ? day : null;
}
// Hours not known yet (« Horaires à confirmer »): the time of its starts is only a placeholder. Once some hours are
// published, its real starts stand beside the waiting one (tbd) and are shown as those of any race.
export const waiting = (event: RaceEvent) => {
  const departures = event.departures || [],
    tbd = departures.filter(departure => departure.tbd).length;
  return tbd ? tbd === departures.length : Boolean(event.schedulePending);
};
// LMU's season gives the week of an official race, not its day: its placeholder is the end of that week, in UTC.
const weekOnly = (event: RaceEvent) => Boolean(event.official) && gameForEvent(event) === 'lmu';
const waitingDay = (event: RaceEvent, departure: Departure) =>
  calendarDepartureDay({
    ...departure,
    tbd: false,
    ...(weekOnly(event) && departure.startsAt ? {startsAt: Number(departure.startsAt) - DAY / 2} : {})
  });
// « Dates à confirmer », under the days from…to: the races of these dates whose day is not known, and those without any
// date only on the current week or month (Nathan 2026-12-30: a race of May is not to be seen every week).
export function undatedEvents(events: RaceEvent[], {from, to, current}: {from: number; to: number; current: boolean}) {
  return events.filter(event => {
    if (event.archived) return false;
    const days = (event.departures || [])
      .map(departure => (waiting(event) ? waitingDay(event, departure) : calendarDepartureDay(departure)))
      .filter(day => day !== null);
    if (!days.length) return current;
    return waiting(event) && weekOnly(event) && days.some(day => day >= from && day <= to);
  });
}
// Un départ du jour, puis la course du jour avec tous ses départs.
export interface DayStart {
  departure: Departure;
  startsAt: number;
  endsAt: number | null;
  mine: boolean;
  pilots: number;
}
export interface DayItem extends DayStart {
  event: RaceEvent;
  starts: DayStart[];
}
export function calendarDayItems(events: RaceEvent[], {includeArchived = false, from = -Infinity, to = Infinity} = {}) {
  const grouped = new Map<number, Map<unknown, {event: RaceEvent; starts: DayStart[]}>>();
  for (const event of events) {
    if (event.archived && !includeArchived) continue;
    const pending = waiting(event);
    if (pending && weekOnly(event)) continue;
    for (const original of event.departures || []) {
      const day = pending ? waitingDay(event, original) : calendarDepartureDay(original);
      if (day === null || day < from || day > to) continue;
      const known = !pending && original.startsAt != null && Number.isFinite(Number(original.startsAt));
      const departure = known ? original : {...original, hideClock: true};
      const startsAt = known ? Number(departure.startsAt) : day * DAY + 12 * 3600000;
      const minutes = (isStream(event) && streamMinutes(event)) || eventMinutes(event);
      const endsAt =
        !departure.hideClock && minutes > 0
          ? event.format === 'solo'
            ? startsAt + minutes * 60000
            : raceFinishAt(startsAt, minutes)
          : null;
      if (!grouped.has(day)) grouped.set(day, new Map());
      const groups = grouped.get(day)!,
        key = event.id ?? event;
      if (!groups.has(key)) groups.set(key, {event, starts: []});
      const item = groups.get(key)!;
      if (departure.id && item.starts.some(start => start.departure.id === departure.id)) continue;
      item.starts.push({departure, startsAt, endsAt, mine: mineOn(departure), pilots: pilotsOn(departure)});
    }
  }
  const days = new Map<number, DayItem[]>();
  for (const [day, groups] of grouped) {
    const items = [...groups.values()].map(item => {
      item.starts.sort(
        (a, b) => Number(Boolean(a.departure.hideClock)) - Number(Boolean(b.departure.hideClock)) || a.startsAt - b.startsAt
      );
      const first = item.starts[0],
        own = item.starts.find(start => start.mine);
      const pilots = new Set(
        item.starts.flatMap(start =>
          (start.departure.availability || []).filter(reg => reg.status !== 'unavailable').map(reg => reg.participantId || reg.id)
        )
      );
      const ends = item.starts.map(start => start.endsAt).filter((end): end is number => Number.isFinite(end));
      return {
        ...item,
        departure: (own || first).departure,
        startsAt: first.startsAt,
        endsAt: ends.length ? Math.max(...ends) : null,
        mine: Boolean(own),
        pilots: pilots.size
      };
    });
    items.sort((a, b) => a.startsAt - b.startsAt || String(a.event.name).localeCompare(String(b.event.name), 'fr'));
    days.set(day, items);
  }
  return days;
}
export function weekDays(events: RaceEvent[], monday: number, {includeArchived = false} = {}) {
  const grouped = calendarDayItems(events, {includeArchived, from: monday, to: monday + 6});
  return Array.from({length: 7}, (_, index) => ({day: monday + index, items: grouped.get(monday + index) || []}));
}
// From the 1st to the last day, one row per week (Monday to Sunday).
export function monthWeeks(value: string) {
  const [year, number] = value.split('-').map(Number),
    days = new Date(Date.UTC(year, number, 0)).getUTCDate(),
    weeks: string[][] = [];
  for (let day = 1; day <= days; day++) {
    const date = `${value}-${String(day).padStart(2, '0')}`;
    if (!weeks.length || new Date(`${date}T00:00:00Z`).getUTCDay() === 1) weeks.push([]);
    weeks.at(-1)!.push(date);
  }
  return weeks;
}
