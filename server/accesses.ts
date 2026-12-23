// « Rôles et membres » (administration): the Discord roles with the same rights are kept together in one access, with a
// name (« Pilote », « Responsable »…). The rights stay saved role by role (community_role_permissions, read by
// server/access.ts); an access is only the group of the roles whose rights are the same, and its name.
// When the bot passes, it checks that these roles are still the same on Discord (renamed, deleted, administrator).
import type {ApiCall, Community, Env, Row} from './types.ts';
import {
  communityAdmins,
  discordGuild,
  normalizePermissions,
  permissionsFromRows,
  requirePermission,
  checkMembership,
  PERMISSIONS,
  DEFAULT_EVERYONE,
  type Permission
} from './access.ts';
import {body, fail, json, now, text} from './core.ts';
import {soloRacesEnabled} from './community.ts';
import {combosEnabled} from './combos.ts';
import {isDevelopment} from './dev-environment.ts';
import {tdzOnly} from '../shared/catalog.ts';
import {notify} from './notifications.ts';

// The rights the administration shows: those of a module only while it is on. The others are kept as they are.
export function shownPermissions(env: Env, community: Community): Permission[] {
  const tdz = tdzOnly(community, isDevelopment(env)) && soloRacesEnabled(env, community);
  return PERMISSIONS.filter(permission =>
    permission === 'combos' ? combosEnabled(community) : ['solo_open', 'solo_safe', 'time_attack'].includes(permission) ? tdz : true
  );
}
// What a role really brings, always written the same way: « Administrer » is everything, SAFE brings OPEN too, and
// without the entry to the site there is no access at all.
export function accessRights(permissions: Permission[], shown: Permission[]): Permission[] {
  if (!permissions.includes('access')) return [];
  if (permissions.includes('admin')) return ['access', 'admin'];
  return shown.filter(permission => permissions.includes(permission) || (permission === 'solo_open' && permissions.includes('solo_safe')));
}
const keyOf = (rights: Permission[]) => (rights.length ? JSON.stringify(rights) : '');

const RIGHT_NAMES: Partial<Record<Permission, string>> = {
  endurance: 'Endurances',
  solo_open: 'Events OPEN',
  solo_safe: 'Events SAFE',
  crews: 'Équipages',
  combos: 'Plugin SimHub',
  time_attack: 'Time Attack'
};
const standardName = (rights: Permission[]) =>
  rights.includes('admin')
    ? 'Admin'
    : rights.includes('crews')
      ? 'Responsable'
      : rights.includes('solo_safe')
        ? 'Pilote SAFE'
        : rights.length > 1
          ? 'Pilote'
          : 'Visiteur';
// The accesses offered to everyone, even before a role is in them.
const standards = (shown: Permission[]) => {
  const has = (list: Permission[]) => shown.filter(permission => list.includes(permission));
  return [
    has(['access', 'endurance', 'solo_open']),
    ...(shown.includes('solo_safe') ? [has(['access', 'endurance', 'solo_open', 'solo_safe'])] : []),
    has(['access', 'endurance', 'solo_open', 'crews']),
    ['access', 'admin'] as Permission[]
  ];
};

export interface AccessGroup {
  id: string;
  name: string;
  rights: Permission[];
  roles: string[];
  custom: boolean;
}
// roles: [{id, permissions}]; names: the rows of community_accesses.
export function accessGroups(roles: Row[], names: Row[], shown: Permission[]): AccessGroup[] {
  const groups = new Map<string, AccessGroup>();
  const add = (rights: Permission[]) => {
    const id = keyOf(rights);
    if (!groups.has(id)) groups.set(id, {id, name: '', rights, roles: [], custom: false});
    return groups.get(id)!;
  };
  for (const role of roles) {
    const rights = accessRights(role.permissions, shown);
    if (rights.length) add(rights).roles.push(role.id);
  }
  for (const row of names) {
    const rights = accessRights(normalizePermissions(JSON.parse(row.rights)), shown);
    if (rights.length) Object.assign(add(rights), {name: row.name, custom: true});
  }
  for (const rights of standards(shown))
    if (![...groups.values()].some(group => standardName(group.rights) === standardName(rights))) add(rights);
  const list = [...groups.values()].sort(
    (a, b) => Number(a.rights.includes('admin')) - Number(b.rights.includes('admin')) || a.rights.length - b.rights.length
  );
  const taken = new Set(list.map(group => group.name).filter(Boolean));
  for (const group of list) {
    if (group.name) continue;
    const base = standardName(group.rights);
    const usual = standards(shown).find(rights => standardName(rights) === base) || [];
    const more = group.rights.filter(right => !usual.includes(right) && RIGHT_NAMES[right]).map(right => RIGHT_NAMES[right]),
      less = usual.filter(right => !group.rights.includes(right) && RIGHT_NAMES[right]).map(right => `sans ${RIGHT_NAMES[right]}`);
    const wanted = [base, ...more, ...less].join(' · ');
    let name = wanted;
    for (let count = 2; taken.has(name); count++) name = `${wanted} ${count}`;
    taken.add(name);
    group.name = name;
  }
  return list;
}

const savedRoles = async (env: Env, community: Community) =>
  (
    await env.DB.prepare(
      'SELECT discord_role_id, permissions, role_name, role_admin, change FROM community_role_permissions WHERE community_id=?'
    )
      .bind(community.id)
      .all()
  ).results || [];

// For the page: the roles of the server with their rights, the accesses, and the roles that changed on Discord.
export async function accessSettings(env: Env, community: Community) {
  const discord = community.discordGuildId ? await discordGuild(env, community.discordGuildId) : null;
  if (discord) await checkRoles(env, community, discord);
  const [rows, names] = await Promise.all([
    savedRoles(env, community),
    env.DB.prepare('SELECT rights, name FROM community_accesses WHERE community_id=?').bind(community.id).all()
  ]);
  const saved = new Map(rows.map(row => [row.discord_role_id, row]));
  const roles = [...(discord?.roles || [])]
    .sort((a, b) => b.position - a.position)
    .map(role => {
      const everyone = role.id === community.discordGuildId;
      return {
        id: role.id,
        name: everyone ? '@everyone' : role.name,
        color: role.color ? `#${role.color.toString(16).padStart(6, '0')}` : null,
        administrator: role.administrator,
        permissions: saved.has(role.id)
          ? normalizePermissions(JSON.parse(saved.get(role.id)!.permissions || '[]'))
          : everyone
            ? [...DEFAULT_EVERYONE]
            : []
      };
    });
  const shown = shownPermissions(env, community);
  const accesses = accessGroups(
    roles.filter(role => !role.administrator),
    names.results || [],
    shown
  );
  return {
    discord,
    roles,
    permissions: shown,
    accesses,
    roleChanges: rows
      .filter(row => row.change)
      .map(row => ({id: row.discord_role_id, name: row.role_name || '', ...(JSON.parse(row.change) as Row)}))
  };
}

// The roles that give something, compared with the server. A change is kept until an admin has seen it.
// Returns the sentences to tell, for the changes never told before.
async function checkRoles(env: Env, community: Community, discord: NonNullable<Awaited<ReturnType<typeof discordGuild>>>) {
  const found: string[] = [],
    statements = [];
  const byId = new Map(discord.roles.map(role => [role.id, role]));
  for (const row of await savedRoles(env, community)) {
    if (row.discord_role_id === community.discordGuildId || !JSON.parse(row.permissions || '[]').length) continue;
    const role = byId.get(row.discord_role_id),
      before = row.change ? JSON.parse(row.change) : null;
    let change: Row | null = null;
    if (!role) {
      if (before?.kind === 'deleted') continue;
      change = {kind: 'deleted'};
      found.push(row.role_name ? `« ${row.role_name} » est supprimé` : 'un rôle est supprimé');
    } else {
      const same = row.role_name === role.name && Number(row.role_admin) === Number(role.administrator);
      if (same && before?.kind !== 'deleted') continue;
      if (row.role_name && row.role_name !== role.name) {
        change = {kind: 'renamed', from: before?.kind === 'renamed' ? before.from : row.role_name};
        found.push(`« ${row.role_name} » s’appelle maintenant « ${role.name} »`);
      }
      if (row.role_admin === 0 && role.administrator) {
        change = {kind: 'admin'};
        found.push(`« ${role.name} » est devenu administrateur`);
      }
    }
    statements.push(
      env.DB.prepare(
        'UPDATE community_role_permissions SET role_name=?,role_admin=?,change=? WHERE community_id=? AND discord_role_id=?'
      ).bind(
        role?.name ?? row.role_name,
        role ? Number(role.administrator) : row.role_admin,
        change ? JSON.stringify(change) : before && before.kind !== 'deleted' ? row.change : null,
        community.id,
        row.discord_role_id
      )
    );
  }
  for (let start = 0; start < statements.length; start += 50) await env.DB.batch(statements.slice(start, start + 50));
  return found;
}
// The bot's round (every hour, server/worker-with-migrations.ts): the admins are told once in the bell.
export async function checkAccessRoles(env: Env, communities: Community[]) {
  for (const community of communities) {
    if (!community.discordGuildId) continue;
    try {
      const discord = await discordGuild(env, community.discordGuildId);
      const found = discord ? await checkRoles(env, community, discord) : [];
      if (found.length)
        await notify(
          env,
          await communityAdmins(env, community),
          'roles_changed',
          {id: null, name: '', community_id: community.id},
          {message: `${found.slice(0, 3).join(', ')}${found.length > 3 ? '…' : ''}.`}
        );
    } catch (error) {
      console.error('Role check failed', error instanceof Error ? error.message.slice(0, 80) : 'unknown');
    }
  }
}

// An admin never takes the administration away from himself: nobody could give it back from the page.
async function keepsAdmin({env, actor, community}: ApiCall, changed: Map<string, Permission[]>) {
  if (actor.manager) return;
  const member = await env.DB.prepare('SELECT discord_roles, discord_admin FROM memberships WHERE community_id=? AND user_id=?')
    .bind(community.id, actor.user!.id)
    .first();
  if (!member || member.discord_admin) return;
  const rows = (await savedRoles(env, community)).filter(row => !changed.has(row.discord_role_id));
  for (const [id, permissions] of changed) rows.push({discord_role_id: id, permissions: JSON.stringify(permissions)});
  if (!permissionsFromRows(community, JSON.parse(member.discord_roles || '[]'), rows).has('admin'))
    fail(400, 'Tu perdrais ton propre accès à l’administration.');
}
const saveRole = (env: Env, community: Community, role: {id: string; name: string; administrator: boolean}, permissions: Permission[]) =>
  env.DB.prepare(
    `INSERT INTO community_role_permissions(community_id,discord_role_id,permissions,updated_at,role_name,role_admin) VALUES(?,?,?,?,?,?)
      ON CONFLICT(community_id,discord_role_id) DO UPDATE SET permissions=excluded.permissions,updated_at=excluded.updated_at,
        role_name=excluded.role_name,role_admin=excluded.role_admin,change=NULL`
  ).bind(community.id, role.id, JSON.stringify(permissions), now(), role.name, Number(role.administrator));

const readRights = (value: unknown, shown: Permission[]) => {
  if (!Array.isArray(value) || value.some(permission => !PERMISSIONS.includes(permission))) fail(400, 'Autorisations invalides.');
  return accessRights(value as Permission[], shown);
};

// Answers the request when it is about the accesses, else null.
export async function accessesApi(call: ApiCall) {
  const {path, method, request, env, actor, community} = call;
  const shown = shownPermissions(env, community);
  const roleOf = async (id: string) => {
    const discord = community.discordGuildId ? await discordGuild(env, community.discordGuildId) : null;
    return discord?.roles.find(role => role.id === id) || fail(404, 'Ce rôle n’existe pas sur le serveur Discord de la communauté.');
  };
  // The rights not shown (a module that is off) stay on the role.
  const withHidden = (current: Permission[], rights: Permission[]) =>
    PERMISSIONS.filter(permission => (shown.includes(permission) ? rights.includes(permission) : current.includes(permission)));

  // One role: its exact permissions, or the rights of the access it is put in (`rights`, empty for none).
  const one = path.match(/^\/api\/community\/roles\/(\d{15,22})$/);
  if (one && method === 'PUT') {
    requirePermission(actor, 'admin');
    const input = await body(request),
      role = await roleOf(one[1]);
    const row = (await savedRoles(env, community)).find(item => item.discord_role_id === role.id);
    const before = row
      ? normalizePermissions(JSON.parse(row.permissions || '[]'))
      : role.id === community.discordGuildId
        ? [...DEFAULT_EVERYONE]
        : [];
    let permissions: Permission[];
    if (input.rights !== undefined) permissions = withHidden(before, readRights(input.rights, shown));
    else {
      readRights(input.permissions, shown);
      permissions = [...new Set(input.permissions as Permission[])];
    }
    await keepsAdmin(call, new Map([[role.id, permissions]]));
    await saveRole(env, community, role, permissions).run();
    return json({ok: true, before});
  }
  // « C’est vu »: a role renamed or become administrator stays where it is; a deleted one goes.
  const seen = path.match(/^\/api\/community\/roles\/(\d{15,22})\/seen$/);
  if (seen && method === 'POST') {
    requirePermission(actor, 'admin');
    await env.DB.batch([
      env.DB.prepare(
        "DELETE FROM community_role_permissions WHERE community_id=? AND discord_role_id=? AND json_extract(change,'$.kind')='deleted'"
      ).bind(community.id, seen[1]),
      env.DB.prepare('UPDATE community_role_permissions SET change=NULL WHERE community_id=? AND discord_role_id=?').bind(
        community.id,
        seen[1]
      )
    ]);
    return json({ok: true});
  }
  // An access: made, renamed, or its rights changed for all its roles at once. from: its rights before.
  if (path === '/api/community/accesses' && ['PUT', 'DELETE'].includes(method)) {
    requirePermission(actor, 'admin');
    const input = await body(request);
    const {accesses, roles} = await accessSettings(env, community);
    const from = input.from ? accesses.find(access => access.id === input.from) || fail(404, 'Cet accès n’existe plus.') : null;
    const names =
      (await env.DB.prepare('SELECT rights FROM community_accesses WHERE community_id=?').bind(community.id).all()).results || [];
    // The names saved for these rights, whatever the modules on when they were given.
    const forget = names
      .filter(row => from && keyOf(accessRights(normalizePermissions(JSON.parse(row.rights)), shown)) === from.id)
      .map(row => env.DB.prepare('DELETE FROM community_accesses WHERE community_id=? AND rights=?').bind(community.id, row.rights));
    if (method === 'DELETE') {
      if (!from) fail(404, 'Cet accès n’existe plus.');
      if (from!.roles.length) fail(409, 'Range d’abord ses rôles dans un autre accès.');
      if (forget.length) await env.DB.batch(forget);
      return json({ok: true});
    }
    const name = text(input.name, 40, 'Nom'),
      rights = readRights(input.rights, shown),
      id = keyOf(rights);
    if (!id) fail(400, 'Un accès ouvre au moins le site.');
    const twin = accesses.find(access => access.id === id && access.id !== from?.id);
    // A standard access still empty gives way to the one being made.
    if (twin && (twin.roles.length || twin.custom)) fail(409, `« ${twin.name} » permet déjà exactement ça : glisse les rôles dedans.`);
    if (accesses.some(access => access !== from && access !== twin && access.name.toLowerCase() === name.toLowerCase()))
      fail(409, 'Un autre accès porte déjà ce nom.');
    const changed = new Map(
      from && from.id !== id
        ? from.roles.map(roleId => [roleId, withHidden(roles.find(role => role.id === roleId)!.permissions, rights)])
        : []
    );
    if (changed.size) await keepsAdmin(call, changed);
    await env.DB.batch([
      ...forget,
      env.DB.prepare(
        'INSERT INTO community_accesses(community_id,rights,name) VALUES(?,?,?) ON CONFLICT(community_id,rights) DO UPDATE SET name=excluded.name'
      ).bind(community.id, id, name),
      ...[...changed].map(([roleId, permissions]) =>
        saveRole(
          env,
          community,
          roles.find(role => role.id === roleId)!,
          permissions
        )
      )
    ]);
    return json({ok: true, id});
  }
  // « Relire ses rôles »: one member asked again to Discord.
  const member = path.match(/^\/api\/members\/(\d{15,22})\/refresh$/);
  if (member && method === 'POST') {
    requirePermission(actor, 'admin');
    const known = await env.DB.prepare('SELECT 1 FROM memberships WHERE community_id=? AND user_id=?')
      .bind(community.id, member[1])
      .first();
    if (!known) fail(404, 'Membre introuvable.');
    if (!(await checkMembership(env, community, member[1]))) fail(502, 'Discord ne répond pas. Réessaie dans un instant.');
    return json({ok: true});
  }
  return null;
}
