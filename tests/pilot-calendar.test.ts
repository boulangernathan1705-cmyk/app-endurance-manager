import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import worker from '../server/worker.ts';
import {linkTestServer, allowCrews, setMember, ORGA_ROLE} from './fixtures/discord-server.ts';

// Vision pilote: one calendar for the pilot on every address, made of his communities' races, never more.
const ROOT = 'https://site.example';
const ADMIN = '111111111111111111',
  PILOT = '222222222222222222',
  MATE = '333333333333333333';
const DEV = 'e0a1c0de-0000-4000-8000-000000000001',
  TEST = 'e0a1c0de-0000-4000-8000-000000000002';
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
  DB.db.prepare("INSERT INTO communities(id,slug,name,short_name,created_at) VALUES(?,'commu-test','Commu Test','TEST',0)").run(TEST);
  linkTestServer(DB.db, DEV);
  allowCrews(DB.db, DEV);
  DB.db.prepare("UPDATE communities SET discord_guild_id='900000000000000009' WHERE id=?").run(TEST);
  DB.db
    .prepare('INSERT INTO community_role_permissions(community_id,discord_role_id,permissions,updated_at) VALUES(?,?,?,0)')
    .run(TEST, '900000000000000009', JSON.stringify(['access']));
  const env: any = {
    DB,
    APP_ORIGIN: ROOT,
    COMMUNITY: 'commu-dev',
    DISCORD_CLIENT_ID: 'app-id',
    DISCORD_CLIENT_SECRET: 'test-only-secret',
    ADMIN_DISCORD_IDS: ADMIN,
    BASE_DOMAIN: 'site.example',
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
  async function login(discordId, actor, name) {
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
      new Response(JSON.stringify(String(url).endsWith('/token') ? {access_token: 'mock'} : {id: discordId, username: name}), {
        headers: {'Content-Type': 'application/json'}
      });
    try {
      await req(`/api/auth/discord/callback?code=test&state=${state}`, 'GET', null, actor);
    } finally {
      globalThis.fetch = realFetch;
    }
    for (const community of [DEV, TEST]) setMember(DB.db, discordId, discordId === ADMIN ? [ORGA_ROLE] : [], {communityId: community});
  }
  return {DB, env, req, login};
}
const race = (name, date = '2090-10-15') => ({name, circuit: 'spa', categories: ['Hypercar', 'GT3'], departures: [{date, time: '20:00'}]});
const calendar = async (req, actor, everywhere = true) =>
  (await req('/api/events' + (everywhere ? '?everywhere=1' : ''), 'GET', null, actor)).data.events;

async function setup() {
  const h = harness();
  await h.login(ADMIN, 'admin', 'Orga');
  await h.login(PILOT, 'pilot', 'Alice');
  await h.login(MATE, 'mate', 'Bob');
  h.env.COMMUNITY = 'commu-dev';
  assert.equal((await h.req('/api/events', 'POST', race('Course DEV'), 'admin')).status, 201);
  assert.equal((await h.req('/api/events', 'POST', race('Officielle', '2090-10-16'), 'admin')).status, 201);
  h.DB.db.prepare("UPDATE events SET community_id='official' WHERE name='Officielle'").run();
  h.env.COMMUNITY = 'commu-test';
  assert.equal((await h.req('/api/events', 'POST', race('Course TEST', '2090-10-17'), 'admin')).status, 201);
  h.env.COMMUNITY = 'commu-dev';
  return h;
}

test('the pilot calendar shows the races of all his communities, each with its site, the official race once', async () => {
  const {req} = await setup();
  const names = list => list.map(event => event.name).sort();
  // Without « everywhere », the address keeps its own list (other pages, older clients).
  assert.deepEqual(names(await calendar(req, 'pilot', false)), ['Course DEV', 'Officielle']);
  const events = await calendar(req, 'pilot');
  assert.deepEqual(names(events), ['Course DEV', 'Course TEST', 'Officielle']);
  assert.equal(events.find(event => event.name === 'Course TEST').site.slug, 'commu-test');
  assert.equal(events.find(event => event.name === 'Course DEV').site.slug, 'commu-dev');
  assert.match(events.find(event => event.name === 'Course TEST').site.url, /^https:\/\/commu-test\.site\.example\/$/);
  assert.equal(events.find(event => event.name === 'Officielle').site, undefined);
});

test('the pilot calendar never reads a community without « Accès », nor one he left', async () => {
  const {req, DB} = await setup();
  DB.db.prepare("UPDATE community_role_permissions SET permissions='[]' WHERE community_id=?").run(TEST);
  assert.deepEqual((await calendar(req, 'pilot')).map(event => event.name).sort(), ['Course DEV', 'Officielle']);
  DB.db.prepare('UPDATE community_role_permissions SET permissions=? WHERE community_id=?').run(JSON.stringify(['access']), TEST);
  DB.db.prepare("UPDATE memberships SET status='left' WHERE community_id=? AND user_id=?").run(TEST, PILOT);
  assert.deepEqual((await calendar(req, 'pilot')).map(event => event.name).sort(), ['Course DEV', 'Officielle']);
});

test('several communities never widen a right: an organiser here is a pilot there', async () => {
  const {req, env, DB} = await setup();
  DB.db
    .prepare('UPDATE community_role_permissions SET permissions=? WHERE community_id=?')
    .run(JSON.stringify(['access', 'endurance']), TEST);
  setMember(DB.db, PILOT, [ORGA_ROLE], {communityId: DEV});
  // Bob enters the TEST race on its own address.
  env.COMMUNITY = 'commu-test';
  const testRace = (await calendar(req, 'mate', false)).find(event => event.name === 'Course TEST');
  const departure = testRace.departures[0];
  assert.equal(
    (
      await req(
        `/api/events/${testRace.id}/departures/${departure.id}/registrations`,
        'POST',
        {name: 'x', category: 'GT3', status: 'whole'},
        'mate'
      )
    ).status,
    201
  );
  // Alice organises DEV (crews) but is only a pilot in TEST: on the DEV address, Bob's TEST entry stays read-only.
  env.COMMUNITY = 'commu-dev';
  const seen = (await calendar(req, 'pilot')).find(event => event.name === 'Course TEST');
  const entry = seen.departures[0].availability.find(reg => reg.name === 'Bob');
  assert.ok(entry);
  assert.equal(entry.canEdit, false);
  // On the DEV address, the same organiser may change a DEV entry of Bob (his right there).
  const devRace = (await calendar(req, 'pilot')).find(event => event.name === 'Course DEV');
  assert.equal(
    (
      await req(
        `/api/events/${devRace.id}/departures/${devRace.departures[0].id}/registrations`,
        'POST',
        {name: 'x', category: 'GT3', status: 'whole'},
        'mate'
      )
    ).status,
    201
  );
  assert.equal(
    (await calendar(req, 'pilot')).find(event => event.name === 'Course DEV').departures[0].availability.find(reg => reg.name === 'Bob')
      .canEdit,
    true
  );
});

// « 1re course » (Nathan 2026-12-24): on an endurance, told only to those who make the crews.
test('a newcomer of an endurance is marked for the crew makers, never for the other pilots nor himself', async () => {
  const {req, DB} = await setup();
  linkTestServer(DB.db, DEV); // the usual rights: a plain pilot does not make the crews here
  const mine = async actor => (await calendar(req, actor)).find(event => event.name === 'Course DEV');
  const event = await mine('mate');
  const path = `/api/events/${event.id}/departures/${event.departures[0].id}/registrations`;
  assert.equal((await req(path, 'POST', {name: 'x', category: 'GT3', status: 'whole'}, 'mate')).status, 201);
  const entry = async actor => (await mine(actor)).departures[0].availability.find(reg => reg.name === 'Bob');
  assert.equal((await entry('admin')).firstRace, true);
  assert.equal('firstRace' in (await entry('pilot')), false);
  assert.equal('firstRace' in (await entry('mate')), false);
  // An event is a welcome: everybody is told.
  DB.db.exec(`UPDATE communities SET modules=json_set(modules,'$.soloRaces',json('true'))`);
  DB.db.prepare("UPDATE events SET format='solo' WHERE id=?").run(event.id);
  assert.equal((await entry('pilot'))?.firstRace, true);
});

test('the main community gives the banner on every address, only among his communities', async () => {
  const {req} = await setup();
  assert.equal((await req('/api/session', 'GET', null, 'pilot')).data.home, null);
  // First sign-in with several communities: he is asked to choose, once chosen never again.
  assert.equal((await req('/api/session', 'GET', null, 'pilot')).data.askHome, true);
  assert.equal((await req('/api/me/home-community', 'PUT', {communityId: TEST}, 'pilot')).status, 200);
  assert.equal((await req('/api/session', 'GET', null, 'pilot')).data.askHome, false);
  const session = (await req('/api/session', 'GET', null, 'pilot')).data;
  assert.equal(session.home.slug, 'commu-test');
  assert.equal(session.communities.find(item => item.slug === 'commu-test').home, true);
  assert.equal((await req('/api/me/home-community', 'PUT', {communityId: 'e0a1c0de-0000-4000-8000-0000000000ff'}, 'pilot')).status, 403);
  assert.equal((await req('/api/me/home-community', 'PUT', {communityId: ''}, 'pilot')).status, 200);
  assert.equal((await req('/api/session', 'GET', null, 'pilot')).data.home, null);
});

// A platform manager sees every community in his list: his calendar reads them all, on every address, even one
// whose Discord server he is not on (Nathan 2026-12-16: the TDZ events were missing from the FMT address).
test('the platform manager calendar reads every community of his list, on every address', async () => {
  const {req, DB} = await setup();
  DB.db.prepare("UPDATE memberships SET status='left' WHERE user_id=? AND community_id=?").run(ADMIN, TEST);
  const names = (await calendar(req, 'admin')).map(event => event.name).sort();
  assert.deepEqual(names, ['Course DEV', 'Course TEST', 'Officielle']);
  // A pilot who left that server still does not see it.
  DB.db.prepare("UPDATE memberships SET status='left' WHERE user_id=? AND community_id=?").run(PILOT, TEST);
  assert.deepEqual((await calendar(req, 'pilot')).map(event => event.name).sort(), ['Course DEV', 'Officielle']);
});

// « Rendre officielle » (Nathan 2026-12-16): only a platform manager, after a check against the official race.
const officialRace = (name, date, minutes, type = 'special') => ({
  name,
  circuit: 'spa',
  categories: ['Hypercar', 'GT3'],
  eventType: type,
  durationMinutes: minutes,
  departures: [{date, time: '20:00'}],
  official: true
});

// A community race and the official copy on the site merge: the official race stays (it follows the iRacing import),
// the entries and crews of the community race move onto it, same ids (a crew keeps its Discord channels).
async function mergeSetup() {
  const h = await setup(),
    {req, DB} = h;
  assert.equal((await req('/api/events', 'POST', officialRace('6 Hours of Spa', '2090-10-15', 240), 'admin')).status, 201);
  const copy = DB.db.prepare("SELECT id,departures FROM events WHERE name='6 Hours of Spa'").get();
  DB.db
    .prepare("INSERT INTO iracing_imports(community_id,external_id,event_id,created_at) VALUES('official','special:spa-6:2090-10-15',?,0)")
    .run(copy.id);
  const race = DB.db.prepare("SELECT id,version,departures FROM events WHERE name='Course DEV'").get();
  const departure = JSON.parse(race.departures)[0].id;
  const entry = await req(
    `/api/events/${race.id}/departures/${departure}/registrations`,
    'POST',
    {name: 'Alice', category: 'GT3', status: 'whole'},
    'pilot'
  );
  assert.equal(entry.status, 201);
  const crew = await req(
    `/api/events/${race.id}/departures/${departure}/crews`,
    'POST',
    {name: 'Crew DEV', category: 'GT3', car: ''},
    'admin'
  );
  assert.equal(crew.status, 201);
  const version = DB.db.prepare('SELECT version FROM crews WHERE id=?').get(crew.data.id).version;
  assert.equal((await req(`/api/crews/${crew.data.id}/members`, 'POST', {registrationId: entry.data.id, version}, 'admin')).status, 200);
  return {
    ...h,
    copy: {id: copy.id, departure: JSON.parse(copy.departures)[0].id},
    race: {id: race.id, version: race.version},
    entry: entry.data.id,
    crew: crew.data.id
  };
}

test('make official: merged into the official copy on the site, with its entries and crews', async () => {
  const {req, DB, copy, race, entry, crew} = await mergeSetup();
  assert.equal((await req(`/api/events/${race.id}/official`, 'GET', null, 'pilot')).status, 403);
  const check = (await req(`/api/events/${race.id}/official`, 'GET', null, 'admin')).data;
  assert.equal(check.match.source, 'site');
  assert.equal(check.match.name, '6 Hours of Spa');
  assert.deepEqual(
    check.diffs.map(diff => [diff.field, diff.expected]),
    [
      ['name', '6 Hours of Spa'],
      ['durationMinutes', 240]
    ]
  );
  assert.equal(check.blocked, '');
  const made = await req(`/api/events/${race.id}/official`, 'POST', {version: race.version}, 'admin');
  assert.equal(made.status, 200);
  assert.equal(made.data.mergedInto, copy.id);
  // The community race is gone; the official one keeps its name and duration, and gets the entries and the crew.
  assert.equal(DB.db.prepare('SELECT COUNT(*) AS n FROM events WHERE id=?').get(race.id).n, 0);
  assert.deepEqual(
    {...DB.db.prepare('SELECT name,duration_minutes FROM events WHERE id=?').get(copy.id)},
    {name: '6 Hours of Spa', duration_minutes: 240}
  );
  assert.deepEqual(
    {...DB.db.prepare('SELECT event_id,departure_id,community_id FROM registrations WHERE id=?').get(entry)},
    {event_id: copy.id, departure_id: copy.departure, community_id: DEV}
  );
  assert.deepEqual(
    {...DB.db.prepare('SELECT event_id,departure_id,community_id FROM crews WHERE id=?').get(crew)},
    {event_id: copy.id, departure_id: copy.departure, community_id: DEV}
  );
  assert.equal(DB.db.prepare('SELECT crew_id FROM crew_members WHERE registration_id=?').get(entry).crew_id, crew);
  assert.equal(DB.db.prepare("SELECT event_id FROM iracing_imports WHERE external_id='special:spa-6:2090-10-15'").get().event_id, copy.id);
  // The pilot is told, on the official race.
  assert.equal(DB.db.prepare("SELECT event_id FROM notifications WHERE kind='race_official'").get().event_id, copy.id);
});

test('make official: a pilot already on the official race keeps that entry; a missing category stops the merge', async () => {
  const {req, DB, copy, race} = await mergeSetup();
  // Bob is entered on both (with his community): he keeps his entry on the official race.
  const dev = JSON.parse(DB.db.prepare('SELECT departures FROM events WHERE id=?').get(race.id).departures)[0].id;
  assert.equal(
    (await req(`/api/events/${race.id}/departures/${dev}/registrations`, 'POST', {name: 'Bob', category: 'GT3', status: 'whole'}, 'mate'))
      .status,
    201
  );
  const official = await req(
    `/api/events/${copy.id}/departures/${copy.departure}/registrations`,
    'POST',
    {name: 'Bob', category: 'Hypercar', status: 'whole', communityId: DEV},
    'mate'
  );
  assert.equal(official.status, 201);
  // A category the official race does not have: blocked, nothing moves.
  DB.db.prepare(`UPDATE events SET categories='["Hypercar"]' WHERE id=?`).run(copy.id);
  assert.match((await req(`/api/events/${race.id}/official`, 'GET', null, 'admin')).data.blocked, /catégorie GT3/);
  assert.equal((await req(`/api/events/${race.id}/official`, 'POST', {version: race.version}, 'admin')).status, 409);
  assert.equal(DB.db.prepare('SELECT community_id FROM events WHERE id=?').get(race.id).community_id, DEV);
  DB.db.prepare(`UPDATE events SET categories='["Hypercar","GT3"]' WHERE id=?`).run(copy.id);
  const version = DB.db.prepare('SELECT version FROM events WHERE id=?').get(race.id).version;
  assert.equal((await req(`/api/events/${race.id}/official`, 'POST', {version}, 'admin')).status, 200);
  const bob = DB.db
    .prepare("SELECT category FROM registrations WHERE event_id=? AND name='Bob'")
    .all(copy.id)
    .map(row => row.category);
  assert.deepEqual(bob, ['Hypercar']);
  assert.equal(DB.db.prepare("SELECT COUNT(*) AS n FROM registrations WHERE event_id=? AND name='Alice'").get(copy.id).n, 1);
});

test('make official: a race that looks like nothing is only made official', async () => {
  const {req, DB} = await setup();
  assert.equal((await req('/api/events', 'POST', officialRace('6 Hours of Spa', '2090-10-15', 240), 'admin')).status, 201);
  const race = DB.db.prepare("SELECT id,version FROM events WHERE name='Course DEV'").get();
  DB.db
    .prepare("UPDATE events SET departures=json_set(departures,'$[0].startsAt',?) WHERE id=?")
    .run(Date.parse('2090-10-25T18:00:00Z'), race.id);
  const check = (await req(`/api/events/${race.id}/official`, 'GET', null, 'admin')).data;
  assert.equal(check.match, null);
  assert.equal((await req(`/api/events/${race.id}/official`, 'POST', {version: race.version}, 'admin')).status, 200);
  const row = DB.db.prepare('SELECT community_id,created_by FROM events WHERE id=?').get(race.id);
  assert.equal(row.community_id, 'official');
  assert.notEqual(row.created_by, 'system:iracing');
});

test('make official: checked against a special event of the saved iRacing calendar, linked to the import', async () => {
  const {req, DB} = await setup();
  const season = {
    season: {code: '2090S4'},
    championships: [],
    special_events: [
      {
        slug: 'pcc-vir',
        name: 'THE Production Car Challenge @ViR',
        date_start: '2090-10-15',
        date_end: '2090-10-16',
        track_name: 'ViR Grand Course',
        car_class: 'Production Car Challenge Cars',
        duration_minutes: 240
      }
    ]
  };
  DB.db
    .prepare("INSERT INTO iracing_sync_sources(name,payload,saved_at) VALUES('manifest',?,0),('season:2090S4',?,0)")
    .run(JSON.stringify({current: '2090S4'}), JSON.stringify(season));
  DB.db.prepare("UPDATE events SET circuit='iracing-vir' WHERE name='Course DEV'").run();
  const race = DB.db.prepare("SELECT id,version FROM events WHERE name='Course DEV'").get();
  const check = (await req(`/api/events/${race.id}/official`, 'GET', null, 'admin')).data;
  assert.equal(check.match.source, 'iracing');
  assert.deepEqual(
    check.diffs.map(diff => [diff.field, diff.expected]),
    [
      ['name', 'THE Production Car Challenge @ViR'],
      ['durationMinutes', 240]
    ]
  );
  assert.equal(
    (await req(`/api/events/${race.id}/official`, 'POST', {version: race.version, apply: ['name', 'durationMinutes']}, 'admin')).status,
    200
  );
  const row = DB.db.prepare('SELECT community_id,name,duration_minutes FROM events WHERE id=?').get(race.id);
  assert.deepEqual({...row}, {community_id: 'official', name: 'THE Production Car Challenge @ViR', duration_minutes: 240});
  // The import now knows and follows this race: it never creates a copy.
  assert.equal(DB.db.prepare("SELECT event_id FROM iracing_imports WHERE external_id LIKE 'special:pcc-vir:%'").get().event_id, race.id);
  assert.equal(DB.db.prepare('SELECT created_by FROM events WHERE id=?').get(race.id).created_by, 'system:iracing');
});

// A TDZ event keeps its artwork on another address of the pilot (Nathan 2026-12-16): the race says if its community is TDZ.
test('the pilot calendar tells which races come from TDZ', async () => {
  const {req, DB} = await setup();
  DB.db.prepare('UPDATE communities SET event_tdz=1 WHERE id=?').run(TEST);
  const events = await calendar(req, 'admin');
  assert.equal(events.find(event => event.name === 'Course TEST').site.eventTdz, true);
  assert.equal(events.find(event => event.name === 'Course DEV').site.eventTdz, false);
});

test('the pilot calendar keeps community stream links and cross-community streams on official races', async () => {
  const {req, env, DB} = await setup();
  DB.db.prepare('UPDATE communities SET modules=?, event_tdz=1 WHERE id=?').run(JSON.stringify({soloRaces: true}), TEST);
  DB.db
    .prepare(
      "INSERT INTO community_recap_settings(community_id,enabled,mode,scope,guild_id,destination_id,destination_name,layout) VALUES(?,1,'events','all','900000000000000009','dest-1','recap',?)"
    )
    .run(TEST, JSON.stringify({stream: 'https://www.twitch.tv/tdz_live'}));
  DB.db
    .prepare('UPDATE community_role_permissions SET permissions=? WHERE community_id=?')
    .run(JSON.stringify(['access', 'endurance']), TEST);
  // Admin registers on the official race with TEST and announces a stream on that start.
  env.COMMUNITY = 'commu-test';
  const official = (await calendar(req, 'admin', false)).find(event => event.name === 'Officielle');
  const dep = official.departures[0];
  assert.equal(
    (
      await req(
        `/api/events/${official.id}/departures/${dep.id}/registrations`,
        'POST',
        {name: 'Orga', category: 'GT3', status: 'whole', stream: {start: '19:30', end: '23:00'}},
        'admin'
      )
    ).status,
    201
  );
  // Back on DEV: without everywhere, foreign stream stays hidden; with everywhere=1, both site.streamUrl and the official race's foreign stream appear with TEST's Twitch URL.
  env.COMMUNITY = 'commu-dev';
  const localOfficial = (await calendar(req, 'pilot', false)).find(event => event.name === 'Officielle');
  assert.equal(localOfficial.departures[0].availability.find(reg => reg.foreign)?.streamTime, undefined);
  const shared = await calendar(req, 'pilot', true);
  assert.equal(shared.find(event => event.name === 'Course TEST').site.streamUrl, 'https://www.twitch.tv/tdz_live');
  const foreignReg = shared.find(event => event.name === 'Officielle').departures[0].availability.find(reg => reg.foreign);
  assert.equal(foreignReg.streamTime, '19:30');
  assert.equal(foreignReg.streamEnd, '23:00');
  assert.equal(foreignReg.streamUrl, 'https://www.twitch.tv/tdz_live');
  // With soloRaces enabled but no stream URL configured, foreign stream times stay visible without a link.
  DB.db.prepare('UPDATE community_recap_settings SET layout=? WHERE community_id=?').run(JSON.stringify({}), TEST);
  const sharedNoUrl = await calendar(req, 'pilot', true);
  assert.equal(sharedNoUrl.find(event => event.name === 'Course TEST').site.streamUrl, undefined);
  const foreignNoUrl = sharedNoUrl.find(event => event.name === 'Officielle').departures[0].availability.find(reg => reg.foreign);
  assert.equal(foreignNoUrl.streamTime, '19:30');
  assert.equal(foreignNoUrl.streamEnd, '23:00');
  assert.equal(foreignNoUrl.streamUrl, undefined);
  // If TEST disables soloRaces (even with a stream URL left in settings), its foreign stream is not exposed on DEV.
  DB.db.prepare('UPDATE communities SET modules=?, event_tdz=0 WHERE id=?').run(JSON.stringify({soloRaces: false}), TEST);
  DB.db
    .prepare('UPDATE community_recap_settings SET layout=? WHERE community_id=?')
    .run(JSON.stringify({stream: 'https://www.youtube.com/@other'}), TEST);
  const sharedAfter = await calendar(req, 'pilot', true);
  assert.equal(sharedAfter.find(event => event.name === 'Course TEST').site.streamUrl, undefined);
  const foreignAfter = sharedAfter.find(event => event.name === 'Officielle').departures[0].availability.find(reg => reg.foreign);
  assert.equal(foreignAfter.streamTime, undefined);
  assert.equal(foreignAfter.streamUrl, undefined);
});

test('the entries of an official race are read once, whatever the number of communities of the pilot', async () => {
  const {req, DB} = await setup();
  const official = DB.db.prepare("SELECT id FROM events WHERE name='Officielle'").get().id;
  const reads = [],
    prepare = DB.prepare.bind(DB);
  DB.prepare = sql => {
    const statement = prepare(sql),
      bind = statement.bind;
    statement.bind = function (...params) {
      if (/FROM registrations r JOIN participants p[\s\S]*WHERE r\.event_id IN/.test(sql)) reads.push(params);
      return bind.apply(this, params);
    };
    return statement;
  };
  assert.equal((await calendar(req, 'pilot')).length, 3);
  assert.equal(reads.filter(params => params.includes(official)).length, 1);
});
