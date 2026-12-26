import {catalogForGame, gameForEvent} from '../shared/catalog.ts';
import type {Community, Departure, RaceEvent, Registration, Sim} from './types.ts';

export interface CrewBuilderCommunityOption {
  id: string;
  name: string;
  shortName?: string;
  accent?: string;
  logoUrl?: string;
  slug?: string;
  manageCrews?: boolean;
  iracingImport?: boolean;
}

export interface CrewBuilderSession {
  community?: Community | null;
  communities?: CrewBuilderCommunityOption[];
  permissions?: string[];
  iracingImport?: boolean;
}

/**
 * Simulator used by the crew builder window: explicit context (e.g. opened from the
 * organisers' page) wins over the event circuit, which itself wins over the visited site.
 */
export function crewBuilderGame(
  event?: {sim?: string | null; circuit?: string | null} | null,
  contextGame?: string | null,
  fallbackGame?: string | null
): Sim {
  if (contextGame === 'iracing' || contextGame === 'lmu') return contextGame;
  if (event) return gameForEvent(event);
  return fallbackGame === 'iracing' ? 'iracing' : 'lmu';
}

/**
 * Available cars for a given category using the race's simulator catalog (never the visited site's).
 */
export function crewBuilderCars(
  event: {sim?: string | null; circuit?: string | null} | null | undefined,
  category: string,
  contextGame?: string | null,
  fallbackGame?: string | null
): string[] {
  return catalogForGame(crewBuilderGame(event, contextGame, fallbackGame)).cars[category] || [];
}

/**
 * Communities offered when creating a crew on an official race.
 * Communities that disabled iRacing imports are excluded on official iRacing races.
 */
export function crewBuilderCommunityOptions(
  event: Pick<RaceEvent, 'official' | 'sim' | 'circuit'>,
  departure: Pick<Departure, 'availability'> | null | undefined,
  session: CrewBuilderSession,
  contextGame?: string | null,
  fallbackGame?: string | null
): CrewBuilderCommunityOption[] {
  if (!event.official) return [];
  const isIracing = crewBuilderGame(event, contextGame, fallbackGame) === 'iracing';
  if (Array.isArray(session.communities) && session.communities.length > 0) {
    return session.communities.filter(item => Boolean(item.id) && (!isIracing || item.iracingImport !== false));
  }
  if (isIracing && session.iracingImport === false) return [];
  const site = session.community?.id || '';
  const ids = new Set<string>([
    ...((session.permissions || []).includes('crews') ? [site] : []),
    ...(departure?.availability || [])
      .filter((reg: Registration) => reg.mine && reg.status !== 'unavailable')
      .map((reg: Registration) => reg.community?.id || site)
  ]);
  return [...ids].filter(Boolean).map(id => ({
    id,
    name: session.community?.id === id ? session.community.name : 'Communauté'
  }));
}
