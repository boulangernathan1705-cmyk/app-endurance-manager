import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import app from '../server/worker-with-migrations.ts';
import {solicitEventReviews, REVIEW_GRACE, REVIEW_RETENTION} from '../server/event-reviews.ts';
import {purgeUnifiedFeedback} from '../server/event-feedback.ts';
import {streamEventEnd} from '../server/stream-reviews.ts';

// « Avis sur le stream » end to end through the Worker: viewers, pilots and the streamer rate,
// another community sees nothing, nothing is kept after 90 days.
const DEV = 'https://commu-dev.endurance-manager.app',
  OTHER = 'https://commu-test.endurance-manager.app';
const C1 = 'e0a1c0de-0000-4000-8000-000000000001',
  C2 = 'c-test',
  G1 = '900000000000000001',
  G2 = '900000000000000091',
  ADMIN_ROLE = '900000000000000002';
const MANAGER = '100000000000000009',
  ADMIN = '100000000000000001',
  ALICE = '200000000000000001',
  BOB = '200000000000000002',
  CHLOE = '200000000000000003',
  DAN = '200000000000000004',
  EVE = '200000000000000005';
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
const realNow = Date.now;
function at(time) {
  Date.now = () => time;
}
test.afterEach(() => {
  Date.now = realNow;
});

async function setup(T, extra = {}) {
  const DB = new D1(),
    db = DB.db,
    s = Math.floor(T / 1000);
  const modules = JSON.stringify({eventReviews: true, eventReviewsSince: T - 30 * 86400000, soloRaces: true});
  db.prepare('UPDATE communities SET discord_guild_id=?,modules=? WHERE id=?').run(G1, modules, C1);
  db.prepare('INSERT INTO communities(id,slug,name,short_name,discord_guild_id,modules,created_at) VALUES(?,?,?,?,?,?,0)').run(
    C2,
    'commu-test',
    'Commu Test',
    'TEST',
    G2,
    modules
  );
  const perm = db.prepare(
    'INSERT OR REPLACE INTO community_role_permissions(community_id,discord_role_id,permissions,updated_at) VALUES(?,?,?,0)'
  );
  perm.run(C1, G1, '["access","endurance","solo_open"]');
  perm.run(C1, ADMIN_ROLE, '["access","endurance","admin"]');
  perm.run(C2, G2, '["access","endurance","solo_open"]');
  const tokens = {};
  for (const [user, name, community, roles] of [
    [ADMIN, 'Max', C1, [ADMIN_ROLE]],
    [ALICE, 'Alice', C1, []],
    [BOB, 'Bob', C1, []],
    [CHLOE, 'Chloé', C1, []],
    [DAN, 'Dan', C1, []],
    [EVE, 'Eve', C2, []],
    [MANAGER, 'Nathan', C1, []]
  ] as any[]) {
    db.prepare('INSERT INTO users(id,name,created_at) VALUES(?,?,0)').run(user, name);
    tokens[user] = user.repeat(4).slice(0, 64);
    db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(await sha(tokens[user]), user, 4102444800);
    db.prepare("INSERT INTO memberships(community_id,user_id,discord_roles,status,checked_at,created_at) VALUES(?,?,?,'member',?,?)").run(
      community,
      user,
      JSON.stringify(roles),
      4102444800,
      s
    );
  }
  const env: any = {
    DB,
    APP_ORIGIN: DEV,
    BASE_DOMAIN: 'endurance-manager.app',
    SITE_ENV: 'development',
    COMMUNITY: 'commu-dev',
    ADMIN_DISCORD_IDS: MANAGER,
    DISCORD_CLIENT_ID: 'app-id',
    DISCORD_CLIENT_SECRET: 'secret',
    ASSETS: {fetch: async () => new Response('static')},
    ...extra
  };
  async function call(site, user, path, method = 'GET', data?) {
    const headers: any = {
      'CF-Connecting-IP': user || 'anon',
      Cookie: user ? `__Secure-em${env.SITE_ENV === 'development' ? '_dev' : ''}_session=${tokens[user]}` : ''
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
  return {DB, db, env, call};
}
// A finished race: start S, 60 minutes, in the given community (or official), with entries [user, community, departure].
function race(db, {id, community, starts, capacity = null, format = 'endurance', entries = [], absent = []}) {
  const departures = starts.map((startsAt, i) => ({id: `${id}-d${i}`, startsAt}));
  db.prepare(
    `INSERT INTO events(id,name,categories,departures,version,created_by,created_at,duration_hours,event_type,circuit,schedule_pending,format,access,capacity,rounds,duration_minutes,community_id,details,sim)
    VALUES(?,?,'["GT3"]',?,1,?,0,1,'private','spa',0,?,'open',?,'[]',60,?,'{}','lmu')`
  ).run(id, `Course ${id}`, JSON.stringify(departures), ADMIN, format, capacity, community);
  entries.forEach(([user, entryCommunity, departure = 0], i) => {
    const participant = `${id}-p-${user}`;
    db.prepare('INSERT OR IGNORE INTO participants(id,name,user_id,created_by,created_at,community_id) VALUES(?,?,?,?,0,?)').run(
      participant,
      user,
      user,
      user,
      entryCommunity
    );
    db.prepare(
      `INSERT INTO registrations(id,event_id,departure_id,user_id,owner_user_id,name,name_key,category,car,car_preferences,car_any,status,created_at,participant_id,community_id)
      VALUES(?,?,?,?,?,?,?,'GT3','BMW M4','[]',1,'whole',?,?,?)`
    ).run(`${id}-r-${user}-${departure}`, id, `${id}-d${departure}`, user, user, user, user, i + 1, participant, entryCommunity);
  });
  for (const [user, entryCommunity] of absent)
    db.prepare('INSERT INTO event_absences(event_id,user_id,community_id,created_at) VALUES(?,?,?,0)').run(id, user, entryCommunity);
  return {opens: Math.max(...starts) + 60 * 60000 + REVIEW_GRACE};
}

function stream(db, {id, community, startsAt, createdBy, details}) {
  db.prepare(
    `INSERT INTO events(id,name,categories,departures,version,created_by,created_at,duration_hours,event_type,circuit,schedule_pending,format,access,capacity,rounds,duration_minutes,community_id,details,sim)
    VALUES(?,?,'[]',?,1,?,0,1,'private','',0,'solo','open',NULL,'[]',60,?,?,'stream')`
  ).run(id, `Stream ${id}`, JSON.stringify([{id: `${id}-d0`, startsAt}]), createdBy, community, JSON.stringify(details));
}

test('the end of a stream event is its given end time, or two hours after its start', () => {
  const T = Date.UTC(2026, 10, 20, 19);
  assert.equal(
    streamEventEnd({departures: JSON.stringify([{startsAt: T}]), details: JSON.stringify({streamTime: '20:00', streamEnd: '23:30'})}),
    T + 210 * 60000
  );
  assert.equal(
    streamEventEnd({departures: JSON.stringify([{startsAt: T}]), details: JSON.stringify({streamTime: '22:00', streamEnd: '01:00'})}),
    T + 180 * 60000
  );
  assert.equal(streamEventEnd({departures: JSON.stringify([{startsAt: T}]), details: '{}'}), T + 120 * 60000);
});

test('standalone streams share the event endpoint from the start, without a pilot bell', async () => {
  const T = Date.UTC(2026, 10, 20, 19),
    {db, env, call} = await setup(T);
  stream(db, {id: 'live', community: C1, startsAt: T, createdBy: BOB, details: {streamTime: '20:00', streamEnd: '22:00'}});
  const path = '/api/events/live/review';
  at(T - 1);
  assert.equal((await call(DEV, ALICE, path)).data.canReply, true);
  assert.equal((await call(DEV, ALICE, path)).data.canVote, false);
  at(T);
  for (const user of [ALICE, BOB, DAN]) assert.equal((await call(DEV, user, path)).data.canVote, true);
  assert.equal((await call(DEV, BOB, path, 'PUT', {rating: 4.5, public: true})).status, 200);
  assert.equal((await call(DEV, DAN, path + '/messages', 'POST', {comment: 'Top'})).status, 200);
  assert.equal((await call(DEV, ALICE, path)).data.average, 4.5);
  assert.equal((await call(DEV, ALICE, path + '/threads')).data.reviews[0].pilot, false);
  const feed = (await call(DEV, ALICE, '/api/event-reviews/feed')).data;
  assert.equal(feed.items.length, 1);
  assert.equal(feed.items[0].stream, true);
  assert.deepEqual(feed.streams, []);
  assert.equal((await call(DEV, ALICE, '/api/events/live/stream-review', 'PUT', {rating: 5})).status, 410);
  assert.equal((await call(OTHER, EVE, path)).status, 404);
  at(T + 120 * 60000);
  assert.equal(await solicitEventReviews(env, T + 120 * 60000), 0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM notifications WHERE kind='event_review'").get().n, 0);
  at(T + 120 * 60000 + REVIEW_RETENTION);
  assert.equal(await purgeUnifiedFeedback(env, Date.now()), 1);
  assert.equal((await call(DEV, ALICE, path)).data.archived, true);
  assert.equal((await call(DEV, ALICE, path + '/threads')).status, 403);
});

test('a streamed race does not create a second rating or feed row', async () => {
  const T = Date.UTC(2026, 10, 20, 19),
    {db, call} = await setup(T);
  race(db, {id: 'spa', community: C1, starts: [T], entries: [[ALICE, C1]]});
  db.prepare("UPDATE registrations SET stream_time='18:30' WHERE event_id='spa'").run();
  at(T);
  const path = '/api/events/spa/review';
  for (const rating of [3, 5]) assert.equal((await call(DEV, ALICE, path, 'PUT', {rating, public: true})).status, 200);
  assert.equal((await call(DEV, DAN, path, 'PUT', {rating: 4, public: true})).status, 200);
  assert.equal((await call(DEV, ALICE, path + '/messages', 'POST', {comment: 'Pilote'})).status, 200);
  assert.equal((await call(DEV, DAN, path + '/messages', 'POST', {comment: 'Spectateur'})).status, 200);
  const view = (await call(DEV, ALICE, path)).data;
  assert.equal(view.count, 2);
  assert.equal(view.average, 4.5);
  const threads = (await call(DEV, DAN, path + '/threads')).data.reviews;
  assert.equal(threads.find(r => r.author === 'Alice').pilot, true);
  assert.equal(threads.find(r => r.author === 'Dan').pilot, false);
  assert.equal((await call(DEV, DAN, '/api/event-reviews/feed')).data.items.length, 1);
});
