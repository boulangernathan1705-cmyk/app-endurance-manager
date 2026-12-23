// Manual official Le Mans Ultimate sync (platform managers only):
// - Imports ONLY Team Special Events and Team Championships into the endurance calendar (community_id='official').
// - Stores Daily, Weekly Solo, and Solo Championships separately in lmu_weekly_solo (read-only info page, never in events).
// - Zero RaceControl scraping, zero user credentials, zero aggressive Cron.

import type {Env, Form, Row} from './types.ts';
import {fail, id, validateEvent} from './core.ts';
import {discordFetch as botDiscordFetch, botToken} from './discord-api.ts';
import {lmuSoloAvailable} from './dev-environment.ts';
import {sameRace} from '../shared/official-match.ts';
import {COMMUNITY_KEY, mergeCommunityRaces, mergeReportedRace} from './lmu-community-merge.ts';
import {
  discoverOfficialLmuLinks,
  parseChampionshipSeason,
  parseDiscordWeeklyMessage,
  parsePastedLmuText,
  parseSpecialEventsArticle,
  parisDeparture,
  isoDateUtc
} from './lmu-parsers.ts';

export const LMU_IMPORT_AUTHOR = 'system:lmu';
const OFFICIAL = 'official';
const MINUTE = 60_000;
const DAY = 86_400_000;
const LEASE = 4 * MINUTE;
const MAX_SOURCE_BYTES = 3_500_000;

export const LMU_NEWS_API = 'https://lemansultimate.com/wp-json/wp/v2/posts?per_page=15&_fields=date,date_gmt,link,title,content';
export const LMU_NEWS_HTML = 'https://lemansultimate.com/news/';

const all = async (env: Env, sql: string, ...args: any[]) =>
  (
    await env.DB.prepare(sql)
      .bind(...args)
      .all()
  ).results || [];
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const startsOf = (departures: Row[]) =>
  (departures || [])
    .filter((d: Row) => !d.tbd)
    .map((d: Row) => d.startsAt)
    .sort((a: number, b: number) => a - b);
const futureStarts = (starts: number[], at: number) => (starts || []).filter((t: number) => t > at);

const RACE_DETAIL_KEYS = ['trackLimits', 'tyres', 'grid', 'fairShare', 'weatherSlots', 'weatherNote', 'weather'];

// 3-way merge on race details: preserves every manual edit (e.g. Nathan's 5 in-game weather slots)
// while still filling missing keys and updating untouched imported fields.
function mergeRaceDetails(currentDetails: Row, baselineDetails: Row, incomingDetails: Row) {
  const cur = currentDetails && typeof currentDetails === 'object' ? currentDetails : {};
  const base = baselineDetails && typeof baselineDetails === 'object' ? baselineDetails : {};
  const inc = incomingDetails && typeof incomingDetails === 'object' ? incomingDetails : {};
  const merged = {...cur};
  for (const key of RACE_DETAIL_KEYS) {
    const hasCur = cur[key] !== undefined && cur[key] !== '' && !(Array.isArray(cur[key]) && !cur[key].some(Boolean));
    const hasInc = inc[key] !== undefined && inc[key] !== '' && !(Array.isArray(inc[key]) && !inc[key].some(Boolean));
    const manuallyChanged = hasCur && !equal(cur[key], base[key]);
    if (manuallyChanged) merged[key] = cur[key];
    else if (hasInc) merged[key] = inc[key];
    else if (hasCur) merged[key] = cur[key];
  }
  if (Array.isArray(merged.weatherSlots) && merged.weatherSlots.some(Boolean)) {
    delete merged.weather;
  }
  return merged;
}

function sourceSnapshot(data: Row): Row {
  return {
    name: data.name,
    circuit: data.circuit,
    durationMinutes: data.durationMinutes,
    categories: data.categories,
    driverChangeRequired: data.driverChangeRequired ?? true,
    details: data.details || {},
    starts: startsOf(data.departures)
  };
}

function savedSnapshot(row: Row, departures: Row[]) {
  return sourceSnapshot({
    name: row.name,
    circuit: row.circuit,
    durationMinutes: Number(row.duration_minutes) || Number(row.duration_hours) * 60,
    categories: JSON.parse(row.categories || '[]'),
    driverChangeRequired: row.driver_change_required == null ? true : Boolean(row.driver_change_required),
    details: JSON.parse(row.details || '{}'),
    departures
  });
}

export function validateLmuConfigInput(input: Form) {
  const channel = String(input?.discordChannelId || '').trim();
  if (channel && !/^\d{17,21}$/.test(channel)) fail(400, 'Identifiant de salon Discord invalide (17 à 21 chiffres).');
  const rawUrl = String(input?.seasonForumUrl || '').trim();
  let seasonForumUrl = '';
  if (rawUrl) {
    if (rawUrl.length > 260) fail(400, 'Lien trop long.');
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      fail(400, 'Adresse du fil officiel invalide.');
    }
    if (parsed.protocol !== 'https:' || !['community.lemansultimate.com', 'lemansultimate.com'].includes(parsed.hostname)) {
      fail(400, 'Utilise uniquement un lien officiel community.lemansultimate.com ou lemansultimate.com.');
    }
    seasonForumUrl = parsed.toString();
  }
  return {discordChannelId: channel, seasonForumUrl};
}

export async function readLmuConfig(env: Env) {
  const row = await env.DB.prepare('SELECT discord_channel_id, season_forum_url, updated_at FROM lmu_sync_config WHERE id=1').first();
  return {
    discordChannelId: row?.discord_channel_id || '',
    seasonForumUrl: row?.season_forum_url || '',
    updatedAt: row?.updated_at || 0
  };
}

export async function saveLmuConfig(env: Env, input: Form, at = Date.now()) {
  const clean = validateLmuConfigInput(input);
  await env.DB.prepare(
    `INSERT INTO lmu_sync_config(id, discord_channel_id, season_forum_url, updated_at) VALUES(1,?,?,?)
    ON CONFLICT(id) DO UPDATE SET discord_channel_id=excluded.discord_channel_id, season_forum_url=excluded.season_forum_url, updated_at=excluded.updated_at`
  )
    .bind(clean.discordChannelId, clean.seasonForumUrl, at)
    .run();
  return {...clean, updatedAt: at};
}

async function withLmuLock(env: Env, work: (token: string) => Promise<Row>): Promise<Row> {
  const token = id(),
    at = Date.now();
  const acquired = await env.DB.prepare('UPDATE lmu_sync_lock SET token=?, expires_at=? WHERE id=1 AND expires_at<=?')
    .bind(token, at + LEASE, at)
    .run();
  if (!acquired.meta.changes) return {busy: true};
  try {
    return await work(token);
  } finally {
    await env.DB.prepare("UPDATE lmu_sync_lock SET token='', expires_at=0 WHERE id=1 AND token=?").bind(token).run();
  }
}

// Raise when a parser change must reach already cached sources (2: « next day » starts at the end of a round, 21/12/2026).
const LMU_PARSER_VERSION = 2;

function decodeCachedSource(raw: any) {
  if (!raw) return {url: '', data: null, parser: 0};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && '__lmuSourceUrl' in parsed && 'data' in parsed) {
      return {url: String(parsed.__lmuSourceUrl || ''), data: parsed.data, parser: parsed.__lmuParser || 0};
    }
    return {url: '', data: parsed, parser: 0};
  } catch {
    return {url: '', data: null, parser: 0};
  }
}

async function readCachedSource(
  env: Env,
  key: string,
  url: string,
  fetchImpl: typeof fetch,
  parseFn: (raw: any, previous: any) => any,
  timestamp: number,
  {format = 'text'} = {}
): Promise<Row> {
  const cached = await env.DB.prepare('SELECT payload, etag, saved_at FROM lmu_sync_sources WHERE name=?').bind(key).first();
  const decoded = decodeCachedSource(cached?.payload);
  // Data parsed by an older parser is read again (no If-None-Match), so a parser fix reaches the stored data.
  const sameUrl = Boolean(cached && decoded.url === url);
  const previous = sameUrl ? decoded.data : null;
  const current = sameUrl && decoded.parser === LMU_PARSER_VERSION;
  try {
    const headers = {
      Accept: format === 'json' ? 'application/json' : 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      'User-Agent': 'EnduranceManager/1.0 (+https://endurance-manager.app)',
      ...(current && cached?.etag ? {'If-None-Match': cached.etag} : {})
    };
    const response = await fetchImpl(url, {headers, signal: AbortSignal.timeout(15_000)});
    if (response.status === 304 && current && previous != null) return {data: previous, status: 'unchanged', savedAt: cached?.saved_at};
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const contentLength = Number(response.headers.get('Content-Length'));
    if (contentLength > MAX_SOURCE_BYTES) throw new Error('réponse trop volumineuse');
    const raw = await response.text();
    if (new TextEncoder().encode(raw).length > MAX_SOURCE_BYTES) throw new Error('réponse trop volumineuse');
    const data = parseFn(format === 'json' ? JSON.parse(raw) : raw, previous);
    const payload = JSON.stringify({__lmuSourceUrl: url, __lmuParser: LMU_PARSER_VERSION, data});
    const etag = response.headers.get('ETag')?.slice(0, 512) ?? null;
    const changed = payload !== cached?.payload;
    if (changed || etag !== cached?.etag) {
      await env.DB.prepare(
        `INSERT INTO lmu_sync_sources(name, payload, etag, saved_at) VALUES(?,?,?,?)
        ON CONFLICT(name) DO UPDATE SET payload=excluded.payload, etag=excluded.etag, saved_at=excluded.saved_at`
      )
        .bind(key, payload, etag, changed ? timestamp : cached?.saved_at)
        .run();
    }
    return {data, status: changed ? 'available' : 'unchanged', savedAt: changed ? timestamp : cached?.saved_at};
  } catch (error) {
    return {
      data: previous,
      status: previous == null ? 'unavailable' : 'stale',
      savedAt: sameUrl ? (cached?.saved_at ?? null) : null,
      error: String(error?.message || 'source indisponible').slice(0, 140)
    };
  }
}

async function recordConflict(env: Env, plan: Row, row: Row, details: Row, at: number) {
  const key = plan.identity || plan.externalId;
  const payload = JSON.stringify(details);
  const res = await env.DB.prepare(
    `INSERT INTO lmu_sync_conflicts(source_key, event_id, name, details, updated_at) VALUES(?,?,?,?,?)
    ON CONFLICT(source_key) DO UPDATE SET event_id=excluded.event_id, name=excluded.name, details=excluded.details, updated_at=excluded.updated_at, resolved_at=NULL
    WHERE details<>excluded.details OR event_id IS NOT excluded.event_id`
  )
    .bind(key, row?.id ?? null, plan.input?.name || key, payload, at)
    .run();
  return Boolean(res.meta.changes);
}

async function clearConflict(env: Env, plan: Row) {
  const key = plan.identity || plan.externalId;
  await env.DB.prepare('DELETE FROM lmu_sync_conflicts WHERE source_key=? AND resolved_at IS NULL').bind(key).run();
}

function reconcileStarts(existing: Row[], incoming: Row[], at: number) {
  const byTime = new Map(existing.filter((d: Row) => !d.tbd).map((d: Row) => [d.startsAt, d]));
  const kept = existing.filter((d: Row) => d.tbd || d.startsAt <= at);
  const next = incoming
    .filter((d: Row) => !d.tbd && d.startsAt > at)
    .map((d: Row) => {
      const match = byTime.get(d.startsAt);
      if (match) return match;
      const {id: _drop, ...rest} = d;
      return rest;
    });
  return [...kept, ...next].sort((a, b) => a.startsAt - b.startsAt || Number(Boolean(b.tbd)) - Number(Boolean(a.tbd)));
}

async function findOfficialLookalike(env: Env, data: Row, at: number) {
  const candidates = await all(
    env,
    `SELECT e.*,
      EXISTS(SELECT 1 FROM registrations WHERE event_id=e.id UNION ALL SELECT 1 FROM crews WHERE event_id=e.id) AS occupied
    FROM events e
    WHERE e.community_id=? AND e.format='endurance' AND e.circuit=? AND e.last_start>?
      AND NOT EXISTS (SELECT 1 FROM lmu_imports i WHERE i.community_id=? AND i.event_id=e.id)
    ORDER BY e.last_start ASC LIMIT 40`,
    OFFICIAL,
    data.circuit,
    at - 2 * DAY,
    OFFICIAL
  );
  return (
    candidates.find(cand =>
      sameRace(data, {
        circuit: cand.circuit,
        eventType: cand.event_type,
        schedulePending: Boolean(cand.schedule_pending),
        departures: JSON.parse(cand.departures || '[]')
      })
    ) || null
  );
}

// A Special Event already imported under another key (the site's calendar and Discord dated the week differently):
// same circuit and the same days. Only Special Events: the championship rounds have one source.
async function findImportedSpecial(env: Env, plan: Row, data: Row, at: number) {
  if (!String(plan.externalId || '').startsWith('lmu:special:')) return null;
  const candidates = await all(
    env,
    `SELECT e.*, i.external_id, i.source_snapshot, i.source_identity, i.source_metadata,
      EXISTS(SELECT 1 FROM registrations WHERE event_id=e.id UNION ALL SELECT 1 FROM crews WHERE event_id=e.id) AS occupied
    FROM lmu_imports i JOIN events e ON e.id=i.event_id
    WHERE i.community_id=? AND e.community_id=? AND e.circuit=? AND e.last_start>? AND substr(i.external_id,1,12)='lmu:special:'
    ORDER BY e.last_start ASC LIMIT 40`,
    OFFICIAL,
    OFFICIAL,
    data.circuit,
    at - 2 * DAY
  );
  return (
    candidates.find(cand =>
      sameRace(data, {
        circuit: cand.circuit,
        eventType: cand.event_type,
        schedulePending: Boolean(cand.schedule_pending),
        departures: JSON.parse(cand.departures || '[]')
      })
    ) || null
  );
}

async function syncSingleTeamEvent(env: Env, plan: Row, at: number) {
  const data = validateEvent(plan.input, null, {officialImport: true});
  const lastStart = Math.max(...data.departures.map((d: Row) => d.startsAt));
  if (lastStart <= at) return {skippedPast: true};

  let row = await env.DB.prepare(
    `SELECT e.*, i.external_id, i.source_snapshot, i.source_identity, i.source_metadata,
      EXISTS(SELECT 1 FROM registrations WHERE event_id=e.id UNION ALL SELECT 1 FROM crews WHERE event_id=e.id) AS occupied
    FROM lmu_imports i JOIN events e ON e.id=i.event_id
    WHERE i.community_id=? AND (i.external_id=? OR i.source_identity=?) LIMIT 1`
  )
    .bind(OFFICIAL, plan.externalId, plan.identity)
    .first();

  if (!row) {
    // The same Special Event under another key: the new key points to it, then it follows the usual update.
    row = await findImportedSpecial(env, plan, data, at);
    if (row) {
      await env.DB.prepare(
        `INSERT OR IGNORE INTO lmu_imports(community_id, external_id, event_id, source_snapshot, source_identity, source_metadata, reconcile_token)
        VALUES(?,?,?,?,?,?,?)`
      )
        .bind(OFFICIAL, plan.externalId, row.id, row.source_snapshot, plan.identity, row.source_metadata, null)
        .run();
    }
  }

  if (!row) {
    // Check if an official endurance already exists on the same circuit & days (even if duration/name/times differ).
    const lookalike = await findOfficialLookalike(env, data, at);
    if (lookalike) {
      const oldDeps = JSON.parse(lookalike.departures || '[]');
      const current = savedSnapshot(lookalike, oldDeps);
      const incomingSnap = sourceSnapshot(data);
      const mergedDetails = mergeRaceDetails(current.details, {}, data.details);
      const meta = JSON.stringify(plan.metadata || {});

      const incomingFuture = futureStarts(incomingSnap.starts, at);
      const currentFuture = futureStarts(current.starts, at);
      const startsMissing = Boolean(lookalike.occupied) && currentFuture.some((t: number) => !incomingFuture.includes(t));
      const fields: Row[] = [];
      for (const field of ['name', 'durationMinutes', 'categories']) {
        if (equal(current[field], incomingSnap[field])) continue;
        if (lookalike.occupied) {
          fields.push({field, reason: 'lookalike', local: current[field], previous: current[field], incoming: incomingSnap[field]});
        }
      }
      if (startsMissing) {
        fields.push({field: 'starts', reason: 'lookalike', local: currentFuture, previous: currentFuture, incoming: incomingFuture});
      }

      if (fields.length) {
        // Attach the existing official race to lmu_imports and fill missing details without overwriting manual entries or losing pilots.
        const detailsChanged = !equal(current.details || {}, mergedDetails);
        const batch = [
          env.DB.prepare(
            `INSERT OR IGNORE INTO lmu_imports(community_id, external_id, event_id, source_snapshot, source_identity, source_metadata, reconcile_token)
            VALUES(?,?,?,?,?,?,?)`
          ).bind(
            OFFICIAL,
            plan.externalId,
            lookalike.id,
            JSON.stringify({...current, details: incomingSnap.details}),
            plan.identity,
            meta,
            null
          )
        ];
        if (detailsChanged) {
          batch.push(
            env.DB.prepare('UPDATE events SET details=?, version=version+1 WHERE id=?').bind(JSON.stringify(mergedDetails), lookalike.id)
          );
        }
        await env.DB.batch(batch);
        await recordConflict(
          env,
          plan,
          lookalike,
          {
            reason: 'lookalike',
            fields,
            incomingDepartures: data.departures,
            incomingSchedulePending: data.schedulePending,
            incomingDetails: incomingSnap.details
          },
          at
        );
        return {conflict: true};
      }

      // Safe automatic completion: no pilots/crews at risk (or only adding exact starts & missing details).
      const nextDepartures = lookalike.occupied
        ? reconcileStarts(oldDeps, data.departures, at)
        : data.departures.map((d: Row) => {
            const match = oldDeps.find((old: Row) => !old.tbd && !d.tbd && old.startsAt === d.startsAt);
            if (match) return match;
            const {id: _drop, ...rest} = d;
            return rest;
          });
      const validated = validateEvent(
        {
          ...data,
          categories: [...new Set([...(current.categories || []), ...data.categories])],
          details: mergedDetails,
          departures: nextDepartures
        },
        lookalike,
        {officialImport: true}
      );
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE events SET name=?, circuit=?, duration_hours=?, duration_minutes=?, event_type=?, schedule_pending=?,
          driver_change_required=1, categories=?, details=?, departures=?, version=version+1 WHERE id=?`
        ).bind(
          validated.name,
          validated.circuit,
          validated.durationHours,
          validated.durationMinutes,
          validated.eventType,
          validated.schedulePending ? 1 : 0,
          JSON.stringify(validated.categories),
          JSON.stringify(validated.details || {}),
          JSON.stringify(validated.departures),
          lookalike.id
        ),
        env.DB.prepare(
          `INSERT OR IGNORE INTO lmu_imports(community_id, external_id, event_id, source_snapshot, source_identity, source_metadata, reconcile_token)
          VALUES(?,?,?,?,?,?,?)`
        ).bind(
          OFFICIAL,
          plan.externalId,
          lookalike.id,
          JSON.stringify({...sourceSnapshot(validated), details: incomingSnap.details}),
          plan.identity,
          meta,
          null
        )
      ]);
      await clearConflict(env, plan);
      return {updated: true};
    }

    const eventId = id();
    const snap = JSON.stringify(sourceSnapshot(data));
    const meta = JSON.stringify(plan.metadata || {});
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO events(id, community_id, name, format, sim, details, access, capacity, rounds, duration_hours, duration_minutes, event_type, circuit, schedule_pending, driver_change_required, categories, departures, created_by, created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      ).bind(
        eventId,
        OFFICIAL,
        data.name,
        'endurance',
        null,
        JSON.stringify(data.details || {}),
        'open',
        null,
        '[]',
        data.durationHours,
        data.durationMinutes,
        data.eventType,
        data.circuit,
        data.schedulePending ? 1 : 0,
        1,
        JSON.stringify(data.categories),
        JSON.stringify(data.departures),
        LMU_IMPORT_AUTHOR,
        Math.floor(at / 1000)
      ),
      env.DB.prepare(
        `INSERT INTO lmu_imports(community_id, external_id, event_id, source_snapshot, source_identity, source_metadata, reconcile_token)
        VALUES(?,?,?,?,?,?,?)`
      ).bind(OFFICIAL, plan.externalId, eventId, snap, plan.identity, meta, null)
    ]);
    await clearConflict(env, plan);
    return {created: true};
  }

  // Known imported event: never downgrade exact times back to a TBA/pending stub.
  const prevMeta = row.source_metadata ? JSON.parse(row.source_metadata) : {};
  const priorAuthority = prevMeta.startAuthority || (prevMeta.hasExactTimes ? 3 : 1);
  const nextAuthority = plan.metadata?.startAuthority || 1;
  if (nextAuthority < priorAuthority) return {unchanged: true};

  const oldDeps = JSON.parse(row.departures || '[]');
  const current = savedSnapshot(row, oldDeps);
  const baseline = row.source_snapshot ? JSON.parse(row.source_snapshot) : {...current, details: {}};
  const incomingSnap = sourceSnapshot(data);
  const mergedMeta = {...prevMeta, ...(plan.metadata || {})};
  const mergedDetails = mergeRaceDetails(current.details, baseline.details, data.details);

  const fields: Row[] = [];
  for (const field of ['name', 'circuit', 'durationMinutes', 'categories']) {
    if (equal(current[field], incomingSnap[field])) continue;
    const manuallyChanged = !equal(current[field], baseline[field]);
    if (row.occupied || manuallyChanged) {
      fields.push({
        field,
        reason: manuallyChanged ? 'manual' : 'occupied',
        local: current[field],
        previous: baseline[field],
        incoming: incomingSnap[field]
      });
    }
  }

  const incomingFuture = futureStarts(incomingSnap.starts, at);
  const currentFuture = futureStarts(current.starts, at);
  const startsChanged = !equal(currentFuture, incomingFuture);
  const missingOldOccupied = row.occupied && currentFuture.some((t: number) => !incomingFuture.includes(t));
  // Starts corrected by hand (they differ from the last import) wait for a decision too.
  const startsByHand =
    startsChanged && !row.schedule_pending && Array.isArray(baseline.starts) && !equal(currentFuture, futureStarts(baseline.starts, at));
  if (missingOldOccupied || startsByHand) {
    fields.push({
      field: 'starts',
      reason: startsByHand ? 'manual' : 'occupied',
      local: currentFuture,
      previous: futureStarts(baseline.starts, at),
      incoming: incomingFuture
    });
  }

  if (fields.length) {
    // Still complete any non-destructive missing details even while waiting for conflict arbitration.
    if (!equal(current.details || {}, mergedDetails)) {
      await env.DB.prepare('UPDATE events SET details=?, version=version+1 WHERE id=?').bind(JSON.stringify(mergedDetails), row.id).run();
    }
    await recordConflict(
      env,
      plan,
      row,
      {
        fields,
        incomingDepartures: data.departures,
        incomingSchedulePending: data.schedulePending,
        incomingDetails: incomingSnap.details
      },
      at
    );
    return {conflict: true};
  }

  const detailsChanged = !equal(current.details || {}, mergedDetails);
  const pendingChanged = Boolean(row.schedule_pending) !== Boolean(data.schedulePending);
  const anythingChanged =
    !equal(current.name, data.name) ||
    !equal(current.circuit, data.circuit) ||
    current.durationMinutes !== data.durationMinutes ||
    !equal(current.categories, data.categories) ||
    startsChanged ||
    detailsChanged ||
    pendingChanged;

  if (!anythingChanged) {
    await clearConflict(env, plan);
    return {unchanged: true};
  }

  const nextDepartures = row.occupied
    ? reconcileStarts(oldDeps, data.departures, at)
    : data.departures.map((d: Row) => {
        const existingMatch = oldDeps.find((old: Row) => !old.tbd && !d.tbd && old.startsAt === d.startsAt);
        if (existingMatch) return existingMatch;
        const {id: _drop, ...rest} = d;
        return rest;
      });
  const validated = validateEvent(
    {
      ...data,
      details: mergedDetails,
      departures: nextDepartures
    },
    row,
    {officialImport: true}
  );

  await env.DB.batch([
    env.DB.prepare(
      `UPDATE events SET name=?, circuit=?, duration_hours=?, duration_minutes=?, event_type=?, schedule_pending=?,
      categories=?, details=?, departures=?, version=version+1 WHERE id=?`
    ).bind(
      validated.name,
      validated.circuit,
      validated.durationHours,
      validated.durationMinutes,
      validated.eventType,
      validated.schedulePending ? 1 : 0,
      JSON.stringify(validated.categories),
      JSON.stringify(validated.details || {}),
      JSON.stringify(validated.departures),
      row.id
    ),
    // Every key of the race (one per source) keeps the same reference.
    env.DB.prepare('UPDATE lmu_imports SET source_snapshot=?, source_metadata=? WHERE community_id=? AND event_id=?').bind(
      JSON.stringify({...sourceSnapshot(validated), details: incomingSnap.details}),
      JSON.stringify(mergedMeta),
      OFFICIAL,
      row.id
    )
  ]);
  await clearConflict(env, plan);
  return {updated: true};
}

function attachSeasonChampionships(weeklySolo: Row, seasonData: Row | null) {
  if (!seasonData?.soloChampionships?.length) return weeklySolo;
  const weekStart = weeklySolo.weekStart;
  const activeRounds = [];
  for (const series of seasonData.soloChampionships) {
    const round = series.rounds.find((r: Row) => r.weekStart === weekStart);
    if (!round) continue;
    activeRounds.push({
      name: series.name,
      roundNumber: round.weekNumber,
      totalRounds: series.totalRounds,
      track: round.track,
      circuit: round.circuit,
      categories: series.categories,
      durationMinutes: round.durationMinutes || series.durationMinutes,
      requirement: series.requirement,
      setup: series.setup,
      tyres: series.tyres,
      trackLimitsRaw: series.trackLimitsRaw,
      attempts: series.attempts,
      fuelNote: series.fuelNote,
      scheduleRaw: series.scheduleRaw
    });
  }
  return {
    ...weeklySolo,
    championships: activeRounds.length
      ? {
          season: seasonData.season,
          startDate: seasonData.startDate,
          endDate: seasonData.endDate,
          series: activeRounds
        }
      : weeklySolo.championships || null
  };
}

async function saveWeeklySoloWeeks(env: Env, weeklyList: Row[], seasonData: Row | null, at: number) {
  const existingRows = await all(env, 'SELECT week_start, payload FROM lmu_weekly_solo');
  const byWeek = new Map<string, Row>(existingRows.map((r: Row) => [r.week_start, JSON.parse(r.payload)]));

  for (const item of weeklyList) {
    // A message of the week only replaces what it lists: a Daily-only message keeps the Weekly races, and
    // each SR level keeps its races when the message has none for it.
    const prev = byWeek.get(item.weekStart) || {};
    const daily = {...(prev.daily || {})};
    // A section the message has replaces the saved one, even empty (« None this week »); an absent one is kept.
    const has = (section: string) =>
      Array.isArray(item.sections)
        ? item.sections.includes(section)
        : section === 'weekly'
          ? item.weekly?.length
          : item.daily?.[section]?.races?.length;
    for (const [tier, block] of Object.entries(item.daily || {})) {
      if (has(tier) || !daily[tier]) daily[tier] = block;
    }
    byWeek.set(item.weekStart, {
      ...prev,
      ...item,
      daily: Object.keys(daily).length ? daily : null,
      weekly: has('weekly') ? item.weekly || [] : prev.weekly || []
    });
  }

  // Also ensure current & next week of an active season exist even if Discord weekly hasn't been synced yet.
  if (seasonData?.soloChampionships?.length) {
    const horizonMin = at - 7 * DAY,
      horizonMax = at + 10 * DAY;
    const seasonWeeks = new Set<string>();
    for (const series of seasonData.soloChampionships) {
      for (const round of series.rounds) {
        const ms = Date.parse(`${round.weekStart}T00:00:00Z`);
        if (ms >= horizonMin && ms <= horizonMax) seasonWeeks.add(round.weekStart);
      }
    }
    for (const wk of seasonWeeks) {
      if (!byWeek.has(wk)) byWeek.set(wk, {weekStart: wk, source: 'lemansultimate-season', publishedAt: at, daily: null, weekly: []});
    }
  }

  const cutoff = isoDateUtc(at - 14 * DAY);
  const statements = [];
  let savedCount = 0;
  for (const [weekStart, raw] of byWeek.entries()) {
    if (weekStart < cutoff) {
      statements.push(env.DB.prepare('DELETE FROM lmu_weekly_solo WHERE week_start=?').bind(weekStart));
      continue;
    }
    const merged = attachSeasonChampionships(raw, seasonData);
    statements.push(
      env.DB.prepare(
        `INSERT INTO lmu_weekly_solo(week_start, payload, updated_at) VALUES(?,?,?)
      ON CONFLICT(week_start) DO UPDATE SET payload=excluded.payload, updated_at=excluded.updated_at`
      ).bind(weekStart, JSON.stringify(merged), at)
    );
    savedCount++;
  }
  if (statements.length) await env.DB.batch(statements);
  return savedCount;
}

// An upcoming imported race in a week (Special Events) or a season (championship) that the sources covered this time,
// but that none of them lists any more: a report « Retirée du calendrier officiel » for the managers, nothing deleted.
// « Conserver » closes it for good while nothing changes; a race listed again closes its open report.
async function reportMissingImports(env: Env, plans: Row[], coverage: Row, at: number) {
  if (!coverage.specialWeeks.size && !coverage.seasons.size) return 0;
  const keys = JSON.stringify(plans.flatMap((plan: Row) => [plan.externalId, plan.identity].filter(Boolean)));
  const rows = await all(
    env,
    `SELECT e.id, e.name, e.last_start, i.external_id, i.source_metadata,
      EXISTS(SELECT 1 FROM lmu_imports seen WHERE seen.community_id=i.community_id AND seen.event_id=e.id
        AND (seen.external_id IN (SELECT value FROM json_each(?)) OR seen.source_identity IN (SELECT value FROM json_each(?)))) AS listed
    FROM lmu_imports i JOIN events e ON e.id=i.event_id
    WHERE i.community_id=? AND e.community_id=? AND e.last_start>?`,
    keys,
    keys,
    OFFICIAL,
    OFFICIAL,
    at
  );
  const byEvent = new Map();
  for (const row of rows) {
    let week = '';
    try {
      week = JSON.parse(row.source_metadata || '{}').weekStart || '';
    } catch {}
    const covered = row.external_id.startsWith('lmu:special:')
      ? coverage.specialWeeks.has(week || row.external_id.split(':')[2])
      : [...coverage.seasons].some(prefix => row.external_id.startsWith(prefix));
    const item = byEvent.get(row.id) || {row, listed: Boolean(row.listed), covered: false};
    item.covered ||= covered;
    byEvent.set(row.id, item);
  }
  let reported = 0;
  const statements = [];
  for (const {row, listed, covered} of byEvent.values()) {
    const key = `missing:${row.id}`;
    if (listed) {
      statements.push(env.DB.prepare('DELETE FROM lmu_sync_conflicts WHERE source_key=?').bind(key));
      continue;
    }
    if (!covered) continue;
    const details = JSON.stringify({reason: 'missing', previous: row.name, incoming: 'Plus annoncée'});
    const res = await env.DB.prepare(
      `INSERT INTO lmu_sync_conflicts(source_key, event_id, name, details, updated_at) VALUES(?,?,?,?,?)
      ON CONFLICT(source_key) DO NOTHING`
    )
      .bind(key, row.id, row.name, details, at)
      .run();
    if (res.meta.changes) reported++;
  }
  if (statements.length) await env.DB.batch(statements);
  return reported;
}

function mergeTeamPlans(plans: Row[]) {
  const byIdentity = new Map();
  for (const plan of plans) {
    const key = plan.identity || plan.externalId;
    const prev = byIdentity.get(key);
    const prevAuth = prev?.metadata?.startAuthority || 0;
    const nextAuth = plan.metadata?.startAuthority || 0;
    if (!prev || nextAuth >= prevAuth) {
      byIdentity.set(key, plan);
    }
  }
  return [...byIdentity.values()];
}

function extractDiscordMessageText(msg: Row) {
  const parts: string[] = [];
  const pushEmbeds = (embeds: Row[]) => {
    for (const embed of Array.isArray(embeds) ? embeds : []) {
      if (embed?.title) parts.push(String(embed.title));
      if (embed?.description) parts.push(String(embed.description));
      for (const field of Array.isArray(embed?.fields) ? embed.fields : []) {
        if (field?.name) parts.push(String(field.name));
        if (field?.value) parts.push(String(field.value));
      }
    }
  };
  if (msg?.content) parts.push(String(msg.content));
  pushEmbeds(msg?.embeds);
  for (const snap of Array.isArray(msg?.message_snapshots) ? msg.message_snapshots : []) {
    const inner = snap?.message;
    if (inner?.content) parts.push(String(inner.content));
    pushEmbeds(inner?.embeds);
  }
  return parts
    .map(p => p.trim())
    .filter(Boolean)
    .join('\n');
}

// Automatic check (Nathan, 21/12/2026): Tuesday and Thursday at 20:00 Paris time, on the maintenance minutes of
// 20 h (:07, then :23, :37, :53 only while no automatic run of the last two hours has worked).
const PARIS = new Intl.DateTimeFormat('en-GB', {timeZone: 'Europe/Paris', weekday: 'short', hour: '2-digit', hourCycle: 'h23'});
export async function lmuAutoSyncDue(env: Env, at = Date.now()) {
  const parts = Object.fromEntries(PARIS.formatToParts(new Date(at)).map(part => [part.type, part.value]));
  if (!['Tue', 'Thu'].includes(parts.weekday) || Number(parts.hour) !== 20) return false;
  const done = await env.DB.prepare("SELECT 1 FROM lmu_sync_runs WHERE mode='auto' AND status<>'failed' AND started_at>? LIMIT 1")
    .bind(at - 2 * 3_600_000)
    .first();
  return !done;
}

export async function syncLmuEvents(
  env: Env,
  {
    fetchImpl = fetch,
    discordFetch = null,
    timestamp = Date.now(),
    mode = 'manual'
  }: {fetchImpl?: typeof fetch; discordFetch?: ((channelId: string) => Promise<Row[]>) | null; timestamp?: number; mode?: string} = {}
) {
  return withLmuLock(env, async (token: string) => {
    const started = Date.now();
    const config = await readLmuConfig(env);
    const sources: Record<string, Row> = {};
    const errors: string[] = [];
    const teamPlans: Row[] = [];
    const weeklySoloList: Row[] = [];
    const specialWeeks: string[] = [],
      discordSpecialWeeks: string[] = [];
    let seasonData: Row | null = null;

    // 1. Official lemansultimate.com news discovery (WP REST API with HTML fallback).
    let links: Row = {specialCalendarUrl: '', seasonArticleUrl: '', forumSeasonUrl: ''};
    let newsRes = await readCachedSource(
      env,
      'news-api',
      LMU_NEWS_API,
      fetchImpl,
      (posts: Row[]) => discoverOfficialLmuLinks(posts),
      timestamp,
      {format: 'json'}
    );
    if (newsRes.status === 'unavailable') {
      newsRes = await readCachedSource(
        env,
        'news-html',
        LMU_NEWS_HTML,
        fetchImpl,
        (html: string) => discoverOfficialLmuLinks(html),
        timestamp,
        {format: 'text'}
      );
    }
    sources.news = {status: newsRes.status, savedAt: newsRes.savedAt, ...(newsRes.error ? {error: newsRes.error} : {})};
    if (newsRes.data) links = {...links, ...newsRes.data};
    else if (newsRes.error) errors.push(`lemansultimate.com : ${newsRes.error}`);

    // 2. Quarterly Special Events calendar (creates advance TBA stubs if not yet covered by Discord).
    if (links.specialCalendarUrl) {
      const specRes = await readCachedSource(
        env,
        'special-calendar',
        links.specialCalendarUrl,
        fetchImpl,
        (html: string) =>
          parseSpecialEventsArticle(html, {url: links.specialCalendarUrl, publishedAt: links.specialCalendarPublishedAt || timestamp}),
        timestamp,
        {format: 'text'}
      );
      sources.specialCalendar = {status: specRes.status, savedAt: specRes.savedAt, ...(specRes.error ? {error: specRes.error} : {})};
      if (specRes.data?.events?.length) {
        teamPlans.push(...specRes.data.events);
      } else if (specRes.error) errors.push(`Special Events : ${specRes.error}`);
      // The weeks the article covers: every « w/c » line, so a race removed at its start or end is still in range.
      specialWeeks.push(...(specRes.data?.weeks || specRes.data?.events?.map((plan: Row) => plan.weekStart) || []));
    }

    // 3. Official Season Online Championships (accepts forum root, Online Discussion category, news article, or direct Season thread).
    const initialSeasonUrl = config.seasonForumUrl || links.forumSeasonUrl || links.seasonArticleUrl;
    if (initialSeasonUrl) {
      const hopKeys = ['season-championships', 'season-forum', 'season-thread'];
      const visited = new Set<string>();
      let currentUrl = initialSeasonUrl;
      let lastRes: Row | null = null;
      for (let hop = 0; hop < hopKeys.length && currentUrl && !visited.has(currentUrl); hop++) {
        visited.add(currentUrl);
        const targetUrl = currentUrl;
        lastRes = await readCachedSource(
          env,
          hopKeys[hop],
          targetUrl,
          fetchImpl,
          (html: string) => {
            const parsed = parseChampionshipSeason(html, {url: targetUrl, publishedAt: timestamp});
            if (parsed) return parsed;
            const nested = discoverOfficialLmuLinks(html, targetUrl);
            const nextUrl = nested.forumSeasonUrl || nested.forumCategoryUrl || '';
            return {kind: 'redirect', forumSeasonUrl: nested.forumSeasonUrl || '', nextUrl};
          },
          timestamp,
          {format: 'text'}
        );
        if (lastRes.data?.kind === 'season-championships') {
          seasonData = lastRes.data;
          break;
        }
        const nextUrl = lastRes.data?.kind === 'redirect' ? lastRes.data.nextUrl || lastRes.data.forumSeasonUrl || '' : '';
        if (!nextUrl || visited.has(nextUrl)) break;
        currentUrl = nextUrl;
      }
      if (seasonData) {
        sources.season = {
          status: lastRes?.status || 'available',
          savedAt: lastRes?.savedAt ?? timestamp,
          url: seasonData.url || currentUrl,
          season: seasonData.season || null,
          teamCount: seasonData.teamEvents?.length || 0,
          soloCount: seasonData.soloChampionships?.length || 0
        };
        if (seasonData.teamEvents?.length) teamPlans.push(...seasonData.teamEvents);
      } else {
        const err = lastRes?.error || 'Aucun championnat LMU détecté sur cette page (utilise le copier-coller si le forum bloque).';
        sources.season = {status: 'unavailable', savedAt: lastRes?.savedAt ?? null, url: currentUrl, error: err};
        errors.push(`Championnats saison : ${err}`);
      }
    }

    // 4. Followed official LMU Discord channel (manual click only, read-only via bot API).
    if (config.discordChannelId) {
      if (!botToken(env) && !discordFetch) {
        sources.discord = {status: 'unavailable', savedAt: null, error: 'Bot Discord non configuré sur cet environnement.'};
        errors.push('Salon Discord suivi : bot non configuré.');
      } else {
        try {
          let messages;
          if (discordFetch) {
            messages = await discordFetch(config.discordChannelId);
          } else {
            const res = await botDiscordFetch(env, 'GET', `/channels/${config.discordChannelId}/messages?limit=50`);
            if (!res.ok)
              throw new Error(
                res.status === 403
                  ? 'Le bot n’a pas le droit de lire ce salon Discord.'
                  : res.status === 404
                    ? 'Salon Discord introuvable (le bot doit être sur le serveur qui suit le salon).'
                    : `Discord HTTP ${res.status}`
              );
            messages = res.data;
          }
          const list = Array.isArray(messages) ? messages : [];
          // Discord answers newest first: read oldest first, so a newer message of the same week wins.
          const postedAt = (m: Row) => Date.parse(m?.edited_timestamp || m?.timestamp) || 0;
          const texts = [...list].sort((a, b) => postedAt(a) - postedAt(b)).map(m => ({msg: m, text: extractDiscordMessageText(m)}));
          const hasNonEmptyText = texts.some(item => item.text.length > 0);
          if (!list.length) {
            sources.discord = {
              status: 'unchanged',
              savedAt: timestamp,
              scanned: 0,
              matched: 0,
              error: 'Aucun message trouvé dans ce salon Discord.'
            };
            errors.push('Salon Discord suivi : aucun message trouvé dans ce salon.');
          } else if (!hasNonEmptyText) {
            sources.discord = {
              status: 'unavailable',
              savedAt: null,
              scanned: list.length,
              matched: 0,
              error: 'Messages reçus vides : active « Message Content Intent » sur le portail Discord du bot, ou utilise le copier-coller.'
            };
            errors.push('Discord : Message Content Intent requis pour lire le texte du salon suivi.');
          } else {
            let matched = 0;
            for (const {msg, text} of texts) {
              if (!text) continue;
              const parsed = parseDiscordWeeklyMessage(text, {
                publishedAt: Date.parse(msg.edited_timestamp || msg.timestamp) || timestamp,
                messageId: String(msg.id || ''),
                source: 'discord'
              });
              if (!parsed) continue;
              matched++;
              if (parsed.teamEvents?.length) {
                teamPlans.push(...parsed.teamEvents);
                discordSpecialWeeks.push(parsed.weekStart);
              }
              if (parsed.weeklySolo) weeklySoloList.push(parsed.weeklySolo);
            }
            if (!matched) {
              const err = `Aucun planning hebdomadaire LMU reconnu sur ${list.length} message(s) lu(s).`;
              sources.discord = {status: 'unchanged', savedAt: timestamp, scanned: list.length, matched: 0, error: err};
              errors.push(`Salon Discord suivi : ${err}`);
            } else {
              sources.discord = {status: 'available', savedAt: timestamp, scanned: list.length, matched};
            }
          }
        } catch (error) {
          const msg = String(error?.message || 'lecture Discord impossible').slice(0, 140);
          sources.discord = {status: 'unavailable', savedAt: null, error: msg};
          errors.push(`Salon Discord suivi : ${msg}`);
        }
      }
    } else {
      sources.discord = {status: 'unconfigured', savedAt: null};
    }

    const mergedPlans = mergeTeamPlans(teamPlans);
    let created = 0,
      updated = 0,
      conflicts = 0,
      unchanged = 0;
    for (const plan of mergedPlans) {
      try {
        const outcome = await syncSingleTeamEvent(env, plan, timestamp);
        if (outcome.created) created++;
        else if (outcome.updated) updated++;
        else if (outcome.conflict) conflicts++;
        else unchanged++;
      } catch (error) {
        errors.push(`${plan.input?.name || plan.externalId} : ${String(error?.message || 'invalide').slice(0, 120)}`);
      }
    }

    // Weeks and seasons that a source read in full this time: an upcoming import of theirs that no source lists
    // any more is reported (never deleted).
    const fresh = (res: Row | undefined) => ['available', 'unchanged'].includes(res?.status);
    const coverage = {specialWeeks: new Set(), seasons: new Set()};
    if (fresh(sources.specialCalendar) && specialWeeks.length) {
      const sorted = [...specialWeeks].sort();
      for (let ms = Date.parse(`${sorted[0]}T00:00:00Z`), end = Date.parse(`${sorted.at(-1)}T00:00:00Z`); ms <= end; ms += 7 * DAY) {
        coverage.specialWeeks.add(new Date(ms).toISOString().slice(0, 10));
      }
    }
    for (const week of discordSpecialWeeks) coverage.specialWeeks.add(week);
    if (seasonData && fresh(sources.season)) {
      for (const plan of seasonData.teamEvents || []) coverage.seasons.add(String(plan.externalId).split(':').slice(0, 3).join(':') + ':');
    }
    const missing = await reportMissingImports(env, mergedPlans, coverage, timestamp);
    if (missing) conflicts += missing;
    const {merged, reported, errors: mergeErrors} = await mergeCommunityRaces(env, timestamp);
    conflicts += reported;
    errors.push(...mergeErrors);

    const weeklyWeeks = await saveWeeklySoloWeeks(env, weeklySoloList, seasonData, timestamp);
    const summary = {created, updated, merged, conflicts, missing, unchanged, weeklyWeeks, sources, errors};
    // « Partial » needs a source actually read: the saved Solo weeks written again alone are not a success (the
    // automatic check then tries again in the hour).
    const anyRead = Object.values(sources).some(source => ['available', 'unchanged'].includes(source?.status));
    const status = errors.length ? (anyRead && (created || updated || merged || weeklyWeeks || conflicts) ? 'partial' : 'failed') : 'ok';

    await env.DB.batch([
      env.DB.prepare('INSERT INTO lmu_sync_runs(id, mode, started_at, finished_at, status, summary) VALUES(?,?,?,?,?,?)').bind(
        token,
        mode === 'auto' ? 'auto' : 'manual',
        timestamp,
        timestamp + Math.max(0, Date.now() - started),
        status,
        JSON.stringify(summary)
      ),
      env.DB.prepare('DELETE FROM lmu_sync_runs WHERE started_at < ?').bind(timestamp - 14 * DAY)
    ]);
    return {status, ...summary};
  });
}

export async function importPastedLmu(env: Env, rawText: string, {preview = false, timestamp = Date.now()} = {}): Promise<Row> {
  const parsed = parsePastedLmuText(rawText, {now: timestamp});
  const previewPayload = {
    preview: true,
    detected: parsed.detected,
    weekStart: parsed.weekStart || null,
    season: parsed.season || null,
    teamEvents: parsed.teamEvents.map(plan => ({
      externalId: plan.externalId,
      kind: plan.kind,
      name: plan.input.name,
      circuit: plan.input.circuit,
      durationMinutes: plan.input.durationMinutes,
      categories: plan.input.categories,
      departuresCount: plan.input.departures.length,
      schedulePending: Boolean(plan.input.schedulePending),
      details: plan.input.details || {}
    })),
    weeklySolo: parsed.weeklySolo
      ? {
          weekStart: parsed.weeklySolo.weekStart,
          dailyCount: ['bronze', 'silver', 'gold'].reduce((n, k) => n + (parsed.weeklySolo.daily?.[k]?.races?.length || 0), 0),
          weeklyCount: parsed.weeklySolo.weekly?.length || 0
        }
      : null,
    soloChampionshipsCount: parsed.soloChampionships?.soloChampionships?.length || 0,
    warnings: parsed.warnings
  };
  if (preview || parsed.detected === 'empty' || parsed.detected === 'unknown') return previewPayload;

  return withLmuLock(env, async (token: string) => {
    const started = Date.now();
    const errors = [...parsed.warnings];
    let created = 0,
      updated = 0,
      conflicts = 0,
      unchanged = 0;
    for (const plan of mergeTeamPlans(parsed.teamEvents)) {
      try {
        const outcome = await syncSingleTeamEvent(env, plan, timestamp);
        if (outcome.created) created++;
        else if (outcome.updated) updated++;
        else if (outcome.conflict) conflicts++;
        else unchanged++;
      } catch (error) {
        errors.push(`${plan.input?.name || plan.externalId} : ${String(error?.message || 'invalide').slice(0, 120)}`);
      }
    }

    const {merged, reported, errors: mergeErrors} = await mergeCommunityRaces(env, timestamp);
    conflicts += reported;
    errors.push(...mergeErrors);

    // Retrieve cached season data if pasting a weekly Discord message so solo championships stay attached.
    let seasonData = parsed.soloChampionships || null;
    if (seasonData) {
      await env.DB.prepare(
        `INSERT INTO lmu_sync_sources(name, payload, etag, saved_at) VALUES(?,?,?,?)
        ON CONFLICT(name) DO UPDATE SET payload=excluded.payload, etag=excluded.etag, saved_at=excluded.saved_at`
      )
        .bind('season-paste', JSON.stringify({__lmuSourceUrl: 'paste', data: seasonData}), null, timestamp)
        .run();
    } else {
      const cachedSeason = await env.DB.prepare(
        "SELECT payload FROM lmu_sync_sources WHERE name IN ('season-thread','season-forum','season-championships','season-paste') ORDER BY saved_at DESC LIMIT 1"
      ).first();
      if (cachedSeason) {
        const {data: decoded} = decodeCachedSource(cachedSeason.payload);
        if (decoded?.kind === 'season-championships') seasonData = decoded;
      }
    }
    const weeklyWeeks = await saveWeeklySoloWeeks(env, parsed.weeklySolo ? [parsed.weeklySolo] : [], seasonData, timestamp);
    const summary = {detected: parsed.detected, created, updated, merged, conflicts, unchanged, weeklyWeeks, errors};
    const status = errors.length && !created && !updated && !merged && !weeklyWeeks ? 'failed' : errors.length ? 'partial' : 'ok';

    await env.DB.batch([
      env.DB.prepare('INSERT INTO lmu_sync_runs(id, mode, started_at, finished_at, status, summary) VALUES(?,?,?,?,?,?)').bind(
        token,
        'paste',
        timestamp,
        timestamp + Math.max(0, Date.now() - started),
        status,
        JSON.stringify(summary)
      ),
      env.DB.prepare('DELETE FROM lmu_sync_runs WHERE started_at < ?').bind(timestamp - 14 * DAY)
    ]);
    return {preview: false, status, ...summary};
  });
}

function closestDepartureId(oldDep: Row, targetDeps: Row[]) {
  const timed = targetDeps.filter((d: Row) => !d.tbd && Number.isFinite(d.startsAt));
  const fallback = targetDeps.find((d: Row) => d.tbd) || targetDeps[0];
  const at = Number(oldDep?.startsAt) || 0;
  if (at && timed.length) {
    return timed.reduce((best: Row, item: Row) => (Math.abs(item.startsAt - at) < Math.abs(best.startsAt - at) ? item : best)).id;
  }
  return fallback?.id || null;
}

export async function resolveLmuConflict(env: Env, key: string, revision: number, action: string, {at = Date.now()} = {}) {
  if (!['apply', 'keep'].includes(action)) fail(400, 'Action inconnue.');
  return withLmuLock(env, async () => {
    const db = env.DB;
    const conflict = await db
      .prepare('SELECT * FROM lmu_sync_conflicts WHERE source_key=? AND updated_at=? AND resolved_at IS NULL')
      .bind(key, revision)
      .first();
    if (!conflict) fail(409, 'Ce signalement a changé. Actualise le suivi.');
    if (action === 'keep') {
      await db
        .prepare('UPDATE lmu_sync_conflicts SET resolved_at=? WHERE source_key=? AND updated_at=? AND resolved_at IS NULL')
        .bind(at, key, revision)
        .run();
      return {ok: true};
    }
    const details = JSON.parse(conflict.details || '{}');
    if (key.startsWith(COMMUNITY_KEY)) return mergeReportedRace(env, conflict, details, at);
    const fields = Array.isArray(details.fields) ? details.fields : [];
    if (!conflict.event_id || !fields.length) {
      fail(409, 'Ce signalement nécessite une vérification directe dans la fiche course.');
    }
    const row = await db
      .prepare(
        `SELECT e.*, i.external_id, i.source_snapshot
      FROM events e LEFT JOIN lmu_imports i ON i.event_id=e.id AND i.community_id=?
      WHERE e.id=? AND e.community_id=?`
      )
      .bind(OFFICIAL, conflict.event_id, OFFICIAL)
      .first();
    if (!row) fail(409, 'La course officielle n’existe plus. Actualise le suivi.');

    const [regs, crews, members, requests, reminders, bellReminders] = await Promise.all([
      all(
        env,
        'SELECT id, departure_id, participant_id, user_id, name_key, community_id, category FROM registrations WHERE event_id=?',
        row.id
      ),
      all(env, 'SELECT id, departure_id, category FROM crews WHERE event_id=?', row.id),
      all(env, 'SELECT m.* FROM crew_members m JOIN crews c ON c.id=m.crew_id WHERE c.event_id=?', row.id),
      all(env, "SELECT id, departure_id, registration_ids FROM crew_requests WHERE event_id=? AND status='pending'", row.id),
      all(env, 'SELECT departure_id, community_id, sent_at FROM race_reminders WHERE event_id=?', row.id),
      all(env, 'SELECT departure_id, community_id, user_id, starts_at, sent_at FROM race_bell_reminders WHERE event_id=?', row.id)
    ]);

    const oldDeps = JSON.parse(row.departures || '[]');
    const selected: Row = {
      name: row.name,
      circuit: row.circuit,
      durationMinutes: Number(row.duration_minutes) || Number(row.duration_hours) * 60,
      categories: JSON.parse(row.categories || '[]'),
      departures: oldDeps,
      schedulePending:
        typeof details.incomingSchedulePending === 'boolean' ? details.incomingSchedulePending : Boolean(row.schedule_pending)
    };
    let startsReplaced = false;
    for (const issue of fields) {
      if (issue.field === 'starts') {
        startsReplaced = true;
        const incomingRaw =
          Array.isArray(details.incomingDepartures) && details.incomingDepartures.length
            ? details.incomingDepartures
            : Array.isArray(issue.incoming)
              ? issue.incoming.map((t: number) => parisDeparture(t))
              : [];
        const pastKept = oldDeps.filter((d: Row) => !d.tbd && d.startsAt <= at);
        const byTime = new Map(oldDeps.filter((d: Row) => !d.tbd).map((d: Row) => [d.startsAt, d]));
        const nextFuture = incomingRaw
          .filter((d: Row) => d.tbd || d.startsAt > at)
          .map((d: Row) => {
            const match = !d.tbd ? byTime.get(d.startsAt) : null;
            if (match) return match;
            const {id: _drop, ...rest} = d;
            return rest;
          });
        if (nextFuture.length) selected.departures = [...pastKept, ...nextFuture];
      } else if (['name', 'circuit', 'durationMinutes', 'categories'].includes(issue.field)) {
        selected[issue.field] = issue.incoming;
      }
    }

    // Never drop a category that already has pilots or crews registered on it.
    const usedCategories = new Set([...regs, ...crews].map(item => item.category).filter(c => c && c !== '*'));
    selected.categories = [...new Set([...selected.categories, ...usedCategories])];

    const data = validateEvent(
      {
        ...selected,
        format: 'endurance',
        eventType: row.event_type,
        details: JSON.parse(row.details || '{}'),
        driverChangeRequired: true,
        schedulePending: selected.schedulePending
      },
      row,
      {officialImport: true}
    );

    const newDepIds = new Set(data.departures.map((d: Row) => d.id));
    const depMap = new Map();
    for (const oldDep of oldDeps) {
      depMap.set(oldDep.id, newDepIds.has(oldDep.id) ? oldDep.id : closestDepartureId(oldDep, data.departures));
    }
    const needsRemap = startsReplaced && [...depMap.entries()].some(([from, to]) => to && from !== to);

    const statements = [];
    if (needsRemap) {
      // Step 1: temporarily include both old and new departures on the event so SQLite crew triggers allow moving rows.
      const unionDeps = [...data.departures, ...oldDeps.filter((d: Row) => !newDepIds.has(d.id))];
      statements.push(
        db
          .prepare('UPDATE events SET categories=?, departures=? WHERE id=?')
          .bind(JSON.stringify(data.categories), JSON.stringify(unionDeps), row.id)
      );

      // Never discard an entry or crew member when two departures collapse onto one.
      // Abort before writing and let the manager arbitrate the affected pilots.
      const movedCrewIds = new Set(
        crews
          .filter((crew: Row) => depMap.get(crew.departure_id) && depMap.get(crew.departure_id) !== crew.departure_id)
          .map((crew: Row) => crew.id)
      );
      const movedMembers = members.filter((member: Row) => movedCrewIds.has(member.crew_id));
      for (const member of movedMembers)
        statements.push(
          db.prepare('DELETE FROM crew_members WHERE registration_id=? AND crew_id=?').bind(member.registration_id, member.crew_id)
        );
      const inCrew = new Set(members.map(m => m.registration_id));
      const seen = new Map();
      for (const reg of regs) {
        const target = depMap.get(reg.departure_id) || reg.departure_id;
        const identity = reg.participant_id || reg.user_id || reg.name_key || reg.id;
        const key = JSON.stringify([target, reg.community_id, identity]);
        const previous = seen.get(key) || [];
        if (
          previous.some(
            (other: Row) =>
              other.departure_id !== reg.departure_id && (other.category === reg.category || inCrew.has(other.id) || inCrew.has(reg.id))
          )
        ) {
          fail(
            409,
            'Deux inscriptions seraient regroupées sur le même départ. Vérifie les pilotes concernés avant de fusionner ; aucune inscription n’a été supprimée.'
          );
        }
        previous.push(reg);
        seen.set(key, previous);
        if (target !== reg.departure_id) {
          statements.push(db.prepare('UPDATE registrations SET departure_id=? WHERE id=?').bind(target, reg.id));
        }
      }

      // Step 3: move crews, pending crew requests, and sent reminders to their mapped official departure.
      for (const crew of crews) {
        const target = depMap.get(crew.departure_id) || crew.departure_id;
        if (target !== crew.departure_id) {
          statements.push(db.prepare('UPDATE crews SET departure_id=? WHERE id=?').bind(target, crew.id));
        }
      }
      // Restore all original membership columns after both registrations and crews have moved.
      for (const member of movedMembers) {
        const keys = Object.keys(member);
        statements.push(
          db
            .prepare(`INSERT INTO crew_members(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`)
            .bind(...keys.map(k => member[k]))
        );
      }
      for (const req of requests) {
        const target = depMap.get(req.departure_id) || req.departure_id;
        if (target !== req.departure_id) {
          statements.push(db.prepare('UPDATE crew_requests SET departure_id=? WHERE id=?').bind(target, req.id));
        }
      }
      for (const rem of reminders) {
        const target = depMap.get(rem.departure_id) || rem.departure_id;
        if (target !== rem.departure_id) {
          statements.push(
            db
              .prepare('DELETE FROM race_reminders WHERE event_id=? AND departure_id=? AND community_id=?')
              .bind(row.id, rem.departure_id, rem.community_id),
            db
              .prepare('INSERT OR IGNORE INTO race_reminders(event_id, departure_id, community_id, sent_at) VALUES(?,?,?,?)')
              .bind(row.id, target, rem.community_id, rem.sent_at)
          );
        }
      }
      for (const rem of bellReminders) {
        const target = depMap.get(rem.departure_id) || rem.departure_id;
        if (target !== rem.departure_id) {
          statements.push(
            db
              .prepare(
                'DELETE FROM race_bell_reminders WHERE event_id=? AND departure_id=? AND community_id=? AND user_id=? AND starts_at=?'
              )
              .bind(row.id, rem.departure_id, rem.community_id, rem.user_id, rem.starts_at),
            db
              .prepare(
                'INSERT OR IGNORE INTO race_bell_reminders(event_id, departure_id, community_id, user_id, starts_at, sent_at) VALUES(?,?,?,?,?,?)'
              )
              .bind(row.id, target, rem.community_id, rem.user_id, rem.starts_at, rem.sent_at)
          );
        }
      }
    }

    // Final step: save clean official values and mark conflict resolved.
    statements.push(
      db
        .prepare(
          `UPDATE events SET name=?, circuit=?, duration_hours=?, duration_minutes=?, schedule_pending=?, categories=?, departures=?, version=version+1 WHERE id=?`
        )
        .bind(
          data.name,
          data.circuit,
          data.durationHours,
          data.durationMinutes,
          data.schedulePending ? 1 : 0,
          JSON.stringify(data.categories),
          JSON.stringify(data.departures),
          row.id
        )
    );
    const baselineDetails = details.incomingDetails || (row.source_snapshot ? JSON.parse(row.source_snapshot).details : {}) || {};
    const resolvedSnapshot = {...sourceSnapshot(data), details: baselineDetails};
    if (row.external_id) {
      statements.push(
        db
          .prepare('UPDATE lmu_imports SET source_snapshot=? WHERE community_id=? AND event_id=?')
          .bind(JSON.stringify(resolvedSnapshot), OFFICIAL, row.id)
      );
    } else {
      statements.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO lmu_imports(community_id, external_id, event_id, source_snapshot, source_identity, source_metadata, reconcile_token)
          VALUES(?,?,?,?,?,?,?)`
          )
          .bind(OFFICIAL, key, row.id, JSON.stringify(resolvedSnapshot), key, '{}', null)
      );
    }
    statements.push(db.prepare('UPDATE lmu_sync_conflicts SET resolved_at=? WHERE source_key=? AND updated_at=?').bind(at, key, revision));
    await db.batch(statements);
    return {ok: true, remapped: needsRemap};
  });
}

export async function lmuSupervision(env: Env) {
  const [config, sources, runs, conflicts, imports, weeks] = await Promise.all([
    readLmuConfig(env),
    all(env, 'SELECT name, saved_at FROM lmu_sync_sources ORDER BY name'),
    all(env, 'SELECT id, mode, started_at, finished_at, status, summary FROM lmu_sync_runs ORDER BY started_at DESC LIMIT 12'),
    all(
      env,
      `SELECT c.source_key, c.event_id, c.name, c.details, c.updated_at,
        (SELECT COUNT(*) FROM registrations r WHERE r.event_id=c.event_id) AS registrations,
        (SELECT COUNT(*) FROM crews cr WHERE cr.event_id=c.event_id) AS crews
      FROM lmu_sync_conflicts c WHERE c.resolved_at IS NULL ORDER BY c.updated_at DESC`
    ),
    all(
      env,
      `SELECT e.id, e.name, e.event_type, e.circuit, e.duration_minutes, e.schedule_pending, e.last_start, e.departures
      FROM lmu_imports i JOIN events e ON e.id=i.event_id
      WHERE i.community_id=? AND e.last_start>? ORDER BY e.last_start ASC LIMIT 20`,
      OFFICIAL,
      Date.now() - DAY
    ),
    all(env, 'SELECT week_start, payload, updated_at FROM lmu_weekly_solo ORDER BY week_start ASC')
  ]);
  return {
    config,
    soloAvailable: lmuSoloAvailable(env),
    botConfigured: Boolean(botToken(env)),
    sources,
    history: runs.map((r: Row) => ({...r, summary: JSON.parse(r.summary || '{}')})),
    conflicts: conflicts.map((c: Row) => {
      const details = JSON.parse(c.details || '{}');
      const canApply = Boolean(c.event_id) && Array.isArray(details.fields) && details.fields.length > 0;
      return {...c, details, canApply};
    }),
    upcomingTeamEvents: imports,
    weeklySoloWeeks: weeks.map(w => {
      let dailyCount = 0,
        weeklyCount = 0,
        championshipsCount = 0;
      try {
        const parsed = JSON.parse(w.payload || '{}');
        dailyCount = ['bronze', 'silver', 'gold'].reduce((n, k) => n + (parsed.daily?.[k]?.races?.length || 0), 0);
        weeklyCount = parsed.weekly?.length || 0;
        championshipsCount = parsed.championships?.series?.length || 0;
      } catch {}
      return {week_start: w.week_start, updated_at: w.updated_at, dailyCount, weeklyCount, championshipsCount};
    })
  };
}

export async function hasLmuWeeklySolo(env: Env) {
  try {
    const row = await env.DB.prepare('SELECT 1 AS ok FROM lmu_weekly_solo LIMIT 1').first();
    return Boolean(row?.ok);
  } catch {
    return false;
  }
}

function buildFallbackTeamChampionships(teamEvents: Row[] | null | undefined) {
  if (!Array.isArray(teamEvents) || !teamEvents.length) return [];
  const byChamp = new Map();
  for (const ev of teamEvents) {
    const name =
      ev.metadata?.championship ||
      String(ev.input?.name || '')
        .split('—')[0]
        .trim();
    if (!name) continue;
    if (!byChamp.has(name)) {
      byChamp.set(name, {
        name,
        categories: ev.input?.categories || [],
        requirement: ev.metadata?.requirement || '',
        trackLimits: ev.input?.details?.trackLimits || '',
        rounds: []
      });
    }
    byChamp.get(name).rounds.push({
      externalId: ev.externalId,
      weekNumber: ev.metadata?.weekNumber || null,
      weekStart: ev.weekStart || '',
      title: String(ev.input?.name || '')
        .replace(`${name} — `, '')
        .trim(),
      circuit: ev.input?.circuit || '',
      durationMinutes: ev.input?.durationMinutes || null,
      tyres: ev.input?.details?.tyres || null,
      starts: (ev.input?.departures || []).filter((d: Row) => !d.tbd).map((d: Row) => d.startsAt)
    });
  }
  return [...byChamp.values()].map(c => ({...c, totalRounds: c.rounds.length}));
}

export async function getLmuWeeklySolo(env: Env) {
  try {
    const [rows, seasonSources, importRows] = await Promise.all([
      all(env, 'SELECT week_start, payload, updated_at FROM lmu_weekly_solo ORDER BY week_start ASC LIMIT 6'),
      all(
        env,
        "SELECT name, payload, saved_at FROM lmu_sync_sources WHERE name IN ('season-thread','season-forum','season-championships','season-paste') ORDER BY saved_at DESC LIMIT 6"
      ),
      all(env, 'SELECT external_id, event_id FROM lmu_imports WHERE community_id=?', OFFICIAL)
    ]);
    const weeks = rows.map((row: Row) => ({
      ...JSON.parse(row.payload),
      weekStart: row.week_start,
      updatedAt: row.updated_at
    }));
    const eventByExternalId = new Map(importRows.map((r: Row) => [r.external_id, r.event_id]));
    let season = null;
    let seasonSavedAt = 0;
    for (const src of seasonSources) {
      const {data: decoded} = decodeCachedSource(src.payload);
      if (decoded?.kind !== 'season-championships') continue;
      seasonSavedAt = Number(src.saved_at) || 0;
      const rawTeams =
        Array.isArray(decoded.teamChampionships) && decoded.teamChampionships.length
          ? decoded.teamChampionships
          : buildFallbackTeamChampionships(decoded.teamEvents);
      season = {
        season: decoded.season || null,
        startDate: decoded.startDate || null,
        endDate: decoded.endDate || null,
        url: decoded.url || '',
        soloChampionships: Array.isArray(decoded.soloChampionships) ? decoded.soloChampionships : [],
        teamChampionships: rawTeams.map((champ: Row) => ({
          ...champ,
          rounds: (champ.rounds || []).map((r: Row) => ({
            ...r,
            eventId: eventByExternalId.get(r.externalId) || null
          }))
        }))
      };
      break;
    }
    const updatedAt = Math.max(
      seasonSavedAt,
      rows.reduce((max: number, r: Row) => Math.max(max, Number(r.updated_at) || 0), 0)
    );
    return {weeks, season, updatedAt};
  } catch {
    return {weeks: [], season: null, updatedAt: 0};
  }
}
