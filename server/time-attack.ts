import type {Actor, Community, Database, Env, Row} from './types.ts';
import {publicIdentity} from './discord-display-identity.ts';
import {body, fail, json, communityName} from './core.ts';
import {requirePermission} from './access.ts';
import {soloRacesEnabled} from './community.ts';
import {isDevelopment} from './dev-environment.ts';
import {EVENT_SIMS, tdzOnly} from '../shared/catalog.ts';
import {parisMonth, validStart} from '../shared/season.ts';
import {TIME_ATTACK_CATEGORIES} from '../shared/time-attack.ts';
import {discordRequest} from './recap-discord.ts';

const sims = new Set([...EVENT_SIMS.map(s => s.id), 'ac', 'acc', 'other']);
export const timeAttackAvailable = (env: Env, community: Community) =>
  soloRacesEnabled(env, community) && tdzOnly(community, isDevelopment(env));
const manages = (actor: Actor): boolean => actor.permissions?.has('time_attack') || actor.permissions?.has('admin') || false;
const columns =
  'month,sim,car,circuit,layout,dlc,description,conditions,announcement,version,sport_version,world_record_ms,world_record_tdz_driver,categories,json_array_length(photos) AS photo_count';
const assetUrl = (row: Row, index: number) =>
  '/api/time-attack/photo?month=' +
  encodeURIComponent(row.month) +
  '&sim=' +
  encodeURIComponent(row.sim) +
  '&index=' +
  index +
  '&v=' +
  row.version;
const combo = (row: Row | null, manager = false) => {
  if (!row) return null;
  const photos = Array.from({length: row.photo_count}, (_, i) => assetUrl(row, i));
  return {
    month: row.month,
    sim: row.sim,
    car: row.car,
    circuit: row.circuit,
    layout: row.layout,
    categories: JSON.parse(row.categories) as string[],
    dlc: Boolean(row.dlc),
    description: row.description,
    conditions: row.conditions,
    ...(manager ? {announcement: row.announcement} : {}),
    version: row.version,
    sportVersion: row.sport_version,
    worldRecordMs: row.world_record_ms ?? null,
    worldRecordTdzDriver: row.world_record_ms ? row.world_record_tdz_driver || '' : '',
    photos,
    photo: photos[0] || ''
  };
};
const monthRows = async (db: Database, cid: string, month: string) =>
  (
    await db
      .prepare('SELECT ' + columns + ' FROM time_attack_challenges WHERE community_id=? AND month=? ORDER BY sim')
      .bind(cid, month)
      .all()
  ).results;
const entry = (r: Row, actor: Actor, own: boolean) => ({
  id: own && r.user_id === actor.user!.id ? 'self' : r.entry_id,
  name: r.name,
  ms: r.ms,
  ...(r.category ? {category: r.category} : {}),
  ...publicIdentity(r),
  ...(own && r.user_id === actor.user!.id && r.last_gain_ms ? {lastGainMs: r.last_gain_ms} : {}),
  ...(manages(actor) && own ? {entryId: r.entry_id} : {})
});
const rows = async (db: Database, cid: string, month: string, sim: string, actor: Actor, own: boolean) =>
  (
    await db
      .prepare(
        "SELECT l.user_id,l.entry_id,l.name,l.category,l.ms,l.last_gain_ms,m.discord_avatar,m.discord_role_color FROM time_attack_laps l LEFT JOIN memberships m ON m.community_id=l.community_id AND m.user_id=l.user_id AND m.status='member' WHERE l.community_id=? AND l.month=? AND l.sim=? ORDER BY l.category,l.ms,l.entry_id"
      )
      .bind(cid, month, sim)
      .all()
  ).results.map((r: Row) => entry(r, actor, own));

async function activeChallenges(
  db: Database,
  cid: string,
  month: string,
  active: Row[],
  actor: Actor,
  manager: boolean,
  pilots: Set<string>,
  participation: Map<string, Row>
) {
  const entriesBySim = new Map<string, Row[]>(active.map((r: Row) => [r.sim, []]));
  if (active.length) {
    // Read only the challenges already selected for this community and month.
    // The rank index has the same community/month/sim/category/ms/entry_id order.
    const placeholders = active.map(() => '?').join(',');
    const {results} = await db
      .prepare(
        "SELECT l.sim,l.user_id,l.entry_id,l.name,l.category,l.ms,l.last_gain_ms,m.discord_avatar,m.discord_role_color FROM time_attack_laps l LEFT JOIN memberships m ON m.community_id=l.community_id AND m.user_id=l.user_id AND m.status='member' WHERE l.community_id=? AND l.month=? AND l.sim IN (" +
          placeholders +
          ') ORDER BY l.sim,l.category,l.ms,l.entry_id'
      )
      .bind(cid, month, ...entriesBySim.keys())
      .all();
    // One ranking per simulator, and per category when the challenge has some.
    const rankings = new Map<string, {ms: number; rank: number; count: number}>();
    for (const r of results) {
      pilots.add(r.user_id);
      const key = r.sim + '|' + r.category,
        previous = rankings.get(key),
        count = (previous?.count || 0) + 1;
      const rank = previous?.ms === r.ms ? previous!.rank : count;
      rankings.set(key, {ms: r.ms, rank, count});
      entriesBySim.get(r.sim)!.push(entry(r, actor, true));
      if (!participation.has(r.user_id)) participation.set(r.user_id, {name: r.name, own: r.user_id === actor.user!.id, positions: []});
      participation.get(r.user_id)!.positions.push({sim: r.sim, ...(r.category ? {category: r.category} : {}), rank});
    }
  }
  return active.map((r: Row) => ({...combo(r, manager), entries: entriesBySim.get(r.sim)}));
}
async function data(db: Database, cid: string, actor: Actor, month: string, activeOnly = false) {
  const manager = manages(actor),
    pilots = new Set<string>(),
    participation = new Map<string, Row>();
  const participantList = () => [...participation.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  if (activeOnly) {
    const active = await monthRows(db, cid, month);
    const challenges = await activeChallenges(db, cid, month, active, actor, manager, pilots, participation);
    return {
      month,
      activeOnly: true,
      challenges,
      participation: participantList(),
      summary: {pilots: pilots.size, laps: challenges.reduce((n: number, c: Row) => n + c.entries.length, 0)},
      current: challenges.length ? combo(active[0], manager) : null,
      entries: challenges[0]?.entries || []
    };
  }
  const [active, archives, upcoming, settings, announcements] = await Promise.all([
    monthRows(db, cid, month),
    db
      .prepare('SELECT month,sim,car,circuit,layout FROM time_attack_challenges WHERE community_id=? AND month<? ORDER BY month DESC,sim')
      .bind(cid, month)
      .all(),
    manager
      ? db
          .prepare('SELECT ' + columns + ' FROM time_attack_challenges WHERE community_id=? AND month>? ORDER BY month,sim')
          .bind(cid, month)
          .all()
      : {results: []},
    manager ? db.prepare('SELECT channel_id,enabled FROM time_attack_announcement_settings WHERE community_id=?').bind(cid).first() : null,
    manager
      ? db.prepare('SELECT month,sim,status FROM time_attack_announcement_log WHERE community_id=? AND month=?').bind(cid, month).all()
      : {results: []}
  ]);
  const challenges = await activeChallenges(db, cid, month, active, actor, manager, pilots, participation);
  return {
    month,
    challenges,
    participation: participantList(),
    summary: {pilots: pilots.size, laps: challenges.reduce((n: number, c: Row) => n + c.entries.length, 0)},
    current: challenges.length ? combo(active[0], manager) : null,
    entries: challenges[0]?.entries || [],
    archives: archives.results,
    upcoming: upcoming.results.map((r: Row) => combo(r, manager)),
    ...(manager
      ? {
          announcementSettings: {channelId: settings?.channel_id || '', enabled: Boolean(settings?.enabled)},
          announcementLog: announcements.results
        }
      : {})
  };
}
const text = (value: unknown, max: number, required = false) => {
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim()) || /[\u0000-\u001f]/.test(value.trim()))
    fail(400, 'Champ invalide.');
  return value.trim();
};
function photoValue(value: unknown, max = 400000) {
  if (typeof value !== 'string' || value.length > max || !/^data:image\/(?:webp|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(value))
    fail(400, 'Image invalide.');
  let bytes;
  try {
    bytes = atob(value.slice(value.indexOf(',') + 1));
  } catch {
    fail(400, 'Image invalide.');
  }
  const valid = value.startsWith('data:image/webp;')
    ? bytes.slice(0, 4) === 'RIFF' && bytes.slice(8, 12) === 'WEBP'
    : bytes.charCodeAt(0) === 255 && bytes.charCodeAt(1) === 216 && bytes.charCodeAt(2) === 255;
  if (!valid) fail(400, 'Image invalide.');
  return value;
}
async function resolveSim(db: Database, cid: string, month: string, sim: string | null) {
  if (sim !== null && sim !== undefined) {
    if (!sims.has(sim)) fail(400, 'Simulateur invalide.');
    return sim;
  }
  const {results: found} = await db
    .prepare('SELECT sim FROM time_attack_challenges WHERE community_id=? AND month=? ORDER BY sim LIMIT 2')
    .bind(cid, month)
    .all();
  if (found.length !== 1) fail(409, 'Sélectionne le simulateur du défi.');
  return found[0].sim;
}
export async function timeAttackApi(
  path: string,
  method: string,
  request: Request,
  env: Env,
  actor: Actor,
  community: Community,
  at = Date.now()
) {
  if (
    !['/api/time-attack', '/api/time-attack/lap', '/api/time-attack/combo', '/api/time-attack/photo', '/api/time-attack/settings'].includes(
      path
    )
  )
    return null;
  if (!timeAttackAvailable(env, community)) fail(404, 'Time Attack indisponible.');
  requirePermission(actor, 'access');
  const db = env.DB,
    cid = community.id,
    current = parisMonth(at),
    url = new URL(request.url);
  if (path === '/api/time-attack' && method === 'GET') {
    const month = url.searchParams.get('month');
    if (!month)
      return json(
        await data(db, cid, actor, current, url.searchParams.get('active') === '1' && url.searchParams.get('knownMonth') === current)
      );
    if (!validStart(month) || month >= current) fail(404, 'Archive indisponible.');
    const sim = await resolveSim(db, cid, month, url.searchParams.get('sim'));
    const challenge = combo(
      await db
        .prepare('SELECT ' + columns + ' FROM time_attack_challenges WHERE community_id=? AND month=? AND sim=?')
        .bind(cid, month, sim)
        .first()
    );
    if (!challenge) fail(404, 'Archive indisponible.');
    return json({...challenge, entries: await rows(db, cid, month, sim, actor, false)});
  }
  if (path === '/api/time-attack/settings' && method === 'PUT') {
    if (!manages(actor)) fail(403, 'Gestionnaire Time Attack requis.');
    const input = await body(request),
      channel = String(input.channelId ?? '').trim();
    if (typeof input.enabled !== 'boolean' || (channel && !/^\d{17,20}$/.test(channel)) || (input.enabled && !channel))
      fail(400, 'Identifiant de salon Discord invalide.');
    if (input.enabled && !isDevelopment(env)) {
      if (!community.discordGuildId) fail(400, 'Serveur Discord non relié.');
      const place = await discordRequest(env, 'GET', '/channels/' + channel, null, {left: 1}).catch(() => null);
      if (!place || String(place.guild_id) !== String(community.discordGuildId) || ![0, 5].includes(place.type))
        fail(400, 'Choisis un salon textuel accessible du Discord de cette communauté.');
    }
    await db
      .prepare(
        'INSERT INTO time_attack_announcement_settings(community_id,channel_id,enabled) VALUES(?,?,?) ON CONFLICT(community_id) DO UPDATE SET channel_id=excluded.channel_id,enabled=excluded.enabled'
      )
      .bind(cid, channel, Number(input.enabled))
      .run();
    return json(await data(db, cid, actor, current));
  }
  if (path === '/api/time-attack/photo' && method === 'GET') {
    const month = url.searchParams.get('month'),
      index = url.searchParams.get('index') || '0';
    if (!validStart(month) || (month > current && !manages(actor)) || !/^[0-3]$/.test(index)) fail(404, 'Image indisponible.');
    const sim = await resolveSim(db, cid, month, url.searchParams.get('sim'));
    const row = await db
      .prepare(
        "SELECT json_extract(photos,'$[" + index + "]') AS image FROM time_attack_challenges WHERE community_id=? AND month=? AND sim=?"
      )
      .bind(cid, month, sim)
      .first();
    if (!row?.image) fail(404, 'Image indisponible.');
    const bytes = Uint8Array.from(atob(row.image.slice(row.image.indexOf(',') + 1)), c => c.charCodeAt(0));
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(cid + '|' + row.image));
    const etag = '"' + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('') + '"';
    const headers = {
      'Content-Type': row.image.startsWith('data:image/jpeg;') ? 'image/jpeg' : 'image/webp',
      'Cache-Control': 'private, no-cache',
      Vary: 'Cookie, Authorization',
      ETag: etag,
      'X-Content-Type-Options': 'nosniff'
    };
    if (
      request.headers
        .get('If-None-Match')
        ?.split(',')
        .map(v => v.trim())
        .includes(etag)
    )
      return new Response(null, {status: 304, headers});
    return new Response(bytes, {headers});
  }
  // Moderation is restricted to the active month, community and exact entry.
  if (path === '/api/time-attack/lap' && (method === 'PUT' || method === 'DELETE')) {
    if (!manages(actor)) fail(403, 'Gestionnaire Time Attack requis.');
    const input = await body(request);
    if (
      input.month !== current ||
      !sims.has(input.sim) ||
      typeof input.entryId !== 'string' ||
      input.entryId.length > 128 ||
      !Number.isInteger(input.expectedMs) ||
      !Number.isInteger(input.version) ||
      (method === 'PUT' && (!Number.isInteger(input.ms) || input.ms < 1 || input.ms > 5999999))
    )
      fail(400, 'Chrono invalide.');
    const condition =
      ' WHERE community_id=? AND month=? AND sim=? AND entry_id=? AND ms=? AND EXISTS(SELECT 1 FROM time_attack_challenges c WHERE c.community_id=? AND c.month=? AND c.sim=? AND c.version=?)';
    const args = [cid, current, input.sim, input.entryId, input.expectedMs, cid, current, input.sim, input.version];
    const result =
      method === 'PUT'
        ? await db
            .prepare('UPDATE time_attack_laps SET ms=?,last_gain_ms=NULL' + condition)
            .bind(input.ms, ...args)
            .run()
        : await db
            .prepare('DELETE FROM time_attack_laps' + condition)
            .bind(...args)
            .run();
    if (!result.meta.changes) fail(409, 'Ce chrono ou ce défi a changé. Actualise avant de continuer.');
    return json(await data(db, cid, actor, current));
  }
  if (path === '/api/time-attack/combo' && method === 'DELETE') {
    if (!manages(actor)) fail(403, 'Gestionnaire Time Attack requis.');
    const input = await body(request);
    if (!validStart(input.month) || input.month < current || !sims.has(input.sim) || !Number.isInteger(input.version))
      fail(400, 'Défi invalide.');
    const result = await db
      .prepare(
        'DELETE FROM time_attack_challenges WHERE community_id=? AND month=? AND sim=? AND version=? AND NOT EXISTS(SELECT 1 FROM time_attack_laps l WHERE l.community_id=? AND l.month=? AND l.sim=?)'
      )
      .bind(cid, input.month, input.sim, input.version, cid, input.month, input.sim)
      .run();
    if (!result.meta.changes) fail(409, 'Le défi a changé ou possède déjà des chronos.');
    return json(await data(db, cid, actor, current));
  }
  if (path === '/api/time-attack/combo' && method === 'PUT') {
    if (!manages(actor)) fail(403, 'Gestionnaire Time Attack requis.');
    const input = await body(request, 1720000),
      month = input.month,
      sim = input.sim;
    if (!validStart(month) || month < current || !sims.has(sim) || typeof input.dlc !== 'boolean')
      fail(400, 'Combo invalide ou mois terminé.');
    const car = text(input.car, 100, true),
      circuit = text(input.circuit, 120, true),
      description = text(
        typeof input.description === 'string' ? input.description.replace(/[\r\n\t]+/g, ' ') : (input.description ?? ''),
        400
      );
    const old = await db
      .prepare(
        'SELECT photos,version,conditions,categories,announcement,layout,car,circuit,dlc,world_record_ms,world_record_tdz_driver FROM time_attack_challenges WHERE community_id=? AND month=? AND sim=?'
      )
      .bind(cid, month, sim)
      .first();
    if (input.create === true && old) fail(409, 'Un défi existe déjà pour ce simulateur et ce mois.');
    if (input.version !== undefined && (!old || input.version !== old.version))
      fail(409, 'Le combo a changé. Actualise avant de modifier.');
    const multiline = (v: unknown, max: number) => text(typeof v === 'string' ? v.replace(/[\r\n\t]+/g, ' ') : v, max);
    const layout = input.layout === undefined ? old?.layout || '' : text(input.layout, 120);
    const conditions = input.conditions === undefined ? old?.conditions || '' : multiline(input.conditions, 400);
    const announcement = input.announcement === undefined ? old?.announcement || '' : multiline(input.announcement, 1000);
    const categories: string[] = input.categories === undefined ? (old ? JSON.parse(old.categories) : []) : input.categories;
    if (
      !Array.isArray(categories) ||
      categories.length === 1 ||
      new Set(categories).size !== categories.length ||
      categories.some(name => !TIME_ATTACK_CATEGORIES[sim]?.includes(name))
    )
      fail(400, 'Choisis au moins deux catégories du simulateur.');
    const sameCombo =
      old &&
      old.car === car &&
      old.circuit === circuit &&
      old.layout === layout &&
      Boolean(old.dlc) === input.dlc &&
      old.conditions === conditions &&
      old.categories === JSON.stringify(categories);
    // An older client can edit the description without clearing a reference.
    // If the sporting combo changes without a new reference, discard the old one.
    // Several categories have no single reference time.
    const worldRecordMs = categories.length
      ? null
      : input.worldRecordMs === undefined
        ? sameCombo
          ? old.world_record_ms
          : null
        : input.worldRecordMs;
    if (worldRecordMs !== null && (!Number.isInteger(worldRecordMs) || worldRecordMs < 1 || worldRecordMs > 5999999))
      fail(400, 'World Record invalide.');
    // Attribution is entered by the manager, not inferred from the leaderboard.
    // Never transfer a name implicitly to a different combo or a different record.
    const enteredDriver = input.worldRecordTdzDriver === undefined ? undefined : text(input.worldRecordTdzDriver, 80);
    const worldRecordTdzDriver =
      worldRecordMs === null
        ? ''
        : (enteredDriver ?? (sameCombo && old.world_record_ms === worldRecordMs ? old.world_record_tdz_driver : ''));
    const existing = old ? JSON.parse(old.photos) : [];
    let photos = existing;
    if (input.photos !== undefined) {
      if (!Array.isArray(input.photos) || input.photos.length > 4) fail(400, 'Quatre images maximum.');
      photos = input.photos.map(p => (Number.isInteger(p) && p >= 0 && p < existing.length ? existing[p] : photoValue(p)));
    } else if (input.photo !== undefined && input.photo !== null) {
      photos = input.photo === '' ? [] : [photoValue(input.photo)];
    }
    // Optimistic version condition prevents stale gallery indices and simultaneous edits.
    const result = await db
      .prepare(
        `INSERT INTO time_attack_challenges(community_id,month,sim,car,circuit,layout,dlc,description,photos,categories,conditions,announcement,world_record_ms,world_record_tdz_driver)
   VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
   ON CONFLICT(community_id,month,sim) DO UPDATE SET car=excluded.car,circuit=excluded.circuit,layout=excluded.layout,dlc=excluded.dlc,
   description=excluded.description,photos=excluded.photos,categories=excluded.categories,conditions=excluded.conditions,announcement=excluded.announcement,world_record_ms=excluded.world_record_ms,world_record_tdz_driver=excluded.world_record_tdz_driver,version=time_attack_challenges.version+1,
   sport_version=CASE WHEN time_attack_challenges.car=excluded.car AND time_attack_challenges.circuit=excluded.circuit AND time_attack_challenges.layout=excluded.layout AND time_attack_challenges.dlc=excluded.dlc AND time_attack_challenges.conditions=excluded.conditions AND time_attack_challenges.categories=excluded.categories THEN time_attack_challenges.sport_version ELSE time_attack_challenges.sport_version+1 END
   WHERE time_attack_challenges.version=? AND
   ((time_attack_challenges.car=excluded.car AND time_attack_challenges.circuit=excluded.circuit AND time_attack_challenges.layout=excluded.layout AND time_attack_challenges.dlc=excluded.dlc AND time_attack_challenges.conditions=excluded.conditions AND time_attack_challenges.categories=excluded.categories)
   OR NOT EXISTS(SELECT 1 FROM time_attack_laps l WHERE l.community_id=excluded.community_id AND l.month=excluded.month AND l.sim=excluded.sim))`
      )
      .bind(
        cid,
        month,
        sim,
        car,
        circuit,
        layout,
        Number(input.dlc),
        description,
        JSON.stringify(photos),
        JSON.stringify(categories),
        conditions,
        announcement,
        worldRecordMs,
        worldRecordTdzDriver,
        old?.version ?? 0
      )
      .run();
    if (!result.meta.changes) fail(409, 'Le combo a changé ou ne peut plus être modifié après le premier chrono.');
    return json(await data(db, cid, actor, current));
  }
  if (path === '/api/time-attack/lap' && method === 'POST') {
    const input = await body(request);
    if (
      input.month !== current ||
      !Number.isInteger(input.ms) ||
      input.ms < 1 ||
      input.ms > 5999999 ||
      !Number.isInteger(input.sportVersion ?? input.version)
    )
      fail(400, 'Chrono ou mois invalide.');
    const sim = await resolveSim(db, cid, current, input.sim),
      category = input.category === undefined ? '' : text(input.category, 40);
    const name = (await communityName(env, actor.user!.id, cid)) || actor.user!.name || 'Pilote';
    const result = await db
      .prepare(
        `INSERT INTO time_attack_laps(community_id,month,sim,user_id,category,entry_id,name,ms)
   SELECT community_id,month,sim,?,?,?,?,? FROM time_attack_challenges WHERE community_id=? AND month=? AND sim=? AND ${input.sportVersion === undefined ? 'version' : 'sport_version'}=?
   AND CASE WHEN json_array_length(categories)=0 THEN ?='' ELSE EXISTS(SELECT 1 FROM json_each(categories) WHERE value=?) END
   ON CONFLICT(community_id,month,sim,user_id,category) DO UPDATE SET last_gain_ms=CASE WHEN excluded.ms<time_attack_laps.ms THEN time_attack_laps.ms-excluded.ms ELSE time_attack_laps.last_gain_ms END,ms=MIN(time_attack_laps.ms,excluded.ms),name=excluded.name`
      )
      .bind(
        actor.user!.id,
        category,
        crypto.randomUUID(),
        name,
        input.ms,
        cid,
        current,
        sim,
        input.sportVersion ?? input.version,
        category,
        category
      )
      .run();
    if (!result.meta.changes) fail(409, 'Le combo a changé. Actualise avant de saisir ton chrono.');
    return json(await data(db, cid, actor, current));
  }
  fail(405, 'Méthode non autorisée.');
}
