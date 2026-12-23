import type {Community, Departure, RaceEvent, Row} from './types.ts';
export const entryCommunityId = (item: Row, fallback = '') => item?.community?.id || item?.communityId || fallback;

// Never discard the full event: filtering is only a view, not an authorization or a mutation.
export function filterEventCommunities(event: RaceEvent, chosen: string[] = [], communityId = '') {
  if (!event?.official || !chosen.length) return event;
  const keep = (item: Row) => chosen.includes(entryCommunityId(item, communityId));
  return {
    ...event,
    absences: (event.absences || []).filter(keep),
    departures: (event.departures || []).map((departure: Departure) => ({
      ...departure,
      availability: (departure.availability || []).filter(keep),
      crews: (departure.crews || []).filter(keep),
      ...(departure.calendarStreams ? {calendarStreams: departure.calendarStreams.filter(keep)} : {})
    }))
  };
}
// The logo of a community only tells pilots and crews apart when the page shows several communities: with a single
// one, the page and its filter already say it (Nathan 2026-12-23).
export function hasMixedCommunities(event: RaceEvent, communityId = '') {
  const shown = new Set(
    (event?.departures || [])
      .flatMap((departure: Departure) => [...(departure.availability || []), ...(departure.crews || [])] as Row[])
      .map(item => entryCommunityId(item, communityId))
  );
  return Boolean(event?.official) && shown.size > 1;
}
export function eventCommunities(event: RaceEvent, communities: Community[] = [], current: Community | null = null) {
  const present = new Map();
  if (!event?.official) return present;
  for (const community of [...communities, current]) if (community?.id) present.set(community.id, {community, pilots: new Set()});
  for (const departure of event.departures || [])
    for (const item of [...(departure.availability || []), ...(departure.crews || [])] as Row[]) {
      const id = entryCommunityId(item, current?.id),
        community = item.community || present.get(id)?.community;
      if (!id || !community) continue;
      if (!present.has(id)) present.set(id, {community, pilots: new Set()});
      if (item.status !== undefined && item.status !== 'unavailable') present.get(id).pilots.add(item.participantId || item.id);
    }
  return present;
}
