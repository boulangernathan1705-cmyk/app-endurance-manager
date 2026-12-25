import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import {
  communityAccess,
  refreshMemberships,
  discoverMemberships,
  refreshCommunityMembers,
  refreshPrivateDisplayIdentity,
  forgetGuild,
  PERMISSIONS,
  ALL_PERMISSIONS,
  DEFAULT_EVERYONE
} from '../server/access.ts';
import worker from '../server/worker.ts';
import {appearanceOf} from '../server/community.ts';
import {GUILD, ORGA_ROLE, SAFE_ROLE, DEV_COMMUNITY, linkTestServer} from './fixtures/discord-server.ts';

// Access through the community's Discord server, with a fake Discord answering the bot like the real one.
const ROOT = 'https://site.example',
  MANAGER = '111111111111111111',
  PILOT = '222222222222222222',
  OWNER = '333333333333333333',
  BOSS = '444444444444444444';
const ADMIN_ROLE = '900000000000000010';
test('retired themes do not affect the original appearance; pre-existing custom accents remain valid', () => {
  assert.equal(appearanceOf({appearance: {palette: 'ferrari', accent: '#d92a27', defaultMode: 'light'}} as any).accent, null);
  assert.equal(appearanceOf({appearance: {accent: '#ff8800'}} as any).accent, '#ff8800');
  assert.equal(appearanceOf({appearance: {}} as any).accent, null);
});
const MIGRATIONS = readdirSync(new URL('../migrations/', import.meta.url))
  .filter(name => name.endsWith('.sql'))
  .sort();
class D1 {
  db: any;
  constructor() {
    this.db = new DatabaseSync(':memory:');
    this.db.exec('PRAGMA foreign_keys=ON;');
    for (const file of MIGRATIONS) this.db.exec(readFileSync(new URL(`../migrations/${file}`, import.meta.url), 'utf8'));
  }
  prepare(sql) {
    const self = this;
    return {
      params: [],
      bind(...params) {
        this.params = params;
        return this;
      },
      async first() {
        return self.db.prepare(sql).get(...this.params) || null;
      },
      async all() {
        return {results: self.db.prepare(sql).all(...this.params)};
      },
      async run() {
        const result = self.db.prepare(sql).run(...this.params);
        return {meta: {changes: Number(result.changes)}};
      }
    };
  }
  async batch(statements) {
    this.db.exec('BEGIN');
    try {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      this.db.exec('COMMIT');
      return results;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
}

// Fake Discord server: members and their roles; calls are counted.
function fakeDiscord(t, members, {down = false} = {}) {
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, options: any = {}) => {
    const path = String(url).replace('https://discord.com/api/v10', '');
    calls.push(path);
    assert.equal(options.headers?.Authorization, 'Bot test-bot', 'the bot token is used');
    if (down) return new Response('{}', {status: 500});
    if (path === `/guilds/${GUILD}`)
      return Response.json({id: GUILD, name: 'Serveur test', owner_id: OWNER, icon: '0123456789abcdef0123456789abcdef', banner: null});
    if (path === `/guilds/${GUILD}/roles`)
      return Response.json([
        {id: GUILD, name: '@everyone', permissions: '0', position: 0},
        {id: ORGA_ROLE, name: 'Orga', permissions: '0', position: 2},
        {id: SAFE_ROLE, name: 'Safe', permissions: '0', position: 1},
        {id: ADMIN_ROLE, name: 'Staff', permissions: '8', position: 3}
      ]);
    const member = path.match(new RegExp(`^/guilds/${GUILD}/members/(\\d+)$`));
    if (member)
      return members[member[1]]
        ? Response.json({user: {id: member[1]}, roles: members[member[1]], nick: 'Pseudo ' + member[1].slice(0, 3)})
        : new Response(JSON.stringify({code: 10007}), {status: 404});
    return new Response('{}', {status: 404});
  };
  t.after(() => {
    globalThis.fetch = realFetch;
  });
  return calls;
}
function setup() {
  const DB = new D1();
  linkTestServer(DB.db);
  for (const id of [MANAGER, PILOT, OWNER, BOSS, '555555555555555555'])
    DB.db.prepare('INSERT INTO users(id,name,created_at) VALUES(?,?,0)').run(id, 'Joueur ' + id.slice(0, 3));
  const env: any = {
    DB,
    APP_ORIGIN: ROOT,
    ADMIN_DISCORD_IDS: MANAGER,
    DISCORD_BOT_TOKEN: 'test-bot',
    DISCORD_CLIENT_ID: 'app-id',
    DISCORD_CLIENT_SECRET: 'secret'
  };
  const community: any = {id: DEV_COMMUNITY, slug: 'commu-dev', name: 'Commu Dev', discordGuildId: GUILD, modules: {}};
  return {DB, env, community};
}
const accessOf = (env, community, id) => communityAccess(env, {user: id ? ({id} as any) : null}, community);

test('members get the permissions of their Discord roles; others get nothing', async t => {
  const {env, community} = setup();
  const calls = fakeDiscord(t, {[PILOT]: [], [BOSS]: [ORGA_ROLE, SAFE_ROLE]});
  assert.equal((await accessOf(env, community, null)).status, 'anonymous');
  const pilot = await accessOf(env, community, PILOT);
  assert.equal(pilot.status, 'member');
  assert.deepEqual([...pilot.permissions].sort(), ['access', ...DEFAULT_EVERYONE].sort(), '@everyone explicitly grants site access');
  const boss = await accessOf(env, community, BOSS);
  assert.ok(
    ['admin', 'crews', 'solo_safe', 'endurance'].every(p => boss.permissions.has(p as any)),
    'roles add up'
  );
  assert.ok(
    ['create_race', 'manage_races', 'manage_registrations'].every(p => boss.permissions.has(p as any)),
    'administering brings creating races and entering any pilot'
  );
  const stranger = await accessOf(env, community, '555555555555555555');
  assert.equal(stranger.status, 'not-member');
  assert.equal(stranger.permissions.size, 0);
  // The player's other servers are never asked: only this server.
  assert.ok(calls.every(path => path.startsWith(`/guilds/${GUILD}`)));
});

test('the owner of the server and roles with the Discord "Administrator" permission can do everything', async t => {
  const {env, community} = setup();
  fakeDiscord(t, {[OWNER]: [], [BOSS]: [ADMIN_ROLE]});
  for (const id of [OWNER, BOSS])
    assert.deepEqual([...(await accessOf(env, community, id)).permissions].sort(), [...ALL_PERMISSIONS].sort(), id);
});

test('platform managers enter every community; no server or no bot answer means no access', async t => {
  const {env, community} = setup();
  fakeDiscord(t, {}, {down: true});
  const manager = await accessOf(env, community, MANAGER);
  assert.equal(manager.manager, true);
  assert.equal(manager.permissions.size, ALL_PERMISSIONS.length);
  assert.equal((await accessOf(env, community, PILOT)).status, 'unavailable', 'Discord down and never checked: closed');
  assert.equal((await accessOf(env, {...community, discordGuildId: null}, PILOT)).status, 'unavailable', 'no server linked: closed');
});

test('memberships are checked at most once a day; leaving the server or losing a role is followed', async t => {
  const {DB, env, community} = setup();
  const members = {[PILOT]: [ORGA_ROLE]};
  const calls = fakeDiscord(t, members);
  assert.ok((await accessOf(env, community, PILOT)).permissions.has('create_race'));
  const count = calls.length;
  await accessOf(env, community, PILOT);
  assert.equal(calls.length, count, 'fresh check: Discord is not asked again');
  // A day later the daily task checks again: the role was removed, then the player left.
  members[PILOT] = [];
  DB.db.prepare('UPDATE memberships SET checked_at=checked_at-90000').run();
  assert.equal(await refreshMemberships(env, [community]), 1);
  assert.ok(!(await accessOf(env, community, PILOT)).permissions.has('create_race'));
  delete members[PILOT];
  DB.db.prepare('UPDATE memberships SET checked_at=checked_at-90000').run();
  assert.equal((await accessOf(env, community, PILOT)).status, 'not-member');
  assert.equal(DB.db.prepare('SELECT status FROM memberships WHERE user_id=?').get(PILOT).status, 'left');
});

test('bot not yet on the server: nobody is marked as gone; a player who joins gets in a minute later', async t => {
  const {DB, env, community} = setup();
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({code: 10004, message: 'Unknown Guild'}), {status: 404});
  t.after(() => {
    globalThis.fetch = realFetch;
  });
  assert.equal((await accessOf(env, community, PILOT)).status, 'unavailable');
  assert.equal(DB.db.prepare('SELECT COUNT(*) n FROM memberships WHERE user_id=?').get(PILOT).n, 0, 'no « left » stored');
  // Not on the server, then joins: the next visit a minute later lets them in (not 10 minutes later).
  const members = {};
  fakeDiscord(t, members);
  assert.equal((await accessOf(env, community, PILOT)).status, 'not-member');
  members[PILOT] = [];
  DB.db.prepare('UPDATE memberships SET checked_at=checked_at-61').run();
  assert.equal((await accessOf(env, community, PILOT)).status, 'member');
});

test('at sign-in, the communities never checked are asked once, so « Mes communautés » lists them all', async t => {
  const {DB, env, community} = setup();
  const calls = fakeDiscord(t, {[PILOT]: []});
  const other = {...community, id: 'c-other', discordGuildId: '900000000000000099'};
  assert.equal(
    await discoverMemberships(env, [community, other, {...community, id: 'c-none', discordGuildId: null}], PILOT),
    2,
    'only communities with a Discord server'
  );
  assert.equal(
    DB.db.prepare('SELECT status FROM memberships WHERE user_id=? AND community_id=?').get(PILOT, DEV_COMMUNITY).status,
    'member'
  );
  const count = calls.length;
  assert.equal(await discoverMemberships(env, [community], PILOT), 0, 'already known: Discord is not asked again');
  assert.equal(calls.length, count);
});

test('a community admin sets what each Discord role allows, "@everyone" included', async t => {
  const {DB, env, community} = setup();
  fakeDiscord(t, {[PILOT]: [SAFE_ROLE]});
  DB.db
    .prepare('INSERT OR REPLACE INTO community_role_permissions(community_id,discord_role_id,permissions,updated_at) VALUES(?,?,?,0)')
    .run(DEV_COMMUNITY, GUILD, JSON.stringify(['access', 'register', 'not-a-permission']));
  assert.deepEqual(
    [...(await accessOf(env, community, PILOT)).permissions].sort(),
    ['access', 'endurance', 'solo_open', 'solo_safe'],
    'old names keep their meaning, unknown names are ignored'
  );
});

test('the site: nothing for visitors or non-members, the members page lists the Discord roles', async t => {
  const {DB, env} = setup();
  fakeDiscord(t, {[PILOT]: [], [BOSS]: [ADMIN_ROLE]});
  const session = async userId => {
    let cookieHeader = '';
    if (userId) {
      const raw = 'c'.repeat(63) + userId.slice(0, 1);
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)))]
        .map(b => b.toString(16).padStart(2, '0'))
        .join('');
      DB.db.prepare('INSERT OR REPLACE INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(hash, userId, 4102444800);
      cookieHeader = `__Host-em_session=${raw}`;
    }
    return path => worker.fetch(new Request(ROOT + path, {headers: {Cookie: cookieHeader, 'CF-Connecting-IP': userId || 'x'}}), env);
  };
  const visitor = await session(null);
  assert.equal((await (await visitor('/api/session')).json()).access, 'anonymous');
  assert.equal((await visitor('/api/events')).status, 401);
  const stranger = await session('555555555555555555');
  const strangerSession = await (await stranger('/api/session')).json();
  assert.equal(strangerSession.access, 'not-member');
  assert.equal(strangerSession.community.name, 'Commu Dev');
  const refused = await stranger('/api/events');
  assert.equal(refused.status, 403);
  assert.match((await refused.json()).error, /membres du serveur Discord « Commu Dev »/);
  const pilot = await session(PILOT);
  assert.equal((await pilot('/api/events')).status, 200);
  assert.equal((await pilot('/api/members')).status, 403);
  const boss = await session(BOSS);
  const members = await (await boss('/api/members')).json();
  assert.equal(members.community.discordServer, 'Serveur test');
  const listed = members.members.find(member => member.id === BOSS);
  assert.deepEqual(listed.roles, [{id: ADMIN_ROLE, name: 'Staff'}]);
  assert.equal(listed.discordAdmin, true);
  assert.ok(!members.members.some(member => member.id === '555555555555555555'), 'only members of the server');
});

test('community admins set the permissions of each Discord role and the modules', async t => {
  const {DB, env} = setup();
  fakeDiscord(t, {[PILOT]: [SAFE_ROLE], [BOSS]: [ADMIN_ROLE]});
  const as = async (userId, path, method = 'GET', body?) => {
    const raw = 'd'.repeat(63) + userId.slice(0, 1);
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)))]
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
    DB.db.prepare('INSERT OR REPLACE INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(hash, userId, 4102444800);
    const headers: any = {Cookie: `__Host-em_session=${raw}`, 'CF-Connecting-IP': userId};
    if (method !== 'GET') {
      headers.Origin = ROOT;
      headers['Content-Type'] = 'application/json';
    }
    return worker.fetch(
      new Request(ROOT + '/api/community/' + path, {method, headers, body: body ? JSON.stringify(body) : undefined}),
      env
    );
  };
  assert.equal((await as(PILOT, 'settings')).status, 403);
  const settings = await (await as(BOSS, 'settings')).json();
  assert.deepEqual(settings.roles.find(role => role.name === '@everyone').permissions, ['access', ...DEFAULT_EVERYONE]);
  assert.equal((await as(BOSS, `roles/${SAFE_ROLE}`, 'PUT', {permissions: ['endurance', 'crews']})).status, 200);
  assert.equal(
    (await as(BOSS, `roles/${SAFE_ROLE}`, 'PUT', {permissions: ['create_race']})).status,
    400,
    'creating races comes with « admin » only'
  );
  assert.equal((await as(BOSS, `roles/${SAFE_ROLE}`, 'PUT', {permissions: ['everything']})).status, 400);
  assert.equal((await as(BOSS, 'roles/999999999999999999', 'PUT', {permissions: []})).status, 404, 'only roles of the server');
  assert.ok(
    (
      await communityAccess(env, {user: {id: PILOT} as any}, {
        ...((await import('../server/community.ts')).DEFAULT_COMMUNITY_SLUG && {
          id: DEV_COMMUNITY,
          slug: 'commu-dev',
          discordGuildId: GUILD,
          modules: {}
        })
      } as any)
    ).permissions.has('crews')
  );
  assert.equal((await as(BOSS, `roles/${SAFE_ROLE}`, 'PUT', {permissions: ['time_attack']})).status, 200);
  const taAccess = await communityAccess(env, {user: {id: PILOT} as any}, {
    id: DEV_COMMUNITY,
    slug: 'commu-dev',
    discordGuildId: GUILD,
    modules: {}
  } as any);
  assert.ok(taAccess.permissions.has('time_attack'));
  assert.ok(!taAccess.permissions.has('admin'));
  assert.equal((await as(PILOT, 'settings')).status, 403);
  assert.equal((await as(BOSS, 'modules', 'PATCH', {iracingImport: true, discordWeekly: false})).status, 200);
  assert.equal((await as(BOSS, 'modules', 'PATCH', {safeGuideUrl: 'https://evil.example/x'})).status, 400, 'only a Discord link');
  assert.equal((await as(BOSS, 'modules', 'PATCH', {safeGuideUrl: 'https://discord.com/channels/1/2'})).status, 200);
  assert.equal(
    JSON.parse(DB.db.prepare('SELECT modules FROM communities WHERE id=?').get(DEV_COMMUNITY).modules).safeGuideUrl,
    'https://discord.com/channels/1/2'
  );
  assert.equal((await as(BOSS, 'modules', 'PATCH', {safeGuideUrl: ''})).status, 200);
  assert.deepEqual(
    JSON.parse(DB.db.prepare('SELECT modules FROM communities WHERE id=?').get(DEV_COMMUNITY).modules),
    {iracingImport: true, discordWeekly: true, safeGuideUrl: ''},
    'the recap is set on the setup page, not as a module'
  );
});

test('community look: name, short name and accent by its admins, icon from its Discord server', async t => {
  const {DB, env} = setup();
  fakeDiscord(t, {[BOSS]: [ADMIN_ROLE]});
  const raw = 'e'.repeat(64);
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)))]
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
  DB.db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(hash, BOSS, 4102444800);
  const call = (path, method = 'GET', body?) =>
    worker.fetch(
      new Request(ROOT + path, {
        method,
        headers: {
          Cookie: `__Host-em_session=${raw}`,
          'CF-Connecting-IP': 'b',
          ...(body ? {Origin: ROOT, 'Content-Type': 'application/json'} : {})
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env
    );
  const settings = await (await call('/api/community/settings')).json();
  assert.match(settings.community.logoUrl, /^https:\/\/cdn\.discordapp\.com\/icons\/\d+\/0123456789abcdef0123456789abcdef\.png/);
  assert.equal(settings.community.bannerUrl, null);
  assert.equal(
    (await call('/api/community/appearance', 'PATCH', {name: 'Commu Dev', shortName: 'DEV', accent: 'javascript:x'})).status,
    400
  );
  assert.equal((await call('/api/community/appearance', 'PATCH', {name: 'Ma Commu', shortName: 'MC', accent: '#ff8800'})).status, 200);
  const session = await (await call('/api/session')).json();
  assert.equal(session.community.name, 'Ma Commu');
  assert.equal(session.community.shortName, 'MC');
  assert.equal(session.community.appearance.accent, '#ff8800');
  assert.ok(session.community.appearance.logoUrl);
});

test('a new icon on the Discord server becomes the community logo when a member is checked; the rest of the appearance stays', async t => {
  const {DB, env, community} = setup();
  fakeDiscord(t, {[PILOT]: []});
  DB.db
    .prepare('UPDATE communities SET appearance=? WHERE id=?')
    .run(JSON.stringify({discordIcon: 'ffffffffffffffffffffffffffffffff', accent: '#50d779'}), DEV_COMMUNITY);
  community.appearance = {discordIcon: 'ffffffffffffffffffffffffffffffff', accent: '#50d779'};
  assert.equal((await accessOf(env, community, PILOT)).status, 'member');
  const stored = JSON.parse(DB.db.prepare('SELECT appearance FROM communities WHERE id=?').get(DEV_COMMUNITY).appearance);
  assert.equal(stored.discordIcon, '0123456789abcdef0123456789abcdef', 'the icon of the server now');
  assert.equal(stored.accent, '#50d779', 'the accent chosen by the admins is kept');
  assert.equal(community.appearance.discordIcon, '0123456789abcdef0123456789abcdef');
});

test('a role given on Discord counts on the site 10 minutes later (or at once with « Actualiser »); Discord down keeps the known roles', async t => {
  const {DB, env, community} = setup();
  const members = {[PILOT]: []};
  const calls = fakeDiscord(t, members);
  assert.ok(!(await accessOf(env, community, PILOT)).permissions.has('create_race'));
  members[PILOT] = [ORGA_ROLE];
  assert.ok(!(await accessOf(env, community, PILOT)).permissions.has('create_race'), 'just checked: not asked again yet');
  DB.db.prepare('UPDATE memberships SET checked_at=checked_at-700').run();
  assert.ok((await accessOf(env, community, PILOT)).permissions.has('create_race'), 'after 10 minutes: the new role counts');
  // The admins' button: everyone checked now.
  members[PILOT] = [];
  assert.equal(await refreshCommunityMembers(env, community), 1);
  assert.ok(!(await accessOf(env, community, PILOT)).permissions.has('create_race'));
  assert.ok(calls.length > 0);
});

test('a known member opens the page without waiting for Discord: his roles are checked after the answer', async t => {
  const {DB, env, community} = setup();
  const members = {[PILOT]: [ORGA_ROLE]};
  const calls = fakeDiscord(t, members);
  const works: Promise<unknown>[] = [];
  const later = (work: Promise<unknown>) => void works.push(work);
  const visit = (options = {}) => communityAccess(env, {user: {id: PILOT} as any}, community, {later, ...options});
  // Never checked: Discord is asked first.
  assert.ok((await visit()).permissions.has('create_race'));
  assert.equal(works.length, 0);
  members[PILOT] = [];
  DB.db.prepare('UPDATE memberships SET checked_at=checked_at-700').run();
  assert.ok((await visit()).permissions.has('create_race'), 'the known roles open this page');
  assert.equal(works.length, 1);
  await visit();
  assert.equal(works.length, 1, 'the page’s other requests do not ask Discord again');
  await works[0];
  assert.ok(!(await visit()).permissions.has('create_race'), 'the role taken off counts at the next answer');
  // A change always waits for the roles of the moment.
  members[PILOT] = [ORGA_ROLE];
  DB.db.prepare('UPDATE memberships SET checked_at=checked_at-700').run();
  assert.ok((await visit({write: true})).permissions.has('create_race'));
  assert.equal(works.length, 1);
  // Not seen by the daily check either: Discord first.
  members[PILOT] = [];
  DB.db.prepare('UPDATE memberships SET checked_at=checked_at-3*24*3600').run();
  const asked = calls.length;
  assert.ok(!(await visit()).permissions.has('create_race'));
  assert.ok(calls.length > asked);
  assert.equal(works.length, 1);
});

test('without « Accès » yet, a role just given opens the site at this visit', async t => {
  const {DB, env, community} = setup();
  DB.db.prepare('UPDATE community_role_permissions SET permissions=? WHERE discord_role_id=?').run('[]', GUILD);
  const members = {[PILOT]: []};
  fakeDiscord(t, members);
  const visit = () => communityAccess(env, {user: {id: PILOT} as any}, community, {later: () => assert.fail('Discord is asked first')});
  assert.equal((await visit()).status, 'forbidden');
  members[PILOT] = [ADMIN_ROLE];
  DB.db.prepare('UPDATE memberships SET checked_at=checked_at-700').run();
  assert.equal((await visit()).status, 'member');
});

test('Discord not answering: a member already checked keeps the roles known last time', async t => {
  const {DB, env, community} = setup();
  fakeDiscord(t, {[PILOT]: [ORGA_ROLE]});
  assert.ok((await accessOf(env, community, PILOT)).permissions.has('create_race'));
  globalThis.fetch = async () => new Response('{}', {status: 500});
  DB.db.prepare('UPDATE memberships SET checked_at=checked_at-700').run();
  const access = await accessOf(env, community, PILOT);
  assert.equal(access.status, 'member');
  assert.ok(access.permissions.has('create_race'));
  // Not forever: after a week without any successful check, the site closes until Discord answers again.
  DB.db.prepare('UPDATE memberships SET checked_at=checked_at-7*24*3600').run();
  assert.equal((await accessOf(env, community, PILOT)).status, 'unavailable');
});

test('administrative writes require recent roles without blocking a normal pilot during a Discord outage', async t => {
  const {DB, env, community} = setup();
  const members = {[PILOT]: [ORGA_ROLE], [BOSS]: [ADMIN_ROLE]};
  const calls = fakeDiscord(t, members);
  const write = id => communityAccess(env, {user: {id} as any}, community, {write: true});
  const age = id => DB.db.prepare('UPDATE memberships SET checked_at=checked_at-61 WHERE user_id=?').run(id);
  assert.ok((await write(PILOT)).permissions.has('admin'));
  assert.ok((await write(BOSS)).permissions.has('admin'));
  const first = calls.length;
  assert.ok((await write(PILOT)).permissions.has('admin'));
  assert.equal(calls.length, first, 'reuse a recent verification');
  age(BOSS);
  members[BOSS] = [];
  assert.ok(!(await write(BOSS)).permissions.has('admin'), 'a removed native Discord role is detected');
  age(PILOT);
  globalThis.fetch = async () => new Response('{}', {status: 500});
  const duringOutage = await write(PILOT);
  assert.equal(duringOutage.status, 'member');
  assert.ok(duringOutage.permissions.has('endurance'));
  assert.ok(!duringOutage.permissions.has('admin'));
  assert.ok(!duringOutage.permissions.has('manage_registrations'));
  assert.ok((await write(MANAGER)).manager, 'the platform manager does not depend on Discord roles');
});

test('site access is explicit, cumulative and separate from action permissions; role settings revoke it immediately', async t => {
  const {DB, env, community} = setup();
  fakeDiscord(t, {[PILOT]: [SAFE_ROLE], [BOSS]: [SAFE_ROLE, ORGA_ROLE]});
  DB.db.prepare('DELETE FROM community_role_permissions WHERE community_id=?').run(DEV_COMMUNITY);
  const set = (role, permissions) =>
    DB.db
      .prepare('INSERT OR REPLACE INTO community_role_permissions(community_id,discord_role_id,permissions,updated_at) VALUES(?,?,?,0)')
      .run(DEV_COMMUNITY, role, JSON.stringify(permissions));
  assert.equal((await accessOf(env, community, PILOT)).status, 'forbidden', 'no defaults grant entry');
  set(SAFE_ROLE, ['endurance', 'crews', 'solo_safe']);
  let access = await accessOf(env, community, PILOT);
  assert.equal(access.status, 'forbidden');
  assert.equal(access.permissions.size, 0, 'action rights cannot bypass the gate');
  set(ORGA_ROLE, ['access']);
  assert.equal((await accessOf(env, community, PILOT)).status, 'forbidden', 'another role does not grant access to this pilot');
  access = await accessOf(env, community, BOSS);
  assert.equal(access.status, 'member');
  assert.ok(access.permissions.has('access'));
  assert.ok(access.permissions.has('solo_safe'), 'access and actions can come from separate roles');
  set(ORGA_ROLE, []);
  assert.equal((await accessOf(env, community, BOSS)).status, 'forbidden', 'unchecking access takes effect with cached Discord roles');
  set(GUILD, ['access']);
  assert.equal((await accessOf(env, community, PILOT)).status, 'member', '@everyone opens the community when explicitly checked');
  set(GUILD, []);
  set(SAFE_ROLE, ['access']);
  access = await accessOf(env, community, PILOT);
  assert.deepEqual([...access.permissions], ['access'], 'access alone allows consultation without granting actions');
  DB.db
    .prepare(
      "INSERT INTO communities(id,slug,name,short_name,discord_guild_id,created_at) VALUES('another-community','another','Other','O',?,0)"
    )
    .run(GUILD);
  assert.equal(
    (await accessOf(env, {...community, id: 'another-community'}, PILOT)).status,
    'forbidden',
    'the grant is scoped to its community'
  );
});

test('a connected Discord member without site access gets no protected API data or actions; admin can grant and revoke access', async t => {
  const {DB, env} = setup();
  fakeDiscord(t, {[PILOT]: [SAFE_ROLE], [BOSS]: [ADMIN_ROLE]});
  DB.db.prepare('DELETE FROM community_role_permissions WHERE community_id=? AND discord_role_id=?').run(DEV_COMMUNITY, GUILD);
  const call = async (userId, path, method = 'GET', body?) => {
    const raw = userId.slice(0, 1).repeat(64);
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)))]
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
    DB.db.prepare('INSERT OR REPLACE INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(hash, userId, 4102444800);
    return worker.fetch(
      new Request(ROOT + path, {
        method,
        headers: {
          Cookie: `__Host-em_session=${raw}`,
          'CF-Connecting-IP': userId,
          ...(method === 'GET' ? {} : {Origin: ROOT, 'Content-Type': 'application/json'})
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env
    );
  };
  const info = await (await call(PILOT, '/api/session')).json();
  assert.equal(info.access, 'forbidden');
  assert.deepEqual(info.permissions, []);
  for (const path of [
    '/api/events',
    '/api/participants',
    '/api/members',
    '/api/community/settings',
    '/api/notifications',
    '/api/training'
  ]) {
    const response = await call(PILOT, path);
    assert.equal(response.status, 403, path);
    assert.match((await response.json()).error, /autorisation d’accéder à Endurance Manager/);
  }
  assert.equal((await call(PILOT, '/api/events', 'POST', {name: 'Not allowed'})).status, 403);
  const change = permissions => call(BOSS, `/api/community/roles/${SAFE_ROLE}`, 'PUT', {permissions});
  assert.equal((await change(['access', 'endurance'])).status, 200);
  assert.equal((await call(PILOT, '/api/events')).status, 200, 'admin grants access without a new login');
  assert.equal((await change(['endurance'])).status, 200);
  assert.equal((await call(PILOT, '/api/events')).status, 403, 'admin revokes access without deleting membership');
  assert.equal(DB.db.prepare('SELECT status FROM memberships WHERE user_id=?').get(PILOT).status, 'member');
});

test('private dev refreshes decoration without changing allowlist or polling Discord repeatedly', async t => {
  const {DB, env, community} = setup();
  Object.assign(env, {SITE_ENV: 'development', DEV_PRIVATE: 'on', DEV_ALLOWED_DISCORD_IDS: MANAGER + ',' + PILOT});
  forgetGuild(GUILD);
  const old = globalThis.fetch,
    calls = [];
  t.after(() => {
    globalThis.fetch = old;
    forgetGuild(GUILD);
  });
  globalThis.fetch = async url => {
    const path = new URL(url).pathname;
    calls.push(path);
    if (path.endsWith('/members/' + PILOT))
      return Response.json({user: {id: PILOT, avatar: 'a'.repeat(32)}, roles: [ORGA_ROLE], nick: 'Pseudo'});
    if (path.endsWith('/roles')) return Response.json([{id: ORGA_ROLE, position: 2, color: 0xff8800, permissions: '0'}]);
    return Response.json({owner_id: OWNER, name: 'Serveur'});
  };
  assert.equal((await accessOf(env, community, PILOT)).manager, true);
  assert.equal(calls.length, 0);
  await refreshPrivateDisplayIdentity(env, community, PILOT);
  const row = DB.db
    .prepare('SELECT discord_avatar,discord_role_color FROM memberships WHERE user_id=? AND community_id=?')
    .get(PILOT, community.id);
  assert.equal(row.discord_avatar, 'a'.repeat(32));
  assert.equal(row.discord_role_color, '#ff8800');
  const count = calls.length;
  await refreshPrivateDisplayIdentity(env, community, PILOT);
  await refreshPrivateDisplayIdentity(env, community, BOSS);
  assert.equal(calls.length, count);
  assert.equal((await accessOf(env, community, BOSS)).status, 'forbidden');
  assert.equal((await accessOf(env, community, PILOT)).manager, true);
});

test('private DEV tester session can use both sites but administrative APIs deny it', async () => {
  const {DB, env} = setup();
  const root = 'https://dev.endurance-manager.app',
    second = 'https://dev2.endurance-manager.app';
  Object.assign(env, {
    APP_ORIGIN: root,
    BASE_DOMAIN: 'endurance-manager.app',
    SITE_ENV: 'development',
    DEV_PRIVATE: 'on',
    DEV_ALLOWED_DISCORD_IDS: MANAGER + ',' + BOSS,
    DEV_TESTER_DISCORD_IDS: PILOT,
    COMMUNITY: 'commu-dev',
    DISCORD_BOT_TOKEN: ''
  });
  DB.db.prepare("INSERT INTO communities(id,slug,name,short_name,created_at) VALUES('second-test','dev2','Dev 2','Dev2',0)").run();
  const raw = 'a'.repeat(64),
    {hash} = await import('../server/core.ts');
  DB.db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(await hash(raw), PILOT, 4102444800);
  const deployed = (await import('../server/worker-with-migrations.ts')).default;
  const call = (host, path, method = 'GET', body?) =>
    deployed.fetch(
      new Request(host + path, {
        method,
        headers: {
          Cookie: `__Secure-em_dev_session=${raw}`,
          'CF-Connecting-IP': 'test-ip',
          ...(method === 'GET' ? {} : {Origin: host, 'Content-Type': 'application/json'})
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      {} as any
    );
  for (const host of [root, second]) {
    const response = await call(host, '/api/session');
    assert.equal(response.status, 200);
    const info = await response.json();
    assert.equal(info.access, 'member');
    assert.equal(info.manager, false);
    assert.deepEqual(
      info.permissions,
      PERMISSIONS.filter(p => p !== 'admin')
    );
    assert.equal(info.communities.length, 2);
    for (const path of ['/api/members', '/api/community/settings']) assert.equal((await call(host, path)).status, 403, path);
    assert.equal((await call(host, '/api/admin/iracing-import', 'POST', {})).status, 403);
    assert.equal((await call(host, '/api/events')).status, 200);
  }
  env.DEV_TESTER_DISCORD_IDS = '';
  assert.equal((await call(root, '/api/session')).status, 403, 'revocation takes effect even with an existing session');
});

test('daily check: a server the bot has left never holds up the members of the others', async t => {
  const {DB, env, community} = setup(),
    now = Math.floor(Date.now() / 1000),
    GONE = '900000000000000077';
  DB.db
    .prepare("INSERT INTO communities(id,slug,name,short_name,discord_guild_id,created_at) VALUES('c-gone','sans-bot','Sans bot','SB',?,0)")
    .run(GONE);
  const add = (user, community_id, days) => {
    DB.db.prepare('INSERT OR IGNORE INTO users(id,name,created_at) VALUES(?,?,0)').run(user, user);
    DB.db
      .prepare("INSERT INTO memberships(community_id,user_id,discord_roles,status,checked_at,created_at) VALUES(?,?,'[]','member',?,0)")
      .run(community_id, user, now - days * 86400);
  };
  for (let i = 0; i < 30; i++) add(String(500000000000000000n + BigInt(i)), 'c-gone', i < 15 ? 30 : 5);
  add('600000000000000001', community.id, 2);
  const realFetch = globalThis.fetch;
  globalThis.fetch = async url => new Response(JSON.stringify({code: String(url).includes(GONE) ? 10004 : 10007}), {status: 404});
  t.after(() => {
    globalThis.fetch = realFetch;
  });
  await refreshMemberships(env, [community, {id: 'c-gone', discordGuildId: GONE}], 12);
  assert.equal(DB.db.prepare('SELECT status FROM memberships WHERE user_id=?').get('600000000000000001').status, 'left');
  assert.equal(
    DB.db.prepare("SELECT COUNT(*) AS n FROM memberships WHERE community_id='c-gone' AND status='member'").get().n,
    30,
    'nobody marked as gone without an answer'
  );
});

test('the members page reads what the roles allow once, not once per member', async () => {
  const {memberPermissions} = await import('../server/access.ts');
  const env: any = {
    DB: {
      prepare() {
        throw new Error('no query expected');
      }
    }
  };
  const community: any = {id: 'c', discordGuildId: '1'};
  const rows = [{discord_role_id: '2', permissions: '["access","crews"]'}];
  assert.ok((await memberPermissions(env, community, {discord_roles: '["2"]'}, rows)).has('crews'));
  assert.equal((await memberPermissions(env, community, {discord_roles: '[]'}, rows)).has('crews'), false);
});
