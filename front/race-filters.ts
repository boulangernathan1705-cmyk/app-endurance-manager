import type {Crew, Departure, RaceEvent, Registration, Row, Sim} from './types.ts';
import {simForEvent, GAME_CATALOGS, EVENT_TYPE_IDS, SIM_IDS} from '../shared/catalog.ts';
import {filterStorageKey, filterSelection, filterValue, filterDate} from './filter-state.ts';
import {filterEventCommunities, entryCommunityId} from './community-filters.ts';
import {eventSchedule} from './schedule.ts';

// Choix des filtres du calendrier ; une liste vide ou un texte vide ne filtre rien.
export interface RaceFilters {
  communities: string[];
  types: string[];
  categories: string[];
  sims: string[];
  kinds: string[];
  from: string;
  to: string;
  situation: string;
}

export const raceFilterKey = (game: string, format = 'endurance', context: {communityId?: string; userId?: string} = {}) =>
  filterStorageKey(format === 'solo' ? 'events' : 'endurance', {...context, game: format === 'solo' ? 'all' : game});
export const emptyRaceFilters = (): RaceFilters => ({
  communities: [],
  types: [],
  categories: [],
  sims: [],
  kinds: [],
  from: '',
  to: '',
  situation: ''
});
export function normalizeRaceFilters(
  raw: unknown,
  {
    game = 'lmu',
    format = 'endurance',
    communityIds = [],
    kindIds = []
  }: {game?: string; format?: string; communityIds?: string[]; kindIds?: string[]} = {}
) {
  const source: Row = raw && typeof raw === 'object' ? raw : {},
    solo = format === 'solo';
  const filters = {
    ...emptyRaceFilters(),
    communities: solo || communityIds.length < 2 ? [] : filterSelection(source.communities, communityIds),
    types: solo ? [] : filterSelection(source.types, ['official', ...EVENT_TYPE_IDS]),
    categories: solo ? [] : filterSelection(source.categories, Object.keys(GAME_CATALOGS[game as Sim]?.categories || {})),
    sims: solo ? filterSelection(source.sims, SIM_IDS) : [],
    kinds: solo ? filterSelection(source.kinds, kindIds) : [],
    from: filterDate(source.from),
    to: filterDate(source.to),
    situation: filterValue(source.situation, solo ? ['registered', 'free', 'absent'] : ['registered', 'crew', 'no-crew', 'free'])
  };
  if (filters.from && filters.to && filters.from > filters.to) [filters.from, filters.to] = [filters.to, filters.from];
  return filters;
}
const inDateRange = (departure: Departure, filters: RaceFilters) =>
  (!filters.from || departure.date! >= filters.from) && (!filters.to || departure.date! <= filters.to);
export function raceFilterView(event: RaceEvent, filters: RaceFilters, {communityId = ''} = {}) {
  const shown = filterEventCommunities(event, filters.communities, communityId);
  return filters.from || filters.to
    ? {...shown, departures: (shown.departures || []).filter((departure: Departure) => inDateRange(departure, filters))}
    : shown;
}
export function filteredCalendarEvents(
  events: RaceEvent[],
  filters: RaceFilters,
  options: {communityId?: string; now?: number; archived?: boolean} = {}
) {
  const now = options.now ?? Date.now(),
    archived = options.archived === true;
  // A date-filtered view must never turn a still-upcoming race into an archived race.
  return events
    .filter(
      (event: RaceEvent) => eventSchedule(event, now).archived === archived && raceMatches(event, filters, {...options, now, archived})
    )
    .map((event: RaceEvent) => raceFilterView(event, filters, options));
}

export function raceMatches(event: RaceEvent, filters: RaceFilters, {communityId = '', now = Date.now(), archived = false} = {}) {
  event = raceFilterView(event, filters, {communityId});
  const departures = (event.departures || []).filter(
    (d: Row) => archived || !Number.isFinite(Number(d.startsAt)) || Number(d.startsAt) > now
  );
  if (filters.communities.length) {
    // Vision pilote: a race of a chosen community (its site in the pilot's calendar). An official race is common to
    // every community: never hidden by this filter, only its entries and crews are narrowed (raceFilterView).
    if (!event.official && !filters.communities.includes(event.site?.id || communityId)) return false;
  }
  if (
    filters.types.length &&
    !filters.types.some((type: string) => (type === 'official' ? event.official : (event.eventType || 'private') === type))
  )
    return false;
  if (filters.categories.length && !(event.categories || []).some((category: string) => filters.categories.includes(category)))
    return false;
  if (filters.sims.length && !filters.sims.includes(simForEvent(event))) return false;
  if (filters.kinds.length && !filters.kinds.includes(event.details?.type || '')) return false;
  if (filters.from || filters.to) {
    // One start (its Paris date) in the chosen days.
    if (!departures.length) return false;
  }
  if (filters.situation) {
    const registrations = departures.flatMap((d: Row) =>
      (d.availability || [])
        .filter((reg: Registration) => reg.mine && reg.status !== 'unavailable')
        .map((reg: Registration) => ({reg, crew: (d.crews || []).some((crew: Crew) => (crew.registrationIds || []).includes(reg.id))}))
    );
    const registered = registrations.length > 0,
      withCrew = registrations.some((item: Row) => item.crew);
    if (filters.situation === 'registered' && !registered) return false;
    if (filters.situation === 'crew' && !withCrew) return false;
    if (filters.situation === 'no-crew' && (!registered || withCrew)) return false;
    if (filters.situation === 'free' && registered) return false;
    if (filters.situation === 'absent' && !(event.absences || []).some((item: Row) => item.mine)) return false;
  }
  return true;
}

export function upcomingEntries(events: RaceEvent[], now = Date.now()) {
  return events.flatMap((event: RaceEvent) =>
    (event.departures || [])
      .filter((departure: Departure) => Number(departure.startsAt) > now)
      .flatMap((departure: Departure) =>
        (departure.availability || [])
          .filter((reg: Registration) => (reg.mine || reg.managed) && reg.status !== 'unavailable')
          .map((reg: Registration) => ({event, departure, reg}))
      )
  );
}

export interface Situation {
  departure: Departure;
  reg: Registration;
  crew: Crew | null;
  // Coéquipiers, sans le pilote lui-même.
  mates: string[];
  categories?: string[];
}
export function mySituation(event: RaceEvent, {includePast = false} = {}): Situation | null {
  const now = Date.now();
  const departures = [...(event.departures || [])]
    .filter(d => includePast || Number(d.startsAt) > now)
    .sort((a, b) => Number(a.startsAt) - Number(b.startsAt));
  let first: Situation | null = null;
  for (const departure of departures) {
    const regs = (departure.availability || []).filter((reg: Registration) => reg.mine && reg.status !== 'unavailable');
    if (!regs.length) continue;
    for (const reg of regs) {
      const crew = (departure.crews || []).find((item: Row) => (item.registrationIds || []).includes(reg.id));
      if (crew)
        return {
          departure,
          reg,
          crew,
          mates: (crew.registrationIds || [])
            .flatMap(id => departure.availability.find(item => item.id === id) || [])
            .filter(item => item.id !== reg.id)
            .map(item => item.name)
        };
    }
    first ??= {departure, reg: regs[0], crew: null, mates: [], categories: regs.map((reg: Registration) => reg.category).filter(Boolean)};
  }
  return first;
}
