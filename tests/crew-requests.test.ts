import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import worker from '../server/worker.ts';
import {linkTestServer, setMember, ORGA_ROLE} from './fixtures/discord-server.ts';
import {callsPlace, followCrewCalls, openHours} from '../server/crew-calls.ts';
import {expectedRaceThreads} from '../server/recap-discord.ts';
import {crewRequestCard, requestsChannel, cleanCrewRequestCards} from '../server/crew-request-discord.ts';
import {layoutInput} from '../server/discord-layout.ts';

// « Demander un équipage » (migration 0091): a pilot without « Équipages » proposes a crew, the organisers are told on
// the site, check it on the « Équipages » page, create it or refuse it. The pilot never becomes its manager.
const ROOT = 'https://site.example';
const ADMIN = '111111111111111111',
  ORGA = '444444444444444444',
  PILOT = '222222222222222222',
  MATE = '333333333333333333';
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
function harness() {
  const DB = new D1();
  linkTestServer(DB.db);
  const env: any = {
    DB,
    APP_ORIGIN: ROOT,
    COMMUNITY: 'commu-dev',
    DISCORD_CLIENT_ID: 'app-id',
    DISCORD_CLIENT_SECRET: 'test-only-secret',
    ADMIN_DISCORD_IDS: ADMIN,
    ASSETS: {fetch: async () => new Response('static')}
  };
  const jars = new Map();
  async function req(path, method = 'GET', data, actor = 'guest') {
    const jar = jars.get(actor) || {};
    const headers: any = {
      'CF-Connecting-IP': actor,
      Cookie: Object.entries(jar)
        .map(([k, v]) => `${k}=${v}`)
        .join('; ')
    };
    if (method !== 'GET') {
      headers.Origin = ROOT;
      headers['Content-Type'] = 'application/json';
    }
    const response = await worker.fetch(
      new Request(ROOT + path, {method, headers, body: method === 'GET' ? undefined : JSON.stringify(data || {})}),
      env
    );
    for (const raw of response.headers.getSetCookie()) {
      const [pair] = raw.split(';');
      const i = pair.indexOf('=');
      const name = pair.slice(0, i),
        value = pair.slice(i + 1);
      if (value) jar[name] = value;
      else delete jar[name];
    }
    jars.set(actor, jar);
    return {
      status: response.status,
      data: await response
        .clone()
        .json()
        .catch(() => null)
    };
  }
  async function login(discordId, actor, roles = []) {
    const start = await worker.fetch(new Request(ROOT + '/api/auth/discord', {headers: {'CF-Connecting-IP': actor}}), env);
    const state = new URL(start.headers.get('Location')).searchParams.get('state');
    const jar = {};
    for (const raw of start.headers.getSetCookie()) {
      const [pair] = raw.split(';');
      const i = pair.indexOf('=');
      jar[pair.slice(0, i)] = pair.slice(i + 1);
    }
    jars.set(actor, jar);
    const realFetch = globalThis.fetch;
    globalThis.fetch = async url =>
      new Response(
        JSON.stringify(String(url).endsWith('/token') ? {access_token: 'mock'} : {id: discordId, username: `Pilot ${discordId}`}),
        {headers: {'Content-Type': 'application/json'}}
      );
    try {
      await req(`/api/auth/discord/callback?code=test&state=${state}`, 'GET', null, actor);
    } finally {
      globalThis.fetch = realFetch;
    }
    setMember(DB.db, discordId, roles);
  }
  return {DB, env, req, login};
}

test('a pilot asks for a crew, every organiser is told, one creates it and the pilot is told', async () => {
  const {DB, req, login} = harness();
  await login(ADMIN, 'admin');
  await login(ORGA, 'orga', [ORGA_ROLE]);
  await login(PILOT, 'pilot');
  await login(MATE, 'mate');
  assert.equal(
    (
      await req(
        '/api/events',
        'POST',
        {name: '6h test', categories: ['Hypercar', 'GT3'], departures: [{date: '2090-10-15', time: '15:00'}]},
        'admin'
      )
    ).status,
    201
  );
  const event = (await req('/api/events', 'GET', null, 'pilot')).data.events[0],
    dep = event.departures[0];
  const base = `/api/events/${event.id}/departures/${dep.id}`;
  // Creating a crew stays with the organisers.
  assert.equal((await req(base + '/crews', 'POST', {name: 'Mine', category: 'GT3'}, 'pilot')).status, 403);
  // Not entered: no request.
  assert.equal((await req(base + '/crew-requests', 'POST', {name: 'Les Tortues', category: 'GT3'}, 'pilot')).status, 409);
  const mine = (await req(base + '/registrations', 'POST', {name: 'Pilot', category: 'GT3', status: 'whole'}, 'pilot')).data.id;
  const mate = (await req(base + '/registrations', 'POST', {name: 'Mate', category: 'GT3', status: 'whole'}, 'mate')).data.id;
  const sent = await req(base + '/crew-requests', 'POST', {name: 'Les Tortues', category: 'GT3', registrationIds: [mate]}, 'pilot');
  assert.equal(sent.status, 201);
  // A second request on the same start replaces the first.
  const again = await req(base + '/crew-requests', 'POST', {name: 'Les Tortues 2', category: 'GT3', registrationIds: [mate]}, 'pilot');
  assert.equal(again.status, 201);
  // The organisers (role « crews », and the admin from ADMIN_DISCORD_IDS only if he has a membership) see it; a pilot sees only his own.
  const seen = (await req('/api/crew-requests', 'GET', null, 'orga')).data.requests;
  assert.equal(seen.length, 1);
  assert.equal(seen[0].name, 'Les Tortues 2');
  assert.deepEqual(seen[0].registrationIds, [mine, mate]);
  assert.deepEqual((await req('/api/session?crewRequests=1', 'GET', null, 'orga')).data.crewRequests, seen);
  assert.deepEqual((await req('/api/session?crewRequests=1', 'GET', null, 'mate')).data.crewRequests, []);
  assert.equal((await req('/api/crew-requests', 'GET', null, 'mate')).data.requests.length, 0);
  assert.equal((await req('/api/crew-requests', 'GET', null, 'pilot')).data.requests[0].mine, true);
  const told = DB.db
    .prepare("SELECT user_id FROM notifications WHERE kind='crew_request'")
    .all()
    .map(row => row.user_id);
  assert.ok(told.includes(ORGA), 'the organiser is told on the site');
  assert.ok(!told.includes(PILOT));
  assert.ok(!told.includes(MATE));
  // A pilot does not treat requests.
  assert.equal((await req(`/api/crew-requests/${again.data.id}/refuse`, 'POST', {}, 'mate')).status, 403);
  // The organiser creates the crew without being put in it, adds the pilots, then closes the request.
  const crew = await req(base + '/crews', 'POST', {name: 'Les Tortues 2', category: 'GT3', join: false}, 'orga');
  assert.equal(crew.status, 201);
  assert.equal(crew.data.joined, false);
  assert.equal((await req(`/api/crew-requests/${again.data.id}/accept`, 'POST', {crewId: crew.data.id}, 'orga')).status, 200);
  assert.equal((await req('/api/crew-requests', 'GET', null, 'orga')).data.requests.length, 0);
  assert.equal(DB.db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE kind='crew_request_accepted' AND user_id=?").get(PILOT).n, 1);
});

test('joining an open crew never makes the pilot its manager', async () => {
  const {req, login} = harness();
  await login(ADMIN, 'admin');
  await login(ORGA, 'orga', [ORGA_ROLE]);
  await login(PILOT, 'pilot');
  await req('/api/events', 'POST', {name: '6h test', categories: ['GT3'], departures: [{date: '2090-10-15', time: '15:00'}]}, 'admin');
  const event = (await req('/api/events', 'GET', null, 'pilot')).data.events[0],
    dep = event.departures[0];
  const base = `/api/events/${event.id}/departures/${dep.id}`;
  const crew = (await req(base + '/crews', 'POST', {name: 'Open', category: 'GT3', join: false}, 'orga')).data.id;
  const mine = (await req(base + '/registrations', 'POST', {name: 'Pilot', category: 'GT3', status: 'whole'}, 'pilot')).data.id;
  let listing = (await req('/api/events', 'GET', null, 'pilot')).data.events[0].departures[0].crews[0];
  assert.equal(
    (await req(`/api/crews/${crew}/members`, 'POST', {registrationId: mine, version: listing.version, selfJoin: true}, 'pilot')).status,
    200
  );
  listing = (await req('/api/events', 'GET', null, 'pilot')).data.events[0].departures[0].crews[0];
  assert.equal(listing.canManage, false);
  assert.equal(listing.ownedByMe, false);
});

// « Demander un équipage » on Discord (Nathan 2026-11-09): the requests posted in the admins' channel, without a ping;
// the same card turns green once the crew is created, and goes when the request is cancelled.
test('a crew request is posted on Discord, turns green once created and goes when cancelled', async () => {
  const {DB, env, req, login} = harness();
  await login(ADMIN, 'admin');
  await login(ORGA, 'orga', [ORGA_ROLE]);
  await login(PILOT, 'pilot');
  await login(MATE, 'mate');
  await req('/api/events', 'POST', {name: '6h test', categories: ['GT3'], departures: [{date: '2090-10-15', time: '15:00'}]}, 'admin');
  const event = (await req('/api/events', 'GET', null, 'pilot')).data.events[0],
    dep = event.departures[0];
  const base = `/api/events/${event.id}/departures/${dep.id}`;
  const mine = (await req(base + '/registrations', 'POST', {name: 'Pilot', category: 'GT3', status: 'whole'}, 'pilot')).data.id;
  const mate = (await req(base + '/registrations', 'POST', {name: 'Mate', category: 'GT3', status: 'whole'}, 'mate')).data.id;
  const community = DB.db.prepare('SELECT id FROM communities LIMIT 1').get().id;
  DB.db
    .prepare(
      `INSERT INTO community_recap_settings(community_id,mode,scope,guild_id,destination_id,destination_name,layout) VALUES(?,?,?,?,?,?,?)`
    )
    .run(community, 'events', 'all', 'g', '', '', JSON.stringify({v: 1, mode: 'events', sims: 'all', requests: '900000000000000001'}));
  env.DISCORD_BOT_TOKEN = 'bot';
  const calls = [],
    realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init: any = {}) => {
    calls.push({url: String(url), method: init.method, body: init.body ? JSON.parse(init.body) : null});
    return new Response(JSON.stringify({id: '800000000000000001'}), {headers: {'Content-Type': 'application/json'}});
  };
  try {
    const sent = await req(base + '/crew-requests', 'POST', {name: 'Les Tortues', category: 'GT3', registrationIds: [mate]}, 'pilot');
    assert.equal(sent.status, 201);
    const post = calls.find(call => call.method === 'POST' && call.url.endsWith('/channels/900000000000000001/messages'));
    assert.ok(post, 'the card is posted in the chosen channel');
    assert.deepEqual(post.body.allowed_mentions, {parse: []});
    assert.match(post.body.embeds[0].title, /Demande d’équipage/);
    assert.match(post.body.embeds[0].description, /Les Tortues/);
    assert.equal(
      DB.db.prepare('SELECT discord_message_id FROM crew_requests WHERE id=?').get(sent.data.id).discord_message_id,
      '800000000000000001'
    );
    // The organiser creates it (maybe renamed): the same card turns green with the crew as made.
    const crew = (await req(base + '/crews', 'POST', {name: 'Les Lièvres', category: 'GT3', join: false}, 'orga')).data.id;
    calls.length = 0;
    assert.equal((await req(`/api/crew-requests/${sent.data.id}/accept`, 'POST', {crewId: crew}, 'orga')).status, 200);
    const edit = calls.find(call => call.method === 'PATCH' && call.url.endsWith('/messages/800000000000000001'));
    assert.ok(edit, 'the card is edited');
    assert.match(edit.body.embeds[0].title, /ÉQUIPAGE CRÉÉ · Les Lièvres/);
    assert.equal(edit.body.embeds[0].color, 0x23a55a);
    // Another start's request, cancelled by the pilot: its card is deleted.
    await req('/api/events', 'POST', {name: '4h test', categories: ['GT3'], departures: [{date: '2090-11-15', time: '15:00'}]}, 'admin');
    const other = (await req('/api/events', 'GET', null, 'pilot')).data.events.find(item => item.name === '4h test'),
      odep = other.departures[0];
    await req(
      `/api/events/${other.id}/departures/${odep.id}/registrations`,
      'POST',
      {name: 'Pilot', category: 'GT3', status: 'whole'},
      'pilot'
    );
    const second = (
      await req(`/api/events/${other.id}/departures/${odep.id}/crew-requests`, 'POST', {name: 'Solo', category: 'GT3'}, 'pilot')
    ).data.id;
    calls.length = 0;
    assert.equal((await req(`/api/crew-requests/${second}/cancel`, 'POST', {}, 'pilot')).status, 200);
    assert.ok(calls.some(call => call.method === 'DELETE' && call.url.endsWith('/messages/800000000000000001')));
    assert.ok(mine);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('a crew request card: no channel, never on dev, stale cards cleaned', async () => {
  assert.equal(requestsChannel(null), '');
  assert.equal(requestsChannel({enabled: 0, layout: JSON.stringify({requests: '900000000000000001'})}), '');
  assert.equal(requestsChannel({enabled: 1, layout: JSON.stringify({requests: '900000000000000001'})}), '900000000000000001');
  assert.equal(layoutInput({mode: 'events', sims: 'all', under: 'top', requests: '900000000000000001'}).requests, '900000000000000001');
  assert.throws(() => layoutInput({mode: 'events', sims: 'all', under: 'top', requests: 'général'}), /demandes d’équipage/);
  const pending = crewRequestCard({
    status: 'pending',
    requester: 'Max',
    name: 'Team @everyone',
    category: 'GT3',
    pilots: ['Max', 'Léo'],
    eventName: '6h',
    game: 'lmu',
    url: 'https://x'
  });
  assert.ok(!pending.description.includes('@'), 'no mention in a card');
  assert.match(crewRequestCard({status: 'refused', requester: 'Max', name: 'A', by: 'Nathan'}).title, /non retenue/);
  assert.equal(await cleanCrewRequestCards({SITE_ENV: 'development', DISCORD_BOT_TOKEN: 'bot'} as any), 0);
});

// Nathan 2026-11-09: « la création ne sauvegarde pas ce qu'ils ont demandé ». Whatever way the organiser places the
// pilot (pilots ticked, « Ajouter à… »), his request is answered and he is told once.
test('a request is answered as soon as its pilot is placed in a crew, whatever the way', async () => {
  const {DB, req, login} = harness();
  await login(ADMIN, 'admin');
  await login(ORGA, 'orga', [ORGA_ROLE]);
  await login(PILOT, 'pilot');
  await req('/api/events', 'POST', {name: '6h test', categories: ['GT3'], departures: [{date: '2090-10-15', time: '15:00'}]}, 'admin');
  const event = (await req('/api/events', 'GET', null, 'pilot')).data.events[0],
    dep = event.departures[0];
  const base = `/api/events/${event.id}/departures/${dep.id}`;
  const mine = (await req(base + '/registrations', 'POST', {name: 'Pilot', category: 'GT3', status: 'whole'}, 'pilot')).data.id;
  const sent = (await req(base + '/crew-requests', 'POST', {name: 'Les Tortues', category: 'GT3'}, 'pilot')).data.id;
  const crew = (await req(base + '/crews', 'POST', {name: 'Autre nom', category: 'GT3', join: false}, 'orga')).data.id;
  const version = (await req('/api/events', 'GET', null, 'orga')).data.events[0].departures[0].crews[0].version;
  assert.equal((await req(`/api/crews/${crew}/members`, 'POST', {registrationId: mine, version}, 'orga')).status, 200);
  assert.equal(DB.db.prepare('SELECT status FROM crew_requests WHERE id=?').get(sent).status, 'accepted');
  const kinds = DB.db
    .prepare('SELECT kind FROM notifications WHERE user_id=? ORDER BY rowid')
    .all(PILOT)
    .map(row => row.kind);
  assert.deepEqual(
    kinds.filter(kind => kind.startsWith('crew_')),
    ['crew_request_accepted'],
    'told once, not twice'
  );
  // The crew window still closes it afterwards (it refreshes the Discord card): no error.
  assert.equal((await req(`/api/crew-requests/${sent}/accept`, 'POST', {crewId: crew}, 'orga')).status, 200);
  assert.equal((await req(`/api/crew-requests/${sent}/refuse`, 'POST', {}, 'orga')).status, 404);
});

// Nathan 2026-11-09: « le pilote est toujours inscrit sur des horaires de la même journée ».
test('placed in a crew, the pilot leaves his other starts of the same day, not those of another day or in a crew', async () => {
  const {req, login} = harness();
  await login(ADMIN, 'admin');
  await login(ORGA, 'orga', [ORGA_ROLE]);
  await login(PILOT, 'pilot');
  await req(
    '/api/events',
    'POST',
    {
      name: '6h test',
      categories: ['GT3'],
      departures: [
        {date: '2090-10-15', time: '15:00'},
        {date: '2090-10-15', time: '21:00'},
        {date: '2090-10-16', time: '15:00'}
      ]
    },
    'admin'
  );
  const event = (await req('/api/events', 'GET', null, 'pilot')).data.events[0];
  const [first, evening, nextDay] = event.departures;
  const enter = dep =>
    req(`/api/events/${event.id}/departures/${dep.id}/registrations`, 'POST', {name: 'Pilot', category: 'GT3', status: 'whole'}, 'pilot');
  const placed = (await enter(first)).data.id;
  await enter(evening);
  await enter(nextDay);
  const crew = (
    await req(`/api/events/${event.id}/departures/${first.id}/crews`, 'POST', {name: 'Crew', category: 'GT3', join: false}, 'orga')
  ).data.id;
  const version = (await req('/api/events', 'GET', null, 'orga')).data.events[0].departures[0].crews[0].version;
  const added = await req(`/api/crews/${crew}/members`, 'POST', {registrationId: placed, version}, 'orga');
  assert.equal(added.status, 200);
  assert.equal(added.data.removedRegistrations, 1);
  const mine = (await req('/api/events', 'GET', null, 'pilot')).data.events[0].departures.map(
    dep => dep.availability.filter(reg => reg.mine).length
  );
  assert.deepEqual(mine, [1, 0, 1]);
});

// « Chercher un pilote » (Nathan 2026-12-24): one message per crew with a hole, in the race's thread or a channel; it turns
// green once every hour is covered.
test('a crew with a hole looks for a pilot on Discord: read, sent once, green once complete', async () => {
  const {DB, env, req, login} = harness();
  await login(ADMIN, 'admin');
  await login(ORGA, 'orga', [ORGA_ROLE]);
  await login(PILOT, 'pilot');
  await login(MATE, 'mate');
  await req('/api/events', 'POST', {name: '6h test', categories: ['GT3'], departures: [{date: '2090-10-15', time: '15:00'}]}, 'admin');
  const event = (await req('/api/events', 'GET', null, 'pilot')).data.events[0],
    base = `/api/events/${event.id}/departures/${event.departures[0].id}`;
  DB.db.prepare('UPDATE events SET duration_minutes=360,duration_hours=6').run();
  const mine = (await req(base + '/registrations', 'POST', {name: 'Pilot', category: 'GT3', status: 'h1,h2,h3,h4'}, 'pilot')).data.id;
  const mate = (await req(base + '/registrations', 'POST', {name: 'Mate', category: 'GT3', status: 'h5,h6'}, 'mate')).data.id;
  const crew = (await req(base + '/crews', 'POST', {name: 'Team Dune', category: 'GT3', join: false}, 'orga')).data.id;
  const version = () => DB.db.prepare('SELECT version FROM crews WHERE id=?').get(crew).version;
  const join = id => req(`/api/crews/${crew}/members`, 'POST', {registrationId: id, version: version()}, 'orga');
  assert.equal((await join(mine)).status, 200);
  const community = DB.db.prepare('SELECT id, slug FROM communities LIMIT 1').get();
  const setting = calls =>
    DB.db
      .prepare(
        `INSERT OR REPLACE INTO community_recap_settings(community_id,mode,scope,guild_id,destination_id,destination_name,layout) VALUES(?,?,?,?,?,?,?)`
      )
      .run(community.id, 'events', 'all', 'g', '', '', JSON.stringify({v: 1, mode: 'events', sims: 'all', ...(calls ? {calls} : {})}));
  const call = `/api/crews/${crew}/call`;
  env.DISCORD_BOT_TOKEN = 'bot';
  const sent = [],
    realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init: any = {}) => {
    sent.push({url: String(url), method: init.method, body: init.body ? JSON.parse(init.body) : null});
    return new Response(JSON.stringify({id: '800000000000000009', name: 'recherche'}), {headers: {'Content-Type': 'application/json'}});
  };
  const messages = () => sent.filter(item => item.method === 'POST' && item.url.endsWith('/messages'));
  try {
    // No Discord setting, or switched off: no button, nothing sent.
    assert.equal((await req('/api/crew-calls', 'GET', null, 'orga')).data.on, false);
    setting('off');
    assert.equal((await req('/api/crew-calls', 'GET', null, 'orga')).data.on, false);
    assert.equal((await req(call, 'POST', {}, 'orga')).status, 409);
    setting('');
    assert.deepEqual((await req('/api/crew-calls', 'GET', null, 'orga')).data, {on: true, crews: []});
    assert.equal((await req(call, 'POST', {}, 'pilot')).status, 403, 'organisers only');
    const read = (await req(call, 'GET', null, 'orga')).data;
    assert.equal(read.title, '🙋 Team Dune cherche un pilote');
    assert.ok(read.lines.includes('🕔 À couvrir : **19h00–21h30**'), 'until the real finish');
    assert.deepEqual([read.place, read.ready], ['thread', false]);
    // Its thread is not open yet: the bot's next pass opens it, then posts.
    const asked = await req(call, 'POST', {}, 'orga');
    assert.deepEqual([asked.status, asked.data.posted, messages().length], [201, false, 0]);
    assert.equal(DB.db.prepare('SELECT count(*) n FROM discord_pending_races WHERE event_id=?').get(event.id).n, 1);
    const site = {...community, modules: {}} as any,
      settings = DB.db.prepare('SELECT * FROM community_recap_settings').get();
    assert.deepEqual(
      (await expectedRaceThreads(env, site, settings)).map(item => item.id),
      [event.id],
      'long before its week'
    );
    assert.equal((await req(call, 'POST', {}, 'orga')).status, 409, 'one search per crew');
    await followCrewCalls(env, site);
    assert.equal(messages().length, 0);
    DB.db
      .prepare(
        "INSERT INTO discord_recap_publications(community_id,event_id,guild_id,marker,channel_id,in_thread) VALUES(?,?,'g','m','900000000000000007',1)"
      )
      .run(community.id, event.id);
    await followCrewCalls(env, site);
    await followCrewCalls(env, site);
    assert.equal(messages().length, 1, 'posted once');
    assert.ok(messages()[0].url.endsWith('/channels/900000000000000007/messages'));
    assert.deepEqual(messages()[0].body.allowed_mentions, {parse: []});
    assert.match(messages()[0].body.embeds[0].description, /\[Je peux rouler\]\(https:\/\/[^)]+\/c\//);
    // Mate covers the end: green, and the search is over.
    assert.equal((await join(mate)).status, 200);
    sent.length = 0;
    await followCrewCalls(env, site);
    const edit = sent.find(item => item.method === 'PATCH');
    assert.equal(edit.body.embeds[0].title, '✅ Team Dune est complet');
    assert.match(edit.body.embeds[0].description, /Merci à \*\*Pilot \d+\*\*/);
    assert.deepEqual((await req('/api/crew-calls', 'GET', null, 'orga')).data.crews, []);
    // A channel: posted at once, with a thread to answer; the crew deleted, its message goes.
    setting('900000000000000003');
    DB.db.prepare('DELETE FROM crew_members WHERE registration_id=?').run(mate);
    sent.length = 0;
    assert.equal((await req(call, 'POST', {}, 'orga')).data.posted, true);
    assert.ok(messages()[0].url.endsWith('/channels/900000000000000003/messages'));
    assert.ok(sent.some(item => item.url.endsWith('/messages/800000000000000009/threads')));
    DB.db.prepare('DELETE FROM crews WHERE id=?').run(crew);
    await followCrewCalls(env, site);
    assert.ok(sent.some(item => item.method === 'DELETE' && item.url.endsWith('/messages/800000000000000009')));
    assert.equal(DB.db.prepare('SELECT count(*) n FROM crew_calls WHERE closed_at IS NULL').get().n, 0);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('the setting of the calls: the thread by default, off or a channel; never on dev', async () => {
  const input = (calls?: string) => layoutInput({mode: 'events', sims: 'all', under: 'top', calls});
  assert.equal(input().calls, undefined);
  assert.equal(input('thread').calls, undefined);
  assert.equal(input('off').calls, 'off');
  assert.throws(() => input('général'), /recherche de pilotes/);
  assert.equal(callsPlace(null), '');
  assert.equal(callsPlace({enabled: 1, layout: '{}'}), 'thread');
  assert.equal(callsPlace({enabled: 0, layout: '{}'}), '');
  assert.equal(await followCrewCalls({SITE_ENV: 'development', DISCORD_BOT_TOKEN: 'bot'} as any, {id: 'x'} as any), 0);
  const race = {duration_minutes: 150},
    start = Date.UTC(2026, 11, 26, 14);
  assert.deepEqual(openHours(race, start, ['h2']), ['15h00–16h00', '17h00–18h00'], '2 h 30, then 30 minutes before the green flag');
});

test('D3/D4: authoritative transfer states and a version-bound, silent entry undo', async () => {
  const {DB, req, login} = harness();
  await login(ADMIN, 'admin');
  await login(ORGA, 'orga', [ORGA_ROLE]);
  await login(PILOT, 'pilot');
  await login(MATE, 'mate');
  assert.equal(
    (
      await req(
        '/api/events',
        'POST',
        {name: 'Confirmation', categories: ['GT3'], departures: [{date: '2090-10-15', time: '15:00'}]},
        'admin'
      )
    ).status,
    201
  );
  const event = (await req('/api/events', 'GET', null, 'admin')).data.events[0];
  const base = `/api/events/${event.id}/departures/${event.departures[0].id}`;
  const ids = [];
  for (const actor of ['pilot', 'mate', 'admin', 'orga']) {
    const result = await req(base + '/registrations', 'POST', {name: actor, category: 'GT3', status: 'whole'}, actor);
    assert.equal(result.status, 201);
    ids.push(result.data.id);
  }
  const create = async (name, registrationIds) => {
    const result = await req(base + '/crews', 'POST', {name, category: 'GT3', car: 'BMW M4 LMGT3', join: false, registrationIds}, 'admin');
    assert.equal(result.status, 201, JSON.stringify(result.data));
    return result.data.id;
  };
  const a = await create('Source', ids.slice(0, 2)),
    b = await create('Target', ids.slice(2));
  const current = async id => (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures[0].crews.find(c => c.id === id);
  const patch = async (id, input, actor = 'admin') =>
    req('/api/crews/' + id, 'PATCH', {version: (await current(id)).version, ...input}, actor);
  const count = () => Number(DB.db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE kind='crew_entered'").get().n);
  assert.equal((await patch(a, {gameEntered: true})).status, 200);
  assert.equal((await patch(b, {gameEntered: true})).status, 200);
  const moved = await req(
    `/api/crews/${a}/members/${ids[1]}`,
    'PATCH',
    {version: (await current(a)).version, targetCrewId: b, targetVersion: (await current(b)).version},
    'admin'
  );
  assert.equal(moved.status, 200);
  assert.deepEqual(
    moved.data.entryStates.map(s => [s.id, s.gameEntered, s.gameReview]).sort(),
    [
      [a, false, true],
      [b, false, true]
    ].sort()
  );
  assert.equal((await current(a)).gameReview, true);
  // A one-pilot crew still requires explicit confirmation, even after invalidation.
  assert.equal((await patch(a, {gameEntered: true})).status, 409);
  const confirmed = await patch(a, {gameEntered: true, singlePilotConfirmed: true});
  assert.equal(confirmed.status, 200);
  assert.ok(confirmed.data.undoToken);
  const beforeUndo = count();
  assert.equal((await patch(a, {gameEntered: false, undoToken: confirmed.data.undoToken}, 'pilot')).status, 403);
  assert.equal(
    (await patch(a, {gameEntered: false, undoToken: confirmed.data.undoToken}, 'orga')).status,
    409,
    'receipt belongs to its manager'
  );
  assert.equal((await patch(a, {gameEntered: false, undoToken: confirmed.data.undoToken + 'tampered'})).status, 409);
  const undone = await patch(a, {gameEntered: false, undoToken: confirmed.data.undoToken});
  assert.equal(undone.status, 200);
  assert.equal(undone.data.gameReview, true);
  assert.equal((await current(a)).gameReview, true);
  assert.equal(count(), beforeUndo);
  assert.equal((await patch(a, {gameEntered: false, undoToken: confirmed.data.undoToken})).status, 409, 'cannot replay');
  // Undo the voluntary withdrawal by a manager without another notification.
  assert.equal((await patch(a, {gameEntered: true, singlePilotConfirmed: true})).status, 200);
  const withdrew = await patch(a, {gameEntered: false});
  assert.equal(withdrew.status, 200);
  const beforeRestore = count();
  const restored = await patch(a, {gameEntered: true, undoToken: withdrew.data.undoToken});
  assert.equal(restored.status, 200);
  assert.equal(restored.data.gameEntered, true);
  assert.equal(count(), beforeRestore);
  // A rename keeps confirmation but invalidates a receipt of the preceding version.
  const again = await patch(a, {gameEntered: false});
  const old = await current(a);
  const renamed = await patch(a, {name: 'Renamed', category: old.category, car: old.car});
  assert.equal(renamed.status, 200);
  assert.equal(renamed.data.entryStates[0].gameEntered, false);
  assert.equal((await patch(a, {gameEntered: true, undoToken: again.data.undoToken})).status, 409);
  // A detail change returns the database-triggered status.
  const initial = await current(b);
  assert.equal((await patch(b, {gameEntered: true})).status, 200);
  const renamedConfirmed = await patch(b, {name: 'Renamed target', category: initial.category, car: initial.car});
  assert.equal(renamedConfirmed.data.entryStates[0].gameEntered, true);
  const car = await patch(b, {name: 'Renamed target', category: initial.category, car: 'Ferrari 296 LMGT3'});
  assert.equal(car.data.entryStates[0].gameReview, true);
});

test('D5: splitting a crew is atomic, rejects a competing version and preserves voluntary empty crews', async () => {
  const {DB, req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  await login(MATE, 'mate');
  await req('/api/events', 'POST', {name: 'Split', categories: ['GT3'], departures: [{date: '2090-10-15', time: '15:00'}]}, 'admin');
  const event = (await req('/api/events', 'GET', null, 'admin')).data.events[0];
  const base = `/api/events/${event.id}/departures/${event.departures[0].id}`;
  const a = (await req(base + '/registrations', 'POST', {name: 'Pilot', category: 'GT3', status: 'whole'}, 'pilot')).data.id;
  const b = (await req(base + '/registrations', 'POST', {name: 'Mate', category: 'GT3', status: 'whole'}, 'mate')).data.id;
  const created = await req(base + '/crews', 'POST', {name: 'Source', category: 'GT3', registrationIds: [a, b], join: false}, 'admin');
  assert.equal(created.status, 201);
  const id = created.data.id;
  const get = async () => (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures[0].crews;
  const start = (await get())[0];
  assert.equal((await req('/api/crews/' + id, 'PATCH', {version: start.version, gameEntered: true}, 'admin')).status, 200);
  const current = async () => (await get()).find(c => c.id === id);
  const request = async (version, actor = 'admin') =>
    req(
      base + '/crews',
      'POST',
      {name: 'Split', category: 'GT3', registrationIds: [], join: false, transferFrom: {crewId: id, registrationId: a, version}},
      actor
    );
  assert.equal((await request((await current()).version, 'pilot')).status, 403);
  assert.equal((await request((await current()).version - 1)).status, 409);
  assert.equal((await get()).length, 1);
  // A competing edit arrives between the source lookup and the atomic batch.
  const original = DB.batch.bind(DB);
  DB.batch = async statements => {
    DB.batch = original;
    DB.db.prepare('UPDATE crews SET version=version+1 WHERE id=?').run(id);
    return original(statements);
  };
  assert.equal((await request((await current()).version)).status, 409);
  assert.equal((await get()).length, 1);
  assert.deepEqual((await current()).registrationIds.sort(), [a, b].sort());
  // A SQL failure during the second statement rolls back the insert.
  DB.db.exec(
    "CREATE TRIGGER test_split_failure BEFORE UPDATE OF crew_id ON crew_members BEGIN SELECT RAISE(ABORT,'test split failure'); END"
  );
  assert.equal((await request((await current()).version)).status, 503);
  DB.db.exec('DROP TRIGGER test_split_failure');
  assert.equal((await get()).length, 1);
  assert.deepEqual((await current()).registrationIds.sort(), [a, b].sort());
  const version = (await current()).version;
  const moved = await request(version);
  assert.equal(moved.status, 201, JSON.stringify(moved.data));
  assert.deepEqual((await current()).registrationIds, [b]);
  assert.equal((await current()).gameReview, true);
  assert.deepEqual((await get()).find(c => c.id === moved.data.id).registrationIds, [a]);
  assert.equal((await request(version)).status, 409);
  assert.equal((await get()).length, 2);
  assert.equal(
    (await req(base + '/crews', 'POST', {name: 'Voluntary empty', category: 'GT3', join: false, registrationIds: []}, 'admin')).status,
    201
  );
  assert.equal((await get()).length, 3);
  assert.deepEqual((await get()).find(c => c.name === 'Voluntary empty').registrationIds, []);
});

test('D6: partial request must be explicit, with the current free composition checked transactionally', async () => {
  const {DB, req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  await login(MATE, 'mate');
  await req('/api/events', 'POST', {name: 'Request', categories: ['GT3'], departures: [{date: '2090-10-15', time: '15:00'}]}, 'admin');
  const event = (await req('/api/events', 'GET', null, 'admin')).data.events[0];
  const base = `/api/events/${event.id}/departures/${event.departures[0].id}`;
  const mine = (await req(base + '/registrations', 'POST', {name: 'Pilot', category: 'GT3', status: 'whole'}, 'pilot')).data.id;
  const mate = (await req(base + '/registrations', 'POST', {name: 'Mate', category: 'GT3', status: 'whole'}, 'mate')).data.id;
  const requested = await req(base + '/crew-requests', 'POST', {name: 'Les Tortues', category: 'GT3', registrationIds: [mate]}, 'pilot');
  assert.equal(requested.status, 201);
  const requestId = requested.data.id;
  const get = async () => (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures[0].crews;
  const create = (registrationIds, requestPartialConfirmed = false) =>
    req(
      base + '/crews',
      'POST',
      {name: 'Les Tortues', category: 'GT3', join: false, registrationIds, requestId, requestPartialConfirmed},
      'admin'
    );
  // An invitation that is still free must not be silently skipped.
  assert.equal((await create([mine], true)).status, 409);
  const other = await req(base + '/crews', 'POST', {name: 'Other', category: 'GT3', registrationIds: [mate], join: false}, 'admin');
  assert.equal(other.status, 201);
  assert.equal((await create([mine])).status, 409);
  assert.equal((await create([mine, mate])).status, 409);
  assert.equal((await get()).length, 1);
  // Simulate the invited member becoming free at the last moment.
  const original = DB.batch.bind(DB);
  DB.batch = async statements => {
    DB.batch = original;
    DB.db.prepare('DELETE FROM crew_members WHERE registration_id=?').run(mate);
    return original(statements);
  };
  assert.equal((await create([mine], true)).status, 409);
  assert.equal((await get()).length, 1);
  const origin = (await get())[0];
  assert.equal(
    (await req('/api/crews/' + origin.id + '/members', 'POST', {version: origin.version, registrationId: mate}, 'admin')).status,
    200
  );
  const partial = await create([mine], true);
  assert.equal(partial.status, 201, JSON.stringify(partial.data));
  assert.deepEqual((await get()).find(c => c.id === other.data.id).registrationIds, [mate]);
  assert.deepEqual((await get()).find(c => c.id === partial.data.id).registrationIds, [mine]);
  assert.equal((await req('/api/crew-requests', 'GET', null, 'admin')).data.requests.length, 0);
});
