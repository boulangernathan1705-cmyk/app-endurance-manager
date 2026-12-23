// The endurances of the crews page (front/app/crews-page.ts): who still has no crew, which crews are the community's.
import type {Crew, Departure, Registration} from './types.ts';

export function waitingCrewEntries(departure: Departure) {
  const assigned = new Set((departure.crews || []).flatMap((crew: Crew) => (crew.registrationIds || []).map(String)));
  return (departure.availability || []).filter(
    (reg: Registration) => !reg.foreign && reg.status !== 'unavailable' && !assigned.has(String(reg.id))
  );
}
export const belongsToCommunity = (crew: Crew, communityId: string) =>
  !crew.foreign && (!crew.community || !communityId || crew.community.id === communityId);
