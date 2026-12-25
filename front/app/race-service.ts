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

// Past races hardly change: the page's own refresh, every minute, reads them again at most this often.
const ARCHIVE_FRESH_MS = 15 * 60000;

export function createRaceService(activeGame: string) {
  // Only in-memory copies. The caller supplies the current session scope before using the service.
  const eventResponses = new Map();
  let eventSession = '';
  let archive: {events: RaceEvent[]; at: number} | null = null;
  // Vision pilote: a pilot of several communities reads his calendar (all of them), whatever the address.
  let everywhere = '';
  const racesPath = (game: string, scope: string) => `/api/races?game=${encodeURIComponent(game)}&scope=${scope}${everywhere}`;
  async function fetchEvents(scope: string) {
    if (!eventResponses.has(scope)) eventResponses.set(scope, {});
    const result = await api(racesPath(activeGame, scope), 'GET', undefined, eventResponses.get(scope));
    return (Array.isArray(result.events) ? result.events : []).filter(
      (event: RaceEvent) => event.format === 'solo' || gameForEvent(event) === activeGame
    );
  }
  // background: the page refreshes itself; after an action of the pilot, the past races are always read again.
  async function fetchArchive({background = false} = {}) {
    if (background && archive && Date.now() - archive.at < ARCHIVE_FRESH_MS) return structuredClone(archive.events);
    const session = eventSession,
      events = await fetchEvents('archived');
    if (session === eventSession) archive = {events: structuredClone(events), at: Date.now()};
    return events;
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
    // A race just started is in both lists: the upcoming one, read every minute, is the one kept.
    const shown = () =>
      scope === 'archived' ? cache.events.filter(event => !otherEndurancesCache.events.some(({id}) => id === event.id)) : cache.events;
    if (Date.now() - cache.at < (scope === 'archived' ? ARCHIVE_FRESH_MS : 60000)) return shown();
    cache.listeners.set(view, onLoad);
    cache.pending ??= api(racesPath(otherGame, scope), 'GET', undefined, cache.response)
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
    return shown();
  }

  // The other simulator's races, before the calendar's first drawing: it then finds them already here.
  async function otherGameReady(scope: string) {
    otherGameEndurances('launch', () => {}, scope);
    await (scope === 'archived' ? otherArchiveCache : otherEndurancesCache).pending;
  }
  const launchPaths = () => ({
    upcoming: racesPath(activeGame, 'upcoming'),
    home: [racesPath(activeGame, 'archived'), racesPath(otherGame, 'upcoming'), racesPath(otherGame, 'archived')]
  });

  function setSession(sessionKey: string, {pilotCalendar = false} = {}) {
    everywhere = pilotCalendar ? '&everywhere=1' : '';
    if (sessionKey !== eventSession) {
      eventResponses.clear();
      archive = null;
      otherEndurancesCache = newCache();
      otherArchiveCache = newCache();
      eventSession = sessionKey;
    }
  }

  return {
    fetchEvents,
    fetchArchive,
    setSession,
    otherGameEvent,
    invalidateOtherEndurances,
    otherGameEndurances,
    otherGameReady,
    launchPaths
  };
}
