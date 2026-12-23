import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import app from '../server/worker-with-migrations.ts';
import {publishDue, purgeDrafts, remindUnpublished} from '../server/planning.ts';

// The streamer's planning end to end: prepared events stay out of the site until they are published.
const SITE = 'https://commu-dev.endurance-manager.app';
const C1 = 'e0a1c0de-0000-4000-8000-000000000001',
  G1 = '900000000000000001',
  ADMIN_ROLE = '900000000000000002';
const MAX = '100000000000000001',
  LEO = '200000000000000001',
  PILOT = '200000000000000002';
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
const sha = async value =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))]
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');

async function setup() {
  const DB = new D1(),
    db = DB.db;
  db.prepare('UPDATE communities SET discord_guild_id=?,modules=? WHERE id=?').run(G1, JSON.stringify({soloRaces: true}), C1);
  const perm = db.prepare(
    'INSERT OR REPLACE INTO community_role_permissions(community_id,discord_role_id,permissions,updated_at) VALUES(?,?,?,0)'
  );
  perm.run(C1, G1, '["access","endurance","solo_open"]');
  perm.run(C1, ADMIN_ROLE, '["access","endurance","solo_open","admin"]');
  const tokens = {};
  for (const [user, name, roles] of [
    [MAX, 'Max', [ADMIN_ROLE]],
    [LEO, 'Leo', [ADMIN_ROLE]],
    [PILOT, 'Alice', []]
  ] as any[]) {
    db.prepare('INSERT INTO users(id,name,created_at) VALUES(?,?,0)').run(user, name);
    tokens[user] = user.repeat(4).slice(0, 64);
    db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(await sha(tokens[user]), user, 4102444800);
    db.prepare("INSERT INTO memberships(community_id,user_id,discord_roles,status,checked_at,created_at) VALUES(?,?,?,'member',?,0)").run(
      C1,
      user,
      JSON.stringify(roles),
      4102444800
    );
  }
  const env: any = {
    DB,
    APP_ORIGIN: SITE,
    BASE_DOMAIN: 'endurance-manager.app',
    SITE_ENV: 'development',
    COMMUNITY: 'commu-dev',
    ADMIN_DISCORD_IDS: '100000000000000009',
    DISCORD_CLIENT_ID: 'app-id',
    DISCORD_CLIENT_SECRET: 'secret',
    ASSETS: {fetch: async () => new Response('static')}
  };
  async function call(user, path, method = 'GET', data?, site = SITE) {
    const headers: any = {
      'CF-Connecting-IP': user,
      Cookie: `${env.SITE_ENV === 'production' ? '__Secure-em_session' : '__Secure-em_dev_session'}=${tokens[user]}`
    };
    if (method !== 'GET') {
      headers.Origin = site;
      headers['Content-Type'] = 'application/json';
    }
    const response = await app.fetch(
      new Request(site + path, {method, headers, body: method === 'GET' ? undefined : JSON.stringify(data || {})}),
      env,
      {waitUntil() {}} as any
    );
    return {status: response.status, data: await response.json().catch(() => null)};
  }
  const names = async user => (await call(user, '/api/races?game=lmu')).data.events.map(event => event.name).sort();
  return {db, env, call, names};
}
const race = (over = {}, round = {}) => ({
  name: 'Soirée LMU',
  format: 'solo',
  sim: 'lmu',
  access: 'open',
  categories: [],
  details: {streamTime: '20:00', streamEnd: '23:30'},
  rounds: [{circuit: 'spa', durationMinutes: 120, categories: ['GT3'], ...round}],
  departures: [{date: '2090-10-15', time: '21:00', tbd: false}],
  ...over
});

test('a prepared event is seen by those who create the races, never by the pilots', async () => {
  const {call, names, db} = await setup();
  const made = await call(LEO, '/api/planning', 'POST', {event: race()});
  assert.equal(made.status, 201, JSON.stringify(made.data));
  assert.deepEqual(
    (await call(LEO, '/api/planning')).data.drafts.map(item => [item.event.name, item.missing]),
    [['Soirée LMU', '']]
  );
  assert.equal((await call(MAX, '/api/planning')).data.drafts.length, 1);
  assert.equal((await call(PILOT, '/api/planning')).status, 403);
  for (const user of [MAX, LEO, PILOT]) assert.deepEqual(await names(user), []);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM events').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM discord_pending').get().n, 0, 'Discord knows nothing of it');
  assert.equal((await call(PILOT, `/api/planning/${made.data.id}`, 'DELETE', {version: 1})).status, 403);
  assert.equal((await call(MAX, `/api/planning/${made.data.id}`, 'DELETE', {version: 1})).status, 200);
  assert.equal((await call(LEO, '/api/planning')).data.drafts.length, 0);
});

test('published: the event appears for everyone with its creator, and leaves the prepared ones', async () => {
  const {call, names, db} = await setup();
  const {
    data: {id}
  } = await call(LEO, '/api/planning', 'POST', {event: race()});
  assert.deepEqual((await call(MAX, '/api/planning/publish', 'POST', {ids: [id], at: 'now'})).data, {published: 1});
  assert.deepEqual(await names(PILOT), ['Soirée LMU']);
  const row = db.prepare('SELECT id,created_by,community_id FROM events').get();
  assert.deepEqual({...row}, {id, created_by: LEO, community_id: C1});
  assert.equal(db.prepare('SELECT event_id FROM discord_pending WHERE community_id=?').get(C1).event_id, id);
  assert.equal((await call(LEO, '/api/planning')).data.drafts.length, 0);
  assert.equal((await call(MAX, '/api/planning/publish', 'POST', {ids: [id], at: 'now'})).status, 409, 'already online');
  // The next event of the same kind starts from this one, without its password.
  const [model] = (await call(LEO, '/api/planning')).data.models;
  assert.equal(model.sim, 'lmu');
  assert.equal(model.time, '21:00');
  assert.equal(model.details.streamEnd, '23:30');
  assert.equal(model.rounds[0].durationMinutes, 120);
});

test('without its circuit an event can be prepared, not published; anything else wrong is refused at once', async () => {
  const {call, names} = await setup();
  const {status, data} = await call(LEO, '/api/planning', 'POST', {event: race({}, {circuit: ''})});
  assert.equal(status, 201);
  const draft = (await call(LEO, '/api/planning')).data.drafts[0];
  assert.equal(draft.missing, 'Circuit à choisir');
  assert.equal(draft.event.circuit, '');
  assert.deepEqual(draft.event.rounds[0].categories, ['GT3']);
  for (const at of ['now', Date.parse('2090-10-01T18:00:00Z')])
    assert.match((await call(LEO, '/api/planning/publish', 'POST', {ids: [data.id], at})).data.error, /circuit à choisir/);
  assert.equal((await call(LEO, '/api/planning', 'POST', {event: race({name: ''})})).status, 400);
  assert.equal((await call(LEO, '/api/planning', 'POST', {event: race({departures: [{date: '2024-10-15', time: '21:00'}]})})).status, 400);
  assert.equal((await call(LEO, '/api/planning', 'POST', {event: race({official: true})})).status, 403);
  assert.equal((await call(LEO, `/api/planning/${data.id}`, 'PATCH', {version: 1, event: race()})).status, 200);
  assert.equal((await call(LEO, `/api/planning/${data.id}`, 'PATCH', {version: 1, event: race()})).status, 409);
  assert.equal((await call(LEO, '/api/planning/publish', 'POST', {ids: [data.id], at: 'now'})).status, 200);
  assert.deepEqual(await names(PILOT), ['Soirée LMU']);
});

test('at the chosen time every event goes online together; an incomplete one stays prepared', async () => {
  const {call, names, env, db} = await setup(),
    when = Date.now() + 3600_000,
    ids = [];
  for (const name of ['Lundi', 'Mardi', 'Jeudi']) ids.push((await call(LEO, '/api/planning', 'POST', {event: race({name})})).data.id);
  assert.equal((await call(LEO, '/api/planning/publish', 'POST', {ids, at: when})).status, 200);
  assert.equal((await call(LEO, '/api/planning/publish', 'POST', {ids, at: Date.now() - 1000})).status, 400);
  const drafts = (await call(LEO, '/api/planning')).data.drafts;
  assert.ok(drafts.every(item => item.publishAt === when));
  // Jeudi loses its circuit after being planned.
  const last = drafts.find(item => item.id === ids[2]);
  assert.equal(
    (await call(LEO, `/api/planning/${ids[2]}`, 'PATCH', {version: last.version, event: race({name: 'Jeudi'}, {circuit: ''})})).status,
    200
  );
  assert.equal(await publishDue(env, when - 1), 0);
  assert.equal(await publishDue(env, when), 2);
  assert.equal(await publishDue(env, when), 0);
  assert.deepEqual(await names(PILOT), ['Lundi', 'Mardi']);
  assert.deepEqual({...db.prepare('SELECT id,publish_at FROM event_drafts').get()}, {id: ids[2], publish_at: null});
});

test('the date can be taken off; the day before, the creator is told once that nothing is published', async () => {
  const {call, env, db} = await setup(),
    start = Date.parse('2090-10-15T19:00:00Z');
  const {
    data: {id}
  } = await call(LEO, '/api/planning', 'POST', {event: race()});
  await call(LEO, '/api/planning/publish', 'POST', {ids: [id], at: Date.now() + 3600_000});
  assert.equal(await remindUnpublished(env, start - 3600_000), 0, 'planned to go online: nothing to say');
  assert.equal((await call(LEO, '/api/planning/publish', 'POST', {ids: [id], at: null})).status, 200);
  assert.equal(await remindUnpublished(env, start - 25 * 3600_000), 0);
  assert.equal(await remindUnpublished(env, start - 3600_000), 1);
  assert.equal(await remindUnpublished(env, start - 3600_000), 0);
  const told = db.prepare('SELECT user_id,kind FROM notifications').all();
  assert.deepEqual(
    told.map(item => ({...item})),
    [{user_id: LEO, kind: 'planning_unpublished'}]
  );
  await purgeDrafts(env, start + 31 * 86400_000);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM event_drafts').get().n, 0);
});

test('an official race being prepared belongs to the platform managers', async () => {
  const {call, env, db} = await setup();
  env.ADMIN_DISCORD_IDS = MAX;
  const {
    data: {id},
    status
  } = await call(MAX, '/api/planning', 'POST', {
    event: race({name: '6h de Spa', format: 'endurance', durationMinutes: 360, circuit: 'spa', categories: ['Hypercar'], official: true})
  });
  assert.equal(status, 201);
  assert.deepEqual(
    (await call(MAX, '/api/planning')).data.drafts.map(item => [item.official, item.mine]),
    [[true, true]]
  );
  assert.deepEqual((await call(LEO, '/api/planning')).data.drafts, []);
  for (const at of ['now', Date.parse('2090-10-01T18:00:00Z'), null])
    assert.equal((await call(LEO, '/api/planning/publish', 'POST', {ids: [id], at})).status, 409);
  assert.equal((await call(LEO, `/api/planning/${id}`, 'PATCH', {version: 1, event: race()})).status, 404);
  assert.equal((await call(LEO, `/api/planning/${id}`, 'DELETE', {version: 1})).status, 404);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM events').get().n, 0);
  assert.equal((await call(MAX, '/api/planning/publish', 'POST', {ids: [id], at: 'now'})).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM events').get().n, 1);
});

test('an endurance with several starts and a stream are prepared the same way', async () => {
  const {call, names} = await setup();
  const endurance = await call(LEO, '/api/planning', 'POST', {
    event: {
      name: '6h de Spa',
      format: 'endurance',
      durationMinutes: 360,
      circuit: 'spa',
      categories: ['Hypercar'],
      departures: [
        {id: 'x', date: '2090-10-15', time: '20:00'},
        {date: '2090-10-16', time: '15:00'}
      ]
    }
  });
  assert.equal(endurance.status, 201, JSON.stringify(endurance.data));
  const stream = await call(LEO, '/api/planning', 'POST', {
    event: {
      name: 'Discussion',
      format: 'solo',
      sim: 'stream',
      details: {streamTime: '20:00', streamEnd: '22:00'},
      departures: [{date: '2090-10-14', time: '20:00'}]
    }
  });
  assert.equal(stream.status, 201, JSON.stringify(stream.data));
  assert.deepEqual(
    (await call(LEO, '/api/planning')).data.drafts.map(item => item.event.departures.length),
    [1, 2]
  );
  await call(LEO, '/api/planning/publish', 'POST', {ids: [endurance.data.id, stream.data.id], at: 'now'});
  assert.deepEqual(await names(PILOT), ['6h de Spa', 'Discussion']);
});

const NOWISH = () => Date.now() + 3600_000;
const daily = (over = {}, join = {}) => ({
  name: 'Daily Argent · Garage 56',
  format: 'solo',
  sim: 'stream',
  access: 'open',
  categories: [],
  rounds: [{circuit: '', durationMinutes: 60, categories: []}],
  details: {
    streamTime: '20:00',
    streamEnd: '22:00',
    isRace: false,
    raceTime: '',
    join: {kind: 'daily', label: 'Daily Argent · Garage 56', race: 'Garage 56', rank: 'silver', circuit: 'Spa', ...join}
  },
  departures: [{date: '2090-10-16', time: '20:00'}],
  ...over
});
const drafts = async (call, user = LEO) => (await call(user, '/api/planning')).data.drafts;
const modules = (db, value) => db.prepare('UPDATE communities SET modules=? WHERE id=?').run(JSON.stringify(value), C1);

test('only the chosen events are planned, published or taken off; two dates live side by side', async () => {
  const {call, names} = await setup(),
    ids = {},
    early = NOWISH(),
    later = early + 86400_000;
  for (const name of ['A', 'B', 'C']) ids[name] = (await call(LEO, '/api/planning', 'POST', {event: race({name})})).data.id;
  const pick = async (...list) =>
    (await drafts(call)).filter(item => list.includes(item.event.name)).map(({id, version}) => ({id, version}));
  const dates = async () => Object.fromEntries((await drafts(call)).map(item => [item.event.name, item.publishAt]));
  assert.equal((await call(LEO, '/api/planning/publish', 'POST', {events: await pick('A'), at: early})).status, 200);
  assert.equal((await call(MAX, '/api/planning/publish', 'POST', {events: await pick('B'), at: later})).status, 200);
  assert.deepEqual(await dates(), {A: early, B: later, C: null});
  await call(LEO, '/api/planning/publish', 'POST', {events: await pick('B'), at: null});
  assert.deepEqual(await dates(), {A: early, B: null, C: null});
  assert.deepEqual((await call(LEO, '/api/planning/publish', 'POST', {events: await pick('C'), at: 'now'})).data, {published: 1});
  assert.deepEqual(await names(PILOT), ['C']);
  assert.deepEqual(await dates(), {A: early, B: null});
});

test('two organisers at once: an event changed meanwhile stops the whole publication, and never appears twice', async () => {
  const {call, db, env, names} = await setup();
  for (const name of ['A', 'B']) await call(LEO, '/api/planning', 'POST', {event: race({name})});
  const seen = (await drafts(call)).map(({id, version}) => ({id, version})),
    [a] = seen;
  assert.equal((await call(MAX, `/api/planning/${a.id}`, 'PATCH', {version: 1, event: race({name: 'A2'})})).status, 200);
  const conflict = await call(LEO, `/api/planning/${a.id}`, 'PATCH', {version: 1, event: race({name: 'A3'})});
  assert.equal(conflict.status, 409);
  assert.match(conflict.data.error, /modifié par Max/);
  for (const at of ['now', NOWISH(), null])
    assert.equal((await call(LEO, '/api/planning/publish', 'POST', {events: seen, at})).status, 409);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM events').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM event_drafts WHERE publish_at IS NOT NULL').get().n, 0, 'all or nothing');
  // Published while someone still has the old list: the reader's rows are stale, nothing is written nor announced.
  const {publishDrafts} = await import('../server/planning.ts'),
    {communityById} = await import('../server/community.ts');
  const rows = db
      .prepare('SELECT * FROM event_drafts')
      .all()
      .map(row => ({...row})),
    community = await communityById(env, C1);
  db.prepare('UPDATE event_drafts SET version=version+1 WHERE id=?').run(a.id);
  assert.deepEqual(await publishDrafts(env, community, rows), []);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM discord_pending').get().n, 0);
  const fresh = db
    .prepare('SELECT * FROM event_drafts')
    .all()
    .map(row => ({...row}));
  assert.equal((await publishDrafts(env, community, fresh)).length, 2);
  assert.deepEqual(await publishDrafts(env, community, fresh), [], 'the second one finds nothing left');
  assert.deepEqual(await names(PILOT), ['A2', 'B']);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM discord_pending_races').get().n, 2);
  // An open form on an event just published says so.
  assert.match((await call(LEO, `/api/planning/${a.id}`, 'PATCH', {version: 9, event: race()})).data.error, /publié/);
});

test('an addition sent twice is prepared once', async () => {
  const {call} = await setup(),
    id = crypto.randomUUID();
  assert.equal((await call(LEO, '/api/planning', 'POST', {id, event: race()})).status, 201);
  assert.deepEqual((await call(LEO, '/api/planning', 'POST', {id, event: race()})).data, {id});
  assert.equal((await drafts(call)).length, 1);
});

test('the publication comes before the first start, not the last; moved earlier, the event waits again', async () => {
  const {call} = await setup(),
    start = Date.parse('2090-10-15T18:00:00Z');
  const endurance = {
    name: '6h de Spa',
    format: 'endurance',
    durationMinutes: 360,
    circuit: 'spa',
    categories: ['Hypercar'],
    departures: [
      {date: '2090-10-15', time: '20:00'},
      {date: '2090-10-17', time: '15:00'}
    ]
  };
  const {
    data: {id}
  } = await call(LEO, '/api/planning', 'POST', {event: endurance});
  const refused = await call(LEO, '/api/planning/publish', 'POST', {events: [{id, version: 1}], at: start + 3600_000});
  assert.equal(refused.status, 400);
  assert.deepEqual(refused.data.problems, [{id, name: '6h de Spa', reason: 'Commence avant la publication'}]);
  assert.equal((await call(LEO, '/api/planning/publish', 'POST', {events: [{id, version: 1}], at: start - 3600_000})).status, 200);
  const moved = await call(LEO, `/api/planning/${id}`, 'PATCH', {
    version: 2,
    event: {...endurance, departures: [{date: '2090-10-14', time: '20:00'}]}
  });
  assert.equal(moved.data.unplanned, true);
  assert.equal((await drafts(call))[0].publishAt, null);
});

test('each missing circuit is named; an event that cannot go online at its time is told at once', async () => {
  const {call, db, env} = await setup(),
    when = NOWISH();
  const two = race({
    rounds: [
      {circuit: 'spa', durationMinutes: 30, categories: []},
      {circuit: '', durationMinutes: 30, categories: []}
    ]
  });
  await call(LEO, '/api/planning', 'POST', {event: two});
  assert.equal((await drafts(call))[0].missing, 'Circuit de la course 2 à choisir');
  // One in trouble does not keep the others from going online.
  await call(LEO, '/api/planning', 'POST', {event: race({name: 'Prêt'})});
  db.prepare('UPDATE event_drafts SET publish_at=?').run(when);
  assert.equal(await publishDue(env, when), 1);
  assert.match(db.prepare("SELECT data FROM notifications WHERE kind='planning_unpublished'").get().data, /course 2/);
});

test('streamers: each his channel; an event prepared for another one is his once online', async () => {
  const {call, db} = await setup();
  assert.equal((await call(PILOT, '/api/planning/streamer', 'PUT', {name: 'Alice'})).status, 403);
  assert.equal((await call(MAX, '/api/planning/streamer', 'PUT', {name: 'Max TV', streamUrl: 'javascript:1'})).status, 400);
  assert.equal(
    (await call(MAX, '/api/planning/streamer', 'PUT', {name: 'Max TV', streamUrl: 'maxtv', streamTime: '20:30', streamEnd: '23:00'}))
      .status,
    200
  );
  const {data} = await call(LEO, '/api/planning');
  assert.deepEqual(
    data.streamers.map(({name, streamUrl, streamTime, mine}) => [name, streamUrl, streamTime, mine]),
    [['Max TV', 'https://www.twitch.tv/maxtv', '20:30', false]]
  );
  assert.equal(
    (await call(LEO, '/api/planning', 'POST', {event: race(), streamerId: PILOT})).status,
    400,
    'not a streamer of this community'
  );
  const {
    data: {id}
  } = await call(LEO, '/api/planning', 'POST', {event: race(), streamerId: MAX});
  const [forLeo] = await drafts(call, LEO),
    [forMax] = await drafts(call, MAX);
  assert.deepEqual(
    [forLeo.mine, forLeo.createdByMe, forLeo.streamer.id, forMax.mine, forMax.createdByMe, forMax.creator],
    [false, true, MAX, true, false, 'Leo']
  );
  // Changed without a word on the streamer: he stays.
  await call(LEO, `/api/planning/${id}`, 'PATCH', {version: 1, event: race({name: 'Changé'})});
  await call(LEO, '/api/planning/publish', 'POST', {ids: [id], at: 'now'});
  assert.equal(db.prepare('SELECT created_by FROM events').get().created_by, MAX);
  // Leo's next one starts from the format only, never from Max's hours.
  const [model] = (await call(LEO, '/api/planning')).data.models;
  assert.equal(model.mine, false);
  assert.equal(model.details.streamTime, undefined);
  // Gone from the Discord server: no longer offered.
  db.prepare("UPDATE memberships SET status='left' WHERE user_id=?").run(MAX);
  assert.deepEqual((await call(LEO, '/api/planning')).data.streamers, []);
});

test('an official race to join: without the « Courses Solo LMU » module too, and announced once per streamer', async () => {
  const {call, db, env, names} = await setup();
  modules(db, {soloRaces: true, lmuWeeklySolo: false});
  // The programme to choose from: his too, never a simple pilot's.
  assert.equal((await call(LEO, '/api/lmu/weekly-solo')).status, 200);
  assert.equal((await call(PILOT, '/api/lmu/weekly-solo')).status, 403);
  // The page closed in production changes nothing for him.
  env.SITE_ENV = 'production';
  assert.equal((await call(LEO, '/api/lmu/weekly-solo')).status, 200);
  assert.equal((await call(PILOT, '/api/lmu/weekly-solo')).status, 403);
  env.SITE_ENV = 'development';
  const first = await call(LEO, '/api/planning', 'POST', {event: daily()});
  assert.equal(first.status, 201, JSON.stringify(first.data));
  const at = time => daily({details: {...daily().details, streamTime: time, streamEnd: '23:30'}, departures: [{date: '2090-10-16', time}]});
  assert.equal((await call(LEO, '/api/planning', 'POST', {event: at('21:00')})).status, 409);
  assert.equal((await call(LEO, '/api/planning', 'POST', {event: at('22:00')})).status, 201, 'later that evening');
  assert.equal((await call(MAX, '/api/planning', 'POST', {event: at('21:00')})).status, 201, 'another streamer');
  assert.equal((await call(LEO, '/api/planning/publish', 'POST', {ids: [first.data.id], at: 'now'})).status, 200);
  assert.deepEqual(await names(PILOT), [daily().name], 'his community sees it');
  assert.equal((await call(LEO, '/api/planning', 'POST', {event: at('21:00')})).status, 409, 'already online');
  assert.ok((await drafts(call)).every(item => !item.missing));
});

test('another community neither sees nor touches this planning', async () => {
  const {call, db, env} = await setup(),
    C2 = 'e0a1c0de-0000-4000-8000-000000000002',
    G2 = '900000000000000011';
  const {
    data: {id}
  } = await call(LEO, '/api/planning', 'POST', {event: race()});
  await call(LEO, '/api/planning/streamer', 'PUT', {name: 'Leo TV'});
  const columns = db
      .prepare('PRAGMA table_info(communities)')
      .all()
      .map(column => column.name),
    own = {...db.prepare('SELECT * FROM communities WHERE id=?').get(C1), id: C2, slug: 'autre', discord_guild_id: G2};
  db.prepare(`INSERT INTO communities(${columns.join(',')}) VALUES(${columns.map(() => '?').join(',')})`).run(
    ...columns.map(column => own[column])
  );
  db.prepare('INSERT INTO community_role_permissions(community_id,discord_role_id,permissions,updated_at) VALUES(?,?,?,0)').run(
    C2,
    G2,
    '["access","endurance","solo_open","admin"]'
  );
  db.prepare("INSERT INTO memberships(community_id,user_id,discord_roles,status,checked_at,created_at) VALUES(?,?,'[]','member',?,0)").run(
    C2,
    MAX,
    4102444800
  );
  const there = (user, path, method?, data?) => call(user, path, method, data, 'https://autre.endurance-manager.app');
  const {status, data} = await there(MAX, '/api/planning');
  assert.equal(status, 200, JSON.stringify(data));
  assert.deepEqual([data.drafts, data.models, data.streamers], [[], [], []]);
  assert.equal((await there(MAX, `/api/planning/${id}`, 'PATCH', {version: 1, event: race()})).status, 404);
  assert.equal((await there(MAX, `/api/planning/${id}`, 'DELETE', {version: 1})).status, 404);
  assert.equal((await there(MAX, '/api/planning/publish', 'POST', {ids: [id], at: 'now'})).status, 409);
  assert.equal((await there(MAX, '/api/planning', 'POST', {event: race(), streamerId: LEO})).status, 400);
  assert.equal((await there(LEO, '/api/planning')).status, 403);
});

test('a full week goes online in one bounded round of requests', async () => {
  const {call, db, env} = await setup(),
    {publishDrafts} = await import('../server/planning.ts'),
    {communityById} = await import('../server/community.ts');
  for (let index = 0; index < 30; index++)
    await call(LEO, '/api/planning', 'POST', {
      event: race({name: `Event ${index}`, departures: [{date: '2090-10-15', time: `${String(8 + (index % 14)).padStart(2, '0')}:00`}]})
    });
  const rows = db
    .prepare('SELECT * FROM event_drafts')
    .all()
    .map(row => ({...row}));
  assert.equal(rows.length, 30);
  let statements = 0;
  const {batch} = env.DB;
  env.DB.batch = function (list) {
    statements += list.length;
    return batch.call(this, list);
  };
  assert.equal((await publishDrafts(env, await communityById(env, C1), rows)).length, 30);
  assert.ok(statements <= 5, `${statements} statements`);
});

test('a big selection is all or nothing: one event changed at the last moment and nothing goes online', async () => {
  const {call, db, env} = await setup();
  for (let index = 0; index < 41; index++)
    await call(LEO, '/api/planning', 'POST', {
      event: race({name: `Event ${index}`, departures: [{date: `2090-10-${String(10 + (index % 20)).padStart(2, '0')}`, time: '21:00'}]})
    });
  const events = db
    .prepare('SELECT id,version FROM event_drafts ORDER BY starts_at')
    .all()
    .map(row => ({...row}));
  assert.equal(events.length, 41);
  const {batch} = env.DB;
  env.DB.batch = function (list) {
    if (list.length > 2) db.prepare('UPDATE event_drafts SET version=version+1 WHERE id=?').run(events[40].id);
    return batch.call(this, list);
  };
  assert.equal((await call(MAX, '/api/planning/publish', 'POST', {events, at: 'now'})).status, 409);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM events').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM event_drafts').get().n, 41);
  env.DB.batch = batch;
  events[40].version = db.prepare('SELECT version FROM event_drafts WHERE id=?').get(events[40].id).version;
  assert.deepEqual((await call(MAX, '/api/planning/publish', 'POST', {events, at: 'now'})).data, {published: 41});
});
