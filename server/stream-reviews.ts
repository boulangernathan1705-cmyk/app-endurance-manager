import type {Actor, Community, Env, Row} from './types.ts';
import {publicIdentity} from './discord-display-identity.ts';
import {body, fail, json, id, rateLimit} from './core.ts';
import {eventById, eventVisible, can} from './api-shared.ts';
import {isStream, streamMinutes} from '../shared/stream.ts';
import {simForEvent} from '../shared/catalog.ts';
import {reviewOpensAt, validateReview, REVIEW_WINDOW, REVIEW_RETENTION} from './review-rules.ts';

// « Avis sur le stream » (Nathan, 2026-12-09): every member of the community, the streamer too, rates a stream, a
// « stream » event or a race a crew streamed (registrations.stream_time). Kept apart from the pilots' reviews: no bell,
// no replies, never in the same average. 7 days to rate, readable 90 days, then deleted.
const PAGE_SIZE = 20;
const displayName = `COALESCE(NULLIF(m.nickname,''),u.name,'Membre')`;
const parse = (value: unknown, fallback: any) => {
  try {
    return typeof value === 'string' ? JSON.parse(value) : (value ?? fallback);
  } catch {
    return fallback;
  }
};
const all = async (env: Env, sql: string, ...params: any[]) =>
  (
    await env.DB.prepare(sql)
      .bind(...params)
      .all()
  ).results || [];
const pageOffset = (request: Request) =>
  Math.max(0, Math.min(100000, Math.floor(Number(new URL(request.url).searchParams.get('offset')) || 0)));
const stats = (row: Row | null, admin: boolean) => {
  const count = Number(row?.count || 0);
  return {average: count && (count >= 3 || admin) ? row!.average : null, count: count >= 3 || admin ? count : null};
};

// When a « stream » event ends: its given end time, otherwise two hours after its start.
export function streamEventEnd(event: Row) {
  const starts = parse(event.departures, [])
    .filter((d: Row) => !d.tbd && Number.isFinite(d.startsAt) && d.startsAt > 0)
    .map((d: Row) => d.startsAt);
  if (!starts.length) return null;
  return Math.max(...starts) + (streamMinutes({details: parse(event.details, {}) || {}}) || 120) * 60000;
}
async function streamersOf(env: Env, event: Row, community: Community) {
  if (isStream(event)) return new Set([event.created_by]);
  const rows = await all(
    env,
    `SELECT DISTINCT p.user_id FROM registrations r JOIN participants p ON p.id=r.participant_id
    WHERE r.event_id=? AND r.community_id=? AND r.stream_time<>'' AND COALESCE(r.status,'')<>'unavailable' AND p.user_id IS NOT NULL`,
    event.id,
    community.id
  );
  return new Set(rows.map((row: Row) => row.user_id));
}
// null when the event has no stream for this community, or the module was switched on after it.
export async function streamSession(env: Env, event: Row, community: Community) {
  if (event.schedule_pending || event.official_schedule_status) return null;
  const streamers = await streamersOf(env, event, community);
  if (!isStream(event) && !streamers.size) return null;
  const opensAt = isStream(event) ? streamEventEnd(event) : reviewOpensAt(event);
  const since = Number(community.modules?.eventReviewsSince) || 0;
  if (opensAt === null || opensAt < since) return null;
  return {opensAt, closesAt: opensAt + REVIEW_WINDOW, streamers};
}

// The streams of the calendar for the feed: recent ones the member may still rate, and those with reviews to read.
// Three reads whatever the number of streams.
export async function streamFeed(env: Env, actor: Actor, community: Community, admin: boolean) {
  const at = Date.now(),
    since = Number(community.modules?.eventReviewsSince) || 0;
  const rows = (
    await all(
      env,
      `SELECT e.* FROM events e WHERE (e.community_id=? OR e.community_id='official')
      AND e.last_start BETWEEN ? AND ? AND e.schedule_pending=0 AND COALESCE(e.official_schedule_status,'')=''
      AND (COALESCE(e.sim,'')='stream' OR EXISTS(SELECT 1 FROM registrations r WHERE r.event_id=e.id AND r.community_id=? AND r.stream_time<>'' AND COALESCE(r.status,'')<>'unavailable'))
    ORDER BY e.last_start DESC LIMIT 40`,
      community.id,
      at - REVIEW_RETENTION - 2 * 86400000,
      at,
      community.id
    )
  ).filter((event: Row) => eventVisible(env, event, community));
  if (!rows.length) return [];
  const ids = JSON.stringify(rows.map((event: Row) => event.id));
  const streamerRows = await all(
    env,
    `SELECT DISTINCT r.event_id,p.user_id FROM registrations r JOIN participants p ON p.id=r.participant_id
    WHERE r.event_id IN (SELECT value FROM json_each(?)) AND r.community_id=? AND r.stream_time<>'' AND COALESCE(r.status,'')<>'unavailable' AND p.user_id IS NOT NULL`,
    ids,
    community.id
  );
  const summaries = new Map(
    (
      await all(
        env,
        `WITH scoped AS (SELECT r.* FROM event_stream_reviews r WHERE r.event_id IN (SELECT value FROM json_each(?)) AND r.community_id=?),
      totals AS (SELECT event_id,COUNT(*) AS count,AVG(rating) AS average,MAX(updated_at) AS activity,SUM(CASE WHEN trim(comment)<>'' THEN 1 ELSE 0 END) AS comments,
      SUM(CASE WHEN user_id=? THEN 1 ELSE 0 END) AS own FROM scoped GROUP BY event_id),
      ranked AS (SELECT r.*,ROW_NUMBER() OVER(PARTITION BY event_id ORDER BY created_at DESC,review_key DESC) AS position FROM scoped r WHERE trim(comment)<>'')
      SELECT t.*,r.comment AS message,r.created_at AS comment_activity,r.user_id,${displayName} AS author,m.discord_avatar,m.discord_role_color
      FROM totals t LEFT JOIN ranked r ON r.event_id=t.event_id AND r.position=1 LEFT JOIN users u ON u.id=r.user_id
      LEFT JOIN memberships m ON m.user_id=r.user_id AND m.community_id=r.community_id AND m.status='member'`,
        ids,
        community.id,
        actor.user!.id
      )
    ).map((row: Row) => [row.event_id, row])
  );
  const items = [];
  for (const event of rows) {
    const streamers = isStream(event)
      ? new Set([event.created_by])
      : new Set(streamerRows.filter((row: Row) => row.event_id === event.id).map((row: Row) => row.user_id));
    const opensAt = isStream(event) ? streamEventEnd(event) : reviewOpensAt(event);
    if (opensAt === null || opensAt < since || at < opensAt || at >= opensAt + REVIEW_RETENTION || (!isStream(event) && !streamers.size))
      continue;
    const summary = summaries.get(event.id) || {count: 0};
    const pending = at < opensAt + REVIEW_WINDOW && !summary.own;
    if (!pending && !Number(summary.count)) continue;
    items.push({
      id: event.id,
      name: event.name,
      sim: simForEvent(event),
      game: simForEvent(event) === 'iracing' ? 'iracing' : 'lmu',
      stream: true,
      pending,
      opensAt,
      activity: summary.activity || opensAt,
      comments: Number(summary.comments || 0),
      commentActivity: summary.comment_activity || 0,
      preview: summary.message
        ? {
            author: summary.author,
            text: [...summary.message].slice(0, 140).join(''),
            ...publicIdentity(summary),
            mine: summary.user_id === actor.user!.id
          }
        : null,
      ...stats(summary, admin)
    });
  }
  return items;
}

// Deleting the expired reviews leaves nothing personal behind.
export async function purgeStreamReviews(env: Env, at = Date.now()) {
  const result = await env.DB.prepare('DELETE FROM event_stream_reviews WHERE opens_at<=?')
    .bind(at - REVIEW_RETENTION)
    .run();
  return Number(result?.meta?.changes || 0);
}

export async function streamReviewsApi(path: string, method: string, request: Request, env: Env, actor: Actor, community: Community) {
  const match = path.match(/^\/api\/events\/([^/]+)\/stream-review(?:\/(list|[a-f0-9]{32}))?$/);
  if (!match) return null;
  if (!actor.user || !community.modules?.eventReviews) fail(404, 'Module Avis et discussions désactivé.');
  const event = await eventById(env, match[1], community),
    admin = can(actor, 'admin'),
    at = Date.now();
  const session = await streamSession(env, event, community);
  const active = !!session && at >= session.opensAt && at < session.opensAt + REVIEW_RETENTION;
  const args = [event.id, community.id];
  if (!match[2] && method === 'GET') {
    if (!active) return json({available: false});
    const own = await env.DB.prepare('SELECT rating,comment FROM event_stream_reviews WHERE event_id=? AND community_id=? AND user_id=?')
      .bind(...args, actor.user!.id)
      .first();
    const summary = await env.DB.prepare(
      'SELECT COUNT(*) AS count,AVG(rating) AS average FROM event_stream_reviews WHERE event_id=? AND community_id=?'
    )
      .bind(...args)
      .first();
    return json({
      available: true,
      canVote: at < session.closesAt,
      own: own ? {rating: own.rating, comment: own.comment} : null,
      closesAt: session.closesAt,
      ...stats(summary, admin)
    });
  }
  if (!active) fail(403, 'Les avis sur ce stream sont clos.');
  if (match[2] === 'list') {
    if (method !== 'GET') fail(405, 'Action indisponible.');
    const offset = pageOffset(request);
    // ?mode=comments or ?mode=ratings (the marks alone); without it, comments first then the marks.
    const mode = new URL(request.url).searchParams.get('mode');
    const filter = mode === 'comments' ? "AND trim(r.comment)<>''" : mode === 'ratings' ? "AND trim(r.comment)=''" : '';
    const rows = await all(
      env,
      `SELECT r.review_key,r.user_id,r.rating,r.comment,r.created_at,${displayName} AS author,m.discord_avatar,m.discord_role_color,
      EXISTS(SELECT 1 FROM event_review_eligible x WHERE x.event_id=r.event_id AND x.community_id=r.community_id AND x.user_id=r.user_id) AS pilot
      FROM event_stream_reviews r JOIN users u ON u.id=r.user_id LEFT JOIN memberships m ON m.user_id=u.id AND m.community_id=r.community_id AND m.status='member'
      WHERE r.event_id=? AND r.community_id=? ${filter} ORDER BY trim(r.comment)='' ,r.created_at DESC,r.review_key LIMIT ? OFFSET ?`,
      ...args,
      PAGE_SIZE + 1,
      offset
    );
    return json({
      reviews: rows.slice(0, PAGE_SIZE).map((row: Row) => ({
        key: row.review_key,
        author: row.author,
        ...publicIdentity(row),
        rating: row.rating,
        comment: row.comment,
        createdAt: row.created_at,
        pilot: !!row.pilot,
        mine: row.user_id === actor.user!.id,
        canDelete: row.user_id === actor.user!.id || admin
      })),
      more: rows.length > PAGE_SIZE
    });
  }
  if (match[2]) {
    if (method !== 'DELETE') fail(405, 'Action indisponible.');
    const review = await env.DB.prepare('SELECT user_id FROM event_stream_reviews WHERE event_id=? AND community_id=? AND review_key=?')
      .bind(...args, match[2])
      .first();
    if (!review) fail(404, 'Avis introuvable.');
    if (!admin && review.user_id !== actor.user!.id) fail(403, 'Action réservée à l’auteur ou à un administrateur.');
    await env.DB.prepare('DELETE FROM event_stream_reviews WHERE review_key=?').bind(match[2]).run();
    return json({ok: true});
  }
  if (method === 'DELETE') {
    await env.DB.prepare('DELETE FROM event_stream_reviews WHERE event_id=? AND community_id=? AND user_id=?')
      .bind(...args, actor.user!.id)
      .run();
    return json({ok: true});
  }
  if (method !== 'PUT') fail(405, 'Action indisponible.');
  if (at >= session.closesAt) fail(403, 'Les votes sont clos pour ce stream.');
  await rateLimit(request, env, 'event-stream-review', 30);
  const input = await body(request, 8192),
    data = validateReview(input);
  await env.DB.prepare(
    `INSERT INTO event_stream_reviews(event_id,community_id,user_id,rating,comment,review_key,opens_at,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(event_id,community_id,user_id) DO UPDATE SET rating=excluded.rating,comment=excluded.comment,updated_at=excluded.updated_at`
  )
    .bind(...args, actor.user!.id, data.rating, data.comment, id().replace(/-/g, '').slice(0, 32).padEnd(32, '0'), session.opensAt, at, at)
    .run();
  return json({ok: true});
}
