import type {RaceEvent} from '../types.ts';
import {gameForEvent} from '../../shared/catalog.ts';
import {api, type ConditionalRead} from './api-client.ts';

interface EnduranceCache {
  events: RaceEvent[];
  at: number;
  pending: Promise<void> | null;
  response: ConditionalRead;
  listeners: Map<string, () => void>;
}

export function createRaceService(activeGame: string) {
  // Only in-memory copies. The caller supplies the current session scope before using the service.
  const eventResponses = new Map();
  let eventSession = '';
  // Vision pilote: a pilot of several communities reads his calendar (all of them), whatever the address.
  let everywhere = '';
  async function fetchEvents(scope: string) {
    if (!eventResponses.has(scope)) eventResponses.set(scope, {});
    const result = await api(
      `/api/races?game=${encodeURIComponent(activeGame)}&scope=${scope}${everywhere}`,
      'GET',
      undefined,
      eventResponses.get(scope)
    );
    return (Array.isArray(result.events) ? result.events : []).filter(
      (event: RaceEvent) => event.format === 'solo' || gameForEvent(event) === activeGame
    );
  }
  // One in-memory list for the calendar and the organisers. In-flight reads belong to this session only.
  const otherGame = activeGame === 'lmu' ? 'iracing' : 'lmu';
  const newCache = (): EnduranceCache => ({events: [], at: 0, pending: null, response: {}, listeners: new Map()});
  let otherEndurancesCache = newCache(),
    otherArchiveCache = newCache();
  const otherGameEvent = (id: string) =>
    otherEndurancesCache.events.find(event => event.id === id) || otherArchiveCache.events.find(event => event.id === id) || null;

  function invalidateOtherEndurances() {
    otherEndurancesCache = {...otherEndurancesCache, at: 0, pending: null, response: {}, listeners: new Map()};
    otherArchiveCache = newCache();
  }

  function otherGameEndurances(view: string, onLoad: () => void, scope = 'upcoming') {
    const cache = scope === 'archived' ? otherArchiveCache : otherEndurancesCache;
    if (Date.now() - cache.at < 60000) return cache.events;
    cache.listeners.set(view, onLoad);
    cache.pending ??= api(`/api/races?game=${otherGame}&scope=${scope}${everywhere}`, 'GET', undefined, cache.response)
      .then(result => {
        if (cache !== (scope === 'archived' ? otherArchiveCache : otherEndurancesCache)) return;
        cache.events = (Array.isArray(result.events) ? result.events : [])
          .filter((event: RaceEvent) => event.format !== 'solo' && gameForEvent(event) === otherGame)
          .map((event: RaceEvent) => ({...event, otherGame}));
        cache.at = Date.now();
        const listeners = [...cache.listeners.values()];
        cache.listeners.clear();
        for (const listener of listeners) listener();
      })
      .catch(() => {
        cache.at = Date.now();
        cache.listeners.clear();
      })
      .finally(() => {
        cache.pending = null;
      });
    return cache.events;
  }

  function setSession(sessionKey: string, {pilotCalendar = false} = {}) {
    everywhere = pilotCalendar ? '&everywhere=1' : '';
    if (sessionKey !== eventSession) {
      eventResponses.clear();
      otherEndurancesCache = newCache();
      otherArchiveCache = newCache();
      eventSession = sessionKey;
    }
  }

  return {fetchEvents, setSession, otherGameEvent, invalidateOtherEndurances, otherGameEndurances};
}
