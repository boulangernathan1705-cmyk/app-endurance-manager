// The short address of a race: /c/<circuit>-<code>, the code being the first characters of its id (nothing kept in the
// database). Only the code finds the race: a link still works once the circuit has changed.
import {isRandomCircuit} from './catalog.ts';

interface LinkedRace {
  id: string;
  circuit?: string | null;
  sim?: string | null;
}
export interface RaceLink {
  slug: string;
  code: string;
}
const CODE_LENGTH = 6;
const hex = (id: string) => String(id).toLowerCase().replaceAll('-', '');

// « le-mans », « spa »; « course » without a circuit or while it is a surprise, « stream » for a stream alone.
export function raceSlug(race: LinkedRace): string {
  if (race.sim === 'stream') return 'stream';
  const circuit = String(race.circuit || '');
  if (!circuit || isRandomCircuit(circuit) || circuit.endsWith('-tbd')) return 'course';
  const slug = circuit
    .replace(/^iracing-/, '')
    .normalize('NFD')
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 30)
    .replace(/^-|-$/g, '');
  return slug || 'course';
}
// `races`: those known by the page. The code grows when another race would have the same address.
export function racePath(race: LinkedRace, races: LinkedRace[] = []): string {
  const slug = raceSlug(race),
    id = hex(race.id),
    twins = races.filter(other => other.id !== race.id && raceSlug(other) === slug).map(other => hex(other.id));
  let length = CODE_LENGTH;
  while (length < id.length && twins.some(twin => twin.startsWith(id.slice(0, length)))) length += 1;
  return `/c/${slug}-${id.slice(0, length)}`;
}
export function readRacePath(pathname: string): RaceLink | null {
  const match = /^\/c\/(?:([a-z0-9-]+)-)?([a-f0-9]{6,32})\/?$/i.exec(pathname);
  return match ? {slug: (match[1] || '').toLowerCase(), code: match[2].toLowerCase()} : null;
}
export const linksTo = (link: RaceLink | null, id: string) => Boolean(link && hex(id).startsWith(link.code));
// Two races with the same code: the one on the circuit of the link.
export function linkedRace<Race extends LinkedRace>(races: Race[], link: RaceLink): Race | undefined {
  const found = races.filter(race => linksTo(link, race.id));
  return found.find(race => raceSlug(race) === link.slug) || found[0];
}
