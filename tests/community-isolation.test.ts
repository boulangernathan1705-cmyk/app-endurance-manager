import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import app from '../server/worker-with-migrations.ts';

// Direct API calls with the ids of another community's private data, by an admin with every right in his own
// community: nothing is read, changed or deleted (IDOR). Official races stay shared, their private parts do not.
const A = 'https://commu-dev.endurance-manager.app',
  B = 'https://commu-test.endurance-manager.app';
const CA = 'e0a1c0de-0000-4000-8000-000000000001',
  CB = 'c-test',
  GA = '900000000000000001',
  GB = '900000000000000091';
const MALLORY = '300000000000000001',
  BOBBY = '300000000000000002';
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const EV = uuid(1),
  DEP = uuid(2),
  REG = uuid(3),
  CREW = uuid(4),
  REQ = uuid(5),
  NOTE = uuid(6),
  PERIOD = uuid(7),
  OFF = uuid(8),
  ODEP = uuid(9),
  OREG = uuid(10),
  OCREW = uuid(11);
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
    db = DB.db,
    future = Date.now() + 7 * 86400000,
    modules = JSON.stringify({soloRaces: true, combos: true, eventReviews: true});
  db.prepare('UPDATE communities SET discord_guild_id=?,modules=? WHERE id=?').run(GA, modules, CA);
  db.prepare('INSERT INTO communities(id,slug,name,short_name,discord_guild_id,modules,created_at) VALUES(?,?,?,?,?,?,0)').run(
    CB,
    'commu-test',
    'Commu Test',
    'TEST',
    GB,
    modules
  );
  const all = '["access","endurance","solo_open","solo_safe","crews","combos","admin","manage_registrations","create_race","manage_races"]';
  db.prepare('INSERT INTO community_role_permissions(community_id,discord_role_id,permissions,updated_at) VALUES(?,?,?,0),(?,?,?,0)').run(
    CA,
    GA,
    all,
    CB,
    GB,
    all
  );
  const tokens = {};
  for (const [user, community] of [
    [MALLORY, CA],
    [BOBBY, CB]
  ]) {
    db.prepare('INSERT INTO users(id,name,created_at) VALUES(?,?,0)').run(user, user === MALLORY ? 'Mallory' : 'Bobby');
    tokens[user] = user.repeat(4).slice(0, 64);
    db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(await sha(tokens[user]), user, 4102444800);
    db.prepare(
      "INSERT INTO memberships(community_id,user_id,discord_roles,status,checked_at,created_at) VALUES(?,?,'[]','member',4102444800,0)"
    ).run(community, user);
  }
  const event = (id, dep, community) =>
    db
      .prepare(
        `INSERT INTO events(id,name,categories,departures,version,created_by,created_at,duration_hours,event_type,circuit,schedule_pending,format,access,rounds,duration_minutes,community_id,details,sim)
    VALUES(?,?,'["GT3"]',?,1,?,0,6,'private','spa',0,'endurance','open','[]',360,?,'{}','lmu')`
      )
      .run(id, `Secret ${id}`, JSON.stringify([{id: dep, startsAt: future}]), BOBBY, community);
  event(EV, DEP, CB);
  event(OFF, ODEP, 'official');
  db.prepare('INSERT INTO participants(id,name,user_id,created_by,created_at,community_id) VALUES(?,?,?,?,0,?)').run(
    'pb',
    'Bobby',
    BOBBY,
    BOBBY,
    CB
  );
  const reg = (id, ev, dep) =>
    db
      .prepare(
        `INSERT INTO registrations(id,event_id,departure_id,user_id,owner_user_id,name,name_key,category,car,car_preferences,car_any,status,created_at,participant_id,community_id)
    VALUES(?,?,?,?,?,'Bobby','bobby','GT3','BMW M4','[]',1,'whole',0,'pb',?)`
      )
      .run(id, ev, dep, BOBBY, BOBBY, CB);
  reg(REG, EV, DEP);
  reg(OREG, OFF, ODEP);
  const crew = (id, ev, dep) => {
    db.prepare(
      `INSERT INTO crews(id,event_id,departure_id,name,category,car,version,created_at,locked,owner_user_id,community_id) VALUES(?,?,?,'Team B','GT3','BMW M4',1,0,0,?,?)`
    ).run(id, ev, dep, BOBBY, CB);
  };
  crew(CREW, EV, DEP);
  crew(OCREW, OFF, ODEP);
  db.prepare('INSERT INTO crew_members(registration_id,crew_id) VALUES(?,?),(?,?)').run(REG, CREW, OREG, OCREW);
  db.prepare(
    `INSERT INTO crew_requests(id,community_id,event_id,departure_id,user_id,name,category,registration_ids,status,created_at) VALUES(?,?,?,?,?,'Req','GT3','[]','pending',0)`
  ).run(REQ, CB, EV, DEP, BOBBY);
  db.prepare(
    `INSERT INTO combo_notes(id,community_id,track,car,user_id,body,created_at,updated_at,theme,pinned) VALUES(?,?,'Spa','BMW M4',?,'secret setup',0,0,'setup',0)`
  ).run(NOTE, CB, BOBBY);
  db.prepare(
    `INSERT INTO combo_periods(id,community_id,kind,name,track,starts_at,created_by,created_at) VALUES(?,?,'version','Patch B',NULL,0,?,0)`
  ).run(PERIOD, CB, BOBBY);
  db.prepare(
    `INSERT INTO notifications(id,user_id,community_id,official,kind,event_id,data,created_at) VALUES('nb',?,?,0,'entry',?,'{"eventName":"Secret"}',0)`
  ).run(BOBBY, CB, EV);
  const env: any = {
    DB,
    APP_ORIGIN: A,
    BASE_DOMAIN: 'endurance-manager.app',
    SITE_ENV: 'development',
    COMMUNITY: 'commu-dev',
    DISCORD_CLIENT_ID: 'id',
    DISCORD_CLIENT_SECRET: 's',
    ASSETS: {fetch: async () => new Response('static')}
  };
  async function call(site, user, path, method: any = 'GET', data?, extra = {}) {
    const headers: any = {...extra, 'CF-Connecting-IP': '10.0.0.1', Cookie: `__Secure-em_dev_session=${tokens[user]}`};
    if (method !== 'GET') {
      headers.Origin = site;
      headers['Content-Type'] = 'application/json';
    }
    const response = await app.fetch(
      new Request(site + path, {method, headers, body: method === 'GET' ? undefined : JSON.stringify(data || {})}),
      env,
      {waitUntil() {}} as any
    );
    return {status: response.status, text: await response.text()};
  }
  return {db, call, env};
}
const snapshot = db =>
  ['events', 'registrations', 'crews', 'crew_members', 'crew_requests', 'combo_notes', 'combo_periods', 'notifications'].map(table =>
    JSON.stringify(db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all())
  );

test('an admin of another community cannot read or change a private race, its entries, crews, requests, memo or bell', async () => {
  const {db, call} = await setup();
  const before = snapshot(db);
  const attempts = [
    ['GET', `/api/events/${EV}/review`],
    ['PUT', `/api/events/${EV}`, {name: 'pwned', version: 1}],
    ['DELETE', `/api/events/${EV}`, {version: 1}],
    ['POST', `/api/events/${EV}/departures/${DEP}/registrations`, {name: 'x', category: 'GT3', status: 'whole'}],
    ['PATCH', `/api/registrations/${REG}`, {version: 1, name: 'x', category: 'GT3', status: 'whole'}],
    ['DELETE', `/api/registrations/${REG}`, {version: 1}],
    ['PATCH', `/api/registrations/${REG}/departure`, {version: 1, departureId: DEP}],
    ['POST', `/api/crews/${CREW}/members`, {version: 1, registrationId: REG}],
    ['PATCH', `/api/crews/${CREW}`, {version: 1, name: 'pwned'}],
    ['DELETE', `/api/crews/${CREW}`, {version: 1}],
    ['POST', `/api/crew-requests/${REQ}/refuse`, {}],
    ['POST', `/api/crew-requests/${REQ}/cancel`, {}],
    ['PATCH', `/api/combos/notes/${NOTE}`, {body: 'pwned'}],
    ['DELETE', `/api/combos/notes/${NOTE}`],
    ['DELETE', `/api/combos/periods/${PERIOD}`],
    ['GET', `/api/combos/sheet?track=Spa&car=BMW%20M4`],
    ['GET', `/api/combos/crew?id=${CREW}`],
    ['PATCH', `/api/crews/${OCREW}`, {version: 1, name: 'pwned'}],
    ['DELETE', `/api/crews/${OCREW}`, {version: 1}],
    ['DELETE', `/api/registrations/${OREG}`, {version: 1}],
    ['POST', '/api/notifications/read', {}]
  ];
  for (const [method, path, data] of attempts) {
    const {status, text} = await call(A, MALLORY, path, method, data);
    assert.ok(
      status >= 400 || ['/api/notifications/read', `/api/combos/sheet?track=Spa&car=BMW%20M4`].includes(path as any),
      `${method} ${path} answered ${status}`
    );
    assert.doesNotMatch(text, /secret setup|Secret |Bobby|Team B|Patch B/, `${method} ${path} leaks: ${text.slice(0, 200)}`);
  }
  // Official race: shared, but another community's entry and crew are neither shown nor editable.
  const list = await call(A, MALLORY, '/api/events');
  assert.equal(list.status, 200);
  assert.doesNotMatch(list.text, /Team B|Bobby|Secret 00000000-0000-4000-8000-000000000001/);
  assert.match(list.text, new RegExp(OFF), 'the official race itself is shared');
  assert.doesNotMatch((await call(A, MALLORY, '/api/notifications')).text, /Secret/);
  // His own session on the other community's site: not a member.
  for (const path of [
    '/api/events',
    `/api/combos/sheet?track=Spa&car=BMW%20M4`,
    '/api/notifications',
    '/api/participants',
    '/api/community/settings'
  ])
    assert.equal((await call(B, MALLORY, path)).status, 403, path);
  assert.deepEqual(snapshot(db), before, 'nothing of community B changed');
  // Control: the owner still reaches his data on his site.
  assert.equal((await call(B, BOBBY, `/api/combos/notes/${NOTE}`, 'PATCH', {body: 'mine'})).status, 200);
});

test('roles nobody could check for a week no longer open a community from another address', async () => {
  const {db, call} = await setup(),
    now = Math.floor(Date.now() / 1000);
  db.prepare("INSERT INTO memberships(community_id,user_id,discord_roles,status,checked_at,created_at) VALUES(?,?,'[]','member',?,0)").run(
    CB,
    MALLORY,
    now - 86400
  );
  const races = async () => JSON.parse((await call(A, MALLORY, '/api/events?everywhere=1')).text).events;
  const entries = list => list.find(event => event.id === OFF).departures[0].availability.length;
  let list = await races();
  assert.ok(list.some(event => event.id === EV));
  assert.equal(entries(list), 1);
  db.prepare('UPDATE memberships SET checked_at=? WHERE community_id=? AND user_id=?').run(now - 8 * 86400, CB, MALLORY);
  list = await races();
  assert.ok(!list.some(event => event.id === EV));
  assert.equal(entries(list), 0);
});

test('an admin enters the members of his community only, and keeps nothing on them once he is no longer admin', async () => {
  const {db, call} = await setup(),
    race = uuid(20),
    start = uuid(21),
    MATE = '300000000000000003';
  db.prepare(
    `INSERT INTO events(id,name,categories,departures,version,created_by,created_at,duration_hours,event_type,circuit,schedule_pending,format,access,rounds,duration_minutes,community_id,details,sim)
    VALUES(?,'Race A','["GT3","LMP2"]',?,1,?,0,6,'private','spa',0,'endurance','open','[]',360,?,'{}','lmu')`
  ).run(race, JSON.stringify([{id: start, startsAt: Date.now() + 5 * 86400000}]), MALLORY, CA);
  db.prepare('INSERT INTO users(id,name,created_at) VALUES(?,?,0)').run(MATE, 'Mate');
  db.prepare(
    "INSERT INTO memberships(community_id,user_id,discord_roles,status,checked_at,created_at) VALUES(?,?,'[]','member',4102444800,0)"
  ).run(CA, MATE);
  const url = `/api/events/${race}/departures/${start}/registrations`,
    entry = {name: 'x', category: 'GT3', status: 'whole', cars: [], carAny: true};
  const outsider = await call(A, MALLORY, url, 'POST', {...entry, participantUserId: BOBBY});
  assert.equal(outsider.status, 404);
  assert.ok(!outsider.text.includes('Bobby'));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM participants WHERE community_id=? AND user_id=?').get(CA, BOBBY).n, 0);
  const mate = await call(A, MALLORY, url, 'POST', {...entry, participantUserId: MATE});
  assert.equal(mate.status, 201);
  const {id} = JSON.parse(mate.text),
    participantId = db.prepare('SELECT participant_id AS p FROM registrations WHERE id=?').get(id).p;
  const shown = async () =>
    JSON.parse((await call(A, MALLORY, '/api/events')).text).events.find(event => event.id === race).departures[0].availability[0];
  assert.deepEqual([(await shown()).canEdit, (await shown()).managed], [true, true]);
  db.prepare('UPDATE community_role_permissions SET permissions=\'["access","endurance"]\' WHERE community_id=?').run(CA);
  assert.deepEqual([(await shown()).canEdit, (await shown()).managed], [false, false]);
  assert.equal((await call(A, MALLORY, `/api/registrations/${id}`, 'DELETE', {version: 1})).status, 403);
  assert.equal((await call(A, MALLORY, url, 'POST', {...entry, category: 'LMP2', participantId})).status, 403);
  assert.equal((await call(A, MALLORY, url, 'POST', entry)).status, 201, 'his own entry');
});

test('the community named by the request (installed app) gives only what its own address gives', async () => {
  const {db, call, env} = await setup();
  const community = async (site, user, headers = {}) => {
    const session = JSON.parse((await call(site, user, '/api/session', 'GET', undefined, headers)).text);
    return {slug: session.community.slug, access: session.access, permissions: session.permissions.sort()};
  };
  for (const user of [MALLORY, BOBBY])
    for (const [site, other, slug] of [
      [A, B, 'commu-test'],
      [B, A, 'commu-dev']
    ])
      assert.deepEqual(await community(site, user, {'X-EM-Community': slug}), await community(other, user), `${user} ${slug}`);
  // From the main address too: the open showcase never opens another community.
  db.prepare('UPDATE communities SET discord_guild_id=NULL WHERE id=?').run(CB);
  env.APP_ORIGIN = 'https://endurance-manager.app';
  const main = JSON.parse(
    (await call('https://endurance-manager.app', MALLORY, '/api/session', 'GET', undefined, {'X-EM-Community': 'commu-test'})).text
  );
  assert.equal(main.openSite ?? false, false);
  assert.notEqual(main.access, 'member');
  assert.equal((await call(A, MALLORY, '/api/session', 'GET', undefined, {'X-EM-Community': 'inconnue'})).status, 404);
});

test('the manager sets a community from any address: only the one named changes, and its admins stay in their own', async () => {
  const {db, call, env} = await setup();
  const all = () =>
    Object.fromEntries(
      db
        .prepare('SELECT slug,name,modules,appearance FROM communities')
        .all()
        .map(row => [row.slug, JSON.stringify(row)])
    );
  const change = (user, slug, data, path = '/api/community/modules') => call(A, user, path, 'PATCH', data, {'X-EM-Community': slug});
  const before = all();
  assert.equal((await change(MALLORY, 'commu-test', {eventReviews: true})).status, 403, 'an admin of the other community');
  assert.deepEqual(all(), before);
  env.ADMIN_DISCORD_IDS = MALLORY;
  assert.equal((await change(MALLORY, 'commu-test', {eventReviews: true, combos: true})).status, 200);
  assert.equal(
    (await change(MALLORY, 'commu-test', {name: 'Commu Test', shortName: 'TEST', accent: '#d23b3b'}, '/api/community/appearance')).status,
    200
  );
  const after = all();
  assert.deepEqual(
    Object.keys(after).filter(slug => after[slug] !== before[slug]),
    ['commu-test']
  );
  const session = JSON.parse((await call(A, MALLORY, '/api/session', 'GET', undefined, {'X-EM-Community': 'commu-test'})).text);
  assert.deepEqual([session.community.slug, session.manager, session.permissions.includes('admin')], ['commu-test', true, true]);
});

test('« Voir comme » gives the manager the rights of a role in one community, and changes nothing', async () => {
  const {db, call, env} = await setup();
  const session = async (user, headers) =>
    JSON.parse((await call(A, user, '/api/session', 'GET', undefined, {'X-EM-Community': 'commu-test', ...headers})).text);
  // For anyone else the role asked gives nothing.
  assert.deepEqual((await session(MALLORY, {'X-EM-View': 'admin'})).permissions, (await session(MALLORY, {})).permissions);
  env.ADMIN_DISCORD_IDS = MALLORY;
  assert.equal((await session(MALLORY, {})).manager, true);
  const seen: Record<string, string[]> = {};
  for (const role of ['pilote', 'responsable', 'admin']) {
    const {manager, permissions, communities, community, home} = await session(MALLORY, {'X-EM-View': role});
    assert.deepEqual([manager, communities, community.slug, home], [false, [], 'commu-test', null], role);
    seen[role] = permissions;
  }
  assert.deepEqual(
    [seen.pilote, seen.responsable].map(list => [list.includes('access'), list.includes('crews'), list.includes('admin')]),
    [
      [true, false, false],
      [true, true, false]
    ]
  );
  assert.equal(seen.admin.includes('admin') && seen.admin.includes('manage_races'), true);
  const as = {'X-EM-Community': 'commu-test', 'X-EM-View': 'admin'};
  assert.equal((await call(A, MALLORY, '/api/platform/communities', 'GET', undefined, as)).status, 403);
  // The rights most of its pilots have, not the usual ones.
  const {id, discord_guild_id: guild} = db.prepare("SELECT id,discord_guild_id FROM communities WHERE slug='commu-test'").get();
  db.prepare('DELETE FROM memberships WHERE community_id=?').run(id);
  db.prepare('DELETE FROM community_role_permissions WHERE community_id=?').run(id);
  for (const [role, permissions] of [
    [guild, ['access', 'endurance']],
    ['700000000000000001', ['solo_open', 'combos']]
  ])
    db.prepare('INSERT INTO community_role_permissions(community_id,discord_role_id,permissions,updated_at) VALUES(?,?,?,1)').run(
      id,
      role,
      JSON.stringify(permissions)
    );
  for (const user of ['700000000000000011', '700000000000000012', '700000000000000013', '700000000000000014']) {
    db.prepare('INSERT INTO users(id,name,created_at) VALUES(?,?,1)').run(user, user);
    db.prepare(
      "INSERT INTO memberships(community_id,user_id,discord_roles,discord_admin,status,checked_at,created_at) VALUES(?,?,?,0,'member',1,1)"
    ).run(id, user, user.endsWith('1') ? '[]' : '["700000000000000001"]');
  }
  assert.deepEqual((await session(MALLORY, {'X-EM-View': 'pilote'})).permissions.sort(), ['access', 'combos', 'endurance', 'solo_open']);
  // Every change is refused, whoever asks and whatever the role written.
  const before = JSON.stringify(db.prepare('SELECT * FROM communities').all());
  for (const role of ['pilote', 'admin', 'inconnu'])
    for (const [path, method, data] of [
      ['/api/community/modules', 'PATCH', {eventReviews: true}],
      ['/api/notifications/read', 'POST', {}],
      ['/api/me/home-community', 'PUT', {communityId: ''}]
    ]) {
      const answer = await call(A, MALLORY, path, method, data, {...as, 'X-EM-View': role});
      assert.equal(answer.status, 403, `${role} ${path}`);
      assert.match(answer.text, /rien n’est enregistré/);
    }
  assert.equal(JSON.stringify(db.prepare('SELECT * FROM communities').all()), before);
});
