// Count distinct registered pilots per displayed category in one traversal of the race.
// Keep the original participantId || id identity and unavailable exclusion.
import type {RaceEvent} from './types.ts';
export function eventCategoryCounts(event: RaceEvent) {
  const pilotsByCategory = new Map(event.categories.map((category: string) => [category, new Set()]));
  for (const departure of event.departures) {
    for (const reg of departure.availability) {
      if (reg.status === 'unavailable') continue;
      pilotsByCategory.get(reg.category)?.add(reg.participantId || reg.id);
    }
  }
  return new Map([...pilotsByCategory].map(([category, pilots]) => [category, pilots.size]));
}
