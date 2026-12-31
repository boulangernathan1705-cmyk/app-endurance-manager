import type {Env, Row} from './types.ts';
import {fail, id, validateEvent} from './core.ts';
import {entriesOf, moveToOfficialStarts, usedCategories} from './official-starts.ts';
import {alertSyncFailure} from './sync-alerts.ts';

const MINUTE = 60_000;
const DAY = 1_440 * MINUTE;
const LEASE = 4 * MINUTE;
const MAX_SOURCE_BYTES = 5_000_000;

const all = async (env: Env, sql: string, ...args: any[]) =>
  (
    await env.DB.prepare(sql)
      .bind(...args)
      .all()
  ).results || [];

export async function withIracingLock(env: Env, work: (token: string) => Promise<Row>): Promise<Row> {
  const token = id(),
    at = Date.now();
  const acquired = await env.DB.prepare('UPDATE iracing_sync_lock SET token=?,expires_at=? WHERE id=1 AND expires_at<=?')
    .bind(token, at + LEASE, at)
    .run();
  if (!acquired.meta.changes) return {busy: true};
  try {
    return await work(token);
  } finally {
    await env.DB.prepare("UPDATE iracing_sync_lock SET token='',expires_at=0 WHERE id=1 AND token=?").bind(token).run();
  }
}

export async function readIracingSource(
  env: Env,
  key: string,
  url: string,
  fetchImpl: typeof fetch,
  validate: (data: any, previous: any) => any,
  timestamp: number,
  {format = 'json'} = {}
): Promise<Row> {
  const cached = await env.DB.prepare('SELECT payload,etag,saved_at FROM iracing_sync_sources WHERE name=?').bind(key).first();
  const previous = cached ? JSON.parse(cached.payload) : null;
  try {
    const headers = {Accept: format === 'text' ? 'text/html' : 'application/json', ...(cached?.etag ? {'If-None-Match': cached.etag} : {})};
    const response = await fetchImpl(url, {headers, signal: AbortSignal.timeout(10_000)});
    if (response.status === 304 && previous != null) return {data: previous, status: 'unchanged', savedAt: cached?.saved_at};
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const length = Number(response.headers.get('Content-Length'));
    if (length > MAX_SOURCE_BYTES) throw new Error('réponse trop volumineuse');
    const reader = response.body?.getReader();
    if (!reader) throw new Error('réponse vide');
    const decoder = new TextDecoder();
    let bytes = 0,
      raw = '';
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_SOURCE_BYTES) {
        await reader.cancel();
        throw new Error('réponse trop volumineuse');
      }
      raw += decoder.decode(value, {stream: true});
    }
    const body = raw + decoder.decode();
    const data = validate(format === 'text' ? body : JSON.parse(body), previous);
    const payload = JSON.stringify(data),
      etag = response.headers.get('ETag')?.slice(0, 512) ?? null;
    if (new TextEncoder().encode(payload).length > 1_900_000) throw new Error('calendrier validé trop volumineux');
    const changed = payload !== cached?.payload;
    if (changed || etag !== cached?.etag) {
      await env.DB.prepare(
        `INSERT INTO iracing_sync_sources(name,payload,etag,saved_at) VALUES(?,?,?,?)
        ON CONFLICT(name) DO UPDATE SET payload=excluded.payload,etag=excluded.etag,saved_at=excluded.saved_at`
      )
        .bind(key, payload, etag, changed ? timestamp : cached?.saved_at)
        .run();
    }
    return {data, status: changed ? 'available' : 'unchanged', savedAt: changed ? timestamp : cached?.saved_at};
  } catch (error) {
    return {
      data: previous,
      status: previous == null ? 'unavailable' : 'stale',
      savedAt: cached?.saved_at ?? null,
      error: String(error.message || 'source indisponible').slice(0, 140)
    };
  }
}

export async function runIracingSync(env: Env, mode: string, timestamp: number, scheduled: boolean, work: (token: string) => Promise<Row>) {
  if (env.IRACING_IMPORT === 'off') return {disabled: true};
  return withIracingLock(env, async (token: string) => {
    if (scheduled && mode === 'calendar') {
      const recent = await env.DB.prepare('SELECT finished_at,status FROM iracing_sync_runs WHERE mode=? ORDER BY started_at DESC LIMIT 1')
        .bind(mode)
        .first();
      const delay = recent?.status === 'ok' ? 360 * MINUTE : 60 * MINUTE;
      if (recent && timestamp - recent.finished_at < delay) return {deferred: true, created: 0, completed: 0};
    }
    const started = Date.now();
    let summary: Row, status, error;
    try {
      summary = await work(token);
      status = summary.errors?.length ? 'partial' : 'ok';
    } catch (caught) {
      error = caught;
      summary = {sources: caught.sources || {}, errors: [String(caught.message || 'synchronisation interrompue').slice(0, 140)]};
      status = 'failed';
    }
    if (summary.idle) return summary;
    await env.DB.batch([
      env.DB.prepare('INSERT INTO iracing_sync_runs VALUES(?,?,?,?,?,?)').bind(
        token,
        mode,
        timestamp,
        timestamp + Math.max(0, Date.now() - started),
        status,
        JSON.stringify(summary)
      ),
      env.DB.prepare('DELETE FROM iracing_sync_runs WHERE started_at < ?').bind(timestamp - 14 * DAY)
    ]);
    if (status === 'failed') {
      await alertSyncFailure(env, {
        key: `sync:iracing:${mode}`,
        label: mode === 'special' ? 'iRacing (événements spéciaux)' : 'iRacing (calendrier)',
        runsTable: 'iracing_sync_runs',
        mode,
        detail: Array.isArray(summary.errors) ? String(summary.errors[0] || '') : '',
        atMs: timestamp
      });
    }
    if (error) throw error;
    return summary;
  });
}

export function conflictKey(plan: Row) {
  return plan.identity || plan.externalId;
}

export async function recordIracingConflict(env: Env, plan: Row, row: Row | null | undefined, details: Row, timestamp: number) {
  const payload = JSON.stringify(details);
  const result = await env.DB.prepare(
    `INSERT INTO iracing_sync_conflicts(source_key,event_id,name,details,updated_at) VALUES(?,?,?,?,?)
    ON CONFLICT(source_key) DO UPDATE SET event_id=excluded.event_id,name=excluded.name,details=excluded.details,updated_at=excluded.updated_at,resolved_at=NULL
    WHERE details<>excluded.details OR event_id IS NOT excluded.event_id`
  )
    .bind(conflictKey(plan), row?.id ?? null, plan.input?.name || plan.name, payload, timestamp)
    .run();
  return Boolean(result.meta.changes);
}

export async function clearIracingConflict(env: Env, plan: Row) {
  await env.DB.prepare('DELETE FROM iracing_sync_conflicts WHERE source_key=? AND resolved_at IS NULL').bind(conflictKey(plan)).run();
}

export function notificationStatement(
  env: Env,
  event: Row,
  change: Row,
  {departureIds, token = null}: {departureIds?: string[]; token?: string | null} = {}
) {
  const data = JSON.stringify({eventName: event.name, game: 'iracing', ...change});
  // A single set operation scopes the audience to the affected starts and keeps crew owners in the loop.
  return env.DB.prepare(
    `INSERT INTO notifications(id,user_id,community_id,official,kind,event_id,data,created_at)
    SELECT lower(hex(randomblob(16))),user_id,min(community_id),1,'race_changed',?,?,unixepoch() FROM (
      SELECT p.user_id,r.community_id FROM registrations r JOIN participants p ON p.id=r.participant_id
      WHERE r.event_id=? AND r.status!='unavailable' AND (? IS NULL OR r.departure_id IN (SELECT value FROM json_each(?)))
      UNION ALL SELECT owner_user_id,community_id FROM crews
      WHERE event_id=? AND (? IS NULL OR departure_id IN (SELECT value FROM json_each(?)))
    ) WHERE user_id IS NOT NULL AND (? IS NULL OR EXISTS(SELECT 1 FROM iracing_imports WHERE event_id=? AND reconcile_token=?)) GROUP BY user_id`
  ).bind(
    event.id,
    data,
    event.id,
    departureIds ? JSON.stringify(departureIds) : null,
    JSON.stringify(departureIds || []),
    event.id,
    departureIds ? JSON.stringify(departureIds) : null,
    JSON.stringify(departureIds || []),
    token,
    event.id,
    token
  );
}

const APPLICABLE_FIELDS = new Set(['name', 'circuit', 'durationMinutes', 'categories', 'rounds', 'driverChangeRequired', 'starts']);
const sameValue = (a: Row, b: Row) => JSON.stringify(a) === JSON.stringify(b);
const localClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Paris',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
});
function officialDeparture(startsAt: number) {
  const p = Object.fromEntries(localClock.formatToParts(new Date(startsAt)).map(part => [part.type, part.value]));
  return {date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, startsAt};
}
// A value that iRacing changed and that the site kept, because of a correction by hand or of the pilots entered: the
// manager only confirms which one stays.
export const applicableIssue = (issue: Row) => ['manual', 'occupied'].includes(issue.reason) && APPLICABLE_FIELDS.has(issue.field);
// A report that only says what iRacing has not published yet (duration, circuit, all the starts): the next checks complete
// or add the race by themselves, there is nothing to confirm.
const UNPUBLISHED = new Set(['duration', 'categories', 'series', 'starts', 'circuit', 'invalid', 'cancelled', 'postponed']);
// A special event left out for its unknown duration is the exception: two months before it, the pilots need it (2026-12-28).
const SPECIAL_NOTICE_MS = 60 * 86_400_000;
export function awaitsIracing(eventId: string | null | undefined, details: Row, timestamp = Date.now()) {
  if (!eventId && details.reason === 'duration') {
    const start = Date.parse(details.incoming?.dateStart),
      end = Date.parse(details.incoming?.dateEnd || details.incoming?.dateStart) + 86_400_000;
    // Over, there is nothing left to complete.
    if (start - timestamp <= SPECIAL_NOTICE_MS && timestamp < end) return false;
  }
  if (Array.isArray(details.fields))
    return !details.fields.some((issue: Row) => applicableIssue(issue) || issue.reason === 'capacity' || issue.field === 'status');
  return UNPUBLISHED.has(details.reason) && (!eventId || !['cancelled', 'postponed'].includes(details.reason));
}

async function applyIracingConflict(env: Env, key: string, revision: number, at: number) {
  const result = await withIracingLock(env, async () => {
    const db = env.DB;
    const conflict = await db
      .prepare('SELECT * FROM iracing_sync_conflicts WHERE source_key=? AND updated_at=? AND resolved_at IS NULL')
      .bind(key, revision)
      .first();
    if (!conflict) fail(409, 'Ce conflit a changé. Actualise le suivi.');
    const details = JSON.parse(conflict.details);
    const issues: Row[] = (details.fields || []).filter(applicableIssue);
    if (!conflict.event_id || !issues.length) fail(409, 'Il n’y a rien à appliquer pour ce signalement.');
    const row = await db
      .prepare(
        `SELECT e.*,i.external_id,i.source_snapshot,(SELECT revision FROM event_list_revision WHERE id=1) AS revision
      FROM events e JOIN iracing_imports i ON i.event_id=e.id AND i.community_id='official'
      WHERE e.id=? AND e.community_id='official' AND e.created_by='system:iracing'`
      )
      .bind(conflict.event_id)
      .first();
    if (!row) fail(409, 'La course officielle n’existe plus. Actualise le suivi.');
    if (row.official_schedule_status) fail(409, 'La course est annulée ou reportée officiellement.');
    const entries = await entriesOf(env, row.id);
    const old = JSON.parse(row.departures),
      real = old.filter((d: Row) => !d.tbd),
      current: Row = {
        name: row.name,
        circuit: row.circuit,
        durationMinutes: Number(row.duration_minutes) || Number(row.duration_hours) * 60,
        categories: JSON.parse(row.categories),
        rounds: JSON.parse(row.rounds || '[]'),
        driverChangeRequired: row.driver_change_required == null ? null : Boolean(row.driver_change_required),
        starts: real
          .map((d: Row) => d.startsAt)
          .filter((t: number) => t > at)
          .sort((a: number, b: number) => a - b)
      };
    const selected: Row = {...current};
    const fields = new Set<string>();
    for (const issue of issues) {
      const local = issue.field === 'starts' && Array.isArray(issue.local) ? issue.local.filter((t: number) => t > at) : issue.local;
      if (!sameValue(current[issue.field], local)) fail(409, 'La course a changé depuis ce signalement. Actualise le suivi.');
      selected[issue.field] = issue.incoming;
      fields.add(issue.field);
    }
    // A category already used by a pilot or a crew stays next to the official ones.
    const officialCategories = selected.categories;
    if (fields.has('categories')) selected.categories = [...new Set([...selected.categories, ...usedCategories(entries)])];
    let departures = old;
    if (fields.has('starts')) {
      if (!Array.isArray(selected.starts) || !selected.starts.length || selected.starts.some((t: number) => !Number.isSafeInteger(t)))
        fail(409, 'Les horaires officiels ne sont pas exploitables.');
      const future = [...new Set<number>(selected.starts.filter((t: number) => t > at))].sort((a, b) => a - b);
      if (!future.length) fail(409, 'Les départs proposés sont déjà passés.');
      const byTime = new Map(real.map((d: Row) => [d.startsAt, d]));
      // Pilots who still have to pick their time keep the waiting start.
      const waiting = old.filter((d: Row) => d.tbd && [...entries.regs, ...entries.crews].some(item => item.departure_id === d.id));
      departures = [...waiting, ...real.filter((d: Row) => d.startsAt <= at), ...future.map(t => byTime.get(t) || officialDeparture(t))];
      selected.starts = future;
    }
    const input = {
      ...selected,
      format: row.format,
      sim: row.sim,
      eventType: row.event_type,
      access: row.access,
      capacity: row.capacity,
      details: JSON.parse(row.details || '{}'),
      schedulePending: fields.has('starts') ? false : Boolean(row.schedule_pending),
      departures
    };
    const data: Row = validateEvent(input, row, {officialImport: true});
    // In solo, duration, track and classes derive from rounds. Never accept a conflicting combination.
    for (const field of fields) {
      const value =
        field === 'starts'
          ? data.departures.filter((d: Row) => !d.tbd && d.startsAt > at).map((d: Row) => d.startsAt)
          : field === 'driverChangeRequired'
            ? (data.driverChangeRequired ?? null)
            : data[field];
      if (!sameValue(value, selected[field])) fail(409, 'Ces valeurs doivent être arbitrées ensemble dans la fiche course.');
    }
    const snapshot = JSON.parse(row.source_snapshot || '{}');
    for (const field of fields) snapshot[field] = field === 'categories' ? officialCategories : selected[field];
    const moves = fields.has('starts') ? moveToOfficialStarts(env, row.id, old, data, entries, {single: true}) : [];
    try {
      await db.batch([
        // An entry, a crew or an edit since the race was read: nothing is written.
        db
          .prepare(
            `SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM events WHERE id=? AND version=?)
            OR (SELECT revision FROM event_list_revision WHERE id=1) IS NOT ? THEN json('iracing_revision_changed') END`
          )
          .bind(row.id, row.version, row.revision),
        ...moves,
        db
          .prepare(
            `UPDATE events SET name=?,circuit=?,duration_hours=?,duration_minutes=?,categories=?,rounds=?,departures=?,
          driver_change_required=?,schedule_pending=?,version=version+1 WHERE id=? AND version=?
          AND official_schedule_status IS NULL
          AND EXISTS(SELECT 1 FROM iracing_sync_conflicts WHERE source_key=? AND updated_at=? AND resolved_at IS NULL)`
          )
          .bind(
            data.name,
            data.circuit,
            data.durationHours,
            data.durationMinutes,
            JSON.stringify(data.categories),
            JSON.stringify(data.rounds),
            JSON.stringify(data.departures),
            data.driverChangeRequired == null ? null : Number(data.driverChangeRequired),
            data.schedulePending ? 1 : 0,
            row.id,
            row.version,
            key,
            revision
          ),
        db
          .prepare("UPDATE iracing_imports SET source_snapshot=? WHERE community_id='official' AND external_id=? AND changes()=1")
          .bind(JSON.stringify(snapshot), row.external_id),
        db
          .prepare(
            'UPDATE iracing_sync_conflicts SET resolved_at=? WHERE source_key=? AND updated_at=? AND resolved_at IS NULL AND changes()=1'
          )
          .bind(at, key, revision),
        db.prepare("SELECT CASE WHEN changes()<>1 THEN json('iracing_conflict_stale') END"),
        ...(entries.regs.length || entries.crews.length
          ? [
              notificationStatement(
                env,
                {...row, name: data.name},
                {
                  changes: [...fields].map(field => (field === 'durationMinutes' ? 'duration' : field))
                }
              )
            ]
          : [])
      ]);
    } catch (error) {
      if (/malformed JSON/i.test(error.message)) fail(409, 'La course ou les inscriptions ont changé. Actualise le suivi.');
      throw error;
    }
    return {ok: true, applied: true};
  });
  if (result.busy) fail(409, 'Une synchronisation iRacing est déjà en cours.');
  return result;
}

export async function resolveIracingConflict(env: Env, key: string, revision: number, action = 'keep', {at = Date.now()} = {}) {
  if (action === 'apply') return applyIracingConflict(env, key, revision, at);
  if (action !== 'keep') fail(400, 'Décision invalide.');
  const result = await env.DB.prepare(
    'UPDATE iracing_sync_conflicts SET resolved_at=? WHERE source_key=? AND updated_at=? AND resolved_at IS NULL'
  )
    .bind(at, key, revision)
    .run();
  if (!result.meta.changes) fail(409, 'Ce conflit a changé. Actualise le suivi.');
  return {ok: true};
}

export async function iracingSupervision(env: Env, timestamp = Date.now()) {
  const [sources, history, conflicts, waiting, upcoming, lastCalendar, lastSpecial, manifest] = await Promise.all([
    all(env, 'SELECT name,saved_at FROM iracing_sync_sources ORDER BY name'),
    all(env, 'SELECT * FROM iracing_sync_runs ORDER BY started_at DESC LIMIT 24'),
    all(
      env,
      `SELECT c.*,
      (SELECT count(*) FROM registrations WHERE event_id=c.event_id) AS registrations,
      (SELECT count(*) FROM crews WHERE event_id=c.event_id) AS crews,
      (SELECT official_schedule_status FROM events WHERE id=c.event_id) AS official_schedule_status
      FROM iracing_sync_conflicts c WHERE resolved_at IS NULL ORDER BY updated_at DESC LIMIT 60`
    ),
    all(
      env,
      "SELECT id,name,last_start FROM events WHERE community_id='official' AND created_by='system:iracing' AND schedule_pending=1 AND last_start>=? ORDER BY last_start LIMIT 60",
      timestamp - 7 * DAY
    ),
    // The next official endurances, for « Calendriers ».
    all(
      env,
      `SELECT id,name,departures,schedule_pending,last_start FROM events WHERE community_id='official' AND created_by='system:iracing'
      AND format<>'solo' AND last_start>=? ORDER BY last_start LIMIT 12`,
      timestamp
    ),
    env.DB.prepare(
      "SELECT finished_at FROM iracing_sync_runs WHERE mode='calendar' AND status='ok' ORDER BY started_at DESC LIMIT 1"
    ).first(),
    env.DB.prepare(
      "SELECT finished_at FROM iracing_sync_runs WHERE mode='special' AND status='ok' ORDER BY started_at DESC LIMIT 1"
    ).first(),
    env.DB.prepare("SELECT payload FROM iracing_sync_sources WHERE name='manifest'").first()
  ]);
  const reports = conflicts.map((row: Row): Row => ({...row, details: JSON.parse(row.details)})),
    awaited = reports.filter((row: Row) => awaitsIracing(row.event_id, row.details, timestamp));
  return {
    sources,
    history: history.map((row: Row) => ({...row, summary: JSON.parse(row.summary)})),
    conflicts: reports
      .filter((row: Row) => !awaited.includes(row))
      .map((row: Row): Row => ({
        ...row,
        canApply: Boolean(row.event_id && !row.official_schedule_status && row.details.fields?.some(applicableIssue))
      })),
    // Announced, but not complete enough on iRacing's side to be in the calendar.
    announced: awaited
      .filter((row: Row) => !row.event_id)
      .map((row: Row) => ({name: row.name, dateStart: row.details.incoming?.dateStart})),
    waiting,
    upcoming,
    seasons: manifest ? JSON.parse(manifest.payload) : null,
    lastCalendar: lastCalendar?.finished_at ?? null,
    lastSpecial: lastSpecial?.finished_at ?? null
  };
}
