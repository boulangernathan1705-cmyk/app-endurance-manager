// « Rendre officielle » (Nathan 2026-12-16): a race made by a community that looks like an official one. Only the
// platform managers make it official, after a check against the official race already on the site or the iRacing
// calendar (the TDZ admin had entered 6 h for a 4 h special event). Its entries and crews stay in their community.
import {fail, now} from './core.mjs';
import {OFFICIAL} from './api-shared.mjs';
import {planIracingEvents, IMPORT_AUTHOR} from './iracing-import.mjs';
import {sameRace, sameName} from '../shared/official-match.mjs';

const DAY = 86400000;
const minutesOf = row => Number(row.duration_minutes) || Number(row.duration_hours) * 60 || 0;
const asRace = row => ({id:row.id, name:row.name, circuit:row.circuit || '', eventType:row.event_type || '', schedulePending:Boolean(row.schedule_pending),
  departures:JSON.parse(row.departures || '[]'), durationMinutes:minutesOf(row), createdBy:row.created_by});

// The official race it looks like: one already on the site (imported or made by a manager), else an iRacing special
// event of the saved calendar (the hourly import may not have created it yet). Null when none.
export async function officialMatch(env, row, at = Date.now()) {
  if (!row || row.community_id === OFFICIAL || (row.format || 'endurance') === 'solo') return null;
  const race = asRace(row);
  if (!race.circuit || race.circuit.endsWith('-tbd')) return null;
  const rows = (await env.DB.prepare(`SELECT id,name,circuit,event_type,schedule_pending,departures,duration_minutes,duration_hours,created_by FROM events
    WHERE community_id=? AND circuit=? AND last_start>? AND id<>? ORDER BY last_start LIMIT 50`).bind(OFFICIAL, race.circuit, at - 2 * DAY, race.id || '').all()).results || [];
  const found = rows.map(asRace).find(official => sameRace(race, official));
  if (found) return {source:'site', eventId:found.id, name:found.name, circuit:found.circuit, durationMinutes:found.durationMinutes || null,
    starts:found.departures.filter(departure => !departure.tbd && departure.startsAt).map(departure => Number(departure.startsAt)).sort((a, b) => a - b).slice(0, 8),
    imported:found.createdBy === IMPORT_AUTHOR};
  if (!race.circuit.startsWith('iracing-')) return null;
  const seasons = (await env.DB.prepare(`SELECT name,payload FROM iracing_sync_sources WHERE name IN (
    'season:' || (SELECT json_extract(payload,'$.current') FROM iracing_sync_sources WHERE name='manifest'),
    'season:' || (SELECT json_extract(payload,'$.next') FROM iracing_sync_sources WHERE name='manifest'),
    'season:' || (SELECT json_extract(payload,'$.previous') FROM iracing_sync_sources WHERE name='manifest'))`).all()).results || [];
  for (const season of seasons) {
    let plans = [];
    try { plans = planIracingEvents(JSON.parse(season.payload), at, {code:season.name.slice(7), supplement:true, allowSeriesStarts:false}); } catch { continue; }
    for (const plan of plans) {
      if (!plan.special) continue;
      const official = {circuit:plan.input.circuit, eventType:'special', departures:[{date:plan.special.dateStart}, {date:plan.special.dateEnd || plan.special.dateStart}]};
      if (sameRace(race, official)) return {source:'iracing', name:plan.input.name, circuit:plan.input.circuit, durationMinutes:plan.input.durationMinutes || null,
        dateStart:plan.special.dateStart, dateEnd:plan.special.dateEnd || plan.special.dateStart, externalId:plan.externalId, identity:plan.identity || null, metadata:plan.metadata};
    }
  }
  return null;
}

// What differs from the official race (shown to the manager, who keeps or corrects each one).
export function officialDiffs(row, match) {
  if (!match) return [];
  const diffs = [];
  if (match.name && !sameName(row.name, match.name)) diffs.push({field:'name', current:row.name, expected:match.name});
  if (match.durationMinutes && minutesOf(row) !== match.durationMinutes) diffs.push({field:'durationMinutes', current:minutesOf(row), expected:match.durationMinutes});
  return diffs;
}

// The check before « Rendre officielle »: the official race found and what differs.
export async function officialCheck(env, row) {
  const match = await officialMatch(env, row);
  let blocked = '';
  if (match?.source === 'site') {
    const used = await env.DB.prepare('SELECT (SELECT COUNT(*) FROM registrations WHERE event_id=?) + (SELECT COUNT(*) FROM crews WHERE event_id=?) AS n').bind(match.eventId, match.eventId).first();
    if (Number(used?.n) > 0) blocked = `L’officielle « ${match.name} » existe déjà avec des inscrits : les pilotes doivent s’inscrire dessus.`;
  }
  const {metadata, ...shown} = match || {};
  return {match:match ? shown : null, diffs:officialDiffs(row, match), blocked};
}

// The race becomes official, with the corrections the manager kept. An empty official copy already on the site goes
// (this race takes its place in the iRacing import, which then never creates it again); one with entries stops it.
export async function makeOfficial(env, row, {version, apply = []} = {}) {
  if (row.community_id === OFFICIAL) return {ok:true};
  if ((row.format || 'endurance') === 'solo') fail(400, 'Un événement reste dans sa communauté.');
  if (version != null && version !== row.version) fail(409, 'Cet événement a changé. Actualise avant de réessayer.');
  const {match, diffs, blocked} = await officialCheck(env, row);
  if (blocked) fail(409, blocked);
  const wanted = new Set(Array.isArray(apply) ? apply : []);
  const value = field => wanted.has(field) ? diffs.find(diff => diff.field === field)?.expected : undefined;
  const name = String(value('name') ?? row.name).slice(0, 100);
  const minutes = Number(value('durationMinutes') ?? minutesOf(row));
  const isOfficial = 'EXISTS (SELECT 1 FROM events WHERE id=? AND community_id=?)';
  const statements = [env.DB.prepare('UPDATE events SET community_id=?,name=?,duration_minutes=?,duration_hours=?,version=version+1 WHERE id=? AND community_id=? AND version=?')
    .bind(OFFICIAL, name, minutes, Math.max(1, Math.ceil(minutes / 60)), row.id, row.community_id, row.version)];
  if (match?.source === 'site') {
    statements.push(
      env.DB.prepare(`UPDATE iracing_imports SET event_id=? WHERE community_id=? AND event_id=? AND ${isOfficial}`).bind(row.id, OFFICIAL, match.eventId, row.id, OFFICIAL),
      env.DB.prepare(`DELETE FROM events WHERE id=? AND community_id=? AND NOT EXISTS (SELECT 1 FROM registrations WHERE event_id=?) AND NOT EXISTS (SELECT 1 FROM crews WHERE event_id=?) AND ${isOfficial}`)
        .bind(match.eventId, OFFICIAL, match.eventId, match.eventId, row.id, OFFICIAL));
  } else if (match?.source === 'iracing') {
    // A row may already exist (an imported copy deleted by a manager is remembered): it now points to this race.
    statements.push(
      env.DB.prepare(`UPDATE iracing_imports SET event_id=? WHERE community_id=? AND (external_id=? OR source_identity=?) AND ${isOfficial}`)
        .bind(row.id, OFFICIAL, match.externalId, match.identity, row.id, OFFICIAL),
      env.DB.prepare(`INSERT INTO iracing_imports(community_id,external_id,event_id,created_at,source_identity,source_metadata) SELECT ?,?,?,?,?,?
        WHERE NOT EXISTS (SELECT 1 FROM iracing_imports WHERE community_id=? AND (external_id=? OR source_identity=?)) AND ${isOfficial}`)
        .bind(OFFICIAL, match.externalId, row.id, now(), match.identity, JSON.stringify(match.metadata || {}), OFFICIAL, match.externalId, match.identity, row.id, OFFICIAL));
  }
  const [updated] = await env.DB.batch(statements);
  if (!updated.meta.changes) fail(409, 'Cet événement a changé. Actualise avant de réessayer.');
  return {ok:true, name, durationMinutes:minutes, replaced:match?.source === 'site' ? match.eventId : null};
}
