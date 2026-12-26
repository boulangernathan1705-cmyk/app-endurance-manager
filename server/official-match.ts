// « Rendre officielle » (Nathan 2026-12-16): a race made by a community that looks like an official one. Only the
// platform managers make it official, after a check against the official race already on the site or the iRacing
// calendar (the TDZ admin had entered 6 h for a 4 h special event). Its entries and crews stay in their community.
import type {Env, Row} from './types.ts';
import {fail, now} from './core.ts';
import {OFFICIAL} from './api-shared.ts';
import {planIracingEvents, IMPORT_AUTHOR} from './iracing-import.ts';
import {sameRace, sameName} from '../shared/official-match.ts';

const DAY = 86400000;
const minutesOf = (row: Row) => Number(row.duration_minutes) || Number(row.duration_hours) * 60 || 0;
const asRace = (row: Row) => ({
  id: row.id,
  name: row.name,
  circuit: row.circuit || '',
  eventType: row.event_type || '',
  schedulePending: Boolean(row.schedule_pending),
  departures: JSON.parse(row.departures || '[]'),
  durationMinutes: minutesOf(row),
  createdBy: row.created_by
});

const LMU_IMPORT_AUTHOR = 'system:lmu';

// The official race it looks like: one already on the site (imported or made by a manager), else an iRacing special
// event of the saved calendar, or a cached LMU official team endurance. Null when none.
export async function officialMatch(env: Env, row: Row | null, at = Date.now()) {
  if (!row || row.community_id === OFFICIAL || (row.format || 'endurance') === 'solo') return null;
  const race = asRace(row);
  if (!race.circuit || race.circuit.endsWith('-tbd')) return null;
  const rows =
    (
      await env.DB.prepare(
        `SELECT id,name,circuit,event_type,schedule_pending,departures,duration_minutes,duration_hours,created_by FROM events
    WHERE community_id=? AND circuit=? AND last_start>? AND id<>? ORDER BY last_start LIMIT 50`
      )
        .bind(OFFICIAL, race.circuit, at - 2 * DAY, race.id || '')
        .all()
    ).results || [];
  const found = rows.map(asRace).find(official => sameRace(race, official));
  if (found)
    return {
      source: 'site',
      eventId: found.id,
      name: found.name,
      circuit: found.circuit,
      durationMinutes: found.durationMinutes || null,
      starts: found.departures
        .filter((departure: Row) => !departure.tbd && departure.startsAt)
        .map((departure: Row) => Number(departure.startsAt))
        .sort((a: number, b: number) => a - b)
        .slice(0, 8),
      imported: found.createdBy === IMPORT_AUTHOR || found.createdBy === LMU_IMPORT_AUTHOR
    };
  if (!race.circuit.startsWith('iracing-')) {
    const lmuSources =
      (
        await env.DB.prepare(
          "SELECT payload FROM lmu_sync_sources WHERE name IN ('special-calendar','season-thread','season-forum','season-championships','season-paste') ORDER BY saved_at DESC LIMIT 8"
        ).all()
      ).results || [];
    for (const src of lmuSources) {
      let decoded;
      try {
        const parsed = JSON.parse(src.payload || '{}');
        decoded = parsed && typeof parsed === 'object' && 'data' in parsed ? parsed.data : parsed;
      } catch {
        continue;
      }
      const plans = [...(decoded?.events || []), ...(decoded?.teamEvents || [])];
      for (const plan of plans) {
        if (!plan?.input?.circuit || plan.input.circuit !== race.circuit) continue;
        const official = {
          circuit: plan.input.circuit,
          eventType: plan.input.eventType || 'special',
          schedulePending: Boolean(plan.input.schedulePending),
          departures: plan.input.departures || []
        };
        // A TBA article uses Sunday night as a placeholder: match its entire official Fri–Sun weekend.
        const weekStart = Date.parse(`${plan.weekStart}T00:00:00Z`);
        const inSpecialWeekend =
          official.eventType === 'special' &&
          official.schedulePending &&
          Number.isFinite(weekStart) &&
          race.departures.some((d: Row) => {
            const time = Number(d.startsAt);
            return time >= weekStart + 3 * DAY && time < weekStart + 6 * DAY;
          });
        if (inSpecialWeekend || sameRace(race, official)) {
          const starts = official.departures
            .filter((d: Row) => !d.tbd && d.startsAt)
            .map((d: Row) => Number(d.startsAt))
            .sort((a: number, b: number) => a - b);
          return {
            source: 'lmu',
            name: plan.input.name,
            circuit: plan.input.circuit,
            durationMinutes: plan.input.durationMinutes || null,
            starts: starts.slice(0, 8),
            dateStart: plan.weekStart || null,
            externalId: plan.externalId,
            identity: plan.identity || plan.externalId,
            metadata: plan.metadata || {}
          };
        }
      }
    }
    return null;
  }
  const seasons =
    (
      await env.DB.prepare(
        `SELECT name,payload FROM iracing_sync_sources WHERE name IN (
    'season:' || (SELECT json_extract(payload,'$.current') FROM iracing_sync_sources WHERE name='manifest'),
    'season:' || (SELECT json_extract(payload,'$.next') FROM iracing_sync_sources WHERE name='manifest'),
    'season:' || (SELECT json_extract(payload,'$.previous') FROM iracing_sync_sources WHERE name='manifest'))`
      ).all()
    ).results || [];
  for (const season of seasons) {
    let plans: Row[] = [];
    try {
      plans = planIracingEvents(JSON.parse(season.payload), at, {code: season.name.slice(7), supplement: true, allowSeriesStarts: false});
    } catch {
      continue;
    }
    for (const plan of plans) {
      if (!plan.special) continue;
      const official = {
        circuit: plan.input.circuit,
        eventType: 'special',
        departures: [{date: plan.special.dateStart}, {date: plan.special.dateEnd || plan.special.dateStart}]
      };
      if (sameRace(race, official))
        return {
          source: 'iracing',
          name: plan.input.name,
          circuit: plan.input.circuit,
          durationMinutes: plan.input.durationMinutes || null,
          dateStart: plan.special.dateStart,
          dateEnd: plan.special.dateEnd || plan.special.dateStart,
          externalId: plan.externalId,
          identity: plan.identity || null,
          metadata: plan.metadata
        };
    }
  }
  return null;
}

// What differs from the official race (shown to the manager, who keeps or corrects each one).
export function officialDiffs(row: Row, match: Row | null) {
  if (!match) return [];
  const diffs: Row[] = [];
  if (match.name && !sameName(row.name, match.name)) diffs.push({field: 'name', current: row.name, expected: match.name});
  if (match.durationMinutes && minutesOf(row) !== match.durationMinutes)
    diffs.push({field: 'durationMinutes', current: minutesOf(row), expected: match.durationMinutes});
  return diffs;
}

// The check before « Rendre officielle »: the official race found and what differs. With an official copy already on
// the site, the two merge (the official race stays, it follows the iRacing import); blocked says why they cannot.
export async function officialCheck(env: Env, row: Row) {
  const match = await officialMatch(env, row);
  let blocked = '';
  if (match?.source === 'site') {
    const official = await env.DB.prepare('SELECT * FROM events WHERE id=?').bind(match.eventId).first();
    blocked = (await mergePlan(env, row, official!)).blocked;
  }
  const {metadata, ...shown} = match || {};
  return {match: match ? shown : null, diffs: officialDiffs(row, match), blocked};
}

// Copies of rows (same ids) with some columns changed.
function inserts(env: Env, table: string, rows: Row[], override: (row: Row) => Row = () => ({}), {ignore = false} = {}) {
  return rows.map((row: Row) => {
    const values: Row = {...row, ...override(row)},
      keys = Object.keys(values);
    return env.DB.prepare(
      `INSERT ${ignore ? 'OR IGNORE ' : ''}INTO ${table}(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`
    ).bind(...keys.map(key => values[key]));
  });
}

// Each start of the community race goes to the official start closest in time (the waiting start when it has none).
function departureMap(row: Row, official: Row) {
  const theirs = JSON.parse(official.departures || '[]'),
    timed = theirs.filter((departure: Row) => !departure.tbd && departure.startsAt);
  const fallback = theirs.find((departure: Row) => departure.tbd) || theirs[0];
  return new Map<string, string>(
    JSON.parse(row.departures || '[]').map((departure: Row) => {
      const at = Number(departure.startsAt) || 0;
      const closest =
        at && timed.length
          ? timed.reduce((best: Row, item: Row) => (Math.abs(item.startsAt - at) < Math.abs(best.startsAt - at) ? item : best))
          : fallback;
      return [departure.id, closest?.id];
    })
  );
}

// What moves to the official race: the entries (a pilot already entered there keeps that entry), the crews with their
// members, crew requests, absences, sent reminders and comments. A category the official race does not have stops it.
export async function mergePlan(env: Env, row: Row, official: Row) {
  const all = (sql: string, ...values: any[]) =>
    env.DB.prepare(sql)
      .bind(...values)
      .all()
      .then((result: Row) => (result.results || []) as Row[]);
  const [crews, registrations, members, requests, absences, reminders, bellReminders, feedback, messages, ratings, hearts, present] =
    await Promise.all([
      all('SELECT * FROM crews WHERE event_id=?', row.id),
      all('SELECT * FROM registrations WHERE event_id=?', row.id),
      all('SELECT m.* FROM crew_members m JOIN crews c ON c.id=m.crew_id WHERE c.event_id=?', row.id),
      all("SELECT * FROM crew_requests WHERE event_id=? AND status='pending'", row.id),
      all('SELECT * FROM event_absences WHERE event_id=?', row.id),
      all('SELECT * FROM race_reminders WHERE event_id=?', row.id),
      all('SELECT * FROM race_bell_reminders WHERE event_id=?', row.id),
      all('SELECT * FROM event_feedback_sessions WHERE event_id=?', row.id),
      // The comments before their answers (parent_id refers to them).
      all('SELECT * FROM event_feedback_messages WHERE event_id=? ORDER BY parent_id IS NOT NULL,created_at', row.id),
      all('SELECT * FROM event_feedback_ratings WHERE event_id=?', row.id),
      all('SELECT * FROM event_feedback_hearts WHERE event_id=?', row.id),
      all('SELECT departure_id,participant_id FROM registrations WHERE event_id=?', official.id)
    ]);
  const map = departureMap(row, official),
    categories = new Set(JSON.parse(official.categories || '[]'));
  const missing = [
    ...new Set(
      [...crews, ...registrations].map(item => item.category).filter(category => category && category !== '*' && !categories.has(category))
    )
  ];
  const blocked =
    !map.size || [...map.values()].some(value => !value)
      ? 'L’officielle n’a pas de départ où placer les inscrits.'
      : missing.length
        ? `L’officielle n’a pas la catégorie ${missing.join(', ')} : ajoute-la avant de fusionner.`
        : '';
  // One entry per pilot, start and category (two starts of the community race can land on the same official start).
  const taken = new Set(present.map((item: Row) => `${item.departure_id}|${item.participant_id}`)),
    kept: Row[] = [],
    seen = new Set();
  for (const registration of registrations) {
    const departure = map.get(registration.departure_id),
      key = `${departure}|${registration.participant_id}`;
    if (taken.has(key) || seen.has(`${key}|${registration.category}`)) continue;
    seen.add(`${key}|${registration.category}`);
    kept.push(registration);
  }
  const keptIds = new Set(kept.map(item => item.id)),
    placed = new Set();
  const keptMembers = members.filter((member: Row) => {
    const registration = kept.find(item => item.id === member.registration_id);
    if (!registration) return false;
    const key = `${map.get(registration.departure_id)}|${registration.participant_id}`;
    if (placed.has(key)) return false;
    placed.add(key);
    return true;
  });
  return {
    blocked,
    map,
    crews,
    kept,
    keptIds,
    members: keptMembers,
    requests,
    absences,
    reminders,
    bellReminders,
    feedback,
    messages,
    ratings,
    hearts
  };
}

// The community race merges into the official copy: everything moves (same ids, so the crews keep their Discord
// channels), then the community race is deleted. One batch: all of it or nothing.
export async function mergeIntoOfficial(env: Env, row: Row, officialId: string) {
  const official = await env.DB.prepare('SELECT * FROM events WHERE id=? AND community_id=?').bind(officialId, OFFICIAL).first();
  if (!official) fail(409, 'L’officielle a changé. Actualise avant de réessayer.');
  const plan = await mergePlan(env, row, official);
  if (plan.blocked) fail(409, plan.blocked);
  const to = (departure: string) => plan.map.get(departure);
  const statements = [
    env.DB.prepare('DELETE FROM events WHERE id=? AND community_id=? AND version=?').bind(row.id, row.community_id, row.version),
    env.DB.prepare('INSERT INTO events(name) SELECT NULL WHERE changes() = 0'),
    ...inserts(env, 'crews', plan.crews, (crew: Row) => ({event_id: official.id, departure_id: to(crew.departure_id)})),
    ...inserts(env, 'registrations', plan.kept, (registration: Row) => ({
      event_id: official.id,
      departure_id: to(registration.departure_id)
    })),
    ...inserts(env, 'crew_members', plan.members),
    ...inserts(
      env,
      'crew_requests',
      plan.requests,
      (request: Row) => ({
        event_id: official.id,
        departure_id: to(request.departure_id),
        registration_ids: JSON.stringify(JSON.parse(request.registration_ids || '[]').filter((id: string) => plan.keptIds.has(id)))
      }),
      {ignore: true}
    ),
    ...inserts(env, 'event_absences', plan.absences, () => ({event_id: official.id}), {ignore: true}),
    ...inserts(
      env,
      'race_reminders',
      plan.reminders,
      (reminder: Row) => ({event_id: official.id, departure_id: to(reminder.departure_id)}),
      {ignore: true}
    ),
    ...inserts(
      env,
      'race_bell_reminders',
      plan.bellReminders,
      (reminder: Row) => ({event_id: official.id, departure_id: to(reminder.departure_id)}),
      {ignore: true}
    ),
    ...(
      [
        ['event_feedback_sessions', plan.feedback],
        ['event_feedback_messages', plan.messages],
        ['event_feedback_ratings', plan.ratings],
        ['event_feedback_hearts', plan.hearts]
      ] as [string, Row[]][]
    ).flatMap(([table, rows]) => inserts(env, table, rows, () => ({event_id: official.id}), {ignore: true})),
    env.DB.prepare('UPDATE combo_notes SET event_id=? WHERE event_id=?').bind(official.id, row.id),
    env.DB.prepare('UPDATE events SET version=version+1 WHERE id=? AND community_id=? AND version=?').bind(
      official.id,
      OFFICIAL,
      official.version
    ),
    env.DB.prepare('INSERT INTO events(name) SELECT NULL WHERE changes() = 0')
  ];
  let deleted;
  try {
    [deleted] = await env.DB.batch(statements);
  } catch (error) {
    if (error instanceof Error && /NOT NULL constraint failed: events\.name/i.test(error.message)) {
      fail(409, 'Cet événement a changé. Actualise avant de réessayer.');
    }
    throw error;
  }
  if (!deleted.meta.changes) fail(409, 'Cet événement a changé. Actualise avant de réessayer.');
  return {ok: true, name: official.name, durationMinutes: minutesOf(official), mergedInto: official.id};
}

// « Rendre officielle »: merged into the official copy already on the site, otherwise the race itself becomes
// official, with the corrections the manager kept (and linked to the iRacing special event it matches, which the
// hourly import then follows and never creates again).
export async function makeOfficial(
  env: Env,
  row: Row,
  {version, apply = [], at = Date.now()}: {version?: number | null; apply?: string[]; at?: number} = {}
): Promise<Row> {
  if (row.community_id === OFFICIAL) return {ok: true};
  if ((row.format || 'endurance') === 'solo') fail(400, 'Un événement reste dans sa communauté.');
  if (version != null && version !== row.version) fail(409, 'Cet événement a changé. Actualise avant de réessayer.');
  const match = await officialMatch(env, row, at);
  if (match?.source === 'site') return mergeIntoOfficial(env, row, match.eventId);
  const diffs = officialDiffs(row, match);
  const wanted = new Set(Array.isArray(apply) ? apply : []);
  const value = (field: string) => (wanted.has(field) ? diffs.find(diff => diff.field === field)?.expected : undefined);
  const name = String(value('name') ?? row.name).slice(0, 100);
  const minutes = Number(value('durationMinutes') ?? minutesOf(row));
  const isOfficial = 'EXISTS (SELECT 1 FROM events WHERE id=? AND community_id=?)';
  const author = match?.source === 'lmu' ? LMU_IMPORT_AUTHOR : match ? IMPORT_AUTHOR : row.created_by;
  const statements = [
    env.DB.prepare(
      'UPDATE events SET community_id=?,name=?,duration_minutes=?,duration_hours=?,created_by=?,version=version+1 WHERE id=? AND community_id=? AND version=?'
    ).bind(OFFICIAL, name, minutes, Math.max(1, Math.ceil(minutes / 60)), author, row.id, row.community_id, row.version)
  ];
  if (match?.source === 'iracing') {
    // A row may already exist (an imported copy deleted by a manager is remembered): it now points to this race.
    statements.push(
      env.DB.prepare(
        `UPDATE iracing_imports SET event_id=? WHERE community_id=? AND (external_id=? OR source_identity=?) AND ${isOfficial}`
      ).bind(row.id, OFFICIAL, match.externalId, match.identity, row.id, OFFICIAL),
      env.DB.prepare(
        `INSERT INTO iracing_imports(community_id,external_id,event_id,created_at,source_identity,source_metadata) SELECT ?,?,?,?,?,?
        WHERE NOT EXISTS (SELECT 1 FROM iracing_imports WHERE community_id=? AND (external_id=? OR source_identity=?)) AND ${isOfficial}`
      ).bind(
        OFFICIAL,
        match.externalId,
        row.id,
        now(),
        match.identity,
        JSON.stringify(match.metadata || {}),
        OFFICIAL,
        match.externalId,
        match.identity,
        row.id,
        OFFICIAL
      )
    );
  } else if (match?.source === 'lmu') {
    statements.push(
      env.DB.prepare(
        `UPDATE lmu_imports SET event_id=? WHERE community_id=? AND (external_id=? OR source_identity=?) AND ${isOfficial}`
      ).bind(row.id, OFFICIAL, match.externalId, match.identity, row.id, OFFICIAL),
      env.DB.prepare(
        `INSERT INTO lmu_imports(community_id,external_id,event_id,source_identity,source_metadata) SELECT ?,?,?,?,?
        WHERE NOT EXISTS (SELECT 1 FROM lmu_imports WHERE community_id=? AND (external_id=? OR source_identity=?)) AND ${isOfficial}`
      ).bind(
        OFFICIAL,
        match.externalId,
        row.id,
        match.identity,
        JSON.stringify(match.metadata || {}),
        OFFICIAL,
        match.externalId,
        match.identity,
        row.id,
        OFFICIAL
      )
    );
  }
  const [updated] = await env.DB.batch(statements);
  if (!updated.meta.changes) fail(409, 'Cet événement a changé. Actualise avant de réessayer.');
  return {ok: true, name, durationMinutes: minutes, mergedInto: null};
}
