import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import app from '../server/worker-with-migrations.ts';
import {purgeUnifiedFeedback} from '../server/event-feedback.ts';
import {
  solicitEventReviews,
  purgeEventDiscussions,
  REVIEW_GRACE,
  REVIEW_WINDOW,
  REVIEW_REPLY_WINDOW,
  REVIEW_RETENTION
} from '../server/event-reviews.ts';

// « Avis et discussions » end to end through the Worker, with every kind of account: entered pilot, absent pilot,
// waiting list, member not entered, admin, a member of another community, on two community sites.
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

test('all members can rate and comment from the first start; reminder only for eligible pilots without a rating', async () => {
  const T = Date.UTC(2026, 10, 20, 20);
  const {db, env, call} = await setup(T);
  const {opens} = race(db, {
    id: 'solo',
    community: C1,
    starts: [T],
    capacity: 2,
    format: 'solo',
    entries: [
      [ALICE, C1],
      [BOB, C1],
      [CHLOE, C1]
    ],
    absent: [[BOB, C1]]
  });
  const path = '/api/events/solo/review',
    view = user => call(DEV, user, path),
    feed = user => call(DEV, user, '/api/event-reviews/feed?mode=recent');
  at(T - 1);
  assert.equal((await view(ALICE)).data.available, true);
  assert.equal((await view(ALICE)).data.canVote, false);
  assert.equal((await call(DEV, DAN, path, 'PUT', {rating: 4, public: true})).status, 403);
  at(T);
  assert.equal(await solicitEventReviews(env, T), 0);
  for (const user of [ALICE, BOB, CHLOE, DAN, ADMIN]) {
    const data = (await view(user)).data;
    assert.equal(data.canVote, true);
    assert.equal(data.canReply, true);
    assert.equal(data.canReadThreads, true);
  }
  assert.equal((await call(DEV, EVE, path)).status, 403);
  assert.equal((await call(OTHER, EVE, path)).status, 404);
  assert.equal((await call(DEV, DAN, path, 'PUT', {rating: 3.7, public: true})).status, 400);
  assert.equal((await call(DEV, ALICE, path, 'PUT', {rating: 3.5, public: true})).status, 200);
  assert.equal((await call(DEV, ALICE, path, 'PUT', {rating: 4.5, public: true})).status, 200);
  assert.equal((await view(DAN)).data.count, 1);
  assert.equal((await view(DAN)).data.average, 4.5);
  assert.equal((await call(DEV, DAN, path + '/messages', 'POST', {comment: 'Fan 🏁'})).status, 200);
  at(T + 1000);
  const posted = await call(DEV, ALICE, path + '/messages', 'POST', {comment: 'Très bien <b>gras</b>'});
  assert.equal(posted.status, 200);
  const key = posted.data.id,
    message = path + '/messages/' + key;
  const threads = (await call(DEV, BOB, path + '/threads')).data.reviews;
  assert.equal(threads.length, 2);
  assert.equal(threads[0].author, 'Alice');
  assert.equal(threads[0].pilot, true);
  assert.equal(threads[0].comment, 'Très bien <b>gras</b>');
  assert.equal(threads[1].pilot, false);
  assert.equal((await view(DAN)).data.own, null);
  db.prepare('UPDATE memberships SET discord_avatar=?,discord_role_color=? WHERE user_id=? AND community_id=?').run(
    'a'.repeat(32),
    '#33aaee',
    ALICE,
    C1
  );
  const current = (await feed(DAN)).data.items.find(r => r.id === 'solo');
  assert.equal(current.comments, 2);
  assert.equal(current.preview.author, 'Alice');
  assert.equal(current.average, 4.5);
  assert.equal(current.preview.roleColor, '#33aaee');
  assert.equal(current.preview.avatarUrl, 'https://cdn.discordapp.com/avatars/' + ALICE + '/' + 'a'.repeat(32) + '.png?size=128');
  assert.equal((await call(OTHER, EVE, '/api/event-reviews/feed')).data.items.length, 0);
  assert.equal((await call(DEV, BOB, message, 'PUT', {comment: 'No'})).status, 403);
  assert.equal((await call(DEV, ALICE, message, 'PUT', {comment: 'Modifié'})).status, 200);
  at(T + 2000);
  const reply = await call(DEV, BOB, message + '/replies', 'POST', {comment: 'Merci'});
  assert.equal(reply.status, 200);
  const replies = (await call(DEV, DAN, message + '/replies')).data.replies;
  assert.equal(replies[0].pilot, false);
  assert.equal(replies[0].comment, 'Merci');
  assert.equal((await feed(DAN)).data.items[0].preview.author, 'Bob');
  const heart = message + '/heart',
    replyHeart = path + '/messages/' + reply.data.id + '/heart';
  assert.deepEqual((await call(DEV, DAN, heart, 'PUT')).data, {heartCount: 1, hearted: true});
  assert.deepEqual((await call(DEV, DAN, heart, 'PUT')).data, {heartCount: 1, hearted: true});
  assert.deepEqual((await call(DEV, BOB, heart)).data, {authors: ['Dan'], more: false});
  assert.deepEqual((await call(DEV, DAN, heart, 'DELETE')).data, {heartCount: 0, hearted: false});
  assert.deepEqual((await call(DEV, DAN, replyHeart, 'PUT')).data, {heartCount: 1, hearted: true});
  assert.equal((await call(DEV, DAN, message, 'DELETE')).status, 403);
  assert.equal((await call(DEV, ALICE, path, 'DELETE')).status, 200);
  assert.equal((await view(ALICE)).data.count, 0);
  assert.equal((await call(DEV, DAN, message + '/replies')).data.replies.length, 1);
  // Alice rates again before the end: she must not receive the reminder.
  assert.equal((await call(DEV, ALICE, path, 'PUT', {rating: 4.5, public: true})).status, 200);
  at(opens);
  assert.equal(await solicitEventReviews(env, opens), 1);
  assert.equal(await solicitEventReviews(env, opens + 60000), 0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM notifications WHERE kind='event_review'").get().n, 0);
  assert.equal((await call(DEV, ADMIN, message, 'DELETE')).status, 200);
  assert.equal((await call(DEV, DAN, path + '/threads')).data.reviews.find(r => r.key === key).deleted, true);
  assert.equal((await call(DEV, DAN, message + '/replies')).data.replies.length, 1);
  at(opens + REVIEW_WINDOW);
  assert.equal((await call(DEV, DAN, path, 'PUT', {rating: 5, public: true})).status, 403);
  assert.equal((await view(DAN)).data.canReply, true);
  at(opens + REVIEW_REPLY_WINDOW);
  assert.equal((await view(DAN)).data.canReply, false);
  assert.equal((await call(DEV, DAN, path + '/messages', 'POST', {comment: 'Late'})).status, 403);
  assert.equal((await call(DEV, DAN, path + '/threads')).status, 200);
  at(opens + REVIEW_RETENTION);
  assert.equal((await call(DEV, DAN, path + '/threads')).status, 403);
  assert.equal(await purgeUnifiedFeedback(env, opens + REVIEW_RETENTION), 1);
  for (const table of ['event_feedback_ratings', 'event_feedback_messages', 'event_feedback_hearts'])
    assert.equal(db.prepare('SELECT COUNT(*) n FROM ' + table).get().n, 0);
  const archived = (await call(DEV, DAN, '/api/event-reviews/feed?mode=archived')).data.items[0];
  assert.equal(archived.average, 4.5);
  assert.equal(archived.preview, null);
  const admin = (await call(DEV, ADMIN, '/api/event-reviews/admin')).data.events[0];
  assert.deepEqual([admin.count, admin.average], [1, 4.5]);
});

test('zero entries: opens without Cron; multiple starts and official races remain isolated per community', async () => {
  const T = Date.UTC(2026, 10, 20, 12),
    {db, env, call} = await setup(T);
  race(db, {id: 'empty', community: C1, starts: [T]});
  const {opens} = race(db, {
    id: 'official1',
    community: 'official',
    starts: [T, T + 3 * 3600000],
    entries: [
      [ALICE, C1, 0],
      [EVE, C2, 1]
    ]
  });
  at(T);
  assert.equal((await call(DEV, DAN, '/api/events/empty/review')).data.canVote, true);
  assert.equal((await call(DEV, DAN, '/api/events/empty/review/messages', 'POST', {comment: 'No entries'})).status, 200);
  const path = '/api/events/official1/review';
  assert.equal((await call(DEV, ALICE, path, 'PUT', {rating: 2, public: true})).status, 200);
  assert.equal((await call(OTHER, EVE, path, 'PUT', {rating: 5, public: true})).status, 200);
  assert.equal((await call(DEV, ALICE, path + '/messages', 'POST', {comment: 'Alice'})).status, 200);
  const eve = await call(OTHER, EVE, path + '/messages', 'POST', {comment: 'Eve'});
  assert.equal(eve.status, 200);
  assert.deepEqual(
    (await call(DEV, DAN, path + '/threads')).data.reviews.map(r => r.author),
    ['Alice']
  );
  assert.equal((await call(DEV, ADMIN, path + '/messages/' + eve.data.id + '/heart', 'PUT')).status, 404);
  assert.equal((await call(DEV, ADMIN, path + '/messages/' + eve.data.id + '/replies')).status, 404);
  assert.equal((await call(DEV, ADMIN, path + '/messages/' + eve.data.id, 'DELETE')).status, 404);
  assert.equal((await call(OTHER, EVE, path)).data.average, 5);
  assert.equal((await call(DEV, ALICE, path)).data.average, 2);
  assert.equal((await call(OTHER, EVE, path, 'DELETE')).status, 200);
  assert.equal((await call(OTHER, EVE, path + '/threads')).data.reviews.length, 1);
  at(opens);
  assert.equal(await solicitEventReviews(env, opens), 2);
  assert.deepEqual(
    db
      .prepare("SELECT user_id FROM notifications WHERE kind='event_review' AND event_id='official1'")
      .all()
      .map(r => r.user_id),
    [EVE]
  );
});

test('races that cannot open never hold back the next ones, and a late purge catches up in bounded passes', async () => {
  const T = Date.UTC(2026, 10, 20, 12);
  const {db, env} = await setup(T);
  // A pending start dated after the real one: SQL keeps the race, the review window is already over.
  for (let i = 0; i < 6; i++) {
    const departures = [
      {id: 'real', startsAt: T - 8 * 86400000},
      {id: 'tbd', tbd: true, startsAt: T - 86400000 + i}
    ];
    db.prepare(
      `INSERT INTO events(id,name,categories,departures,version,created_by,created_at,duration_hours,event_type,circuit,schedule_pending,format,access,rounds,duration_minutes,community_id,details,sim)
      VALUES(?,?,'["GT3"]',?,1,?,0,1,'private','spa',0,'endurance','open','[]',60,?,'{}','lmu')`
    ).run(`stuck${i}`, `Stuck ${i}`, JSON.stringify(departures), ADMIN, C1);
    db.prepare('INSERT OR IGNORE INTO participants(id,name,user_id,created_by,created_at,community_id) VALUES(?,?,?,?,0,?)').run(
      `good-p-${ALICE}`,
      'Alice',
      ALICE,
      ALICE,
      C1
    );
    db.prepare(
      `INSERT INTO registrations(id,event_id,departure_id,user_id,name,name_key,category,car,car_preferences,car_any,status,created_at,participant_id,community_id) VALUES(?,?,'real',?,'a','a','GT3','x','[]',1,'whole',0,?,?)`
    ).run(`rs${i}`, `stuck${i}`, ALICE, `good-p-${ALICE}`, C1);
  }
  race(db, {id: 'good', community: C1, starts: [T - 12 * 3600000], entries: [[ALICE, C1]]});
  assert.equal(await solicitEventReviews(env, T), 1);
  assert.ok(db.prepare("SELECT 1 FROM event_review_sessions WHERE event_id='good'").get());
  // Twelve sessions past 90 days: five per pass, the oldest first, never more.
  for (let i = 0; i < 12; i++) {
    db.prepare(
      `INSERT INTO events(id,name,categories,departures,version,created_by,created_at,duration_hours,event_type,circuit,schedule_pending,format,access,rounds,community_id,details) VALUES(?,?,'[]','[]',1,?,0,1,'private','spa',0,'endurance','open','[]',?,'{}')`
    ).run(`old${i}`, `Old ${i}`, ADMIN, C1);
    db.prepare('INSERT INTO event_review_sessions(event_id,community_id,opens_at,closes_at) VALUES(?,?,?,?)').run(
      `old${i}`,
      C1,
      T - REVIEW_RETENTION - (12 - i) * 1000,
      0
    );
  }
  assert.deepEqual(
    [
      await purgeEventDiscussions(env, T),
      await purgeEventDiscussions(env, T),
      await purgeEventDiscussions(env, T),
      await purgeEventDiscussions(env, T)
    ],
    [5, 5, 2, 0]
  );
});

test('dev only: a platform manager runs the two review passes by hand; production and other members cannot', async () => {
  const T = Date.UTC(2026, 10, 20, 12);
  const {db, call} = await setup(T);
  const {opens} = race(db, {id: 'manual', community: C1, starts: [T], entries: [[ALICE, C1]]});
  at(opens);
  assert.equal((await call(DEV, ADMIN, '/api/event-reviews/dev-run', 'POST')).status, 403, 'a community admin is not a platform manager');
  assert.equal((await call(DEV, MANAGER, '/api/event-reviews/dev-run', 'GET')).status, 405);
  assert.deepEqual((await call(DEV, MANAGER, '/api/event-reviews/dev-run', 'POST')).data, {opened: 1, archived: 0});
  assert.equal((await call(DEV, MANAGER, '/api/event-reviews/admin')).data.devRun, true);
  const prod = await setup(T, {SITE_ENV: 'production'});
  assert.equal((await prod.call(DEV, MANAGER, '/api/event-reviews/dev-run', 'POST')).status, 404);
  assert.equal((await prod.call(DEV, MANAGER, '/api/event-reviews/admin')).data.devRun, false);
});

test('batched feedback statistics are independent of feed pagination and community scoped', async () => {
  const T = Date.UTC(2026, 10, 20, 12),
    {db, call} = await setup(T);
  at(T);
  race(db, {id: 'batch-visible', community: C1, starts: [T]});
  race(db, {id: 'batch-future', community: C1, starts: [T + 3600000]});
  race(db, {id: 'batch-private', community: C2, starts: [T]});
  const path = '/api/events/batch-visible/review';
  assert.equal((await call(DEV, ALICE, path, 'PUT', {rating: 4.5, public: true})).status, 200);
  const root = await call(DEV, DAN, path + '/messages', 'POST', {comment: 'Message'});
  assert.equal(root.status, 200);
  assert.equal((await call(DEV, ALICE, path + '/messages/' + root.data.id + '/replies', 'POST', {comment: 'Réponse'})).status, 200);
  const response = await call(DEV, DAN, '/api/event-reviews/summaries?ids=batch-visible,batch-future,batch-private');
  assert.equal(response.status, 200);
  assert.deepEqual(
    response.data.items.map(x => x.id),
    ['batch-visible']
  );
  const item = response.data.items[0];
  assert.equal(item.comments, 2);
  assert.equal(item.average, 4.5);
  assert.equal(item.pending, false);
  assert.equal((await call(DEV, DAN, path)).data.comments, 2);
  assert.equal((await call(DEV, DAN, path + '/threads')).data.total, 2);
  assert.equal((await call(OTHER, EVE, '/api/event-reviews/summaries?ids=batch-visible')).data.items.length, 0);
  const feed = (await call(DEV, DAN, '/api/event-reviews/feed?mode=comments')).data.items;
  assert.equal(feed[0].id, 'batch-visible');
  assert.equal(
    (await call(DEV, DAN, '/api/event-reviews/summaries?ids=' + Array.from({length: 51}, (_, i) => 'id' + i).join(','))).status,
    400
  );
});

test('admin can remove public and legacy anonymous comments without exposing anonymous messages or deleting ratings', async () => {
  const T = Date.UTC(2026, 10, 20, 12),
    {db, call} = await setup(T);
  at(T);
  race(db, {id: 'moderation', community: C1, starts: [T]});
  const path = '/api/events/moderation/review',
    adminPath = '/api/event-reviews/admin?event=moderation';
  assert.equal((await call(DEV, ALICE, path, 'PUT', {rating: 4.5, public: true})).status, 200);
  const post = await call(DEV, ALICE, path + '/messages', 'POST', {comment: 'Public'});
  assert.equal(post.status, 200);
  const reply = await call(DEV, BOB, path + '/messages/' + post.data.id + '/replies', 'POST', {comment: 'Keep reply'});
  assert.equal(reply.status, 200);
  db.prepare('INSERT INTO event_review_sessions(event_id,community_id,opens_at,closes_at) VALUES(?,?,?,?)').run(
    'moderation',
    C1,
    T,
    T + REVIEW_WINDOW
  );
  db.prepare('INSERT INTO event_review_eligible(event_id,community_id,user_id) VALUES(?,?,?)').run('moderation', C1, ALICE);
  db.prepare(
    'INSERT INTO event_reviews(event_id,community_id,user_id,rating,comment,created_at,updated_at,public,review_key) VALUES(?,?,?,?,?,?,?,?,?)'
  ).run('moderation', C1, ALICE, 4.5, 'Legacy private', T, T, 0, 'legacy-private');
  db.prepare(
    'INSERT INTO event_feedback_messages(event_id,community_id,id,user_id,comment,public,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)'
  ).run('moderation', C1, 'course:legacy-private', ALICE, 'Legacy private', 0, T, T);
  const hidden = path + '/messages/' + encodeURIComponent('course:legacy-private');
  assert.equal((await call(DEV, BOB, adminPath)).status, 403);
  const listed = (await call(DEV, ADMIN, adminPath)).data.reviews;
  assert.equal(listed.find(r => r.key === 'course:legacy-private').author, 'Membre anonyme');
  assert.equal(
    (await call(DEV, BOB, path + '/threads')).data.reviews.some(r => r.key === 'course:legacy-private'),
    false
  );
  for (const user of [ALICE, BOB, ADMIN]) {
    assert.equal((await call(DEV, user, hidden + '/replies')).status, 404);
    assert.equal((await call(DEV, user, hidden + '/heart')).status, 404);
  }
  assert.equal((await call(DEV, ALICE, hidden, 'DELETE')).status, 404);
  assert.equal((await call(DEV, ADMIN, hidden, 'DELETE')).status, 200);
  assert.equal((await call(DEV, ADMIN, path + '/messages/' + post.data.id, 'DELETE')).status, 200);
  assert.equal(
    (await call(DEV, ADMIN, adminPath)).data.reviews.some(r => r.key === 'course:legacy-private' || r.key === post.data.id),
    false
  );
  assert.equal(db.prepare("SELECT comment FROM event_reviews WHERE review_key='legacy-private'").get().comment, '');
  assert.equal(db.prepare("SELECT user_id FROM event_feedback_messages WHERE id='course:legacy-private'").get().user_id, null);
  assert.equal((await call(DEV, BOB, path + '/messages/' + post.data.id + '/replies')).data.replies.length, 1);
  assert.equal((await call(DEV, ALICE, path)).data.average, 4.5);
});

test('published official solo discussions are private per community and available before departure', async () => {
  const T = Date.UTC(2026, 10, 20, 12),
    {db, call} = await setup(T);
  at(T);
  const modules = JSON.stringify({eventReviews: true, eventReviewsSince: T - 30 * 86400000, soloRaces: true, lmuWeeklySolo: true});
  db.prepare('UPDATE communities SET modules=? WHERE id IN (?,?)').run(modules, C1, C2);
  const week = '2026-11-24',
    race = {name: 'Sprint test', circuit: 'spa', durationMinutes: 30};
  db.prepare('INSERT INTO lmu_weekly_solo(week_start,payload,updated_at) VALUES(?,?,?)').run(
    week,
    JSON.stringify({daily: {bronze: {races: [race]}}}),
    T
  );
  const key = JSON.stringify(['lmu', week, 'bronze', 'sprint test', 'spa']);
  const path = '/api/feedback-topics/' + encodeURIComponent(key) + '/review';
  const data = await call(DEV, ALICE, path);
  assert.equal(data.status, 200);
  assert.equal(data.data.canVote, false);
  assert.equal(data.data.canReply, true);
  const posted = await call(DEV, ALICE, path + '/messages', 'POST', {comment: 'Discussion privée'});
  assert.equal(posted.status, 200);
  assert.equal((await call(DEV, BOB, path + '/threads')).data.total, 1);
  assert.equal((await call(OTHER, EVE, path + '/threads')).data.total, 0);
  assert.equal((await call(DEV, BOB, '/api/event-reviews/feed?mode=comments')).data.items[0].topic, key);
  assert.equal((await call(OTHER, EVE, '/api/event-reviews/feed?mode=comments')).data.items.length, 0);
  assert.equal((await call(OTHER, EVE, path + '/messages/' + posted.data.id + '/heart', 'PUT')).status, 404);
  assert.equal((await call(OTHER, ALICE, path + '/threads')).status, 403);
  assert.equal((await call(DEV, ALICE, path, 'PUT', {rating: 5, public: true})).status, 403);
  assert.equal(data.data.ratingStatus, 'pending');
  // No exact Daily departure is known, but members may rate during the published week.
  const start = Date.parse(week + 'T10:00:00Z');
  at(start - 1);
  assert.equal((await call(DEV, ALICE, path)).data.canVote, false);
  at(start);
  assert.equal((await call(DEV, ALICE, path)).data.canVote, true);
  assert.equal((await call(DEV, ALICE, path, 'PUT', {rating: 4.5, public: true})).status, 200);
  const review = await call(DEV, BOB, path);
  assert.equal(review.data.average, 4.5);
  assert.equal(review.data.ratingStatus, 'open');
  assert.equal((await call(OTHER, EVE, path)).data.count, 0);
  at(start + 14 * 86400000);
  assert.equal((await call(DEV, ALICE, path)).data.canVote, false);
  assert.equal((await call(DEV, ALICE, path)).data.ratingStatus, 'closed');
});
test('comments before first departure even when reminders are disabled', async () => {
  const T = Date.UTC(2026, 10, 20, 12),
    {db, call} = await setup(T);
  at(T);
  db.prepare('UPDATE communities SET modules=? WHERE id=?').run('{}', C1);
  race(db, {id: 'future', community: C1, starts: [T + 3600000]});
  const path = '/api/events/future/review';
  assert.equal((await call(DEV, ALICE, path)).data.canVote, false);
  assert.equal((await call(DEV, ALICE, path + '/messages', 'POST', {comment: 'On prépare la course'})).status, 200);
  assert.equal((await call(DEV, DAN, path + '/threads')).data.total, 1);
});

test('published event with undated departures accepts comments but not ratings', async () => {
  const T = Date.UTC(2026, 10, 20, 12),
    {db, call} = await setup(T);
  at(T);
  race(db, {id: 'pending', community: C1, starts: []});
  const path = '/api/events/pending/review';
  assert.equal((await call(DEV, ALICE, path)).data.canVote, false);
  assert.equal((await call(DEV, ALICE, path + '/messages', 'POST', {comment: 'En attente des horaires'})).status, 200);
  assert.equal((await call(DEV, DAN, path + '/threads')).data.total, 1);
  assert.equal((await call(DEV, DAN, '/api/event-reviews/feed?mode=comments')).data.items[0].id, 'pending');
});

test('comments written before the date is known stay until the race, then follow its own deadlines', async () => {
  const T = Date.parse('2026-12-22T09:00:00Z'),
    {db, env, call} = await setup(T);
  at(T);
  race(db, {id: '99999999-9999-4999-8999-999999999999', community: C1, starts: [T + 3600000]});
  db.prepare('UPDATE events SET schedule_pending=1 WHERE id=?').run('99999999-9999-4999-8999-999999999999');
  const path = '/api/events/' + '99999999-9999-4999-8999-999999999999' + '/review';
  assert.equal((await call(DEV, DAN, path + '/messages', 'POST', {comment: 'Présent'})).status, 200);
  // Still no date 90 days later: kept.
  const later = T + REVIEW_RETENTION;
  await purgeUnifiedFeedback(env, later);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM event_feedback_messages').get().n, 1);
  // Dated much later: the first comment no longer sets the end.
  const start = T + 200 * 86400000;
  db.prepare('UPDATE events SET schedule_pending=0,departures=? WHERE id=?').run(
    JSON.stringify([{id: 'x', startsAt: start}]),
    '99999999-9999-4999-8999-999999999999'
  );
  await purgeUnifiedFeedback(env, start);
  at(start + 3600000);
  const view = (await call(DEV, DAN, path)).data;
  assert.equal(view.canVote, true);
  assert.equal(view.comments, 1);
});
