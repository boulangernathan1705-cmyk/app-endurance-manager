// Notifications on the site (migration 0043): the bell next to the account tells a player what happens on the races
// he is entered in. Only players with a Discord account are told, never the one who did the action, and a
// notification never stops the action itself (an error is only written to the logs).
import type {Actor, Community, Env, Row} from './types.ts';
import {id, now, fail, json} from './core.ts';
import {membershipsPermissions} from './access.ts';
import {communityUrl} from './community.ts';

const KEEP_DAYS = 30;
const LIST_SIZE = 30;
const MAX_RECIPIENTS = 200;
export const NOTIFICATION_KINDS = [
  'entry',
  'entered_by',
  'crew_join',
  'crew_added',
  'crew_leave',
  'crew_removed',
  'crew_deleted',
  'crew_start',
  'crew_car',
  'withdrawn',
  'removed_by',
  'race_changed',
  'choose_departure',
  'race_deleted',
  'race_reminder',
  'planning_unpublished',
  'event_review',
  'event_review_reply',
  'crew_request',
  'crew_request_accepted',
  'crew_request_refused',
  'discord_error',
  'race_official',
  'official_lookalike',
  'community_ready',
  'roles_changed'
];

const all = async (env: Env, sql: string, ...params: unknown[]) =>
  ((
    await env.DB.prepare(sql)
      .bind(...params)
      .all()
  ).results as any[]) || [];
const game = (event: Row) => (String(event?.circuit || '').startsWith('iracing-') ? 'iracing' : 'lmu');

// The pilots entered on a start, in one community (the others never see who enters there).
export function departurePilots(env: Env, eventId: string, departureId: string, communityId: string): Promise<Recipient[]> {
  return all(
    env,
    `SELECT DISTINCT p.user_id, r.community_id FROM registrations r JOIN participants p ON p.id=r.participant_id
    WHERE r.event_id=? AND r.departure_id=? AND r.community_id=? AND p.user_id IS NOT NULL AND r.status!='unavailable'`,
    eventId,
    departureId,
    communityId
  );
}
// Every pilot entered in a race, each with the community of his entry.
export function eventPilots(env: Env, eventId: string) {
  return all(
    env,
    `SELECT DISTINCT p.user_id, r.community_id FROM registrations r JOIN participants p ON p.id=r.participant_id
    WHERE r.event_id=? AND p.user_id IS NOT NULL`,
    eventId
  );
}
// The pilots of a crew, and its manager.
export function crewPilots(env: Env, crewId: string) {
  return all(
    env,
    `SELECT p.user_id, c.community_id FROM crew_members cm JOIN crews c ON c.id=cm.crew_id
      JOIN registrations r ON r.id=cm.registration_id JOIN participants p ON p.id=r.participant_id
      WHERE cm.crew_id=? AND p.user_id IS NOT NULL
    UNION SELECT owner_user_id, community_id FROM crews WHERE id=? AND owner_user_id IS NOT NULL`,
    crewId,
    crewId
  );
}

// data: what the message shows (names, car…); departure: the start concerned; skip: players not told.
interface NoticeData {
  departure?: Row | null;
  skip?: unknown[];
  [shown: string]: unknown;
}
export type Recipient = {user_id: string; community_id: string} | Row;
export const notificationPayload = (event: Row, {departure = null, ...data}: NoticeData = {}): string =>
  JSON.stringify({
    eventName: event.name,
    game: game(event),
    ...(departure ? {startsAt: departure.startsAt, tbd: Boolean(departure.tbd)} : {}),
    ...data
  });

// `recipients`: [{user_id, community_id}]; `skip`: players not told (the one who did it, the pilot concerned…).
// `data`: what the message shows (names of the pilot, the crew, the one who did it), with the race and its start.
export async function notify(
  env: Env,
  recipients: Recipient[],
  kind: string,
  event: Row,
  {departure = null, skip = [], ...data}: NoticeData = {}
): Promise<number> {
  try {
    const left = new Set(skip.filter(Boolean)),
      seen = new Set(),
      rows = [];
    for (const item of recipients) {
      const user = item?.user_id;
      if (!user || left.has(user) || seen.has(user) || String(user).startsWith('system:')) continue;
      seen.add(user);
      rows.push(item);
      if (rows.length >= MAX_RECIPIENTS) break;
    }
    if (!rows.length) return 0;
    const payload = notificationPayload(event, {departure, ...data});
    const official = event.community_id === 'official' ? 1 : 0,
      time = now();
    const statements = rows.map(row =>
      env.DB.prepare(
        'INSERT INTO notifications(id,user_id,community_id,official,kind,event_id,data,created_at) VALUES(?,?,?,?,?,?,?,?)'
      ).bind(id(), row.user_id, row.community_id, official, kind, event.id, payload, time)
    );
    for (let start = 0; start < statements.length; start += 50) await env.DB.batch(statements.slice(start, start + 50));
    return rows.length;
  } catch (error) {
    console.error('Notification failed', kind, error instanceof Error ? error.message.slice(0, 80) : 'unknown');
    return 0;
  }
}

// One bell for the pilot, whatever the address: the notifications of every community where he has « Accès » (and
// of the official races). Those of another community link to its address and carry its short name.
// « official_lookalike » goes to the platform managers only, about any community (« Rendre officielle »);
// « community_ready » to whoever asked for a space, member of nothing yet.
const VISIBLE =
  "user_id=? AND (community_id IN (SELECT value FROM json_each(?)) OR official=1 OR kind IN ('official_lookalike','community_ready')) AND (kind NOT IN ('event_review','event_review_reply') OR EXISTS(SELECT 1 FROM communities c WHERE c.id=notifications.community_id AND json_extract(c.modules,'$.eventReviews')=1))";

async function pilotSites(env: Env, actor: Actor, community: Community) {
  const sites = new Map<string, {url: string; shortName: string} | null>([[community.id, null]]);
  for (const [communityId, {community: item}] of await membershipsPermissions(env, actor.user!.id, {manager: actor.manager})) {
    if (communityId !== community.id) sites.set(communityId, {url: communityUrl(env, item), shortName: item.shortName || item.name});
  }
  return sites;
}

export async function notificationsApi(path: string, method: string, env: Env, actor: Actor, community: Community) {
  if (path !== '/api/notifications' && path !== '/api/notifications/read') return null;
  if (!actor.user) fail(401, 'Connecte-toi avec Discord pour voir tes notifications.');
  const sites = await pilotSites(env, actor, community),
    ids = JSON.stringify([...sites.keys()]);
  if (path === '/api/notifications' && method === 'GET') {
    const rows = await all(
      env,
      `SELECT id, community_id, official, kind, event_id, data, created_at, read_at FROM notifications WHERE ${VISIBLE} ORDER BY created_at DESC, rowid DESC LIMIT ${LIST_SIZE}`,
      actor.user.id,
      ids
    );
    const items = rows.map(row => {
      let data = {};
      try {
        data = JSON.parse(row.data || '{}');
      } catch {}
      const site = row.official ? null : sites.get(row.community_id);
      return {
        id: row.id,
        kind: row.kind,
        eventId: row.event_id,
        createdAt: row.created_at,
        read: row.read_at != null,
        ...data,
        ...(site ? {site} : {})
      };
    });
    // A non-full page is the complete visible list. Only a full page may hide older unread items.
    const unread =
      rows.length < LIST_SIZE
        ? rows.filter(row => row.read_at == null).length
        : (
            await env.DB.prepare(`SELECT COUNT(*) AS n FROM notifications WHERE ${VISIBLE} AND read_at IS NULL`)
              .bind(actor.user.id, ids)
              .first()
          )?.n || 0;
    return json({unread: Number(unread), notifications: items});
  }
  if (path === '/api/notifications/read' && method === 'POST') {
    // Opening the bell: everything shown is read.
    await env.DB.prepare(`UPDATE notifications SET read_at=? WHERE ${VISIBLE} AND read_at IS NULL`).bind(now(), actor.user.id, ids).run();
    return json({ok: true});
  }
  fail(404, 'Action introuvable.');
}

// Notifications and per-pilot bell reminder marks older than 30 days go (scheduled task).
export async function purgeNotifications(env: Env) {
  await env.DB.prepare('DELETE FROM notifications WHERE id IN (SELECT id FROM notifications WHERE created_at<? LIMIT 500)')
    .bind(now() - KEEP_DAYS * 86400)
    .run();
  await env.DB.prepare('DELETE FROM race_bell_reminders WHERE rowid IN (SELECT rowid FROM race_bell_reminders WHERE sent_at<? LIMIT 500)')
    .bind(Date.now() - KEEP_DAYS * 86400_000)
    .run();
}
