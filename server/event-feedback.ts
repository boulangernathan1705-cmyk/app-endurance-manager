import type {Actor, Community, Env, Row, Statement} from './types.ts';
import {body, fail, json, id, rateLimit, communityName} from './core.ts';
import {eventById, eventVisible, can} from './api-shared.ts';
import {publicIdentity} from './discord-display-identity.ts';
import {simForEvent} from '../shared/catalog.ts';
import {isStream} from '../shared/stream.ts';
import {isDevelopment} from './dev-environment.ts';
import {requirePermission} from './access.ts';
import {REVIEW_WINDOW, REVIEW_REPLY_WINDOW, REVIEW_RETENTION} from './review-rules.ts';
import {feedbackTiming, feedbackText, saveFeedbackRating, addFeedbackMessage} from './event-feedback-store.ts';

import {resolveFeedbackTopic} from './feedback-topics.ts';

const all = async (env: Env, sql: string, ...params: any[]) =>
  (
    await env.DB.prepare(sql)
      .bind(...params)
      .all()
  ).results || [];
const first = (env: Env, sql: string, ...params: any[]) =>
  env.DB.prepare(sql)
    .bind(...params)
    .first();
const stmt = (env: Env, sql: string, ...params: any[]) => env.DB.prepare(sql).bind(...params);
const offsetOf = (req: Request) => Math.max(0, Math.min(100000, Math.floor(Number(new URL(req.url).searchParams.get('offset')) || 0)));
const pilotSQL = (
  event: string,
  community: string,
  user: string
) => `EXISTS(SELECT 1 FROM registrations r JOIN participants p ON p.id=r.participant_id
 WHERE r.event_id=${event} AND r.community_id=${community} AND p.user_id=${user}
 AND COALESCE(r.status,'')<>'unavailable' AND NOT EXISTS(SELECT 1 FROM event_absences a WHERE a.event_id=r.event_id AND a.community_id=r.community_id AND a.user_id=p.user_id))`;
const author = "COALESCE(NULLIF(m.nickname,''),u.name,f.author_name,'Membre')";
const statsSQL = 'SELECT COUNT(*) AS count,AVG(rating) AS average FROM event_feedback_ratings WHERE event_id=? AND community_id=?';
const stats = (row: Row | null) => ({count: Number(row?.count || 0), average: row?.average ?? null});
// One definition across the calendar, event and discussion: public, non-deleted text, including replies.
const publicText = "public=1 AND deleted_at IS NULL AND trim(comment)<>''";
const messageCountSQL = 'SELECT COUNT(*) AS n FROM event_feedback_messages WHERE event_id=? AND community_id=? AND ' + publicText;
function timingOf(event: Row, community: Community, session: Row | null) {
  const timing = event.topicTiming || feedbackTiming(event);
  if (!timing || event.schedule_pending || event.official_schedule_status) {
    // Published event without a confirmed date: discuss now, but no rating until a real start.
    const expiry = session?.expires_at ?? Date.now() + REVIEW_RETENTION;
    return {opensAt: 0, ratingEndsAt: 0, replyEndsAt: expiry - REVIEW_RETENTION + REVIEW_REPLY_WINDOW, discussionEndsAt: expiry};
  }

  // A session opened before the date was known (or the race was postponed) follows the real dates.
  const early = session && session.expires_at < timing.opensAt + REVIEW_RETENTION;
  return {...timing, discussionEndsAt: early ? timing.discussionEndsAt : (session?.expires_at ?? timing.discussionEndsAt)};
}
async function ensureSession(env: Env, event: Row, community: Community, timing: Row) {
  if (event.topicTiming) {
    await stmt(
      env,
      'INSERT OR IGNORE INTO topic_feedback_sessions(event_id,community_id,expires_at,title,opens_at,rating_ends_at,reply_ends_at) VALUES(?,?,?,?,?,?,?)',
      event.id,
      community.id,
      timing.discussionEndsAt,
      event.name,
      timing.opensAt,
      timing.ratingEndsAt,
      timing.replyEndsAt
    ).run();
    return;
  }
  await stmt(
    env,
    'INSERT OR IGNORE INTO event_feedback_sessions(event_id,community_id,expires_at) VALUES(?,?,?)',
    event.id,
    community.id,
    timing.discussionEndsAt
  ).run();
}
function publicMessage(row: Row, actor: Actor, admin: boolean) {
  return {
    key: row.id,
    id: row.id,
    author: row.author,
    ...publicIdentity(row),
    pilot: !!row.pilot,
    comment: row.deleted_at ? '' : row.comment,
    deleted: !!row.deleted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    replyCount: Number(row.reply_count || 0),
    heartCount: Number(row.heart_count || 0),
    hearted: !!row.hearted,
    mine: row.user_id === actor.user!.id,
    canModerate: admin
  };
}
async function messagePage(env: Env, args: any[], actor: Actor, admin: boolean, parent: string | null, offset: number, topic = false) {
  const rows = await all(
    env,
    `SELECT f.*,${author} AS author,m.discord_avatar,m.discord_role_color,
  ${topic ? '0' : pilotSQL('f.event_id', 'f.community_id', 'f.user_id')} AS pilot,
  (SELECT COUNT(*) FROM event_feedback_messages p WHERE p.event_id=f.event_id AND p.community_id=f.community_id AND p.parent_id=f.id AND p.public=1) AS reply_count,
  (SELECT COUNT(*) FROM event_feedback_hearts h WHERE h.event_id=f.event_id AND h.community_id=f.community_id AND h.message_id=f.id) AS heart_count,
  EXISTS(SELECT 1 FROM event_feedback_hearts h WHERE h.event_id=f.event_id AND h.community_id=f.community_id AND h.message_id=f.id AND h.user_id=?) AS hearted
  FROM event_feedback_messages f LEFT JOIN users u ON u.id=f.user_id LEFT JOIN memberships m ON m.user_id=u.id AND m.community_id=f.community_id AND m.status='member'
  WHERE f.event_id=? AND f.community_id=? AND f.parent_id IS ? AND f.public=1
  ORDER BY f.created_at ${parent ? 'ASC' : 'DESC'},f.id LIMIT 21 OFFSET ?`,
    actor.user!.id,
    ...args,
    parent,
    offset
  );
  const total = parent == null ? Number((await first(env, messageCountSQL, ...args))?.n || 0) : undefined;
  return {
    reviews: rows.slice(0, 20).map((row: Row) => publicMessage(row, actor, admin)),
    more: rows.length > 20,
    ...(total == null ? {} : {total})
  };
}
async function recentTopics(env: Env, actor: Actor, community: Community) {
  const at = Date.now();
  const rows = await all(
    env,
    `WITH latest AS (
 SELECT f.*,ROW_NUMBER() OVER(PARTITION BY f.event_id ORDER BY f.created_at DESC,f.id) AS pos,
 COUNT(*) OVER(PARTITION BY f.event_id) AS comments
 FROM topic_feedback_messages f WHERE f.community_id=? AND f.public=1 AND f.deleted_at IS NULL AND trim(f.comment)<>''
 ) SELECT f.*,s.title,s.opens_at,s.reply_ends_at,s.expires_at,${author} AS author,m.discord_avatar,m.discord_role_color
 FROM latest f JOIN topic_feedback_sessions s ON s.event_id=f.event_id AND s.community_id=f.community_id
 LEFT JOIN users u ON u.id=f.user_id LEFT JOIN memberships m ON m.user_id=u.id AND m.community_id=f.community_id AND m.status='member'
 WHERE f.pos=1 AND s.expires_at>? AND s.archived_count IS NULL ORDER BY f.created_at DESC LIMIT 3`,
    community.id,
    at
  );
  return rows.map((row: Row) => ({
    id: 'topic:' + row.event_id,
    topic: row.event_id,
    name: row.title,
    game: 'lmu',
    sim: 'lmu',
    opensAt: row.opens_at,
    discussionEndsAt: row.expires_at,
    replyClosed: at >= row.reply_ends_at,
    activity: row.created_at,
    commentActivity: row.created_at,
    comments: Number(row.comments),
    preview: {
      author: row.author,
      text: [...row.comment].slice(0, 140).join(''),
      ...publicIdentity(row),
      mine: row.user_id === actor.user!.id
    }
  }));
}
async function feed(env: Env, request: Request, actor: Actor, community: Community, ids: string[] | null = null) {
  const at = Date.now(),
    offset = offsetOf(request),
    mode = new URL(request.url).searchParams.get('mode') || 'recent';
  if (!['recent', 'mine', 'archived', 'comments'].includes(mode)) fail(400, 'Filtre indisponible.');
  const archived = mode === 'archived',
    size = ids ? ids.length : 50,
    since = 0;
  // One row per event. Select candidates by indexed first start or existing session, then join the
  // scoped aggregates and newest public message; no query per event and no mixed course/stream averages.
  const rows = await all(
    env,
    `WITH candidates AS (
 SELECT e.*,s.expires_at,s.archived_count,s.archived_sum FROM events e
 LEFT JOIN event_feedback_sessions s ON s.event_id=e.id AND s.community_id=?
 WHERE e.community_id IN (?,'official') AND (e.feedback_first_start<=? OR s.event_id IS NOT NULL)
 AND (s.event_id IS NOT NULL OR (COALESCE(e.schedule_pending,0)=0 AND COALESCE(e.official_schedule_status,'')=''))
 AND ${ids ? 'e.id IN (SELECT value FROM json_each(?))' : archived ? 's.archived_count IS NOT NULL' : '(s.expires_at>? AND s.archived_count IS NULL OR s.event_id IS NULL AND e.feedback_first_start>=?)'}
 ${mode === 'mine' ? 'AND ' + pilotSQL('e.id', '?', '?') : ''}
 ), totals AS (
 SELECT r.event_id,COUNT(*) AS n,AVG(r.rating) AS average,MAX(r.updated_at) AS rating_activity,
 MAX(r.user_id=?) AS own FROM event_feedback_ratings r JOIN candidates c ON c.id=r.event_id WHERE r.community_id=? GROUP BY r.event_id
 ), messages AS (
 SELECT f.*,ROW_NUMBER() OVER(PARTITION BY f.event_id ORDER BY f.created_at DESC,f.id) AS pos,
 COUNT(*) OVER(PARTITION BY f.event_id) AS comments
 FROM event_feedback_messages f JOIN candidates c ON c.id=f.event_id WHERE f.community_id=? AND f.public=1 AND f.deleted_at IS NULL AND trim(f.comment)<>''
 )
 SELECT c.*,t.n,t.average,t.own,t.rating_activity,f.comment AS message,f.comments,f.created_at AS activity,
 f.user_id,${author} AS author,m.discord_avatar,m.discord_role_color,
 ${pilotSQL('c.id', '?', '?')} AS pilot
 FROM candidates c LEFT JOIN totals t ON t.event_id=c.id LEFT JOIN messages f ON f.event_id=c.id AND f.pos=1
 LEFT JOIN users u ON u.id=f.user_id LEFT JOIN memberships m ON m.user_id=f.user_id AND m.community_id=? AND m.status='member'
 ${mode === 'comments' && !ids ? 'WHERE f.created_at IS NOT NULL' : ''}
 ORDER BY ${mode === 'comments' ? 'f.created_at' : 'MAX(COALESCE(f.created_at,0),COALESCE(t.rating_activity,0),COALESCE(c.feedback_first_start,0))'} DESC,c.id LIMIT ? OFFSET ?`,
    community.id,
    community.id,
    at,
    ...(ids ? [JSON.stringify(ids)] : archived ? [] : [at, Math.max(since, at - 100 * 86400000)]),
    ...(mode === 'mine' ? [community.id, actor.user!.id] : []),
    actor.user!.id,
    community.id,
    community.id,
    community.id,
    actor.user!.id,
    community.id,
    size + 1,
    offset
  );
  const items = [];
  for (const row of rows.slice(0, size)) {
    if (!eventVisible(env, row, community)) continue;
    const session = row.expires_at == null ? null : row;
    const timing = timingOf(row, community, session);
    if (!timing || (!ids && !archived && at >= timing.discussionEndsAt)) continue;
    const isArchived = row.archived_count != null || at >= timing.discussionEndsAt;
    const summary =
      row.archived_count != null
        ? {count: row.archived_count, average: row.archived_count ? row.archived_sum / row.archived_count : null}
        : {count: row.n, average: row.average};
    items.push({
      id: row.id,
      name: row.name,
      sim: simForEvent(row),
      game: simForEvent(row) === 'iracing' ? 'iracing' : 'lmu',
      stream: isStream(row),
      opensAt: timing.opensAt,
      discussionEndsAt: timing.discussionEndsAt,
      mine: !!row.pilot,
      pending: !isArchived && at >= timing.ratingEndsAt - REVIEW_WINDOW && at < timing.ratingEndsAt && !row.own && !!row.pilot,
      canRead: !isArchived,
      replyClosed: at >= timing.replyEndsAt,
      archived: isArchived,
      ...stats(summary),
      comments: isArchived ? 0 : Number(row.comments || 0),
      activity: Math.max(isArchived ? 0 : row.activity || 0, row.rating_activity || 0, Math.min(at, timing.opensAt)),
      commentActivity: isArchived ? 0 : row.activity || 0,
      preview:
        !isArchived && row.message
          ? {
              author: row.author,
              text: [...row.message].slice(0, 140).join(''),
              ...publicIdentity(row),
              mine: row.user_id === actor.user!.id
            }
          : null
    });
  }
  if (mode === 'comments' && !ids && !offset) items.push(...(await recentTopics(env, actor, community)));
  return json({items, streams: [], more: rows.length > size, nextOffset: offset + size});
}

// Remove the legacy copies of a withdrawn message as well; the canonical children remain.
function legacyMessageDelete(env: Env, args: any[], key: string) {
  if (key.startsWith('course:'))
    return [stmt(env, "UPDATE event_reviews SET comment='' WHERE event_id=? AND community_id=? AND review_key=?", ...args, key.slice(7))];
  if (key.startsWith('stream:'))
    return [
      stmt(env, "UPDATE event_stream_reviews SET comment='' WHERE event_id=? AND community_id=? AND review_key=?", ...args, key.slice(7))
    ];
  if (key.startsWith('reply:'))
    return [
      stmt(
        env,
        'DELETE FROM event_review_replies WHERE id=? AND review_key IN (SELECT review_key FROM event_reviews WHERE event_id=? AND community_id=?)',
        key.slice(6),
        ...args
      )
    ];
  return [];
}
function legacyMessageEdit(env: Env, args: any[], key: string, comment: string, at: number) {
  if (key.startsWith('course:'))
    return [
      stmt(
        env,
        'UPDATE event_reviews SET comment=?,updated_at=? WHERE event_id=? AND community_id=? AND review_key=?',
        comment,
        at,
        ...args,
        key.slice(7)
      )
    ];
  if (key.startsWith('stream:'))
    return [
      stmt(
        env,
        'UPDATE event_stream_reviews SET comment=?,updated_at=? WHERE event_id=? AND community_id=? AND review_key=?',
        comment,
        at,
        ...args,
        key.slice(7)
      )
    ];
  if (key.startsWith('reply:'))
    return [
      stmt(
        env,
        'UPDATE event_review_replies SET comment=?,updated_at=? WHERE id=? AND review_key IN (SELECT review_key FROM event_reviews WHERE event_id=? AND community_id=?)',
        comment,
        at,
        key.slice(6),
        ...args
      )
    ];
  return [];
}
export async function purgeUnifiedFeedback(env: Env, at = Date.now()) {
  const rows = await all(
    env,
    'SELECT event_id,community_id,expires_at FROM event_feedback_sessions WHERE archived_count IS NULL AND expires_at<=? ORDER BY expires_at LIMIT 10',
    at
  );
  for (const row of rows) {
    const args = [row.event_id, row.community_id];
    // Discussed before its date was known: nothing is deleted before the race, then its own deadline applies.
    const event = await first(env, 'SELECT * FROM events WHERE id=?', row.event_id);
    const timing = event && feedbackTiming(event),
      undated = event && (!timing || event.schedule_pending);
    const until = undated
      ? at + REVIEW_REPLY_WINDOW
      : timing && row.expires_at < timing.opensAt + REVIEW_RETENTION
        ? timing.discussionEndsAt
        : 0;
    if (until > at) {
      await stmt(env, 'UPDATE event_feedback_sessions SET expires_at=? WHERE event_id=? AND community_id=?', until, ...args).run();
      continue;
    }
    await env.DB.batch([
      stmt(
        env,
        `UPDATE event_feedback_sessions SET archived_count=(SELECT COUNT(*) FROM event_feedback_ratings WHERE event_id=? AND community_id=?),
     archived_sum=(SELECT COALESCE(SUM(rating),0) FROM event_feedback_ratings WHERE event_id=? AND community_id=?) WHERE event_id=? AND community_id=? AND archived_count IS NULL`,
        ...args,
        ...args,
        ...args
      ),
      stmt(env, 'DELETE FROM event_feedback_messages WHERE event_id=? AND community_id=?', ...args),
      stmt(env, 'DELETE FROM event_feedback_ratings WHERE event_id=? AND community_id=?', ...args),
      stmt(env, 'DELETE FROM event_review_eligible WHERE event_id=? AND community_id=?', ...args),
      stmt(env, 'DELETE FROM event_stream_reviews WHERE event_id=? AND community_id=?', ...args),
      stmt(env, "DELETE FROM notifications WHERE event_id=? AND community_id=? AND kind IN ('event_review','event_review_reply')", ...args)
    ]);
  }
  const topics = await all(
    env,
    'SELECT event_id,community_id FROM topic_feedback_sessions WHERE archived_count IS NULL AND expires_at<=? ORDER BY expires_at LIMIT 10',
    at
  );
  for (const row of topics) {
    const args = [row.event_id, row.community_id];
    await env.DB.batch([
      stmt(
        env,
        'UPDATE topic_feedback_sessions SET archived_count=(SELECT COUNT(*) FROM topic_feedback_ratings WHERE event_id=? AND community_id=?),archived_sum=(SELECT COALESCE(SUM(rating),0) FROM topic_feedback_ratings WHERE event_id=? AND community_id=?) WHERE event_id=? AND community_id=?',
        ...args,
        ...args,
        ...args
      ),
      stmt(env, 'DELETE FROM topic_feedback_messages WHERE event_id=? AND community_id=?', ...args),
      stmt(env, 'DELETE FROM topic_feedback_ratings WHERE event_id=? AND community_id=?', ...args)
    ]);
  }
  return rows.length + topics.length;
}

export async function unifiedFeedbackApi(path: string, method: string, request: Request, env: Env, actor: Actor, community: Community) {
  const feedPath = path === '/api/event-reviews/feed',
    summaryPath = path === '/api/event-reviews/summaries',
    adminPath = path === '/api/event-reviews/admin';
  const topic = path.startsWith('/api/feedback-topics/');
  const match = path.match(
    /^\/api\/(?:events|feedback-topics)\/([^/]+)\/review(?:\/(threads|messages)(?:\/([^/]+)(?:\/(replies|heart))?)?)?$/
  );
  const oldStream = /^\/api\/events\/[^/]+\/stream-review(?:\/.*)?$/.test(path);
  const oldReview = /^\/api\/events\/[^/]+\/review(?:\/.*)?$/.test(path);
  if (!feedPath && !summaryPath && !adminPath && !match && !oldStream && !oldReview) return null;
  if (!actor.user) fail(403, 'Connexion requise.');
  if (oldStream || (!feedPath && !summaryPath && !adminPath && !match))
    fail(410, 'Les commentaires et avis sont désormais regroupés. Actualise la page.');
  if (feedPath) {
    if (method !== 'GET') fail(405, 'Action indisponible.');
    return feed(env, request, actor, community);
  }
  if (summaryPath) {
    if (method !== 'GET') fail(405, 'Action indisponible.');
    const ids = [...new Set((new URL(request.url).searchParams.get('ids') || '').split(',').filter(Boolean))];
    if (!ids.length || ids.length > 50 || ids.some(value => !/^[-_a-zA-Z0-9]{1,100}$/.test(value)))
      fail(400, 'Liste d’événements invalide.');
    return feed(env, request, actor, community, ids);
  }
  if (adminPath) {
    requirePermission(actor, 'admin');
    if (method !== 'GET') fail(405, 'Action indisponible.');
    const selected = new URL(request.url).searchParams.get('event'),
      offset = offsetOf(request);
    if (selected) {
      await eventById(env, selected, community);
      const rows = await all(
        env,
        `SELECT f.id AS key,r.rating,f.comment,f.public,CASE WHEN f.public=1 THEN ${author} ELSE 'Membre anonyme' END AS author
    FROM event_feedback_messages f JOIN event_feedback_sessions s ON s.event_id=f.event_id AND s.community_id=f.community_id
    LEFT JOIN event_feedback_ratings r ON r.event_id=f.event_id AND r.community_id=f.community_id AND r.user_id=f.user_id
    LEFT JOIN users u ON u.id=f.user_id AND f.public=1 LEFT JOIN memberships m ON m.user_id=u.id AND m.community_id=f.community_id AND m.status='member'
    WHERE f.community_id=? AND f.event_id=? AND s.expires_at>? AND s.archived_count IS NULL AND f.deleted_at IS NULL
    ORDER BY f.created_at DESC,f.id LIMIT 51 OFFSET ?`,
        community.id,
        selected,
        Date.now(),
        offset
      );
      return json({reviews: rows.slice(0, 50), more: rows.length > 50});
    }
    const rows = await all(
      env,
      `SELECT e.id,e.name,e.feedback_first_start AS opensAt,COALESCE(s.archived_count,COUNT(r.rating)) AS count,
   CASE WHEN s.archived_count IS NOT NULL THEN s.archived_sum/NULLIF(s.archived_count,0) ELSE AVG(r.rating) END AS average
   FROM event_feedback_sessions s JOIN events e ON e.id=s.event_id
   LEFT JOIN event_feedback_ratings r ON r.event_id=s.event_id AND r.community_id=s.community_id
   WHERE s.community_id=? GROUP BY s.event_id,s.community_id ORDER BY e.feedback_first_start DESC LIMIT 21 OFFSET ?`,
      community.id,
      offset
    );
    return json({events: rows.slice(0, 20), more: rows.length > 20, devRun: isDevelopment(env) && Boolean(actor.manager)});
  }
  let topicKey = '';
  if (topic) {
    try {
      topicKey = decodeURIComponent(match![1]);
    } catch {
      fail(400, 'Discussion invalide.');
    }
  }
  const event = topic ? await resolveFeedbackTopic(env, community, topicKey) : await eventById(env, match![1], community),
    at = Date.now(),
    user = actor.user!.id,
    admin = can(actor, 'admin');
  // The table namespace is selected by the server, never a request parameter.
  if (topic) {
    const db = env.DB;
    env = Object.create(env);
    Object.defineProperty(env, 'DB', {
      value: {
        prepare: (sql: string) => db.prepare(sql.replaceAll('event_feedback_', 'topic_feedback_')),
        batch: (statements: Statement[]) => db.batch(statements)
      }
    });
  }
  const args = [event.id, community.id],
    scope = {eventId: event.id, communityId: community.id};
  const session = await first(env, 'SELECT * FROM event_feedback_sessions WHERE event_id=? AND community_id=?', ...args);
  const timing = timingOf(event, community, session);
  const active = !!timing;
  const discussing = active && session?.archived_count == null && at < timing.discussionEndsAt;
  const canVote = discussing && at >= timing.opensAt && at < timing.ratingEndsAt,
    canReply = discussing && at < timing.replyEndsAt;
  const [part, encodedKey, action] = match!.slice(2);
  let key = encodedKey;
  if (encodedKey) {
    try {
      key = decodeURIComponent(encodedKey);
    } catch {
      fail(400, 'Identifiant de commentaire invalide.');
    }
  }
  if (!part && method === 'GET') {
    if (!active) return json({available: false});
    const own = discussing
      ? await first(
          env,
          'SELECT rating,public FROM event_feedback_ratings WHERE event_id=? AND community_id=? AND user_id=?',
          ...args,
          user
        )
      : null;
    const summary =
      session?.archived_count != null
        ? {count: session.archived_count, average: session.archived_count ? session.archived_sum / session.archived_count : null}
        : await first(env, statsSQL, ...args);
    const comments = discussing ? Number((await first(env, messageCountSQL, ...args))?.n || 0) : 0;
    return json({
      available: true,
      ...(topic ? {name: event.name, ratingStatus: canVote ? 'open' : at < timing.opensAt ? 'pending' : 'closed'} : {}),
      canVote,
      own,
      canDelete: !!own,
      canReadThreads: discussing,
      archived: !discussing,
      canReply,
      canReact: canReply,
      replyClosed: !canReply,
      replyEndsAt: timing.replyEndsAt,
      discussionEndsAt: timing.discussionEndsAt,
      comments,
      ...stats(summary)
    });
  }
  if (!discussing) fail(403, 'La discussion est clôturée.');
  if (!part && method === 'PUT') {
    if (!canVote) fail(403, 'Les votes sont clos.');
    const input = await body(request, 8192);
    if (input.public !== true) fail(400, 'Confirme la publication de ta note.');
    await rateLimit(request, env, 'event-feedback-rating', 30);
    await ensureSession(env, event, community, timing);
    await saveFeedbackRating(env, scope, user, input, at);
    if (!topic)
      await stmt(
        env,
        "DELETE FROM notifications WHERE event_id=? AND community_id=? AND user_id=? AND kind='event_review'",
        ...args,
        user
      ).run();
    return json({ok: true});
  }
  if (!part && method === 'DELETE') {
    await env.DB.batch([
      stmt(env, 'DELETE FROM event_feedback_ratings WHERE event_id=? AND community_id=? AND user_id=?', ...args, user),
      ...(!topic
        ? [
            stmt(env, 'DELETE FROM event_reviews WHERE event_id=? AND community_id=? AND user_id=?', ...args, user),
            stmt(env, 'DELETE FROM event_stream_reviews WHERE event_id=? AND community_id=? AND user_id=?', ...args, user)
          ]
        : [])
    ]);
    return json({ok: true});
  }
  if (part === 'threads' && !key && method === 'GET')
    return json(await messagePage(env, args, actor, admin, null, offsetOf(request), topic));
  if (part !== 'messages') fail(405, 'Action indisponible.');
  if (!key && method === 'POST') {
    if (!canReply) fail(403, 'Les commentaires sont clos.');
    const input = await body(request, 8192);
    await rateLimit(request, env, 'event-feedback-message', 30);
    await ensureSession(env, event, community, timing);
    const messageId = await addFeedbackMessage(env, scope, {id: id(), userId: user, input}, at);
    return json({ok: true, id: messageId});
  }
  if (!key) fail(405, 'Action indisponible.');
  // Anonymous legacy messages stay invisible on every public route. Only a scoped admin
  // may remove one directly, using the key from the administration list.
  const moderatePrivate = admin && method === 'DELETE' && !action;
  const message = await first(
    env,
    'SELECT * FROM event_feedback_messages WHERE event_id=? AND community_id=? AND id=? AND (public=1 OR ?=1)',
    ...args,
    key,
    moderatePrivate ? 1 : 0
  );
  if (!message) fail(404, 'Commentaire introuvable.');
  if (action === 'replies') {
    if (method === 'GET') {
      if (message.parent_id) return json({replies: [], more: false});
      const page = await messagePage(env, args, actor, admin, key, offsetOf(request), topic);
      return json({replies: page.reviews, more: page.more});
    }
    if (message.parent_id) fail(400, 'Tu ne peux répondre qu’à un commentaire principal.');
    if (method !== 'POST' || !canReply || message.deleted_at) fail(403, 'Les réponses sont closes.');
    const input = await body(request, 8192);
    await rateLimit(request, env, 'event-feedback-message', 30);
    const replyId = await addFeedbackMessage(env, scope, {id: id(), userId: user, parentId: key, input}, at);
    if (!topic && message.user_id && message.user_id !== user && !String(message.user_id).startsWith('system:')) {
      const by = (await communityName(env, user, community.id)) || actor.user.name || 'Membre';
      const data = JSON.stringify({eventName: event.name, game: simForEvent(event) === 'iracing' ? 'iracing' : 'lmu', by});
      try {
        await stmt(
          env,
          "INSERT INTO notifications(id,user_id,community_id,official,kind,event_id,data,created_at) VALUES(?,?,?,0,'event_review_reply',?,?,?)",
          id(),
          message.user_id,
          community.id,
          event.id,
          data,
          Math.floor(at / 1000)
        ).run();
      } catch (error) {
        console.error('Feedback reply notification failed', error instanceof Error ? error.message : 'unknown');
      }
    }
    return json({ok: true, id: replyId});
  }
  if (action === 'heart') {
    if (message.deleted_at) fail(404, 'Commentaire introuvable.');
    if (method === 'GET') {
      const rows = await all(
        env,
        `SELECT COALESCE(NULLIF(m.nickname,''),u.name,'Membre') AS author FROM event_feedback_hearts h JOIN users u ON u.id=h.user_id
    LEFT JOIN memberships m ON m.user_id=u.id AND m.community_id=h.community_id AND m.status='member'
    WHERE h.event_id=? AND h.community_id=? AND h.message_id=? ORDER BY author,h.user_id LIMIT 21 OFFSET ?`,
        ...args,
        key,
        offsetOf(request)
      );
      return json({authors: rows.slice(0, 20).map((r: Row) => r.author), more: rows.length > 20});
    }
    if (!['PUT', 'DELETE'].includes(method) || (method === 'PUT' && !canReply)) fail(403, 'Les réactions sont closes.');
    await rateLimit(request, env, 'event-feedback-heart', 60);
    if (method === 'PUT')
      await stmt(
        env,
        'INSERT OR IGNORE INTO event_feedback_hearts(event_id,community_id,message_id,user_id) VALUES(?,?,?,?)',
        ...args,
        key,
        user
      ).run();
    else {
      const legacy = topic
        ? []
        : key.startsWith('course:')
          ? [
              stmt(
                env,
                'DELETE FROM event_review_hearts WHERE user_id=? AND review_key IN (SELECT review_key FROM event_reviews WHERE event_id=? AND community_id=? AND review_key=?)',
                user,
                ...args,
                key.slice(7)
              )
            ]
          : key.startsWith('reply:')
            ? [
                stmt(
                  env,
                  'DELETE FROM event_review_reply_hearts WHERE user_id=? AND reply_id IN (SELECT p.id FROM event_review_replies p JOIN event_reviews r ON r.review_key=p.review_key WHERE r.event_id=? AND r.community_id=? AND p.id=?)',
                  user,
                  ...args,
                  key.slice(6)
                )
              ]
            : [];
      await env.DB.batch([
        stmt(
          env,
          'DELETE FROM event_feedback_hearts WHERE event_id=? AND community_id=? AND message_id=? AND user_id=?',
          ...args,
          key,
          user
        ),
        ...legacy
      ]);
    }
    const result = await first(
      env,
      'SELECT COUNT(*) AS count,COALESCE(MAX(user_id=?),0) AS hearted FROM event_feedback_hearts WHERE event_id=? AND community_id=? AND message_id=?',
      user,
      ...args,
      key
    );
    return json({heartCount: Number(result!.count), hearted: !!result!.hearted});
  }
  if (action) fail(405, 'Action indisponible.');
  if (method === 'PUT') {
    if (message.user_id !== user || !canReply || message.deleted_at) fail(403, 'Modification indisponible.');
    const comment = feedbackText(await body(request, 8192));
    await rateLimit(request, env, 'event-feedback-message', 30);
    await env.DB.batch([
      stmt(
        env,
        'UPDATE event_feedback_messages SET comment=?,updated_at=? WHERE event_id=? AND community_id=? AND id=?',
        comment,
        at,
        ...args,
        key
      ),
      ...(topic ? [] : legacyMessageEdit(env, args, key, comment, at))
    ]);
    return json({ok: true});
  }
  if (method === 'DELETE') {
    if (message.user_id !== user && !admin) fail(403, 'Action réservée à l’auteur ou à un administrateur.');
    await env.DB.batch([
      stmt(
        env,
        "UPDATE event_feedback_messages SET comment='',author_name=NULL,user_id=NULL,deleted_at=?,updated_at=? WHERE event_id=? AND community_id=? AND id=?",
        at,
        at,
        ...args,
        key
      ),
      stmt(env, 'DELETE FROM event_feedback_hearts WHERE event_id=? AND community_id=? AND message_id=?', ...args, key),
      ...(topic ? [] : legacyMessageDelete(env, args, key))
    ]);
    return json({ok: true});
  }
  fail(405, 'Action indisponible.');
}
