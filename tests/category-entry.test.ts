import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../server/worker.ts';
import {linkTestServer, setMember, DEV_COMMUNITY} from './fixtures/discord-server.ts';
const CREW_ROLE = '900000000000000009';

const ROOT = 'https://site.example';
const ADMIN = '111111111111111111';
const PILOT = '222222222222222222';
const TEAMMATE = '333333333333333333';
const MIGRATIONS = [
  '0001_initial.sql',
  '0002_event_duration.sql',
  '0003_event_type.sql',
  '0004_crews.sql',
  '0005_registration_preference.sql',
  '0006_registration_car.sql',
  '0007_registration_car_preferences.sql',
  '0008_event_circuit.sql',
  '0009_registration_owner.sql',
  '0011_multi_category_registrations.sql',
  '0012_participants.sql',
  '0013_allow_assigned_category_interests.sql',
  '0014_lock_categories_after_crew_assignment.sql',
  '0015_crew_lock.sql',
  '0016_crew_ownership.sql',
  '0016_client_errors.sql',
  '0017_discord_weekly.sql',
  '0026_event_schedule_pending.sql',
  '0027_solo_races.sql',
  '0028_solo_round_choices.sql',
  '0029_event_duration_minutes.sql',
  '0030_iracing_import.sql',
  '0031_solo_driver.sql',
  '0054_event_sim.sql',
  '0055_event_absences.sql',
  '0032_tbd_imported_specials.sql',
  '0033_lmu_pending_common_start.sql',
  '0034_communities.sql',
  '0035_memberships.sql',
  '0036_commu_dev_discord.sql',
  '0057_event_last_start.sql',
  '0058_event_last_start_undated.sql',
  '0059_grindfest.sql',
  '0063_registration_comment.sql',
  '0065_gridfest_registration.sql',
  '0118_discord_display_identity.sql',
  '0128_crew_game_entered.sql',
  '0146_crew_game_review.sql'
];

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
        return {success: true, meta: {changes: Number(result.changes)}};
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
        .catch(() => null),
      response
    };
  }
  async function login(discordId, actor) {
    const start = await req('/api/auth/discord', 'GET', null, actor);
    assert.equal(start.status, 302);
    const authUrl = new URL(start.response.headers.get('Location'));
    const realFetch = globalThis.fetch;
    globalThis.fetch = async url =>
      new Response(
        JSON.stringify(String(url).endsWith('/token') ? {access_token: 'mock'} : {id: discordId, username: `Pilot ${discordId}`}),
        {headers: {'Content-Type': 'application/json'}}
      );
    try {
      const callback = await req(`/api/auth/discord/callback?code=test&state=${authUrl.searchParams.get('state')}`, 'GET', null, actor);
      assert.equal(callback.status, 302);
    } finally {
      globalThis.fetch = realFetch;
    }
    setMember(DB.db, discordId);
  }
  return {DB, req, login};
}
// « Inscription par catégorie »: a pilot entered on several starts keeps only the start of his crew.
async function raceWithTwoStarts(req) {
  await req(
    '/api/events',
    'POST',
    {
      name: 'Multi',
      categories: ['Hypercar', 'GT3'],
      departures: [
        {date: '2090-10-15', time: '15:00'},
        {date: '2090-10-16', time: '09:00'}
      ]
    },
    'admin'
  );
  const event = (await req('/api/events', 'GET', null, 'pilot')).data.events[0];
  const [first, second] = event.departures;
  const enter = (dep, category) =>
    req(`/api/events/${event.id}/departures/${dep.id}/registrations`, 'POST', {name: 'Pilot', category, status: 'whole'}, 'pilot');
  return {event, first, second, enter};
}
const entriesOf = async (req, eventId) =>
  (await req('/api/events', 'GET', null, 'pilot')).data.events
    .find(item => item.id === eventId)
    .departures.map(dep =>
      dep.availability
        .filter(reg => reg.mine)
        .map(reg => reg.category)
        .sort()
    );

test('with the module on, placing a pilot in a crew removes his entries on the other starts', async () => {
  const {req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  assert.equal((await req('/api/community/modules', 'PATCH', {categoryEntry: true}, 'admin')).status, 200);
  assert.equal((await req('/api/session', 'GET', null, 'pilot')).data.categoryEntry, true);
  const {event, first, second, enter} = await raceWithTwoStarts(req);
  const placed = await enter(first, 'Hypercar');
  await enter(first, 'GT3');
  await enter(second, 'Hypercar');
  const crew = await req(
    `/api/events/${event.id}/departures/${first.id}/crews`,
    'POST',
    {name: 'Crew', category: 'Hypercar', car: ''},
    'admin'
  );
  assert.equal(crew.status, 201);
  const listing = (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures[0].crews[0];
  const added = await req(
    `/api/crews/${crew.data.id}/members`,
    'POST',
    {registrationId: placed.data.id, version: listing.version},
    'admin'
  );
  assert.equal(added.status, 200);
  assert.equal(added.data.removedRegistrations, 2);
  assert.deepEqual(await entriesOf(req, event.id), [['Hypercar'], []]);
});

test('without the module, the starts of another day keep their entries', async () => {
  const {req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  const {event, first, second, enter} = await raceWithTwoStarts(req);
  const placed = await enter(first, 'Hypercar');
  await enter(first, 'GT3');
  await enter(second, 'Hypercar');
  const crew = await req(
    `/api/events/${event.id}/departures/${first.id}/crews`,
    'POST',
    {name: 'Crew', category: 'Hypercar', car: ''},
    'admin'
  );
  const listing = (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures[0].crews[0];
  const added = await req(
    `/api/crews/${crew.data.id}/members`,
    'POST',
    {registrationId: placed.data.id, version: listing.version},
    'admin'
  );
  assert.equal(added.data.removedRegistrations, 1);
  assert.deepEqual(await entriesOf(req, event.id), [['Hypercar'], ['Hypercar']]);
});

test('category mode blocks self-join and an empty crew cannot be confirmed', async () => {
  const {req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  await req('/api/community/modules', 'PATCH', {categoryEntry: true}, 'admin');
  const {event, first, enter} = await raceWithTwoStarts(req);
  const registration = await enter(first, 'Hypercar');
  const created = await req(
    `/api/events/${event.id}/departures/${first.id}/crews`,
    'POST',
    {name: 'Crew', category: 'Hypercar', car: ''},
    'admin'
  );
  const path = `/api/crews/${created.data.id}`;
  assert.equal(
    (await req(path + '/members', 'POST', {registrationId: registration.data.id, version: 1, selfJoin: true}, 'pilot')).status,
    403
  );
  assert.equal((await req(path, 'PATCH', {gameEntered: true, singlePilotConfirmed: true, version: 1}, 'admin')).status, 409);
  assert.equal((await req(path + '/members', 'POST', {registrationId: registration.data.id, version: 1}, 'admin')).status, 200);
  assert.equal((await req(path, 'PATCH', {gameEntered: true, version: 2}, 'admin')).status, 409);
  assert.equal((await req(path, 'PATCH', {gameEntered: true, singlePilotConfirmed: true, version: 2}, 'admin')).status, 200);
  assert.equal((await req(path + '/members/' + registration.data.id, 'DELETE', {version: 3}, 'pilot')).status, 200);
  assert.deepEqual(await entriesOf(req, event.id), [['Hypercar'], []]);
});

test('managers can transfer a pilot between compatible closed crews without losing registration', async () => {
  const {req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  const {event, first, enter} = await raceWithTwoStarts(req);
  const reg = await enter(first, 'Hypercar');
  const root = `/api/events/${event.id}/departures/${first.id}/crews`;
  const a = await req(root, 'POST', {name: 'A', category: 'Hypercar', car: ''}, 'admin');
  const b = await req(root, 'POST', {name: 'B', category: 'Hypercar', car: ''}, 'admin');
  const pathA = `/api/crews/${a.data.id}`,
    pathB = `/api/crews/${b.data.id}`;
  assert.equal((await req(pathA + '/members', 'POST', {registrationId: reg.data.id, version: 1}, 'admin')).status, 200);
  await login(TEAMMATE, 'mate');
  const second = await req(
    '/api/events/' + event.id + '/departures/' + first.id + '/registrations',
    'POST',
    {name: 'Mate', category: 'Hypercar', status: 'whole'},
    'mate'
  );
  assert.equal((await req(pathB + '/members', 'POST', {registrationId: second.data.id, version: 1}, 'admin')).status, 200);
  for (const path of [pathA, pathB])
    assert.equal((await req(path, 'PATCH', {gameEntered: true, singlePilotConfirmed: true, version: 2}, 'admin')).status, 200);
  const move = pathA + '/members/' + reg.data.id;
  assert.equal((await req(move, 'PATCH', {version: 3, targetCrewId: b.data.id, targetVersion: 3}, 'pilot')).status, 403);
  assert.equal((await req(move, 'PATCH', {version: 3, targetCrewId: b.data.id, targetVersion: 1}, 'admin')).status, 409);
  assert.equal((await req(move, 'PATCH', {version: 3, targetCrewId: b.data.id, targetVersion: 3}, 'admin')).status, 200);
  const crews = (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures[0].crews;
  assert.deepEqual(crews.find(c => c.id === a.data.id).registrationIds, []);
  assert.deepEqual(crews.find(c => c.id === b.data.id).registrationIds.sort(), [reg.data.id, second.data.id].sort());
  for (const c of crews) {
    assert.equal(c.gameEntered, false);
    assert.equal(c.gameReview, true);
  }
  assert.equal((await req(pathB, 'PATCH', {gameEntered: true, version: 4}, 'admin')).status, 200);
  const again = async () =>
    (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures[0].crews.find(c => c.id === b.data.id);
  assert.equal((await again()).gameReview, undefined);
  assert.equal((await req(pathB, 'PATCH', {name: 'Renamed', category: 'Hypercar', car: '', version: 5}, 'admin')).status, 200);
  assert.equal((await again()).gameEntered, true);
  assert.equal((await req(pathB, 'PATCH', {name: 'Renamed', category: 'Hypercar', car: 'Ferrari 499P', version: 6}, 'admin')).status, 200);
  assert.equal((await again()).gameReview, true);
  assert.deepEqual(await entriesOf(req, event.id), [['Hypercar'], []]);
});

test('atomic creation validates the entire selection and dated crew move uses the destination availability', async () => {
  const {req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  const {event, first, second, enter} = await raceWithTwoStarts(req);
  const a = await enter(first, 'Hypercar'),
    b = await enter(second, 'Hypercar');
  const root = `/api/events/${event.id}/departures/${first.id}/crews`;
  const bad = await req(
    root,
    'POST',
    {name: 'Invalid', category: 'Hypercar', car: '', registrationIds: [a.data.id, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'], join: false},
    'admin'
  );
  assert.equal(bad.status, 409);
  const before = (await req('/api/events', 'GET', null, 'admin')).data.events[0];
  assert.equal(before.departures[0].crews.length, 0);
  const created = await req(
    root,
    'POST',
    {name: 'Atomic', category: 'Hypercar', car: '', registrationIds: [a.data.id], join: false},
    'admin'
  );
  assert.equal(created.status, 201);
  const path = '/api/crews/' + created.data.id;
  assert.equal((await req(path, 'PATCH', {departureId: second.id, version: 1}, 'pilot')).status, 403);
  assert.equal((await req(path, 'PATCH', {departureId: second.id, version: 1}, 'admin')).status, 200);
  const after = (await req('/api/events', 'GET', null, 'admin')).data.events[0];
  assert.equal(after.departures[0].crews.length, 0);
  assert.equal(after.departures[1].crews[0].id, created.data.id);
  assert.deepEqual(after.departures[1].crews[0].registrationIds, [b.data.id]);
  assert.deepEqual(await entriesOf(req, event.id), [[], ['Hypercar']]);
});

test('dated move distinguishes missing availability from explicitly unavailable and keeps the original crew', async () => {
  const {req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  const {event, first, second, enter} = await raceWithTwoStarts(req);
  const a = await enter(first, 'Hypercar');
  const root = `/api/events/${event.id}/departures/${first.id}/crews`;
  const created = await req(
    root,
    'POST',
    {name: 'Protected', category: 'Hypercar', car: '', registrationIds: [a.data.id], join: false},
    'admin'
  );
  assert.equal(created.status, 201);
  const path = '/api/crews/' + created.data.id;
  const absent = await req(path, 'PATCH', {departureId: second.id, version: 1}, 'admin');
  assert.equal(absent.status, 409);
  assert.match(JSON.stringify(absent.data), /non renseignées/);
  const unavail = await req(
    `/api/events/${event.id}/departures/${second.id}/registrations`,
    'POST',
    {name: 'Pilot', category: 'Hypercar', status: 'unavailable'},
    'pilot'
  );
  assert.equal(unavail.status, 201);
  const refused = await req(path, 'PATCH', {departureId: second.id, version: 1}, 'admin');
  assert.equal(refused.status, 409);
  assert.match(JSON.stringify(refused.data), /Indisponibles/);
  const listing = (await req('/api/events', 'GET', null, 'admin')).data.events[0];
  assert.equal(listing.departures[0].crews[0].id, created.data.id);
  assert.equal(listing.departures[0].crews[0].version, 1);
  assert.equal(listing.departures[1].crews.length, 0);
});
