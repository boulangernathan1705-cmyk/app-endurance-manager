import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import worker from '../server/worker.ts';
import {syncIracingEvents, importNextCommunity} from '../server/iracing-import.ts';
import {SEASON} from './fixtures/iracing-season.ts';
import {SEASON_S4} from './fixtures/iracing-s4-import.ts';
import {linkTestServer, setMember} from './fixtures/discord-server.ts';

// Separation between communities, with every migration applied in order (as in production) and two
// communities: commu-dev (all the existing data) and commu-test.
const ROOT = 'https://site.example';
const ADMIN = '111111111111111111',
  PILOT = '222222222222222222';
const DEV = 'e0a1c0de-0000-4000-8000-000000000001',
  TEST = 'e0a1c0de-0000-4000-8000-000000000002';
const MIGRATIONS = readdirSync(new URL('../migrations/', import.meta.url))
  .filter(name => name.endsWith('.sql'))
  .sort();

class D1 {
  db: any;
  applied: any;
  constructor() {
    this.db = new DatabaseSync(':memory:');
    this.db.exec('PRAGMA foreign_keys=ON;');
    this.applied = new Set();
  }
  // Applies the migrations not applied yet, up to (excluding) `until`, like D1 does.
  migrate(until = null) {
    for (const file of MIGRATIONS) {
      if (until && file >= until) break;
      if (this.applied.has(file)) continue;
      this.db.exec(readFileSync(new URL(`../migrations/${file}`, import.meta.url), 'utf8'));
      this.applied.add(file);
    }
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
  DB.migrate();
  DB.db.prepare("INSERT INTO communities(id,slug,name,short_name,created_at) VALUES(?,'commu-test','Commu Test','TEST',0)").run(TEST);
  // Each community has its Discord server; the test players are members of both.
  linkTestServer(DB.db, DEV);
  DB.db.prepare("UPDATE communities SET discord_guild_id='900000000000000009' WHERE id=?").run(TEST);
  DB.db
    .prepare('INSERT INTO community_role_permissions(community_id,discord_role_id,permissions,updated_at) VALUES(?,?,?,0)')
    .run(TEST, '900000000000000009', JSON.stringify(['access', 'endurance', 'solo_open']));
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
  async function login(discordId, actor) {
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
    for (const community of [DEV, TEST]) setMember(DB.db, discordId, [], {communityId: community});
  }
  const inCommunity = slug => {
    env.COMMUNITY = slug;
  };
  return {DB, env, req, login, inCommunity};
}
const race = {name: '6h SPA', circuit: 'spa', categories: ['Hypercar'], departures: [{date: '2090-10-15', time: '20:00'}]};

test('pilot names follow the reader’s site and expose alternate nicknames only in accessible communities', async () => {
  const {DB, req, login, inCommunity} = harness();
  const SUBJECT = '333333333333333333';
  await login(ADMIN, 'admin');
  await login(PILOT, 'reader');
  await login(SUBJECT, 'subject');
  const nick = (community, name) =>
    DB.db.prepare('UPDATE memberships SET nickname=? WHERE user_id=? AND community_id=?').run(name, SUBJECT, community);
  nick(DEV, 'Nathan FMT');
  nick(TEST, 'Nathan TDZ');
  const created = await req('/api/events', 'POST', {...race, official: true}, 'admin');
  assert.equal(created.status, 201);
  const event = (await req('/api/events', 'GET', null, 'reader')).data.events.find(item => item.id === created.data.id);
  inCommunity('commu-test');
  assert.equal(
    (
      await req(
        `/api/events/${event.id}/departures/${event.departures[0].id}/registrations`,
        'POST',
        {name: 'Ignored typed name', category: 'Hypercar', status: 'whole'},
        'subject'
      )
    ).status,
    201
  );
  const entries = async () =>
    (await req('/api/events', 'GET', null, 'reader')).data.events.find(item => item.id === event.id).departures[0].availability;
  let pilot = (await entries())[0];
  assert.equal(pilot.name, 'Nathan TDZ');
  assert.deepEqual(
    pilot.otherNames.map(item => item.name),
    ['Nathan FMT']
  );
  assert.equal(
    (await req('/api/session', 'GET', null, 'subject')).data.user.name,
    'Nathan TDZ',
    'profile and recap use the site nickname too'
  );
  inCommunity('commu-dev');
  pilot = (await entries())[0];
  assert.equal(pilot.name, 'Nathan FMT');
  assert.equal(pilot.community.id, TEST, 'the entry badge retains the represented community');
  assert.deepEqual(
    pilot.otherNames.map(item => item.name),
    ['Nathan TDZ']
  );
  const originalId = pilot.id,
    originalParticipant = pilot.participantId;
  nick(DEV, 'Nathan FMT renamed');
  const renamed = (await entries())[0];
  assert.equal(renamed.name, 'Nathan FMT renamed', 'renaming does not require re-registering');
  assert.equal(renamed.id, originalId);
  assert.equal(renamed.participantId, originalParticipant, 'display names never change the pilot identity');
  DB.db.prepare("UPDATE memberships SET status='left' WHERE user_id=? AND community_id=?").run(SUBJECT, DEV);
  assert.equal((await entries())[0].name, 'Nathan TDZ', 'only a shared active membership supplies a nickname');
  DB.db.prepare("UPDATE memberships SET status='member' WHERE user_id=? AND community_id=?").run(SUBJECT, DEV);
  DB.db.prepare("UPDATE memberships SET status='left' WHERE user_id=? AND community_id=?").run(PILOT, DEV);
  inCommunity('commu-test');
  pilot = (await entries())[0];
  assert.equal(pilot.name, 'Nathan TDZ');
  assert.equal(pilot.otherNames, undefined, 'a TDZ-only reader cannot see the FMT nickname');
  nick(TEST, '');
  assert.equal((await entries())[0].name, `Pilot ${SUBJECT}`, 'missing server nickname falls back to the global Discord name');
  DB.db.prepare("UPDATE memberships SET status='member' WHERE user_id=? AND community_id=?").run(PILOT, DEV);
  DB.db.prepare('DELETE FROM community_role_permissions WHERE community_id=?').run(DEV);
  assert.equal((await entries())[0].otherNames, undefined, 'revoked site access also hides alternate nicknames');
});

test('migration 0034: existing data goes to commu-dev, community addresses follow the rules', () => {
  const DB = new D1();
  DB.migrate('0034_communities.sql');
  const db = DB.db;
  db.prepare("INSERT INTO users(id,name,role,created_at) VALUES(?,'Admin','organizer',0)").run(ADMIN);
  db.prepare(
    'INSERT INTO events(id,name,categories,departures,created_by,created_at) VALUES(\'e1\',\'Race\',\'["GT3"]\',\'[{"id":"d1","date":"2090-01-01","time":"12:00","startsAt":3786000000000}]\',?,1)'
  ).run(ADMIN);
  db.prepare("INSERT INTO participants(id,name,user_id,created_at) VALUES('p1','Admin',?,1)").run(ADMIN);
  db.prepare(
    "INSERT INTO registrations(id,event_id,departure_id,user_id,name,name_key,category,status,created_at,participant_id) VALUES('r1','e1','d1',?,'Admin','admin','GT3','whole',1,'p1')"
  ).run(ADMIN);
  db.prepare("INSERT INTO crews(id,event_id,departure_id,name,category,created_at) VALUES('c1','e1','d1','Team','GT3',1)").run();
  db.prepare("INSERT INTO iracing_imports(external_id,event_id,created_at) VALUES('series:x:2090-01-01','e1',1)").run();
  db.prepare("INSERT INTO discord_weekly_state(key) VALUES('lmu-weekly-v1')").run();
  DB.migrate('0040_official_iracing_merge.sql');
  for (const table of ['events', 'registrations', 'crews', 'participants', 'iracing_imports'])
    assert.deepEqual(
      db
        .prepare(`SELECT DISTINCT community_id FROM ${table}`)
        .all()
        .map(row => row.community_id),
      [DEV],
      table
    );
  // Then the imported iRacing race becomes official (0040), its entries and crews staying in commu-dev.
  DB.migrate();
  assert.deepEqual(db.prepare("SELECT community_id FROM events WHERE id='e1'").get().community_id, 'official');
  assert.deepEqual(db.prepare("SELECT community_id FROM registrations WHERE id='r1'").get().community_id, DEV);
  assert.equal(
    db.prepare('SELECT key FROM discord_weekly_state').get().key,
    `${DEV}:lmu-weekly-v1`,
    'the existing Discord message is kept'
  );
  assert.equal(db.prepare('SELECT slug FROM communities').get().slug, 'commu-dev');
  const add = slug => () =>
    db.prepare("INSERT INTO communities(id,slug,name,short_name,created_at) VALUES(?,?,'X','X',0)").run(crypto.randomUUID(), slug);
  for (const bad of ['www', 'admin', 'dev', 'Majuscule', 'avec espace', '-tiret', 'tiret-', 'a', 'é'])
    assert.throws(add(bad), undefined, bad);
  add('tdz')();
  add('team-42')();
  assert.throws(() => db.prepare("UPDATE communities SET slug='autre' WHERE slug='tdz'").run(), /community_slug_fixed/);
});

test('a community never sees, reaches or changes the data of another one', async () => {
  const {req, login, inCommunity} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  // commu-dev: a race, an entry and a crew.
  assert.equal((await req('/api/events', 'POST', race, 'admin')).status, 201);
  const event = (await req('/api/events', 'GET', null, 'admin')).data.events[0];
  const base = `/api/events/${event.id}/departures/${event.departures[0].id}`;
  const entry = await req(base + '/registrations', 'POST', {name: 'Leo', category: 'Hypercar', status: 'whole'}, 'pilot');
  assert.equal(entry.status, 201);
  const crew = await req(base + '/crews', 'POST', {name: 'Team', category: 'Hypercar'}, 'admin');
  assert.equal(crew.status, 201);
  // commu-test sees nothing and reaches nothing by id.
  inCommunity('commu-test');
  assert.equal((await req('/api/events', 'GET', null, 'admin')).data.events.length, 0);
  assert.equal((await req(`/api/events/${event.id}`, 'PATCH', {...race, version: event.version}, 'admin')).status, 404);
  assert.equal((await req(`/api/events/${event.id}`, 'DELETE', {version: event.version}, 'admin')).status, 404);
  assert.equal((await req(base + '/registrations', 'POST', {name: 'Leo', category: 'Hypercar', status: 'whole'}, 'pilot')).status, 404);
  assert.equal((await req(base + '/crews', 'POST', {name: 'Intruder', category: 'Hypercar'}, 'admin')).status, 404);
  assert.equal((await req(`/api/crews/${crew.data.id}`, 'DELETE', {version: 1}, 'admin')).status, 404);
  assert.equal((await req(`/api/crews/${crew.data.id}/members`, 'POST', {registrationId: entry.data.id, version: 1}, 'admin')).status, 404);
  assert.equal((await req(`/api/registrations/${entry.data.id}`, 'DELETE', {version: 1}, 'pilot')).status, 404);
  assert.equal(
    (await req(`/api/registrations/${entry.data.id}/departure`, 'PATCH', {departureId: event.departures[0].id, version: 1}, 'pilot'))
      .status,
    404
  );
  assert.ok(
    (await req('/api/participants', 'GET', null, 'admin')).data.participants.every(item => item.participantId === null),
    'no pilot entry of commu-dev'
  );
  assert.equal((await req('/api/events', 'GET', null, 'guest')).status, 401, 'not signed in: nothing');
  // Its own race stays its own.
  assert.equal((await req('/api/events', 'POST', {...race, name: '4h FUJI', circuit: 'fuji'}, 'admin')).status, 201);
  assert.deepEqual(
    (await req('/api/events', 'GET', null, 'admin')).data.events.map(item => item.name),
    ['4h FUJI']
  );
  inCommunity('commu-dev');
  assert.deepEqual(
    (await req('/api/events', 'GET', null, 'admin')).data.events.map(item => item.name),
    ['6h SPA']
  );
  assert.equal(
    (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures[0].availability.length,
    1,
    'commu-dev data untouched'
  );
});

test('the database itself refuses mixing communities or moving data between them', async () => {
  const {DB, req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  await req('/api/events', 'POST', race, 'admin');
  const event = (await req('/api/events', 'GET', null, 'admin')).data.events[0];
  const base = `/api/events/${event.id}/departures/${event.departures[0].id}`;
  const entry = await req(base + '/registrations', 'POST', {name: 'Leo', category: 'Hypercar', status: 'whole'}, 'pilot');
  const db = DB.db,
    participant = db.prepare('SELECT participant_id FROM registrations WHERE id=?').get(entry.data.id).participant_id;
  assert.throws(
    () =>
      db
        .prepare(
          `INSERT INTO registrations(id,event_id,departure_id,name,name_key,category,status,created_at,participant_id,community_id) VALUES('x',?,?,'X','x','Hypercar','whole',1,?,?)`
        )
        .run(event.id, event.departures[0].id, participant, TEST),
    /community_mismatch/
  );
  assert.throws(
    () =>
      db
        .prepare(`INSERT INTO crews(id,event_id,departure_id,name,category,created_at,community_id) VALUES('x',?,?,'X','Hypercar',1,?)`)
        .run(event.id, event.departures[0].id, TEST),
    /community_mismatch/
  );
  assert.throws(
    () =>
      db.prepare(`INSERT INTO events(id,name,categories,departures,created_by,created_at) VALUES('y','Y','["GT3"]','[]',?,1)`).run(ADMIN),
    /community_invalid/,
    'a race without community is refused'
  );
  for (const table of ['events', 'registrations', 'participants'])
    assert.throws(() => db.prepare(`UPDATE ${table} SET community_id=?`).run(TEST), /community_fixed/, table);
  db.prepare(
    `INSERT INTO events(id,name,categories,departures,created_by,created_at,community_id) VALUES('other','Other','["Hypercar"]',?,?,1,?)`
  ).run(JSON.stringify([{id: 'od', date: '2090-10-15', time: '20:00', startsAt: 3811953600000}]), ADMIN, TEST);
  db.prepare(
    `INSERT INTO crews(id,event_id,departure_id,name,category,created_at,community_id) VALUES('oc','other','od','Other','Hypercar',1,?)`
  ).run(TEST);
  assert.throws(
    () => db.prepare("INSERT INTO crew_members(registration_id,crew_id) VALUES(?, 'oc')").run(entry.data.id),
    /community_mismatch|crew_membership_invalid/
  );
});

test('official iRacing races are imported once, common to the communities that show the iRacing calendar', async () => {
  const {DB, env} = harness();
  DB.db.prepare('UPDATE communities SET modules=\'{"iracingImport":true}\' WHERE id=?').run(TEST);
  const future = JSON.parse(JSON.stringify(SEASON).replaceAll('2026-', '2099-'));
  const fetchImpl = async url =>
    new Response(
      JSON.stringify(String(url).includes('wp-json') ? [] : String(url).endsWith('manifest.json') ? {current: '2099S4'} : future)
    );
  const first = await syncIracingEvents(env, {fetchImpl});
  const count = id => DB.db.prepare('SELECT COUNT(*) n FROM events WHERE community_id=?').get(id).n;
  assert.ok(count('official') > 0);
  assert.equal(first.created, count('official'));
  assert.equal(count(DEV) + count(TEST), 0, 'no copy per community');
  assert.equal((await syncIracingEvents(env, {fetchImpl})).created, 0, 'imported once');
});

// Calls to the database the way D1 counts them (a batch is one call): a run may make 50.
function countCalls(DB) {
  const counter = {calls: 0};
  let inBatch = false;
  const batch = DB.batch.bind(DB),
    prepare = DB.prepare.bind(DB);
  DB.batch = async statements => {
    counter.calls++;
    inBatch = true;
    try {
      return await batch(statements);
    } finally {
      inBatch = false;
    }
  };
  DB.prepare = sql => {
    const statement = prepare(sql);
    for (const name of ['run', 'first', 'all']) {
      const call = statement[name].bind(statement);
      statement[name] = (...args) => {
        if (!inBatch) counter.calls++;
        return call(...args);
      };
    }
    return statement;
  };
  return counter;
}

test('the scheduled iRacing import makes the official races once, within the database budget', async () => {
  const {DB, env} = harness();
  DB.db.prepare('UPDATE communities SET modules=\'{"iracingImport":true}\' WHERE id=?').run(TEST);
  const future = JSON.parse(JSON.stringify(SEASON).replaceAll('2026-', '2099-'));
  const fetchImpl = async url =>
    new Response(
      JSON.stringify(String(url).includes('wp-json') ? [] : String(url).endsWith('manifest.json') ? {current: '2099S4'} : future)
    );
  const count = id => DB.db.prepare('SELECT COUNT(*) n FROM events WHERE community_id=?').get(id).n;
  const counter = countCalls(DB);
  const first = await importNextCommunity(env, new Date('2099-01-05T10:15:00Z'), {fetchImpl});
  assert.ok(first.created > 0);
  assert.ok(counter.calls <= 20, `${counter.calls} calls to the database for ${first.created} races`);
  assert.equal(count('official'), first.created);
  assert.equal((await importNextCommunity(env, new Date('2099-01-05T11:15:00Z'), {fetchImpl})).created, 0, 'nothing twice');
});

test('official races: every community enters them; a player sees the entries of all his communities, never of the others', async () => {
  const {DB, req, login, inCommunity} = harness();
  const OUT = '333333333333333333';
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  await login(OUT, 'out');
  DB.db.prepare("UPDATE memberships SET status='left' WHERE user_id=? AND community_id=?").run(OUT, TEST);
  // Only the platform managers make an official race.
  assert.equal((await req('/api/events', 'POST', {...race, official: true}, 'pilot')).status, 403);
  assert.equal((await req('/api/events', 'POST', {...race, official: true, name: '6h Officielle'}, 'admin')).status, 201);
  const official = (await req('/api/events', 'GET', null, 'pilot')).data.events.find(event => event.name === '6h Officielle');
  assert.equal(official.official, true);
  const base = `/api/events/${official.id}/departures/${official.departures[0].id}`;
  assert.equal(
    (await req(base + '/registrations', 'POST', {name: 'Leo', category: 'Hypercar', status: 'whole'}, 'pilot')).status,
    201,
    'an entry of commu-dev'
  );
  inCommunity('commu-test');
  const twice = await req(base + '/registrations', 'POST', {name: 'Leo', category: 'Hypercar', status: 'whole'}, 'pilot');
  assert.equal(twice.status, 409, 'one Discord account enters a start once');
  assert.match(twice.data.error, /autre de tes communautés/);
  assert.equal(
    (await req(base + '/registrations', 'POST', {name: 'Leo', category: 'Hypercar', status: 'whole', forOther: true}, 'admin')).status,
    201,
    'another pilot named Leo, in commu-test'
  );
  assert.equal((await req(base + '/crews', 'POST', {name: 'Test Team', category: 'Hypercar'}, 'admin')).status, 201);
  // On commu-test: its own entry and crew, and the pilot's entry of commu-dev, marked with its community.
  let departure = (await req('/api/events', 'GET', null, 'pilot')).data.events.find(event => event.id === official.id).departures[0];
  assert.equal(departure.availability.length, 2);
  const foreign = departure.availability.find(reg => reg.foreign);
  assert.equal(foreign.community.name, 'Commu Dev');
  assert.equal(foreign.canEdit, true, 'his own entry, with his rights in commu-dev');
  assert.equal(
    departure.availability.find(reg => !reg.foreign).community.shortName.length > 0,
    true,
    'every entry of an official race shows its community'
  );
  assert.equal(departure.crews.length, 1);
  assert.ok(!departure.crews[0].foreign);
  // A player of commu-dev only: commu-dev's entry, never the entry or the crew of commu-test.
  inCommunity('commu-dev');
  departure = (await req('/api/events', 'GET', null, 'out')).data.events.find(event => event.id === official.id).departures[0];
  assert.equal(departure.availability.length, 1);
  assert.ok(!departure.availability[0].foreign);
  assert.equal(departure.crews.length, 0);
  // Remaining on another Discord is not enough to read its entries or crews once site access is revoked.
  DB.db.prepare('DELETE FROM community_role_permissions WHERE community_id=?').run(TEST);
  departure = (await req('/api/events', 'GET', null, 'pilot')).data.events.find(event => event.id === official.id).departures[0];
  assert.equal(departure.availability.length, 1);
  assert.ok(!departure.availability[0].foreign);
  assert.equal(departure.crews.length, 0, 'the other community’s crew is hidden even for a Discord member');
  assert.equal(DB.db.prepare('SELECT status FROM memberships WHERE user_id=? AND community_id=?').get(PILOT, TEST).status, 'member');
  assert.equal(
    (await req(base + '/crews', 'POST', {name: 'Forbidden', category: 'Hypercar', communityId: TEST}, 'pilot')).status,
    403,
    'a direct cross-community action cannot bypass the gate'
  );
  // An official race is changed by the managers only; « Rendre officielle » too.
  assert.equal((await req('/api/events/' + official.id, 'DELETE', {version: official.version}, 'pilot')).status, 403);
  // Another day than the official race: it is not a copy of it (a copy with entries cannot be made official).
  const own = await req('/api/events', 'POST', {...race, name: 'Privée', departures: [{date: '2090-11-20', time: '20:00'}]}, 'admin');
  assert.equal((await req(`/api/events/${own.data.id}/official`, 'POST', {}, 'pilot')).status, 403);
  assert.equal((await req(`/api/events/${own.data.id}/official`, 'POST', {}, 'admin')).status, 200);
  assert.equal(DB.db.prepare('SELECT community_id FROM events WHERE id=?').get(own.data.id).community_id, 'official');
});

test('Grindfest is TDZ-only and API queues promote and reorder per streamer', async () => {
  const {DB, req, login, inCommunity} = harness();
  await login(ADMIN, 'admin');
  assert.equal((await req('/api/community/modules', 'PATCH', {grindfest: true}, 'admin')).status, 403);
  const tdz = '90a193bc-9029-437c-a1e6-8e39f09033a3';
  DB.db.prepare("INSERT INTO communities(id,slug,name,short_name,created_at) VALUES(?,'tdz','TDZ','TDZ',0)").run(tdz);
  linkTestServer(DB.db, tdz);
  setMember(DB.db, ADMIN, [], {communityId: tdz});
  inCommunity('tdz');
  const streamers = [
    {id: 'a', name: 'Alpha', capacity: 1},
    {id: 'b', name: 'Bravo', capacity: 1}
  ];
  const input = {
    name: 'Grindfest',
    format: 'solo',
    sim: 'lmu',
    details: {type: 'Grindfest', streamers},
    rounds: [
      {circuit: 'spa', durationMinutes: 60, categories: []},
      {circuit: 'monza', durationMinutes: 30, categories: []}
    ],
    departures: [{date: '2090-10-15', time: '20:00'}]
  };
  assert.equal((await req('/api/events', 'POST', input, 'admin')).status, 400);
  assert.equal((await req('/api/community/modules', 'PATCH', {grindfest: true}, 'admin')).status, 200);
  assert.equal((await req('/api/events', 'POST', {...input, official: true}, 'admin')).status, 403);
  assert.equal((await req('/api/events', 'POST', input, 'admin')).status, 201);
  const list = async () => (await req('/api/events', 'GET', null, 'admin')).data.events[0];
  const event = await list(),
    base = `/api/events/${event.id}/departures/${event.departures[0].id}/registrations`;
  assert.equal(event.capacity, 2);
  assert.equal(event.rounds.length, 2);
  assert.equal(
    (await req(base, 'POST', {name: 'Partial', streamerId: 'a', choices: [{}, {skip: true}], forOther: true}, 'admin')).status,
    400
  );
  assert.equal((await req(base, 'POST', {name: 'Missing', forOther: true}, 'admin')).status, 400);
  const register = async (name, streamerId) => {
    const result = await req(base, 'POST', {name, gameName: name, streamerId, forOther: true}, 'admin');
    assert.equal(result.status, 201, JSON.stringify(result.data));
    return result.data.id;
  };
  const first = await register('First', 'a'),
    second = await register('Second', 'a'),
    third = await register('Third', 'a');
  await register('Bravo first', 'b');
  await register('Bravo second', 'b');
  const entries = async () => (await list()).departures[0].availability;
  assert.deepEqual(
    (await entries()).map(reg => reg.waitlistPosition),
    [null, 1, 2, null, 1]
  );
  assert(
    (await entries()).every(reg => !reg.roundWaitlist),
    'one global queue, shared by all rounds'
  );
  assert.equal(
    (await req(base, 'POST', {name: 'Second', gameName: 'Second', streamerId: 'b', forOther: true}, 'admin')).status,
    409,
    'a pilot cannot enter again for another round'
  );
  assert.equal((await req(`/api/registrations/${first}`, 'DELETE', {version: 1}, 'admin')).status, 200);
  assert.equal((await entries()).find(reg => reg.id === second).waitlistPosition, null);
  assert.equal(
    (await req(`/api/registrations/${third}`, 'PATCH', {name: 'Third', gameName: 'Third', streamerId: 'b', version: 1}, 'admin')).status,
    200
  );
  assert.equal(
    (await entries()).find(reg => reg.id === third).waitlistPosition,
    2,
    'switching streamer joins the end of its queue, even in the same second'
  );
  // Twitch information can be completed later without moving pilots or their queue positions.
  const beforeEdit = await list();
  const completed = streamers.map(streamer => ({...streamer, twitchUrl: `https://twitch.tv/${streamer.name.toLowerCase()}`}));
  assert.equal(
    (
      await req(
        `/api/events/${event.id}`,
        'PATCH',
        {...input, departures: beforeEdit.departures, version: beforeEdit.version, details: {type: 'Grindfest', streamers: completed}},
        'admin'
      )
    ).status,
    200
  );
  assert.equal((await list()).details.streamers[0].twitchUrl, 'https://twitch.tv/alpha');
  assert.equal((await entries()).find(reg => reg.id === third).waitlistPosition, 2);
  // An admin may not delete a streamer who still has pilots.
  const current = await list();
  const replacement = {
    ...input,
    version: current.version,
    details: {type: 'Grindfest', streamers: [streamers[0], {...streamers[1], id: 'c'}]}
  };
  assert.equal((await req(`/api/events/${event.id}`, 'PATCH', replacement, 'admin')).status, 409);
  assert.equal((await req('/api/community/modules', 'PATCH', {grindfest: false}, 'admin')).status, 200);
  assert.equal((await req('/api/events', 'GET', null, 'admin')).data.events.length, 0);
  assert.equal((await req(base, 'POST', {name: 'Hidden', streamerId: 'a', forOther: true}, 'admin')).status, 404);
  inCommunity('commu-test');
  assert.equal((await req(base, 'POST', {name: 'Other community', streamerId: 'a', forOther: true}, 'admin')).status, 404);
});

test('official solo iRacing import is grouped, idempotent, and only visible with both modules outside TDZ', async () => {
  const {DB, env, req, login, inCommunity} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  const future = JSON.parse(JSON.stringify(SEASON).replaceAll('2026-', '2099-'));
  const fetchImpl = async url =>
    new Response(
      JSON.stringify(
        String(url).includes('wp-json') ? [] : String(url).endsWith('manifest.json') ? {current: '2099S4', next: '2099S4'} : future
      )
    );
  const imported = await syncIracingEvents(env, {fetchImpl});
  assert.ok(imported.created > 0);
  const rows = DB.db.prepare("SELECT * FROM events WHERE format='solo'").all();
  assert.equal(rows.length, 1);
  const row = rows[0];
  assert.equal(row.sim, 'iracing');
  assert.equal(row.community_id, 'official');
  assert.deepEqual(JSON.parse(row.categories), ['LMP3 P320', 'GT4']);
  assert.deepEqual(JSON.parse(row.rounds)[0].categories, ['LMP3 P320', 'GT4']);
  assert.equal((await syncIracingEvents(env, {fetchImpl})).created, 0);
  assert.equal(DB.db.prepare('SELECT COUNT(*) n FROM events').get().n, imported.created, 'no orphan or duplicate events');
  const visible = async () => (await req('/api/races?game=iracing', 'GET', null, 'pilot')).data.events.some(event => event.id === row.id);
  assert.equal(await visible(), false);
  DB.db
    .prepare("UPDATE communities SET modules=json_set(modules,'$.iracingImport',json('true'),'$.soloRaces',json('true')) WHERE id=?")
    .run(DEV);
  assert.equal(await visible(), true);
  const event = (await req('/api/races?game=iracing', 'GET', null, 'pilot')).data.events.find(event => event.id === row.id);
  const start = event.departures[0];
  const path = `/api/events/${row.id}/departures/${start.id}/registrations`;
  assert.equal((await req(path, 'POST', {name: 'Pilot', choices: [{category: 'GT4'}]}, 'pilot')).status, 201);
  assert.equal(
    (await req(path, 'POST', {name: 'Pilot', choices: [{category: 'GT4'}]}, 'pilot')).status,
    409,
    'one entry per pilot and start'
  );
  DB.db.prepare("UPDATE communities SET modules=json_set(modules,'$.soloRaces',json('false')) WHERE id=?").run(DEV);
  assert.equal(await visible(), false);
  assert.equal((await req(path, 'POST', {name: 'Pilot', choices: [{category: 'GT4'}]}, 'pilot')).status, 404);
  DB.db
    .prepare("UPDATE communities SET modules=json_set(modules,'$.soloRaces',json('true'),'$.iracingImport',json('false')) WHERE id=?")
    .run(DEV);
  assert.equal(await visible(), false);
  assert.equal((await req(path, 'POST', {name: 'Pilot', choices: [{category: 'GT4'}]}, 'pilot')).status, 404);
  DB.db
    .prepare("UPDATE communities SET modules=json_set(modules,'$.iracingImport',json('true'),'$.soloRaces',json('true')) WHERE id=?")
    .run(TEST);
  DB.db.exec('DROP TRIGGER community_slug_fixed');
  DB.db.prepare("UPDATE communities SET slug='tdz' WHERE id=?").run(TEST);
  inCommunity('tdz');
  assert.equal(await visible(), false);
  assert.equal((await req(path, 'POST', {name: 'Pilot', choices: [{category: 'GT4'}]}, 'pilot')).status, 404);
  inCommunity('commu-dev');
  DB.db.prepare("UPDATE communities SET modules=json_set(modules,'$.iracingImport',json('true')) WHERE id=?").run(DEV);
  assert.equal(
    (await req(path, 'POST', {name: 'Pilot', communityId: TEST, choices: [{category: 'GT4'}]}, 'admin')).status,
    404,
    'cannot register on behalf of TDZ from another community'
  );
});

test('the real 2026 S4 snapshot imports every future race once within the D1 budget', async () => {
  const {DB, env} = harness(),
    counter = countCalls(DB);
  const fetchImpl = async url =>
    new Response(
      JSON.stringify(String(url).includes('wp-json') ? [] : String(url).endsWith('manifest.json') ? {current: '2026S4'} : SEASON_S4)
    );
  const timestamp = Date.parse('2026-10-15T15:00:00Z');
  const result = await syncIracingEvents(env, {timestamp, fetchImpl});
  assert.equal(result.created, 36);
  assert.ok(counter.calls < 30, `${counter.calls} database calls`);
  const rows = DB.db.prepare('SELECT * FROM events').all();
  assert.equal(rows.filter(row => row.format === 'solo').length, 8);
  assert.equal(
    rows.reduce((sum, row) => sum + JSON.parse(row.departures).length, 0),
    115
  );
  assert.equal(rows.find(row => row.name === '992 Endurance Cup')?.duration_minutes, 720);
  assert.equal(rows.find(row => row.name === 'THE Production Car Challenge @ViR')?.duration_minutes, 240);
  assert.ok(
    rows.every(row => row.circuit !== 'iracing-tbd'),
    'all future circuits are identified'
  );
  assert.equal((await syncIracingEvents(env, {timestamp, fetchImpl})).created, 0);
  assert.equal(DB.db.prepare('SELECT COUNT(*) n FROM events').get().n, 36);
});

test('a missing circuit is repaired only on untouched system imports', async () => {
  const {DB, env} = harness();
  const future = JSON.parse(JSON.stringify(SEASON).replaceAll('2026-', '2099-'));
  const fetchImpl = async url =>
    new Response(
      JSON.stringify(String(url).includes('wp-json') ? [] : String(url).endsWith('manifest.json') ? {current: '2099S4'} : future)
    );
  await syncIracingEvents(env, {fetchImpl});
  const event = DB.db.prepare("SELECT id FROM events WHERE name='8 Hours of Indianapolis'").get();
  DB.db.prepare("UPDATE events SET circuit='iracing-tbd',version=1 WHERE id=?").run(event.id);
  const result = await syncIracingEvents(env, {fetchImpl});
  assert.equal(result.repaired, 1);
  assert.equal(DB.db.prepare('SELECT circuit FROM events WHERE id=?').get(event.id).circuit, 'iracing-indianapolis');
  DB.db.prepare("UPDATE events SET circuit='iracing-tbd',version=3 WHERE id=?").run(event.id);
  assert.equal((await syncIracingEvents(env, {fetchImpl})).repaired, undefined);
  assert.equal(DB.db.prepare('SELECT circuit FROM events WHERE id=?').get(event.id).circuit, 'iracing-tbd', 'manual edit is retained');
});

test('source changes update an empty race, preserve its ID and protect local edits', async () => {
  const {DB, env} = harness();
  const season = JSON.parse(JSON.stringify(SEASON).replaceAll('2026-', '2099-'));
  const fetchImpl = async url =>
    new Response(
      JSON.stringify(String(url).includes('wp-json') ? [] : String(url).endsWith('manifest.json') ? {current: '2099S4'} : season)
    );
  const timestamp = Date.parse('2099-09-28T12:00:00Z');
  await syncIracingEvents(env, {timestamp, fetchImpl});
  const get = () => DB.db.prepare("SELECT * FROM events WHERE name='IMSA Endurance Series' AND circuit='iracing-long-beach'").get();
  const before = get();
  assert.ok(before);
  const series = season.championships.find(s => s.name.includes('IMSA Endurance Series'));
  const week = series.weeks.find(w => w.track_name.toLowerCase().includes('long beach'));
  week.duration_minutes = 180;
  const result = await syncIracingEvents(env, {timestamp, fetchImpl});
  assert.ok(result.updated >= 1);
  const after = get();
  assert.equal(after.id, before.id);
  assert.equal(after.duration_minutes, 180);
  assert.deepEqual(JSON.parse(after.departures), JSON.parse(before.departures));
  DB.db.prepare('UPDATE events SET duration_minutes=200,duration_hours=4,version=version+1 WHERE id=?').run(after.id);
  week.duration_minutes = 190;
  const conflict = await syncIracingEvents(env, {timestamp, fetchImpl});
  assert.ok(conflict.conflicts >= 1);
  assert.equal(get().duration_minutes, 200);
});

const syncFixture = () => JSON.parse(JSON.stringify(SEASON).replaceAll('2026-', '2099-'));
const fixtureFetch = season => async url =>
  new Response(JSON.stringify(String(url).includes('wp-json') ? [] : String(url).endsWith('manifest.json') ? {current: '2099S4'} : season));
const syncAt = Date.parse('2099-10-10T12:00:00Z');

test('stable season identity survives a source rename and a change of race week dates', async () => {
  const {DB, env} = harness(),
    season = syncFixture();
  const series = season.championships[0];
  series.link_url = 'https://members-ng.iracing.com/web/racing/official/series-list/6486/go-racing';
  const synchronize = () => syncIracingEvents(env, {timestamp: syncAt, fetchImpl: fixtureFetch(season)});
  await synchronize();
  const row = DB.db
    .prepare("SELECT e.* FROM events e JOIN iracing_imports i ON i.event_id=e.id WHERE i.source_identity='series:2099S4:6486:2'")
    .get();
  assert.ok(row);
  series.name = 'IMS Endurance International';
  series.weeks[1].date_start = '2099-10-24';
  series.weeks[1].date_end = '2099-10-30';
  const result = await synchronize();
  assert.equal(result.created, 0);
  assert.ok(result.updated);
  const after = DB.db.prepare('SELECT * FROM events WHERE id=?').get(row.id);
  assert.equal(after.name, series.name);
  assert.ok(JSON.parse(after.departures).every(d => d.date >= '2099-10-24'));
});

test('a removed occupied start preserves crew identity, membership, preferences and Discord association', async () => {
  const {DB, env, req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  DB.db.exec("UPDATE communities SET modules=json_set(modules,'$.iracingImport',json('true')) WHERE slug='commu-dev'");
  const season = syncFixture(),
    synchronize = () => syncIracingEvents(env, {timestamp: syncAt, fetchImpl: fixtureFetch(season)});
  await synchronize();
  const row = DB.db.prepare("SELECT * FROM events WHERE name='IMSA Endurance Series' AND circuit='iracing-long-beach'").get();
  const [removed, unchanged] = JSON.parse(row.departures);
  const entry = await req(
    `/api/events/${row.id}/departures/${removed.id}/registrations`,
    'POST',
    {name: 'Pilot', category: 'GT3', status: 'whole'},
    'pilot'
  );
  assert.equal(entry.status, 201);
  const crew = await req(`/api/events/${row.id}/departures/${removed.id}/crews`, 'POST', {name: 'Team', category: 'GT3'}, 'admin');
  assert.equal(crew.status, 201);
  assert.equal((await req(`/api/crews/${crew.data.id}/members`, 'POST', {registrationId: entry.data.id, version: 1}, 'admin')).status, 200);
  DB.db
    .prepare('INSERT INTO crew_discord(crew_id,community_id,guild_id,voice_id,created_at) VALUES(?,?,?,?,0)')
    .run(crew.data.id, DEV, '123', '456');
  const before = DB.db.prepare('SELECT * FROM registrations WHERE id=?').get(entry.data.id);
  season.championships[0].session_times_by_day['5'] = ['03:00', '07:00', '18:00'];
  assert.ok((await synchronize()).updated);
  const result = DB.db.prepare('SELECT departures FROM events WHERE id=?').get(row.id);
  const starts = JSON.parse(result.departures),
    waiting = starts.find(d => d.tbd);
  assert.ok(waiting);
  assert.ok(starts.some(d => d.id === unchanged.id));
  assert.ok(!starts.some(d => d.id === removed.id));
  const after = DB.db.prepare('SELECT * FROM registrations WHERE id=?').get(entry.data.id);
  assert.deepEqual({...after}, {...before, departure_id: waiting.id, version: before.version + 1});
  assert.equal(DB.db.prepare('SELECT departure_id FROM crews WHERE id=?').get(crew.data.id).departure_id, waiting.id);
  assert.equal(DB.db.prepare('SELECT crew_id FROM crew_members WHERE registration_id=?').get(entry.data.id).crew_id, crew.data.id);
  assert.equal(DB.db.prepare('SELECT voice_id FROM crew_discord WHERE crew_id=?').get(crew.data.id).voice_id, '456');
  const notices = () => DB.db.prepare("SELECT count(*) AS n FROM notifications WHERE event_id=? AND kind='choose_departure'").get(row.id).n;
  assert.ok(notices());
  const count = notices();
  await synchronize();
  assert.equal(notices(), count);
});

test('partially rewritten Special Event article keeps confirmed departures and supports subsequent additions', async () => {
  const {DB, env} = harness(),
    season = syncFixture();
  const published = '2099-10-12T09:00:00';
  const article = content => [
    {id: 34, date: published, title: {rendered: 'THIS WEEK: iRacing Indy 8 Hour | Special Event'}, content: {rendered: content}}
  ];
  const first = 'Timeslot #1: Friday at 22:00 GMT',
    second = 'Timeslot #2: Saturday at 12:00 GMT';
  let posts = article(`${first}<br>${second}`);
  const fetchImpl = async url => (String(url).includes('wp-json') ? new Response(JSON.stringify(posts)) : fixtureFetch(season)(url));
  const synchronize = () => syncIracingEvents(env, {timestamp: Date.parse('2099-10-13T12:00:00Z'), fetchImpl});
  await synchronize();
  const race = () => DB.db.prepare("SELECT * FROM events WHERE name='8 Hours of Indianapolis'").get();
  const before = race();
  assert.equal(before.schedule_pending, 0);
  posts = article(first);
  await synchronize();
  assert.equal(race().departures, before.departures);
  const conflict = DB.db.prepare('SELECT details FROM iracing_sync_conflicts WHERE event_id=?').get(before.id);
  assert.match(conflict.details, /"partial"/);
  posts = article(`${first}<br>${second}<br>Timeslot #3: Sunday at 15:00 GMT`);
  await synchronize();
  const after = JSON.parse(race().departures);
  assert.equal(after.length, 3);
  assert.deepEqual(after.slice(0, 2), JSON.parse(before.departures));
});

test('concurrent runs, conditional requests and bad responses protect the last validated calendar', async () => {
  const {DB, env} = harness(),
    season = syncFixture();
  let release, started;
  const arrived = new Promise(resolve => {
    started = resolve;
  });
  const gate = new Promise(resolve => {
    release = resolve;
  });
  const first = syncIracingEvents(env, {
    timestamp: syncAt,
    fetchImpl: async url => {
      if (String(url).endsWith('manifest.json')) {
        started();
        await gate;
      }
      const response = await fixtureFetch(season)(url);
      return new Response(response.body, {headers: {ETag: '"fixture"'}});
    }
  });
  await arrived;
  assert.deepEqual(await syncIracingEvents(env, {timestamp: syncAt, fetchImpl: fixtureFetch(season)}), {busy: true});
  release();
  assert.ok((await first).created);
  const before = DB.db.prepare('SELECT id,version,departures FROM events ORDER BY id').all();
  const checked = [];
  const unchanged = await syncIracingEvents(env, {
    timestamp: syncAt + 1000,
    fetchImpl: async (url, options) => {
      checked.push(options.headers['If-None-Match']);
      return new Response(null, {status: 304});
    }
  });
  assert.ok(checked.every(etag => etag === '"fixture"'));
  assert.equal(unchanged.updated, 0);
  assert.deepEqual(DB.db.prepare('SELECT id,version,departures FROM events ORDER BY id').all(), before);
  const corrupt = syncFixture();
  corrupt.championships = [];
  await assert.rejects(syncIracingEvents(env, {timestamp: syncAt + 2000, fetchImpl: fixtureFetch(corrupt)}), /calendrier incomplet/);
  assert.deepEqual(DB.db.prepare('SELECT id,version,departures FROM events ORDER BY id').all(), before);
  assert.match(DB.db.prepare("SELECT payload FROM iracing_sync_sources WHERE name='season:2099S4'").get().payload, /IMSA Endurance/);
});

test('explicit cancellation keeps history, freezes entries and only notifies affected pilots once', async () => {
  const {DB, env, req, login} = harness(),
    season = syncFixture();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  DB.db.exec("UPDATE communities SET modules=json_set(modules,'$.iracingImport',json('true')) WHERE slug='commu-dev'");
  const synchronize = () => syncIracingEvents(env, {timestamp: syncAt, fetchImpl: fixtureFetch(season)});
  await synchronize();
  const row = DB.db.prepare("SELECT * FROM events WHERE name='IMSA Endurance Series' AND circuit='iracing-long-beach'").get();
  const [slot] = JSON.parse(row.departures),
    path = `/api/events/${row.id}/departures/${slot.id}/registrations`;
  const entry = await req(path, 'POST', {name: 'Pilot', category: 'GT3', status: 'whole'}, 'pilot');
  assert.equal(entry.status, 201);
  season.championships[0].weeks[1].status = 'cancelled';
  await synchronize();
  assert.equal((await req(path, 'POST', {name: 'Admin', category: 'GT3', status: 'whole'}, 'admin')).status, 409);
  const saved = DB.db.prepare('SELECT * FROM events WHERE id=?').get(row.id);
  assert.equal(saved.official_schedule_status, 'cancelled');
  assert.equal(saved.departures, row.departures);
  assert.ok(DB.db.prepare('SELECT id FROM registrations WHERE id=?').get(entry.data.id));
  await synchronize();
  assert.deepEqual(
    DB.db
      .prepare("SELECT user_id FROM notifications WHERE event_id=? AND json_extract(data,'$.officialStatus')='cancelled'")
      .all(row.id)
      .map(r => r.user_id),
    [PILOT]
  );
  assert.equal((await req('/api/platform/iracing', 'GET', null, 'pilot')).status, 403);
  const supervision = await req('/api/platform/iracing', 'GET', null, 'admin');
  assert.equal(supervision.status, 200);
  assert.ok(supervision.data.conflicts.some(item => item.event_id === row.id));
});

test('legacy discrepancy survives unchanged runs and an explicit keep decision; a new source change can be applied safely', async () => {
  const {DB, env, req, login} = harness(),
    season = syncFixture();
  await login(ADMIN, 'admin');
  const synchronize = () => syncIracingEvents(env, {timestamp: syncAt, fetchImpl: fixtureFetch(season)});
  await synchronize();
  const race = () => DB.db.prepare("SELECT * FROM events WHERE name='IMSA Endurance Series' AND circuit='iracing-long-beach'").get();
  const row = race();
  DB.db.prepare('UPDATE iracing_imports SET source_snapshot=NULL,source_metadata=NULL WHERE event_id=?').run(row.id);
  DB.db.prepare('UPDATE events SET duration_minutes=200,duration_hours=4,version=version+1 WHERE id=?').run(row.id);
  const conflict = () => DB.db.prepare('SELECT * FROM iracing_sync_conflicts WHERE event_id=?').get(row.id);
  await synchronize();
  const first = conflict();
  assert.ok(first);
  assert.equal(race().duration_minutes, 200);
  await synchronize();
  assert.equal(conflict().details, first.details);
  assert.equal(conflict().resolved_at, null);
  const path = '/api/platform/iracing';
  const decision = (item, action) => req(path, 'PATCH', {key: item.source_key, revision: item.updated_at, action}, 'admin');
  assert.equal((await decision(first, 'keep')).status, 200);
  await synchronize();
  assert.ok(conflict().resolved_at);
  season.championships[0].weeks[1].duration_minutes = 180;
  await synchronize();
  const reopened = conflict();
  assert.equal(reopened.resolved_at, null);
  assert.equal(race().duration_minutes, 200);
  const supervision = await req(path, 'GET', null, 'admin');
  assert.equal(supervision.data.conflicts.find(item => item.event_id === row.id).canApply, true);
  assert.equal((await decision(reopened, 'apply')).status, 200);
  assert.equal(race().duration_minutes, 180);
  assert.equal(race().id, row.id);
  assert.equal(race().departures, row.departures);
  assert.ok(conflict().resolved_at);
});

test('the manager confirms the official value on a race with entries: they stay, and the pilots are told', async () => {
  const {DB, env, req, login} = harness(),
    season = syncFixture();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  DB.db.exec("UPDATE communities SET modules=json_set(modules,'$.iracingImport',json('true')) WHERE slug='commu-dev'");
  const synchronize = () => syncIracingEvents(env, {timestamp: syncAt, fetchImpl: fixtureFetch(season)});
  await synchronize();
  const row = DB.db.prepare("SELECT * FROM events WHERE name='IMSA Endurance Series' AND circuit='iracing-long-beach'").get();
  DB.db.prepare('UPDATE iracing_imports SET source_snapshot=NULL,source_metadata=NULL WHERE event_id=?').run(row.id);
  DB.db.prepare('UPDATE events SET duration_minutes=200,duration_hours=4,version=version+1 WHERE id=?').run(row.id);
  await synchronize();
  const conflict = DB.db.prepare('SELECT * FROM iracing_sync_conflicts WHERE event_id=?').get(row.id);
  assert.ok(conflict);
  const slot = JSON.parse(row.departures)[0];
  const entry = await req(
    `/api/events/${row.id}/departures/${slot.id}/registrations`,
    'POST',
    {name: 'Pilot', category: 'GT3', status: 'whole'},
    'pilot'
  );
  assert.equal(entry.status, 201);
  const supervision = await req('/api/platform/iracing', 'GET', null, 'admin');
  assert.equal(supervision.data.conflicts.find(item => item.event_id === row.id).canApply, true);
  const apply = () =>
    req('/api/platform/iracing', 'PATCH', {key: conflict.source_key, revision: conflict.updated_at, action: 'apply'}, 'admin');
  assert.equal((await apply()).status, 200);
  const saved = DB.db.prepare('SELECT duration_minutes,departures FROM events WHERE id=?').get(row.id);
  assert.equal(saved.duration_minutes, row.duration_minutes);
  assert.equal(saved.departures, row.departures);
  assert.equal(DB.db.prepare('SELECT departure_id FROM registrations WHERE id=?').get(entry.data.id).departure_id, slot.id);
  const told = DB.db.prepare("SELECT user_id,data FROM notifications WHERE event_id=? AND kind='race_changed'").all(row.id);
  assert.deepEqual(
    told.map(item => [item.user_id, JSON.parse(item.data).changes]),
    [[PILOT, ['duration']]]
  );
  assert.equal((await apply()).status, 409, 'confirmed once');
});

test('a cached cancellation cannot change a race while the official news endpoint is down', async () => {
  const {DB, env} = harness(),
    season = syncFixture(),
    at = Date.parse('2099-10-13T12:00:00Z');
  await syncIracingEvents(env, {timestamp: at, fetchImpl: fixtureFetch(season)});
  const race = () => DB.db.prepare("SELECT * FROM events WHERE name='8 Hours of Indianapolis'").get();
  const before = race();
  assert.ok(before);
  const cached = [
    {
      id: 37,
      date: '2099-10-12T09:00:00',
      title: {rendered: 'THIS WEEK: iRacing Indy 8 Hour cancelled | Special Event'},
      content: {rendered: '12 hours of team racing. Timeslot #1: Friday at 22:00 GMT'}
    }
  ];
  DB.db.prepare("UPDATE iracing_sync_sources SET payload=? WHERE name='articles'").run(JSON.stringify(cached));
  const fetchImpl = async url => (String(url).includes('wp-json') ? new Response('down', {status: 503}) : fixtureFetch(season)(url));
  const result = await syncIracingEvents(env, {timestamp: at + 1000, fetchImpl});
  assert.ok(result.errors.length);
  assert.equal(race().official_schedule_status, null);
  assert.equal(race().duration_minutes, before.duration_minutes);
  assert.equal(race().departures, before.departures);
});

test('added starts and confirmed reopening notify entrants once', async () => {
  const {DB, env, req, login} = harness(),
    season = syncFixture();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  DB.db.exec("UPDATE communities SET modules=json_set(modules,'$.iracingImport',json('true')) WHERE slug='commu-dev'");
  const synchronize = () => syncIracingEvents(env, {timestamp: syncAt, fetchImpl: fixtureFetch(season)});
  await synchronize();
  const row = DB.db.prepare("SELECT * FROM events WHERE name='IMSA Endurance Series' AND circuit='iracing-long-beach'").get();
  const slot = JSON.parse(row.departures)[0];
  assert.equal(
    (
      await req(
        `/api/events/${row.id}/departures/${slot.id}/registrations`,
        'POST',
        {name: 'Pilot', category: 'GT3', status: 'whole'},
        'pilot'
      )
    ).status,
    201
  );
  season.championships[0].session_times_by_day['5'].push('21:00');
  const additions = () =>
    DB.db
      .prepare(
        "SELECT count(*) n FROM notifications WHERE event_id=? AND kind='race_changed' AND json_extract(data,'$.changes[0]')='starts'"
      )
      .get(row.id).n;
  await synchronize();
  assert.equal(additions(), 1);
  await synchronize();
  assert.equal(additions(), 1);
  season.championships[0].weeks[1].status = 'postponed';
  await synchronize();
  season.championships[0].weeks[1].status = 'confirmed';
  await synchronize();
  await synchronize();
  assert.equal(DB.db.prepare('SELECT official_schedule_status FROM events WHERE id=?').get(row.id).official_schedule_status, null);
  assert.equal(
    DB.db.prepare("SELECT count(*) n FROM notifications WHERE event_id=? AND json_extract(data,'$.officialStatus')='confirmed'").get(row.id)
      .n,
    1
  );
});

test('an official iRacing race takes new entries only from the communities that show iRacing; the entries made stay', async () => {
  const {DB, req, login, inCommunity} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  const show = (id, on) => DB.db.prepare('UPDATE communities SET modules=? WHERE id=?').run(JSON.stringify({iracingImport: on}), id);
  show(DEV, true);
  show(TEST, true);
  await req('/api/events', 'POST', {...race, circuit: 'iracing-daytona', categories: ['GTP', 'GT3'], official: true}, 'admin');
  const {id, categories} = DB.db.prepare("SELECT id, categories FROM events WHERE community_id='official'").get(),
    [first, second] = JSON.parse(categories),
    departureId = JSON.parse(DB.db.prepare('SELECT departures FROM events WHERE id=?').get(id).departures)[0].id;
  const item = category => ({departureId, category, status: 'whole', cars: [], carAny: true});
  const enter = body => req(`/api/races/${id}/entries`, 'PUT', {name: 'Leo', ...body}, 'pilot');
  assert.equal((await enter({items: [item(first)], communityId: TEST})).status, 200);
  show(TEST, false);
  const reg = DB.db.prepare('SELECT id, version, community_id FROM registrations').get();
  assert.equal(reg.community_id, TEST);
  // Made before the module went off: he can still change it.
  assert.equal((await enter({items: [{...item(first), id: reg.id, version: reg.version, status: 'h1'}]})).status, 200);
  const saved = DB.db.prepare('SELECT id, version FROM registrations').get();
  assert.equal((await enter({remove: [{id: saved.id, version: saved.version}]})).status, 200);
  for (const refused of [
    await enter({items: [item(second)], communityId: TEST}),
    await req(
      `/api/events/${id}/departures/${departureId}/registrations`,
      'POST',
      {name: 'Leo', ...item(second), communityId: TEST},
      'pilot'
    )
  ]) {
    assert.equal(refused.status, 409);
    assert.match(refused.data.error, /n’affiche pas les courses iRacing/);
  }
  inCommunity('commu-dev');
  assert.equal((await enter({items: [item(second)]})).status, 200);
});

test('« Toujours avec celle-ci »: kept on the account, only for one of his communities, and taken back', async () => {
  const {DB, req, login} = harness();
  await login(PILOT, 'pilot');
  const always = communityId => req('/api/me/entry-community', 'PUT', {communityId}, 'pilot');
  const kept = async () => (await req('/api/session', 'GET', null, 'pilot')).data.user.entryCommunityId;
  assert.equal(await kept(), '', 'asked each time unless he says otherwise');
  assert.equal((await always(TEST)).status, 200);
  assert.equal(await kept(), TEST);
  DB.db.prepare("UPDATE memberships SET status='left' WHERE user_id=? AND community_id=?").run(PILOT, TEST);
  assert.equal((await always(TEST)).status, 403);
  assert.equal((await always('')).status, 200);
  assert.equal(await kept(), '');
  assert.equal((await req('/api/me/entry-community', 'PUT', {communityId: DEV})).status, 401);
});

test('the manager sees the admins of a community, by their Discord server or by one of their roles', async () => {
  const {DB, req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  const admins = async () => {
    const {communities} = (await req('/api/platform/communities', 'GET', null, 'admin')).data;
    return communities.find(item => item.slug === 'commu-test').admins;
  };
  DB.db.prepare('UPDATE memberships SET discord_admin=0').run();
  assert.deepEqual(await admins(), []);
  DB.db
    .prepare('INSERT INTO community_role_permissions(community_id,discord_role_id,permissions,updated_at) VALUES(?,?,?,0)')
    .run(TEST, '900000000000000777', JSON.stringify(['access', 'admin']));
  setMember(DB.db, PILOT, ['900000000000000777'], {communityId: TEST});
  assert.deepEqual(await admins(), [`Pilot ${PILOT}`]);
});

test('listPilotCalendar reads events in a single batched query across three communities', async () => {
  const {DB, env} = harness();
  const THIRD = '33333333-3333-4333-8333-333333333333';
  DB.db.prepare("INSERT INTO communities(id,slug,name,short_name,created_at) VALUES(?,'commu-tri','Commu Tri','TRI',0)").run(THIRD);
  const {listPilotCalendar} = await import('../server/event-list.ts');
  const {communityById} = await import('../server/community.ts');
  const c1 = (await communityById(env, DEV))!;
  const c2 = (await communityById(env, TEST))!;
  const c3 = (await communityById(env, THIRD))!;
  const granted = new Map([
    [DEV, {community: c1, permissions: new Set(['access'])}],
    [TEST, {community: c2, permissions: new Set(['access'])}],
    [THIRD, {community: c3, permissions: new Set(['access'])}]
  ]);
  const eventQueries: string[] = [];
  const countedEnv = {
    ...env,
    DB: {
      prepare(sql: string) {
        if (/SELECT e\.\* FROM events e\b/.test(sql)) eventQueries.push(sql);
        return DB.prepare(sql);
      },
      batch: (statements: any[]) => DB.batch(statements)
    }
  };
  await listPilotCalendar(
    countedEnv,
    {user: {id: PILOT, name: 'Alice'}, permissions: new Set(['access'])} as any,
    'lmu',
    'upcoming',
    c1,
    Date.now(),
    granted as any,
    item => ({slug: item.slug, shortName: item.shortName})
  );
  assert.equal(eventQueries.length, 1, `expected 1 batched events query, got ${eventQueries.length}`);
});
