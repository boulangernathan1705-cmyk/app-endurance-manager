import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import {accessGroups, accessRights, checkAccessRoles} from '../server/accesses.ts';
import {forgetGuild} from '../server/access.ts';
import worker from '../server/worker.ts';
import {GUILD, ORGA_ROLE, SAFE_ROLE, DEV_COMMUNITY, linkTestServer} from './fixtures/discord-server.ts';

// « Rôles et membres »: the Discord roles grouped by what they allow, and the bot's check of these roles.
const SHOWN: any[] = ['access', 'endurance', 'crews', 'admin'];
const TDZ: any[] = ['access', 'endurance', 'solo_open', 'solo_safe', 'crews', 'time_attack', 'admin'];
const names = groups => groups.map(group => `${group.name}: ${group.roles.join(',')}`);

test('roles with the same rights share one access; the usual ones are always offered', () => {
  const roles = [
    {id: 'a', permissions: ['access', 'endurance', 'solo_open']},
    {id: 'b', permissions: ['access', 'endurance']},
    {id: 'c', permissions: ['access', 'admin']},
    {id: 'd', permissions: ['access', 'endurance', 'crews', 'admin']},
    {id: 'none', permissions: ['endurance']}
  ];
  assert.deepEqual(names(accessGroups(roles, [], SHOWN)), ['Pilote: a,b', 'Responsable: ', 'Admin: c,d']);
  assert.deepEqual(names(accessGroups(roles, [], TDZ)), [
    'Pilote · sans Events OPEN: b',
    'Pilote: a',
    'Pilote SAFE: ',
    'Responsable: ',
    'Admin: c,d'
  ]);
  const combos = accessGroups([...roles, {id: 'e', permissions: ['access', 'endurance', 'solo_open', 'time_attack']}], [], TDZ);
  assert.ok(names(combos).includes('Pilote · Time Attack: e'));
});
test('a name given by the admins stays, and SAFE always brings OPEN', () => {
  const named = accessGroups(
    [{id: 'a', permissions: ['access', 'endurance']}],
    [{rights: '["access","endurance"]', name: 'Équipe'}],
    SHOWN
  );
  assert.equal(named[0].name, 'Équipe');
  assert.deepEqual(accessRights(['access', 'solo_safe'], TDZ), ['access', 'solo_open', 'solo_safe']);
  assert.deepEqual(accessRights(['endurance'], TDZ), []);
});

const ROOT = 'https://site.example',
  BOSS = '444444444444444444',
  PILOT = '222222222222222222',
  STAFF = '900000000000000010';
class D1 {
  db: any;
  constructor() {
    this.db = new DatabaseSync(':memory:');
    this.db.exec('PRAGMA foreign_keys=ON;');
    const folder = new URL('../migrations/', import.meta.url);
    for (const file of readdirSync(folder)
      .filter(name => name.endsWith('.sql'))
      .sort())
      this.db.exec(readFileSync(new URL(file, folder), 'utf8'));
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
        return {meta: {changes: Number(self.db.prepare(sql).run(...this.params).changes)}};
      }
    };
  }
  async batch(statements) {
    const results = [];
    for (const statement of statements) results.push(await statement.run());
    return results;
  }
}
// BOSS administers through the role STAFF, which is not an administrator on Discord.
async function site(t) {
  const DB = new D1();
  linkTestServer(DB.db);
  const env: any = {
    DB,
    APP_ORIGIN: ROOT,
    ADMIN_DISCORD_IDS: '111111111111111111',
    DISCORD_BOT_TOKEN: 'test-bot',
    DISCORD_CLIENT_ID: 'x',
    DISCORD_CLIENT_SECRET: 'y'
  };
  const server = {
    roles: [
      {id: GUILD, name: '@everyone', permissions: '0', position: 0},
      {id: ORGA_ROLE, name: 'Orga', permissions: '0', position: 2, color: 0xff8800},
      {id: SAFE_ROLE, name: 'Safe', permissions: '0', position: 1},
      {id: STAFF, name: 'Staff', permissions: '0', position: 3}
    ]
  };
  const realFetch = globalThis.fetch;
  forgetGuild(GUILD);
  t.after(() => {
    globalThis.fetch = realFetch;
    forgetGuild(GUILD);
  });
  globalThis.fetch = async url => {
    const path = String(url).replace('https://discord.com/api/v10', '');
    if (path === `/guilds/${GUILD}`) return Response.json({id: GUILD, name: 'Serveur', owner_id: '1'});
    if (path === `/guilds/${GUILD}/roles`) return Response.json(server.roles);
    const member = path.match(/\/members\/(\d+)$/);
    if (member) return Response.json({user: {id: member[1]}, roles: member[1] === BOSS ? [STAFF] : [ORGA_ROLE]});
    return new Response('{}', {status: 404});
  };
  DB.db.exec('DELETE FROM community_role_permissions');
  for (const [role, permissions] of [
    [STAFF, '["access","admin"]'],
    [ORGA_ROLE, '["access","endurance","solo_open"]'],
    [SAFE_ROLE, '["access","endurance"]']
  ])
    DB.db
      .prepare('INSERT INTO community_role_permissions(community_id,discord_role_id,permissions,updated_at) VALUES(?,?,?,0)')
      .run(DEV_COMMUNITY, role, permissions);
  const hash = async value => Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))).toString('hex');
  for (const id of [BOSS, PILOT]) {
    DB.db.prepare('INSERT INTO users(id,name,created_at) VALUES(?,?,0)').run(id, 'Joueur ' + id[0]);
    DB.db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(await hash(id[0].repeat(64)), id, 4102444800);
  }
  const call = async (path, method = 'GET', data?, user = BOSS) => {
    const response = await worker.fetch(
      new Request(ROOT + path, {
        method,
        headers: {
          Cookie: '__Host-em_session=' + user[0].repeat(64),
          ...(method === 'GET' ? {} : {Origin: ROOT, 'Content-Type': 'application/json'})
        },
        body: data ? JSON.stringify(data) : undefined
      }),
      env
    );
    return {status: response.status, data: await response.json()};
  };
  const rights = role =>
    JSON.parse(DB.db.prepare('SELECT permissions FROM community_role_permissions WHERE discord_role_id=?').get(role).permissions);
  const community: any = {id: DEV_COMMUNITY, slug: 'commu-dev', name: 'Commu Dev', discordGuildId: GUILD, modules: {}};
  return {DB, env, call, rights, server, community};
}

test('a role is put in an access and back; the rights of a module that is off are kept', async t => {
  const {call, rights} = await site(t);
  const settings = (await call('/api/community/settings')).data;
  const pilot = settings.accesses.find(access => access.name === 'Pilote');
  assert.deepEqual(pilot.roles.sort(), [ORGA_ROLE, SAFE_ROLE].sort());
  const crews = settings.accesses.find(access => access.name === 'Responsable');
  const moved = await call(`/api/community/roles/${ORGA_ROLE}`, 'PUT', {rights: crews.rights});
  assert.equal(moved.status, 200);
  assert.deepEqual(rights(ORGA_ROLE), ['access', 'endurance', 'solo_open', 'crews']);
  await call(`/api/community/roles/${ORGA_ROLE}`, 'PUT', {permissions: moved.data.before});
  assert.deepEqual(rights(ORGA_ROLE), ['access', 'endurance', 'solo_open']);
  await call(`/api/community/roles/${ORGA_ROLE}`, 'PUT', {rights: []});
  assert.deepEqual(rights(ORGA_ROLE), ['solo_open']);
  assert.equal((await call(`/api/community/roles/${ORGA_ROLE}`, 'PUT', {rights: []}, PILOT)).status, 403);
});

test('an access is changed for all its roles at once, renamed, and never doubled', async t => {
  const {call, rights} = await site(t);
  const list = async () => (await call('/api/community/settings')).data.accesses;
  const pilot = (await list()).find(access => access.name === 'Pilote');
  const renamed = await call('/api/community/accesses', 'PUT', {from: pilot.id, name: 'Équipe', rights: ['access', 'endurance', 'crews']});
  assert.equal(renamed.status, 200);
  assert.deepEqual(rights(SAFE_ROLE), ['access', 'endurance', 'crews']);
  assert.deepEqual(rights(ORGA_ROLE), ['access', 'endurance', 'solo_open', 'crews']);
  const team = (await list()).find(access => access.name === 'Équipe');
  assert.equal(team.roles.length, 2);
  const twin = await call('/api/community/accesses', 'PUT', {name: 'Copie', rights: ['access', 'endurance', 'crews']});
  assert.equal(twin.status, 409);
  assert.match(twin.data.error, /« Équipe » permet déjà/);
  assert.equal((await call('/api/community/accesses', 'PUT', {name: 'Rien', rights: ['endurance']})).status, 400);
  assert.equal((await call('/api/community/accesses', 'DELETE', {from: team.id})).status, 409);
  const visitor = await call('/api/community/accesses', 'PUT', {name: 'Invité', rights: ['access']});
  assert.equal((await call('/api/community/accesses', 'DELETE', {from: visitor.data.id})).status, 200);
  assert.ok(!(await list()).some(access => access.name === 'Invité'));
});

test('an admin cannot take the administration away from himself', async t => {
  const {call, rights} = await site(t);
  const refused = await call(`/api/community/roles/${STAFF}`, 'PUT', {rights: ['access', 'endurance']});
  assert.equal(refused.status, 400);
  assert.match(refused.data.error, /ton propre accès/);
  const admin = (await call('/api/community/settings')).data.accesses.find(access => access.name === 'Admin');
  assert.equal((await call('/api/community/accesses', 'PUT', {from: admin.id, name: 'Admin', rights: ['access']})).status, 400);
  assert.deepEqual(rights(STAFF), ['access', 'admin']);
});

test('the bot tells once that a role was renamed, deleted or made administrator', async t => {
  const {DB, env, call, server, community} = await site(t);
  await call('/api/session');
  const bell = () => DB.db.prepare("SELECT user_id, data FROM notifications WHERE kind='roles_changed'").all();
  const round = async () => {
    forgetGuild(GUILD);
    await checkAccessRoles(env, [community]);
  };
  await round();
  assert.equal(bell().length, 0, 'the first round only learns the names');
  server.roles = server.roles.filter(role => role.id !== SAFE_ROLE);
  server.roles[1] = {...server.roles[1], name: 'Organisateurs'};
  await round();
  await round();
  assert.equal(bell().length, 1);
  assert.equal(bell()[0].user_id, BOSS);
  assert.match(JSON.parse(bell()[0].data).message, /« Orga » s’appelle maintenant « Organisateurs »/);
  assert.match(JSON.parse(bell()[0].data).message, /« Safe » est supprimé/);
  const changes = (await call('/api/community/settings')).data.roleChanges;
  assert.deepEqual(changes.map(change => [change.name, change.kind, change.from]).sort(), [
    ['Organisateurs', 'renamed', 'Orga'],
    ['Safe', 'deleted', undefined]
  ]);
  for (const change of changes) assert.equal((await call(`/api/community/roles/${change.id}/seen`, 'POST', {})).status, 200);
  assert.deepEqual((await call('/api/community/settings')).data.roleChanges, []);
  assert.equal(DB.db.prepare('SELECT COUNT(*) AS n FROM community_role_permissions WHERE discord_role_id=?').get(SAFE_ROLE).n, 0);
  server.roles[1] = {...server.roles[1], permissions: '8'};
  await round();
  assert.match(JSON.parse(bell()[1].data).message, /devenu administrateur/);
});
