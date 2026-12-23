// The LMU sync meets a race a community had already created (Nathan 2026-12-22): one race, not two. The same race
// (circuit, length, starts) merges by itself into the official one, entries and crews included; when something
// differs, nothing moves: a report with « Fusionner » or « Conserver » for the platform managers.
import type {Env, Row} from './types.ts';
import {fail} from './core.ts';
import {OFFICIAL} from './api-shared.ts';
import {mergePlan, mergeIntoOfficial} from './official-match.ts';
import {eventPilots, notify} from './notifications.ts';
import {sameRace} from '../shared/official-match.ts';

export const COMMUNITY_KEY = 'community:';
const all = async (env: Env, sql: string, ...args: any[]) =>
  (
    await env.DB.prepare(sql)
      .bind(...args)
      .all()
  ).results || [];
const minutesOf = (row: Row) => Number(row.duration_minutes) || Number(row.duration_hours) * 60 || 0;
const departuresOf = (row: Row) => JSON.parse(row.departures || '[]');
const startsOf = (row: Row) =>
  departuresOf(row)
    .filter((d: Row) => !d.tbd && d.startsAt)
    .map((d: Row) => Number(d.startsAt))
    .sort((a: number, b: number) => a - b);
const asRace = (row: Row) => ({
  circuit: row.circuit,
  eventType: row.event_type,
  schedulePending: Boolean(row.schedule_pending),
  departures: departuresOf(row)
});

// A race the sync may merge: not private, not started, and one of the official races.
const mergeable = (row: Row, at: number) => row.format === 'endurance' && row.event_type !== 'private' && startsOf(row)[0] > at;
const matches = (row: Row, official: Row) => sameRace(asRace(row), asRace(official));

// What keeps the race from merging by itself. Nothing: the same race, and no entry is moved to another start or lost.
async function differences(env: Env, row: Row, official: Row) {
  const plan = await mergePlan(env, row, official);
  if (plan.blocked) return {blocked: plan.blocked, fields: []};
  const fields = [],
    starts = startsOf(official),
    known = new Set(starts);
  const [registrations, members] = await Promise.all([
    all(env, 'SELECT departure_id FROM registrations WHERE event_id=?', row.id),
    all(env, 'SELECT m.registration_id FROM crew_members m JOIN crews c ON c.id=m.crew_id WHERE c.event_id=?', row.id)
  ]);
  const used = new Set([...registrations, ...plan.crews].map(item => item.departure_id));
  const moved = departuresOf(row)
    .filter((d: Row) => used.has(d.id) && !known.has(Number(d.startsAt)))
    .map((d: Row) => Number(d.startsAt) || null);
  if (moved.length || !startsOf(row).some((start: number) => known.has(start))) {
    fields.push({field: 'starts', reason: 'community', local: moved.length ? moved : startsOf(row), incoming: starts});
  }
  if (minutesOf(row) !== minutesOf(official)) {
    fields.push({field: 'durationMinutes', reason: 'community', local: minutesOf(row), incoming: minutesOf(official)});
  }
  const lost = Math.max(registrations.length - plan.kept.length, members.length - plan.members.length);
  if (lost) fields.push({field: 'entries', reason: 'community', local: registrations.length, incoming: registrations.length - lost});
  return {blocked: '', fields};
}

// The pilots are told, and the community's Discord follows within 2 minutes (discord_pending).
async function merge(env: Env, row: Row, officialId: string, at: number) {
  const told = await eventPilots(env, row.id);
  const result = await mergeIntoOfficial(env, row, officialId);
  const pending = [row.id, officialId].map(eventId =>
    env.DB.prepare(
      `INSERT INTO discord_pending_races(community_id,event_id,queued_at)
    SELECT community_id,?,? FROM community_recap_settings WHERE enabled=1 AND community_id=?
    ON CONFLICT(community_id,event_id) DO UPDATE SET queued_at=excluded.queued_at`
    ).bind(eventId, at, row.community_id)
  );
  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO discord_pending(community_id,event_id,queued_at)
      SELECT community_id,?,? FROM community_recap_settings WHERE enabled=1 AND community_id=?
      ON CONFLICT(community_id) DO UPDATE SET event_id=excluded.event_id`
      ).bind(officialId, at, row.community_id),
      ...pending
    ]);
  } catch (error) {
    console.error('Discord sync after merge failed', error.message);
  }
  await notify(env, told, 'race_official', {...row, id: officialId, name: result.name, community_id: OFFICIAL});
  return result;
}

// After each sync: the upcoming community races that are one of the official LMU races. A private race, a race under
// way and an official race still without times are left alone, and so is a race kept separate by a manager.
export async function mergeCommunityRaces(env: Env, at: number) {
  const officials = await all(
    env,
    `SELECT e.* FROM events e WHERE e.community_id=? AND e.format='endurance' AND e.schedule_pending=0 AND e.last_start>?
    AND EXISTS(SELECT 1 FROM lmu_imports i WHERE i.event_id=e.id AND i.community_id=?)`,
    OFFICIAL,
    at,
    OFFICIAL
  );
  const rows = officials.length
    ? await all(
        env,
        `SELECT e.* FROM events e WHERE e.community_id<>? AND e.format='endurance' AND e.event_type<>'private' AND e.last_start>?
    AND e.circuit IN (SELECT value FROM json_each(?))`,
        OFFICIAL,
        at,
        JSON.stringify([...new Set(officials.map((race: Row) => race.circuit))])
      )
    : [];
  const known = new Map(
    (
      await all(
        env,
        'SELECT source_key,resolved_at FROM lmu_sync_conflicts WHERE substr(source_key,1,?)=?',
        COMMUNITY_KEY.length,
        COMMUNITY_KEY
      )
    ).map((item: Row) => [item.source_key, item])
  );
  let merged = 0,
    reported = 0;
  const errors = [],
    open = new Set();
  for (const row of rows) {
    const key = COMMUNITY_KEY + row.id;
    const near = officials.filter((race: Row) => matches(row, race));
    if (!near.length || known.get(key)?.resolved_at || !mergeable(row, at)) continue;
    try {
      // Several official races on this circuit that weekend: the one that differs least.
      const checked = [];
      for (const race of near) checked.push({official: race, ...(await differences(env, row, race))});
      const {official, blocked, fields} = checked.sort(
        (a, b) => Number(Boolean(a.blocked)) - Number(Boolean(b.blocked)) || a.fields.length - b.fields.length
      )[0];
      if (!blocked && !fields.length) {
        await merge(env, row, official.id, at);
        merged++;
        continue;
      }
      open.add(key);
      const saved = await env.DB.prepare(
        `INSERT INTO lmu_sync_conflicts(source_key,event_id,name,details,updated_at) VALUES(?,?,?,?,?)
        ON CONFLICT(source_key) DO UPDATE SET name=excluded.name,details=excluded.details,updated_at=excluded.updated_at
        WHERE details<>excluded.details OR name<>excluded.name`
      )
        .bind(
          key,
          row.id,
          row.name,
          JSON.stringify({reason: 'community', officialId: official.id, officialName: official.name, blocked, fields}),
          at
        )
        .run();
      if (saved.meta.changes) reported++;
    } catch (error) {
      open.add(key);
      errors.push(`${row.name} : ${String(error?.message || 'fusion impossible').slice(0, 120)}`);
    }
  }
  const closed = [...known.values()].filter(item => !item.resolved_at && !open.has(item.source_key));
  if (closed.length)
    await env.DB.batch(
      closed.map(item => env.DB.prepare('DELETE FROM lmu_sync_conflicts WHERE source_key=? AND resolved_at IS NULL').bind(item.source_key))
    );
  return {merged, reported, errors};
}

// « Fusionner » on a report: the manager has seen what differs. Each entry goes to the closest official start.
export async function mergeReportedRace(env: Env, conflict: Row, details: Row, at: number) {
  const row = await env.DB.prepare('SELECT * FROM events WHERE id=? AND community_id<>?').bind(conflict.event_id, OFFICIAL).first();
  const official =
    row && (await env.DB.prepare('SELECT * FROM events WHERE id=? AND community_id=?').bind(details.officialId, OFFICIAL).first());
  // The race may have changed since the report (made private, started, moved).
  if (!official || !mergeable(row, at) || !matches(row, official))
    fail(409, 'Cette course a changé depuis le signalement. Relance la synchronisation.');
  await merge(env, row, details.officialId, at);
  await env.DB.prepare('DELETE FROM lmu_sync_conflicts WHERE source_key=?').bind(conflict.source_key).run();
  return {ok: true, mergedInto: details.officialId};
}
