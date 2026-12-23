import type {Departure, RaceEvent, Row} from './types.ts';
import {getLocale, localeTag} from './i18n.ts';
import {eventMinutes, raceFinishAt} from '../shared/duration.ts';

export function countdown(timestamp: number) {
  const seconds = Math.max(0, Math.floor((timestamp - Date.now()) / 1000));
  const english = getLocale() === 'en';
  if (!seconds) return english ? 'Start passed' : 'Départ passé';
  // Spaced units ("2 h 05 min") so a countdown is never mistaken for a start time ("22h").
  const days = Math.floor(seconds / 86400),
    hours = Math.floor((seconds % 86400) / 3600),
    minutes = Math.floor((seconds % 3600) / 60),
    pad = (value: unknown) => String(value).padStart(2, '0');
  if (days) return `${days} ${english ? 'd' : 'j'} ${hours} h`;
  if (hours) return `${hours} h ${pad(minutes)} min`;
  return `${minutes} min ${pad(seconds % 60)} s`;
}
export function dateLabel(departure: {startsAt: number}) {
  return new Intl.DateTimeFormat(localeTag(), {timeZone: 'Europe/Paris', dateStyle: 'full'}).format(new Date(departure.startsAt));
}
export function parisCalendar(timestamp: number) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date(timestamp));
  const value = (type: string) => Number(parts.find(part => part.type === type)!.value);
  return {year: value('year'), month: value('month'), day: Date.UTC(value('year'), value('month') - 1, value('day'))};
}
export function eventSchedule(event: RaceEvent, now: number) {
  const departures = [...event.departures].filter(d => Number.isFinite(d.startsAt)).sort((a, b) => a.startsAt - b.startsAt);
  const next = departures.find(d => d.startsAt > now);
  const running = departures.find(d => d.startsAt <= now && raceFinishAt(d.startsAt, eventMinutes(event)) > now);
  const archiveAt = departures.length ? departures[departures.length - 1].startsAt : null;
  return {
    event,
    next,
    running,
    end: archiveAt,
    archiveAt,
    archived: archiveAt !== null && archiveAt <= now,
    timestamp: next?.startsAt ?? archiveAt
  };
}
export function groupEvents(source: RaceEvent[], filter: string, now = Date.now()) {
  const english = getLocale() === 'en';
  const today = parisCalendar(now);
  const monday = today.day - ((new Date(today.day).getUTCDay() + 6) % 7) * 86400000;
  const monthLabel = (timestamp: number) =>
    new Intl.DateTimeFormat(localeTag(), {
      timeZone: 'Europe/Paris',
      month: 'long',
      ...(parisCalendar(timestamp).year !== today.year ? {year: 'numeric'} : {})
    }).format(new Date(timestamp));
  const items = source.map(event => eventSchedule(event, now)).filter(item => (filter === 'archived' ? item.archived : !item.archived));
  items.sort((a: Row, b: Row) =>
    filter === 'archived'
      ? b.archiveAt - a.archiveAt
      : (a.timestamp ?? Infinity) - (b.timestamp ?? Infinity) || a.event.name.localeCompare(b.event.name, english ? 'en' : 'fr')
  );
  const groups = new Map();
  for (const item of items) {
    let key, label;
    if (item.timestamp === null) {
      key = 'undated';
      label = english ? 'Dates to be confirmed' : 'Dates à confirmer';
    } else {
      const date = parisCalendar(item.timestamp);
      key = `${date.year}-${date.month}`;
      if (filter === 'archived') label = monthLabel(item.timestamp);
      else if (date.day < monday + 7 * 86400000) {
        key = 'this-week';
        label = english ? 'This week' : 'Cette semaine';
      } else if (date.day < monday + 14 * 86400000) {
        key = 'next-week';
        label = english ? 'Next week' : 'La semaine prochaine';
      } else
        label = english
          ? `Later in ${monthLabel(item.timestamp)}`
          : `${date.year === today.year && date.month === today.month ? 'Plus tard en ' : ''}${monthLabel(item.timestamp)}`;
    }
    if (!groups.has(key)) groups.set(key, {key, label, items: []});
    groups.get(key).items.push(item);
  }
  return [...groups.values()];
}
