// « Annoncer un stream » of a race: when the streamer (who announced it) is in a crew of an endurance of that day on
// the same sim, the stream says so, with the crew's name and the team-mates (the site's calendar, the week's message
// and the morning announcement).
import type {Env, Row} from './types.ts';
import {parisDay} from './discord-weekly-format.ts';
import {STREAM_SIM, minutesToRace, streamDetails} from '../shared/stream.ts';

const parse = (value: any, fallback: any) => {
  try {
    return JSON.parse(value) ?? fallback;
  } catch {
    return fallback;
  }
};

// Resolve the same candidates for a set of streams in the current request only.
function streamTarget(row: Row, now: number) {
  const details = streamDetails({details: parse(row.details, {})}),
    start = parse(row.departures, [])[0];
  if (row.sim !== STREAM_SIM || !details.raceSim || !row.created_by || !Number.isFinite(Number(start?.startsAt))) return null;
  if (Number(start.startsAt) < now - 86400000) return null;
  const target = Number(start.startsAt) + (details.raceTime && start.time ? minutesToRace(start.time, details.raceTime) * 60000 : 0);
  return {row, sim: details.raceSim, target};
}

function bestCrew(candidates: Row[], target: number) {
  const day = parisDay(target);
  return candidates
    .map((crew: Row) => ({
      crew,
      startsAt: Number(parse(crew.departures, []).find((item: Row) => item?.id === crew.departure_id)?.startsAt)
    }))
    .filter((item: Row) => Number.isFinite(item.startsAt) && parisDay(item.startsAt) === day)
    .sort((a: Row, b: Row) => Math.abs(a.startsAt - target) - Math.abs(b.startsAt - target))[0]?.crew;
}

// The crew of one stream, or null; same implementation as the bulk calendar lookup.
export async function streamCrew(env: Env, communityId: string, row: Row) {
  return (await streamCrews(env, communityId, [row])).get(row.id) || null;
}

// At most one candidate query per simulator and one teammate query, not two per stream.
// JSON arrays use one bound parameter regardless of the number of users or crews.
export async function streamCrews(env: Env, communityId: string, rows: Row[]) {
  const now = Date.now(),
    targets = rows.map((row: Row) => streamTarget(row, now)).filter(target => target !== null);
  const matches = new Map<string, Row>(),
    result = new Map<string, Row>();
  for (const sim of ['lmu', 'iracing']) {
    const group = targets.filter(item => item.sim === sim);
    if (!group.length) continue;
    const users = [...new Set(group.map(item => item.row.created_by))];
    const minStart = Math.min(...group.map(item => item.target)) - 86400000;
    const candidates =
      (
        await env.DB.prepare(
          `SELECT r.user_id,e.id AS event_id,e.name AS event_name,e.departures,c.id AS crew_id,c.name AS crew_name,c.departure_id FROM registrations r
      JOIN crew_members cm ON cm.registration_id=r.id JOIN crews c ON c.id=cm.crew_id JOIN events e ON e.id=c.event_id
      WHERE r.user_id IN (SELECT value FROM json_each(?)) AND r.community_id=? AND (e.last_start IS NULL OR e.last_start>=?) AND COALESCE(e.format,'endurance')<>'solo' AND COALESCE(r.status,'')<>'unavailable'
        AND ${sim === 'iracing' ? "e.circuit LIKE 'iracing-%'" : "e.circuit NOT LIKE 'iracing-%'"}
      ORDER BY r.created_at,r.id,c.id`
        )
          .bind(JSON.stringify(users), communityId, minStart)
          .all()
      ).results || [];
    const byUser = new Map<string, Row[]>();
    for (const crew of candidates) {
      if (!byUser.has(crew.user_id)) byUser.set(crew.user_id, []);
      byUser.get(crew.user_id)!.push(crew);
    }
    for (const {row, target} of group) {
      const best = bestCrew(byUser.get(row.created_by) || [], target);
      if (best) matches.set(row.id, {best, userId: row.created_by});
    }
  }
  if (!matches.size) return result;
  const crewIds = [...new Set([...matches.values()].map(({best}) => best.crew_id))];
  const mates =
    (
      await env.DB.prepare(
        `SELECT cm.crew_id,COALESCE(r.user_id,'') AS user_id,COALESCE(p.name,r.name) AS name FROM crew_members cm JOIN registrations r ON r.id=cm.registration_id
    LEFT JOIN participants p ON p.id=r.participant_id WHERE cm.crew_id IN (SELECT value FROM json_each(?)) ORDER BY r.created_at,r.id`
      )
        .bind(JSON.stringify(crewIds))
        .all()
    ).results || [];
  const byCrew = new Map<string, Row[]>();
  for (const mate of mates) {
    if (!byCrew.has(mate.crew_id)) byCrew.set(mate.crew_id, []);
    byCrew.get(mate.crew_id)!.push(mate);
  }
  for (const row of rows) {
    const match = matches.get(row.id);
    if (!match) continue;
    const {best, userId} = match;
    result.set(row.id, {
      eventId: best.event_id,
      departureId: best.departure_id,
      eventName: best.event_name,
      crew: best.crew_name,
      pilots: (byCrew.get(best.crew_id) || [])
        .filter((mate: Row) => mate.user_id !== userId)
        .map((mate: Row) => String(mate.name))
        .filter(Boolean)
    });
  }
  return result;
}
