import type {Env, Row} from './types.ts';

// « Première course » (Nathan 2026-12-24): a pilot who has no race behind him in this community. Told to everybody on an
// event, to those who make the crews on an endurance. The database stops at the first past race of each pilot, so a
// regular costs a couple of rows, not his whole history.
export async function firstRaceEntries(env: Env, registrations: Row[], events: Map<string, Row>, communityId: string, at: number) {
  const entries = registrations.filter(
    reg =>
      reg.community_id === communityId &&
      reg.participant_user_id &&
      reg.status !== 'unavailable' &&
      Number(events.get(reg.event_id)?.last_start) > at
  );
  const pilots = [...new Set(entries.map(reg => String(reg.participant_id)))],
    parts: Promise<{results: Row[]}>[] = [];
  for (let start = 0; start < pilots.length; start += 90) {
    const pack = pilots.slice(start, start + 90);
    parts.push(
      env.DB.prepare(
        `SELECT p.id FROM participants p WHERE p.id IN (${pack.map(() => '?').join(',')}) AND NOT EXISTS (
          SELECT 1 FROM registrations r JOIN events e ON e.id=r.event_id
          WHERE r.participant_id=p.id AND r.status<>'unavailable' AND e.last_start<=?)`
      )
        .bind(...pack, at)
        .all() as Promise<{results: Row[]}>
    );
  }
  const newcomers = new Set((await Promise.all(parts)).flatMap(part => part.results || []).map(row => String(row.id)));
  // Entered in several races: only the soonest one is his first.
  const soonest = new Map<string, Row>();
  for (const reg of entries) {
    const pilot = String(reg.participant_id),
      known = soonest.get(pilot);
    if (!newcomers.has(pilot)) continue;
    if (!known || Number(events.get(reg.event_id)!.last_start) < Number(events.get(known.event_id)!.last_start)) soonest.set(pilot, reg);
  }
  return new Set(entries.filter(reg => soonest.get(String(reg.participant_id))?.event_id === reg.event_id).map(reg => String(reg.id)));
}
