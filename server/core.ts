import type {Actor, Community, Env, Form, Row} from './types.ts';
import type {EventDetails} from '../shared/types.ts';
import {fail, HttpError} from './fail.ts';
import {isGrindfest, streamersOf, normalizeStreamers, gridfestPasswordValid} from '../shared/grindfest.ts';
import {
  STREAM_SIM,
  STREAM_RACE_SIMS,
  STREAM_JOIN_KINDS,
  STREAM_JOIN_RANKS,
  streamStart,
  streamUrl,
  streamRaceSim,
  isStreamLogo
} from '../shared/stream.ts';
import {
  catalogForGame,
  gameForEvent,
  CATEGORIES,
  EVENT_TYPE_IDS as EVENT_TYPES,
  CIRCUIT_IDS as CIRCUITS,
  CARS,
  lmp2Car,
  SIM_IDS,
  eventCatalog,
  simForEvent,
  isRandomCircuit,
  TDZ_EVENT_TYPES,
  normalizeTdzEventType,
  isTrainingType,
  TRACK_LIMITS,
  RACE_WEATHERS,
  RACE_SKIES,
  WEATHER_SLOTS
} from '../shared/catalog.ts';
const LEGACY_CAR_ALIASES = new Map([
  ['BMW M Hybrid V8 Evo (2026)', 'BMW M Hybrid V8'],
  ['Cadillac V-Series.R Evo (2026)', 'Cadillac V-Series.R'],
  ['Peugeot 9X8 2023', 'Peugeot 9X8'],
  ['Peugeot 9X8 2024', 'Peugeot 9X8'],
  ['Toyota TR010 Hybrid (2026)', 'Toyota GR010 Hybrid'],
  ['Ginetta G61-LT-P3 Evo', 'Ginetta G61-LT-P3'],
  ['Ferrari 488 GTE Evo', 'Ferrari 488 GTE'],
  ['Aston Martin Vantage AMR LMGT3 Evo', 'Aston Martin Vantage AMR LMGT3'],
  ['BMW M4 LMGT3 Evo', 'BMW M4 LMGT3'],
  ['Ferrari 296 LMGT3 Evo', 'Ferrari 296 LMGT3'],
  ['Ford Mustang LMGT3 Evo', 'Ford Mustang LMGT3'],
  ['Lamborghini Huracán LMGT3 Evo 2', 'Lamborghini Huracán LMGT3'],
  ['McLaren 720S LMGT3 Evo', 'McLaren 720S LMGT3'],
  ['Porsche 911 LMGT3 R (992)', 'Porsche 911 GT3 R LMGT3'],
  ['Porsche 911 LMGT3 R (992) 2026', 'Porsche 911 GT3 R LMGT3']
]);
const COOKIE_SESSION = '__Host-em_session';
const COOKIE_STATE = '__Host-em_oauth';
const COOKIE_RETURN = '__Host-em_return';
const DAY = 86400;
// A sign-in lasts 30 days and is renewed (at most once a day) by every visit: a pilot who comes back is never asked again.
const SESSION_DAYS = 30;
const now = () => Math.floor(Date.now() / 1000);
const id = () => crypto.randomUUID();
function token() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
}
async function hash(value: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), b =>
    b.toString(16).padStart(2, '0')
  ).join('');
}
function cookie(request: Request, name: string): string {
  return (
    (request.headers.get('Cookie') || '')
      .split(';')
      .map(x => x.trim())
      .find(x => x.startsWith(name + '='))
      ?.slice(name.length + 1) || ''
  );
}
function setCookie(name: string, value: unknown, age: number, domain = '') {
  return `${name}=${value}; Path=/;${domain ? ` Domain=${domain};` : ''} HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
}

// Communities platform (BASE_DOMAIN set, e.g. "endurance-manager.app"): every <community>.BASE_DOMAIN is a
// site of its own, one sign-in is shared by all of them (cookies on .BASE_DOMAIN, "__Secure-" instead of
// "__Host-", which forbids a domain), and each environment has its own cookie names so the development
// site never reads or overwrites the production session. Without BASE_DOMAIN: one site, host-only cookies.
const SLUG_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])$/;
function baseDomain(env: Env) {
  const domain = String(env?.BASE_DOMAIN || '').toLowerCase();
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain) ? domain : '';
}
// Names no community can take (the database refuses them too): dev.<domain> and the like are sites of their own.
const RESERVED_LABELS = new Set(['www', 'app', 'api', 'admin', 'dev', 'auth']);
// "<slug>" when the address is <slug>.BASE_DOMAIN (one level), otherwise ''.
function communityLabel(url: URL, env: Env) {
  const domain = baseDomain(env);
  if (!domain || url.protocol !== 'https:' || !url.hostname.endsWith('.' + domain)) return '';
  const label = url.hostname.slice(0, -domain.length - 1);
  return SLUG_LABEL.test(label) && !RESERVED_LABELS.has(label) ? label : '';
}
function cookieNames(env: Env) {
  if (!baseDomain(env)) return {session: COOKIE_SESSION, state: COOKIE_STATE, ret: COOKIE_RETURN, domain: ''};
  const prefix = `__Secure-em${env.SITE_ENV === 'development' ? '_dev' : ''}`;
  return {session: `${prefix}_session`, state: `${prefix}_oauth`, ret: `${prefix}_return`, domain: '.' + baseDomain(env)};
}
// The origin of the site the request was made on: a community address, or the main address.
function siteOrigin(request: Request, env: Env) {
  const url = new URL(request.url);
  return communityLabel(url, env) ? url.origin : origin(env);
}
// The browser holds a sign-in, valid or not: enough to choose the page, never to give access.
function hasSessionCookie(request: Request, env: Env) {
  return Boolean(cookie(request, cookieNames(env).session));
}
function json(data: Row, status = 200, cookies: string[] = []) {
  return jsonText(JSON.stringify(data), status, cookies);
}
function jsonText(serialized: string, status = 200, cookies: string[] = []) {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer'
  });
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(serialized, {status, headers});
}
function redirect(location: string, cookies: string[] = []) {
  const response = json({}, 302, cookies);
  response.headers.set('Location', location);
  return response;
}
function origin(env: Env) {
  let parsed;
  try {
    parsed = new URL(env.APP_ORIGIN);
  } catch {
    fail(503, 'Le site attend sa configuration Cloudflare.');
  }
  // Plain http is only accepted for a local `wrangler dev` preview.
  const secure = parsed.protocol === 'https:' || (parsed.protocol === 'http:' && parsed.hostname === 'localhost');
  if (!secure || parsed.origin !== env.APP_ORIGIN) fail(503, 'L’adresse du site doit être une origine HTTPS sans barre finale.');
  return parsed.origin;
}
function requireDiscord(env: Env) {
  if (!env.DISCORD_CLIENT_ID || !env.DISCORD_CLIENT_SECRET) fail(503, 'La connexion Discord n’est pas encore configurée.');
}
// The deployed test sites are private, unlike local development and production.
const privateDevelopment = (env: Env) =>
  env?.SITE_ENV === 'development' && (env.DEV_PRIVATE === 'on' || env.APP_ORIGIN === 'https://dev.endurance-manager.app');
function privateDevIds(env: Env) {
  const ids = String(env.DEV_ALLOWED_DISCORD_IDS || '')
    .split(',')
    .map(x => x.trim());
  return ids.length === 2 && new Set(ids).size === 2 && ids.every(x => /^\d{15,22}$/.test(x)) ? ids : [];
}
const administrators = (env: Env) =>
  privateDevelopment(env)
    ? privateDevIds(env)
    : String(env.ADMIN_DISCORD_IDS || '')
        .split(',')
        .map(x => x.trim())
        .filter(x => /^\d{15,22}$/.test(x));
// Testers are separate from the two managers. A malformed manager configuration still closes private DEV.
function privateDevTesterIds(env: Env) {
  if (!privateDevIds(env).length) return [];
  const ids = String(env.DEV_TESTER_DISCORD_IDS || '')
    .split(',')
    .map(x => x.trim());
  return ids.every(x => /^\d{15,22}$/.test(x)) && new Set(ids).size === ids.length ? ids : [];
}
const devAccountAllowed = (env: Env, id: string) =>
  !privateDevelopment(env) || privateDevIds(env).includes(id) || privateDevTesterIds(env).includes(id);
// The signed-in player (their role in the community is given by server/access.ts).
function publicUser(row: Row | null): Actor['user'] {
  return row ? {id: row.id, name: row.name} : null;
}
async function identity(request: Request, env: Env): Promise<Actor & {renew?: () => Promise<string[]>}> {
  const raw = cookie(request, cookieNames(env).session);
  let user = null;
  if (/^[a-f0-9]{64}$/.test(raw)) {
    const tokenHash = await hash(raw);
    const row = await env.DB.prepare(
      'SELECT u.*, s.expires_at AS session_expires_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?'
    )
      .bind(tokenHash, now())
      .first();
    user = publicUser(row);
    // The explanation of communities, already read by this account (migration 0041).
    if (user) user.communityIntroSeen = Boolean(row!.community_intro_seen);
    // Alerts discovery window permanently dismissed by this account (migration 0144).
    if (user) user.alertsPromptDismissed = Boolean(row!.alerts_prompt_dismissed);
    // M1: optional Le Mans Ultimate driver name, visible only to crew organisers (migration 0145).
    if (user) user.lmuName = String(row!.lmu_name || '');
    if (user) user.lmuNamePromptDismissed = Boolean(row!.lmu_name_prompt_dismissed);
    // His main community (migration 0120): its banner on every address.
    if (user) user.homeCommunityId = row!.home_community_id || '';
    // The community he always enters official races with, if he asked for it (migration 0137).
    if (user) user.entryCommunityId = row!.entry_community_id || '';
    if (row && row.session_expires_at < now() + (SESSION_DAYS - 1) * DAY)
      return {user, renew: () => renewSession(request, env, tokenHash, raw)};
  }
  return {user};
}
// Pushes the end of the sign-in back to 30 days from now: in the database and in the browser (avatar cookie too).
async function renewSession(request: Request, env: Env, tokenHash: string, raw: string) {
  const names = cookieNames(env),
    age = SESSION_DAYS * DAY;
  await env.DB.prepare('UPDATE sessions SET expires_at=? WHERE token_hash=?')
    .bind(now() + age, tokenHash)
    .run();
  const cookies = [setCookie(names.session, raw, age, names.domain)];
  const avatar = cookie(request, 'em_discord_avatar');
  if (avatar)
    cookies.push(
      `em_discord_avatar=${avatar}; Path=/;${names.domain ? ` Domain=${names.domain};` : ''} Secure; SameSite=Lax; Max-Age=${age}`
    );
  return cookies;
}
function owned(reg: Row, actor: Actor) {
  return !!(
    actor.user &&
    (reg.participant_user_id === actor.user.id || reg.user_id === actor.user.id || reg.owner_user_id === actor.user.id)
  );
}
function personal(reg: Row, actor: Actor) {
  return !!(actor.user && (reg.participant_user_id === actor.user.id || reg.user_id === actor.user.id));
}
const registrationSelect = `SELECT r.*,p.user_id AS participant_user_id,p.guest_hash AS participant_guest_hash,
 p.created_by AS participant_created_by,p.name AS participant_name,
 (SELECT name FROM users WHERE id=p.user_id) AS participant_global_name FROM registrations r JOIN participants p ON p.id=r.participant_id`;
// The name a Discord pilot shows in a community: his nickname on its Discord server, else his Discord name.
const NAME_IN_COMMUNITY = `COALESCE(NULLIF((SELECT m.nickname FROM memberships m WHERE m.user_id=u.id AND m.community_id=? AND m.status='member'),''),u.name)`;
async function communityName(env: Env, userId: string, communityId: string) {
  return (
    (await env.DB.prepare(`SELECT ${NAME_IN_COMMUNITY} AS name FROM users u WHERE u.id=?`).bind(communityId, userId).first())?.name || ''
  );
}
// Pilot entries (participants) belong to the community of the race: every lookup and creation is scoped to it.
async function registrationParticipant(env: Env, actor: Actor, input: Form, data: Row, community: Community) {
  const cid = community.id;
  // "Inscrire un autre pilote" in this community (server/access.ts).
  const manager = Boolean(actor.permissions?.has('manage_registrations'));
  if (input.participantUserId) {
    if (!actor.user) fail(401, 'Connecte-toi avec Discord pour inscrire un autre pilote.');
    if (!/^\d{15,22}$/.test(input.participantUserId)) fail(400, 'Compte Discord invalide.');
    const discordUser = await env.DB.prepare('SELECT id,name FROM users WHERE id=?').bind(input.participantUserId).first();
    if (!discordUser) fail(404, 'Ce pilote Discord est introuvable. Actualise la page.');
    // The pilots of the list only (/api/participants): the members of this community's Discord server; without a server,
    // those who already have a pilot entry here. Never another account of the platform, nor its name.
    const listed = community.discordGuildId
      ? await env.DB.prepare("SELECT 1 FROM memberships WHERE community_id=? AND user_id=? AND status='member'")
          .bind(cid, discordUser.id)
          .first()
      : await env.DB.prepare('SELECT 1 FROM participants WHERE community_id=? AND user_id=?').bind(cid, discordUser.id).first();
    if (!listed) fail(404, 'Ce pilote Discord est introuvable. Actualise la page.');
    data.name = (await communityName(env, discordUser.id, cid)) || discordUser.name;
    data.nameKey = data.name.normalize('NFKC').toLocaleLowerCase('fr-FR');
    await env.DB.prepare(
      `INSERT INTO participants(id,name,user_id,created_by,created_at,community_id) VALUES(?,?,?,?,?,?)
      ON CONFLICT(community_id,user_id) WHERE user_id IS NOT NULL DO UPDATE SET name=excluded.name`
    )
      .bind(id(), data.name, discordUser.id, actor.user.id, now(), cid)
      .run();
    return env.DB.prepare('SELECT * FROM participants WHERE user_id=? AND community_id=?').bind(discordUser.id, cid).first();
  }
  if (input.participantId) {
    const participant = await env.DB.prepare('SELECT * FROM participants WHERE id=? AND community_id=?')
      .bind(input.participantId, cid)
      .first();
    if (!participant) fail(404, 'Ce pilote est introuvable. Actualise la page.');
    const self = !!(actor.user && participant.user_id === actor.user.id);
    if (!manager && !self) fail(403, 'Tu ne peux pas inscrire ce pilote.');
    return participant;
  }
  if (input.forOther === true && !actor.user) fail(401, 'Connecte-toi avec Discord pour inscrire un autre pilote.');
  if (input.forOther === true) {
    // A manually entered name is an external pilot identity, never a site/Discord account.
    // Reuse only identities created by the same account so two pilots cannot take over each other's external profile.
    const linkedUser = community.discordGuildId
      ? await env.DB.prepare(
          `SELECT m.user_id AS id FROM memberships m JOIN users u ON u.id=m.user_id
          WHERE m.community_id=? AND m.status='member' AND (lower(u.name)=lower(?) OR lower(COALESCE(m.nickname,''))=lower(?))
          LIMIT 1`
        )
          .bind(cid, data.name, data.name)
          .first()
      : await env.DB.prepare(
          `SELECT p.user_id AS id FROM participants p JOIN users u ON u.id=p.user_id
          WHERE p.community_id=? AND p.user_id IS NOT NULL AND (lower(u.name)=lower(?) OR lower(p.name)=lower(?))
          LIMIT 1`
        )
          .bind(cid, data.name, data.name)
          .first();
    if (linkedUser) fail(409, 'Ce pseudo correspond à un pilote Discord. Sélectionne son compte dans la liste.');
    const existing = await env.DB.prepare(
      `SELECT * FROM participants
      WHERE community_id=? AND user_id IS NULL AND guest_hash IS NULL AND created_by=? AND lower(name)=lower(?)
      ORDER BY created_at,id LIMIT 1`
    )
      .bind(cid, actor.user!.id, data.name)
      .first();
    if (existing) return existing;
    const participant = {id: id(), name: data.name, user_id: null, guest_hash: null, created_by: actor.user!.id, community_id: cid};
    await env.DB.prepare('INSERT INTO participants(id,name,created_by,created_at,community_id) VALUES(?,?,?,?,?)')
      .bind(participant.id, participant.name, actor.user!.id, now(), cid)
      .run();
    return participant;
  }
  if (!actor.user) fail(401, 'Connecte-toi avec Discord pour t’inscrire.');
  // An own entry always shows the player's Discord name here: never a pseudo typed in the form (another member's name).
  data.name = (await communityName(env, actor.user.id, cid)) || actor.user.name || data.name;
  data.nameKey = data.name.normalize('NFKC').toLocaleLowerCase('fr-FR');
  await env.DB.prepare(
    'INSERT INTO participants(id,name,user_id,created_by,created_at,community_id) VALUES(?,?,?,?,?,?) ON CONFLICT(community_id,user_id) WHERE user_id IS NOT NULL DO UPDATE SET name=excluded.name'
  )
    .bind(id(), data.name, actor.user.id, actor.user.id, now(), cid)
    .run();
  return env.DB.prepare('SELECT * FROM participants WHERE user_id=? AND community_id=?').bind(actor.user.id, cid).first();
}
// Read at most limit bytes even when Content-Length is absent or inaccurate.
async function readLimitedText(request: Request, limit: number) {
  const declared = request.headers.get('Content-Length');
  if (declared !== null && Number(declared) > limit) fail(413, 'Formulaire trop volumineux.');
  const reader = request.body?.getReader();
  if (!reader) fail(400, 'Formulaire vide.');
  let size = 0;
  const chunks = [];
  try {
    while (true) {
      const {value, done} = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        void reader.cancel().catch(() => {});
        fail(413, 'Formulaire trop volumineux.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const all = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.length;
  }
  return new TextDecoder().decode(all);
}
async function body(request: Request, limit = 24000): Promise<Form> {
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) fail(415, 'Format JSON requis.');
  const raw = await readLimitedText(request, limit);
  try {
    const value = JSON.parse(raw);
    if (!value || Array.isArray(value) || typeof value !== 'object') throw Error();
    return value;
  } catch {
    fail(400, 'Formulaire invalide.');
  }
}
async function rateLimit(request: Request, env: Env, kind: string, limit: number) {
  const bucket = Math.floor(now() / 600);
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  // Optional edge prefilter for sustained excess. The exact D1 policy remains authoritative.
  if (env.ABUSE_PREFILTER) {
    let allowed = true;
    try {
      allowed = (await env.ABUSE_PREFILTER.limit({key: `${kind}:${ip}`})).success !== false;
    } catch {
      /* The existing D1 guard remains available if the binding is unavailable. */
    }
    if (!allowed) fail(429, 'Trop de tentatives. Réessaie dans quelques minutes.');
  }
  const key = await hash(`${kind}:${ip}:${bucket}`);
  const row = await env.DB.prepare(
    'INSERT INTO rate_limits(key,count,expires_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 WHERE rate_limits.count < ? RETURNING count'
  )
    .bind(key, (bucket + 1) * 600, limit)
    .first();
  if (!row || row.count > limit) fail(429, 'Trop de tentatives. Réessaie dans quelques minutes.');
}
async function cleanup(env: Env) {
  const timestamp = now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM oauth_states WHERE state_hash IN (SELECT state_hash FROM oauth_states WHERE expires_at<? LIMIT 500)').bind(
      timestamp
    ),
    env.DB.prepare('DELETE FROM sessions WHERE token_hash IN (SELECT token_hash FROM sessions WHERE expires_at<? LIMIT 500)').bind(
      timestamp
    ),
    env.DB.prepare('DELETE FROM rate_limits WHERE key IN (SELECT key FROM rate_limits WHERE expires_at<? LIMIT 500)').bind(timestamp)
  ]);
}
// Same-site page to reopen after Discord login: a plain path, optionally with the open race, what it shows in it, or My entries.
// Anything else (other hosts, protocol-relative URLs, query strings) falls back to the home page.
function returnPath(value: unknown) {
  const path = typeof value === 'string' ? value : '';
  // Allow only explicit memo parameters on these two local pages; never a host or redirect target.
  if (path.length <= 600 && /^\/(?:simhub|fiches-combo)(?:\.html)?(?:[?#]|$)/.test(path)) {
    const url = new URL(path, 'https://local.invalid');
    const allowed = new Set([
      'circuit',
      'track',
      'car',
      'event',
      'version',
      'setup',
      'moment',
      'tmin',
      'tmax',
      'from',
      'to',
      'tab',
      'compare',
      'crew',
      'race',
      'cond',
      'scope',
      'reserve',
      'laps',
      'tyres',
      'rubber'
    ]);
    if (
      url.origin === 'https://local.invalid' &&
      [...url.searchParams].every(([key, value]) => allowed.has(key) && value.length <= 120 && !/[\u0000-\u001f]/.test(value)) &&
      /^(?:#(?:memo|mur|board|chrono|car|tele|map|installer))?$/.test(url.hash)
    ) {
      return url.pathname + url.search + url.hash;
    }
    return '/';
  }
  return path.length <= 200 &&
    /^\/(?:[A-Za-z0-9._~-]+(?:\/[A-Za-z0-9._~-]+)*\/?)?(?:#(?:(?:event|departure|crew|registration)=[a-f0-9-]{36}|view=[a-z]{1,20})(?:&(?:(?:departure|crew|registration)=[a-f0-9-]{36}|view=[a-z]{1,20}))*|#inscriptions)?$/.test(
      path
    )
    ? path
    : '/';
}
function text(value: unknown, max: number, label: string): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) fail(400, `${label} : indique de 1 à ${max} caractères.`);
  return value.trim();
}
// Convert a Europe/Paris local time explicitly, rejecting nonexistent DST times.
function parisTimestamp(date: string, time: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) fail(400, 'Date ou heure invalide.');
  const [y, m, d] = date.split('-').map(Number),
    [h, min] = time.split(':').map(Number);
  if (y < 2020 || y > 2100 || h > 23 || min > 59) fail(400, 'Date ou heure invalide.');
  const utc = Date.UTC(y, m - 1, d, h, min);
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  });
  const matches = [];
  for (const hours of [2, 1]) {
    const stamp = utc - hours * 3600000;
    const p = Object.fromEntries(fmt.formatToParts(stamp).map(x => [x.type, x.value]));
    if (`${p.year}-${p.month}-${p.day}` === date && `${p.hour}:${p.minute}` === time) matches.push(stamp);
  }
  if (matches.length !== 1) fail(400, 'Cette heure est inexistante ou ambiguë lors du changement d’heure. Choisis un autre horaire.');
  return matches[0];
}
const EVENT_FORMATS = ['endurance', 'solo'];
const SOLO_ACCESS = ['open', 'safe'];
const WEATHERS = ['random', 'sun', 'cloud', 'overcast', 'rain'];
// An event of the calendar (solo format): a simulator, one to four rounds (circuit and duration in minutes),
// one start, an optional number of places and an OPEN / SAFE access. LMU circuits and categories come from
// the catalog; on the other simulators the circuit, category and car are typed.
// « Annoncer un stream » (shared/stream.ts): a title, a day and at least one time, the stream's or the race's.
// Its one start is the earliest of the two times.
const HOUR = /^([01]\d|2[0-3]):[0-5]\d$/;
function validateStream(input: Form): CleanEvent {
  const raw = input.details && typeof input.details === 'object' ? input.details : {};
  const time = (value: any, label: string): string => {
    if (!value) return '';
    if (!HOUR.test(value)) fail(400, `${label} invalide.`);
    return value;
  };
  const raceSim = raw.raceSim || '';
  if (raceSim && !STREAM_RACE_SIMS.includes(raceSim)) fail(400, 'Choisis la simu de la course : LMU ou iRacing.');
  if (raw.isRace != null && typeof raw.isRace !== 'boolean') fail(400, 'Indique si le stream diffuse une course.');
  const isRace = raw.isRace ?? Boolean(raceSim);
  const streamTime = time(raw.streamTime, 'Heure du stream'),
    raceTime = isRace ? time(raw.raceTime, 'Heure du départ') : '';
  if (!streamTime && !raceTime)
    fail(400, isRace ? 'Indique l’heure du stream ou celle du départ de la course.' : 'Indique l’heure du stream.');
  const details: EventDetails = {};
  for (const [key, max, label] of [
    ['streamerName', 60, 'Nom du streamer'],
    ['activity', 100, 'Simulateur, jeu ou activité'],
    ['description', 1200, 'Description']
  ] as const) {
    if (raw[key] != null && raw[key] !== '') details[key] = text(raw[key], max, label);
  }
  if (raw.isRace != null) details.isRace = isRace;
  if (streamTime) details.streamTime = streamTime;
  const streamEnd = time(raw.streamEnd, 'Heure de fin du stream');
  if (streamEnd) details.streamEnd = streamEnd;
  const crewSim = raw.activity != null ? streamRaceSim(details.activity) : raceSim;
  if (isRace && crewSim && raw.join == null) details.raceSim = crewSim;
  if (raceTime) details.raceTime = raceTime;
  if (raw.logoUrl) {
    if (!isStreamLogo(raw.logoUrl)) fail(400, 'Logo invalide : importe une image PNG, JPEG ou WebP.');
    details.logoUrl = raw.logoUrl;
  }
  if (raw.streamUrl) {
    const url = streamUrl(raw.streamUrl);
    if (!url) fail(400, 'Lien du stream : une chaîne Twitch, YouTube ou Kick.');
    details.streamUrl = url;
  }
  // A Daily or a championship round streamed: pilots enter it to race with the streamer.
  if (raw.join != null) {
    if (typeof raw.join !== 'object' || !STREAM_JOIN_KINDS.includes(raw.join.kind)) fail(400, 'Course du stream invalide.');
    details.join = {kind: raw.join.kind};
    for (const [key, max, label] of [
      ['label', 100, 'Course'],
      ['race', 100, 'Course'],
      ['circuit', 60, 'Circuit'],
      ['category', 60, 'Catégorie']
    ] as const) {
      if (raw.join[key] != null && raw.join[key] !== '') details.join[key] = text(raw.join[key], max, label);
    }
    if (!details.join.label) fail(400, 'Choisis la course du stream.');
    // Its photo and the colour of its SR on the calendar.
    if (raw.join.circuitId && CIRCUITS.includes(raw.join.circuitId)) details.join.circuitId = raw.join.circuitId;
    if (STREAM_JOIN_RANKS.includes(raw.join.rank)) details.join.rank = raw.join.rank;
  }
  return {
    sim: STREAM_SIM,
    access: 'open',
    rounds: [{circuit: '', durationMinutes: 60, categories: []}],
    capacity: null,
    categories: [],
    details,
    circuit: '',
    durationMinutes: 60,
    startTime: streamStart(streamTime, raceTime)
  };
}
type CleanRound = {
  randomCategory?: boolean;
  practice?: number;
  qualifying?: number;
  fuel?: number;
  tyres?: number;
  capacity?: number;
  weather?: string;
  category?: string;
  car?: string;
};
interface CleanEvent {
  sim: string;
  access: string;
  rounds: (CleanRound & {circuit: string; durationMinutes: number; categories: string[]})[];
  capacity: number | null;
  categories: string[];
  details: EventDetails;
  circuit: string;
  durationMinutes: number;
  startTime?: string;
}
function validateSoloRace(input: Form, existing: Row | null): CleanEvent {
  const stream = existing ? existing.sim === STREAM_SIM : input.sim === STREAM_SIM;
  if (stream !== (input.sim === STREAM_SIM)) fail(400, 'Un stream reste un stream : crée plutôt un nouvel événement.');
  if (stream) return validateStream(input);
  const access = input.access == null ? existing?.access || 'open' : input.access;
  if (!SOLO_ACCESS.includes(access)) fail(400, 'Choisis l’accès OPEN ou SAFE.');
  const rounds = input.rounds;
  if (!Array.isArray(rounds) || rounds.length < 1 || rounds.length > 4) fail(400, 'Un événement a de une à quatre manches.');
  const sim = input.sim == null ? (existing ? simForEvent(existing) : simForEvent({circuit: rounds[0]?.circuit})) : input.sim;
  if (!SIM_IDS.includes(sim)) fail(400, 'Choisis le simulateur.');
  const catalog =
      sim === 'iracing' && rounds.every(round => catalogForGame('iracing').circuits.some(circuit => circuit.id === round?.circuit))
        ? catalogForGame('iracing')
        : eventCatalog(sim),
    rally = sim === 'acrally';
  if (rally && rounds.length !== 1 && input.details?.rallyCarMode) fail(400, 'Une soirée rallye utilise un seul lobby.');
  // A training is one window (« de 20h à 22h »): one round whose length is that window, up to 24 hours.
  const training = !rally && isTrainingType(input.details?.type);
  if (training) rounds.splice(1);
  const cleanRounds: CleanEvent['rounds'] = rounds.map((round, index) => {
    const where = rounds.length > 1 ? ` de la manche ${index + 1}` : '';
    const circuit = catalog
      ? typeof round?.circuit === 'string'
        ? round.circuit
        : ''
      : rally && !round?.circuit
        ? ''
        : text(round?.circuit, 60, `Circuit${where}`);
    if (catalog && (!CIRCUITS.includes(circuit) || circuit.startsWith('iracing-') !== (sim === 'iracing')))
      fail(400, `Choisis le circuit${where}.`);
    const durationMinutes = Number(round.durationMinutes);
    if (
      training
        ? !Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 24 * 60
        : !Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 600
    )
      fail(
        400,
        training ? 'La fin de l’entraînement doit être après son début.' : `La durée${where} doit être comprise entre 5 et 600 minutes.`
      );
    // Categories: optional; none means a simple entry (no category or car to choose).
    // A random circuit (LMU) comes with a random category: nothing to choose.
    const randomCategory = Boolean(catalog && isRandomCircuit(circuit));
    const roundCategories: string[] = randomCategory
      ? []
      : Array.isArray(round.categories) && round.categories.length
        ? round.categories
        : Array.isArray(input.categories)
          ? input.categories
          : [];
    if (roundCategories.length && (!catalog || roundCategories.some((c: string) => !catalog.categories[c])))
      fail(400, 'Catégorie inconnue pour ce simulateur.');
    // As on the community's calendar: practice / qualifying minutes (race = durationMinutes), weather,
    // fuel and tyre wear multipliers. All optional.
    const extras: CleanRound = randomCategory ? {randomCategory: true} : {};
    for (const key of ['practice', 'qualifying'] as const)
      if (round[key] != null && round[key] !== '') {
        const value = Number(round[key]);
        if (!Number.isInteger(value) || value < 0 || value > 600) fail(400, `Durée des essais ou qualifs${where} invalide.`);
        extras[key] = value;
      }
    for (const key of ['fuel', 'tyres'] as const)
      if (round[key] != null && round[key] !== '') {
        const value = Number(round[key]);
        if (!Number.isInteger(value) || value < 0 || value > 10) fail(400, `Multiplicateur essence ou pneus${where} invalide.`);
        extras[key] = value;
      }
    // Places of the round (empty = unlimited): beyond them, pilots wait for a place on that round.
    if (!isGrindfest(input) && round.capacity != null && round.capacity !== '') {
      const value = Number(round.capacity);
      if (!Number.isInteger(value) || value < 2 || value > (rally ? 16 : 120))
        fail(400, `Le nombre de places${where} doit être compris entre 2 et ${rally ? 16 : 120}.`);
      extras.capacity = value;
    }
    if (round.weather) {
      if (!WEATHERS.includes(round.weather)) fail(400, `Météo${where} invalide.`);
      extras.weather = round.weather;
    }
    // Simulators without a catalog: the category and the car are typed.
    if (!catalog) {
      if (round.category) extras.category = text(round.category, 40, `Catégorie${where}`);
      if (round.car) extras.car = text(round.car, 60, `Voiture${where}`);
    }
    // A training keeps its circuit, categories and cars only.
    if (training) for (const key of ['practice', 'qualifying', 'fuel', 'tyres', 'weather', 'capacity'] as const) delete extras[key];
    return {circuit, durationMinutes, categories: [...new Set(roundCategories)], ...extras};
  });
  // Places are set round by round; one round: they are the event's places (one waiting list).
  let capacity = cleanRounds.length === 1 ? (cleanRounds[0].capacity ?? null) : null;
  // Event details: its type (OPEN, SAFE… which sets the access), the server password and a short note.
  const raw = input.details && typeof input.details === 'object' ? input.details : {};
  const details: EventDetails = {};
  if (raw.type) {
    if (![...TDZ_EVENT_TYPES, 'Gridfest', 'Grindfest'].includes(normalizeTdzEventType(raw.type)))
      fail(400, 'Choisis un type d’événement de la liste.');
    details.type = isGrindfest({details: raw}) ? 'Gridfest' : normalizeTdzEventType(raw.type);
  }
  if (isGrindfest({details})) {
    try {
      details.streamers = normalizeStreamers(raw.streamers);
    } catch (error) {
      fail(400, error.message);
    }
    capacity = details.streamers.reduce((sum, streamer) => sum + streamer.capacity, 0);
    cleanRounds.forEach(round => {
      delete round.capacity;
    });
  }
  if (existing && isGrindfest(existing) !== isGrindfest({details})) fail(400, 'Le format Gridfest ne peut pas changer après la création.');
  if (raw.password) details.password = text(raw.password, 30, 'Mot de passe');
  if (isGrindfest({details}) && details.password && !gridfestPasswordValid(details.password))
    fail(400, 'Mot de passe Gridfest : 30 caractères maximum, sans espace.');
  if (raw.note) details.note = text(raw.note, 120, 'Info');
  // When the stream starts (it can start before the race): announced in the morning (server/discord-announce.ts).
  if (raw.streamTime) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(raw.streamTime)) fail(400, 'Heure de début du stream invalide.');
    details.streamTime = raw.streamTime;
  }
  if (raw.streamEnd) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(raw.streamEnd)) fail(400, 'Heure de fin du stream invalide.');
    details.streamEnd = raw.streamEnd;
  }
  // An end needs a start; an end before the start is the next morning (until 6h), otherwise a mistake.
  if (details.streamEnd && !details.streamTime) fail(400, 'Indique le début du stream.');
  // Streamed by someone else than the community's channel: his name and his link go with the event.
  if (details.streamTime && raw.streamerName) details.streamerName = text(raw.streamerName, 60, 'Nom du streamer');
  if (details.streamTime && raw.streamUrl) {
    const url = streamUrl(raw.streamUrl);
    if (!url) fail(400, 'Lien du stream : une chaîne Twitch, YouTube ou Kick.');
    details.streamUrl = url;
  }
  if (
    details.streamEnd &&
    (details.streamEnd === details.streamTime || (details.streamEnd < details.streamTime! && details.streamEnd > '06:00'))
  )
    fail(400, 'La fin du stream doit être après son début.');
  if (rally) {
    if (isGrindfest({details})) fail(400, 'Le format Gridfest ne correspond pas à une soirée rallye.');
    if (raw.rallyHost) details.rallyHost = text(raw.rallyHost, 60, 'Hôte');
    if (raw.rallyCarMode) {
      if (!['all', 'category', 'car'].includes(raw.rallyCarMode)) fail(400, 'Choisis les voitures autorisées.');
      details.rallyCarMode = raw.rallyCarMode;
      if (raw.rallyCarMode === 'category' && !cleanRounds[0].category) fail(400, 'Indique la catégorie imposée.');
      if (raw.rallyCarMode === 'car' && !cleanRounds[0].car) fail(400, 'Indique la voiture imposée.');
      cleanRounds.forEach(round => {
        delete round.practice;
        delete round.qualifying;
        delete round.fuel;
        delete round.tyres;
        if (raw.rallyCarMode !== 'category') delete round.category;
        if (raw.rallyCarMode !== 'car') delete round.car;
      });
    }
    if (raw.rallyStages != null) {
      if (!Array.isArray(raw.rallyStages) || raw.rallyStages.length > 20) fail(400, 'Indique au maximum 20 spéciales.');
      details.rallyStages = raw.rallyStages.map((stage: string) => text(stage, 60, 'Spéciale'));
      cleanRounds[0].circuit = details.rallyStages![0] || '';
    }
    if (raw.rallyEstimatedMinutes != null) {
      const minutes = Number(raw.rallyEstimatedMinutes);
      if (!Number.isInteger(minutes) || minutes < 5 || minutes > 600)
        fail(400, 'La durée estimée doit être comprise entre 5 et 600 minutes.');
      details.rallyEstimatedMinutes = minutes;
    }
    cleanRounds.forEach(round => {
      round.capacity = round.capacity || 16;
    });
    capacity = cleanRounds[0].capacity!;
    if ((({OPEN: 'open', SAFE: 'safe'} as Record<string, string>)[details.type!] || access) === 'open') delete details.password;
  }
  const totalMinutes = cleanRounds.reduce((sum, round) => sum + (round.practice || 0) + (round.qualifying || 0) + round.durationMinutes, 0);
  if (totalMinutes > 24 * 60) fail(400, 'Un événement ne peut pas dépasser 24 heures.');
  const categories = [...new Set(cleanRounds.flatMap(round => round.categories))];
  const typedAccess = ({OPEN: 'open', SAFE: 'safe'} as Record<string, string>)[details.type!];
  return {
    sim,
    access: typedAccess || access,
    rounds: cleanRounds,
    capacity,
    categories,
    details,
    circuit: cleanRounds[0].circuit,
    durationMinutes: totalMinutes
  };
}
// Endurance settings shown as icons on the race page, all optional: track limits, tyres available, cars on
// track and fair share. Left out by older pages and the import: the saved ones are kept.
function validateRaceInfo(raw: any, existing: Row | null): EventDetails {
  if (raw === undefined) {
    try {
      return JSON.parse(existing?.details || '{}');
    } catch {
      return {};
    }
  }
  const input = raw && typeof raw === 'object' ? raw : {},
    info: EventDetails = {};
  if (input.trackLimits != null && input.trackLimits !== '') {
    if (!TRACK_LIMITS[input.trackLimits]) fail(400, 'Limites de piste invalides.');
    info.trackLimits = input.trackLimits;
  }
  const count = (value: unknown, max: number, label: string) => {
    if (value == null || value === '') return undefined;
    const number = Number(value);
    if (!Number.isInteger(number) || number < 1 || number > max) fail(400, `${label} : entre 1 et ${max}.`);
    return number;
  };
  const tyres = count(input.tyres, 99, 'Pneus disponibles'),
    grid = count(input.grid, 120, 'Voitures sur la piste');
  if (tyres) info.tyres = tyres;
  if (grid) info.grid = grid;
  if (typeof input.fairShare === 'boolean') info.fairShare = input.fairShare;
  if (input.weather != null && input.weather !== '') {
    if (!RACE_WEATHERS[input.weather]) fail(400, 'Météo invalide.');
    info.weather = input.weather;
  }
  // LMU's 5 weather slots, each optional ('' when unknown); kept only when at least one is given.
  if (input.weatherSlots != null) {
    if (
      !Array.isArray(input.weatherSlots) ||
      input.weatherSlots.length > WEATHER_SLOTS ||
      input.weatherSlots.some((sky: string) => sky && !RACE_SKIES[sky])
    )
      fail(400, 'Météo des créneaux invalide.');
    const slots = Array.from({length: WEATHER_SLOTS}, (_, index) => input.weatherSlots[index] || '');
    if (slots.some(Boolean)) info.weatherSlots = slots;
  }
  const weatherNote = optionalText(input.weatherNote, 60, 'Précision météo');
  if (weatherNote) info.weatherNote = weatherNote;
  return info;
}
function validateEvent(input: Form, existing: Row | null = null, {officialImport = false} = {}) {
  const name = text(input.name, 100, 'Nom de l’événement');
  // The format is chosen at creation and never changes (crews and solo entries do not mix).
  const format = existing ? existing.format || 'endurance' : input.format == null ? 'endurance' : input.format;
  if (!EVENT_FORMATS.includes(format)) fail(400, 'Format d’événement invalide.');
  const solo = format === 'solo' ? validateSoloRace(input, existing) : null;
  // Duration in minutes (endurances: 1 h to 24 h, in 5-minute steps); older clients send whole hours.
  const durationMinutes = solo
    ? solo.durationMinutes
    : input.durationMinutes != null
      ? Number(input.durationMinutes)
      : input.durationHours == null
        ? 360
        : Number(input.durationHours) * 60;
  if (!solo && (!Number.isInteger(durationMinutes) || durationMinutes < 60 || durationMinutes > 1440 || durationMinutes % 5))
    fail(400, 'La durée doit être comprise entre 1 h et 24 h, par pas de 5 minutes.');
  // Presence slots: one per hour started (2 h 30 → 3 slots).
  const durationHours = Math.max(1, Math.ceil(durationMinutes / 60));
  const eventType = solo ? 'private' : input.eventType || 'private';
  if (!EVENT_TYPES.includes(eventType)) fail(400, 'Type d’événement invalide.');
  const circuit = solo
    ? solo.circuit
    : input.circuit == null
      ? existing?.circuit || ''
      : input.circuit === ''
        ? ''
        : text(input.circuit, 40, 'Circuit');
  if (!solo && circuit && !CIRCUITS.includes(circuit)) fail(400, 'Choisis un circuit proposé.');
  const categoriesInput = solo ? solo.categories : input.categories;
  if (
    !solo &&
    circuit &&
    Array.isArray(categoriesInput) &&
    categoriesInput.some(category => !catalogForGame(gameForEvent({circuit})).categories[category])
  )
    fail(400, 'Choisis une catégorie de ce simulateur.');
  if (!solo && (!Array.isArray(categoriesInput) || !categoriesInput.length || categoriesInput.some(c => !CATEGORIES.includes(c))))
    fail(400, 'Choisis au moins une catégorie autorisée.');
  if (!Array.isArray(input.departures) || !input.departures.length || input.departures.length > 30)
    fail(400, 'Ajoute entre 1 et 30 départs.');
  // A stream starts at the earliest of its times.
  if (solo?.startTime) input = {...input, departures: input.departures.map((item: Row) => ({...item, time: solo.startTime, tbd: false}))};
  const importedSolo =
    solo?.sim === 'iracing' && (officialImport || (existing?.community_id === 'official' && existing?.created_by === 'system:iracing'));
  if (solo && !importedSolo && input.departures.length !== 1) fail(400, 'Un événement a un seul départ.');
  const known = existing ? JSON.parse(existing.departures) : [];
  const seen = new Set(),
    ids = new Set();
  const departures = input.departures
    .map((item: Row) => {
      if (!item || typeof item !== 'object') fail(400, 'Départ invalide.');
      const previous = item.id ? known.find((d: Row) => d.id === item.id) : null;
      let startsAt;
      const exact = officialImport
        ? item.startsAt
        : previous?.date === item.date && previous?.time === item.time
          ? previous.startsAt
          : null;
      if (Number.isFinite(exact)) {
        const parts = Object.fromEntries(
          new Intl.DateTimeFormat('en-GB', {
            timeZone: 'Europe/Paris',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23'
          })
            .formatToParts(new Date(exact))
            .map(part => [part.type, part.value])
        );
        if (`${parts.year}-${parts.month}-${parts.day}` !== item.date || `${parts.hour}:${parts.minute}` !== item.time)
          fail(400, 'La date et l’heure ne correspondent pas au départ officiel.');
        startsAt = exact;
      } else startsAt = parisTimestamp(item.date, item.time);
      // "Horaire à définir": a common start where everyone enters and forms crews until the real times are
      // known (both simulators). Kept as long as its date and time are unchanged, or when sent as such.
      // The event form always says it (true / false); older pages and the import may leave it out.
      const tbd = typeof item.tbd === 'boolean' ? item.tbd : Boolean(previous?.tbd && previous.startsAt === startsAt);
      if (!tbd) {
        if (seen.has(startsAt)) fail(400, 'Deux départs ont la même date et la même heure.');
        seen.add(startsAt);
      }
      if (item.id && !previous) fail(400, 'Départ inconnu.');
      const departureId = previous?.id || id();
      if (ids.has(departureId)) fail(400, 'Départ répété.');
      ids.add(departureId);
      if (previous && previous.startsAt <= Date.now() && startsAt !== previous.startsAt)
        fail(400, 'Un départ passé ne peut plus être déplacé.');
      return {id: departureId, date: item.date, time: item.time, startsAt, ...(tbd ? {tbd: true} : {})};
    })
    .sort((a: Row, b: Row) => a.startsAt - b.startsAt);
  const common = departures.filter((departure: Row) => departure.tbd);
  if (common.length > 1) fail(400, 'Un seul départ « à définir » par course.');
  const timed = departures.filter((departure: Row) => !departure.tbd);
  // Real times known: the common start closes with the first of them (each crew then picks its start).
  if (common.length && timed.length && common[0].startsAt !== timed[0].startsAt)
    Object.assign(common[0], {date: timed[0].date, time: timed[0].time, startsAt: timed[0].startsAt});
  departures.sort((a: Row, b: Row) => a.startsAt - b.startsAt || Number(Boolean(b.tbd)) - Number(Boolean(a.tbd)));
  const schedulePending = input.schedulePending == null ? Boolean(existing?.schedule_pending) : input.schedulePending === true;
  // Driver change required (iRacing endurances; always on LMU): true / false, or null for the site rule.
  const driverChangeRequired = solo
    ? null
    : typeof input.driverChangeRequired === 'boolean'
      ? input.driverChangeRequired
      : input.driverChangeRequired === undefined && existing?.driver_change_required != null
        ? Boolean(existing.driver_change_required)
        : null;
  return {
    name,
    format,
    sim: solo?.sim || null,
    details: solo ? solo.details : validateRaceInfo(input.details, existing),
    access: solo?.access || 'open',
    capacity: solo?.capacity ?? null,
    rounds: solo?.rounds || [],
    durationHours,
    durationMinutes,
    eventType,
    circuit,
    schedulePending,
    driverChangeRequired,
    categories: [...new Set(categoriesInput)],
    departures
  };
}
// Discord display names are at most 32 characters: registrations accept the same length.
const PILOT_NAME_MAX = 32;
// Preferred team-mates ("A, B, C": a few names for a 24 h) and the pilot's optional comment.
const PREFERRED_PILOTS_MAX = 100;
const REGISTRATION_COMMENT_MAX = 200;
const optionalText = (value: unknown, max: number, label: string): string =>
  typeof value === 'string' && value.trim() ? text(value, max, label) : '';
// Solo race entry: a category per round, possibly "Peu importe" (category '*'); no car, no hours.
const ANY_CATEGORY = '*';
interface SoloChoice {
  category?: string;
  cars?: string[];
  carAny?: boolean;
  skip?: boolean;
}
function validateSoloChoice(choice: Row, allowed: string[], index: number, rounds: number): SoloChoice {
  const category = choice?.category;
  const where = rounds > 1 ? ` pour la manche ${index + 1}` : '';
  if (category !== ANY_CATEGORY && !allowed.includes(category)) fail(400, `Choisis une catégorie${where}, ou « Peu importe ».`);
  return {category, cars: [], carAny: true};
}
interface CleanRegistration {
  name: string;
  nameKey: string;
  status: string;
  category: string;
  car: string;
  cars: string[];
  carAny: boolean;
  preferredPilot: string;
  comment?: string;
  soloDriver?: boolean;
  streamerId?: string | null;
  gameName?: string;
  roundChoices?: SoloChoice[];
}
function validateSoloRegistration(input: Form, event: Row): CleanRegistration {
  const name = text(input.name, PILOT_NAME_MAX, 'Pseudo');
  const grindfest = isGrindfest(event);
  if (grindfest && Array.isArray(input.choices) && input.choices.some(choice => choice?.skip === true))
    fail(400, 'L’inscription Gridfest couvre toutes les manches.');
  const streamerId = grindfest ? String(input.streamerId || '') : null;
  if (isGrindfest(event) && !streamersOf(event).some(streamer => streamer.id === streamerId))
    fail(400, 'Choisis le streamer que tu représentes.');
  const gameName = grindfest ? text(input.gameName, 64, 'Nom en jeu (obligatoire)') : '';
  if (grindfest && /[\u0000-\u001f\u007f]/.test(gameName)) fail(400, 'Nom en jeu : utilise une seule ligne sans caractères de contrôle.');
  const eventCategories = JSON.parse(event.categories);
  const rounds = JSON.parse(event.rounds || '[]');
  const roundCategories = rounds.length
    ? rounds.map((round: Row) => (round.randomCategory ? [] : round.categories?.length ? round.categories : eventCategories))
    : [eventCategories];
  // Several rounds: a pilot may leave some of them out ({skip: true}), not all (Nathan 2026-12-23).
  const skips: boolean[] =
    roundCategories.length > 1 && Array.isArray(input.choices) && input.choices.length === roundCategories.length
      ? input.choices.map(choice => choice?.skip === true)
      : [];
  if (skips.length && skips.every(Boolean)) fail(400, 'Choisis au moins une manche.');
  // No category offered: a simple entry (every round, unless some are left out).
  if (roundCategories.every((list: string[]) => !list.length))
    return {
      name,
      streamerId,
      gameName,
      nameKey: name.normalize('NFKC').toLocaleLowerCase('fr-FR'),
      status: 'whole',
      category: '',
      car: '',
      cars: [],
      carAny: true,
      preferredPilot: '',
      roundChoices: skips.some(Boolean) ? skips.map(skip => (skip ? {skip: true} : {category: '', cars: [], carAny: true})) : []
    };
  // One choice per round; a single-round entry may still send category / cars directly.
  const rawChoices = Array.isArray(input.choices) ? input.choices : [{category: input.category, cars: input.cars, carAny: input.carAny}];
  if (rawChoices.length !== roundCategories.length) fail(400, 'Choisis une catégorie pour chaque manche.');
  const choices: SoloChoice[] = rawChoices.map((choice, index: number) =>
    skips[index] ? {skip: true} : validateSoloChoice(choice, roundCategories[index], index, roundCategories.length)
  );
  const first = choices.find(choice => !choice.skip)!,
    firstCars = first.cars || [];
  return {
    name,
    streamerId,
    gameName,
    nameKey: name.normalize('NFKC').toLocaleLowerCase('fr-FR'),
    status: 'whole',
    category: first.category!,
    car: firstCars[0] || '',
    cars: firstCars,
    carAny: first.carAny!,
    preferredPilot: '',
    roundChoices: choices
  };
}
function validateRegistration(input: Form, event: Row): CleanRegistration {
  if ((event.format || 'endurance') === 'solo') return validateSoloRegistration(input, event);
  const name = text(input.name, PILOT_NAME_MAX, 'Pseudo');
  const comment = optionalText(input.comment, REGISTRATION_COMMENT_MAX, 'Commentaire');
  const durationHours = Number(event.duration_hours) || 3;
  const parts = typeof input.status === 'string' ? input.status.split(',').filter(Boolean) : [];
  const hourParts = parts.filter(part => /^h([1-9]|1[0-9]|2[0-4])$/.test(part));
  const legacy = ['beginning', 'middle', 'end'];
  const validParts =
    input.status === 'whole' ||
    input.status === 'unavailable' ||
    (parts.length > 0 &&
      parts.length <= durationHours &&
      parts.every(part => hourParts.includes(part) && Number(part.slice(1)) <= durationHours)) ||
    (parts.length > 0 && parts.length <= 3 && parts.every(part => legacy.includes(part)));
  if (!validParts) fail(400, 'Choisis au moins une heure de disponibilité.');
  const category = input.status === 'unavailable' ? '' : input.category;
  if ((category && !JSON.parse(event.categories).includes(category)) || (input.status !== 'unavailable' && !category))
    fail(400, 'Choisis une catégorie de cet événement.');
  const rawCars = input.status === 'unavailable' ? [] : Array.isArray(input.cars) ? input.cars : input.car ? [input.car] : [];
  const cars = [
    ...new Set(rawCars.filter((car: string) => typeof car === 'string' && car.trim()).map((car: string) => text(car, 100, 'Voiture')))
  ];
  const onlyCar = lmp2Car(category);
  const carAny = input.status !== 'unavailable' && input.carAny === true && !onlyCar;
  const normalizedCars = cars.map(car => LEGACY_CAR_ALIASES.get(car) || car);
  const allowedCars = event.circuit ? catalogForGame(gameForEvent(event)).cars : CARS;
  if (normalizedCars.some(car => !allowedCars[category]?.includes(car)))
    fail(400, 'Choisis uniquement des voitures proposées pour cette catégorie.');
  cars.splice(0, cars.length, ...normalizedCars);
  if (onlyCar) cars.splice(0, cars.length, onlyCar);
  if (carAny) cars.length = 0;
  const car = cars[0] || '';
  // "Je la fais tout seul": the driver races the whole race without a team-mate.
  const soloDriver = input.status !== 'unavailable' && input.soloDriver === true;
  // Racing alone: no team-mate to wish for.
  const preferredPilot = soloDriver ? '' : optionalText(input.preferredPilot, PREFERRED_PILOTS_MAX, 'Coéquipier souhaité');
  return {
    name,
    nameKey: name.normalize('NFKC').toLocaleLowerCase('fr-FR'),
    status: soloDriver ? 'whole' : input.status,
    category,
    car,
    cars,
    carAny,
    preferredPilot,
    soloDriver,
    comment
  };
}

export {
  LEGACY_CAR_ALIASES,
  COOKIE_SESSION,
  COOKIE_STATE,
  COOKIE_RETURN,
  DAY,
  HttpError,
  fail,
  now,
  id,
  token,
  hash,
  cookie,
  hasSessionCookie,
  SESSION_DAYS,
  setCookie,
  cookieNames,
  siteOrigin,
  communityLabel,
  baseDomain,
  json,
  jsonText,
  redirect,
  origin,
  requireDiscord,
  administrators,
  privateDevelopment,
  devAccountAllowed,
  identity,
  owned,
  personal,
  registrationSelect,
  registrationParticipant,
  NAME_IN_COMMUNITY,
  communityName,
  body,
  readLimitedText,
  rateLimit,
  cleanup,
  returnPath,
  text,
  parisTimestamp,
  validateEvent,
  validateRegistration,
  ANY_CATEGORY
};
