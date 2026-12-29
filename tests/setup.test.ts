import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import worker from '../server/worker.ts';
import {RECAP_BOT_PERMISSIONS} from '../server/recap-discord.ts';
import {syncWeeklyDiscord} from '../server/discord-weekly.ts';
import {GUILD, DEV_COMMUNITY, linkTestServer} from './fixtures/discord-server.ts';

// « Mise en place » of a community by its admins, and new communities by the platform managers.
const ROOT = 'https://site.example',
  MANAGER = '111111111111111111',
  OWNER = '333333333333333333',
  PILOT = '222222222222222222';
const HOOK_LMU = 'https://discord.com/api/webhooks/123456789012345678/lmu-token-aaaaaaaaaaaaaaaaaaaa';
const HOOK_IR = 'https://discord.com/api/webhooks/223456789012345678/iracing-token-bbbbbbbbbbbbbbbbbbbb';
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
// Fake Discord: the bot sees the server (owner OWNER, PILOT member); webhooks record what they receive.
function fakeDiscord(t, {bot = true} = {}) {
  const posts = [];
  let nextId = 900000000000000100n;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, options: any = {}) => {
    const text = String(url);
    if (text.includes('/api/webhooks/')) {
      if (text.includes('deleted')) return new Response('{}', {status: 404});
      posts.push({url: text.split('?')[0].split('/messages/')[0], method: options.method, body: JSON.parse(options.body || '{}')});
      return Response.json({id: String(nextId++)});
    }
    const path = text.replace('https://discord.com/api/v10', '');
    if (!bot) return new Response('{}', {status: 403});
    if (path === `/guilds/${GUILD}`) return Response.json({id: GUILD, name: 'Serveur test', owner_id: OWNER});
    if (path === `/guilds/${GUILD}/roles`) return Response.json([{id: GUILD, name: '@everyone', permissions: '0', position: 0}]);
    const member = path.match(/\/members\/(\d+)$/);
    if (member)
      return [OWNER, PILOT].includes(member[1]) ? Response.json({user: {id: member[1]}, roles: []}) : new Response('{}', {status: 404});
    return new Response('{}', {status: 404});
  };
  t.after(() => {
    globalThis.fetch = realFetch;
  });
  return posts;
}
function setup() {
  const DB = new D1();
  linkTestServer(DB.db);
  for (const id of [MANAGER, OWNER, PILOT])
    DB.db.prepare('INSERT INTO users(id,name,created_at) VALUES(?,?,0)').run(id, 'Joueur ' + id.slice(0, 3));
  const env: any = {
    DB,
    APP_ORIGIN: ROOT,
    ADMIN_DISCORD_IDS: MANAGER,
    DISCORD_BOT_TOKEN: 'test-bot',
    DISCORD_CLIENT_ID: 'app-id',
    DISCORD_CLIENT_SECRET: 'secret'
  };
  const as = async (userId, path, method = 'GET', body?) => {
    const raw = userId.slice(0, 1).repeat(64);
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)))]
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
    DB.db.prepare('INSERT OR REPLACE INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(hash, userId, 4102444800);
    const headers: any = {Cookie: `__Host-em_session=${raw}`, 'CF-Connecting-IP': userId};
    if (method !== 'GET') {
      headers.Origin = ROOT;
      headers['Content-Type'] = 'application/json';
    }
    const response = await worker.fetch(new Request(ROOT + path, {method, headers, body: body ? JSON.stringify(body) : undefined}), env);
    return {status: response.status, data: await response.json()};
  };
  return {DB, env, as};
}
const future = Date.now() + 3 * 86400000;
function addRace(DB, id, circuit) {
  DB.db
    .prepare(
      `INSERT INTO events(id,name,duration_hours,circuit,categories,departures,created_by,created_at,community_id)
    VALUES(?,?,4,?,'["GT3"]',?,?,0,?)`
    )
    .run(
      id,
      circuit.startsWith('iracing') ? 'Endurance iRacing' : 'Endurance LMU',
      circuit,
      JSON.stringify([{id: id.replace(/^1/, '2'), startsAt: future}]),
      OWNER,
      DEV_COMMUNITY
    );
}

test('the setup page shows each step: bot on the server, roles, recap, invitation, announcement', async t => {
  fakeDiscord(t);
  const {as} = setup();
  assert.equal((await as(PILOT, '/api/community/setup')).status, 403, 'admins only');
  const setupPage = (await as(OWNER, '/api/community/setup')).data;
  assert.equal(setupPage.guild.botPresent, true);
  assert.equal(setupPage.guild.name, 'Serveur test');
  assert.match(setupPage.botInviteUrl, new RegExp(`client_id=app-id&scope=bot&permissions=0&guild_id=${GUILD}&disable_guild_select=true`));
  assert.equal(setupPage.siteUrl, ROOT);
  assert.equal(setupPage.recapSetupRequired, true);
  assert.equal(setupPage.botRecap, null);
  assert.equal(new URL(setupPage.recapBotInviteUrl).searchParams.get('permissions'), RECAP_BOT_PERMISSIONS);
  assert.equal((await as(OWNER, '/api/community/invite', 'PATCH', {url: 'https://evil.example/x'})).status, 400);
  assert.equal((await as(OWNER, '/api/community/invite', 'PATCH', {url: 'https://discord.gg/abcDEF'})).status, 200);
  assert.equal((await as(OWNER, '/api/community/setup')).data.discordInviteUrl, 'https://discord.gg/abcDEF');
});

test('retired recap endpoints reject webhook configuration and tests without publishing', async t => {
  const posts = fakeDiscord(t);
  const {DB, env, as} = setup();
  DB.db.prepare("INSERT INTO community_recaps(community_id,scope,webhook_url,updated_at) VALUES(?,'lmu',?,0)").run(DEV_COMMUNITY, HOOK_LMU);
  for (const [path, method] of [
    ['/api/community/recaps', 'PUT'],
    ['/api/community/recaps/test', 'POST'],
    ['/api/community/recap/legacy-preview', 'GET']
  ]) {
    assert.equal((await as(PILOT, path, method, method === 'GET' ? undefined : {recaps: []})).status, 403);
    const response = await as(OWNER, path, method, method === 'GET' ? undefined : {recaps: [{scope: 'all', webhookUrl: HOOK_IR}]});
    assert.equal(response.status, 410);
    assert.match(response.data.error, /bot/);
  }
  await syncWeeklyDiscord(env);
  assert.equal(posts.length, 0);
  const page = (await as(OWNER, '/api/community/setup')).data;
  assert.equal(page.recapSuggestedScope, 'lmu');
  assert.equal(page.recapSetupRequired, true);
  assert.doesNotMatch(JSON.stringify(page), /lmu-token|webhook/);
  assert.equal(DB.db.prepare('SELECT webhook_url FROM community_recaps').get().webhook_url, HOOK_LMU);
});

test('platform managers create a community, linked to its Discord server; nobody else can', async t => {
  fakeDiscord(t);
  const {DB, as} = setup();
  const input = {name: 'Team Rookie', shortName: 'TRR', slug: 'team-rookie', guildId: '900000000000000099', games: 'lmu'};
  assert.equal((await as(OWNER, '/api/platform/communities', 'POST', input)).status, 403, 'community admins cannot');
  const created = await as(MANAGER, '/api/platform/communities', 'POST', input);
  assert.equal(created.status, 201);
  assert.match(created.data.botInviteUrl, /guild_id=900000000000000099/);
  assert.equal(
    DB.db.prepare("SELECT discord_guild_id FROM communities WHERE slug='team-rookie'").get().discord_guild_id,
    '900000000000000099'
  );
  // It starts with the modules of its simulators, and nothing on Discord.
  const modulesOf = slug => JSON.parse(DB.db.prepare('SELECT modules FROM communities WHERE slug=?').get(slug).modules);
  assert.deepEqual(modulesOf('team-rookie'), {soloRaces: true, lmuWeeklySolo: true});
  const other = {...input, slug: 'team-iracing', guildId: '900000000000000096'};
  assert.equal((await as(MANAGER, '/api/platform/communities', 'POST', {...other, games: 'autre'})).status, 400);
  assert.equal((await as(MANAGER, '/api/platform/communities', 'POST', {...other, games: 'iracing'})).status, 201);
  assert.deepEqual(modulesOf('team-iracing'), {iracingImport: true, soloRaces: true});
  assert.equal(
    (await as(MANAGER, '/api/platform/communities', 'POST', {...input, slug: 'autre-nom'})).status,
    409,
    'one community per Discord server'
  );
  assert.equal(
    (await as(MANAGER, '/api/platform/communities', 'POST', {...input, guildId: '900000000000000098'})).status,
    409,
    'address already taken'
  );
  assert.equal(
    (await as(MANAGER, '/api/platform/communities', 'POST', {...input, slug: '-bad-', guildId: '900000000000000097'})).status,
    400
  );
  const list = (await as(MANAGER, '/api/platform/communities')).data.communities;
  assert.deepEqual(list.map(item => item.slug).sort(), ['commu-dev', 'team-iracing', 'team-rookie']);
  // Plugin SimHub: opened per community by the platform managers only.
  assert.equal(list.find(item => item.slug === 'team-rookie').plugin, false);
  assert.equal((await as(OWNER, '/api/platform/communities/team-rookie', 'PATCH', {plugin: true})).status, 403, 'community admins cannot');
  assert.equal((await as(MANAGER, '/api/platform/communities/team-rookie', 'PATCH', {plugin: 'oui'})).status, 400);
  assert.equal((await as(MANAGER, '/api/platform/communities/nulle-part', 'PATCH', {plugin: true})).status, 404);
  assert.equal((await as(MANAGER, '/api/platform/communities/team-rookie', 'PATCH', {plugin: true})).status, 200);
  assert.equal((await as(MANAGER, '/api/platform/communities')).data.communities.find(item => item.slug === 'team-rookie').plugin, true);
});

test('historical site webhook secret never causes publication', async t => {
  const posts = fakeDiscord(t);
  const {env} = setup();
  env.DISCORD_WEEKLY_WEBHOOK_URL = HOOK_LMU;
  await syncWeeklyDiscord(env);
  assert.equal(posts.length, 0);
});

test("community banner: sent by its admins (checked image, 600 KB at most), public, the site's banner without one", async t => {
  fakeDiscord(t);
  const {env, as} = setup();
  await as(OWNER, '/api/community/setup');
  await as(PILOT, '/api/community/setup');
  const send = async (userId, bytes, type = 'image/webp') => {
    const raw = userId.slice(0, 1).repeat(64);
    return worker.fetch(
      new Request(ROOT + '/api/community/banner', {
        method: 'PUT',
        headers: {Cookie: `__Host-em_session=${raw}`, 'CF-Connecting-IP': userId, Origin: ROOT, 'Content-Type': type},
        body: bytes
      }),
      env
    );
  };
  const webp = new Uint8Array([
    ...new TextEncoder().encode('RIFF'),
    0,
    0,
    0,
    0,
    ...new TextEncoder().encode('WEBPVP8 '),
    ...new Array(200).fill(7)
  ]);
  assert.equal((await send(PILOT, webp)).status, 403, 'admins only');
  assert.equal(
    (await send(OWNER, new TextEncoder().encode('<svg onload=alert(1)>'), 'image/webp')).status,
    400,
    'the bytes decide, not the declared type'
  );
  assert.equal((await send(OWNER, new Uint8Array(600001))).status, 413);
  const saved = await send(OWNER, webp);
  assert.equal(saved.status, 200);
  const {bannerUrl} = await saved.json();
  assert.match(bannerUrl, /^\/api\/community\/banner\?v=\d+$/);
  const image = await worker.fetch(new Request(ROOT + bannerUrl), env);
  assert.equal(image.status, 200, 'public: shown on the welcome screen too');
  assert.equal(image.headers.get('Content-Type'), 'image/webp');
  assert.deepEqual(new Uint8Array(await image.arrayBuffer()), webp);
  assert.equal((await as(OWNER, '/api/session')).data.community.appearance.bannerUrl, bannerUrl);
  assert.equal((await as(OWNER, '/api/community/banner', 'DELETE', {})).status, 200);
  assert.equal((await as(OWNER, '/api/session')).data.community.appearance.bannerUrl, null, "the site's banner again");
});

test('appearance: a sentence, three https links and the visible part of the banner, by the admins only', async t => {
  fakeDiscord(t);
  const {as} = setup();
  await as(OWNER, '/api/community/setup');
  await as(PILOT, '/api/community/setup');
  const base = {name: 'Ma communauté', shortName: 'MC', accent: '#8a15ff'},
    link = {label: 'La chaîne', url: 'https://example.com/live'};
  const send = (data, user = OWNER) => as(user, '/api/community/appearance', 'PATCH', {...base, ...data});
  const look = async () => (await as(OWNER, '/api/session')).data.community.appearance;
  assert.equal((await send({tagline: 'Bonjour'}, PILOT)).status, 403);
  assert.equal((await send({tagline: 'On roule le samedi.', links: [link], bannerFocus: 70, weekStyle: 'mosaique'})).status, 200);
  const saved = await look();
  assert.deepEqual([saved.tagline, saved.links, saved.bannerFocus, saved.weekStyle], ['On roule le samedi.', [link], 70, 'mosaique']);
  // What is not sent stays; a wrong value changes nothing.
  assert.equal((await send({})).status, 200);
  for (const wrong of [
    {tagline: 'x'.repeat(101)},
    {bannerFocus: 101},
    {weekStyle: 'affiche'},
    {links: [link, link, link, link]},
    {links: [{label: 'Piège', url: 'javascript:alert(1)'}]},
    {links: [{label: '', url: link.url}]}
  ])
    assert.equal((await send(wrong)).status, 400, JSON.stringify(wrong));
  assert.deepEqual((await look()).links, [link]);
  assert.equal((await send({tagline: '', links: []})).status, 200);
  assert.equal((await look()).tagline, '');
});

test("bot logo: set on the community's own Discord server by its admins (PNG or JPEG), removed back to the shared logo", async t => {
  fakeDiscord(t);
  const calls = [];
  const inner = globalThis.fetch;
  globalThis.fetch = async (url, options: any = {}) => {
    if (String(url).endsWith(`/guilds/${GUILD}/members/@me`)) {
      const body = JSON.parse(options.body);
      calls.push({method: options.method, body});
      return Response.json({user: {id: 'bot-id'}, avatar: body.avatar ? 'a_hash' : null});
    }
    return inner(url, options);
  };
  const {env, as} = setup();
  await as(OWNER, '/api/community/setup');
  await as(PILOT, '/api/community/setup');
  const send = async (userId, bytes, type = 'image/png') => {
    const raw = userId.slice(0, 1).repeat(64);
    return worker.fetch(
      new Request(ROOT + '/api/community/bot-avatar', {
        method: 'PUT',
        headers: {Cookie: `__Host-em_session=${raw}`, 'CF-Connecting-IP': userId, Origin: ROOT, 'Content-Type': type},
        body: bytes
      }),
      env
    );
  };
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, ...new Array(50).fill(3)]);
  assert.equal((await send(PILOT, png)).status, 403, 'admins only');
  const webp = new Uint8Array([...new TextEncoder().encode('RIFF'), 0, 0, 0, 0, ...new TextEncoder().encode('WEBPVP8 '), 1, 2]);
  assert.equal((await send(OWNER, webp)).status, 400, 'Discord takes PNG or JPEG only');
  assert.equal(calls.length, 0);
  const saved = await send(OWNER, png);
  assert.equal(saved.status, 200);
  assert.equal(calls[0].method, 'PATCH');
  assert.match(calls[0].body.avatar, /^data:image\/png;base64,iVBORw0KGgo/);
  const url = `https://cdn.discordapp.com/guilds/${GUILD}/users/bot-id/avatars/a_hash.png?size=256`;
  assert.equal((await saved.json()).botAvatarUrl, url);
  assert.equal((await as(OWNER, '/api/community/settings')).data.community.botAvatarUrl, url);
  assert.equal((await as(OWNER, '/api/community/bot-avatar', 'DELETE', {})).status, 200);
  assert.equal(calls[1].body.avatar, null, 'the shared logo again');
  assert.equal((await as(OWNER, '/api/community/settings')).data.community.botAvatarUrl, null);
});

test("each community's recap only has its own races, and every link goes to its own site", async t => {
  const posts = fakeDiscord(t);
  const {DB, env} = setup();
  const platform: any = {...env, APP_ORIGIN: 'https://endurance-manager.app', BASE_DOMAIN: 'endurance-manager.app'};
  DB.db.prepare(`INSERT INTO communities(id,slug,name,short_name,created_at) VALUES('c-autre','autre','Autre commu','AUT',0)`).run();
  const race = (id, name, community) =>
    DB.db
      .prepare(
        `INSERT INTO events(id,name,duration_hours,circuit,categories,departures,created_by,created_at,community_id)
    VALUES(?,?,4,'spa','["GT3"]',?,?,0,?)`
      )
      .run(id, name, JSON.stringify([{id: id.replace(/^1/, '2'), startsAt: future}]), OWNER, community);
  race('10000000-0000-4000-8000-00000000000a', 'Course du site principal', DEV_COMMUNITY);
  race('10000000-0000-4000-8000-00000000000b', 'Course de la commu Autre', 'c-autre');
  const {loadWeeklyDiscordSnapshot, siteOf} = await import('../server/discord-weekly.ts');
  const {buildWeeklyDiscordPayload} = await import('../server/discord-weekly-format.ts');
  for (const [id, slug, own, other, site] of [
    [DEV_COMMUNITY, 'commu-dev', 'Course du site principal', 'Course de la commu Autre', 'https://endurance-manager.app/'],
    ['c-autre', 'autre', 'Course de la commu Autre', 'Course du site principal', 'https://autre.endurance-manager.app/']
  ]) {
    const community: any = {id, slug, name: own};
    const snapshot = await loadWeeklyDiscordSnapshot(platform, Date.now(), community, 'all');
    const text = JSON.stringify(buildWeeklyDiscordPayload(snapshot, siteOf(platform, community), Date.now(), 'all'));
    assert.match(text, new RegExp(own));
    assert.doesNotMatch(text, new RegExp(other));
    assert.ok(text.includes(site));
  }
  assert.equal(posts.length, 0);
});

test('scheduled recaps ignore historical webhook configurations', async t => {
  const posts = fakeDiscord(t);
  const {DB, env} = setup();
  const {syncDueRecaps} = await import('../server/discord-weekly.ts');
  DB.db.prepare("INSERT INTO community_recaps(community_id,scope,webhook_url,updated_at) VALUES(?,'all',?,0)").run(DEV_COMMUNITY, HOOK_LMU);
  assert.equal(await syncDueRecaps(env, 3), 0);
  assert.equal(posts.length, 0);
});

test('the showcase starts again every Monday morning, only on the production main address', async () => {
  const {DB, env} = setup();
  const {refreshShowcaseIfDue} = await import('../server/demo.ts');
  const monday = new Date('2026-10-05T03:45:00Z'),
    tuesday = new Date('2026-10-06T03:45:00Z');
  const prod: any = {...env, APP_ORIGIN: 'https://endurance-manager.app', BASE_DOMAIN: 'endurance-manager.app'};
  const dev: any = {...env, APP_ORIGIN: 'https://commu-dev.endurance-manager.app', BASE_DOMAIN: 'endurance-manager.app'};
  DB.db.prepare('UPDATE communities SET discord_guild_id=NULL WHERE id=?').run(DEV_COMMUNITY);
  assert.equal(await refreshShowcaseIfDue(dev, monday), false, 'never on the development site (its main community is a real team)');
  assert.equal(await refreshShowcaseIfDue(prod, tuesday), false);
  assert.equal(await refreshShowcaseIfDue(prod, monday), true);
  assert.ok(DB.db.prepare('SELECT COUNT(*) n FROM events WHERE community_id=?').get(DEV_COMMUNITY).n >= 6);
  DB.db.prepare("UPDATE communities SET discord_guild_id='900000000000000001' WHERE id=?").run(DEV_COMMUNITY);
  assert.equal(await refreshShowcaseIfDue(prod, monday), false, 'a community with a Discord server is never taken for the showcase');
});
