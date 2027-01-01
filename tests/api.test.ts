import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../server/worker.ts';
import workerWithMigrations from '../server/worker-with-migrations.ts';
import {SEASON} from './fixtures/iracing-season.ts';
import {linkTestServer, setMember, ORGA_ROLE, SAFE_ROLE} from './fixtures/discord-server.ts';
const ROOT = 'https://site.example';
const ADMIN = '111111111111111111',
  PILOT = '222222222222222222',
  OTHER = '333333333333333333';
class D1 {
  db: any;
  constructor() {
    this.db = new DatabaseSync(':memory:');
    this.db.exec('PRAGMA foreign_keys=ON;');
    this.db.exec(readFileSync(new URL('../migrations/0001_initial.sql', import.meta.url), 'utf8'));
    this.db.exec(readFileSync(new URL('../migrations/0002_event_duration.sql', import.meta.url), 'utf8'));
    this.db.exec(readFileSync(new URL('../migrations/0003_event_type.sql', import.meta.url), 'utf8'));
  }
  prepare(sql) {
    const self = this;
    return {
      params: [],
      bind(...params) {
        if (params.length > 100) throw new Error('D1_ERROR: too many SQL variables');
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
function harness(withParticipants = true) {
  const DB = new D1();
  DB.db.exec(readFileSync(new URL('../migrations/0004_crews.sql', import.meta.url), 'utf8'));
  DB.db.exec(readFileSync(new URL('../migrations/0005_registration_preference.sql', import.meta.url), 'utf8'));
  DB.db.exec(readFileSync(new URL('../migrations/0006_registration_car.sql', import.meta.url), 'utf8'));
  DB.db.exec(readFileSync(new URL('../migrations/0007_registration_car_preferences.sql', import.meta.url), 'utf8'));
  DB.db.exec(readFileSync(new URL('../migrations/0008_event_circuit.sql', import.meta.url), 'utf8'));
  DB.db.exec(readFileSync(new URL('../migrations/0009_registration_owner.sql', import.meta.url), 'utf8'));
  DB.db.exec(readFileSync(new URL('../migrations/0011_multi_category_registrations.sql', import.meta.url), 'utf8'));
  if (withParticipants) DB.db.exec(readFileSync(new URL('../migrations/0012_participants.sql', import.meta.url), 'utf8'));
  // Same guards as production (crew assignment triggers).
  if (withParticipants) {
    DB.db.exec(readFileSync(new URL('../migrations/0013_allow_assigned_category_interests.sql', import.meta.url), 'utf8'));
    DB.db.exec(readFileSync(new URL('../migrations/0014_lock_categories_after_crew_assignment.sql', import.meta.url), 'utf8'));
  }
  DB.db.exec(readFileSync(new URL('../migrations/0026_event_schedule_pending.sql', import.meta.url), 'utf8'));
  DB.db.exec(readFileSync(new URL('../migrations/0027_solo_races.sql', import.meta.url), 'utf8'));
  DB.db.exec(readFileSync(new URL('../migrations/0028_solo_round_choices.sql', import.meta.url), 'utf8'));
  DB.db.exec(readFileSync(new URL('../migrations/0029_event_duration_minutes.sql', import.meta.url), 'utf8'));
  DB.db.exec(readFileSync(new URL('../migrations/0030_iracing_import.sql', import.meta.url), 'utf8'));
  DB.db.exec(readFileSync(new URL('../migrations/0031_solo_driver.sql', import.meta.url), 'utf8'));
  DB.db.exec(readFileSync(new URL('../migrations/0054_event_sim.sql', import.meta.url), 'utf8'));
  // The simulator check as in production (AC Rally, then streams).
  DB.db.exec(readFileSync(new URL('../migrations/0067_acrally_event_sim.sql', import.meta.url), 'utf8'));
  DB.db.exec(readFileSync(new URL('../migrations/0088_stream_event_sim.sql', import.meta.url), 'utf8'));
  DB.db.exec(readFileSync(new URL('../migrations/0055_event_absences.sql', import.meta.url), 'utf8'));
  DB.db.exec(readFileSync(new URL('../migrations/0059_grindfest.sql', import.meta.url), 'utf8'));
  DB.db.exec(readFileSync(new URL('../migrations/0063_registration_comment.sql', import.meta.url), 'utf8'));
  DB.db.exec(readFileSync(new URL('../migrations/0065_gridfest_registration.sql', import.meta.url), 'utf8'));
  DB.db.exec(readFileSync(new URL('../migrations/0092_registration_stream.sql', import.meta.url), 'utf8'));
  DB.db.exec(readFileSync(new URL('../migrations/0093_community_season.sql', import.meta.url), 'utf8'));
  DB.db.exec(readFileSync(new URL('../migrations/0095_season_months.sql', import.meta.url), 'utf8'));
  DB.db.exec(readFileSync(new URL('../migrations/0015_crew_lock.sql', import.meta.url), 'utf8'));
  DB.db.exec(readFileSync(new URL('../migrations/0128_crew_game_entered.sql', import.meta.url), 'utf8'));
  DB.db.exec(readFileSync(new URL('../migrations/0146_crew_game_review.sql', import.meta.url), 'utf8'));
  DB.db.exec(readFileSync(new URL('../migrations/0016_client_errors.sql', import.meta.url), 'utf8'));
  // The crews' owner column of migration 0016_crew_ownership (its backfill needs no data here).
  DB.db.exec(
    'ALTER TABLE crews ADD COLUMN owner_user_id TEXT REFERENCES users(id) ON DELETE SET NULL;CREATE INDEX crews_owner_user ON crews(owner_user_id);'
  );
  DB.db.exec(readFileSync(new URL('../migrations/0017_discord_weekly.sql', import.meta.url), 'utf8'));
  if (withParticipants) {
    DB.db.exec(readFileSync(new URL('../migrations/0034_communities.sql', import.meta.url), 'utf8'));
    DB.db.exec(readFileSync(new URL('../migrations/0035_memberships.sql', import.meta.url), 'utf8'));
    DB.db.exec(readFileSync(new URL('../migrations/0118_discord_display_identity.sql', import.meta.url), 'utf8'));
    DB.db.exec(readFileSync(new URL('../migrations/0039_official_races.sql', import.meta.url), 'utf8'));
    DB.db.exec(readFileSync(new URL('../migrations/0105_iracing_source_snapshot.sql', import.meta.url), 'utf8'));
    DB.db.exec(readFileSync(new URL('../migrations/0106_iracing_supervision.sql', import.meta.url), 'utf8'));
    linkTestServer(DB.db);
    DB.db.exec(`DROP TRIGGER community_slug_fixed;UPDATE communities SET slug='tdz',modules=json_set(modules,'$.soloRaces',json('true'))`);
    DB.db.exec(readFileSync(new URL('../migrations/0057_event_last_start.sql', import.meta.url), 'utf8'));
    DB.db.exec(readFileSync(new URL('../migrations/0058_event_last_start_undated.sql', import.meta.url), 'utf8'));
    DB.db.exec(readFileSync(new URL('../migrations/0090_event_list_revision.sql', import.meta.url), 'utf8'));
  }
  const env: any = {
    DB,
    ...(withParticipants ? {COMMUNITY: 'tdz'} : {}),
    APP_ORIGIN: ROOT,
    DISCORD_CLIENT_ID: 'app-id',
    DISCORD_CLIENT_SECRET: 'test-only-secret',
    ADMIN_DISCORD_IDS: ADMIN,
    ASSETS: {fetch: async () => new Response('static')}
  };
  const jars = new Map();
  async function req(path, method = 'GET', data?, actor = 'guest', options: any = {}) {
    const jar = jars.get(actor) || {};
    const headers = {
      'CF-Connecting-IP': actor,
      Cookie: Object.entries(jar)
        .map(([k, v]) => `${k}=${v}`)
        .join('; '),
      ...options.headers
    };
    if (method !== 'GET') {
      headers['Origin'] = options.origin ?? ROOT;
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
    const result = await response
      .clone()
      .json()
      .catch(() => null);
    return {response, status: response.status, data: result};
  }
  async function login(discordId, actor) {
    const start = await req('/api/auth/discord', 'GET', null, actor);
    assert.equal(start.status, 302);
    const url = new URL(start.response.headers.get('Location'));
    assert.equal(url.searchParams.get('scope'), 'identify');
    const realFetch = globalThis.fetch;
    globalThis.fetch = async url =>
      new Response(
        JSON.stringify(
          String(url).endsWith('/token') ? {access_token: 'mock-discord-token'} : {id: discordId, username: 'Pilote ' + discordId}
        ),
        {headers: {'Content-Type': 'application/json'}}
      );
    try {
      const callback = await req('/api/auth/discord/callback?code=test-code&state=' + url.searchParams.get('state'), 'GET', null, actor);
      // Member of the test Discord server (no role) once the account exists, unless a test set it already.
      if (withParticipants && !DB.db.prepare('SELECT 1 FROM memberships WHERE user_id=?').get(discordId)) setMember(DB.db, discordId);
      assert.equal(callback.status, 302);
      assert.equal(callback.response.headers.get('Location'), ROOT + '/');
      return url.searchParams.get('state');
    } finally {
      globalThis.fetch = realFetch;
    }
  }
  lastDB = DB;
  return {DB, env, req, login, jars};
}
// Discord roles of a test player on the community's server (ORGA_ROLE: organizer permissions), for the
// harness created last in the running test.
let lastDB = null;
const grant = (userId, roles) => setMember(lastDB.db, userId, roles);
const eventInput = {
  name: 'Daytona 8H',
  categories: ['Hypercar', 'LMP2 ELMS', 'GTE'],
  departures: [
    {date: '2090-10-15', time: '15:00'},
    {date: '2090-10-14', time: '14:00'}
  ]
};
test('stable managed profile survives rename and cross-organizer assignment; outsiders cannot claim it', async () => {
  const {req, login, DB} = harness();
  await login(ADMIN, 'admin');
  await login(OTHER, 'org');
  await login(PILOT, 'pilot');
  grant(OTHER, [ORGA_ROLE]);
  await req('/api/events', 'POST', {...eventInput, categories: ['Hypercar', 'GT3']}, 'admin');
  const event = (await req('/api/events', 'GET', null, 'admin')).data.events[0],
    dep = event.departures[0],
    base = `/api/events/${event.id}/departures/${dep.id}`;
  const first = await req(
    base + '/registrations',
    'POST',
    {name: 'Teammate', category: 'Hypercar', status: 'whole', forOther: true},
    'admin'
  );
  assert.equal(first.status, 201);
  let record = (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures[0].availability[0];
  assert.equal(record.mine, false);
  assert.equal(record.managed, true);
  const pid = record.participantId;
  assert.equal(
    (await req(base + '/registrations', 'POST', {name: 'Teammate', category: 'GT3', status: 'whole', participantId: pid}, 'guest')).status,
    401,
    'not signed in: no access to the community'
  );
  assert.equal(
    (await req(base + '/registrations', 'POST', {name: 'Teammate', category: 'GT3', status: 'whole', participantId: pid}, 'pilot')).status,
    403
  );
  assert.equal(
    (
      await req(
        '/api/registrations/' + first.data.id,
        'PATCH',
        {name: 'New name', category: 'Hypercar', status: 'whole', version: 1},
        'admin'
      )
    ).status,
    200
  );
  const second = await req(
    base + '/registrations',
    'POST',
    {name: 'New name', category: 'GT3', status: 'whole', participantId: pid, forOther: true},
    'org'
  );
  assert.equal(second.status, 201);
  const crew = await req(base + '/crews', 'POST', {name: 'Team', category: 'GT3'}, 'org');
  assert.equal(crew.status, 201);
  const assigned = await req('/api/crews/' + crew.data.id + '/members', 'POST', {registrationId: second.data.id, version: 1}, 'org');
  assert.equal(assigned.status, 200);
  assert.equal(assigned.data.removedRegistrations, 1);
  assert.equal(DB.db.prepare('SELECT COUNT(*) n FROM registrations WHERE participant_id=?').get(pid).n, 1);
  assert.equal(
    (await req(base + '/registrations', 'POST', {name: 'New name', category: 'Hypercar', status: 'whole', participantId: pid}, 'admin'))
      .status,
    409
  );
  assert.equal(
    (
      await req(
        '/api/registrations/' + second.data.id,
        'PATCH',
        {name: 'New name', category: 'GT3', status: 'unavailable', version: 1},
        'org'
      )
    ).status,
    409
  );
  assert.equal(
    (await req('/api/registrations/' + second.data.id, 'PATCH', {name: 'New name', category: 'GT3', status: 'h1,h2', version: 1}, 'org'))
      .status,
    200
  );
  await req('/api/auth/logout', 'POST', {}, 'org');
  await login(OTHER, 'org');
  record = (await req('/api/events', 'GET', null, 'org')).data.events[0].departures[0].availability[0];
  assert.equal(record.managed, true);
  assert.equal(record.mine, false);
  assert.equal(record.canEdit, true);
});
test('0012 preserves populated registrations, ownership and crew membership', () => {
  const {DB} = harness(false),
    db = DB.db;
  db.prepare("INSERT INTO users(id,name,role,created_at) VALUES(?,?,'organizer',1)").run(ADMIN, 'Admin');
  db.prepare("INSERT INTO events(id,name,categories,departures,created_by,created_at) VALUES('event','Race',?,?,?,1)").run(
    JSON.stringify(['Hypercar', 'GT3']),
    JSON.stringify([{id: 'dep', date: '2090-01-01', time: '12:00'}]),
    ADMIN
  );
  const insert = db.prepare(
    "INSERT INTO registrations(id,event_id,departure_id,owner_user_id,guest_hash,name,name_key,category,status,created_at) VALUES(?,'event','dep',?,?,?,'teammate',?,'whole',1)"
  );
  insert.run('r1', ADMIN, 'token1', 'Teammate', 'Hypercar');
  insert.run('r2', ADMIN, 'token2', 'Teammate', 'GT3');
  db.exec(
    "INSERT INTO crews(id,event_id,departure_id,name,category,created_at) VALUES('crew','event','dep','Team','GT3',1); INSERT INTO crew_members VALUES('r2','crew');"
  );
  const before = db.prepare('SELECT * FROM registrations ORDER BY id').all();
  db.exec('BEGIN');
  db.exec(readFileSync(new URL('../migrations/0012_participants.sql', import.meta.url), 'utf8'));
  db.exec('COMMIT');
  const after = db.prepare('SELECT * FROM registrations ORDER BY id').all();
  assert.equal(after[0].participant_id, after[1].participant_id);
  assert(after[0].participant_id);
  for (let i = 0; i < before.length; i++) {
    const {participant_id, ...rest} = after[i];
    assert.deepEqual(rest, {...before[i]});
  }
  assert.equal(db.prepare('SELECT COUNT(*) n FROM crew_members').get().n, 1);
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
});
test('a pilot shows under his nickname on the community Discord server, else his Discord name', async () => {
  const {DB, req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  await login(OTHER, 'other');
  DB.db.prepare('UPDATE memberships SET nickname=? WHERE user_id=?').run('SPM | Jordi', PILOT);
  const created = await req('/api/events', 'POST', {...eventInput, name: 'Pseudo serveur'}, 'admin');
  const event = (await req('/api/events', 'GET', null, 'admin')).data.events[0],
    departure = event.departures[0];
  const path = `/api/events/${created.data.id}/departures/${departure.id}/registrations`;
  assert.equal((await req(path, 'POST', {name: 'x', category: 'Hypercar', status: 'whole'}, 'pilot')).status, 201);
  assert.equal((await req(path, 'POST', {name: 'x', category: 'Hypercar', status: 'whole'}, 'other')).status, 201);
  const names = (await req('/api/events', 'GET', null, 'pilot')).data.events
    .find(e => e.id === created.data.id)
    .departures[0].availability.map(r => r.name)
    .sort();
  assert.deepEqual(names, ['Pilote ' + OTHER, 'SPM | Jordi']);
  const picker = (await req('/api/participants', 'GET', null, 'admin')).data.participants.find(p => p.id === PILOT);
  assert.equal(picker.name, 'SPM | Jordi');
});
test('an admin says he streams his endurance start; a pilot or an entry for someone else cannot', async () => {
  const {req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  const created = await req('/api/events', 'POST', {...eventInput, name: 'Stream endu', categories: ['GT3']}, 'admin');
  const event = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === created.data.id),
    departure = event.departures[0];
  const path = `/api/events/${created.data.id}/departures/${departure.id}/registrations`;
  const entry = {category: 'GT3', status: 'whole', carAny: true};
  assert.equal(
    (await req(path, 'POST', {...entry, name: 'Admin', stream: {start: '21:00', end: '20:00'}}, 'admin')).status,
    400,
    'end before start'
  );
  const mine = await req(path, 'POST', {...entry, name: 'Admin', stream: {start: '14:45', end: '23:30'}}, 'admin');
  assert.equal(mine.status, 201);
  const pilot = await req(path, 'POST', {...entry, name: 'Pilote', stream: {start: '15:00'}}, 'pilot');
  assert.equal(pilot.status, 201);
  const find = async (actor = 'admin') =>
    (await req('/api/events', 'GET', null, actor)).data.events
      .find(e => e.id === created.data.id)
      .departures.find(d => d.id === departure.id).availability;
  let regs = await find();
  assert.deepEqual([regs.find(r => r.id === mine.data.id).streamTime, regs.find(r => r.id === mine.data.id).streamEnd], ['14:45', '23:30']);
  assert.equal(regs.find(r => r.id === pilot.data.id).streamTime, undefined, 'only an admin streams');
  // An edit from an older page keeps the stream; « Je streame » unticked clears it.
  const reg = regs.find(r => r.id === mine.data.id);
  assert.equal((await req(`/api/registrations/${reg.id}`, 'PATCH', {...entry, name: 'Admin', version: reg.version}, 'admin')).status, 200);
  regs = await find();
  assert.equal(regs.find(r => r.id === mine.data.id).streamTime, '14:45');
  assert.equal(
    (
      await req(
        `/api/registrations/${reg.id}`,
        'PATCH',
        {...entry, name: 'Admin', stream: null, version: regs.find(r => r.id === mine.data.id).version},
        'admin'
      )
    ).status,
    200
  );
  regs = await find();
  assert.equal(regs.find(r => r.id === mine.data.id).streamTime, undefined);
});
test('one pilot may register in multiple categories until an organizer assigns one to a crew', async () => {
  const {req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  const created = await req('/api/events', 'POST', {...eventInput, name: 'Multi catégories', categories: ['Hypercar', 'GT3']}, 'admin');
  const event = (await req('/api/events', 'GET', null, 'admin')).data.events[0],
    departure = event.departures[0];
  const path = `/api/events/${created.data.id}/departures/${departure.id}/registrations`;
  const hyper = await req(path, 'POST', {name: 'Pilote multi', category: 'Hypercar', status: 'whole'}, 'pilot');
  assert.equal(hyper.status, 201);
  const gt3 = await req(path, 'POST', {name: 'Pilote multi', category: 'GT3', status: 'whole'}, 'pilot');
  assert.equal(gt3.status, 201);
  assert.notEqual(hyper.data.id, gt3.data.id);
  const before = (await req('/api/events', 'GET', null, 'pilot')).data.events.find(e => e.id === created.data.id).departures[0]
    .availability;
  assert.deepEqual(before.map(r => r.category).sort(), ['GT3', 'Hypercar']);
  const crew = await req(
    `/api/events/${created.data.id}/departures/${departure.id}/crews`,
    'POST',
    {name: 'GT3 équipe', category: 'GT3', car: 'Ferrari 296 LMGT3'},
    'admin'
  );
  assert.equal(crew.status, 201);
  const member = await req(`/api/crews/${crew.data.id}/members`, 'POST', {registrationId: gt3.data.id, version: 1}, 'admin');
  assert.equal(member.status, 200);
  const after = (await req('/api/events', 'GET', null, 'pilot')).data.events.find(e => e.id === created.data.id).departures[0];
  assert.deepEqual(
    after.availability.map(r => r.category),
    ['GT3']
  );
  assert.deepEqual(after.crews[0].registrationIds, [gt3.data.id]);
});
test('one request saves every category and start of a pilot, all or nothing, and tells the others once', async () => {
  const {DB, req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  await login(OTHER, 'other');
  DB.db.exec(readFileSync(new URL('../migrations/0043_notifications.sql', import.meta.url), 'utf8'));
  const created = await req(
    '/api/events',
    'POST',
    {
      ...eventInput,
      name: 'Tout en une fois',
      categories: ['Hypercar', 'GT3'],
      departures: [
        {date: '2090-10-04', time: '14:00'},
        {date: '2090-10-04', time: '20:00'}
      ]
    },
    'admin'
  );
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const load = async () => (await req('/api/events', 'GET', null, 'pilot')).data.events.find(e => e.id === created.data.id);
  const [one, two] = (await load()).departures,
    path = `/api/races/${created.data.id}/entries`;
  for (const start of [one, two])
    assert.equal(
      (
        await req(
          `/api/events/${created.data.id}/departures/${start.id}/registrations`,
          'POST',
          {name: 'Autre', category: 'GT3', status: 'whole'},
          'other'
        )
      ).status,
      201
    );
  const item = (departureId, category, more = {}) => ({departureId, category, status: 'whole', carAny: true, cars: [], ...more});
  // One wrong line: nothing at all is written.
  assert.equal((await req(path, 'PUT', {name: 'Leo', items: [item(one.id, 'GT3'), item(one.id, 'LMP3')]}, 'pilot')).status, 400);
  assert.equal((await req(path, 'PUT', {name: 'Leo', items: [item(one.id, 'GT3'), item(one.id, 'GT3')]}, 'pilot')).status, 409);
  assert.equal(DB.db.prepare('SELECT COUNT(*) n FROM registrations').get().n, 2);
  const saved = await req(
    path,
    'PUT',
    {
      name: 'Leo',
      items: [
        item(one.id, 'Hypercar'),
        item(one.id, 'GT3', {carAny: false, cars: ['Ferrari 296 LMGT3']}),
        item(two.id, 'Hypercar'),
        item(two.id, 'GT3')
      ]
    },
    'pilot'
  );
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.equal(saved.data.ids.length, 4);
  assert.equal(DB.db.prepare("SELECT COUNT(*) n FROM notifications WHERE kind='entry' AND user_id=?").get(OTHER).n, 1, 'told once');
  const mine = async start => (await load()).departures.find(d => d.id === start.id).availability.filter(r => r.mine);
  let regs = await mine(one);
  const gt3 = regs.find(r => r.category === 'GT3'),
    hyper = regs.find(r => r.category === 'Hypercar');
  // Hours changed on one category, the other withdrawn: a stale version refuses both.
  const change = (version, actor = 'pilot') =>
    req(
      path,
      'PUT',
      {name: 'Leo', items: [item(one.id, 'GT3', {id: gt3.id, version: gt3.version, status: 'h1'})], remove: [{id: hyper.id, version}]},
      actor
    );
  assert.equal((await change(9)).status, 409);
  assert.equal((await mine(one)).length, 2);
  assert.equal((await change(hyper.version, 'other')).status, 403, 'another pilot cannot');
  assert.equal((await change(hyper.version)).status, 200);
  regs = await mine(one);
  assert.deepEqual(
    regs.map(r => [r.category, r.status]),
    [['GT3', 'h1']]
  );
  // Withdrawn from everything.
  const all = [...regs, ...(await mine(two))].map(({id, version}) => ({id, version}));
  assert.equal((await req(path, 'PUT', {remove: all}, 'pilot')).status, 200);
  assert.equal((await mine(two)).length, 0);
  assert.equal((await req(path, 'PUT', {}, 'pilot')).status, 400);
});
test('LMP2: its only car is the one of the entry and of the crew, without choosing it', async () => {
  const {DB, req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  const created = await req('/api/events', 'POST', {...eventInput, categories: ['LMP2 ELMS', 'GT3']}, 'admin');
  const event = async () => (await req('/api/events', 'GET', null, 'pilot')).data.events.find(e => e.id === created.data.id),
    start = (await event()).departures[0];
  const items = ['LMP2 ELMS', 'GT3'].map(category => ({departureId: start.id, category, status: 'whole', carAny: true, cars: []}));
  assert.equal((await req(`/api/races/${created.data.id}/entries`, 'PUT', {name: 'Leo', items}, 'pilot')).status, 200);
  const cars = async () =>
    Object.fromEntries((await event()).departures.find(d => d.id === start.id).availability.map(r => [r.category, [r.carAny, r.cars]]));
  const expected = {'LMP2 ELMS': [false, ['Oreca 07 Gibson ELMS']], GT3: [true, []]};
  assert.deepEqual(await cars(), expected);
  const base = `/api/events/${created.data.id}/departures/${start.id}/crews`;
  assert.equal((await req(base, 'POST', {name: 'Sans voiture dite', category: 'LMP2 ELMS', car: ''}, 'admin')).status, 201);
  // Saved before the rule: read the same way.
  DB.db.exec("UPDATE registrations SET car='',car_preferences='[]',car_any=1; UPDATE crews SET car=''");
  assert.deepEqual(await cars(), expected);
  assert.equal((await event()).departures.find(d => d.id === start.id).crews[0].car, 'Oreca 07 Gibson ELMS');
});
test('full path: two categories, a crew, a change of category, the crew deleted, then the entry withdrawn', async () => {
  const {req, login, DB} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  const created = await req('/api/events', 'POST', {...eventInput, name: 'Parcours complet', categories: ['Hypercar', 'GT3']}, 'admin');
  const departure = (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures[0];
  const base = `/api/events/${created.data.id}/departures/${departure.id}`;
  const hyper = await req(base + '/registrations', 'POST', {name: 'Pilote multi', category: 'Hypercar', status: 'whole'}, 'pilot');
  const gt3 = await req(base + '/registrations', 'POST', {name: 'Pilote multi', category: 'GT3', status: 'whole'}, 'pilot');
  const crew = await req(base + '/crews', 'POST', {name: 'GT3 équipe', category: 'GT3', car: ''}, 'admin');
  assert.equal((await req(`/api/crews/${crew.data.id}/members`, 'POST', {registrationId: gt3.data.id, version: 1}, 'admin')).status, 200);
  // Placed in GT3: the Hypercar entry is gone, the GT3 one is in the crew.
  assert.equal(DB.db.prepare('SELECT id FROM registrations WHERE id=?').get(hyper.data.id), undefined);
  const version = () => DB.db.prepare('SELECT version FROM registrations WHERE id=?').get(gt3.data.id).version;
  // In a crew, the category cannot change behind the crew's back.
  assert.equal(
    (
      await req(
        '/api/registrations/' + gt3.data.id,
        'PATCH',
        {name: 'Pilote multi', category: 'Hypercar', status: 'whole', version: version()},
        'pilot'
      )
    ).status,
    409
  );
  // The crew is deleted: the pilot stays entered, without a crew, and can now change category.
  const crewVersion = DB.db.prepare('SELECT version FROM crews WHERE id=?').get(crew.data.id).version;
  assert.equal((await req(`/api/crews/${crew.data.id}`, 'DELETE', {version: crewVersion}, 'admin')).status, 200);
  let start = (await req('/api/events', 'GET', null, 'pilot')).data.events[0].departures[0];
  assert.deepEqual(start.crews, []);
  assert.deepEqual(
    start.availability.map(reg => [reg.id, reg.category]),
    [[gt3.data.id, 'GT3']]
  );
  assert.equal(
    (
      await req(
        '/api/registrations/' + gt3.data.id,
        'PATCH',
        {name: 'Pilote multi', category: 'Hypercar', status: 'whole', version: version()},
        'pilot'
      )
    ).status,
    200
  );
  // Withdrawn: nothing is left of the pilot on the start.
  assert.equal((await req('/api/registrations/' + gt3.data.id, 'DELETE', {version: version()}, 'pilot')).status, 200);
  start = (await req('/api/events', 'GET', null, 'pilot')).data.events[0].departures[0];
  assert.deepEqual(start.availability, []);
  assert.equal(DB.db.prepare('SELECT count(*) n FROM crew_members').get().n, 0);
});
test('managed multi-category assignment removes only the matching pilot on the same departure', async () => {
  const {req, login, DB} = harness();
  await login(ADMIN, 'admin');
  await login(OTHER, 'organizer');
  grant(OTHER, [ORGA_ROLE]);
  for (const actor of ['admin', 'organizer']) {
    await req('/api/events', 'POST', {...eventInput, name: actor, categories: ['Hypercar', 'GT3']}, actor);
    const event = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.name === actor),
      dep = event.departures[0];
    const path = `/api/events/${event.id}/departures/${dep.id}`;
    const add = async (name, category, base = path) => {
      const participant = DB.db.prepare('SELECT id FROM participants WHERE name=?').get(name);
      const result = await req(
        base + '/registrations',
        'POST',
        {name, category, status: 'whole', forOther: true, participantId: participant?.id},
        actor
      );
      assert.equal(result.status, 201);
      return result.data.id;
    };
    const hyper = await add('Nathan', 'Hypercar'),
      gt = await add('Nathan', 'GT3');
    const teammate = await add('McFly', 'Hypercar');
    const otherDeparture = await add('Nathan', 'Hypercar', `/api/events/${event.id}/departures/${event.departures[1].id}`);
    const tokens = DB.db.prepare('SELECT guest_hash FROM registrations WHERE id IN (?,?)').all(hyper, gt);
    assert.notEqual(tokens[0].guest_hash, tokens[1].guest_hash);
    const crew = await req(path + '/crews', 'POST', {name: 'Equipe', category: 'GT3', car: ''}, actor);
    assert.equal(crew.status, 201);
    assert.equal((await req(`/api/crews/${crew.data.id}/members`, 'POST', {registrationId: gt, version: 0}, actor)).status, 409);
    assert(DB.db.prepare('SELECT id FROM registrations WHERE id=?').get(hyper));
    assert.equal((await req(`/api/crews/${crew.data.id}/members`, 'POST', {registrationId: gt, version: 1}, actor)).status, 200);
    assert.equal(DB.db.prepare('SELECT id FROM registrations WHERE id=?').get(hyper), undefined);
    for (const kept of [gt, teammate, otherDeparture]) assert(DB.db.prepare('SELECT id FROM registrations WHERE id=?').get(kept));
    assert.equal(DB.db.prepare('SELECT crew_id FROM crew_members WHERE registration_id=?').get(gt).crew_id, crew.data.id);
  }
});
test('crews: manager-only writes, category/departure integrity, concurrency and preserved registrations', async () => {
  const {req, login, DB} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  await login(OTHER, 'organizer');
  // Two more drivers of the Discord server (entries without an account no longer exist).
  await login('444444444444444444', 'guest2');
  await login('555555555555555555', 'guest3');
  grant(OTHER, [ORGA_ROLE]);
  assert.equal((await req('/api/events', 'POST', eventInput, 'admin')).status, 201);
  const event = (await req('/api/events', 'GET', null, 'admin')).data.events[0],
    dep = event.departures[0],
    second = event.departures[1];
  const base = `/api/events/${event.id}/departures/${dep.id}`;
  const payload = {name: 'Équipe 1', category: 'Hypercar', car: 'Ferrari 499P'};
  assert.equal((await req(base + '/crews', 'POST', payload)).status, 401);
  assert.equal((await req(base + '/crews', 'POST', payload, 'pilot')).status, 403);
  const created = await req(base + '/crews', 'POST', payload, 'organizer');
  assert.equal(created.status, 201);
  const id = created.data.id,
    crewPath = '/api/crews/' + id;
  // The car of a crew comes from the catalog of its category, like the cars of an entry.
  assert.equal((await req(base + '/crews', 'POST', {...payload, car: 'Voiture imaginaire 3000'}, 'organizer')).status, 400);
  assert.equal(
    (await req(base + '/crews', 'POST', {...payload, car: 'Ferrari 296 LMGT3'}, 'organizer')).status,
    400,
    'a GT3 car in a Hypercar crew'
  );
  const invalidCar = await req(
    base + '/registrations',
    'POST',
    {name: 'Pilote invalide', category: 'Hypercar', car: 'Voiture inconnue', status: 'whole'},
    'admin'
  );
  assert.equal(invalidCar.status, 400);
  const reg = await req(
    base + '/registrations',
    'POST',
    {name: 'Pilote A', category: 'Hypercar', cars: ['Ferrari 499P', 'Porsche 963'], status: 'h1,h3', preferredPilot: 'Pilote B'},
    'pilot'
  );
  assert.equal(reg.status, 201);
  const bad = await req(base + '/registrations', 'POST', {name: 'Pilote B', category: 'GTE', carAny: true, status: 'whole'}, 'guest2');
  assert.equal(bad.status, 201);
  const elsewhere = await req(
    `/api/events/${event.id}/departures/${second.id}/registrations`,
    'POST',
    {name: 'Pilote C', category: 'Hypercar', status: 'whole'},
    'guest3'
  );
  const add = (registrationId, version = 1, actor = 'organizer') => req(crewPath + '/members', 'POST', {registrationId, version}, actor);
  assert.equal((await add(reg.data.id, 1, 'pilot')).status, 403);
  assert.equal((await add(bad.data.id)).status, 409);
  assert.equal((await add(elsewhere.data.id)).status, 409);
  assert.equal((await add(reg.data.id)).status, 200);
  let listing = (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures[0].crews[0];
  assert.equal(listing.car, 'Ferrari 499P');
  assert.deepEqual(listing.registrationIds, [reg.data.id]);
  assert.equal(listing.version, 2);
  assert.equal(
    (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures[0].availability.find(r => r.id === reg.data.id)
      .preferredPilot,
    'Pilote B'
  );
  assert.equal(
    (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures[0].availability.find(r => r.id === reg.data.id).car,
    'Ferrari 499P'
  );
  assert.deepEqual(
    (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures[0].availability.find(r => r.id === reg.data.id).cars,
    ['Ferrari 499P', 'Porsche 963']
  );
  assert.equal(
    (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures[0].availability.find(r => r.id === bad.data.id).carAny,
    true
  );
  assert.equal((await req(crewPath, 'PATCH', {...payload, version: 1}, 'organizer')).status, 409);
  const duplicate = await req(base + '/crews', 'POST', {...payload, name: 'Équipe 2'}, 'admin');
  assert.equal(duplicate.status, 201);
  assert.equal(
    (await req('/api/crews/' + duplicate.data.id + '/members', 'POST', {registrationId: reg.data.id, version: 1}, 'admin')).status,
    409
  );
  assert.equal((await req(crewPath, 'PATCH', {...payload, category: 'GTE', car: '', version: 2}, 'organizer')).status, 409);
  assert.equal(
    (await req('/api/registrations/' + reg.data.id, 'PATCH', {name: 'Pilote A', category: 'GTE', status: 'whole', version: 1}, 'pilot'))
      .status,
    409
  );
  assert.equal((await req('/api/events/' + event.id, 'PATCH', {...event, categories: ['GTE']}, 'admin')).status, 409);
  assert.equal((await req(crewPath, 'DELETE', {version: 2}, 'pilot')).status, 403);
  assert.equal((await req(crewPath + '/members/' + reg.data.id, 'DELETE', {version: 2}, 'organizer')).status, 200);
  assert.equal(DB.db.prepare('SELECT count(*) n FROM registrations').get().n, 3);
  assert.equal(
    (await req('/api/registrations/' + reg.data.id, 'PATCH', {name: 'Pilote A', category: 'GTE', status: 'whole', version: 1}, 'pilot'))
      .status,
    200
  );
  assert.equal((await req(crewPath, 'PATCH', {...payload, category: 'GTE', car: '', version: 3}, 'organizer')).status, 200);
  assert.equal((await add(reg.data.id, 4)).status, 200);
  assert.equal((await req('/api/registrations/' + reg.data.id, 'DELETE', {version: 2}, 'pilot')).status, 200);
  assert.equal(DB.db.prepare('SELECT count(*) n FROM crew_members').get().n, 0);
  assert.equal((await req(crewPath, 'DELETE', {version: 5}, 'organizer')).status, 200);
  assert.equal(DB.db.prepare('SELECT count(*) n FROM registrations').get().n, 2);
  // Deleting the departure of an empty crew: the crew waits on a start without a time.
  DB.db.prepare('DELETE FROM registrations').run();
  assert.equal((await req('/api/events/' + event.id, 'PATCH', {...event, departures: [second]}, 'admin')).status, 200);
  const waitingStart = (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures.find(d => d.tbd);
  assert.equal(DB.db.prepare('SELECT departure_id FROM crews').get().departure_id, waitingStart.id);
  assert.equal((await req('/api/events/' + event.id, 'DELETE', {version: 2}, 'admin')).status, 200);
  assert.equal(DB.db.prepare('SELECT count(*) n FROM crews').get().n, 0);
});
test('shared events, actual Discord callback, Discord role grants/revocation and ownership', async () => {
  const h = harness(),
    {req, login, DB} = h;
  assert.equal((await req('/api/events', 'POST', eventInput)).status, 401);
  assert.equal((await req('/api/events')).status, 401, 'not signed in: nothing of the community');
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  await login(OTHER, 'other');
  assert.equal((await req('/api/session', 'GET', null, 'admin')).data.user.role, 'admin');
  assert.equal((await req('/api/session', 'GET', null, 'pilot')).data.access, 'member');
  assert.equal((await req('/api/events', 'POST', eventInput, 'pilot')).status, 403);
  assert.equal((await req('/api/members', 'GET', null, 'pilot')).status, 403);
  assert.equal((await req('/api/members/' + PILOT, 'PATCH', {role: 'organizer'}, 'admin')).status, 410, 'roles are managed on Discord');
  // Organizer role on the Discord server: the site follows it.
  grant(PILOT, [ORGA_ROLE]);
  assert.equal((await req('/api/session', 'GET', null, 'pilot')).data.user.role, 'admin', 'the organizers administer the site');
  const created = await req('/api/events', 'POST', eventInput, 'pilot');
  assert.equal(created.status, 201);
  let event = (await req('/api/events', 'GET', null, 'admin')).data.events[0];
  assert.equal(event.name, 'Daytona 8H');
  assert.equal(event.departures[0].date, '2090-10-14');
  const eventId = event.id,
    depId = event.departures[0].id;
  const regPath = `/api/events/${eventId}/departures/${depId}/registrations`;
  // No entry without a Discord account any more.
  assert.equal((await req(regPath, 'POST', {name: 'Nathan', category: 'GTE', status: 'whole'})).status, 401);
  assert.equal((await req('/api/guest/recover', 'POST', {token: 'a'.repeat(64)}, 'new-device')).status, 410);
  const reg = await req(regPath, 'POST', {name: 'Etienne', category: 'GTE', status: 'whole'}, 'other');
  assert.equal(reg.status, 201);
  const regId = reg.data.id;
  event = (await req('/api/events', 'GET', null, 'other')).data.events[0];
  assert.equal(event.departures[0].availability.find(r => r.id === regId).mine, true);
  const byPilot = (await req('/api/events', 'GET', null, 'pilot')).data.events[0].departures[0].availability.find(r => r.id === regId);
  assert.equal(byPilot.mine, false);
  assert.equal(byPilot.canEdit, true, 'organizer role: manages entries');
  assert(!JSON.stringify(byPilot).includes('guest_hash'));
  // Someone who left the Discord server loses the community.
  setMember(DB.db, OTHER, [], {status: 'left'});
  assert.equal((await req('/api/events', 'GET', null, 'other')).status, 403);
  assert.equal(
    (await req('/api/registrations/' + regId, 'PATCH', {name: 'Etienne', status: 'unavailable', version: 1}, 'other')).status,
    403
  );
  setMember(DB.db, OTHER, []);
  assert.equal(
    (
      await req(
        '/api/registrations/' + regId,
        'PATCH',
        {name: 'Etienne', category: 'Hypercar', status: 'beginning,end', version: 1},
        'other'
      )
    ).status,
    200
  );
  // Removing a category that still has a registration must be rejected atomically.
  event = (await req('/api/events', 'GET', null, 'admin')).data.events[0];
  assert.equal((await req('/api/events/' + eventId, 'PATCH', {...event, categories: ['GTE']}, 'pilot')).status, 409);
  const changed = await req('/api/events/' + eventId, 'PATCH', {...event, name: 'Daytona 8H — Nuit'}, 'pilot');
  assert.equal(changed.status, 200);
  assert.equal((await req('/api/events/' + eventId, 'PATCH', {...event, name: 'stale'}, 'pilot')).status, 409);
  // The organizer role removed on Discord: back to a driver.
  grant(PILOT, []);
  assert.equal((await req('/api/events', 'POST', eventInput, 'pilot')).status, 403);
  assert.equal((await req('/api/events/' + eventId, 'DELETE', {version: changed.status && event.version + 1}, 'pilot')).status, 403);
  assert.equal((await req('/api/events', 'POST', eventInput, 'admin', {origin: 'https://evil.example'})).status, 403);
  assert.equal((await req('/api/auth/logout', 'POST', {}, 'admin')).status, 200);
  assert.equal((await req('/api/events', 'POST', eventInput, 'admin')).status, 401);
  await login(ADMIN, 'admin');
  event = (await req('/api/events', 'GET', null, 'admin')).data.events[0];
  assert.equal((await req('/api/events/' + event.id, 'DELETE', {version: event.version}, 'admin')).status, 200);
  assert.equal(DB.db.prepare('SELECT count(*) n FROM registrations').get().n, 0);
  assert.equal((await req('/api/events', 'GET', null, 'admin')).data.events.length, 0);
});
test('pilot, organizer and admin keep ownership after Discord logout and login', async () => {
  const h = harness(),
    {req, login} = h;
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  await login(OTHER, 'organizer');
  grant(OTHER, [ORGA_ROLE]);
  const created = await req('/api/events', 'POST', eventInput, 'admin');
  assert.equal(created.status, 201);
  const event = (await req('/api/events', 'GET', null, 'admin')).data.events[0],
    regPath = `/api/events/${event.id}/departures/${event.departures[0].id}/registrations`;
  const actors = [
    ['pilot', 'Pilote connecté', PILOT],
    ['organizer', 'Organisateur connecté', OTHER],
    ['admin', 'Administrateur connecté', ADMIN]
  ];
  for (const [actor, name, discordId] of actors) {
    const registration = await req(regPath, 'POST', {name, category: 'GTE', status: 'whole'}, actor);
    assert.equal(registration.status, 201);
    assert.equal((await req('/api/auth/logout', 'POST', {}, actor)).status, 200);
    await login(discordId, actor);
    const refreshed = (await req('/api/events', 'GET', null, actor)).data.events[0].departures[0].availability.find(
      r => r.id === registration.data.id
    );
    assert.equal(refreshed.mine, true, `${actor} registration should remain visible in My registrations`);
    assert.equal(refreshed.canEdit, true, `${actor} registration should remain editable`);
    assert.equal((await req('/api/registrations/' + registration.data.id, 'DELETE', {version: 1}, actor)).status, 200);
  }
});
test('OAuth state is bound to browser, single-use, and profile cannot grant admin', async () => {
  const h = harness();
  const state = await h.login(PILOT, 'pilot');
  assert.equal((await h.req('/api/session', 'GET', null, 'pilot')).data.user.role, 'pilot');
  const invalid = await h.req('/api/auth/discord/callback?code=test&state=' + state, 'GET', null, 'attacker');
  assert.equal(invalid.response.headers.get('Location'), ROOT + '/?auth=error');
  h.jars.get('pilot')['__Host-em_oauth'] = state;
  const replay = await h.req('/api/auth/discord/callback?code=test&state=' + state, 'GET', null, 'pilot');
  assert.equal(replay.response.headers.get('Location'), ROOT + '/?auth=error');
  const cookie = h.jars.get('pilot')['__Host-em_session'];
  assert.equal(cookie.length, 64);
  assert(!JSON.stringify(h.DB.db.prepare('SELECT * FROM sessions').all()).includes(cookie));
  h.DB.db.exec('UPDATE sessions SET expires_at=1');
  assert.equal((await h.req('/api/session', 'GET', null, 'pilot')).data.user, null);
});
test('a sign-in lasts 30 days and each visit (once a day) pushes it back', async () => {
  const h = harness();
  await h.login(PILOT, 'pilot');
  const at = Math.floor(Date.now() / 1000),
    expires = () => h.DB.db.prepare('SELECT expires_at FROM sessions').get().expires_at;
  assert.ok(expires() >= at + 30 * 86400 - 5);
  const fresh = await h.req('/api/session', 'GET', null, 'pilot');
  assert.equal(fresh.response.headers.get('Set-Cookie'), null, 'not renewed twice a day');
  h.DB.db.exec(`UPDATE sessions SET expires_at=${at + 3 * 86400}`);
  const renewed = await h.req('/api/session', 'GET', null, 'pilot');
  assert.ok(renewed.data.user);
  assert.match(renewed.response.headers.get('Set-Cookie'), /__Host-em_session=[a-f0-9]{64};.*Max-Age=2592000/);
  assert.ok(expires() >= at + 30 * 86400 - 5);
});
test('validation, closed departures, guest link rejection and free-tier rate limiting', async t => {
  t.mock.method(Date, 'now', () => Date.UTC(2026, 10, 26, 18, 5));
  const h: any = harness();
  await h.login(ADMIN, 'admin');
  for (const data of [
    {...eventInput, name: ' '},
    {...eventInput, categories: ['LMP2']},
    {...eventInput, departures: [{date: '2090-02-30', time: '14:00'}]},
    {...eventInput, departures: [eventInput.departures[0], eventInput.departures[0]]}
  ])
    assert.equal((await h.req('/api/events', 'POST', data, 'admin')).status, 400);
  assert.equal((await h.req('/api/guest/recover', 'POST', {token: 'a'.repeat(64)})).status, 410, 'no entries without an account any more');
  const old = await h.req('/api/events', 'POST', {...eventInput, departures: [{date: '2020-01-01', time: '14:00'}]}, 'admin');
  assert.equal(old.status, 201);
  const event = (await h.req('/api/events', 'GET', null, 'admin')).data.events[0];
  assert.equal(
    (
      await h.req(
        `/api/events/${event.id}/departures/${event.departures[0].id}/registrations`,
        'POST',
        {name: 'Late', status: 'whole', category: 'GTE'},
        'admin'
      )
    ).status,
    409
  );
  for (let i = 0; i < 80; i++) assert.notEqual((await h.req('/api/guest/recover', 'POST', {token: 'bad'}, 'spam')).status, 429);
  assert.equal((await h.req('/api/guest/recover', 'POST', {token: 'bad'}, 'spam')).status, 429);
  const counters = () => h.DB.db.prepare('SELECT key,count FROM rate_limits ORDER BY key').all();
  const before = counters();
  for (let i = 0; i < 20; i++) assert.equal((await h.req('/api/guest/recover', 'POST', {token: 'bad'}, 'spam')).status, 429);
  assert.deepEqual(counters(), before, 'denied requests no longer increment the counters');
  let calls = 0;
  h.env.ABUSE_PREFILTER = {
    limit: async () => {
      calls++;
      return {success: false};
    }
  };
  assert.equal((await h.req('/api/guest/recover', 'POST', {token: 'bad'}, 'prefilter')).status, 429);
  assert.equal(calls, 1);
  assert.deepEqual(counters(), before, 'edge rejection avoids D1 counter access');
  h.env.ABUSE_PREFILTER = {
    limit: async () => {
      throw Error('binding unavailable');
    }
  };
  assert.notEqual((await h.req('/api/guest/recover', 'POST', {token: 'bad'}, 'fallback')).status, 429, 'D1 fallback remains available');
  delete h.env.ABUSE_PREFILTER;
  assert.equal((await h.req('/api/events', 'POST', eventInput, 'admin', {headers: {Cookie: '__Host-em_session=forged'}})).status, 401);
});
test('Paris timezone is stable across seasons and rejects ambiguous/nonexistent clock changes', async () => {
  const h = harness();
  await h.login(ADMIN, 'admin');
  for (const [date, expected] of [
    ['2027-01-10', '2027-01-10T14:00:00.000Z'],
    ['2027-07-10', '2027-07-10T13:00:00.000Z']
  ]) {
    const created = await h.req('/api/events', 'POST', {...eventInput, departures: [{date, time: '15:00'}]}, 'admin');
    assert.equal(created.status, 201);
    const event = (await h.req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === created.data.id);
    assert.equal(new Date(event.departures[0].startsAt).toISOString(), expected);
  }
  for (const date of ['2027-03-28', '2027-10-31'])
    assert.equal((await h.req('/api/events', 'POST', {...eventInput, departures: [{date, time: '02:30'}]}, 'admin')).status, 400);
});
test('shortening preserves bookings and crews, rejecting hours outside the new duration', async () => {
  const {req, login, DB} = harness();
  await login(ADMIN, 'admin');
  await req('/api/events', 'POST', {...eventInput, durationHours: 24}, 'admin');
  let event = (await req('/api/events', 'GET', null, 'admin')).data.events[0];
  const base = `/api/events/${event.id}/departures/${event.departures[0].id}`;
  const registration = await req(base + '/registrations', 'POST', {name: 'Late pilot', category: 'Hypercar', status: 'h1,h24'}, 'admin');
  const crew = await req(base + '/crews', 'POST', {name: 'Team', category: 'Hypercar'}, 'admin');
  await req('/api/crews/' + crew.data.id + '/members', 'POST', {registrationId: registration.data.id, version: 1}, 'admin');
  const before = DB.db.prepare('SELECT * FROM registrations').all();
  const rejected = await req('/api/events/' + event.id, 'PATCH', {...event, durationMinutes: 120}, 'admin');
  assert.equal(rejected.status, 409);
  assert.match(rejected.data.error, /disponibilités/);
  assert.deepEqual(DB.db.prepare('SELECT * FROM registrations').all(), before);
  assert.equal(DB.db.prepare('SELECT duration_hours FROM events').get().duration_hours, 24);
  assert.equal(DB.db.prepare('SELECT COUNT(*) n FROM crew_members').get().n, 1);
  assert.equal(
    (
      await req(
        '/api/registrations/' + registration.data.id,
        'PATCH',
        {name: 'Late pilot', category: 'Hypercar', status: 'h1,h2', version: 1},
        'admin'
      )
    ).status,
    200
  );
  assert.equal((await req('/api/events/' + event.id, 'PATCH', {...event, durationMinutes: 120}, 'admin')).status, 200);
  event = (await req('/api/events', 'GET', null, 'admin')).data.events[0];
  assert.equal(event.durationHours, 2);
  assert.equal(event.departures[0].availability[0].status, 'h1,h2');
  assert.deepEqual(event.departures[0].crews[0].registrationIds, [registration.data.id]);
  assert.equal((await req('/api/events/' + event.id, 'PATCH', {...event, durationMinutes: 60}, 'admin')).status, 409);
  assert.equal((await req('/api/events/' + event.id, 'PATCH', {...event, durationMinutes: 1440}, 'admin')).status, 200);
  // Durations with minutes: 2 h 30 gives 3 presence slots; the duration is kept in minutes.
  event = (await req('/api/events', 'GET', null, 'admin')).data.events[0];
  assert.equal((await req('/api/events/' + event.id, 'PATCH', {...event, durationMinutes: 150}, 'admin')).status, 200);
  event = (await req('/api/events', 'GET', null, 'admin')).data.events[0];
  assert.equal(event.durationMinutes, 150);
  assert.equal(event.durationHours, 3);
  assert.equal((await req('/api/events/' + event.id, 'PATCH', {...event, durationMinutes: 152}, 'admin')).status, 400);
  assert.equal((await req('/api/events/' + event.id, 'PATCH', {...event, durationMinutes: 1445}, 'admin')).status, 400);
});
test('event list stays available beyond D1 bound-parameter limit', async () => {
  const {req, login, DB} = harness();
  await login(ADMIN, 'admin');
  const insertUser = DB.db.prepare('INSERT INTO users(id,name,created_at) VALUES(?,?,0)');
  const insertEvent = DB.db.prepare(
    `INSERT INTO events(id,name,circuit,categories,departures,created_by,created_at,community_id) VALUES(?,?,'','["GT3"]',?,?,?,'e0a1c0de-0000-4000-8000-000000000001')`
  );
  const insertParticipant = DB.db.prepare(
    `INSERT INTO participants(id,name,user_id,created_by,created_at,community_id) VALUES(?,?,?,?,0,'e0a1c0de-0000-4000-8000-000000000001')`
  );
  const insertRegistration = DB.db.prepare(
    `INSERT INTO registrations(id,event_id,departure_id,user_id,owner_user_id,name,name_key,category,status,created_at,participant_id,community_id) VALUES(?,?,'d',?,?,?,?,'GT3','whole',0,?,'e0a1c0de-0000-4000-8000-000000000001')`
  );
  for (let i = 0; i < 120; i++) {
    const user = String(400000000000000000n + BigInt(i)),
      creator = String(500000000000000000n + BigInt(i)),
      suffix = String(i).padStart(12, '0');
    const eventId = '00000000-0000-4000-8000-' + suffix,
      participantId = '10000000-0000-4000-8000-' + suffix;
    insertUser.run(user, 'Pilote ' + i);
    insertUser.run(creator, 'Createur ' + i);
    insertEvent.run(
      eventId,
      'Course ' + i,
      JSON.stringify([{id: 'd', date: '2090-01-01', time: '20:00', startsAt: Date.UTC(2090, 0, 1)}]),
      ADMIN,
      i
    );
    insertParticipant.run(participantId, 'Pilote ' + i, user, creator);
    insertRegistration.run('20000000-0000-4000-8000-' + suffix, eventId, user, creator, 'Pilote ' + i, 'pilote ' + i, participantId);
  }
  const list = await req('/api/events', 'GET', null, 'admin');
  assert.equal(list.status, 200);
  assert.equal(list.data.events.length, 120);
  assert.equal(
    list.data.events.reduce((total, event) => total + event.departures[0].availability.length, 0),
    120
  );
  assert.equal(list.data.events.find(event => event.name === 'Course 7').departures[0].availability[0].addedByName, 'Createur 7');
  assert.equal((await req('/api/events?game=lmu', 'GET', null, 'admin')).data.events.length, 120);
  assert.equal((await req('/api/events?game=iracing', 'GET', null, 'admin')).data.events.length, 0);
  // Public name of the race API (ad blockers block "/api/events"); the old address keeps working.
  assert.equal((await req('/api/races?game=lmu', 'GET', null, 'admin')).data.events.length, 120);
});
test('organizer-created crews stay ownerless across worker cold starts', async () => {
  const {req, login, DB, env, jars} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  await req('/api/events', 'POST', eventInput, 'admin');
  const event = (await req('/api/events', 'GET', null, 'admin')).data.events[0],
    base = `/api/events/${event.id}/departures/${event.departures[0].id}`;
  const reg = await req(base + '/registrations', 'POST', {name: 'Pilote', category: 'GTE', status: 'whole'}, 'pilot');
  assert.equal(reg.status, 201);
  const cookie = Object.entries(jars.get('pilot'))
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
  const listAsPilot = async () =>
    (
      await (
        await workerWithMigrations.fetch(new Request(ROOT + '/api/events', {headers: {Cookie: cookie}}), env, {waitUntil() {}} as any)
      ).json()
    ).events[0].departures[0].crews[0];
  const crew = await req(base + '/crews', 'POST', {name: 'Orga', category: 'GTE'}, 'admin');
  assert.equal(crew.status, 201);
  assert.equal(
    (await req('/api/crews/' + crew.data.id + '/members', 'POST', {registrationId: reg.data.id, version: 1}, 'admin')).status,
    200
  );
  const listed = await listAsPilot();
  assert.deepEqual(listed.registrationIds, [reg.data.id]);
  assert.equal(listed.hasOwner, false);
  assert.equal(listed.ownedByMe, false);
  assert.equal(listed.canManage, false);
  assert.equal(DB.db.prepare('SELECT owner_user_id o FROM crews WHERE id=?').get(crew.data.id).o, null);
});
test('Discord login returns to the same-site page and race it started from', async () => {
  const {req} = harness();
  const eventId = '12345678-1234-4123-8123-123456789abc';
  async function loginFrom(returnValue, actor) {
    const start = await req('/api/auth/discord?return=' + encodeURIComponent(returnValue), 'GET', null, actor);
    assert.equal(start.status, 302);
    const state = new URL(start.response.headers.get('Location')).searchParams.get('state');
    const realFetch = globalThis.fetch;
    globalThis.fetch = async url =>
      new Response(JSON.stringify(String(url).endsWith('/token') ? {access_token: 'mock'} : {id: PILOT, username: 'Pilote'}), {
        headers: {'Content-Type': 'application/json'}
      });
    try {
      const callback = await req('/api/auth/discord/callback?code=test&state=' + state, 'GET', null, actor);
      assert.match(callback.response.headers.getSetCookie().join('\n'), /__Host-em_return=; [^\n]*Max-Age=0/);
      return callback.response.headers.get('Location');
    } finally {
      globalThis.fetch = realFetch;
    }
  }
  assert.equal(await loginFrom('/lmu/#event=' + eventId, 'a'), ROOT + '/lmu/#event=' + eventId);
  assert.equal(await loginFrom('/iracing/', 'b'), ROOT + '/iracing/');
  assert.equal(await loginFrom('/lmu/#inscriptions', 'b2'), ROOT + '/lmu/#inscriptions');
  for (const [i, unsafe] of [
    '//evil.example/',
    'https://evil.example/',
    '/\\evil.example',
    '/lmu/?next=//evil',
    '/lmu/#event=<script>',
    'javascript:alert(1)'
  ].entries())
    assert.equal(await loginFrom(unsafe, 'c' + i), ROOT + '/', unsafe);
});
test('events can be flagged with a schedule still to confirm', async () => {
  const {req, login} = harness();
  await login(ADMIN, 'admin');
  assert.equal((await req('/api/events', 'POST', {...eventInput, schedulePending: true}, 'admin')).status, 201);
  let event = (await req('/api/events', 'GET', null, 'admin')).data.events[0];
  assert.equal(event.schedulePending, true);
  const departures = event.departures.map(({id, date, time}) => ({id, date, time}));
  assert.equal((await req('/api/events/' + event.id, 'PATCH', {...eventInput, departures, version: event.version}, 'admin')).status, 200);
  event = (await req('/api/events', 'GET', null, 'admin')).data.events[0];
  assert.equal(event.schedulePending, true, 'omitting the flag keeps it');
  assert.equal(
    (await req('/api/events/' + event.id, 'PATCH', {...eventInput, departures, schedulePending: false, version: event.version}, 'admin'))
      .status,
    200
  );
  assert.equal((await req('/api/events', 'GET', null, 'admin')).data.events[0].schedulePending, false);
});
test('schedule migration moves the "(horaires ...)" suffix out of event names', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE events(id TEXT PRIMARY KEY,name TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1)');
  db.exec(
    "INSERT INTO events(id,name) VALUES('a','6h FUJI (horaires non définies par LMU)'),('b','12h du Mans'),('c','8h BAHRAIN  (Horaires à venir)')"
  );
  db.exec(readFileSync(new URL('../migrations/0026_event_schedule_pending.sql', import.meta.url), 'utf8'));
  assert.deepEqual(
    db
      .prepare('SELECT id,name,schedule_pending p,version v FROM events ORDER BY id')
      .all()
      .map(r => ({...r})),
    [
      {id: 'a', name: '6h FUJI', p: 1, v: 2},
      {id: 'b', name: '12h du Mans', p: 0, v: 1},
      {id: 'c', name: '8h BAHRAIN', p: 1, v: 2}
    ]
  );
});
test('events can be listed by scope so the archive is only loaded on demand', async () => {
  const {req, login, DB} = harness();
  await login(ADMIN, 'admin');
  const upcoming = (await req('/api/events', 'POST', {...eventInput, name: 'Course à venir'}, 'admin')).data.id;
  const past = (await req('/api/events', 'POST', {...eventInput, name: 'Course passée'}, 'admin')).data.id;
  const row = DB.db.prepare('SELECT departures FROM events WHERE id=?').get(past);
  const departures = JSON.parse(row.departures).map((d, i) => ({...d, startsAt: Date.now() - (3 + i) * 86400000}));
  DB.db.prepare('UPDATE events SET departures=? WHERE id=?').run(JSON.stringify(departures), past);
  const ids = async scope =>
    (await req('/api/events' + (scope ? `?scope=${scope}` : ''), 'GET', null, 'admin')).data.events.map(e => e.id).sort();
  assert.deepEqual(await ids('upcoming'), [upcoming]);
  assert.deepEqual(await ids('archived'), [past]);
  assert.deepEqual(await ids(''), [upcoming, past].sort());
  assert.equal((await req('/api/events?scope=upcoming', 'GET', null, 'admin')).response.headers.get('X-Endurance-Scope'), 'upcoming');
});
test('the scheduled job purges expired rate-limit counters and sessions', async () => {
  const {DB, env} = harness();
  const past = Math.floor(Date.now() / 1000) - 60,
    future = past + 7200;
  DB.db.prepare('INSERT INTO rate_limits(key,count,expires_at) VALUES(?,?,?),(?,?,?)').run('old', 1, past, 'fresh', 1, future);
  const pending = [];
  const maintenanceMinute = new Date();
  maintenanceMinute.setUTCMinutes(7);
  await workerWithMigrations.scheduled({cron: '* * * * *', scheduledTime: maintenanceMinute.getTime()} as any, env, {
    waitUntil: promise => pending.push(promise)
  } as any);
  await Promise.all(pending);
  assert.deepEqual(
    DB.db
      .prepare('SELECT key FROM rate_limits ORDER BY key')
      .all()
      .map(row => row.key),
    ['fresh']
  );
});

const soloInput = {
  name: 'Sprint du jeudi',
  format: 'solo',
  access: 'open',
  rounds: [
    {circuit: 'spa', durationMinutes: 20, capacity: 2},
    {circuit: 'monza', durationMinutes: 20, capacity: 2}
  ],
  categories: ['Hypercar', 'GT3'],
  departures: [{date: '2090-10-15', time: '21:00'}]
};
test('solo race: places, waiting list, one entry per driver, no crews', async () => {
  const {req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  await login(OTHER, 'other');
  const created = await req('/api/events', 'POST', soloInput, 'admin');
  assert.equal(created.status, 201, JSON.stringify(created.data));
  let event = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === created.data.id);
  assert.equal(event.format, 'solo');
  assert.equal(event.capacity, null, 'places are set round by round');
  assert.equal(event.durationHours, 1);
  assert.equal(event.circuit, 'spa');
  assert.deepEqual(event.rounds, [
    {circuit: 'spa', durationMinutes: 20, categories: ['Hypercar', 'GT3'], capacity: 2},
    {circuit: 'monza', durationMinutes: 20, categories: ['Hypercar', 'GT3'], capacity: 2}
  ]);
  const path = `/api/events/${event.id}/departures/${event.departures[0].id}/registrations`;
  assert.equal(
    (
      await req(path, 'POST', {
        name: 'Invité',
        choices: [
          {category: 'GT3', carAny: true},
          {category: 'GT3', carAny: true}
        ]
      })
    ).status,
    401,
    'guests cannot enter a solo race'
  );
  assert.equal((await req(path, 'POST', {name: 'Admin', choices: [{category: '*'}, {category: '*'}]}, 'admin')).status, 201);
  const pilot = await req(
    path,
    'POST',
    {
      name: 'Pilote',
      choices: [
        {category: 'GT3', cars: ['Ferrari 296 LMGT3']},
        {category: 'GT3', carAny: true}
      ]
    },
    'pilot'
  );
  assert.equal(pilot.status, 201);
  assert.equal(
    (
      await req(
        path,
        'POST',
        {
          name: 'Autre',
          choices: [
            {category: 'Hypercar', carAny: true},
            {category: 'Hypercar', carAny: true}
          ]
        },
        'other'
      )
    ).status,
    201
  );
  assert.equal(
    (
      await req(
        path,
        'POST',
        {
          name: 'Pilote',
          choices: [
            {category: 'Hypercar', carAny: true},
            {category: 'Hypercar', carAny: true}
          ]
        },
        'pilot'
      )
    ).status,
    409,
    'one entry per driver'
  );
  event = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === created.data.id);
  const regs = event.departures[0].availability;
  assert.deepEqual(
    regs.map(r => r.roundWaitlist),
    [
      [null, null],
      [null, null],
      [1, 1]
    ]
  );
  assert.equal(regs[0].category, '*');
  assert.equal(regs[0].carAny, true);
  assert.equal(regs[0].status, 'whole');
  // The pilot withdraws: the first driver waiting gets the place.
  const mine = regs.find(r => r.id === pilot.data.id);
  assert.equal((await req('/api/registrations/' + mine.id, 'DELETE', {version: mine.version}, 'pilot')).status, 200);
  event = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === created.data.id);
  assert.deepEqual(
    event.departures[0].availability.map(r => r.roundWaitlist),
    [
      [null, null],
      [null, null]
    ]
  );
  const crew = await req(
    `/api/events/${event.id}/departures/${event.departures[0].id}/crews`,
    'POST',
    {name: 'Équipe', category: 'GT3'},
    'admin'
  );
  assert.equal(crew.status, 409, 'no crews in solo races');
  // Bad solo definitions are refused.
  for (const bad of [
    {...soloInput, rounds: []},
    {...soloInput, rounds: [{circuit: 'spa', durationMinutes: 40, capacity: 1}]},
    {...soloInput, rounds: [{circuit: 'spa', durationMinutes: 2}]},
    {...soloInput, departures: [...soloInput.departures, {date: '2090-10-16', time: '21:00'}]},
    {
      ...soloInput,
      rounds: [
        {circuit: 'spa', durationMinutes: 20},
        {circuit: 'iracing-spa', durationMinutes: 20}
      ]
    }
  ])
    assert.equal((await req('/api/events', 'POST', bad, 'admin')).status, 400);
});
test('events calendar: every simulator, typed circuit on AMS2 / ACE, no limit and one-click entry without category', async () => {
  const {req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  const input = {
    name: 'Bouboule',
    format: 'solo',
    sim: 'ams2',
    access: 'open',
    capacity: null,
    rounds: [
      {
        circuit: 'Interlagos',
        durationMinutes: 30,
        practice: 5,
        qualifying: 10,
        weather: 'sun',
        fuel: 1,
        tyres: 2,
        category: 'GT3',
        car: 'Porsche 911 GT3 R'
      },
      {circuit: 'Spa', durationMinutes: 25}
    ],
    categories: [],
    details: {type: 'Bouboule', password: 'tdz', note: 'Special event'},
    departures: [{date: '2090-10-15', time: '21:00'}]
  };
  const created = await req('/api/events', 'POST', input, 'admin');
  assert.equal(created.status, 201, JSON.stringify(created.data));
  // Shown on both simulator sites: the calendar is common to every simulator.
  for (const game of ['lmu', 'iracing']) {
    const event = (await req(`/api/events?game=${game}`, 'GET', null, 'admin')).data.events.find(e => e.id === created.data.id);
    assert.ok(event, game);
    assert.equal(event.sim, 'ams2');
    assert.deepEqual(event.details, {type: 'BOULOULES', note: 'Special event'});
    assert.deepEqual(event.rounds[0], {
      circuit: 'Interlagos',
      durationMinutes: 30,
      categories: [],
      practice: 5,
      qualifying: 10,
      fuel: 1,
      tyres: 2,
      weather: 'sun',
      category: 'GT3',
      car: 'Porsche 911 GT3 R'
    });
    assert.equal(event.durationMinutes, 70, 'practice, qualifying and races');
    assert.equal(event.capacity, null);
    assert.equal(event.circuit, 'Interlagos');
    assert.deepEqual(event.categories, []);
  }
  const event = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === created.data.id);
  const path = `/api/events/${event.id}/departures/${event.departures[0].id}/registrations`;
  const seen = async () =>
    (await req('/api/events', 'GET', null, 'pilot')).data.events.find(e => e.id === created.data.id).details.password;
  assert.equal(await seen(), undefined, 'the server password is for entered pilots only');
  assert.equal(event.details.password, undefined, 'an unregistered manager does not get the password in the race list');
  assert.equal((await req(`/api/events/${event.id}/edit-details`, 'GET', null, 'pilot')).status, 403);
  assert.equal((await req(`/api/events/${event.id}/edit-details`, 'GET', null, 'admin')).data.details.password, 'tdz');
  assert.equal((await req(path, 'POST', {name: 'Pilote', choices: []}, 'pilot')).status, 201);
  assert.equal(await seen(), 'tdz');
  const reg = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === created.data.id).departures[0]
    .availability[0];
  assert.equal(reg.category, '');
  assert.ok(!reg.waitlistPosition);
  // LMU keeps its catalog; categories must belong to the simulator; an older event follows its circuit.
  // The type OPEN or SAFE sets the access (until the real types come).
  const typed = await req('/api/events', 'POST', {...input, access: 'open', details: {type: 'SAFE'}}, 'admin');
  assert.equal(typed.status, 201);
  assert.equal((await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === typed.data.id).access, 'safe');
  for (const bad of [
    {...input, sim: 'lmu'},
    {...input, sim: 'xbox'},
    {...input, sim: 'ace', categories: ['GT3']},
    {...input, sim: 'iracing', rounds: [{circuit: 'Daytona', durationMinutes: 20, categories: ['GT3']}]},
    {...input, rounds: Array(5).fill({circuit: 'Spa', durationMinutes: 20})},
    {...input, details: {type: 'Inconnu'}},
    {...input, rounds: [{circuit: 'Spa', durationMinutes: 20, weather: 'snow'}]},
    {...input, rounds: [{circuit: 'Spa', durationMinutes: 20, fuel: 11}]}
  ])
    assert.equal((await req('/api/events', 'POST', bad, 'admin')).status, 400, JSON.stringify(bad));
  const training = await req('/api/events', 'POST', {...input, details: {type: 'TONDEUZ TRAINING'}}, 'admin');
  assert.equal(training.status, 201, JSON.stringify(training.data));
  assert.equal(
    (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === training.data.id).details.type,
    'TONDEUZ TRAINING'
  );
  // A training is one window: its first circuit, as long as the window (up to 24 h), without sessions, weather or places.
  const saved = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === training.data.id);
  assert.equal(saved.rounds.length, 1);
  assert.deepEqual(saved.rounds[0], {
    circuit: 'Interlagos',
    durationMinutes: 30,
    categories: [],
    category: 'GT3',
    car: 'Porsche 911 GT3 R'
  });
  const night = await req(
    '/api/events',
    'POST',
    {
      ...input,
      rounds: [{circuit: 'Spa', durationMinutes: 14 * 60}],
      details: {type: 'TONDEUZ TRAINING', streamTime: '22:00', streamEnd: '01:00'}
    },
    'admin'
  );
  assert.equal(night.status, 201, 'a 14 h training, a stream ending after midnight');
  // Stream times: an end needs a start and must follow it.
  for (const details of [{streamEnd: '22:00'}, {streamTime: '21:00', streamEnd: '20:00'}, {streamTime: '21:00', streamEnd: '21:00'}])
    assert.equal(
      (await req('/api/events', 'POST', {...input, details: {type: 'OPEN', ...details}}, 'admin')).status,
      400,
      JSON.stringify(details)
    );
  const iracing = await req(
    '/api/events',
    'POST',
    {...input, sim: 'iracing', rounds: [{circuit: 'Indianapolis', durationMinutes: 40, category: 'GT3', car: 'Ferrari 296 GT3'}]},
    'admin'
  );
  assert.equal(iracing.status, 201, 'iRacing circuits and categories are typed');
  const lmu = await req('/api/events', 'POST', {...soloInput, sim: undefined}, 'admin');
  assert.equal(lmu.status, 201);
  assert.equal((await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === lmu.data.id).sim, 'lmu');
  // EVENT TDZ: its name and its event types are fixed (offered in the creation form).
  const session = (await req('/api/session', 'GET', null, 'pilot')).data;
  assert.deepEqual(session.eventTypes, ['OPEN', 'SAFE', 'BOULOULES', 'TONDEUZ TRAINING']);
  assert.equal(session.soloLabel, 'EVENT TDZ');
});
test('a pilot says he will miss an event, and entering it withdraws the absence', async () => {
  const {DB, req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  const created = await req(
    '/api/events',
    'POST',
    {...soloInput, categories: [], rounds: [{circuit: soloInput.rounds?.[0]?.circuit || 'spa', durationMinutes: 30}]},
    'admin'
  );
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const find = async () => (await req('/api/events', 'GET', null, 'pilot')).data.events.find(e => e.id === created.data.id);
  assert.deepEqual((await find()).absences, []);
  assert.equal((await req(`/api/events/${created.data.id}/absence`, 'PUT', {}, 'pilot')).status, 200);
  assert.deepEqual(
    (await find()).absences.map(a => [a.mine]),
    [[true]]
  );
  assert.equal((await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === created.data.id).absences[0].mine, false);
  // Shown like the other pilots: his Discord photo and the colour of his role on this server.
  DB.db.prepare('UPDATE memberships SET discord_avatar=?,discord_role_color=? WHERE user_id=?').run('a'.repeat(32), '#e91e63', PILOT);
  const [absent] = (await find()).absences;
  assert.equal(absent.roleColor, '#e91e63');
  assert.match(absent.avatarUrl, new RegExp(`/avatars/${PILOT}/a{32}\\.png`));
  const event = await find(),
    path = `/api/events/${event.id}/departures/${event.departures[0].id}/registrations`;
  assert.equal((await req(path, 'POST', {name: 'Pilote', choices: []}, 'pilot')).status, 201);
  assert.deepEqual((await find()).absences, [], 'entering withdraws the absence');
  assert.equal((await req(`/api/events/${created.data.id}/absence`, 'PUT', {}, 'pilot')).status, 409, 'an entered pilot is not absent');
  assert.equal((await req(`/api/events/${created.data.id}/absence`, 'DELETE', null, 'pilot')).status, 200);
});
test('SAFE solo races are reserved to the Discord roles with "Courses SAFE"', async () => {
  const {req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  const created = await req('/api/events', 'POST', {...soloInput, access: 'safe'}, 'admin');
  const event = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === created.data.id);
  assert.equal(event.access, 'safe');
  const path = `/api/events/${event.id}/departures/${event.departures[0].id}/registrations`;
  assert.equal(
    (
      await req(
        path,
        'POST',
        {
          name: 'Pilote',
          choices: [
            {category: 'GT3', carAny: true},
            {category: 'GT3', carAny: true}
          ]
        },
        'pilot'
      )
    ).status,
    403
  );
  // The Safe role is given by the admins of the Discord server, never by the site.
  grant(PILOT, [SAFE_ROLE]);
  assert.ok((await req('/api/session', 'GET', null, 'pilot')).data.permissions.includes('solo_safe'));
  assert.equal(
    (
      await req(
        path,
        'POST',
        {
          name: 'Pilote',
          choices: [
            {category: 'GT3', carAny: true},
            {category: 'GT3', carAny: true}
          ]
        },
        'pilot'
      )
    ).status,
    201
  );
});
test('the most demanding community: newcomers race solo OPEN only; the SAFE role opens SAFE races and endurances', async () => {
  const {req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  const setRole = (role, permissions) =>
    lastDB.db
      .prepare('INSERT OR REPLACE INTO community_role_permissions(community_id,discord_role_id,permissions,updated_at) VALUES(?,?,?,0)')
      .run('e0a1c0de-0000-4000-8000-000000000001', role, JSON.stringify(permissions));
  setRole('900000000000000001', ['access', 'solo_open']);
  setRole(SAFE_ROLE, ['solo_safe', 'endurance']);
  const pathOf = async input => {
    const id = (await req('/api/events', 'POST', input, 'admin')).data.id;
    const event = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === id);
    return '/api/events/' + id + '/departures/' + event.departures[0].id + '/registrations';
  };
  const open = await pathOf(soloInput),
    safe = await pathOf({...soloInput, access: 'safe'}),
    endurance = await pathOf(eventInput);
  const solo = {
      name: 'Pilote',
      choices: [
        {category: 'GT3', carAny: true},
        {category: 'GT3', carAny: true}
      ]
    },
    crewEntry = {name: 'Pilote', category: 'Hypercar', cars: [], carAny: true, status: 'whole'};
  assert.equal((await req(open, 'POST', solo, 'pilot')).status, 201, 'newcomer: solo OPEN');
  assert.equal((await req(safe, 'POST', solo, 'pilot')).status, 403, 'newcomer: no SAFE race');
  assert.equal((await req(endurance, 'POST', crewEntry, 'pilot')).status, 403, 'newcomer: no endurance');
  grant(PILOT, [SAFE_ROLE]);
  assert.equal((await req(safe, 'POST', solo, 'pilot')).status, 201, 'SAFE: SAFE races');
  const entered = await req(endurance, 'POST', crewEntry, 'pilot');
  assert.notEqual(entered.status, 403, 'SAFE: endurances ' + JSON.stringify(entered.data));
});
test('EVENT SOLO (every community but the TDZ): no type, no SAFE, open to the Endurances permission', async () => {
  const {req, login, env, DB} = harness();
  DB.db.exec("UPDATE communities SET slug='commu-dev'");
  env.COMMUNITY = 'commu-dev';
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  const setRole = (role, permissions) =>
    DB.db
      .prepare('INSERT OR REPLACE INTO community_role_permissions(community_id,discord_role_id,permissions,updated_at) VALUES(?,?,?,0)')
      .run('e0a1c0de-0000-4000-8000-000000000001', role, JSON.stringify(permissions));
  const session = (await req('/api/session', 'GET', null, 'pilot')).data;
  assert.equal(session.soloLabel, 'EVENT SOLO');
  assert.equal(session.eventTdz, false);
  assert.deepEqual(session.eventTypes, []);
  const created = await req('/api/events', 'POST', {...soloInput, access: 'safe', details: {type: 'SAFE', note: 'Sprint'}}, 'admin');
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const event = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === created.data.id);
  assert.equal(event.access, 'open', 'no SAFE access');
  assert.equal(event.details.type, undefined, 'no type');
  assert.equal(event.details.note, 'Sprint');
  const path = `/api/events/${event.id}/departures/${event.departures[0].id}/registrations`,
    solo = {
      name: 'Pilote',
      choices: [
        {category: 'GT3', carAny: true},
        {category: 'GT3', carAny: true}
      ]
    };
  setRole('900000000000000001', ['access', 'solo_open']);
  assert.equal((await req(path, 'POST', solo, 'pilot')).status, 403, 'the OPEN permission is EVENT TDZ only');
  setRole('900000000000000001', ['access', 'endurance']);
  assert.equal((await req(path, 'POST', solo, 'pilot')).status, 201, 'Endurances is enough');
});
test('EVENT TDZ season: the organisers choose its first month and length, members read it (Nathan 2026-11-07)', async () => {
  const {req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  const before = (await req('/api/session', 'GET', null, 'pilot')).data.tdzSeason;
  assert.equal(before.version, 0);
  assert.equal(before.months, 3);
  assert.match(before.start, /^\d{4}-(01|04|07|10)$/);
  assert.equal((await req('/api/community/season', 'PUT', {start: '2026-09', months: 4, version: 0}, 'pilot')).status, 403);
  assert.equal((await req('/api/community/season', 'PUT', {start: '2026-09', months: 13, version: 0}, 'admin')).status, 400);
  const saved = await req('/api/community/season', 'PUT', {start: '2026-09', months: 4, version: 0}, 'admin');
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.deepEqual(saved.data, {start: '2026-09', months: 4, version: 1});
  assert.equal(
    (await req('/api/community/season', 'PUT', {start: '2026-10', months: 2, version: 0}, 'admin')).status,
    409,
    'a change made meanwhile is not overwritten'
  );
  assert.deepEqual((await req('/api/session', 'GET', null, 'pilot')).data.tdzSeason, {start: '2026-09', months: 4, version: 1});
});
test('solo race with two rounds: categories per round, one choice per round', async () => {
  const {req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  const input = {
    ...soloInput,
    capacity: 10,
    rounds: [
      {circuit: 'spa', durationMinutes: 20, categories: ['GT3']},
      {circuit: 'monza', durationMinutes: 20, categories: ['Hypercar', 'LMP2 ELMS']}
    ],
    categories: []
  };
  const created = await req('/api/events', 'POST', input, 'admin');
  assert.equal(created.status, 201, JSON.stringify(created.data));
  let event = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === created.data.id);
  assert.deepEqual(
    event.rounds.map(r => r.categories),
    [['GT3'], ['Hypercar', 'LMP2 ELMS']]
  );
  assert.deepEqual(event.categories.sort(), ['GT3', 'Hypercar', 'LMP2 ELMS']);
  const path = `/api/events/${event.id}/departures/${event.departures[0].id}/registrations`;
  assert.equal(
    (
      await req(
        path,
        'POST',
        {
          name: 'Pilote',
          choices: [
            {category: 'Hypercar', carAny: true},
            {category: 'Hypercar', carAny: true}
          ]
        },
        'pilot'
      )
    ).status,
    400,
    'round 1 is GT3 only'
  );
  assert.equal(
    (await req(path, 'POST', {name: 'Pilote', choices: [{category: 'GT3', carAny: true}]}, 'pilot')).status,
    400,
    'one choice per round'
  );
  const ok = await req(path, 'POST', {name: 'Pilote', choices: [{category: 'GT3', cars: ['Ferrari 296 LMGT3']}, {category: '*'}]}, 'pilot');
  assert.equal(ok.status, 201, JSON.stringify(ok.data));
  event = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === created.data.id);
  const reg = event.departures[0].availability[0];
  assert.equal(reg.category, 'GT3');
  assert.deepEqual(reg.roundChoices, [
    {category: 'GT3', cars: [], carAny: true},
    {category: '*', cars: [], carAny: true}
  ]);
  const edited = await req(
    '/api/registrations/' + reg.id,
    'PATCH',
    {
      name: 'Pilote',
      version: reg.version,
      choices: [
        {category: 'GT3', carAny: true},
        {category: 'LMP2 ELMS', carAny: true}
      ]
    },
    'pilot'
  );
  assert.equal(edited.status, 200, JSON.stringify(edited.data));
  event = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === created.data.id);
  assert.equal(event.departures[0].availability[0].roundChoices[1].category, 'LMP2 ELMS');
});

test('LMU random circuit: the category is random too, nothing to choose for that round', async () => {
  const {req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  const input = {
    ...soloInput,
    capacity: 10,
    rounds: [
      {circuit: 'spa', durationMinutes: 20, categories: ['GT3']},
      {circuit: 'random', durationMinutes: 20, categories: ['Hypercar']}
    ],
    categories: []
  };
  const created = await req('/api/events', 'POST', input, 'admin');
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const event = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === created.data.id);
  assert.deepEqual(event.rounds[1].categories, []);
  assert.equal(event.rounds[1].randomCategory, true);
  const path = `/api/events/${event.id}/departures/${event.departures[0].id}/registrations`;
  assert.equal(
    (
      await req(
        path,
        'POST',
        {
          name: 'Pilote',
          choices: [
            {category: 'GT3', carAny: true},
            {category: 'Hypercar', carAny: true}
          ]
        },
        'pilot'
      )
    ).status,
    400
  );
  const ok = await req(path, 'POST', {name: 'Pilote', choices: [{category: 'GT3', carAny: true}, {category: '*'}]}, 'pilot');
  assert.equal(ok.status, 201, JSON.stringify(ok.data));
});

test('multi-round event: a pilot may leave a round out, not all of them', async () => {
  const {req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  const input = {
    ...soloInput,
    capacity: 10,
    rounds: [
      {circuit: 'spa', durationMinutes: 20, categories: ['GT3']},
      {circuit: 'random', durationMinutes: 20, categories: []}
    ],
    categories: []
  };
  const created = await req('/api/events', 'POST', input, 'admin');
  assert.equal(created.status, 201, JSON.stringify(created.data));
  let event = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === created.data.id);
  const path = `/api/events/${event.id}/departures/${event.departures[0].id}/registrations`;
  const partial = await req(path, 'POST', {name: 'Pilote', choices: [{skip: true}, {category: '*'}]}, 'pilot');
  assert.equal(partial.status, 201, JSON.stringify(partial.data));
  const saved = async () => {
    event = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === created.data.id);
    return event.departures[0].availability[0];
  };
  let mine = await saved();
  assert.deepEqual(
    mine.roundChoices.map(choice => [choice.category, choice.skip]),
    [
      [undefined, true],
      ['*', undefined]
    ]
  );
  const edit = choices => req(`/api/registrations/${mine.id}`, 'PATCH', {name: 'Pilote', choices, version: mine.version}, 'pilot');
  const none = await edit([{skip: true}, {skip: true}]);
  assert.equal(none.status, 400);
  assert.match(none.data.error, /au moins une manche/);
  const whole = await edit([{category: 'GT3'}, {category: '*'}]);
  assert.equal(whole.status, 200, JSON.stringify(whole.data));
  mine = await saved();
  assert.deepEqual(
    mine.roundChoices.map(choice => [choice.category, choice.skip]),
    [
      ['GT3', undefined],
      ['*', undefined]
    ]
  );
});

test('multi-round event: each round has its own places and waiting list', async () => {
  const {req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  const input = {
    ...soloInput,
    capacity: null,
    rounds: [
      {circuit: 'spa', durationMinutes: 20, categories: [], capacity: 2},
      {circuit: 'monza', durationMinutes: 20, categories: []}
    ],
    categories: []
  };
  const created = await req('/api/events', 'POST', input, 'admin');
  assert.equal(created.status, 201, JSON.stringify(created.data));
  assert.equal((await req('/api/events', 'POST', {...input, rounds: [{...input.rounds[0], capacity: 1}]}, 'admin')).status, 400);
  let event = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === created.data.id);
  assert.equal(event.rounds[0].capacity, 2);
  const path = `/api/events/${event.id}/departures/${event.departures[0].id}/registrations`;
  for (const name of ['Un', 'Deux', 'Trois'])
    assert.equal(
      (await req(path, 'POST', {name, forOther: true, manual: true, choices: [{category: '*'}, {category: '*'}]}, 'admin')).status,
      201
    );
  event = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === created.data.id);
  assert.deepEqual(
    event.departures[0].availability.map(reg => reg.roundWaitlist),
    [
      [null, null],
      [null, null],
      [1, null]
    ]
  );
});

test('official iRacing endurances are imported once, by the daily task or by an admin', async t => {
  const {req, login, DB} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  DB.db.exec(readFileSync(new URL('../migrations/0043_notifications.sql', import.meta.url), 'utf8'));
  // The community shows the official iRacing calendar (module): the races are common to every community.
  DB.db.exec(`UPDATE communities SET modules=json_set(modules,'$.iracingImport',json('true'))`);
  const realFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = realFetch;
  });
  // Far-future dates: every week of the test season is still to come.
  const future = JSON.parse(JSON.stringify(SEASON).replaceAll('2026-', '2099-'));
  globalThis.fetch = async url => new Response(JSON.stringify(String(url).endsWith('manifest.json') ? {current: '2099S4'} : future));
  assert.equal((await req('/api/admin/iracing-import', 'POST', {}, 'pilot')).status, 403);
  const first = await req('/api/admin/iracing-import', 'POST', {}, 'admin');
  assert.equal(first.status, 200);
  assert.ok(first.data.created >= 4);
  assert.equal(typeof first.data.completed, 'number');
  const events = (await req('/api/races?game=iracing', 'GET', null, 'admin')).data.events;
  assert.equal(events.length, DB.db.prepare("SELECT COUNT(*) n FROM events WHERE format='endurance'").get().n);
  const imsa = events.find(event => event.name === 'IMSA Endurance Series' && event.circuit === 'iracing-long-beach');
  assert.equal(imsa.departures.length, 4);
  assert.equal(imsa.durationMinutes, 160);
  assert.ok(events.some(event => event.schedulePending && event.eventType === 'special'));
  // The schedule source is down: a clear error, nothing changed.
  const saved = globalThis.fetch;
  globalThis.fetch = async () => new Response('down', {status: 503});
  assert.equal((await req('/api/admin/iracing-import', 'POST', {}, 'admin')).status, 502);
  globalThis.fetch = saved;
  // Run again: nothing new. Delete a race: it is not created again.
  assert.equal((await req('/api/admin/iracing-import', 'POST', {}, 'admin')).data.created, 0);
  assert.equal((await req('/api/events/' + imsa.id, 'DELETE', {version: imsa.version}, 'admin')).status, 200);
  assert.equal((await req('/api/admin/iracing-import', 'POST', {}, 'admin')).data.created, 0);
  // The import account never shows up among the pilots or the members.
  assert.ok(!(await req('/api/members', 'GET', null, 'admin')).data.members.some(member => member.id === 'system:iracing'));
  assert.ok(!(await req('/api/participants', 'GET', null, 'pilot')).data.participants.some(member => member.id === 'system:iracing'));
  assert.ok(DB.db.prepare('SELECT COUNT(*) n FROM iracing_imports').get().n >= 4);
  // The article of the race week gives the special event its time slots (Indianapolis: 2099-10-16 → 18).
  const article = {
    date: '2099-10-12T09:00:00',
    title: {rendered: 'THIS WEEK: iRacing 8 Hours of Indianapolis | Special Event'},
    content: {rendered: '<p>Timeslot #1: Friday at 22:00 GMT</p><p>Timeslot #2: Saturday at 12:00 GMT</p>'}
  };
  globalThis.fetch = async url =>
    new Response(
      JSON.stringify(String(url).includes('wp-json') ? [article] : String(url).endsWith('manifest.json') ? {current: '2099S4'} : future)
    );
  let indy = (await req('/api/races?game=iracing', 'GET', null, 'admin')).data.events.find(
    event => event.name === '8 Hours of Indianapolis'
  );
  assert.equal(indy.schedulePending, true);
  // Time not known yet: one common "Horaire à définir" start, where pilots enter and form crews.
  assert.equal(indy.departures.length, 1);
  assert.equal(indy.departures[0].tbd, true);
  const pool = indy.departures[0];
  const leo = await req(
    `/api/events/${indy.id}/departures/${pool.id}/registrations`,
    'POST',
    {name: 'Leo', category: 'GT3', status: 'whole'},
    'pilot'
  );
  // Leo waits in two categories: both follow him to the start he picks.
  DB.db.prepare('UPDATE events SET categories=\'["GT3","GTP"]\' WHERE id=?').run(indy.id);
  const leoToo = await req(
    `/api/events/${indy.id}/departures/${pool.id}/registrations`,
    'POST',
    {name: 'Leo', category: 'GTP', status: 'whole'},
    'pilot'
  );
  assert.equal(leoToo.status, 201);
  const max = await req(
    `/api/events/${indy.id}/departures/${pool.id}/registrations`,
    'POST',
    {name: 'Max', category: 'GT3', status: 'whole'},
    'admin'
  );
  const crew = await req(`/api/events/${indy.id}/departures/${pool.id}/crews`, 'POST', {name: 'Team', category: 'GT3'}, 'admin');
  assert.equal(
    (await req('/api/crews/' + crew.data.id + '/members', 'POST', {registrationId: max.data.id, version: 1}, 'admin')).status,
    200
  );
  // The official slots arrive: the common start stays (closing with the first slot), the slots are added.
  await req('/api/admin/iracing-import', 'POST', {}, 'admin');
  indy = (await req('/api/races?game=iracing', 'GET', null, 'admin')).data.events.find(event => event.name === '8 Hours of Indianapolis');
  assert.equal(indy.schedulePending, false);
  assert.deepEqual(
    indy.departures.map(d => `${d.date} ${d.time}${d.tbd ? ' tbd' : ''}`),
    ['2099-10-17 00:00 tbd', '2099-10-17 00:00', '2099-10-17 14:00'],
    'Friday 22:00 GMT is Saturday midnight in Paris'
  );
  const [common, slotA, slotB] = indy.departures;
  assert.equal(common.id, pool.id);
  assert.equal(common.availability.length, 3);
  assert.ok(
    DB.db.prepare("SELECT count(*) n FROM notifications WHERE event_id=? AND kind='choose_departure'").get(indy.id).n >= 1,
    'automatic publication notifies waiting pilots'
  );
  // The crew picks its start and moves there with its pilots; a pilot without crew picks theirs.
  const team = common.crews[0];
  assert.equal(
    (await req('/api/crews/' + team.id, 'PATCH', {departureId: common.id, version: team.version}, 'admin')).status,
    400,
    'not the common start'
  );
  assert.equal((await req('/api/crews/' + team.id, 'PATCH', {departureId: slotB.id, version: team.version}, 'admin')).status, 200);
  const leoReg = common.availability.find(reg => reg.id === leo.data.id);
  assert.equal(
    (await req('/api/registrations/' + leoReg.id + '/departure', 'PATCH', {departureId: slotA.id, version: leoReg.version}, 'pilot'))
      .status,
    200
  );
  indy = (await req('/api/races?game=iracing', 'GET', null, 'admin')).data.events.find(event => event.name === '8 Hours of Indianapolis');
  const [after, slot1, slot2] = indy.departures;
  assert.equal(after.availability.length, 0);
  assert.equal(after.crews.length, 0);
  assert.deepEqual(slot1.availability.map(reg => reg.id).sort(), [leo.data.id, leoToo.data.id].sort());
  assert.deepEqual(
    slot2.availability.map(reg => reg.id),
    [max.data.id]
  );
  assert.equal(slot2.crews[0].registrationIds[0], max.data.id);
  // A start that already has its time cannot be left this way.
  const leoAfter = slot1.availability[0];
  assert.equal(
    (await req('/api/registrations/' + leoAfter.id + '/departure', 'PATCH', {departureId: slotB.id, version: leoAfter.version}, 'pilot'))
      .status,
    409
  );
});

test('a driver can race an endurance alone; organizers set whether a driver change is required', async () => {
  const {req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  await req(
    '/api/events',
    'POST',
    {...eventInput, circuit: 'iracing-spa', categories: ['GT3'], durationMinutes: 180, driverChangeRequired: true},
    'admin'
  );
  let event = (await req('/api/events?game=iracing', 'GET', null, 'admin')).data.events[0];
  assert.equal(event.driverChangeRequired, true);
  const base = `/api/events/${event.id}/departures/${event.departures[0].id}`;
  const reg = await req(
    base + '/registrations',
    'POST',
    {name: 'Leo', category: 'GT3', status: 'h1', soloDriver: true, preferredPilot: 'Max', comment: 'Je roule de nuit'},
    'pilot'
  );
  assert.equal(reg.status, 201);
  event = (await req('/api/events?game=iracing', 'GET', null, 'admin')).data.events[0];
  const saved = event.departures[0].availability[0];
  assert.equal(saved.soloDriver, true);
  assert.equal(saved.status, 'whole', 'alone means the whole race');
  assert.equal(saved.preferredPilot, '', 'alone: no team-mate wished');
  assert.equal(saved.comment, 'Je roule de nuit');
  // Back to a team: the flag is cleared.
  assert.equal(
    (
      await req(
        '/api/registrations/' + reg.data.id,
        'PATCH',
        {name: 'Leo', category: 'GT3', status: 'h1', soloDriver: false, version: saved.version},
        'pilot'
      )
    ).status,
    200
  );
  event = (await req('/api/events?game=iracing', 'GET', null, 'admin')).data.events[0];
  assert.equal(event.departures[0].availability[0].soloDriver, false);
  // Several wished team-mates (a 24 h): beyond a Discord name, within a sane limit.
  let current = event.departures[0].availability[0];
  const three = 'Alexandre Dupont, Maximilien Martin, Jean-Christophe Lefèvre';
  assert.equal(
    (
      await req(
        '/api/registrations/' + reg.data.id,
        'PATCH',
        {name: 'Leo', category: 'GT3', status: 'h1', preferredPilot: three, version: current.version},
        'pilot'
      )
    ).status,
    200
  );
  event = (await req('/api/events?game=iracing', 'GET', null, 'admin')).data.events[0];
  current = event.departures[0].availability[0];
  assert.equal(current.preferredPilot, three);
  assert.equal(current.comment, '', 'comment cleared when left empty');
  assert.equal(
    (
      await req(
        '/api/registrations/' + reg.data.id,
        'PATCH',
        {name: 'Leo', category: 'GT3', status: 'h1', preferredPilot: 'x'.repeat(101), version: current.version},
        'pilot'
      )
    ).status,
    400
  );
  assert.equal(
    (
      await req(
        '/api/registrations/' + reg.data.id,
        'PATCH',
        {name: 'Leo', category: 'GT3', status: 'h1', comment: 'x'.repeat(201), version: current.version},
        'pilot'
      )
    ).status,
    400
  );
  assert.equal(
    (
      await req(
        '/api/registrations/' + reg.data.id,
        'PATCH',
        {name: 'Leo', category: 'GT3', status: 'h1', preferredPilot: '', version: current.version},
        'pilot'
      )
    ).status,
    200
  );
  event = (await req('/api/events?game=iracing', 'GET', null, 'admin')).data.events[0];
  assert.equal(event.departures[0].availability[0].preferredPilot, '', 'removing the last wished team-mate persists after reloading');
  // Editing the race without the field keeps the organizer's choice.
  const {driverChangeRequired, ...rest} = event;
  assert.equal((await req('/api/events/' + event.id, 'PATCH', rest, 'admin')).status, 200);
  assert.equal((await req('/api/events?game=iracing', 'GET', null, 'admin')).data.events[0].driverChangeRequired, true);
});

test('solo races stay off in a community without the solo races module', async () => {
  const {req, login, env, DB} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  const solo = soloInput;
  const soloRace = await req('/api/events', 'POST', solo, 'admin');
  assert.equal(soloRace.status, 201, 'on: allowed');
  const soloDeparture = (await req('/api/events', 'GET', null, 'admin')).data.events.find(event => event.id === soloRace.data.id)
    .departures[0].id;
  DB.db.exec(`UPDATE communities SET modules=json_set(modules,'$.soloRaces',json('false'))`);
  assert.equal((await req('/api/session', 'GET', null, 'pilot')).data.soloRaces, false);
  assert.equal((await req('/api/events', 'POST', solo, 'admin')).status, 400);
  assert.equal((await req('/api/events', 'GET', null, 'admin')).data.events.length, 0, 'existing solo races are hidden');
  assert.equal(DB.db.prepare("SELECT COUNT(*) n FROM events WHERE format='solo'").get().n, 1, 'but kept');
  assert.equal((await req('/api/members/' + PILOT, 'PATCH', {safe: true}, 'admin')).status, 410, 'roles are managed on Discord');
  assert.equal(
    (
      await req(
        `/api/events/${soloRace.data.id}/departures/${soloDeparture}/registrations`,
        'POST',
        {name: 'Leo', choices: [{category: 'Hypercar', cars: [], carAny: true}]},
        'pilot'
      )
    ).status,
    404,
    'not reachable by its id'
  );
  assert.equal((await req('/api/events', 'POST', eventInput, 'admin')).status, 201, 'endurances unchanged');
});

test('"Horaires à confirmer": a common start "à définir", real times added later, then each crew picks its start', async () => {
  const {req, login, DB} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  const base = {name: '6h FUJI', circuit: 'fuji', categories: ['Hypercar'], durationMinutes: 360, schedulePending: true};
  // Creation: only the day.
  assert.equal(
    (
      await req(
        '/api/events',
        'POST',
        {
          ...base,
          departures: [
            {date: '2090-10-04', time: '20:00', tbd: true},
            {date: '2090-10-05', time: '20:00', tbd: true}
          ]
        },
        'admin'
      )
    ).status,
    400,
    'one common start only'
  );
  const created = await req('/api/events', 'POST', {...base, departures: [{date: '2090-10-04', time: '20:00', tbd: true}]}, 'admin');
  assert.equal(created.status, 201);
  let event = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === created.data.id);
  assert.equal(event.departures.length, 1);
  assert.equal(event.departures[0].tbd, true);
  // Nobody entered: adding the real times replaces the common start.
  const edit = (e, deps) =>
    req('/api/events/' + e.id, 'PATCH', {...base, schedulePending: false, version: e.version, departures: deps}, 'admin');
  assert.equal(
    (
      await edit(event, [
        {id: event.departures[0].id, date: '2090-10-04', time: '20:00', tbd: true},
        {date: '2090-10-04', time: '14:00'},
        {date: '2090-10-05', time: '10:00'}
      ])
    ).status,
    200
  );
  event = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === created.data.id);
  assert.deepEqual(
    event.departures.map(d => `${d.date} ${d.time}${d.tbd ? ' tbd' : ''}`),
    ['2090-10-04 14:00', '2090-10-05 10:00']
  );
  // With entries: the common start stays, closing with the first real start, and crews pick theirs.
  const second = await req(
    '/api/events',
    'POST',
    {...base, name: '4h PORTIMAO', circuit: 'portimao', departures: [{date: '2090-10-16', time: '20:00', tbd: true}]},
    'admin'
  );
  event = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === second.data.id);
  const pool = event.departures[0];
  const reg = await req(
    `/api/events/${event.id}/departures/${pool.id}/registrations`,
    'POST',
    {name: 'Leo', category: 'Hypercar', status: 'whole'},
    'pilot'
  );
  assert.equal(reg.status, 201);
  assert.equal(
    (
      await edit(event, [
        {id: pool.id, date: pool.date, time: pool.time, tbd: true},
        {date: '2090-10-17', time: '09:00'},
        {date: '2090-10-17', time: '14:00'}
      ])
    ).status,
    200
  );
  event = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === second.data.id);
  assert.deepEqual(
    event.departures.map(d => `${d.date} ${d.time}${d.tbd ? ' tbd' : ''}`),
    ['2090-10-17 09:00 tbd', '2090-10-17 09:00', '2090-10-17 14:00']
  );
  // Even when the organiser removes the provisional row from the edit form, pending entries remain.
  assert.equal(
    (
      await edit(event, [
        {id: event.departures[1].id, date: '2090-10-17', time: '09:00'},
        {id: event.departures[2].id, date: '2090-10-17', time: '14:00'}
      ])
    ).status,
    200
  );
  event = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === second.data.id);
  assert.equal(event.departures.find(d => d.id === pool.id)?.availability.length, 1);
  const leo = event.departures[0].availability[0];
  assert.equal(
    (
      await req(
        '/api/registrations/' + leo.id + '/departure',
        'PATCH',
        {departureId: event.departures[2].id, version: leo.version},
        'pilot'
      )
    ).status,
    200
  );
  // Confirming a real start must not silently assign a provisional entry to that start.
  const fourth = await req(
    '/api/events',
    'POST',
    {...base, name: '6h SPA', circuit: 'spa', departures: [{date: '2090-12-04', time: '20:00', tbd: true}]},
    'admin'
  );
  event = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === fourth.data.id);
  const spaPool = event.departures[0];
  await req(
    `/api/events/${event.id}/departures/${spaPool.id}/registrations`,
    'POST',
    {name: 'Leo', category: 'Hypercar', status: 'whole'},
    'pilot'
  );
  event = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === fourth.data.id);
  assert.equal((await edit(event, [{id: spaPool.id, date: '2090-12-04', time: '20:00', tbd: false}])).status, 200);
  event = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === fourth.data.id);
  assert.equal(event.departures.length, 2);
  assert.equal(event.departures[0].tbd, true);
  assert.equal(event.departures[0].id, spaPool.id);
  assert.equal(event.departures[0].availability.length, 1);
  assert.notEqual(event.departures[1].id, spaPool.id);
  const spaEntry = event.departures[0].availability[0];
  assert.equal(
    (
      await req(
        '/api/registrations/' + spaEntry.id + '/departure',
        'PATCH',
        {departureId: event.departures[1].id, version: spaEntry.version},
        'pilot'
      )
    ).status,
    200
  );
  // Upcoming LMU races "à confirmer" without entries become a single common start (migration 0033).
  const third = await req(
    '/api/events',
    'POST',
    {
      ...base,
      name: '8h BAHRAIN',
      circuit: 'bahrain',
      departures: [
        {date: '2090-11-13', time: '00:00'},
        {date: '2090-11-14', time: '00:00'}
      ]
    },
    'admin'
  );
  DB.db.exec(readFileSync(new URL('../migrations/0033_lmu_pending_common_start.sql', import.meta.url), 'utf8'));
  event = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === third.data.id);
  assert.deepEqual(
    event.departures.map(d => `${d.date} ${d.time}${d.tbd ? ' tbd' : ''}`),
    ['2090-11-13 00:00 tbd']
  );
  assert.equal(
    (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === second.data.id).departures.length,
    3,
    'races with entries are left as they are'
  );
});
test('a pilot linked to Discord always shows his Discord name, never another member’s', async () => {
  const {req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  assert.equal((await req('/api/events', 'POST', eventInput, 'admin')).status, 201);
  const event = (await req('/api/events', 'GET', null, 'admin')).data.events[0],
    dep = event.departures[0];
  const path = `/api/events/${event.id}/departures/${dep.id}/registrations`;
  // Own entry with another member's name typed in: the Discord name is kept.
  const reg = await req(path, 'POST', {name: 'Pilote ' + ADMIN, category: 'Hypercar', status: 'whole'}, 'pilot');
  assert.equal(reg.status, 201);
  const shown = async () =>
    (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures[0].availability.find(item => item.id === reg.data.id);
  assert.equal((await shown()).name, 'Pilote ' + PILOT);
  // Nor through an edit of the entry.
  assert.equal(
    (
      await req(
        '/api/registrations/' + reg.data.id,
        'PATCH',
        {name: 'Pilote ' + ADMIN, category: 'Hypercar', status: 'whole', version: (await shown()).version},
        'pilot'
      )
    ).status,
    200
  );
  assert.equal((await shown()).name, 'Pilote ' + PILOT);
});

test('a stream is announced and listed, nobody enters it', async () => {
  const {req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  const created = await req(
    '/api/events',
    'POST',
    {
      name: 'LES 6H DE SPA',
      format: 'solo',
      sim: 'stream',
      access: 'open',
      rounds: [{circuit: '', durationMinutes: 60, categories: []}],
      categories: [],
      details: {streamTime: '19:45', raceSim: 'lmu', raceTime: '20:00'},
      departures: [{date: '2090-10-15', time: '19:45'}]
    },
    'admin'
  );
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const event = (await req('/api/events', 'GET', null, 'pilot')).data.events.find(e => e.id === created.data.id);
  assert.equal(event.sim, 'stream');
  assert.equal(event.departures[0].time, '19:45');
  assert.equal(
    (
      await req(
        `/api/events/${event.id}/departures/${event.departures[0].id}/registrations`,
        'POST',
        {name: 'Pilote', choices: []},
        'pilot'
      )
    ).status,
    409
  );
  assert.equal((await req(`/api/events/${event.id}/absence`, 'PUT', null, 'pilot')).status, 409);
});

test('a streamed Daily is a case pilots enter to race with the streamer', async () => {
  const {req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  const input = {
    name: 'DAILY SILVER',
    format: 'solo',
    sim: 'stream',
    access: 'open',
    rounds: [{circuit: '', durationMinutes: 60, categories: []}],
    categories: [],
    details: {
      streamTime: '20:00',
      streamEnd: '22:00',
      isRace: false,
      activity: 'Le Mans Ultimate',
      join: {kind: 'daily', label: 'Daily Silver', circuit: 'Spa', category: 'GT3'}
    },
    departures: [{date: '2090-10-15', time: '20:00'}]
  };
  assert.equal(
    (await req('/api/events', 'POST', {...input, details: {...input.details, join: {kind: 'endurance', label: 'x'}}}, 'admin')).status,
    400
  );
  const created = await req('/api/events', 'POST', input, 'admin');
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const event = (await req('/api/events', 'GET', null, 'pilot')).data.events.find(e => e.id === created.data.id);
  assert.deepEqual(event.details.join, {kind: 'daily', label: 'Daily Silver', circuit: 'Spa', category: 'GT3'});
  // « Absent » as on every event; entering it takes the absence away.
  const listed = async () => (await req('/api/events', 'GET', null, 'pilot')).data.events.find(e => e.id === event.id);
  const absence = await req(`/api/events/${event.id}/absence`, 'PUT', {}, 'pilot');
  assert.equal(absence.status, 200, JSON.stringify(absence.data));
  assert.equal((await listed()).absences.length, 1);
  const entry = await req(
    `/api/events/${event.id}/departures/${event.departures[0].id}/registrations`,
    'POST',
    {name: 'Pilote', choices: []},
    'pilot'
  );
  assert.equal(entry.status, 201, JSON.stringify(entry.data));
  assert.equal((await listed()).absences.length, 0);
  // A championship round keeps the start he takes, without looking for an endurance crew.
  const round = await req(
    '/api/events',
    'POST',
    {
      ...input,
      name: 'GOLDEN HOUR',
      details: {
        ...input.details,
        isRace: true,
        raceTime: '20:30',
        join: {kind: 'championship', label: 'Golden Hour · Manche 2', rank: 'gold'}
      }
    },
    'admin'
  );
  assert.equal(round.status, 201, JSON.stringify(round.data));
  const saved = (await req('/api/events', 'GET', null, 'pilot')).data.events.find(e => e.id === round.data.id);
  assert.equal(saved.details.raceTime, '20:30');
  assert.equal(saved.details.raceSim, undefined);
  assert.equal(saved.departures[0].time, '20:00');
});

test('stream identity, free content and logo persist; unauthorized members cannot edit', async () => {
  const {req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  const logo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
  const input = {
    name: 'La soirée libre',
    format: 'solo',
    sim: 'stream',
    details: {
      streamerName: 'Mon pseudo',
      activity: 'Assetto Corsa EVO',
      description: 'Une soirée découverte.\nOn roule ensemble.',
      logoUrl: logo,
      isRace: false,
      streamTime: '19:00',
      streamUrl: 'https://twitch.tv/pilote'
    },
    departures: [{date: '2090-10-15', time: '19:00'}]
  };
  const created = await req('/api/events', 'POST', input, 'admin');
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const listed = async () => (await req('/api/events', 'GET', null, 'admin')).data.events.find(event => event.id === created.data.id);
  const saved = await listed();
  assert.deepEqual(saved.details, input.details);
  assert.equal((await req(`/api/events/${saved.id}`, 'PATCH', {...input, version: saved.version}, 'pilot')).status, 403);
  const update = {
    ...input,
    departures: saved.departures,
    version: saved.version,
    details: {...input.details, activity: 'Discussion', logoUrl: '', description: '', isRace: false}
  };
  assert.equal((await req(`/api/events/${saved.id}`, 'PATCH', update, 'admin')).status, 200);
  const edited = await listed();
  assert.equal(edited.details.logoUrl, undefined);
  assert.equal(edited.details.description, undefined);
  assert.equal(edited.details.activity, 'Discussion');
  assert.equal((await req(`/api/events/${saved.id}`, 'PATCH', update, 'admin')).status, 409, 'stale versions stay protected');
});

test('a start removed with pilots on it: they wait without a time and are asked to pick one (crews: their manager)', async () => {
  const {req, login, DB} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  await login(OTHER, 'other');
  DB.db.exec(readFileSync(new URL('../migrations/0043_notifications.sql', import.meta.url), 'utf8'));
  DB.db.exec(readFileSync(new URL('../migrations/0091_crew_requests.sql', import.meta.url), 'utf8'));
  DB.db.exec(readFileSync(new URL('../migrations/0107_event_reviews.sql', import.meta.url), 'utf8'));
  const base = {name: '6h FUJI', circuit: 'fuji', categories: ['Hypercar'], durationMinutes: 360, schedulePending: false};
  const created = await req(
    '/api/events',
    'POST',
    {
      ...base,
      departures: [
        {date: '2090-10-04', time: '20:00'},
        {date: '2090-10-04', time: '23:00'}
      ]
    },
    'admin'
  );
  assert.equal(created.status, 201);
  const load = async () => (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === created.data.id);
  let event = await load();
  const [fake, real] = event.departures;
  const enter = (dep, actor, name) =>
    req(`/api/events/${event.id}/departures/${dep.id}/registrations`, 'POST', {name, category: 'Hypercar', status: 'whole'}, actor);
  const leo = await enter(fake, 'pilot', 'Leo');
  assert.equal(leo.status, 201);
  assert.equal((await enter(fake, 'other', 'Max')).status, 201);
  assert.equal((await enter(real, 'other', 'Max')).status, 201, 'Max is also on the real start');
  const crew = await req(
    `/api/events/${event.id}/departures/${fake.id}/crews`,
    'POST',
    {name: 'Les Tondeuz', category: 'Hypercar'},
    'admin'
  );
  assert.equal(crew.status, 201);
  assert.equal((await req(`/api/crews/${crew.data.id}/members`, 'POST', {registrationId: leo.data.id, version: 1}, 'admin')).status, 200);
  DB.db.prepare('UPDATE crews SET owner_user_id=? WHERE id=?').run(ADMIN, crew.data.id); // its manager
  // The organiser deletes the fake 20:00 start: allowed.
  const saved = await req(
    '/api/events/' + event.id,
    'PATCH',
    {...base, version: event.version, departures: [{id: real.id, date: real.date, time: real.time}]},
    'admin'
  );
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  event = await load();
  assert.deepEqual(
    event.departures.map(d => `${d.time}${d.tbd ? ' tbd' : ''}`),
    ['20:00 tbd', '23:00'],
    'a waiting start replaces it'
  );
  const waiting = event.departures[0];
  assert.deepEqual(
    waiting.availability.map(r => r.id),
    [leo.data.id],
    'Leo waits with his crew; Max keeps his real start only'
  );
  assert.equal(event.departures[1].availability.length, 1);
  const crewRow = DB.db.prepare('SELECT departure_id,version FROM crews WHERE id=?').get(crew.data.id);
  assert.equal(crewRow.departure_id, waiting.id);
  assert.equal(DB.db.prepare('SELECT COUNT(*) n FROM crew_members WHERE crew_id=?').get(crew.data.id).n, 1, 'the crew keeps its pilot');
  assert.equal((await enter(waiting, 'admin', 'Nathan')).status, 409, 'no new entry without a time once real times exist');
  const notes = async actor => (await req('/api/notifications', 'GET', null, actor)).data.notifications;
  assert.equal((await notes('admin')).find(n => n.kind === 'choose_departure')?.manage, true, 'the crew manager picks the time');
  assert.equal((await notes('admin')).find(n => n.kind === 'choose_departure')?.todo, true);
  const leoNote = (await notes('pilot')).find(n => n.kind === 'choose_departure');
  assert.equal(leoNote?.crewName, 'Les Tondeuz');
  assert.equal(leoNote?.manage, undefined);
  assert.ok((await notes('other')).some(n => n.kind === 'race_changed'));
  assert.ok(!(await notes('other')).some(n => n.kind === 'choose_departure'));
  // The manager moves the crew to the real start.
  assert.equal(
    (await req('/api/crews/' + crew.data.id, 'PATCH', {departureId: event.departures[1].id, version: crewRow.version}, 'admin')).status,
    200
  );
  // A refused edit moves nobody (the whole save is one transaction).
  event = await load();
  const solo = await enter(event.departures[1], 'pilot', 'Leo2');
  const refused = await req(
    '/api/events/' + event.id,
    'PATCH',
    {
      ...base,
      categories: ['GT3'],
      version: event.version,
      departures: [{id: event.departures[0].id, date: '2090-10-04', time: '20:00', tbd: true}]
    },
    'admin'
  );
  assert.equal(refused.status, 409);
  assert.equal(
    DB.db.prepare('SELECT departure_id FROM registrations WHERE id=?').get(solo.data?.id || leo.data.id).departure_id,
    event.departures[1].id
  );
});

test('LMU 1.5: Innovative endurance, Camaro registration and crew, plus separate solo layouts', async () => {
  const {req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  const category = 'Innovative',
    car = 'Chevrolet Camaro ZL1';
  const created = await req(
    '/api/events',
    'POST',
    {...eventInput, name: 'Garage 56 Endurance', circuit: 'watkins-glen', categories: [category]},
    'admin'
  );
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const event = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === created.data.id);
  const base = '/api/events/' + event.id + '/departures/' + event.departures[0].id;
  const registration = await req(base + '/registrations', 'POST', {name: 'Pilote Camaro', category, car, status: 'whole'}, 'pilot');
  assert.equal(registration.status, 201, JSON.stringify(registration.data));
  const crew = await req(base + '/crews', 'POST', {name: 'Garage 56 Team', category, car}, 'admin');
  assert.equal(crew.status, 201, JSON.stringify(crew.data));
  assert.equal(
    (await req('/api/crews/' + crew.data.id + '/members', 'POST', {registrationId: registration.data.id, version: 1}, 'admin')).status,
    200
  );
  const solo = await req(
    '/api/events',
    'POST',
    {
      ...soloInput,
      name: 'Garage 56 Sprint',
      sim: 'lmu',
      rounds: ['watkins-glen-short', 'indianapolis'].map(circuit => ({circuit, durationMinutes: 20, categories: [category]})),
      categories: [category]
    },
    'admin'
  );
  assert.equal(solo.status, 201, JSON.stringify(solo.data));
  const saved = (await req('/api/events', 'GET', null, 'admin')).data.events.find(e => e.id === solo.data.id);
  assert.deepEqual(
    saved.rounds.map(round => round.circuit),
    ['watkins-glen-short', 'indianapolis']
  );
  assert.equal(
    (
      await req(
        '/api/events',
        'POST',
        {...eventInput, name: 'Invalid iRacing Garage 56', circuit: 'iracing-watkins-glen', categories: [category]},
        'admin'
      )
    ).status,
    400
  );
});

test('SAFE server password is sent only after promotion from the waiting list', async () => {
  const {req, login} = harness();
  await login(ADMIN, 'admin');
  await login(PILOT, 'pilot');
  await login(OTHER, 'other');
  grant(PILOT, [SAFE_ROLE]);
  grant(OTHER, [SAFE_ROLE]);
  const created = await req(
    '/api/events',
    'POST',
    {
      ...soloInput,
      access: 'safe',
      details: {type: 'SAFE', password: 'demo'}
    },
    'admin'
  );
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const read = async (actor: string) => (await req('/api/events', 'GET', null, actor)).data.events.find(e => e.id === created.data.id);
  const event = await read('admin');
  const path = `/api/events/${event.id}/departures/${event.departures[0].id}/registrations`;
  for (const actor of ['admin', 'other', 'pilot']) {
    const entry = await req(path, 'POST', {name: actor, choices: [{category: '*'}, {category: '*'}]}, actor);
    assert.equal(entry.status, 201, JSON.stringify(entry.data));
  }
  const waiting = await read('pilot');
  assert.deepEqual(waiting.departures[0].availability.find(r => r.mine).roundWaitlist, [1, 1]);
  assert.equal(waiting.details.password, undefined);
  const first = (await read('admin')).departures[0].availability.find(r => r.mine);
  assert.equal((await req('/api/registrations/' + first.id, 'DELETE', {version: first.version}, 'admin')).status, 200);
  assert.equal((await read('pilot')).details.password, 'demo');
  assert.equal((await read('admin')).details.password, undefined);
});
