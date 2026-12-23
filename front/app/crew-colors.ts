import type {Departure, RaceEvent, Row} from '../types.ts';

// A crew keeps its colour on every start of a race: it comes from its name, and two names of the same race
// only share one when the eight clearest colours are taken (Nathan 2026-12-22).
export function crewColors(event: RaceEvent) {
  const key = (name: unknown) =>
      String(name || '')
        .trim()
        .toLocaleLowerCase('fr'),
    colors = new Map<string, number>(),
    taken = new Set<number>();
  for (const name of [
    ...new Set((event.departures || []).flatMap((departure: Departure) => (departure.crews || []).map((crew: Row) => key(crew.name))))
  ].sort()) {
    let color = 0;
    for (const char of name) color = (color * 31 + char.charCodeAt(0)) >>> 0;
    color %= 8;
    if (taken.size < 8) while (taken.has(color)) color = (color + 1) % 8;
    taken.add(color);
    colors.set(name, color);
  }
  return (crew: {name?: unknown}) => `crew-palette-${colors.get(key(crew.name)) ?? 0}`;
}
