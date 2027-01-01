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

test('registered pilots can create join leave and manage crews without event organizer rights', async () => {
  const {DB, req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  await login(TEAMMATE, 'teammate');
  const eventInput = {name: 'Self service', categories: ['Hypercar'], departures: [{date: '2090-10-15', time: '15:00'}]};
  assert.equal((await req('/api/events', 'POST', eventInput, 'admin')).status, 201);
  assert.equal((await req('/api/events', 'POST', eventInput, 'pilot')).status, 403);
  const event = (await req('/api/events', 'GET', null, 'pilot')).data.events[0];
  const dep = event.departures[0];
  const base = `/api/events/${event.id}/departures/${dep.id}`;

  const mine = await req(base + '/registrations', 'POST', {name: 'Pilot owner', category: 'Hypercar', status: 'whole'}, 'pilot');
  assert.equal(mine.status, 201);
  assert.equal(
    (await req(base + '/crews', 'POST', {name: 'Crew pilot', category: 'Hypercar', car: 'Ferrari 499P'}, 'pilot')).status,
    403,
    'creating a crew needs « crews »'
  );
  // A role with « crews » on the Discord server; the teammate keeps only @everyone.
  DB.db
    .prepare('INSERT INTO community_role_permissions(community_id,discord_role_id,permissions,updated_at) VALUES(?,?,?,0)')
    .run(DEV_COMMUNITY, CREW_ROLE, JSON.stringify(['crews']));
  setMember(DB.db, PILOT, [CREW_ROLE]);
  const created = await req(base + '/crews', 'POST', {name: 'Crew pilot', category: 'Hypercar', car: 'Ferrari 499P'}, 'pilot');
  assert.equal(created.status, 201);
  assert.equal(created.data.joined, true);

  let listing = (await req('/api/events', 'GET', null, 'pilot')).data.events[0].departures[0].crews[0];
  assert.equal(listing.ownedByMe, true);
  assert.equal(listing.canConfirmEntry, true);
  assert.equal(listing.canManage, true);
  assert.deepEqual(listing.registrationIds, [mine.data.id]);

  const teammate = await req(base + '/registrations', 'POST', {name: 'Teammate', category: 'Hypercar', status: 'whole'}, 'teammate');
  assert.equal(teammate.status, 201);
  assert.equal(
    (await req(`/api/crews/${created.data.id}/members`, 'POST', {registrationId: teammate.data.id, version: listing.version}, 'teammate'))
      .status,
    403
  );
  const joined = await req(
    `/api/crews/${created.data.id}/members`,
    'POST',
    {registrationId: teammate.data.id, version: listing.version, selfJoin: true},
    'teammate'
  );
  assert.equal(joined.status, 200);

  listing = (await req('/api/events', 'GET', null, 'pilot')).data.events[0].departures[0].crews[0];
  assert.equal(listing.registrationIds.length, 2);
  assert.equal(
    (
      await req(
        `/api/crews/${created.data.id}`,
        'PATCH',
        {name: 'Hack', category: 'Hypercar', car: '', version: listing.version},
        'teammate'
      )
    ).status,
    403
  );
  assert.equal(
    (
      await req(
        `/api/crews/${created.data.id}`,
        'PATCH',
        {name: 'Crew renamed', category: 'Hypercar', car: 'Ferrari 499P', version: listing.version},
        'pilot'
      )
    ).status,
    200
  );

  listing = (await req('/api/events', 'GET', null, 'pilot')).data.events[0].departures[0].crews[0];
  // A former organiser can still edit the crew they own. Neither entry action survives role loss.
  setMember(DB.db, PILOT, []);
  const path = `/api/crews/${created.data.id}`;
  const current = async () => (await req('/api/events', 'GET', null, 'pilot')).data.events[0].departures[0].crews[0];
  const owner = await current();
  assert.equal(owner.canManage, true);
  assert.equal(owner.canConfirmEntry, false);
  assert.equal((await req(path, 'PATCH', {gameEntered: true, version: owner.version}, 'pilot')).status, 403);
  assert.equal((await current()).gameEntered, false);
  assert.equal((await req(path, 'PATCH', {gameEntered: true, version: owner.version}, 'admin')).status, 200);
  const confirmed = await current();
  assert.equal((await req(path, 'PATCH', {gameEntered: false, version: confirmed.version}, 'pilot')).status, 403);
  assert.equal((await current()).gameEntered, true);
  setMember(DB.db, PILOT, [CREW_ROLE]);
  listing = (await req('/api/events', 'GET', null, 'teammate')).data.events[0].departures[0].crews[0];
  assert.equal(listing.gameEntered, true);
  assert.equal(listing.canManage, false);
  assert.equal(listing.canConfirmEntry, false);

  const left = await req(`/api/crews/${created.data.id}/members/${teammate.data.id}`, 'DELETE', {version: listing.version}, 'teammate');
  assert.equal(left.status, 200);
  listing = (await req('/api/events', 'GET', null, 'pilot')).data.events[0].departures[0].crews[0];
  assert.equal(listing.gameEntered, false);
  assert.equal(listing.gameReview, undefined);
  assert.deepEqual(listing.registrationIds, [mine.data.id]);
});
