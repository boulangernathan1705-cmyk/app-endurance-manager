// Access to a community: only the members of its Discord server, with what their Discord roles allow.
//
// - The platform managers (ADMIN_DISCORD_IDS) have every permission everywhere.
// - A member's permissions = the permissions of all their Discord roles (community_role_permissions),
//   "@everyone" included (its role id is the server id). Without any setting for "@everyone", members may
//   enter endurances and OPEN events, but access to the site must be granted explicitly.
// - The owner of the server and any role with Discord's "Administrator" permission have every permission.
// - The bot checks membership and roles periodically, with a shorter window for administrative writes.
//   The player's other servers are never looked at.
// - No Discord server set for the community, or the bot cannot tell: no access (fail closed).
import type {Actor, Community, Env, Row} from './types.ts';
import {administrators, devAccountAllowed, privateDevelopment, fail, now} from './core.ts';
import {discordFetch, botToken, type DiscordAnswer} from './discord-api.ts';
import {discordAvatarHash, discordRoleColor} from './discord-display-identity.ts';
import {communityFromRow, allCommunities} from './community.ts';

export const PERMISSIONS = Object.freeze([
  'access', // accéder à l’espace Endurance Manager de la communauté
  'endurance', // s'inscrire aux endurances (et rejoindre un équipage existant)
  'solo_open', // s'inscrire aux événements OPEN (module EVENT TDZ)
  'solo_safe', // s'inscrire aux événements SAFE et OPEN (module EVENT TDZ)
  'crews', // créer et gérer les équipages (tous)
  'combos', // consulter et alimenter les fiches combo (module privé « combos », server/combos.ts)
  'time_attack', // gérer les combos du Time Attack TDZ (sans administrer le site)
  'admin' // administrer le site de la communauté : réglages, rôles, courses, inscriptions
] as const);
// What « admin » brings besides the administration (never ticked on their own): enter any pilot, create races
// and events, change and delete every race.
const ADMIN_ALSO = ['manage_registrations', 'create_race', 'manage_races'] as const;
// Every right there is: a misspelt one anywhere in the server is refused by the TypeScript check.
export type Permission = (typeof PERMISSIONS)[number] | (typeof ADMIN_ALSO)[number];
const isPermission = (name: string): name is (typeof PERMISSIONS)[number] => (PERMISSIONS as readonly string[]).includes(name);
const DEV_TESTER_PERMISSIONS = Object.freeze(PERMISSIONS.filter(permission => permission !== 'admin'));
export const ALL_PERMISSIONS: readonly Permission[] = Object.freeze([...PERMISSIONS, ...ADMIN_ALSO]);
export const withImplied = (permissions: Set<Permission>): Set<Permission> =>
  permissions.has('admin') ? new Set(ALL_PERMISSIONS) : permissions;
export const DEFAULT_EVERYONE: readonly Permission[] = Object.freeze(['endurance', 'solo_open']);
// Names used before the permissions were redefined (settings saved with them keep their meaning). Since
// 2026-10-05 creating races and entering other pilots belong to « admin »; composing crews is « crews ».
const LEGACY: Record<string, string[]> = {
  register: ['endurance', 'solo_open'],
  create_crew: [],
  register_others: ['crews'],
  manage_crews: ['crews'],
  safe_races: ['solo_safe'],
  manage_registrations: ['crews'],
  create_race: [],
  manage_races: []
};
export const normalizePermissions = (list?: string[] | null): Permission[] =>
  [...new Set((list || []).flatMap(permission => LEGACY[permission] || [permission]))].filter(isPermission);

const CHECK_EVERY = 24 * 3600; // seconds, the daily check of every member
// The player on the site: roles asked again after 10 minutes, so a role given on Discord soon counts here.
const VISIT_CHECK_EVERY = 10 * 60;
const ADMIN_WRITE_CHECK_EVERY = 60;
// Checked after the answer rather than before it, up to two missed daily checks; not twice within a minute.
const LATER_CHECK_MAX_AGE = 2 * CHECK_EVERY;
const LATER_CHECK_PAUSE = 60;
// Not on the server yet: asked again after a minute, so a player who has just joined gets in on their next visit.
const NOT_MEMBER_CHECK_EVERY = 60;
const UNKNOWN_MEMBER = 10007; // Discord: this user is not on the server (a 404 can also mean the bot is not on it)
const ADMINISTRATOR = 0x8n;

async function bot(env: Env, path: string) {
  if (!botToken(env)) return {ok: false, status: 0} as DiscordAnswer;
  return discordFetch(env, 'GET', path);
}

// Server details (owner, roles with their Discord permissions), kept a few minutes per Worker instance.
interface Guild {
  ownerId: string;
  name: string;
  icon: string;
  banner: string;
  roles: {id: string; name: string; position: number; color: number; administrator: boolean}[];
}
const guildCache = new Map<string, {value: Guild; until: number}>();
async function guild(env: Env, guildId: string): Promise<Guild | null> {
  const cached = guildCache.get(guildId);
  if (cached && cached.until > Date.now()) return cached.value;
  const [info, roles] = await Promise.all([bot(env, `/guilds/${guildId}`), bot(env, `/guilds/${guildId}/roles`)]);
  if (!info.ok || !roles.ok) return null;
  const value = {
    ownerId: String(info.data.owner_id || ''),
    name: String(info.data.name || ''),
    icon: /^(a_)?[a-f0-9]{32}$/.test(info.data.icon || '') ? info.data.icon : '',
    banner: /^(a_)?[a-f0-9]{32}$/.test(info.data.banner || '') ? info.data.banner : '',
    roles: (roles.data || []).map((role: Row) => ({
      id: String(role.id),
      name: String(role.name),
      position: Number(role.position) || 0,
      color: Number(role.colors?.primary_color ?? role.color) || 0,
      administrator: (BigInt(role.permissions || '0') & ADMINISTRATOR) === ADMINISTRATOR
    }))
  };
  guildCache.set(guildId, {value, until: Date.now() + ADMIN_WRITE_CHECK_EVERY * 1000});
  return value;
}
export const discordGuild = guild;
// The server's roles read again at the next request (a role renamed or created on Discord).
export function forgetGuild(guildId: string) {
  guildCache.delete(guildId);
}

// The logo and banner of the community follow its Discord server: a new icon on Discord replaces the stored one
// (site header, installed app, weekly recap). Only these two keys change, the rest of the appearance stays.
export async function keepDiscordLook(env: Env, community: Community, details: Guild | null) {
  const appearance = community.appearance || {};
  if (!details || (details.icon === (appearance.discordIcon || '') && details.banner === (appearance.discordBanner || ''))) return false;
  community.appearance = {...appearance, discordIcon: details.icon, discordBanner: details.banner};
  await env.DB.prepare(
    "UPDATE communities SET appearance=json_set(COALESCE(appearance,'{}'),'$.discordIcon',?,'$.discordBanner',?) WHERE id=?"
  )
    .bind(details.icon, details.banner, community.id)
    .run();
  return true;
}

// Asks Discord (bot) whether the player is on the server and with which roles; stores the answer.
// Returns the membership row, or null when Discord could not answer (the previous row is kept).
export async function checkMembership(
  env: Env,
  community: Community,
  userId: string,
  {presentationOnly = false} = {}
): Promise<Row | null> {
  const guildId = community.discordGuildId;
  if (!guildId) return null;
  const member = await bot(env, `/guilds/${guildId}/members/${userId}`);
  const time = now();
  // Only Discord's « Unknown Member » means the player is not on the server; any other refusal (bot not on the
  // server, server unknown) says nothing about the player.
  if (member.status === 404 && member.code === UNKNOWN_MEMBER) {
    await env.DB.prepare(
      `INSERT INTO memberships(community_id,user_id,status,checked_at,created_at) VALUES(?,?,'left',?,?)
      ON CONFLICT(community_id,user_id) DO UPDATE SET status='left',discord_roles='[]',discord_admin=0,discord_avatar='',discord_role_color='',checked_at=excluded.checked_at`
    )
      .bind(community.id, userId, time, time)
      .run();
    return {status: 'left', discord_roles: '[]', discord_admin: 0, checked_at: time};
  }
  if (!member.ok) return null;
  const details = await guild(env, guildId);
  if (!presentationOnly) await keepDiscordLook(env, community, details);
  const roles = (member.data?.roles || []).map(String);
  const adminRoles = new Set((details?.roles || []).filter((role: Row) => role.administrator).map((role: Row) => role.id));
  const discordAdmin = details?.ownerId === userId || roles.some((role: Row) => adminRoles.has(role)) ? 1 : 0;
  const nickname = String(member.data?.nick || '').slice(0, 64);
  const avatar = member.data?.user && 'avatar' in member.data.user ? discordAvatarHash(member.data.user.avatar) : null;
  const roleColor = details ? discordRoleColor(details.roles, roles) : null;
  await env.DB.prepare(
    `INSERT INTO memberships(community_id,user_id,discord_roles,nickname,discord_admin,status,checked_at,created_at,discord_avatar,discord_role_color)
      VALUES(?,?,?,?,?,'member',?,?,COALESCE(?,''),COALESCE(?,''))
      ON CONFLICT(community_id,user_id) DO UPDATE SET discord_roles=excluded.discord_roles,nickname=excluded.nickname,
        discord_admin=excluded.discord_admin,status='member',checked_at=excluded.checked_at,
        discord_avatar=COALESCE(?,memberships.discord_avatar),discord_role_color=COALESCE(?,memberships.discord_role_color)`
  )
    .bind(community.id, userId, JSON.stringify(roles), nickname, discordAdmin, time, time, avatar, roleColor, avatar, roleColor)
    .run();
  // His pilot entry here follows his name on this server (nickname, else Discord name).
  if (!presentationOnly)
    await env.DB.prepare(
      `UPDATE participants SET name=COALESCE(NULLIF(?,''),(SELECT name FROM users WHERE id=?)) WHERE community_id=? AND user_id=?`
    )
      .bind(nickname, userId, community.id, userId)
      .run();
  return {status: 'member', discord_roles: JSON.stringify(roles), discord_admin: discordAdmin, checked_at: time};
}

// What each role of a community allows, as recorded.
export async function rolePermissionRows(env: Env, community: Community): Promise<Row[]> {
  return (
    (
      await env.DB.prepare('SELECT discord_role_id, permissions FROM community_role_permissions WHERE community_id=?')
        .bind(community.id)
        .all()
    ).results || []
  );
}
async function rolePermissions(env: Env, community: Community, roles: string[], allowAdmin = true) {
  return permissionsFromRows(community, roles, await rolePermissionRows(env, community), allowAdmin);
}
export function permissionsFromRows(community: Community, roles: string[], rows: Row[], allowAdmin = true) {
  const everyone = community.discordGuildId;
  const byRole = new Map(rows.map((row: Row) => [row.discord_role_id, normalizePermissions(JSON.parse(row.permissions || '[]'))]));
  const granted = new Set(byRole.has(everyone) ? byRole.get(everyone) : DEFAULT_EVERYONE);
  for (const role of roles) for (const permission of byRole.get(role) || []) granted.add(permission);
  if (!allowAdmin) granted.delete('admin');
  const permissions = withImplied(new Set([...granted].filter(isPermission)));
  // Action permissions alone never open the community. An admin always keeps access to configure roles.
  return permissions.has('access') ? permissions : new Set<Permission>();
}

// The organisers of a community: its members whose roles give « Équipages » (or « Administrer »), told on the site
// when a pilot asks for a crew. [{user_id, community_id}]
async function membersAllowed(env: Env, community: Community, allowed: (granted: Set<Permission>) => boolean) {
  const everyone = community.discordGuildId;
  const rows = await rolePermissionRows(env, community);
  const byRole = new Map(rows.map(row => [row.discord_role_id, normalizePermissions(JSON.parse(row.permissions || '[]'))]));
  const base = byRole.has(everyone) ? byRole.get(everyone) : DEFAULT_EVERYONE;
  const members =
    (
      await env.DB.prepare(
        `SELECT user_id, discord_roles, discord_admin FROM memberships WHERE community_id=? AND status='member' AND checked_at>=?`
      )
        .bind(community.id, now() - STALE_ROLES)
        .all()
    ).results || [];
  return members
    .filter(member => {
      if (member.discord_admin) return true;
      const granted = new Set(base);
      for (const role of JSON.parse(member.discord_roles || '[]')) for (const permission of byRole.get(role) || []) granted.add(permission);
      return granted.has('access') && allowed(granted);
    })
    .map(member => ({user_id: member.user_id, community_id: community.id}));
}
export const crewOrganisers = (env: Env, community: Community) =>
  membersAllowed(env, community, granted => granted.has('crews') || granted.has('admin'));
// The administrators of a community (told in the bell when its Discord bot can no longer publish).
export const communityAdmins = (env: Env, community: Community) => membersAllowed(env, community, granted => granted.has('admin'));
// Same rule as communityAdmins across several communities, in two D1 queries instead of two per community.
export async function communityAdminsBatch(env: Env, communities: Community[]): Promise<{user_id: string; community_id: string}[]> {
  if (!communities.length) return [];
  const ids = JSON.stringify(communities.map(item => item.id));
  const [roleResult, memberResult] = await Promise.all([
    env.DB.prepare(
      'SELECT community_id, discord_role_id, permissions FROM community_role_permissions WHERE community_id IN (SELECT value FROM json_each(?))'
    )
      .bind(ids)
      .all(),
    env.DB.prepare(
      `SELECT community_id, user_id, discord_roles, discord_admin FROM memberships
      WHERE community_id IN (SELECT value FROM json_each(?)) AND status='member' AND checked_at>=?`
    )
      .bind(ids, now() - STALE_ROLES)
      .all()
  ]);
  const byCommunity = new Map(communities.map(item => [item.id, item]));
  const rolesByCommunity = new Map<string, Map<string, Permission[]>>();
  for (const row of roleResult.results || []) {
    let map = rolesByCommunity.get(row.community_id);
    if (!map) rolesByCommunity.set(row.community_id, (map = new Map()));
    map.set(row.discord_role_id, normalizePermissions(JSON.parse(row.permissions || '[]')));
  }
  const admins: {user_id: string; community_id: string}[] = [];
  for (const member of memberResult.results || []) {
    const community = byCommunity.get(member.community_id);
    if (!community) continue;
    if (member.discord_admin) {
      admins.push({user_id: member.user_id, community_id: member.community_id});
      continue;
    }
    const byRole = rolesByCommunity.get(community.id);
    const everyone = community.discordGuildId;
    const base = everyone && byRole?.has(everyone) ? byRole.get(everyone)! : DEFAULT_EVERYONE;
    const granted = new Set<Permission>(base);
    for (const role of JSON.parse(member.discord_roles || '[]')) for (const permission of byRole?.get(role) || []) granted.add(permission);
    if (granted.has('access') && granted.has('admin')) admins.push({user_id: member.user_id, community_id: member.community_id});
  }
  return admins;
}

// Permissions of a stored membership (members page).
// `rows`: what the roles allow, when the caller already read it (rolePermissionRows).
export async function memberPermissions(env: Env, community: Community, membership: Row, rows?: Row[]) {
  if (privateDevelopment(env) && membership.user_id && devAccountAllowed(env, membership.user_id)) {
    return new Set(administrators(env).includes(membership.user_id) ? ALL_PERMISSIONS : DEV_TESTER_PERMISSIONS);
  }
  if (membership.discord_admin) return new Set(ALL_PERMISSIONS);
  return permissionsFromRows(community, JSON.parse(membership.discord_roles || '[]'), rows || (await rolePermissionRows(env, community)));
}

// The pilot's permissions in each community where he is a member, read at once (two queries whatever the number
// of communities): Map community id -> {row, permissions}. Only the communities that give him « Accès », and whose roles
// were checked in the last week, as communityAccess asks (a platform manager's access never depends on it).
export async function membershipsPermissions(env: Env, userId: string, {manager = false} = {}) {
  const result = new Map();
  if (!userId) return result;
  // Private DEV testers can see both test communities without Discord membership or roles.
  // Never reuse a Discord administrator flag for their effective permissions.
  if (privateDevelopment(env) && !administrators(env).includes(userId)) {
    if (!devAccountAllowed(env, userId)) return result;
    for (const community of await allCommunities(env)) {
      result.set(community.id, {community, permissions: new Set(DEV_TESTER_PERMISSIONS)});
    }
    return result;
  }
  const checkedSince = manager || administrators(env).includes(userId) ? 0 : now() - STALE_ROLES;
  const rows =
    (
      await env.DB.prepare(
        `SELECT c.*,m.discord_roles,m.discord_admin,m.nickname FROM communities c JOIN memberships m ON m.community_id=c.id WHERE m.user_id=? AND m.status='member' AND m.checked_at>=? ORDER BY c.id`
      )
        .bind(userId, checkedSince)
        .all()
    ).results || [];
  if (!rows.length) return result;
  const roleRows = manager
    ? []
    : (
        await env.DB.prepare(
          'SELECT community_id, discord_role_id, permissions FROM community_role_permissions WHERE community_id IN (SELECT value FROM json_each(?))'
        )
          .bind(JSON.stringify(rows.map(row => row.id)))
          .all()
      ).results || [];
  for (const row of rows) {
    const community = communityFromRow(row);
    const permissions =
      manager || row.discord_admin
        ? new Set(ALL_PERMISSIONS)
        : permissionsFromRows(
            community,
            JSON.parse(row.discord_roles || '[]'),
            roleRows.filter(item => item.community_id === row.id)
          );
    if (permissions.has('access')) result.set(row.id, {row, community, permissions});
  }
  return result;
}

const STALE_ROLES = 7 * 24 * 3600;
// Private DEV bypasses membership for authorization. Refresh only the signed-in, allowlisted
// viewer's presentation data on the relevant screens. Never require Discord for access.
// A failed or empty answer is also throttled, so polling cannot hammer the bot.
const privateIdentityAttempts = new WeakMap();
export async function refreshPrivateDisplayIdentity(env: Env, community: Community, userId: string | undefined) {
  if (!userId || !privateDevelopment(env) || !devAccountAllowed(env, userId) || !community.discordGuildId || !botToken(env) || !env.DB)
    return;
  try {
    let attempts = privateIdentityAttempts.get(env.DB);
    if (!attempts) {
      attempts = new Map();
      privateIdentityAttempts.set(env.DB, attempts);
    }
    const key = community.id + ':' + community.discordGuildId + ':' + userId,
      time = now();
    if ((attempts.get(key) || 0) > time) return;
    for (const [k, until] of attempts) if (until <= time) attempts.delete(k);
    if (attempts.size >= 100) attempts.delete(attempts.keys().next().value);
    attempts.set(key, time + VISIT_CHECK_EVERY);
    const saved = await env.DB.prepare(
      'SELECT checked_at,discord_avatar,discord_role_color,status FROM memberships WHERE community_id=? AND user_id=?'
    )
      .bind(community.id, userId)
      .first();
    // Existing rows may predate the avatar migration, so do not treat empty fields as filled.
    if (
      saved &&
      saved.checked_at > time - VISIT_CHECK_EVERY &&
      (saved.status === 'left' || saved.discord_avatar || saved.discord_role_color)
    )
      return;
    await checkMembership(env, community, userId, {presentationOnly: true});
  } catch {
    /* Identity decoration is optional, even when Discord or D1 is unavailable. */
  }
}

// Access of the actor to the community: {status, permissions, manager}.
//   status: 'member' (access), 'anonymous' (not signed in), 'not-member' (not on the Discord server),
//   'forbidden' (member without site access), 'unavailable' (the server or the bot cannot be checked).
export interface Access {
  status: string;
  permissions: Set<Permission>;
  manager: boolean;
}
// Checks under way after the answer, by community and player: the page's other requests do not start them again.
const laterChecks = new Map<string, number>();
function checkLater(env: Env, community: Community, userId: string, later: (work: Promise<unknown>) => void) {
  const key = `${community.id}:${userId}`,
    time = now();
  if ((laterChecks.get(key) || 0) > time) return;
  if (laterChecks.size >= 500) laterChecks.clear();
  laterChecks.set(key, time + LATER_CHECK_PAUSE);
  later(checkMembership(env, community, userId).catch(() => null));
}

// later (ctx.waitUntil): a member who already has « Accès » does not wait for Discord to open a page. His roles are
// asked after the answer and count at the next one (Nathan 2026-12-25).
export async function communityAccess(
  env: Env,
  actor: Actor,
  community: Community,
  {open = false, write = false, later}: {open?: boolean; write?: boolean; later?: (work: Promise<unknown>) => void} = {}
): Promise<Access> {
  const none = (status: string): Access => ({status, permissions: new Set(), manager: false});
  if (privateDevelopment(env)) {
    if (!actor.user) return none('anonymous');
    if (!devAccountAllowed(env, actor.user.id)) return none('forbidden');
    const manager = administrators(env).includes(actor.user.id);
    return {status: 'member', permissions: new Set(manager ? ALL_PERMISSIONS : DEV_TESTER_PERMISSIONS), manager};
  }
  const manager = Boolean(actor.user) && administrators(env).includes(actor.user!.id);
  // Showcase (main address): everyone looks, signed in or not; only the platform managers change it.
  if (open) return manager ? {status: 'member', permissions: new Set(ALL_PERMISSIONS), manager} : none('member');
  if (!actor.user) return none('anonymous');
  if (!community.discordGuildId) return manager ? {status: 'member', permissions: new Set(ALL_PERMISSIONS), manager} : none('unavailable');
  let membership = await env.DB.prepare('SELECT * FROM memberships WHERE community_id=? AND user_id=?')
    .bind(community.id, actor.user.id)
    .first();
  // Managers are checked too (to appear on the members page when they are on the server), but their access never depends on it.
  // Discord not answering: the roles known last time stay (never an error for a member already checked).
  const recheck = membership?.status === 'member' ? VISIT_CHECK_EVERY : NOT_MEMBER_CHECK_EVERY;
  const savedRoles = (row: Row) => JSON.parse(row.discord_roles || '[]');
  const permissionsFor = (row: Row) => (row.discord_admin ? new Set(ALL_PERMISSIONS) : rolePermissions(env, community, savedRoles(row)));
  let checked = false;
  if (!membership || membership.checked_at < now() - recheck) {
    if (later && !write && membership?.status === 'member' && membership.checked_at > now() - LATER_CHECK_MAX_AGE) {
      const known = manager ? new Set(ALL_PERMISSIONS) : await permissionsFor(membership);
      if (known.has('access')) {
        checkLater(env, community, actor.user.id, later);
        return {status: 'member', permissions: known, manager};
      }
    }
    checked = true;
    membership =
      (await checkMembership(env, community, actor.user.id).catch(error => {
        if (!manager && !membership) throw error;
        return null;
      })) || membership;
  }
  if (manager) return {status: 'member', permissions: new Set(ALL_PERMISSIONS), manager};
  // ...but not forever: roles nobody could check for a week (bot removed, Discord refusing) no longer open the site.
  if (!membership || membership.checked_at < now() - STALE_ROLES) return none('unavailable');
  if (membership.status !== 'member') return none('not-member');
  let permissions = await permissionsFor(membership);
  if (write && permissions.has('admin') && membership.checked_at < now() - ADMIN_WRITE_CHECK_EVERY) {
    const fresh = checked ? null : await checkMembership(env, community, actor.user.id).catch(() => null);
    if (fresh?.status === 'left') return none('not-member');
    permissions = fresh ? await permissionsFor(fresh) : await rolePermissions(env, community, savedRoles(membership), false);
  }
  return permissions.has('access') ? {status: 'member', permissions, manager: false} : none('forbidden');
}

// « Voir comme » (front/view-as.ts): a platform manager looks at one community with the rights of one of its roles, never
// as a member of it. Only read: every change is refused as soon as the request says so (server/worker.ts).
const VIEW_HEADER = 'X-EM-View';
const VIEW_ROLES: Record<string, (granted: Set<Permission>) => boolean> = {
  pilote: granted => !granted.has('crews') && !granted.has('admin'),
  responsable: granted => granted.has('crews') && !granted.has('admin'),
  admin: granted => granted.has('admin')
};
export const isViewing = (request: Request) => request.headers.has(VIEW_HEADER);
export const viewedRole = (request: Request) => {
  const role = request.headers.get(VIEW_HEADER) || '';
  return Object.hasOwn(VIEW_ROLES, role) ? role : '';
};
// The rights most of its pilots (or organisers) really have; the usual ones when nobody has this role yet.
export async function roleAccess(env: Env, community: Community, role: string): Promise<Access> {
  const access = (permissions: Iterable<Permission>): Access => ({status: 'member', permissions: new Set(permissions), manager: false});
  if (role === 'admin') return access(ALL_PERMISSIONS);
  const [rights, members] = await Promise.all([
    env.DB.prepare('SELECT discord_role_id, permissions FROM community_role_permissions WHERE community_id=?').bind(community.id).all(),
    env.DB.prepare(
      "SELECT discord_roles, COUNT(*) AS total FROM memberships WHERE community_id=? AND status='member' AND discord_admin=0 GROUP BY discord_roles"
    )
      .bind(community.id)
      .all()
  ]);
  const found = new Map<string, {permissions: Set<Permission>; total: number}>();
  for (const {discord_roles, total} of members.results || []) {
    const permissions = permissionsFromRows(community, JSON.parse(discord_roles || '[]'), rights.results || []);
    if (!permissions.has('access') || !VIEW_ROLES[role](permissions)) continue;
    const key = [...permissions].sort().join();
    found.set(key, {permissions, total: total + (found.get(key)?.total || 0)});
  }
  const usual = [...found.values()].sort((x, y) => y.total - x.total)[0];
  return access(usual?.permissions || ['access', ...DEFAULT_EVERYONE, ...(role === 'responsable' ? (['crews'] as const) : [])]);
}
// The communities the reader sees, with his rights in each: only the one he looks at during « Voir comme ».
export const readerPermissions = async (env: Env, actor: Actor): Promise<Map<string, Row>> =>
  actor.viewing || membershipsPermissions(env, actor.user?.id || '', {manager: actor.manager});

export function requirePermission(
  actor: Actor,
  permission: Permission,
  message = 'Tu n’as pas l’autorisation de faire cette action dans cette communauté.'
) {
  if (!actor.user) fail(401, 'Connecte-toi avec Discord.');
  if (!actor.permissions?.has(permission)) fail(403, message);
}

// Role shown on the site (account menu), from the permissions in this community.
export function displayRole(access: Access): string {
  if (access.permissions.has('admin')) return 'admin';
  return 'pilot';
}

// At sign-in: the communities of the platform the player was never checked in (one bot call each, once), so
// « Mes communautés » lists all theirs without having to open each site first.
export async function discoverMemberships(env: Env, communities: Community[], userId: string, limit = 15) {
  const known = new Set(
    ((await env.DB.prepare('SELECT community_id FROM memberships WHERE user_id=?').bind(userId).all()).results || []).map(
      row => row.community_id
    )
  );
  const unknown = communities.filter((community: Community) => community.discordGuildId && !known.has(community.id)).slice(0, limit);
  await Promise.all(unknown.map((community: Community) => checkMembership(env, community, userId).catch(() => null)));
  return unknown.length;
}

// Daily task: memberships not checked for a day are checked again (a few at a time).
// Administration → Membres → « Actualiser depuis Discord »: the members of one community checked now, the
// longest unchecked first (a request may call Discord 50 times at most).
export async function refreshCommunityMembers(env: Env, community: Community, limit = 40) {
  if (!community.discordGuildId) return 0;
  forgetGuild(community.discordGuildId);
  const rows =
    (
      await env.DB.prepare(`SELECT user_id FROM memberships WHERE community_id=? AND status='member' ORDER BY checked_at LIMIT ?`)
        .bind(community.id, limit)
        .all()
    ).results || [];
  let checked = 0;
  for (const row of rows) if (await checkMembership(env, community, row.user_id).catch(() => null)) checked++;
  return checked;
}

// The communities take turns, and the members nobody could check for a week (no access any more, checked again at their
// next visit) come last: a server the bot has left never holds up the members of the others.
export async function refreshMemberships(env: Env, communities: Community[], limit = 40) {
  const byId = new Map(
    communities.filter((community: Community) => community.discordGuildId).map((community: Community) => [community.id, community])
  );
  if (!byId.size) return 0;
  const rows =
    (
      await env.DB.prepare(
        `SELECT community_id, user_id FROM memberships WHERE status='member' AND checked_at < ?
    ORDER BY checked_at < ?, ROW_NUMBER() OVER (PARTITION BY community_id, checked_at < ? ORDER BY checked_at), checked_at LIMIT ?`
      )
        .bind(now() - CHECK_EVERY, now() - STALE_ROLES, now() - STALE_ROLES, limit)
        .all()
    ).results || [];
  let checked = 0;
  for (const row of rows) {
    const community = byId.get(row.community_id);
    if (community && (await checkMembership(env, community, row.user_id))) checked++;
  }
  return checked;
}
