import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import worker from '../server/worker.ts';
import {notify, purgeNotifications} from '../server/notifications.ts';
import {sendAlerts} from '../server/alerts.ts';
import {noticeStart, noticeText} from '../shared/notification-text.ts';
import {linkTestServer, allowCrews, setMember, ORGA_ROLE} from './fixtures/discord-server.ts';

// Notifications of the bell (migration 0043), with every migration applied and two communities.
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
    ASSETS: {fetch: async () => new Response('static')}
  };
  const jars = new Map();
  async function req(path, method = 'GET', data, actor = 'guest', extraHeaders: Record<string, string> = {}) {
    const jar = jars.get(actor) || {};
    const headers: any = {
      'CF-Connecting-IP': actor,
      Cookie: Object.entries(jar)
        .map(([k, v]) => `${k}=${v}`)
        .join('; '),
      ...extraHeaders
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
      response,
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
const race = {name: '6h SPA', circuit: 'spa', categories: ['Hypercar', 'GT3'], departures: [{date: '2090-10-15', time: '20:00'}]};
const kinds = async (req, actor) => (await req('/api/notifications', 'GET', null, actor)).data.notifications.map(item => item.kind);

test('the pilots of a start and of a crew are told what happens, never the one who does it', async () => {
  const {req, login, env, DB} = harness();
  await login(ADMIN, 'admin', 'Orga');
  await login(PILOT, 'pilot', 'Alice');
  await login(MATE, 'mate', 'Bob');
  assert.equal((await req('/api/events', 'POST', race, 'admin')).status, 201);
  let event = (await req('/api/events', 'GET', null, 'admin')).data.events[0];
  const departure = event.departures[0],
    base = `/api/events/${event.id}/departures/${departure.id}`;
  const first = await req(base + '/registrations', 'POST', {name: 'x', category: 'GT3', status: 'whole'}, 'pilot');
  assert.equal(first.status, 201, JSON.stringify(first.data));
  assert.deepEqual(await kinds(req, 'pilot'), [], 'nobody else on the start yet');
  const mate = await req(base + '/registrations', 'POST', {name: 'x', category: 'GT3', status: 'whole'}, 'mate');
  assert.equal(mate.status, 201);
  let list = (await req('/api/notifications', 'GET', null, 'pilot')).data;
  assert.equal(list.unread, 1);
  assert.deepEqual(
    {
      kind: list.notifications[0].kind,
      pilot: list.notifications[0].pilot,
      eventName: list.notifications[0].eventName,
      game: list.notifications[0].game,
      startsAt: list.notifications[0].startsAt
    },
    {kind: 'entry', pilot: 'Bob', eventName: '6h SPA', game: 'lmu', startsAt: departure.startsAt}
  );
  assert.deepEqual(await kinds(req, 'mate'), [], 'the one who enters is not told');
  // Another category on the same start: the others were already told.
  assert.equal((await req(base + '/registrations', 'POST', {name: 'x', category: 'Hypercar', status: 'whole'}, 'mate')).status, 201);
  assert.deepEqual(await kinds(req, 'pilot'), ['entry']);
  // A crew: the pilot who joins tells its pilots; the one who leaves too.
  const crew = await req(base + '/crews', 'POST', {name: 'Les Tondeuz', category: 'GT3'}, 'pilot');
  assert.equal(crew.status, 201);
  let crewRow = (await req('/api/events', 'GET', null, 'pilot')).data.events[0].departures[0].crews[0];
  assert.equal(
    (
      await req(
        `/api/crews/${crew.data.id}/members`,
        'POST',
        {registrationId: mate.data.id, version: crewRow.version, selfJoin: true},
        'mate'
      )
    ).status,
    200
  );
  list = (await req('/api/notifications', 'GET', null, 'pilot')).data;
  assert.equal(list.notifications[0].kind, 'crew_join');
  assert.equal(list.notifications[0].crewName, 'Les Tondeuz');
  assert.equal(list.notifications[0].pilot, 'Bob');
  crewRow = (await req('/api/events', 'GET', null, 'pilot')).data.events[0].departures[0].crews[0];
  assert.equal((await req(`/api/crews/${crew.data.id}/members/${mate.data.id}`, 'DELETE', {version: crewRow.version}, 'mate')).status, 200);
  assert.equal((await kinds(req, 'pilot'))[0], 'crew_leave');
  // The crew gets a car: its pilots are told, not when only its name changes.
  crewRow = (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures[0].crews[0];
  assert.equal(
    (
      await req(
        `/api/crews/${crew.data.id}`,
        'PATCH',
        {name: 'Les Tondeuz', category: 'GT3', car: 'Ferrari 296 LMGT3', version: crewRow.version},
        'admin'
      )
    ).status,
    200
  );
  list = (await req('/api/notifications', 'GET', null, 'pilot')).data;
  assert.deepEqual(
    {kind: list.notifications[0].kind, car: list.notifications[0].car, by: list.notifications[0].by},
    {kind: 'crew_car', car: 'Ferrari 296 LMGT3', by: 'Orga'}
  );
  crewRow = (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures[0].crews[0];
  assert.equal(
    (
      await req(
        `/api/crews/${crew.data.id}`,
        'PATCH',
        {name: 'Tondeuz', category: 'GT3', car: 'Ferrari 296 LMGT3', version: crewRow.version},
        'admin'
      )
    ).status,
    200
  );
  assert.equal((await kinds(req, 'pilot')).filter(kind => kind === 'crew_car').length, 1);
  // Marking the crew entered in the game tells its pilots once; taking it back tells nobody.
  crewRow = (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures[0].crews[0];
  assert.equal(
    (await req(`/api/crews/${crew.data.id}`, 'PATCH', {gameEntered: true, singlePilotConfirmed: true, version: crewRow.version}, 'admin'))
      .status,
    200
  );
  list = (await req('/api/notifications', 'GET', null, 'pilot')).data;
  assert.equal(list.notifications[0].kind, 'crew_entered');
  assert.equal(list.notifications[0].crewName, 'Tondeuz');
  assert.equal(noticeText(list.notifications[0]), 'Ton équipage Tondeuz est inscrit dans LMU');
  assert.equal(noticeText({kind: 'crew_entered', crewName: 'Apex', game: 'iracing'}), 'Ton équipage Apex est inscrit dans iRacing');
  assert.equal((await kinds(req, 'admin')).filter(kind => kind === 'crew_entered').length, 0);
  crewRow = (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures[0].crews[0];
  assert.equal((await req(`/api/crews/${crew.data.id}`, 'PATCH', {gameEntered: false, version: crewRow.version}, 'admin')).status, 200);
  assert.equal((await kinds(req, 'pilot')).filter(kind => kind === 'crew_entered').length, 1);
  // Bell opened: everything read.
  assert.equal((await req('/api/notifications/read', 'POST', {}, 'pilot')).status, 200);
  assert.equal((await req('/api/notifications', 'GET', null, 'pilot')).data.unread, 0);
  // The race changes its start: every pilot entered is told, not the organizer who changed it.
  event = (await req('/api/events', 'GET', null, 'admin')).data.events[0];
  assert.equal((await req(`/api/events/${event.id}`, 'PATCH', {...event, name: '6h de Spa'}, 'admin')).status, 200);
  for (const actor of ['pilot', 'mate']) {
    const item = (await req('/api/notifications', 'GET', null, actor)).data.notifications[0];
    assert.equal(item.kind, 'race_changed');
    assert.deepEqual(item.changes, ['name']);
    assert.equal(item.eventName, '6h de Spa');
  }
  assert.deepEqual(await kinds(req, 'admin'), []);
  // Nothing to tell when nothing that matters changed.
  event = (await req('/api/events', 'GET', null, 'admin')).data.events[0];
  assert.equal((await req(`/api/events/${event.id}`, 'PATCH', {...event}, 'admin')).status, 200);
  assert.equal((await kinds(req, 'mate')).filter(kind => kind === 'race_changed').length, 1);
  // An organizer takes a pilot off: he is told.
  const entry = (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures[0].availability.find(reg => reg.name === 'Bob');
  assert.equal((await req(`/api/registrations/${entry.id}`, 'DELETE', {version: entry.version}, 'admin')).status, 200);
  assert.equal((await kinds(req, 'mate'))[0], 'removed_by');
  // The race is deleted: its pilots are told; the notification stays without the race.
  event = (await req('/api/events', 'GET', null, 'admin')).data.events[0];
  assert.equal((await req(`/api/events/${event.id}`, 'DELETE', {version: event.version}, 'admin')).status, 200);
  assert.equal((await kinds(req, 'pilot'))[0], 'race_deleted');
  // Vision pilote: one bell on every address. On another of his communities' sites, they are there too.
  env.COMMUNITY = 'commu-test';
  assert.equal((await kinds(req, 'pilot'))[0], 'race_deleted');
  // Seen from this other site, a notification of his first community leads to its address.
  const there = (await req('/api/notifications', 'GET', null, 'pilot')).data.notifications[0];
  assert.ok(there.site?.url && there.site.shortName);
  // Without « Accès » in a community, its notifications never show, whatever the address.
  DB.db.prepare("UPDATE community_role_permissions SET permissions='[]' WHERE community_id=?").run(DEV);
  assert.deepEqual(await kinds(req, 'pilot'), []);
  assert.equal((await req('/api/notifications', 'GET', null, 'guest')).status, 401);
});

test('a notification never stops the action, and old ones go', async () => {
  const broken: any = {
    DB: {
      prepare() {
        throw new Error('no such table: notifications');
      }
    }
  };
  const realError = console.error;
  console.error = () => {};
  try {
    assert.equal(await notify(broken, [{user_id: PILOT, community_id: DEV}], 'entry', {id: 'e', name: 'Race'}), 0);
  } finally {
    console.error = realError;
  }
  const {DB} = harness();
  DB.db.prepare("INSERT INTO users(id,name,created_at) VALUES(?,'Alice',0)").run(PILOT);
  const old = Math.floor(Date.now() / 1000) - 31 * 86400;
  DB.db
    .prepare(
      "INSERT INTO notifications(id,user_id,community_id,kind,data,created_at) VALUES('old',?,?,'entry','{}',?),('new',?,?,'entry','{}',?)"
    )
    .run(PILOT, DEV, old, PILOT, DEV, old + 2 * 86400);
  await purgeNotifications({DB: DB as any} as any);
  assert.deepEqual(
    DB.db
      .prepare('SELECT id FROM notifications')
      .all()
      .map(row => row.id),
    ['new']
  );
});

test('unread count reuses complete visible lists but includes older unread notifications on full pages', async () => {
  const {DB, req, login} = harness();
  await login(PILOT, 'pilot', 'Alice');
  const reads = [],
    originalPrepare = DB.prepare.bind(DB);
  DB.prepare = sql => {
    reads.push(sql);
    return originalPrepare(sql);
  };
  const insert = DB.db.prepare(
    "INSERT INTO notifications(id,user_id,community_id,official,kind,data,created_at,read_at) VALUES(?,?,?,?,'entry','{}',?,?)"
  );
  const countReads = () => reads.filter(sql => sql.includes('SELECT COUNT(DISTINCT ')).length;
  async function check(size, unread, queries) {
    reads.length = 0;
    const r = await req('/api/notifications', 'GET', null, 'pilot');
    assert.equal(r.status, 200);
    assert.equal(r.data.notifications.length, size);
    assert.equal(r.data.unread, unread);
    assert.equal(countReads(), queries);
    return r.data.notifications;
  }
  await check(0, 0, 0);
  // A notification of a community where he has no « Accès » must not affect the count, even for official races.
  DB.db.prepare("UPDATE community_role_permissions SET permissions='[]' WHERE community_id=?").run(TEST);
  insert.run('hidden', PILOT, TEST, 0, 999, null);
  insert.run('hidden-official', PILOT, TEST, 1, 998, null);
  // An old official notification from an accessible community remains counted and paginated normally.
  insert.run('official', PILOT, DEV, 1, 1, null);
  for (let i = 2; i <= 29; i++) insert.run('notice-' + i, PILOT, DEV, 0, i, i % 2 === 0 ? i : null);
  await check(29, 15, 0);
  insert.run('notice-30', PILOT, DEV, 0, 30, 30);
  await check(30, 15, 1);
  insert.run('notice-31', PILOT, DEV, 0, 31, 31);
  const items = await check(30, 15, 1);
  assert.equal(
    items.some(item => item.id === 'hidden-official'),
    false,
    'official notice from a community without access stays hidden'
  );
  assert.equal(
    items.some(item => item.id === 'official'),
    false,
    'old unread item is outside the visible page'
  );
  assert.equal(items.filter(item => !item.read).length, 14);
  assert.equal((await req('/api/notifications/read', 'POST', {}, 'pilot')).status, 200);
  await check(30, 0, 1);
  assert.equal(DB.db.prepare("SELECT read_at FROM notifications WHERE id='hidden'").get().read_at, null);
  assert.equal(DB.db.prepare("SELECT read_at FROM notifications WHERE id='hidden-official'").get().read_at, null);
});

test('the sign-ups of a race make one line, back up and unread with each new pilot (Nathan 2026-12-24)', async () => {
  const {env, req, login} = harness();
  await login(PILOT, 'pilot', 'Alice');
  const spa = {id: 'spa', name: '6h de Spa', circuit: 'spa'},
    monza = {id: 'monza', name: 'Monza', circuit: 'monza'},
    to = [{user_id: PILOT, community_id: DEV}],
    start = {startsAt: Date.parse('2090-10-15T18:00:00Z')},
    list = async () => (await req('/api/notifications', 'GET', null, 'pilot')).data;
  await notify(env, to, 'entry', spa, {departure: start, pilot: 'Bob', category: 'GT3'});
  let {notifications, unread} = await list();
  assert.equal(noticeText(notifications[0]), 'Bob s’est inscrit sur ton départ en GT3');
  // The same pilot in another category counts once.
  await notify(env, to, 'entry', spa, {departure: start, pilot: 'Bob', category: 'Hypercar'});
  await notify(env, to, 'entry', spa, {departure: start, pilot: 'Zoé'});
  ({notifications, unread} = await list());
  assert.deepEqual([notifications.length, unread, notifications[0].others, notifications[0].startsAt], [1, 1, 0, start.startsAt]);
  assert.match(noticeText(notifications[0]), /^(Bob et Zoé|Zoé et Bob) se sont inscrits sur ta course$/);
  await req('/api/notifications/read', 'POST', {}, 'pilot');
  assert.deepEqual([(await list()).unread, (await list()).notifications[0].read], [0, true]);
  await notify(env, to, 'crew_join', monza, {pilot: 'Max', crewName: 'A'});
  for (let i = 0; i < 40; i++) await notify(env, to, 'entry', spa, {departure: {startsAt: start.startsAt + 3600_000}, pilot: `P${i}`});
  ({notifications, unread} = await list());
  assert.deepEqual(notifications.map(item => item.kind).sort(), ['crew_join', 'entry'], 'forty sign-ups hide nothing');
  const line = notifications.find(item => item.kind === 'entry');
  assert.deepEqual([unread, line.read, line.pilots.length, line.others], [2, false, 2, 40]);
  assert.equal(line.startsAt, undefined, 'two starts on one line: no hour');
  assert.match(noticeText(line), / et 40 autres se sont inscrits sur ta course$/);
});

test('« À faire » stays only while an answer is awaited', async () => {
  const {DB, env, req, login} = harness();
  await login(ADMIN, 'admin', 'Orga');
  await login(PILOT, 'pilot', 'Alice');
  assert.equal((await req('/api/events', 'POST', race, 'admin')).status, 201);
  const event = (await req('/api/events', 'GET', null, 'admin')).data.events[0],
    departure = event.departures[0],
    base = `/api/events/${event.id}/departures/${departure.id}`;
  const todo = async actor =>
    (await req('/api/notifications', 'GET', null, actor)).data.notifications.filter(item => item.todo).map(item => item.kind);
  const entry = await req(base + '/registrations', 'POST', {name: 'x', category: 'GT3', status: 'whole'}, 'pilot');
  assert.equal(entry.status, 201);
  const me = [{user_id: PILOT, community_id: DEV}],
    row = {id: event.id, name: event.name, circuit: 'spa', community_id: DEV};
  // A crew request, until it is handled.
  DB.db
    .prepare(
      "INSERT INTO crew_requests(id,community_id,event_id,departure_id,user_id,name,category,created_at) VALUES('q',?,?,?,?,'Les Bleus','GT3',0)"
    )
    .run(DEV, event.id, departure.id, DB.db.prepare('SELECT user_id FROM participants WHERE user_id IS NOT NULL').get().user_id);
  await notify(env, me, 'crew_request', row, {pilot: 'Bob', crewName: 'Les Bleus', departureId: departure.id});
  assert.deepEqual(await todo('pilot'), ['crew_request']);
  DB.db.exec("UPDATE crew_requests SET status='accepted'");
  assert.deepEqual(await todo('pilot'), []);
  // A review, until it closes.
  await notify(env, me, 'event_review', row);
  DB.db.prepare("UPDATE communities SET modules=json_set(modules,'$.eventReviews',1) WHERE id=?").run(DEV);
  const session = DB.db.prepare('INSERT OR REPLACE INTO event_review_sessions(event_id,community_id,opens_at,closes_at) VALUES(?,?,0,?)');
  session.run(event.id, DEV, Date.now() + 60_000);
  assert.deepEqual(await todo('pilot'), ['event_review']);
  session.run(event.id, DEV, Date.now() - 60_000);
  assert.deepEqual(await todo('pilot'), []);
  // A time to choose, until the pilot has one.
  await notify(env, me, 'choose_departure', row);
  assert.deepEqual(await todo('pilot'), []);
  const waiting = {...departure, id: 'attente', tbd: true};
  DB.db.prepare('UPDATE events SET departures=? WHERE id=?').run(JSON.stringify([departure, waiting]), event.id);
  DB.db.prepare("UPDATE registrations SET departure_id='attente' WHERE event_id=?").run(event.id);
  assert.deepEqual(await todo('pilot'), ['choose_departure']);
  // His crew's time is its manager's to choose, not his.
  DB.db.exec("DELETE FROM notifications WHERE kind='choose_departure'");
  await notify(env, me, 'choose_departure', row, {crewName: 'Les Bleus'});
  assert.deepEqual(await todo('pilot'), []);
  await notify(env, me, 'choose_departure', row, {crewName: 'Les Bleus', manage: true});
  assert.deepEqual(await todo('pilot'), []);
  DB.db
    .prepare(
      "INSERT INTO crews(id,event_id,departure_id,community_id,name,category,created_at) VALUES('c',?,'attente',?,'Les Bleus','GT3',0)"
    )
    .run(event.id, DEV);
  assert.deepEqual(await todo('pilot'), ['choose_departure']);
});

test('the messages are short, and the hours written as on the calendar', () => {
  assert.equal(noticeText({kind: 'race_reminder', crewName: 'Apex #7'}), 'Départ dans moins de 24 h avec Apex #7');
  assert.equal(noticeText({kind: 'race_reminder'}), 'Départ dans moins de 24 h');
  assert.equal(noticeText({kind: 'event_review'}), 'C’est fini : donne ton avis');
  assert.equal(noticeText({kind: 'race_official'}), 'La course est devenue officielle');
  assert.equal(noticeText({kind: 'choose_departure'}), 'Choisis ton horaire');
  assert.equal(noticeText({kind: 'entry', pilots: ['Alex', 'Sami'], others: 1}), 'Alex, Sami et 1 autre se sont inscrits sur ta course');
  assert.equal(noticeStart({kind: 'entry', startsAt: Date.parse('2026-12-26T20:00:00Z')}), 'sam. 26 déc. 21h');
  assert.equal(noticeStart({kind: 'entry', startsAt: Date.parse('2026-12-26T08:30:00Z')}), 'sam. 26 déc. 9h30');
});

test('GET /api/notifications returns an ETag and answers 304 when nothing changed', async () => {
  const {req, login} = harness();
  await login(PILOT, 'pilot', 'Alice');
  const first = await req('/api/notifications', 'GET', null, 'pilot');
  assert.equal(first.status, 200);
  const tag = first.response.headers.get('ETag');
  assert.ok(tag && tag.startsWith('W/"n-'));
  const unchanged = await req('/api/notifications', 'GET', null, 'pilot', {'If-None-Match': tag});
  assert.equal(unchanged.status, 304);
  assert.equal(unchanged.response.headers.get('ETag'), tag);
});

test('composing a crew defers and merges rename/car into one crew_added, flushes on gameEntered, and cancels silently (D5)', async () => {
  const {DB, env, req, login} = harness();
  await login(ADMIN, 'admin', 'Orga');
  await login(PILOT, 'pilot', 'Alice');
  await login(MATE, 'mate', 'Bob');
  const pilotId = DB.db.prepare("SELECT id FROM users WHERE name='Alice'").get().id;
  DB.db
    .prepare("INSERT INTO alert_channels(id,user_id,kind,address,site,created_at) VALUES('ch-pilot',?,'discord','123456789012345678',?,0)")
    .run(pilotId, ROOT);
  assert.equal((await req('/api/events', 'POST', race, 'admin')).status, 201);
  const event = (await req('/api/events', 'GET', null, 'admin')).data.events[0];
  const departure = event.departures[0];
  const base = `/api/events/${event.id}/departures/${departure.id}`;
  const alice = await req(base + '/registrations', 'POST', {name: 'Alice', category: 'GT3', status: 'whole'}, 'pilot');
  const bob = await req(base + '/registrations', 'POST', {name: 'Bob', category: 'GT3', status: 'whole'}, 'mate');
  assert.equal(alice.status, 201);
  assert.equal(bob.status, 201);
  // Clear entry notifications so only crew notifications are inspected.
  DB.db.exec('DELETE FROM notifications');

  // 1. Create with composing: true -> rename -> set car
  const crew = await req(
    base + '/crews',
    'POST',
    {name: 'Équipage 1', category: 'GT3', car: '', join: false, registrationIds: [alice.data.id], composing: true},
    'admin'
  );
  assert.equal(crew.status, 201);
  let crewRow = (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures[0].crews.find(c => c.id === crew.data.id);
  assert.equal(
    (await req(`/api/crews/${crew.data.id}`, 'PATCH', {name: 'Team Dune #92', category: 'GT3', car: '', version: crewRow.version}, 'admin'))
      .status,
    200
  );
  crewRow = (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures[0].crews.find(c => c.id === crew.data.id);
  assert.equal(
    (
      await req(
        `/api/crews/${crew.data.id}`,
        'PATCH',
        {name: 'Team Dune #92', category: 'GT3', car: 'Ferrari 296 LMGT3', version: crewRow.version},
        'admin'
      )
    ).status,
    200
  );

  // Hidden during grace period, mark-as-read does not consume it, and sendAlerts skips it.
  let list = (await req('/api/notifications', 'GET', null, 'pilot')).data;
  assert.equal(list.notifications.length, 0);
  assert.equal(list.unread, 0);
  assert.equal((await req('/api/notifications/read', 'POST', {}, 'pilot')).status, 200);
  assert.equal(await sendAlerts(env), 0);
  const rawPending = DB.db.prepare("SELECT read_at, data FROM notifications WHERE kind='crew_added'").all();
  assert.equal(rawPending.length, 1);
  assert.equal(rawPending[0].read_at, null);

  // Once readyAt expires, a single merged crew_added shows final name and car, without duplicate crew_car.
  DB.db
    .prepare("UPDATE notifications SET data=json_set(data,'$.readyAt',?) WHERE kind='crew_added'")
    .run(Math.floor(Date.now() / 1000) - 1);
  list = (await req('/api/notifications', 'GET', null, 'pilot')).data;
  assert.equal(list.unread, 1);
  assert.deepEqual(
    list.notifications.map(item => item.kind),
    ['crew_added']
  );
  assert.equal(list.notifications[0].crewName, 'Team Dune #92');
  assert.equal(list.notifications[0].car, 'Ferrari 296 LMGT3');
  assert.equal(noticeText(list.notifications[0]), 'Orga t’a ajouté à l’équipage Team Dune #92 (Ferrari 296 LMGT3)');

  // 2. Add Bob with composing: true -> remove Bob during grace period -> 0 notifications for Bob.
  DB.db.exec('DELETE FROM notifications');
  crewRow = (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures[0].crews.find(c => c.id === crew.data.id);
  assert.equal(
    (
      await req(
        `/api/crews/${crew.data.id}/members`,
        'POST',
        {registrationId: bob.data.id, version: crewRow.version, composing: true},
        'admin'
      )
    ).status,
    200
  );
  crewRow = (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures[0].crews.find(c => c.id === crew.data.id);
  assert.equal((await req(`/api/crews/${crew.data.id}/members/${bob.data.id}`, 'DELETE', {version: crewRow.version}, 'admin')).status, 200);
  assert.deepEqual(await kinds(req, 'mate'), []);

  // 3. Create with composing: true -> delete crew during grace period -> 0 notifications for Bob.
  DB.db.exec('DELETE FROM notifications');
  const temp = await req(
    base + '/crews',
    'POST',
    {name: 'Équipage 2', category: 'GT3', car: '', join: false, registrationIds: [bob.data.id], composing: true},
    'admin'
  );
  assert.equal(temp.status, 201);
  const tempRow = (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures[0].crews.find(c => c.id === temp.data.id);
  assert.equal((await req(`/api/crews/${temp.data.id}`, 'DELETE', {version: tempRow.version}, 'admin')).status, 200);
  assert.deepEqual(await kinds(req, 'mate'), []);

  // 4. gameEntered=true flushes pending crew_added immediately.
  DB.db.exec('DELETE FROM notifications');
  const entered = await req(
    base + '/crews',
    'POST',
    {name: 'Équipage 3', category: 'GT3', car: '', join: false, registrationIds: [bob.data.id], composing: true},
    'admin'
  );
  assert.equal(entered.status, 201);
  assert.deepEqual(await kinds(req, 'mate'), []);
  const enteredRow = (await req('/api/events', 'GET', null, 'admin')).data.events[0].departures[0].crews.find(
    c => c.id === entered.data.id
  );
  assert.equal(
    (
      await req(
        `/api/crews/${entered.data.id}`,
        'PATCH',
        {gameEntered: true, singlePilotConfirmed: true, version: enteredRow.version},
        'admin'
      )
    ).status,
    200
  );
  assert.deepEqual((await kinds(req, 'mate')).sort(), ['crew_added', 'crew_entered']);
});

test('a pilot who leaves the race during the grace period is never told he joined the crew', async () => {
  const {DB, req, login} = harness();
  await login(ADMIN, 'admin', 'Orga');
  await login(PILOT, 'pilot', 'Alice');
  await login(MATE, 'mate', 'Bob');
  assert.equal((await req('/api/events', 'POST', race, 'admin')).status, 201);
  const event = (await req('/api/events', 'GET', null, 'admin')).data.events[0];
  const base = `/api/events/${event.id}/departures/${event.departures[0].id}`;
  const pending = () => DB.db.prepare("SELECT COUNT(*) n FROM notifications WHERE kind='crew_added'").get().n;
  const version = entry => DB.db.prepare('SELECT version FROM registrations WHERE id=?').get(entry).version;
  const leave = [
    entry => req(`/api/registrations/${entry}`, 'DELETE', {version: version(entry)}, 'pilot'),
    entry => req(`/api/races/${event.id}/entries`, 'PUT', {name: 'Alice', remove: [{id: entry, version: version(entry)}]}, 'pilot')
  ];
  const bob = (await req(base + '/registrations', 'POST', {name: 'Bob', category: 'GT3', status: 'whole'}, 'mate')).data.id;
  for (const [index, quit] of leave.entries()) {
    const entry = (await req(base + '/registrations', 'POST', {name: 'Alice', category: 'GT3', status: 'whole'}, 'pilot')).data.id;
    DB.db.exec('DELETE FROM notifications');
    const pilots = index ? [entry] : [entry, bob];
    const body = {name: `Équipage ${index}`, category: 'GT3', car: '', join: false, registrationIds: pilots, composing: true};
    assert.equal((await req(base + '/crews', 'POST', body, 'admin')).status, 201);
    assert.equal(pending(), pilots.length);
    assert.equal((await quit(entry)).status, 200);
    // Only his own message goes: Bob is still told.
    assert.equal(pending(), pilots.length - 1);
  }
});
