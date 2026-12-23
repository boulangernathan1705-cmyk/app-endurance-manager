// Vision pilote: a pilot of several communities may enter two races at the same time. It is allowed (an alert, never a
// block): the race page tells him which of his other entries overlap one of its starts.
import type {Departure, RaceEvent, Registration} from '../types.ts';
const span = (departure: Departure) => {
  const start = Number(departure?.startsAt),
    end = Number(departure?.endsAt);
  return departure && !departure.tbd && Number.isFinite(start)
    ? [start, Number.isFinite(end) && end > start ? end : start + 3600000]
    : null;
};
const entered = (departure: Departure) =>
  (departure.availability || []).some((reg: Registration) => reg.mine && reg.status !== 'unavailable');
export function overlappingEntries(event: RaceEvent, events: RaceEvent[], now = Date.now()) {
  const found = new Map();
  for (const departure of event?.departures || []) {
    const here = span(departure);
    if (!here || here[1] <= now) continue;
    for (const other of events || []) {
      if (!other || other.id === event.id || found.has(other.id)) continue;
      const hit = (other.departures || []).find(item => {
        const there = span(item);
        return there && entered(item) && there[0] < here[1] && here[0] < there[1];
      });
      if (hit) found.set(other.id, {event: other, departure: hit});
    }
  }
  return [...found.values()];
}
