// The bell outside the site (Nathan 2026-12-24): what the bell says also reaches the pilot by a private message of the bot on
// Discord, or by a notification of his phone or computer. Each is switched on by the pilot, under the bell, and says so at
// once: a refusal is known right then. A message already read on the site is not sent, nor are the sign-ups of the other
// pilots (8 notifications in 10): they stay in the bell.
import type {Env, Row} from './types.ts';
import {HttpError, fail, id, json, now, origin, readLimitedText} from './core.ts';
import {membershipsPermissions} from './access.ts';
import {communityUrl} from './community.ts';
import {isDevelopment} from './dev-environment.ts';
import {botToken, discordFetch} from './discord-api.ts';
import {noticeLink, noticeStart, noticeText, type Notice} from '../shared/notification-text.ts';
import {fromBase64Url, makePushKeys, pushAddress, sendPush, type PushKeys} from './web-push.ts';

// Messages sent per minute, all pilots together, and how long a message is still worth sending.
const PER_RUN = 15;
const FRESH = 3600;
const MAX_DEVICES = 6;
const CLOSED_DMS = 50007;

async function siteKeys(env: Env): Promise<PushKeys> {
  const read = () => env.DB.prepare('SELECT public_key,private_key FROM alert_key WHERE id=1').first();
  let row = await read();
  if (!row) {
    const made = await makePushKeys();
    await env.DB.prepare('INSERT OR IGNORE INTO alert_key(id,public_key,private_key,created_at) VALUES(1,?,?,?)')
      .bind(made.publicKey, made.privateKey, now())
      .run();
    row = await read();
  }
  return {publicKey: row!.public_key, privateKey: row!.private_key};
}

const escaped = (text: string) => text.replace(/[\\`*_~|<>[\]]/g, '\\$&');
const discordCard = (title: string, text: string, url: string) => ({
  embeds: [{title: escaped(title).slice(0, 256), description: escaped(text).slice(0, 2000), ...(url ? {url} : {})}],
  allowed_mentions: {parse: []}
});
// `site`: its community. A phone leaves the installed app for any other address, so sw.ts opens the page at the app's own.
const pushText = (title: string, body: string, url: string, tag: string, site = '') =>
  JSON.stringify({title: title.slice(0, 120), body: body.slice(0, 400), url, tag, site});

export async function hasAlertChannel(env: Env, userId: string): Promise<boolean> {
  return Boolean(
    await env.DB.prepare('SELECT 1 FROM alert_channels WHERE user_id=? AND site=? LIMIT 1')
      .bind(userId, origin(env))
      .first()
      .catch(() => null)
  );
}

export async function alertsApi(path: string, method: string, request: Request, env: Env, userId?: string): Promise<Response | null> {
  if (path === '/api/me/alerts/dismiss' && method === 'POST') {
    if (!userId) fail(401, 'Connecte-toi avec Discord.');
    await env.DB.prepare('UPDATE users SET alerts_prompt_dismissed=1 WHERE id=?').bind(userId).run();
    return json({ok: true});
  }
  if (path !== '/api/me/alerts' || !['GET', 'POST', 'DELETE'].includes(method)) return null;
  if (!userId) fail(401, 'Connecte-toi avec Discord.');
  if (method === 'GET') {
    const [rows, keys] = await Promise.all([
      env.DB.prepare('SELECT kind,address FROM alert_channels WHERE user_id=? AND site=?').bind(userId, origin(env)).all(),
      siteKeys(env)
    ]);
    const channels = rows.results || [];
    return json({
      discord: channels.some(row => row.kind === 'discord'),
      devices: channels.filter(row => row.kind === 'push').map(row => row.address),
      key: keys.publicKey
    });
  }
  let body: Row = {};
  try {
    const parsed = JSON.parse(await readLimitedText(request, 8192));
    if (parsed && !Array.isArray(parsed) && typeof parsed === 'object') body = parsed;
  } catch (error) {
    if (error instanceof HttpError && error.status === 413) throw error;
  }
  if (!['discord', 'push'].includes(body?.kind)) fail(400, 'Notification inconnue.');
  if (method === 'DELETE') {
    await (
      body.kind === 'discord'
        ? env.DB.prepare("DELETE FROM alert_channels WHERE user_id=? AND kind='discord'").bind(userId)
        : env.DB.prepare("DELETE FROM alert_channels WHERE user_id=? AND kind='push' AND address=?").bind(
            userId,
            String(body.address || '')
          )
    ).run();
    return json({ok: true});
  }
  if (body.kind === 'discord') await switchOnDiscord(env, userId);
  else await switchOnDevice(env, userId, body);
  return json({ok: true});
}

const HELLO = 'C’est allumé. Tu recevras ici les messages de la cloche, sauf les inscriptions des autres pilotes.';
async function switchOnDiscord(env: Env, userId: string) {
  if (isDevelopment(env)) fail(503, 'Le site d’essai n’écrit pas sur Discord.');
  if (!botToken(env)) fail(503, 'Le bot Discord n’est pas disponible.');
  const known = await env.DB.prepare("SELECT 1 FROM alert_channels WHERE user_id=? AND kind='discord'").bind(userId).first();
  if (known) return;
  const opened = await discordFetch(env, 'POST', '/users/@me/channels', {recipient_id: userId});
  const channel = String(opened.data?.id || '');
  const hello = /^\d{15,22}$/.test(channel)
    ? await discordFetch(env, 'POST', `/channels/${channel}/messages`, discordCard('Endurance Manager', HELLO, origin(env)))
    : opened;
  if (!hello.ok)
    fail(
      hello.code === CLOSED_DMS ? 409 : 503,
      hello.code === CLOSED_DMS
        ? 'Discord refuse : autorise les messages privés dans les paramètres de ton serveur, puis réessaie.'
        : 'Discord ne répond pas. Réessaie dans un instant.'
    );
  await env.DB.prepare("INSERT OR IGNORE INTO alert_channels(id,user_id,kind,address,site,created_at) VALUES(?,?,'discord',?,?,?)")
    .bind(id(), userId, channel, origin(env), now())
    .run();
}

const bytesIn = (value: unknown) => {
  try {
    return /^[\w-]{1,200}$/.test(String(value)) ? fromBase64Url(String(value)).length : 0;
  } catch {
    return 0;
  }
};
async function switchOnDevice(env: Env, userId: string, body: Row) {
  const {address, p256dh, auth} = body;
  if (!pushAddress(address) || bytesIn(p256dh) !== 65 || bytesIn(auth) !== 16) fail(400, 'Ce navigateur ne peut pas être prévenu.');
  const status = await sendPush(
    {address, p256dh, auth},
    pushText('Endurance Manager', HELLO, origin(env), 'hello'),
    await siteKeys(env),
    origin(env),
    now()
  ).catch(() => 0);
  if (status < 200 || status > 299) fail(503, 'La notification n’est pas passée. Réessaie dans un instant.');
  // One device, one pilot: the last one who switched it on.
  await env.DB.prepare(
    `INSERT INTO alert_channels(id,user_id,kind,address,p256dh,auth,site,created_at) VALUES(?,?,'push',?,?,?,?,?)
    ON CONFLICT(address) DO UPDATE SET user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth,site=excluded.site,created_at=excluded.created_at`
  )
    .bind(id(), userId, address, p256dh, auth, origin(env), now())
    .run();
  await env.DB.prepare(
    `DELETE FROM alert_channels WHERE user_id=?1 AND kind='push' AND id NOT IN
      (SELECT id FROM alert_channels WHERE user_id=?1 AND kind='push' ORDER BY created_at DESC,rowid DESC LIMIT ${MAX_DEVICES})`
  )
    .bind(userId)
    .run();
}

// Every minute: what the bell received since the switch was turned on and that nobody read yet.
export async function sendAlerts(env: Env, at = now()): Promise<number> {
  // Taken before being sent, in one statement: two runs at once never say it twice.
  const taken =
    (
      await env.DB.prepare(
        `INSERT OR IGNORE INTO alert_sent(notification_id,channel_id,sent_at)
      SELECT n.id,a.id,?1 FROM alert_channels a JOIN notifications n ON n.user_id=a.user_id AND n.created_at>=MAX(a.created_at,?1-${FRESH})
      WHERE a.site=?2 AND n.read_at IS NULL AND n.kind!='entry' AND COALESCE(json_extract(n.data,'$.readyAt'),0)<=?1 ${isDevelopment(env) ? "AND a.kind='push'" : ''}
        AND NOT EXISTS(SELECT 1 FROM alert_sent s WHERE s.notification_id=n.id AND s.channel_id=a.id)
      ORDER BY n.created_at,n.rowid LIMIT ${PER_RUN} RETURNING notification_id,channel_id`
      )
        .bind(at, origin(env))
        .all()
    ).results || [];
  if (!taken.length) return 0;
  const rows =
    (
      await env.DB.prepare(
        `SELECT n.id,n.user_id,n.community_id,n.official,n.kind,n.event_id,n.data,a.id AS channel_id,a.kind AS channel,a.address,a.p256dh,a.auth
      FROM json_each(?) t JOIN notifications n ON n.id=json_extract(t.value,'$.notification_id')
        JOIN alert_channels a ON a.id=json_extract(t.value,'$.channel_id') ORDER BY n.created_at,n.rowid`
      )
        .bind(JSON.stringify(taken))
        .all()
    ).results || [];
  const keys = rows.some(row => row.channel === 'push') ? await siteKeys(env) : null;
  const members = new Map<string, Awaited<ReturnType<typeof membershipsPermissions>>>();
  const gone = new Set<string>();
  let sent = 0;
  for (const row of rows) {
    if (gone.has(row.channel_id)) continue;
    if (!members.has(row.user_id)) members.set(row.user_id, await membershipsPermissions(env, row.user_id));
    const community = members.get(row.user_id)!.get(row.community_id)?.community;
    // The same rule as the bell: nothing about a community the pilot has left.
    if (!community && !['official_lookalike', 'community_ready'].includes(row.kind)) continue;
    const url = community ? communityUrl(env, community) : origin(env);
    const notice: Notice = {...JSON.parse(row.data || '{}'), kind: row.kind, eventId: row.event_id};
    const link = noticeLink(notice),
      target = link ? new URL(link, url).href : url;
    const title = [notice.eventName, noticeStart(notice)].filter(Boolean).join(' · ') || 'Endurance Manager',
      text = noticeText(notice);
    const answer = await (
      row.channel === 'discord'
        ? discordFetch(env, 'POST', `/channels/${row.address}/messages`, discordCard(title, text, target))
        : sendPush(
            {address: row.address, p256dh: row.p256dh, auth: row.auth},
            // A link to Discord stays as it is.
            pushText(title, text, target, row.id, community && new URL(target).origin === url ? community.slug : ''),
            keys!,
            origin(env),
            at
          ).then(status => ({status, code: 0}))
    ).catch(() => ({status: 0, code: 0}));
    if (answer.status >= 200 && answer.status < 300) sent++;
    else if (row.channel === 'discord' ? answer.code === CLOSED_DMS || answer.status === 404 : [404, 410].includes(answer.status)) {
      // The pilot closed his private messages, or this device forgot the site: the switch goes back off.
      gone.add(row.channel_id);
      await env.DB.prepare('DELETE FROM alert_channels WHERE id=?').bind(row.channel_id).run();
    } else if (!answer.status || answer.status === 429 || answer.status >= 500) {
      // A passing failure: tried again at the next minute, as long as the message is fresh.
      await env.DB.prepare('DELETE FROM alert_sent WHERE notification_id=? AND channel_id=?').bind(row.id, row.channel_id).run();
    } else console.error('Alert refused', row.channel, answer.status, answer.code);
  }
  return sent;
}

export const purgeAlerts = (env: Env) =>
  env.DB.prepare('DELETE FROM alert_sent WHERE sent_at<?')
    .bind(now() - 86400)
    .run();
