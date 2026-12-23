import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import app from '../server/worker-with-migrations.ts';
import {cookieNames} from '../server/core.ts';

// One site per community: <slug>.endurance-manager.app, one sign-in shared by all of them.
const MAIN = 'https://commu-dev.endurance-manager.app',
  TEST_SITE = 'https://commu-test.endurance-manager.app';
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
function setup(extra = {}) {
  const DB = new D1();
  DB.db.prepare("INSERT INTO communities(id,slug,name,short_name,created_at) VALUES('c-test','commu-test','Commu Test','TEST',0)").run();
  const env: any = {
    DB,
    APP_ORIGIN: MAIN,
    BASE_DOMAIN: 'endurance-manager.app',
    SITE_ENV: 'development',
    COMMUNITY: 'commu-dev',
    DISCORD_CLIENT_ID: 'app-id',
    DISCORD_CLIENT_SECRET: 'secret',
    ASSETS: {fetch: async () => new Response('<html>site</html>', {headers: {'Content-Type': 'text/html'}})},
    ...extra
  };
  const call = (url, init: any = {}) =>
    app.fetch(new Request(url, {...init, headers: {'CF-Connecting-IP': '1.2.3.4', ...init.headers}}), env, {waitUntil() {}} as any);
  return {DB, env, call};
}
const cookiesOf = response => response.headers.getSetCookie();

test('the address chooses the community; an unknown community has no site', async () => {
  const {call} = setup();
  assert.equal((await (await call(`${MAIN}/api/session`)).json()).community.slug, 'commu-dev');
  assert.equal((await (await call(`${TEST_SITE}/api/session`)).json()).community.slug, 'commu-test');
  const unknown = await call('https://inconnue.endurance-manager.app/api/session');
  assert.equal(unknown.status, 404);
  const page = await call('https://inconnue.endurance-manager.app/lmu/', {headers: {Accept: 'text/html'}});
  assert.equal(page.status, 404);
  assert.match(await page.text(), /Communauté introuvable/);
  // A write must come from the site it is sent to.
  const cross = await call(`${TEST_SITE}/api/auth/logout`, {
    method: 'POST',
    headers: {Origin: MAIN, 'Content-Type': 'application/json'},
    body: '{}'
  });
  assert.equal(cross.status, 403);
});

test('one Discord return address; the player comes back to the community site the sign-in started from', async () => {
  const {DB, call} = setup();
  const start = await call(
    `${TEST_SITE}/api/auth/discord?return=${encodeURIComponent('/lmu/#event=11111111-1111-4111-8111-111111111111')}`
  );
  assert.equal(start.status, 302);
  const discord = new URL(start.headers.get('Location'));
  assert.equal(discord.searchParams.get('redirect_uri'), `${MAIN}/api/auth/discord/callback`, 'a single return address');
  const set = cookiesOf(start);
  assert.ok(
    set.every(value => value.includes('Domain=.endurance-manager.app;')),
    'shared by the sites of the platform'
  );
  assert.ok(
    set.some(value => value.startsWith('__Secure-em_dev_oauth=')),
    'development cookies have their own names'
  );
  const jar = set.map(value => value.split(';')[0]).join('; ');
  const realFetch = globalThis.fetch;
  globalThis.fetch = async url =>
    Response.json(String(url).endsWith('/token') ? {access_token: 'mock'} : {id: '222222222222222222', username: 'Leo'});
  let callback;
  try {
    callback = await call(`${MAIN}/api/auth/discord/callback?code=c&state=${discord.searchParams.get('state')}`, {headers: {Cookie: jar}});
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(callback.headers.get('Location'), `${TEST_SITE}/lmu/#event=11111111-1111-4111-8111-111111111111`);
  const session = cookiesOf(callback).find(value => value.startsWith('__Secure-em_dev_session='));
  assert.match(session, /Domain=\.endurance-manager\.app;.*HttpOnly; Secure/);
  assert.equal(DB.db.prepare('SELECT COUNT(*) n FROM sessions').get().n, 1);
  // The same session works on another community site (access then depends on its Discord server).
  const cookie = session.split(';')[0];
  assert.equal((await (await call(`${TEST_SITE}/api/session`, {headers: {Cookie: cookie}})).json()).user.name, 'Leo');
  assert.equal((await (await call(`${MAIN}/api/session`, {headers: {Cookie: cookie}})).json()).user.name, 'Leo');
});

test('never sent back to another site after Discord, and production cookies keep their own names', async () => {
  const {call} = setup();
  const start = await call(`${TEST_SITE}/api/auth/discord`);
  const jar = cookiesOf(start)
    .map(value => value.split(';')[0])
    .map(pair =>
      pair.startsWith('__Secure-em_dev_return=') ? `__Secure-em_dev_return=${encodeURIComponent('https://evil.example/steal')}` : pair
    )
    .join('; ');
  const state = new URL(start.headers.get('Location')).searchParams.get('state');
  const realFetch = globalThis.fetch;
  globalThis.fetch = async url =>
    Response.json(String(url).endsWith('/token') ? {access_token: 'mock'} : {id: '222222222222222222', username: 'Leo'});
  let callback;
  try {
    callback = await call(`${MAIN}/api/auth/discord/callback?code=c&state=${state}`, {headers: {Cookie: jar}});
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(callback.headers.get('Location'), `${MAIN}/`);
  assert.equal(cookieNames({BASE_DOMAIN: 'endurance-manager.app'} as any).session, '__Secure-em_session');
  assert.equal(cookieNames({} as any).session, '__Host-em_session', 'single site (production today): unchanged');
});

test('"Mes communautés": the communities of the player, with the address of each site; shown only to players of several communities', async () => {
  const {DB, call} = setup();
  const user = '222222222222222222',
    raw = 'e'.repeat(64);
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)))]
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
  DB.db.prepare('INSERT INTO users(id,name,created_at) VALUES(?,?,0)').run(user, 'Leo');
  DB.db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(hash, user, 4102444800);
  DB.db.prepare("UPDATE communities SET discord_guild_id='900000000000000001'").run();
  DB.db
    .prepare(
      'INSERT INTO community_role_permissions(community_id,discord_role_id,permissions,updated_at) SELECT id,discord_guild_id,\'["access"]\',0 FROM communities'
    )
    .run();
  const time = Math.floor(Date.now() / 1000);
  const member = DB.db.prepare("INSERT INTO memberships(community_id,user_id,status,checked_at,created_at) VALUES(?,?,'member',?,?)");
  const headers = {Cookie: `__Secure-em_dev_session=${raw}`};
  member.run('e0a1c0de-0000-4000-8000-000000000001', user, time, time);
  assert.deepEqual((await (await call(`${MAIN}/api/session`, {headers})).json()).communities, [], 'a single community: no selector');
  DB.db
    .prepare("INSERT INTO memberships(community_id,user_id,status,checked_at,created_at) VALUES('c-test',?,'left',?,?)")
    .run(user, time, time);
  const reads = [],
    originalPrepare = DB.prepare.bind(DB);
  DB.prepare = sql => {
    reads.push(sql);
    return originalPrepare(sql);
  };
  const outside = await (await call(`${TEST_SITE}/api/session`, {headers})).json();
  assert.equal(
    reads.filter(sql => sql.includes('FROM communities c JOIN memberships m ON m.community_id=c.id WHERE m.user_id=?')).length,
    1,
    'both lists share a fresh enumeration'
  );
  assert.equal(
    reads.filter(sql => sql === "SELECT * FROM memberships WHERE user_id=? AND status='member'").length,
    0,
    'membership roles are included in the enumeration'
  );
  assert.deepEqual(outside.communities, []);
  assert.equal(outside.access, 'not-member');
  assert.deepEqual(
    outside.elsewhere.map(item => item.url),
    [`${MAIN}/`],
    'not a member here: his communities, one link each'
  );
  assert.deepEqual((await (await call(`${MAIN}/api/session`, {headers})).json()).elsewhere, [], 'a member sees no such list');
  DB.db.prepare("DELETE FROM memberships WHERE community_id='c-test'").run();
  member.run('c-test', user, time, time);
  const mine = (await (await call(`${MAIN}/api/session`, {headers})).json()).communities;
  assert.deepEqual(
    mine.map(item => [item.slug, item.url, item.current]),
    [
      ['commu-dev', `${MAIN}/`, true],
      ['commu-test', `${TEST_SITE}/`, false]
    ]
  );
  assert.ok(
    mine.every(item => item.manageCrews === false),
    'no role to manage the crews: a crew only with his own entry'
  );
  assert.equal((await (await call(`${TEST_SITE}/api/session`, {headers})).json()).communities.length, 2, 'the same on every site');
  DB.db.prepare('DELETE FROM community_role_permissions WHERE community_id=?').run('c-test');
  assert.deepEqual(
    (await (await call(`${MAIN}/api/session`, {headers})).json()).communities,
    [],
    'a restricted community is absent from the selector'
  );
  reads.length = 0;
  const denied = await (await call(`${TEST_SITE}/api/session`, {headers})).json();
  assert.equal(denied.access, 'forbidden', 'Discord membership alone does not open the other site');
  assert.deepEqual(
    denied.elsewhere.map(item => item.url),
    [`${MAIN}/`],
    'no access here: where he can go'
  );
  assert.deepEqual(denied.communities, []);
  assert.equal(
    reads.filter(sql => sql.includes('FROM communities c JOIN memberships m ON m.community_id=c.id WHERE m.user_id=?')).length,
    1
  );
  // The explanation of communities, read once for the account (every device, every site).
  assert.equal((await (await call(`${MAIN}/api/session`, {headers})).json()).user.communityIntroSeen, false);
  const read = await call(`${TEST_SITE}/api/me/community-intro`, {
    method: 'POST',
    headers: {...headers, Origin: TEST_SITE, 'Content-Type': 'application/json'},
    body: '{}'
  });
  assert.equal(read.status, 200, await read.clone().text());
  assert.equal((await (await call(`${MAIN}/api/session`, {headers})).json()).user.communityIntroSeen, true);
});

test('the main address is a showcase: anyone looks without signing in, only the platform managers change it', async () => {
  const APEX = 'https://endurance-manager.app',
    MANAGER = '111111111111111111';
  const {DB, call} = setup({APP_ORIGIN: APEX, ADMIN_DISCORD_IDS: MANAGER});
  // A showcase as long as no Discord server is linked to it (as on the production site).
  DB.db.prepare("UPDATE communities SET discord_guild_id=NULL WHERE slug='commu-dev'").run();
  const session = async (user, role) => {
    const raw = user.slice(0, 1).repeat(64);
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)))]
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
    DB.db.prepare('INSERT INTO users(id,name,role,created_at) VALUES(?,?,?,0)').run(user, 'Joueur', role);
    DB.db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(hash, user, 4102444800);
    return {Cookie: `__Secure-em_dev_session=${raw}`};
  };
  const pilot = await session('555555555555555555', 'organizer'),
    manager = await session(MANAGER, 'pilot');
  const visitor = await (await call(`${APEX}/api/session`)).json();
  assert.equal(visitor.access, 'member');
  assert.equal(visitor.openSite, true);
  assert.deepEqual(visitor.permissions, [], 'read only');
  assert.equal((await call(`${APEX}/api/races`)).status, 200, 'the races are visible without signing in');
  assert.deepEqual(
    (await (await call(`${APEX}/api/session`, {headers: pilot})).json()).permissions,
    [],
    'a signed-in player only looks too'
  );
  DB.db.prepare("INSERT INTO communities(id,slug,name,short_name,created_at) VALUES('c-third','commu-third','Third','TRD',0)").run();
  const managed = await (await call(`${APEX}/api/session`, {headers: manager})).json();
  assert.ok(managed.permissions.includes('admin'));
  assert.deepEqual(
    managed.communities.map(item => item.slug).sort(),
    ['commu-test', 'commu-third'],
    '"Mes communautés" never lists the showcase'
  );
  assert.deepEqual(
    (await (await call(`${APEX}/api/participants`, {headers: pilot})).json()).participants,
    [],
    'never every account of the platform'
  );
  const write = (headers, path, body) =>
    call(`${APEX}${path}`, {
      method: 'POST',
      headers: {...headers, Origin: APEX, 'Content-Type': 'application/json'},
      body: JSON.stringify(body)
    });
  assert.equal(
    (await write(pilot, '/api/races', {name: 'Test', categories: ['GT3'], departures: [{date: '2090-10-15', time: '21:00'}]})).status,
    403
  );
  // Reset of the showcase: fictional races, crews and pilots; no Discord server; nobody real.
  DB.db.prepare("UPDATE communities SET discord_guild_id='900000000000000001' WHERE slug='commu-dev'").run();
  assert.equal((await write(pilot, '/api/platform/showcase', {confirm: 'VITRINE'})).status, 403, 'managers only');
  assert.equal((await write(manager, '/api/platform/showcase', {})).status, 400, 'confirmation needed');
  // D1 counts every statement of a request (50 at most on the free plan): the reset stays well below.
  let statements = 0;
  const prepare = DB.prepare.bind(DB);
  DB.prepare = sql => {
    statements++;
    return prepare(sql);
  };
  let reset;
  try {
    reset = await write(manager, '/api/platform/showcase', {confirm: 'VITRINE'});
  } finally {
    DB.prepare = prepare;
  }
  assert.ok(statements <= 35, `${statements} statements`);
  assert.equal(reset.status, 200, await reset.clone().text());
  const community = DB.db.prepare("SELECT * FROM communities WHERE slug='commu-dev'").get();
  assert.equal(community.discord_guild_id, null);
  assert.equal(community.name, 'Endurance Manager');
  const races = (await (await call(`${APEX}/api/races`)).json()).events;
  assert.ok(races.length >= 6);
  assert.ok(
    races.every(race =>
      race.departures.every(departure => /^\d{4}-\d{2}-\d{2}$/.test(departure.date) && /^\d{2}:\d{2}$/.test(departure.time))
    ),
    'each start has its date and time, as shown on the cards'
  );
  assert.ok(races.some(race => race.format === 'solo'));
  assert.ok(races.some(race => race.schedulePending));
  assert.ok(
    races.some(race => race.departures.some(departure => departure.crews.length && departure.crews[0].registrationIds?.length)),
    'crews with their pilots'
  );
  assert.equal(DB.db.prepare('SELECT COUNT(*) n FROM registrations WHERE user_id IS NOT NULL').get().n, 0, 'no real person');
});

test('the development site can be filled with fictional weeks like those of the TDZ; what is real stays', async () => {
  const MANAGER = '111111111111111111';
  const {DB, env, call} = setup({ADMIN_DISCORD_IDS: MANAGER});
  const raw = '1'.repeat(64),
    hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)))]
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
  DB.db.prepare("INSERT INTO users(id,name,role,created_at) VALUES(?,'Joueur','pilot',0)").run(MANAGER);
  DB.db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(hash, MANAGER, 4102444800);
  const send = (method, headers: any = {Cookie: `__Secure-em_dev_session=${raw}`}) =>
    call(`${MAIN}/api/platform/tdz-copy`, {method, headers: {...headers, Origin: MAIN, 'Content-Type': 'application/json'}, body: '{}'});
  const cid = DB.db.prepare("SELECT id FROM communities WHERE slug='commu-dev'").get().id,
    count = (sql, ...values) => DB.db.prepare(`SELECT COUNT(*) n FROM ${sql}`).get(...values).n;
  DB.db
    .prepare(
      "INSERT INTO events(id,name,categories,departures,created_by,created_at,community_id) VALUES('mine','Mon event','[]','[]',?,0,?)"
    )
    .run(MANAGER, cid);
  assert.equal((await send('POST', {})).status, 401, 'managers only');
  // With a Discord module on, the races would be posted on a real server.
  assert.equal((await send('POST')).status, 409);
  assert.equal(count('events WHERE community_id=?', cid), 1);
  DB.db.prepare('UPDATE communities SET modules=\'{"soloRaces":true}\' WHERE id=?').run(cid);
  let statements = 0;
  const prepare = DB.prepare.bind(DB);
  DB.prepare = sql => {
    statements++;
    return prepare(sql);
  };
  let first;
  try {
    first = await send('POST');
  } finally {
    DB.prepare = prepare;
  }
  assert.equal(first.status, 200, await first.clone().text());
  assert.ok(statements <= 35, `${statements} statements`);
  const {events} = await first.json(),
    mine = "events WHERE community_id=? AND created_by='system:demo'";
  assert.ok(events >= 40);
  assert.equal(count(mine, cid), events);
  assert.deepEqual(
    DB.db
      .prepare(`SELECT DISTINCT json_extract(details,'$.type') type FROM ${mine} AND format='solo' ORDER BY type`)
      .all(cid)
      .map(row => row.type),
    ['', 'BOULOULES', 'Gridfest', 'OPEN', 'SAFE', 'TONDEUZ TRAINING']
  );
  assert.ok(count('registrations WHERE community_id=?', cid) > 300);
  assert.equal(count('registrations WHERE user_id IS NOT NULL'), 0, 'no real person');
  // Made again: the same weeks, once, in the calendar.
  const pilots = count('participants WHERE community_id=?', cid);
  assert.equal((await (await send('POST')).json()).events, events);
  assert.equal(count(mine, cid), events);
  assert.equal(count('participants WHERE community_id=?', cid), pilots);
  const seen = (await (await call(`${MAIN}/api/races`, {headers: {Cookie: `__Secure-em_dev_session=${raw}`}})).json()).events;
  assert.ok(seen.some(event => event.name === 'OPEN LMU' && event.departures[0].availability.length));
  assert.equal((await send('DELETE')).status, 200);
  assert.equal(count('events WHERE community_id=?', cid), 1);
  assert.equal(count('registrations WHERE community_id=?', cid), 0);
  assert.equal(count('participants WHERE community_id=?', cid), 0);
  env.SITE_ENV = 'production';
  const production = await call(`${MAIN}/api/platform/tdz-copy`, {
    method: 'POST',
    headers: {Cookie: `__Secure-em_session=${raw}`, Origin: MAIN, 'Content-Type': 'application/json'},
    body: '{}'
  });
  assert.notEqual(production.status, 200);
  assert.equal(count('events WHERE community_id=?', cid), 1, 'never in production');
});

test('the showcase becomes the official community once the official Discord server is linked', async () => {
  const APEX = 'https://endurance-manager.app',
    MANAGER = '111111111111111111',
    GUILD = '900000000000000009';
  const {DB, call} = setup({APP_ORIGIN: APEX, ADMIN_DISCORD_IDS: MANAGER});
  const session = async user => {
    const raw = user.slice(0, 1).repeat(64);
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)))]
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
    DB.db.prepare("INSERT INTO users(id,name,role,created_at) VALUES(?,?,'pilot',0)").run(user, 'Joueur');
    DB.db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(hash, user, 4102444800);
    return {Cookie: `__Secure-em_dev_session=${raw}`};
  };
  const pilot = await session('555555555555555555'),
    manager = await session(MANAGER);
  const write = (headers, path, body) =>
    call(`${APEX}${path}`, {
      method: 'POST',
      headers: {...headers, Origin: APEX, 'Content-Type': 'application/json'},
      body: JSON.stringify(body)
    });
  assert.equal((await write(manager, '/api/platform/showcase', {confirm: 'VITRINE'})).status, 200);
  assert.equal((await write(pilot, '/api/platform/official', {guildId: GUILD, confirm: 'OFFICIEL'})).status, 403);
  assert.equal((await write(manager, '/api/platform/official', {guildId: GUILD})).status, 400, 'confirmation needed');
  assert.equal((await write(manager, '/api/platform/official', {guildId: GUILD, confirm: 'OFFICIEL'})).status, 200);
  const community = DB.db.prepare("SELECT * FROM communities WHERE slug='commu-dev'").get();
  assert.equal(community.discord_guild_id, GUILD);
  assert.equal(DB.db.prepare('SELECT COUNT(*) n FROM events WHERE community_id=?').get(community.id).n, 0, 'the fictional races are gone');
  // Now a community like any other: closed to a player who is not a member of its Discord server.
  const visitor = await (await call(`${APEX}/api/session`, {headers: pilot})).json();
  assert.equal(visitor.openSite, false);
  assert.notEqual(visitor.access, 'member');
  assert.equal(
    (await write(manager, '/api/platform/official', {guildId: '900000000000000010', confirm: 'OFFICIEL'})).status,
    400,
    'only once'
  );
});

test("installable app: the manifest has the name of the community of the address, the platform's own elsewhere", async () => {
  const {call} = setup();
  const own = await (await call(`${TEST_SITE}/manifest.webmanifest`)).json();
  assert.equal(own.name, 'Commu Test · Endurance Manager');
  assert.equal(own.short_name, 'TEST');
  assert.equal(own.display, 'standalone');
  assert.equal(own.start_url, '/');
  assert.ok(own.icons.some(icon => icon.purpose === 'maskable'));
  const platform = await (await call('https://endurance-manager.app/manifest.webmanifest')).json();
  assert.equal(platform.name, 'Endurance Manager');
  const unknown = await call('https://inconnue.endurance-manager.app/manifest.webmanifest');
  assert.equal((await unknown.json()).name, 'Endurance Manager', 'an unknown address never names a community');
});

test("installable app of a community with a Discord icon: that icon only, served at the site's address", async t => {
  const {DB, call} = setup();
  DB.db
    .prepare("UPDATE communities SET discord_guild_id='1269541162025353289', appearance=? WHERE slug='commu-test'")
    .run(JSON.stringify({discordIcon: '72be2adc50e3b4d47e29f5609d3cb8da'}));
  const manifest = await (await call(`${TEST_SITE}/manifest.webmanifest`)).json();
  assert.deepEqual(
    manifest.icons.map(icon => icon.src),
    ['/app-icon.png?size=192&v=72be2adc50e3b4d47e29f5609d3cb8da', '/app-icon.png?size=512&v=72be2adc50e3b4d47e29f5609d3cb8da'],
    "never the site's logo, nor a maskable one"
  );
  const realFetch = globalThis.fetch,
    asked = [];
  globalThis.fetch = async url => {
    asked.push(String(url));
    return new Response('png', {headers: {'Content-Type': 'image/png'}});
  };
  t.after(() => {
    globalThis.fetch = realFetch;
  });
  const icon = await call(`${TEST_SITE}/app-icon.png?size=180`);
  assert.equal(icon.headers.get('Content-Type'), 'image/png');
  assert.equal(await icon.text(), 'png');
  assert.deepEqual(asked, ['https://cdn.discordapp.com/icons/1269541162025353289/72be2adc50e3b4d47e29f5609d3cb8da.png?size=256']);
  const platform = await (await call('https://endurance-manager.app/manifest.webmanifest')).json();
  assert.ok(
    platform.icons.some(icon => icon.src === '/images/app-icon-512.png'),
    'the main site keeps its logo'
  );
});

test('the community of the main address is not served at <slug>.endurance-manager.app as well', async () => {
  const {call} = setup({APP_ORIGIN: 'https://endurance-manager.app', SITE_ENV: 'production'});
  const alias = await call(`${MAIN}/lmu/`, {headers: {Accept: 'text/html'}});
  assert.equal(alias.status, 404);
  assert.match(await alias.text(), /Communauté introuvable/);
  assert.equal((await call(`${MAIN}/api/session`)).status, 404);
  assert.equal((await call('https://endurance-manager.app/api/session')).status, 200, 'its main address serves it');
  assert.equal((await call(`${TEST_SITE}/api/session`)).status, 200, 'the other communities keep their address');
});

test('platform: no community is made on the test site; an empty community can be deleted, never one in use or the main one', async () => {
  const MANAGER = '111111111111111111';
  const {DB, call} = setup({ADMIN_DISCORD_IDS: MANAGER});
  const raw = 'd'.repeat(64),
    hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)))]
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
  DB.db.prepare('INSERT INTO users(id,name,role,created_at) VALUES(?,?,?,0)').run(MANAGER, 'Gestionnaire', 'pilot');
  DB.db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(hash, MANAGER, 4102444800);
  const send = (method, path, body = {}) =>
    call(`${MAIN}${path}`, {
      method,
      headers: {Cookie: `__Secure-em_dev_session=${raw}`, Origin: MAIN, 'Content-Type': 'application/json'},
      body: JSON.stringify(body)
    });
  const created = await send('POST', '/api/platform/communities', {
    name: 'Nouvelle',
    shortName: 'NEW',
    slug: 'nouvelle-team',
    guildId: '123456789012345678'
  });
  const createdBody = await created.json();
  assert.equal(created.status, 403, JSON.stringify(createdBody));
  assert.match(createdBody.error, /version de test/);
  assert.equal(
    (await (await call(`${MAIN}/api/platform/communities`, {headers: {Cookie: `__Secure-em_dev_session=${raw}`}})).json()).testSite,
    true
  );
  // A community with a pilot stays.
  DB.db.prepare("INSERT INTO communities(id,slug,name,short_name,created_at) VALUES('c-used','used-team','Utilisée','USED',0)").run();
  DB.db.prepare("INSERT INTO participants(id,name,guest_hash,created_at,community_id) VALUES('p-1','Pilote','g-1',0,'c-used')").run();
  assert.equal((await send('DELETE', '/api/platform/communities/used-team')).status, 409);
  assert.equal((await send('DELETE', '/api/platform/communities/commu-dev')).status, 400, 'never the main community');
  assert.equal((await send('DELETE', '/api/platform/communities/commu-test')).status, 200);
  assert.equal(DB.db.prepare("SELECT COUNT(*) n FROM communities WHERE slug='commu-test'").get().n, 0);
  assert.equal(DB.db.prepare("SELECT COUNT(*) n FROM communities WHERE slug='used-team'").get().n, 1);
});

test('dev.endurance-manager.app is a site of its own: a reserved name never names a community', async () => {
  const admin = '111111111111111111',
    other = '222222222222222222',
    raw = 'a'.repeat(64);
  const {DB, call} = setup({
    APP_ORIGIN: 'https://dev.endurance-manager.app',
    COMMUNITY: 'commu-test',
    DEV_ALLOWED_DISCORD_IDS: admin + ',' + other
  });
  const anonymous = await call('https://dev.endurance-manager.app/api/session');
  assert.equal(anonymous.status, 401);
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)))]
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
  DB.db.prepare('INSERT INTO users(id,name,created_at) VALUES(?,?,0)').run(admin, 'Admin');
  DB.db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(hash, admin, 4102444800);
  const response = await call('https://dev.endurance-manager.app/api/session', {headers: {Cookie: `__Secure-em_dev_session=${raw}`}});
  assert.equal(response.status, 200);
  const session = await response.json();
  assert.equal(session.community.slug, 'commu-test', 'the community of the main address (COMMUNITY)');
  assert.equal(session.manager, true);
});

test('private DEV refuses OAuth for outsiders and blocks any old outsider session', async () => {
  const admin = '111111111111111111',
    other = '222222222222222222',
    outsider = '333333333333333333';
  const site = 'https://dev.endurance-manager.app';
  const {DB, call} = setup({APP_ORIGIN: site, COMMUNITY: 'commu-test', DEV_ALLOWED_DISCORD_IDS: admin + ',' + other});
  const realFetch = globalThis.fetch;
  try {
    for (const id of [outsider, admin, other]) {
      const start = await call(site + '/api/auth/discord');
      assert.equal(start.status, 302);
      const jar = cookiesOf(start)
        .map(value => value.split(';')[0])
        .join('; ');
      const state = new URL(start.headers.get('Location')).searchParams.get('state');
      globalThis.fetch = async url =>
        Response.json(String(url).endsWith('/token') ? {access_token: 'mock'} : {id, username: 'Test account'});
      const callback = await call(site + '/api/auth/discord/callback?code=c&state=' + state, {headers: {Cookie: jar}});
      assert.equal(callback.status, 302);
      const sessionCookie = cookiesOf(callback).find(value => value.startsWith('__Secure-em_dev_session='));
      if (id === outsider) {
        assert.equal(callback.headers.get('Location'), site + '/?auth=denied');
        assert.equal(sessionCookie, undefined);
        assert.equal(DB.db.prepare('SELECT COUNT(*) n FROM users WHERE id=?').get(id).n, 0);
      } else {
        assert.ok(sessionCookie);
        const session = await call(site + '/api/session', {headers: {Cookie: sessionCookie.split(';')[0]}});
        assert.equal(session.status, 200);
        assert.equal((await session.json()).manager, true);
      }
    }
  } finally {
    globalThis.fetch = realFetch;
  }
  const raw = 'b'.repeat(64);
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)))]
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
  DB.db.prepare('INSERT INTO users(id,name,created_at) VALUES(?,?,0)').run(outsider, 'Outsider');
  DB.db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(hash, outsider, 4102444800);
  for (const path of ['/', '/api/events', '/images/a.png']) {
    const response = await call(site + path, {headers: {Cookie: `__Secure-em_dev_session=${raw}`}});
    assert.equal(response.status, 403, path);
  }
});

test('session stream display shares settings and the resolved nickname without caching', async () => {
  const {DB, call} = setup();
  const user = '222222222222222222',
    raw = 'f'.repeat(64),
    cid = 'e0a1c0de-0000-4000-8000-000000000001',
    guild = '900000000000000001';
  const tokenHash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)))]
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
  DB.db.prepare('INSERT INTO users(id,name,created_at) VALUES(?,?,0)').run(user, 'Global name');
  DB.db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(tokenHash, user, 4102444800);
  DB.db
    .prepare("UPDATE communities SET discord_guild_id=?,modules=json_set(modules,'$.soloRaces',json('true')) WHERE id=?")
    .run(guild, cid);
  DB.db
    .prepare('INSERT INTO community_role_permissions(community_id,discord_role_id,permissions,updated_at) VALUES(?,?,?,0)')
    .run(cid, guild, '["access"]');
  const time = Math.floor(Date.now() / 1000);
  DB.db
    .prepare("INSERT INTO memberships(community_id,user_id,status,checked_at,created_at,nickname) VALUES(?,?,'member',?,?,?)")
    .run(cid, user, time, time, 'Streamer TDZ');
  DB.db
    .prepare(
      "INSERT INTO community_recap_settings(community_id,mode,scope,guild_id,destination_id,destination_name,layout) VALUES(?,'events','all',?,'500000000000000002','Courses',?)"
    )
    .run(cid, guild, JSON.stringify({streamName: ' streamer tdz ', stream: 'https://twitch.tv/tdz'}));
  const reads = [],
    originalPrepare = DB.prepare.bind(DB);
  DB.prepare = sql => {
    reads.push(sql);
    return originalPrepare(sql);
  };
  const headers = {Cookie: `__Secure-em_dev_session=${raw}`};
  const session = async () => {
    reads.length = 0;
    const r = await call(`${MAIN}/api/session`, {headers});
    assert.equal(r.status, 200);
    return r.json();
  };
  const settingsReads = () => reads.filter(sql => sql === 'SELECT * FROM community_recap_settings WHERE community_id=?').length;
  let data = await session();
  assert.equal(data.user.name, 'Streamer TDZ');
  assert.equal(data.mayStream, true);
  assert.equal(data.communityStreamUrl, 'https://twitch.tv/tdz');
  assert.equal(settingsReads(), 1);
  assert.equal(reads.filter(sql => sql.includes('SELECT m.nickname FROM memberships m WHERE m.user_id=u.id')).length, 1);
  DB.db.prepare('UPDATE memberships SET nickname=? WHERE user_id=? AND community_id=?').run('Other nickname', user, cid);
  data = await session();
  assert.equal(data.mayStream, false);
  assert.equal(data.communityStreamUrl, 'https://twitch.tv/tdz');
  assert.equal(settingsReads(), 1);
  DB.db.prepare("UPDATE communities SET modules=json_set(modules,'$.soloRaces',json('false')) WHERE id=?").run(cid);
  DB.db.prepare('UPDATE memberships SET discord_admin=1 WHERE user_id=? AND community_id=?').run(user, cid);
  data = await session();
  assert.equal(data.mayStream, true);
  assert.equal(data.communityStreamUrl, '');
  assert.equal(settingsReads(), 0);
});
