import type {Actor, Community, Env, Form, Row} from './types.ts';
import {publicIdentity} from './discord-display-identity.ts';
import {body, fail, json, id, communityName, rateLimit} from './core.ts';
import {eventById, eventVisible, can} from './api-shared.ts';
import {requirePermission} from './access.ts';
import {isGrindfest, streamersOf, assignStreamerWaitlist} from '../shared/grindfest.ts';
import {simForEvent} from '../shared/catalog.ts';
import {isDevelopment} from './dev-environment.ts';
import {streamFeed} from './stream-reviews.ts';
import {purgeUnifiedFeedback} from './event-feedback.ts';

export {REVIEW_WINDOW, REVIEW_GRACE, REVIEW_REPLY_WINDOW, REVIEW_RETENTION, reviewOpensAt, validateReview} from './review-rules.ts';
import {REVIEW_WINDOW, REVIEW_GRACE, REVIEW_REPLY_WINDOW, REVIEW_RETENTION, reviewOpensAt, validateReview} from './review-rules.ts';
const PAGE_SIZE = 20;
const SOLICIT_BATCH = 5,
  SOLICIT_SCAN = 25;
const pageOffset = (request: Request) =>
  Math.max(0, Math.min(100000, Math.floor(Number(new URL(request.url).searchParams.get('offset')) || 0)));
const displayName = `COALESCE(NULLIF(m.nickname,''),u.name,'Pilote')`;
export function validateReply(input: Form) {
  if (typeof input?.comment !== 'string') fail(400, 'Écris une réponse.');
  const comment = input.comment.trim();
  if (!comment || [...comment].length > 1000) fail(400, 'La réponse doit contenir entre 1 et 1000 caractères.');
  return comment;
}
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

export function eligibleReviewUsers(event: Row, rows: Row[]) {
  const real = new Set(
    parse(event.departures, [])
      .filter((d: Row) => !d.tbd && Number.isFinite(d.startsAt) && d.startsAt > 0)
      .map((d: Row) => d.id)
  );
  const groups = new Map(),
    users = new Set();
  for (const row of rows) {
    if (row.status === 'unavailable' || !real.has(row.departure_id)) continue;
    if (!groups.has(row.departure_id)) groups.set(row.departure_id, []);
    groups.get(row.departure_id).push({...row, streamerId: row.streamer_id, roundChoices: parse(row.round_choices, [])});
  }
  const rounds = parse(event.rounds, []);
  for (const entries of groups.values()) {
    if (isGrindfest(event)) assignStreamerWaitlist(entries, streamersOf(event));
    const counts = rounds.map(() => 0);
    entries.forEach((reg: Row, index: number) => {
      const roundConfirmed =
        rounds.length === 0 ||
        rounds
          .map((round: Row, i: number) => {
            if (reg.roundChoices?.[i]?.skip) return false;
            counts[i]++;
            return !round.capacity || counts[i] <= round.capacity;
          })
          .some(Boolean);
      const confirmed =
        event.format !== 'solo' ||
        (isGrindfest(event) ? !reg.waitlistPosition : (!event.capacity || index < Number(event.capacity)) && roundConfirmed);
      if (confirmed && reg.user_id && !String(reg.user_id).startsWith('system:') && !reg.absent) users.add(reg.user_id);
    });
  }
  return [...users];
}

// Bounded maintenance: indexed recent starts only; one atomic snapshot and one notification per eligible user.
// A disabled module retains its sessions but cannot create new ones. An activation is never retroactive.
export async function solicitEventReviews(env: Env, at = Date.now()) {
  const candidates = await all(
    env,
    `SELECT e.*, c.id AS review_community
    FROM communities c JOIN events e ON (e.community_id=c.id OR e.community_id='official')
    WHERE json_extract(c.modules,'$.eventReviews')=1
      AND e.last_start BETWEEN ? AND ?
      AND e.schedule_pending=0 AND COALESCE(e.official_schedule_status,'')=''
      AND COALESCE(e.sim,'')!='stream'
      AND e.last_start+COALESCE(NULLIF(e.duration_minutes,0),e.duration_hours*60)*60000+? BETWEEN MAX(?,COALESCE(json_extract(c.modules,'$.eventReviewsSince'),?)) AND ?
      AND EXISTS (SELECT 1 FROM registrations r WHERE r.event_id=e.id AND r.community_id=c.id)
      AND NOT EXISTS (SELECT 1 FROM event_review_sessions s WHERE s.event_id=e.id AND s.community_id=c.id)
    ORDER BY e.last_start LIMIT ?`,
    at - REVIEW_WINDOW - 2 * 86400000,
    at,
    REVIEW_GRACE,
    at - REVIEW_WINDOW,
    at,
    at,
    SOLICIT_SCAN
  );
  let opened = 0;
  for (const event of candidates) {
    // A race the SQL filter keeps but that cannot open (e.g. a pending start later than the real ones) is skipped
    // without using one of the five slots: it can no longer hold back the races behind it.
    if (opened >= SOLICIT_BATCH) break;
    const opens = reviewOpensAt(event),
      community = event.review_community;
    if (opens === null || opens > at || opens + REVIEW_WINDOW <= at) continue;
    opened++;
    const rows = await all(
      env,
      `SELECT r.departure_id,r.status,r.streamer_id,r.round_choices,p.user_id,
       EXISTS(SELECT 1 FROM event_absences a WHERE a.event_id=r.event_id AND a.community_id=r.community_id AND a.user_id=p.user_id) AS absent
       FROM registrations r JOIN participants p ON p.id=r.participant_id
       WHERE r.event_id=? AND r.community_id=? ORDER BY COALESCE(r.streamer_order,r.created_at),r.rowid`,
      event.id,
      community
    );
    const users = JSON.stringify(eligibleReviewUsers(event, rows));
    const payload = JSON.stringify({eventName: event.name, game: simForEvent(event) === 'iracing' ? 'iracing' : 'lmu'});
    // All three statements are atomic. A deterministic id protects against overlapping cron runs.
    await env.DB.batch([
      env.DB.prepare(`INSERT OR IGNORE INTO event_review_sessions(event_id,community_id,opens_at,closes_at) VALUES(?,?,?,?)`).bind(
        event.id,
        community,
        opens,
        opens + REVIEW_WINDOW
      ),
      env.DB.prepare(`INSERT OR IGNORE INTO event_review_eligible(event_id,community_id,user_id) SELECT ?,?,value FROM json_each(?)`).bind(
        event.id,
        community,
        users
      ),
      env.DB.prepare(
        `INSERT OR IGNORE INTO notifications(id,user_id,community_id,official,kind,event_id,data,created_at)
        SELECT 'review:'||json_array(event_id,community_id,user_id),user_id,community_id,0,'event_review',event_id,?,?
        FROM event_review_eligible x WHERE event_id=? AND community_id=? AND NOT EXISTS(SELECT 1 FROM event_feedback_ratings f WHERE f.event_id=x.event_id AND f.community_id=x.community_id AND f.user_id=x.user_id)`
      ).bind(payload, Math.floor(at / 1000), event.id, community)
    ]);
  }
  return opened;
}

// A fixed event-relative expiry, never extended by a new reply. The aggregate is kept without identities.
export async function purgeEventDiscussions(env: Env, at = Date.now()) {
  const expired = await all(
    env,
    `SELECT event_id,community_id FROM event_review_sessions WHERE archived_count IS NULL AND opens_at<=? ORDER BY opens_at LIMIT 5`,
    at - REVIEW_RETENTION
  );
  for (const item of expired) {
    const args = [item.event_id, item.community_id];
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE event_review_sessions SET archived_count=(SELECT COUNT(*) FROM event_reviews r WHERE r.event_id=event_review_sessions.event_id AND r.community_id=event_review_sessions.community_id), archived_sum=(SELECT COALESCE(SUM(rating),0) FROM event_reviews r WHERE r.event_id=event_review_sessions.event_id AND r.community_id=event_review_sessions.community_id) WHERE event_id=? AND community_id=? AND archived_count IS NULL`
      ).bind(...args),
      // Eligibility -> votes -> replies: the foreign keys remove all personal content.
      env.DB.prepare('DELETE FROM event_review_eligible WHERE event_id=? AND community_id=?').bind(...args),
      env.DB.prepare(
        "DELETE FROM notifications WHERE event_id=? AND community_id=? AND kind IN ('event_review','event_review_reply')"
      ).bind(...args)
    ]);
  }
  return expired.length;
}
const publicStats = (stats: Row | null, admin: boolean) => ({
  average: stats && (stats.count >= 3 || admin) && stats.count ? stats.average : null,
  count: stats && (stats.count >= 3 || admin) ? stats.count : null
});
const canReadThreads = (session: Row, at: number, admin: boolean) =>
  admin || !session.eligible || session.rating != null || at >= session.closes_at;
function publicReview(row: Row, actor: Actor, admin: boolean) {
  return {
    key: row.review_key,
    author: row.author,
    ...publicIdentity(row),
    rating: row.rating,
    comment: row.comment,
    createdAt: row.created_at,
    replyCount: row.reply_count,
    heartCount: Number(row.heart_count || 0),
    hearted: !!row.hearted,
    mine: row.user_id === actor.user!.id,
    canModerate: admin
  };
}
// A single community-scoped grouped read. Never expose a participant's peers' ratings
// or activity until they have voted (or the voting window closes).
async function reviewFeed(env: Env, request: Request, actor: Actor, community: Community, admin: boolean, offset: number) {
  const at = Date.now(),
    mode = new URL(request.url).searchParams.get('mode') || 'recent';
  if (!['recent', 'mine', 'archived'].includes(mode)) fail(400, 'Filtre indisponible.');
  const archived = mode === 'archived',
    size = 50;
  const rows = await all(
    env,
    `WITH base AS (
    SELECT e.*,s.opens_at,s.closes_at,s.archived_count,s.archived_sum,x.user_id AS eligible,own.rating AS own_rating,
      CASE WHEN ?=1 OR x.user_id IS NULL OR own.rating IS NOT NULL OR s.closes_at<=? THEN 1 ELSE 0 END AS visible
    FROM event_review_sessions s JOIN events e ON e.id=s.event_id
    LEFT JOIN event_review_eligible x ON x.event_id=s.event_id AND x.community_id=s.community_id AND x.user_id=?
    LEFT JOIN event_reviews own ON own.event_id=s.event_id AND own.community_id=s.community_id AND own.user_id=?
    WHERE s.community_id=? AND (e.community_id=? OR e.community_id='official')
      AND s.opens_at<=? AND COALESCE(e.schedule_pending,0)=0 AND COALESCE(e.official_schedule_status,'')=''
      AND ${archived ? '(s.archived_count IS NOT NULL OR s.opens_at<=?)' : 's.archived_count IS NULL AND s.opens_at>?'}
      ${mode === 'mine' ? 'AND x.user_id IS NOT NULL' : ''}
  ), ratings AS (
    SELECT r.event_id,COUNT(*) AS n,AVG(r.rating) AS average,
      SUM(CASE WHEN r.public=1 AND trim(r.comment)<>'' THEN 1 ELSE 0 END) AS comments
    FROM event_reviews r JOIN base b ON b.id=r.event_id AND b.visible=1
    WHERE r.community_id=? GROUP BY r.event_id
  ), messages AS (
    SELECT r.event_id,r.comment AS message,${displayName} AS author,r.created_at AS activity,0 AS reply,r.review_key AS key,r.user_id,m.discord_avatar,m.discord_role_color
    FROM event_reviews r JOIN base b ON b.id=r.event_id AND b.visible=1
    LEFT JOIN users u ON u.id=r.user_id LEFT JOIN memberships m ON m.user_id=u.id AND m.community_id=r.community_id AND m.status='member'
    WHERE r.community_id=? AND r.public=1 AND trim(r.comment)<>'' AND ${archived ? '0=1' : '1=1'}
    UNION ALL
    SELECT r.event_id,p.comment,p.author_name,p.created_at,1,p.id,p.user_id,m.discord_avatar,m.discord_role_color
    FROM event_review_replies p JOIN event_reviews r ON r.review_key=p.review_key
    JOIN base b ON b.id=r.event_id AND b.visible=1
    LEFT JOIN memberships m ON m.user_id=p.user_id AND m.community_id=r.community_id AND m.status='member'
    WHERE r.community_id=? AND r.public=1 AND ${archived ? '0=1' : '1=1'}
  ), ranked AS (
    SELECT *,ROW_NUMBER() OVER(PARTITION BY event_id ORDER BY activity DESC,key DESC) AS position,
      SUM(reply) OVER(PARTITION BY event_id) AS replies FROM messages
  )
  SELECT b.*,ratings.n,ratings.average,ratings.comments,ranked.replies,ranked.message,ranked.author,ranked.activity,ranked.user_id,ranked.discord_avatar,ranked.discord_role_color
    FROM base b LEFT JOIN ratings ON ratings.event_id=b.id LEFT JOIN ranked ON ranked.event_id=b.id AND ranked.position=1
    ORDER BY CASE WHEN b.eligible IS NOT NULL AND b.own_rating IS NULL AND b.closes_at>? THEN 0 ELSE 1 END,
      COALESCE(ranked.activity,b.opens_at) DESC,b.id LIMIT ? OFFSET ?`,
    admin ? 1 : 0,
    at,
    actor.user!.id,
    actor.user!.id,
    community.id,
    community.id,
    at,
    at - REVIEW_RETENTION,
    community.id,
    community.id,
    community.id,
    at,
    size + 1,
    offset
  );
  const items = [];
  for (const row of rows.slice(0, size)) {
    const finish = reviewOpensAt(row);
    if (!eventVisible(env, row, community) || finish === null || at < Math.max(finish, row.opens_at)) continue;
    const retained = row.archived_count === null && at < row.opens_at + REVIEW_RETENTION;
    const visible = !!row.visible;
    const stats = visible
      ? publicStats(
          row.archived_count !== null
            ? {count: row.archived_count, average: row.archived_count ? row.archived_sum / row.archived_count : null}
            : {count: row.n || 0, average: row.average},
          admin
        )
      : publicStats(null, admin);
    const pending = retained && !!row.eligible && row.own_rating == null && at < row.closes_at;
    // Past the retention boundary the aggregate may still be awaiting purge. No content leaves the server.
    items.push({
      id: row.id,
      name: row.name,
      sim: simForEvent(row),
      game: simForEvent(row) === 'iracing' ? 'iracing' : 'lmu',
      opensAt: row.opens_at,
      mine: !!row.eligible,
      pending,
      canRead: retained && visible,
      replyClosed: at >= row.opens_at + REVIEW_REPLY_WINDOW,
      archived: !retained,
      ...stats,
      comments: retained && visible ? Number(row.comments || 0) + Number(row.replies || 0) : null,
      activity: retained && visible ? row.activity || row.opens_at : row.opens_at,
      preview:
        retained && visible && row.message
          ? {
              author: row.author,
              text: [...row.message].slice(0, 140).join(''),
              ...publicIdentity(row),
              mine: row.user_id === actor.user!.id
            }
          : null
    });
  }
  // The streams the member may rate or read (« Avis sur le stream »), with the first page of recent races only.
  const streams = mode === 'recent' && !offset ? await streamFeed(env, actor, community, admin) : [];
  return json({items, streams, more: rows.length > size, nextOffset: offset + size});
}

export async function eventReviewsApi(path: string, method: string, request: Request, env: Env, actor: Actor, community: Community) {
  const adminPath = path === '/api/event-reviews/admin',
    devRun = path === '/api/event-reviews/dev-run',
    feedPath = path === '/api/event-reviews/feed';
  const match = path.match(
    /^\/api\/events\/([^/]+)\/review(?:\/(threads|[^/]+)(?:\/(replies|comment|heart)(?:\/([^/]+))?(?:\/(heart))?)?)?$/
  );
  if (!adminPath && !match && !devRun && !feedPath) return null;
  if (!actor.user || !community.modules?.eventReviews) fail(404, 'Module Avis et discussions désactivé.');
  // Dev has no Cron Trigger: a platform manager runs only these two passes (bell notifications, never Discord).
  if (devRun) {
    if (!isDevelopment(env)) fail(404, 'Fonction indisponible.');
    if (!actor.manager) fail(403, 'Réservé aux gestionnaires de la plateforme.');
    if (method !== 'POST') fail(405, 'Action indisponible.');
    await rateLimit(request, env, 'event-review-dev-run', 10);
    const at = Date.now();
    return json({
      opened: await solicitEventReviews(env, at),
      archived: (await purgeUnifiedFeedback(env, at)) + (await purgeEventDiscussions(env, at))
    });
  }
  const admin = can(actor, 'admin'),
    offset = pageOffset(request);
  if (feedPath) {
    if (method !== 'GET') fail(405, 'Action indisponible.');
    return reviewFeed(env, request, actor, community, admin, offset);
  }
  if (adminPath) {
    requirePermission(actor, 'admin');
    if (method !== 'GET') fail(405, 'Action indisponible.');
    const selected = new URL(request.url).searchParams.get('event');
    if (selected) {
      await eventById(env, selected, community);
      const comments = await all(
        env,
        `SELECT r.review_key AS key,r.rating,r.comment,r.public,CASE WHEN r.public=1 THEN ${displayName} ELSE 'Pilote anonyme' END AS author
        FROM event_reviews r JOIN event_review_sessions s ON s.event_id=r.event_id AND s.community_id=r.community_id
        LEFT JOIN users u ON u.id=r.user_id AND r.public=1 LEFT JOIN memberships m ON m.user_id=u.id AND m.community_id=r.community_id AND m.status='member'
        WHERE r.community_id=? AND r.event_id=? AND s.opens_at>? AND s.archived_count IS NULL ORDER BY r.created_at DESC,r.review_key LIMIT 51 OFFSET ?`,
        community.id,
        selected,
        Date.now() - REVIEW_RETENTION,
        offset
      );
      return json({reviews: comments.slice(0, 50), more: comments.length > 50});
    }
    const events = await all(
      env,
      `SELECT e.id,e.name,s.opens_at AS opensAt,COALESCE(s.archived_count,COUNT(r.rating)) AS count,
      CASE WHEN s.archived_count IS NOT NULL THEN s.archived_sum/NULLIF(s.archived_count,0) ELSE AVG(r.rating) END AS average
      FROM event_review_sessions s JOIN events e ON e.id=s.event_id
      LEFT JOIN event_reviews r ON r.event_id=s.event_id AND r.community_id=s.community_id
      WHERE s.community_id=? GROUP BY s.event_id,s.community_id ORDER BY s.opens_at DESC LIMIT 21 OFFSET ?`,
      community.id,
      offset
    );
    return json({events: events.slice(0, 20), more: events.length > 20, devRun: isDevelopment(env) && Boolean(actor.manager)});
  }
  const event = await eventById(env, match![1], community);
  const at = Date.now(),
    finish = reviewOpensAt(event),
    args = [event.id, community.id];
  const session = await env.DB.prepare(
    `SELECT s.opens_at,s.closes_at,s.archived_count,s.archived_sum,x.user_id AS eligible,r.rating,r.comment,r.public
    FROM event_review_sessions s LEFT JOIN event_review_eligible x ON x.event_id=s.event_id AND x.community_id=s.community_id AND x.user_id=?
    LEFT JOIN event_reviews r ON r.event_id=x.event_id AND r.community_id=x.community_id AND r.user_id=x.user_id
    WHERE s.event_id=? AND s.community_id=?`
  )
    .bind(actor.user!.id, ...args)
    .first();
  const active = !!session && finish !== null && at >= Math.max(finish, session.opens_at);
  const discussing = active && session.archived_count === null && at < session.opens_at + REVIEW_RETENTION;
  const open = discussing && at < session.closes_at;
  const own = discussing && session.rating != null ? {rating: session.rating, comment: session.comment, public: !!session.public} : null;
  const visible = active && canReadThreads(session, at, admin);
  const replyOpen = discussing && at < session.opens_at + REVIEW_REPLY_WINDOW;
  const mayReply = replyOpen && visible && (admin || !!session.eligible);
  const part = match![2],
    action = match![3],
    replyId = match![4],
    reaction = match![5];
  if (!part && method === 'GET') {
    if (!active) return json({available: false});
    const stats = visible
      ? session.archived_count !== null
        ? {count: session.archived_count, average: session.archived_count ? session.archived_sum / session.archived_count : null}
        : await env.DB.prepare('SELECT COUNT(*) AS count,AVG(rating) AS average FROM event_reviews WHERE event_id=? AND community_id=?')
            .bind(...args)
            .first()
      : null;
    return json({
      available: true,
      canVote: open && !!session.eligible,
      own,
      canDelete: discussing && !!own,
      canReadThreads: discussing && visible,
      archived: !discussing,
      canReply: mayReply,
      canReact: replyOpen && visible,
      replyClosed: discussing && !replyOpen,
      replyEndsAt: session.opens_at + REVIEW_REPLY_WINDOW,
      discussionEndsAt: session.opens_at + REVIEW_RETENTION,
      ...publicStats(stats, admin)
    });
  }
  if (!discussing) fail(403, 'La discussion est clôturée.');
  if (part === 'threads' && !action && method === 'GET') {
    if (!visible) fail(403, 'Donne d’abord ton avis.');
    const mode = new URL(request.url).searchParams.get('mode') || 'all';
    if (!['all', 'comments', 'ratings'].includes(mode)) fail(400, 'Filtre indisponible.');
    const hasText = "(trim(r.comment)<>'' OR EXISTS(SELECT 1 FROM event_review_replies p WHERE p.review_key=r.review_key))";
    const rows = await all(
      env,
      `SELECT r.review_key,r.user_id,r.rating,r.comment,r.created_at,${displayName} AS author,m.discord_avatar,m.discord_role_color,
      (SELECT COUNT(*) FROM event_review_replies p WHERE p.review_key=r.review_key) AS reply_count,
      (SELECT COUNT(*) FROM event_review_hearts h WHERE h.review_key=r.review_key) AS heart_count,
      EXISTS(SELECT 1 FROM event_review_hearts h WHERE h.review_key=r.review_key AND h.user_id=?) AS hearted
      FROM event_reviews r JOIN users u ON u.id=r.user_id LEFT JOIN memberships m ON m.user_id=u.id AND m.community_id=r.community_id AND m.status='member'
      WHERE r.event_id=? AND r.community_id=? AND r.public=1 ${mode === 'comments' ? 'AND ' + hasText : mode === 'ratings' ? 'AND NOT ' + hasText : ''} ORDER BY r.created_at DESC,r.review_key DESC LIMIT ? OFFSET ?`,
      actor.user!.id,
      ...args,
      PAGE_SIZE + 1,
      offset
    );
    return json({
      reviews: rows.slice(0, PAGE_SIZE).map((row: Row) => publicReview(row, actor, admin)),
      more: rows.length > PAGE_SIZE,
      canReply: mayReply
    });
  }
  if (part && action) {
    // The opaque key is always resolved within this event AND community.
    const review = await env.DB.prepare(
      'SELECT review_key,user_id,public,comment FROM event_reviews WHERE event_id=? AND community_id=? AND review_key=?'
    )
      .bind(...args, part)
      .first();
    if (!review || (!review.public && !(admin && action === 'comment'))) fail(404, 'Avis introuvable.');
    if ((action === 'heart' && !replyId && !reaction) || (action === 'replies' && replyId && reaction === 'heart')) {
      if (!visible) fail(403, 'Donne d’abord ton avis.');
      const reply = action === 'replies';
      if (reply) {
        const exists = await env.DB.prepare('SELECT id FROM event_review_replies WHERE id=? AND review_key=?').bind(replyId, part).first();
        if (!exists) fail(404, 'Réponse introuvable.');
      } else if (!review.comment.trim()) fail(404, 'Commentaire introuvable.');
      const table = reply ? 'event_review_reply_hearts' : 'event_review_hearts',
        key = reply ? 'reply_id' : 'review_key',
        target = reply ? replyId : part;
      if (method === 'GET') {
        const rows = await all(
          env,
          `SELECT ${displayName} AS author FROM ${table} h JOIN users u ON u.id=h.user_id
          LEFT JOIN memberships m ON m.user_id=u.id AND m.community_id=? AND m.status='member'
          WHERE h.${key}=? ORDER BY author,h.user_id LIMIT ? OFFSET ?`,
          community.id,
          target,
          PAGE_SIZE + 1,
          offset
        );
        return json({authors: rows.slice(0, PAGE_SIZE).map((r: Row) => r.author), more: rows.length > PAGE_SIZE});
      }
      if (!['PUT', 'DELETE'].includes(method)) fail(405, 'Action indisponible.');
      if (method === 'PUT' && !replyOpen) fail(403, 'Les réactions sont closes.');
      await rateLimit(request, env, 'event-review-heart', 60);
      if (method === 'PUT')
        await env.DB.prepare(`INSERT OR IGNORE INTO ${table}(${key},user_id) VALUES(?,?)`).bind(target, actor.user!.id).run();
      else await env.DB.prepare(`DELETE FROM ${table} WHERE ${key}=? AND user_id=?`).bind(target, actor.user!.id).run();
      const stats = await env.DB.prepare(`SELECT COUNT(*) AS count,COALESCE(MAX(user_id=?),0) AS hearted FROM ${table} WHERE ${key}=?`)
        .bind(actor.user!.id, target)
        .first();
      return json({heartCount: Number(stats!.count), hearted: !!stats!.hearted});
    }
    if (reaction || action === 'heart') fail(404, 'Action indisponible.');
    if (action === 'comment' && !replyId && method === 'DELETE') {
      if (!admin && review.user_id !== actor.user!.id) fail(403, 'Action réservée à l’auteur ou à un administrateur.');
      await env.DB.batch([
        env.DB.prepare("UPDATE event_reviews SET comment='' WHERE review_key=?").bind(part),
        env.DB.prepare('DELETE FROM event_review_replies WHERE review_key=?').bind(part)
      ]);
      return json({ok: true});
    }
    if (action !== 'replies' || !visible) fail(403, 'Action indisponible.');
    if (!replyId && method === 'GET') {
      const rows = await all(
        env,
        `SELECT p.id,p.user_id,p.author_name,p.comment,p.created_at,p.updated_at,m.discord_avatar,m.discord_role_color,
        (SELECT COUNT(*) FROM event_review_reply_hearts h WHERE h.reply_id=p.id) AS heart_count,
        EXISTS(SELECT 1 FROM event_review_reply_hearts h WHERE h.reply_id=p.id AND h.user_id=?) AS hearted
        FROM event_review_replies p LEFT JOIN memberships m ON m.user_id=p.user_id AND m.community_id=? AND m.status='member' WHERE p.review_key=? ORDER BY p.created_at,p.id LIMIT ? OFFSET ?`,
        actor.user!.id,
        community.id,
        part,
        PAGE_SIZE + 1,
        offset
      );
      return json({
        replies: rows.slice(0, PAGE_SIZE).map((r: Row) => ({
          id: r.id,
          author: r.author_name,
          ...publicIdentity(r),
          comment: r.comment,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
          heartCount: Number(r.heart_count || 0),
          hearted: !!r.hearted,
          mine: r.user_id === actor.user!.id,
          canModerate: admin
        })),
        more: rows.length > PAGE_SIZE
      });
    }
    if (!replyId && method === 'POST') {
      if (!replyOpen) fail(403, 'Les réponses sont closes.');
      if (!mayReply) fail(403, 'Seuls les participants et administrateurs peuvent répondre.');
      await rateLimit(request, env, 'event-review-reply', 30);
      const input = await body(request, 8192),
        comment = validateReply(input);
      let recipient = review.user_id;
      if (input.replyTo != null) {
        if (typeof input.replyTo !== 'string' || input.replyTo.length > 64) fail(400, 'Réponse introuvable.');
        const target = await env.DB.prepare('SELECT user_id FROM event_review_replies WHERE id=? AND review_key=?')
          .bind(input.replyTo, part)
          .first();
        if (!target) fail(404, 'Réponse introuvable.');
        recipient = target.user_id;
      }
      const author = (await communityName(env, actor.user!.id, community.id)) || actor.user.name || 'Pilote',
        reply = id();
      const statements = [
        env.DB.prepare(
          'INSERT INTO event_review_replies(id,review_key,user_id,author_name,comment,created_at,updated_at) VALUES(?,?,?,?,?,?,?)'
        ).bind(reply, part, actor.user!.id, author, comment, at, at)
      ];
      if (recipient && recipient !== actor.user!.id && !String(recipient).startsWith('system:')) {
        const payload = JSON.stringify({eventName: event.name, game: simForEvent(event) === 'iracing' ? 'iracing' : 'lmu', by: author});
        statements.push(
          env.DB.prepare(
            "INSERT INTO notifications(id,user_id,community_id,official,kind,event_id,data,created_at) VALUES(?,?,?,0,'event_review_reply',?,?,?)"
          ).bind(id(), recipient, community.id, event.id, payload, Math.floor(at / 1000))
        );
      }
      await env.DB.batch(statements);
      return json({ok: true});
    }
    if (replyId && ['PUT', 'DELETE'].includes(method)) {
      const reply = await env.DB.prepare('SELECT user_id FROM event_review_replies WHERE id=? AND review_key=?')
        .bind(replyId, part)
        .first();
      if (!reply) fail(404, 'Réponse introuvable.');
      if (method === 'DELETE') {
        if (!admin && reply.user_id !== actor.user!.id) fail(403, 'Action réservée à l’auteur ou à un administrateur.');
        await env.DB.prepare('DELETE FROM event_review_replies WHERE id=? AND review_key=?').bind(replyId, part).run();
      } else {
        if (!replyOpen) fail(403, 'Les réponses sont closes.');
        if (reply.user_id !== actor.user!.id) fail(403, 'Seul l’auteur peut modifier sa réponse.');
        const comment = validateReply(await body(request, 8192));
        await env.DB.prepare('UPDATE event_review_replies SET comment=?,updated_at=? WHERE id=? AND review_key=?')
          .bind(comment, at, replyId, part)
          .run();
      }
      return json({ok: true});
    }
    fail(405, 'Action indisponible.');
  }
  if (part) fail(404, 'Action indisponible.');
  // The owner may withdraw their own content during the full discussion window; new/edited ratings close after 7 days.
  if (method === 'DELETE' && own) {
    await env.DB.prepare('DELETE FROM event_reviews WHERE event_id=? AND community_id=? AND user_id=?')
      .bind(...args, actor.user!.id)
      .run();
    return json({ok: true});
  }
  if (!session.eligible) fail(403, 'Seuls les participants peuvent noter cet événement.');
  if (!open) fail(403, 'Les votes sont clos pour cet événement.');
  if (method !== 'PUT') fail(405, 'Action indisponible.');
  const input = await body(request, 8192),
    data = validateReview(input);
  if (input.public !== true) fail(400, 'Confirme que ton avis et ton pseudo seront visibles par la communauté.');
  await env.DB.prepare(
    `INSERT INTO event_reviews(event_id,community_id,user_id,rating,comment,created_at,updated_at,public,review_key)
    VALUES(?,?,?,?,?,?,?,1,?) ON CONFLICT(event_id,community_id,user_id) DO UPDATE SET rating=excluded.rating,comment=excluded.comment,updated_at=excluded.updated_at,public=1,review_key=COALESCE(event_reviews.review_key,excluded.review_key)`
  )
    .bind(...args, actor.user!.id, data.rating, data.comment, at, at, id())
    .run();
  return json({ok: true});
}
