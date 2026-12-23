import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {timeAttackApi, timeAttackAvailable} from '../server/time-attack.ts';

const at = Date.parse('2026-12-01T00:01:00+01:00'),
  month = '2026-12',
  next = '2027-01';
const manager = {user: {id: 'm', name: 'Manager'}, permissions: new Set(['access', 'time_attack'])};
const pilot = {user: {id: 'p', name: 'Pilot'}, permissions: new Set(['access'])};
const a: any = {id: 'a', slug: 'tdz', modules: {soloRaces: true}},
  b: any = {id: 'b', slug: 'test', modules: {soloRaces: true}};
const setup = (seedLegacy = false) => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(
    `PRAGMA foreign_keys=ON;CREATE TABLE communities(id TEXT PRIMARY KEY);CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT);CREATE TABLE memberships(user_id TEXT,community_id TEXT,status TEXT,nickname TEXT);INSERT INTO communities VALUES('a'),('b');INSERT INTO users VALUES('m','Manager'),('p','Pilot');INSERT INTO memberships VALUES('p','a','member','Pseudo TDZ');`
  );
  sqlite.exec(readFileSync(new URL('../migrations/0110_time_attack.sql', import.meta.url), 'utf8'));
  if (seedLegacy) {
    sqlite
      .prepare('INSERT INTO time_attack_challenges(community_id,month,sim,car,circuit,photo,version) VALUES(?,?,?,?,?,?,?)')
      .run('a', month, 'ams2', 'Ultima', 'Cadwell Park', 'data:image/jpeg;base64,/9j/', 4);
    sqlite
      .prepare('INSERT INTO time_attack_laps(community_id,month,user_id,entry_id,name,ms) VALUES(?,?,?,?,?,?)')
      .run('a', month, 'p', 'legacy-entry', 'Pseudo TDZ', 79000);
  }
  sqlite.exec(readFileSync(new URL('../migrations/0111_time_attack_multi.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../migrations/0112_time_attack_reliability.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../migrations/0113_time_attack_sport_version.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../migrations/0114_time_attack_layout.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../migrations/0115_time_attack_world_record.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../migrations/0118_discord_display_identity.sql', import.meta.url), 'utf8'));

  sqlite.exec(readFileSync(new URL('../migrations/0130_time_attack_categories.sql', import.meta.url), 'utf8'));

  const queries = [];
  const DB: any = {
    prepare(sql) {
      queries.push(sql);
      return {
        bind(...args) {
          return {
            async first() {
              return sqlite.prepare(sql).get(...args) || null;
            },
            async all() {
              return {results: sqlite.prepare(sql).all(...args)};
            },
            async run() {
              return {meta: {changes: Number(sqlite.prepare(sql).run(...args).changes)}};
            }
          };
        }
      };
    }
  };
  const call = async (actor, community, route, method = 'GET', input?, now = at, headers = {}) => {
    const path = '/api/time-attack' + route;
    try {
      const response = await timeAttackApi(
        path.split('?')[0],
        method,
        new Request('https://tdz.example' + path, {
          method,
          headers: {'Content-Type': 'application/json', ...headers},
          body: input ? JSON.stringify(input) : undefined
        }),
        {DB, SITE_ENV: 'development'} as any,
        actor,
        community,
        now
      );
      return {
        status: response.status,
        headers: response.headers,
        data: response.headers.get('Content-Type')?.includes('application/json')
          ? await response.json()
          : new Uint8Array(await response.arrayBuffer())
      };
    } catch (e) {
      return {status: e.status, message: e.message};
    }
  };
  return {call, sqlite, queries};
};
const combo = (m = month) => ({month: m, sim: 'ams2', car: 'Ultima', circuit: 'Cadwell Park', dlc: false, description: ''});
test('real Time Attack: scope, permissions, future publication and archives', async () => {
  const {call} = setup();
  assert.equal(timeAttackAvailable({} as any, a), true);
  assert.equal(timeAttackAvailable({} as any, b), false);
  assert.equal((await call(pilot, a, '')).data.current, null);
  assert.equal((await call(pilot, a, '/combo', 'PUT', combo())).status, 403);
  assert.equal((await call(manager, a, '/combo', 'PUT', combo(next))).status, 200);
  assert.equal((await call(pilot, a, '')).data.upcoming.length, 0);
  assert.equal((await call(manager, a, '')).data.upcoming.length, 1);
  assert.equal((await call(pilot, b, '')).data.current, null);
  assert.equal((await call(manager, a, '/combo', 'PUT', combo())).status, 200);
  let response = await call(pilot, a, '');
  assert.equal(response.data.entries.length, 0);
  assert.equal(response.data.current.circuit, 'Cadwell Park');
  assert.equal((await call(pilot, a, '/lap', 'POST', {month, version: 999, ms: 80100})).status, 409);
  assert.equal((await call(pilot, a, '/lap', 'POST', {month, version: 1, ms: 80100})).status, 200);
  assert.equal((await call(pilot, a, '/lap', 'POST', {month, version: 1, ms: 90000})).data.entries[0].ms, 80100);
  response = await call(pilot, a, '/lap', 'POST', {month, version: 1, ms: 79000});
  assert.deepEqual(response.data.entries, [{id: 'self', name: 'Pseudo TDZ', ms: 79000, lastGainMs: 1100}]);
  assert.equal((await call(manager, a, '/combo', 'PUT', {...combo(), car: 'Different'})).status, 409);
  assert.equal((await call(manager, a, '/combo', 'PUT', {...combo(), description: 'Bonjour'})).status, 200);
  assert.equal((await call(pilot, a, '/lap', 'POST', {month, version: 1, ms: 78000})).status, 409);
  assert.equal((await call(pilot, b, '/lap', 'POST', {month, version: 2, ms: 78000})).status, 409);
  const january = Date.parse('2027-01-01T00:00:00+01:00');
  assert.equal((await call(pilot, a, '', 'GET', undefined, january)).data.current.month, next);
  response = await call(pilot, a, '?month=' + month, 'GET', undefined, january);
  assert.equal(response.data.entries[0].ms, 79000);
  assert.notEqual(response.data.entries[0].id, 'self');
  assert.equal((await call(pilot, a, '/lap', 'POST', {month, version: 2, ms: 78000}, january)).status, 400);
  assert.equal((await call(manager, a, '/combo', 'PUT', combo(), january)).status, 400);
});

test('multi-simulator migration preserves legacy photos, versions and laps; rankings remain independent', async () => {
  const {call, sqlite} = setup(true);
  const legacy = (await call(pilot, a, '')).data.challenges[0];
  assert.equal(legacy.version, 4);
  assert.equal(legacy.photos.length, 1);
  assert.equal(legacy.entries[0].ms, 79000);
  assert.equal(sqlite.prepare('PRAGMA foreign_key_check').all().length, 0);
  const photo = 'data:image/jpeg;base64,/9j/';
  const rally = {
    ...combo(),
    sim: 'acrally',
    car: 'Subaru',
    circuit: 'Suède',
    photos: [photo, photo, photo, photo],
    create: true
  };
  assert.equal((await call(manager, a, '/combo', 'PUT', rally)).status, 200);
  assert.equal((await call(manager, a, '/combo', 'PUT', rally)).status, 409);
  assert.equal(
    (await call(manager, a, '/combo', 'PUT', {...rally, create: false, photos: [photo, photo, photo, photo, photo]})).status,
    400
  );
  assert.equal((await call(pilot, a, '/lap', 'POST', {month, sim: 'acrally', version: 1, ms: 222000})).status, 200);
  assert.equal((await call(pilot, a, '/lap', 'POST', {month, version: 1, ms: 1000})).status, 409);
  const monthly = (await call(pilot, a, '')).data;
  assert.deepEqual(monthly.summary, {pilots: 1, laps: 2});
  assert.deepEqual((await call(pilot, a, '?active=1&knownMonth=' + month)).data.summary, {pilots: 1, laps: 2});
  let active = monthly.challenges;
  assert.equal(active.length, 2);
  assert.equal(active.find(c => c.sim === 'ams2').entries[0].ms, 79000);
  assert.equal(active.find(c => c.sim === 'acrally').entries[0].ms, 222000);
  assert.equal(active.find(c => c.sim === 'acrally').photos.length, 4);
  assert.equal((await call(pilot, a, '/photo?month=' + month + '&sim=acrally&index=3')).status, 200);
  assert.equal((await call(pilot, b, '/photo?month=' + month + '&sim=acrally&index=3')).status, 404);
  assert.equal((await call(manager, a, '/combo', 'PUT', {...rally, create: false, version: 1, car: 'Other'})).status, 409);
  assert.equal((await call(manager, a, '/combo', 'PUT', {...rally, create: false, version: 1, photos: [1, 3]})).status, 200);
  active = (await call(pilot, a, '')).data.challenges;
  assert.equal(active.find(c => c.sim === 'acrally').photos.length, 2);
  assert.equal((await call(manager, a, '/combo', 'PUT', {...rally, create: false, version: 1})).status, 409);
  assert.equal((await call(manager, a, '/combo', 'PUT', {...combo(next), sim: 'acrally', create: true})).status, 200);
  assert.equal((await call(pilot, a, '/photo?month=' + next + '&sim=acrally&index=0')).status, 404);
  assert.equal((await call(manager, a, '/photo?month=' + month + '&sim=acrally&index=logo')).status, 404);
  const january = Date.parse('2027-01-01T00:00:00+01:00');
  assert.equal((await call(pilot, a, '?month=' + month + '&sim=ams2', 'GET', undefined, january)).data.entries[0].ms, 79000);
  assert.equal((await call(pilot, a, '?month=' + month + '&sim=acrally', 'GET', undefined, january)).data.entries[0].ms, 222000);
});

test('moderation checks permissions, exact entry, current month and deletion guard', async () => {
  const {call} = setup();
  const created = await call(manager, a, '/combo', 'PUT', combo());
  assert.equal(created.status, 200);
  const key = {month, sim: 'ams2', version: 1};
  assert.equal((await call(pilot, a, '/combo', 'DELETE', key)).status, 403);
  assert.equal((await call(pilot, a, '/lap', 'POST', {...key, ms: 1000})).status, 200);
  assert.equal((await call(manager, a, '/combo', 'DELETE', key)).status, 409);
  const entry = (await call(manager, a, '')).data.challenges[0].entries[0];
  const mod = {...key, entryId: entry.entryId, expectedMs: 1000, ms: 80500};
  assert.equal((await call(pilot, a, '/lap', 'PUT', mod)).status, 403);
  assert.equal((await call(manager, b, '/lap', 'PUT', mod)).status, 409);
  assert.equal((await call(manager, a, '/lap', 'PUT', {...mod, expectedMs: 999})).status, 409);
  assert.equal((await call(manager, a, '/lap', 'PUT', mod)).status, 200);
  assert.equal((await call(pilot, a, '')).data.entries[0].ms, 80500);
  assert.equal((await call(manager, a, '/lap', 'DELETE', mod)).status, 409);
  const corrected = {...mod, expectedMs: 80500};
  assert.equal((await call(manager, a, '/lap', 'DELETE', corrected, Date.parse('2027-01-01T00:00:00+01:00'))).status, 400);
  assert.equal((await call(manager, a, '/lap', 'DELETE', corrected)).status, 200);
  assert.equal((await call(manager, a, '/combo', 'DELETE', key)).status, 200);
  assert.equal((await call(pilot, a, '')).data.current, null);
});

test('active-only refresh skips archives and falls back to full data when the month changes', async () => {
  const {call} = setup();
  await call(manager, a, '/combo', 'PUT', {...combo(), conditions: 'Setup fixe', announcement: 'À vous de jouer !'});
  await call(manager, a, '/combo', 'PUT', combo(next));
  const active = (await call(pilot, a, '?active=1&knownMonth=' + month)).data;
  assert.equal(active.activeOnly, true);
  assert.equal(active.current.conditions, 'Setup fixe');
  assert.equal(active.current.announcement, undefined);
  assert.equal(active.archives, undefined);
  assert.equal(active.upcoming, undefined);
  const rollover = (await call(pilot, a, '?active=1&knownMonth=' + month, 'GET', undefined, Date.parse('2027-01-01T00:01:00+01:00'))).data;
  assert.equal(rollover.month, next);
  assert.equal(rollover.activeOnly, undefined);
  assert.equal(rollover.archives.length, 1);
});
test('announcement settings are manager-only and conditions cannot change after first lap', async () => {
  const {call} = setup(),
    settings = {channelId: '123456789012345678', enabled: true};
  assert.equal((await call(pilot, a, '/settings', 'PUT', settings)).status, 403);
  assert.equal((await call(manager, a, '/settings', 'PUT', {channelId: 'invalid', enabled: true})).status, 400);
  assert.deepEqual((await call(manager, a, '/settings', 'PUT', settings)).data.announcementSettings, settings);
  assert.equal((await call(pilot, a, '')).data.announcementSettings, undefined);
  await call(manager, a, '/combo', 'PUT', {...combo(), conditions: 'Setup fixe'});
  await call(pilot, a, '/lap', 'POST', {month, sim: 'ams2', version: 1, ms: 81000});
  assert.equal((await call(manager, a, '/combo', 'PUT', {...combo(), version: 1, conditions: 'Setup libre'})).status, 409);
});

test('sport version accepts editorial changes but rejects a changed combo', async () => {
  const {call} = setup();
  const created = await call(manager, a, '/combo', 'PUT', combo());
  const original = created.data.current;
  assert.equal(original.sportVersion, 1);
  const edited = await call(manager, a, '/combo', 'PUT', {...combo(), version: original.version, description: 'Nouvelle description'});
  assert.equal(edited.data.current.version, 2);
  assert.equal(edited.data.current.sportVersion, original.sportVersion);
  const changed = await call(manager, a, '/combo', 'PUT', {...combo(), version: 2, car: 'Autre voiture'});
  assert.equal(changed.data.current.sportVersion, 2);
  assert.equal(
    (await call(pilot, a, '/lap', 'POST', {month, sim: 'ams2', version: original.version, sportVersion: original.sportVersion, ms: 81000}))
      .status,
    409
  );
  await call(manager, a, '/combo', 'PUT', {...combo(), car: 'Autre voiture', version: 3, description: 'Texte seulement'});
  assert.equal((await call(pilot, a, '/lap', 'POST', {month, sim: 'ams2', version: 3, sportVersion: 2, ms: 81000})).status, 200);
});

test('image revalidation stays private and checks community access before 304', async () => {
  const {call} = setup();
  const created = await call(manager, a, '/combo', 'PUT', {...combo(), photos: ['data:image/jpeg;base64,/9j/']});
  assert.equal(created.status, 200);
  const route = '/photo?month=' + month + '&sim=ams2&index=0&v=1';
  const image = await call(pilot, a, route);
  assert.equal(image.status, 200);
  assert.equal(image.headers.get('Cache-Control'), 'private, no-cache');
  const etag = image.headers.get('ETag');
  assert.ok(etag);
  assert.equal((await call(pilot, a, route, 'GET', undefined, at, {'If-None-Match': etag})).status, 304);
  assert.equal((await call(pilot, b, route, 'GET', undefined, at, {'If-None-Match': etag})).status, 404);
});

test('optional layout persists, legacy clients preserve it and sporting changes lock after a lap', async () => {
  const {call} = setup();
  let r = await call(manager, a, '/combo', 'PUT', {...combo(), layout: 'Full circuit'});
  assert.equal(r.status, 200);
  assert.equal(r.data.current.layout, 'Full circuit');
  r = await call(manager, a, '/combo', 'PUT', {...combo(), version: r.data.current.version, description: 'Editorial'});
  assert.equal(r.data.current.layout, 'Full circuit');
  r = await call(manager, a, '/combo', 'PUT', {...combo(), version: r.data.current.version, layout: 'Short circuit'});
  assert.equal(r.data.current.sportVersion, 2);
  assert.equal(r.data.current.layout, 'Short circuit');
  assert.equal((await call(pilot, a, '/lap', 'POST', {month, sim: 'ams2', sportVersion: 2, ms: 81000})).status, 200);
  assert.equal((await call(manager, a, '/combo', 'PUT', {...combo(), layout: 'Other'})).status, 409);
  assert.equal((await call(manager, a, '/combo', 'PUT', {...combo(), layout: 'x'.repeat(121)})).status, 400);
  const legacy = setup(true);
  assert.equal((await legacy.call(pilot, a, '')).data.current.layout, '');
});

test('optional world record is scoped, editorial, validated and retained in archives', async () => {
  const {call} = setup(true);
  let r = await call(manager, a, '');
  assert.equal(r.data.current.worldRecordMs, null);
  assert.equal((await call(pilot, a, '/combo', 'PUT', {...combo(), worldRecordMs: 78000})).status, 403);
  for (const invalid of [-1, 0, 1.2, 6000000, '78000', {}])
    assert.equal((await call(manager, a, '/combo', 'PUT', {...combo(), worldRecordMs: invalid})).status, 400);
  r = await call(manager, a, '/combo', 'PUT', {...combo(), version: r.data.current.version, worldRecordMs: 78000});
  assert.equal(r.status, 200);
  assert.equal(r.data.current.worldRecordMs, 78000);
  const sport = r.data.current.sportVersion;
  assert.equal(r.data.entries[0].ms, 79000);
  r = await call(manager, a, '/combo', 'PUT', {...combo(), version: r.data.current.version, description: 'Editorial'});
  assert.equal(r.data.current.worldRecordMs, 78000);
  assert.equal(r.data.current.sportVersion, sport);
  assert.equal((await call(pilot, a, '?active=1&knownMonth=' + month)).data.current.worldRecordMs, 78000);
  assert.equal((await call(pilot, b, '')).data.current, null);
  r = await call(manager, a, '/combo', 'PUT', {...combo(), version: r.data.current.version, worldRecordMs: null});
  assert.equal(r.data.current.worldRecordMs, null);
  r = await call(manager, a, '/combo', 'PUT', {...combo(), version: r.data.current.version, worldRecordMs: 77500});
  assert.equal(r.data.current.sportVersion, sport);
  assert.equal((await call(pilot, a, '/lap', 'POST', {month, sim: 'ams2', sportVersion: sport, ms: 78500})).status, 200);
  const archived = await call(pilot, a, '?month=' + month + '&sim=ams2', 'GET', undefined, Date.parse('2027-01-01T00:00:00+01:00'));
  assert.equal(archived.data.worldRecordMs, 77500);
  assert.equal(archived.data.entries[0].ms, 78500);
});

test('legacy combo changes clear an obsolete reference and future challenges do not inherit it', async () => {
  const {call} = setup();
  let r = await call(manager, a, '/combo', 'PUT', {...combo(), worldRecordMs: 78000});
  r = await call(manager, a, '/combo', 'PUT', {...combo(), version: r.data.current.version, circuit: 'Other circuit'});
  assert.equal(r.data.current.worldRecordMs, null);
  r = await call(manager, a, '/combo', 'PUT', combo(next));
  assert.equal(r.data.upcoming[0].worldRecordMs, null);
});

test('TDZ record attribution is optional, editable and never carried to another record implicitly', async () => {
  const {call} = setup();
  let r = await call(manager, a, '/combo', 'PUT', {...combo(), worldRecordMs: 78000, worldRecordTdzDriver: ' Pilote TDZ '});
  assert.equal(r.status, 200);
  assert.equal(r.data.current.worldRecordTdzDriver, 'Pilote TDZ');
  assert.equal((await call(pilot, a, '')).data.current.worldRecordTdzDriver, 'Pilote TDZ');
  assert.equal((await call(pilot, a, '/combo', 'PUT', {...combo(), worldRecordMs: 78000, worldRecordTdzDriver: 'Autre'})).status, 403);
  assert.equal(
    (await call(manager, a, '/combo', 'PUT', {...combo(), worldRecordMs: 78000, worldRecordTdzDriver: 'x'.repeat(81)})).status,
    400
  );
  r = await call(manager, a, '/combo', 'PUT', {...combo(), version: r.data.current.version, description: 'Editorial'});
  assert.equal(r.data.current.worldRecordTdzDriver, 'Pilote TDZ');
  r = await call(manager, a, '/combo', 'PUT', {...combo(), version: r.data.current.version, worldRecordMs: 77500});
  assert.equal(r.data.current.worldRecordTdzDriver, '');
  r = await call(manager, a, '/combo', 'PUT', {
    ...combo(),
    version: r.data.current.version,
    worldRecordMs: 77500,
    worldRecordTdzDriver: 'Autre TDZ'
  });
  assert.equal(r.data.current.sportVersion, 1);
  const archived = await call(pilot, a, '?month=' + month + '&sim=ams2', 'GET', undefined, Date.parse('2027-01-01T00:00:00+01:00'));
  assert.equal(archived.data.worldRecordTdzDriver, 'Autre TDZ');
  r = await call(manager, a, '/combo', 'PUT', {
    ...combo(),
    version: r.data.current.version,
    worldRecordMs: null,
    worldRecordTdzDriver: 'Ancien'
  });
  assert.equal(r.data.current.worldRecordTdzDriver, '');
  assert.equal(r.data.current.worldRecordMs, null);
});

test('monthly rankings read active simulators together, preserve scope, order and private fields', async () => {
  const {call, sqlite, queries} = setup();
  await call(manager, a, '/combo', 'PUT', combo());
  await call(manager, a, '/combo', 'PUT', {...combo(), sim: 'acrally'});
  await call(manager, a, '/combo', 'PUT', combo(next));
  await call(manager, b, '/combo', 'PUT', combo());
  await call(pilot, a, '/lap', 'POST', {month, sim: 'ams2', version: 1, ms: 81000});
  await call(pilot, a, '/lap', 'POST', {month, sim: 'ams2', version: 1, ms: 80000});
  await call(manager, a, '/lap', 'POST', {month, sim: 'ams2', version: 1, ms: 80000});
  await call(pilot, a, '/lap', 'POST', {month, sim: 'acrally', version: 1, ms: 70000});
  await call(pilot, b, '/lap', 'POST', {month, sim: 'ams2', version: 1, ms: 1000});
  const january = Date.parse('2027-01-01T00:01:00+01:00');
  await call(pilot, a, '/lap', 'POST', {month: next, sim: 'ams2', version: 1, ms: 2000}, january);
  for (const actor of [pilot, manager])
    for (const route of ['', '?active=1&knownMonth=' + month]) {
      queries.length = 0;
      const r = await call(actor, a, route);
      assert.equal(r.status, 200);
      assert.deepEqual(r.data.summary, {pilots: 2, laps: 3});
      assert.equal(r.data.participation.length, 2);
      assert.deepEqual(r.data.participation.map(p => p.positions.length).sort(), [1, 2]);
      assert.equal(r.data.participation.filter(p => p.own).length, 1);
      assert.ok(r.data.participation.every(p => !('id' in p) && !('userId' in p) && p.positions.every(v => v.rank === 1)));
      assert.deepEqual(
        r.data.challenges.map(c => c.sim),
        ['acrally', 'ams2']
      );
      for (const challenge of r.data.challenges) {
        const expected = sqlite
          .prepare('SELECT * FROM time_attack_laps WHERE community_id=? AND month=? AND sim=? ORDER BY ms,entry_id')
          .all('a', month, challenge.sim);
        assert.deepEqual(
          challenge.entries,
          expected.map(row => ({
            id: row.user_id === actor.user.id ? 'self' : row.entry_id,
            name: row.name,
            ms: row.ms,
            ...(row.user_id === actor.user.id && row.last_gain_ms ? {lastGainMs: row.last_gain_ms} : {}),
            ...(actor === manager ? {entryId: row.entry_id} : {})
          }))
        );
      }
      assert.deepEqual(r.data.entries, r.data.challenges[0].entries);
      const reads = queries.filter(sql => sql.includes('FROM time_attack_laps'));
      assert.equal(reads.length, 1);
      assert.match(reads[0], /sim IN \(\?,\?\)/);
      assert.ok(
        sqlite
          .prepare('EXPLAIN QUERY PLAN ' + reads[0])
          .all('a', month, 'acrally', 'ams2')
          .some((row: any) => row.detail.includes('time_attack_rank'))
      );
    }
  queries.length = 0;
  const empty = await call(pilot, b, '?active=1&knownMonth=' + next, 'GET', undefined, january);
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.data.summary, {pilots: 0, laps: 0});
  assert.equal(queries.filter(sql => sql.includes('FROM time_attack_laps')).length, 0);
});

test('legacy simulator resolution is bounded and does not read photo metadata', async () => {
  const {call, sqlite, queries} = setup();
  const photo = 'data:image/jpeg;base64,/9j/';
  await call(manager, a, '/combo', 'PUT', {...combo(), photos: [photo]});
  queries.length = 0;
  assert.equal((await call(pilot, a, '/photo?month=' + month + '&index=0')).status, 200);
  const lookup = queries[0];
  assert.equal(lookup, 'SELECT sim FROM time_attack_challenges WHERE community_id=? AND month=? ORDER BY sim LIMIT 2');
  assert.ok(
    sqlite
      .prepare('EXPLAIN QUERY PLAN ' + lookup)
      .all('a', month)
      .some((row: any) => row.detail.includes('COVERING INDEX'))
  );
  await call(manager, a, '/combo', 'PUT', {...combo(), sim: 'acrally'});
  assert.equal((await call(pilot, a, '/photo?month=' + month + '&index=0')).status, 409);
  assert.equal((await call(pilot, b, '/photo?month=' + month + '&index=0')).status, 409);
  assert.equal((await call(pilot, a, '/photo?month=' + month + '&sim=ams2&index=0')).status, 200);
});

test('split challenge: one ranking and one personal best per category, locked after the first lap', async () => {
  const {call} = setup();
  const split = {...combo(), sim: 'lmu', car: 'Hypercar, GT3', categories: ['Hypercar', 'GT3'], worldRecordMs: 80000, create: true};
  for (const categories of [['GT3'], ['GT3', 'GT3'], ['GT3', 'Karting'], 'GT3'])
    assert.equal((await call(manager, a, '/combo', 'PUT', {...split, categories})).status, 400);
  assert.equal((await call(manager, a, '/combo', 'PUT', {...split, sim: 'ams2'})).status, 400);
  const created = (await call(manager, a, '/combo', 'PUT', split)).data.challenges[0];
  assert.deepEqual(created.categories, ['Hypercar', 'GT3']);
  assert.equal(created.worldRecordMs, null);
  const lap = (actor, ms, category?) => call(actor, a, '/lap', 'POST', {month, sim: 'lmu', version: 1, ms, category});
  // The category is part of the lap: missing or foreign, nothing is written.
  assert.equal((await lap(pilot, 90000)).status, 409);
  assert.equal((await lap(pilot, 90000, 'LMP2')).status, 409);
  await lap(manager, 85000, 'Hypercar');
  await lap(pilot, 95000, 'Hypercar');
  await lap(pilot, 105000, 'GT3');
  const {data} = await lap(pilot, 104000, 'GT3');
  assert.deepEqual(
    data.challenges[0].entries.map(e => [e.category, e.id === 'self', e.ms]),
    [
      ['GT3', true, 104000],
      ['Hypercar', false, 85000],
      ['Hypercar', true, 95000]
    ]
  );
  assert.deepEqual(data.summary, {pilots: 2, laps: 3});
  assert.deepEqual(data.participation.find(p => p.own).positions, [
    {sim: 'lmu', category: 'GT3', rank: 1},
    {sim: 'lmu', category: 'Hypercar', rank: 2}
  ]);
  // A client that ignores categories keeps them; changing them is refused once someone has a lap.
  const {categories: _, create: __, ...edit} = split;
  assert.equal((await call(manager, a, '/combo', 'PUT', {...edit, description: 'Bonjour'})).status, 200);
  assert.equal((await call(manager, a, '/combo', 'PUT', {...edit, categories: []})).status, 409);
  // A challenge without categories refuses one.
  await call(manager, a, '/combo', 'PUT', combo());
  assert.equal((await call(pilot, a, '/lap', 'POST', {month, sim: 'ams2', version: 1, ms: 80000, category: 'GT3'})).status, 409);
});

test('categories migration keeps every lap and splits only the untouched January 2027 LMU challenge', () => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(
    "PRAGMA foreign_keys=ON;CREATE TABLE communities(id TEXT PRIMARY KEY);CREATE TABLE users(id TEXT PRIMARY KEY);INSERT INTO communities VALUES('a'),('b');INSERT INTO users VALUES('p');"
  );
  const run = file => sqlite.exec(readFileSync(new URL('../migrations/' + file, import.meta.url), 'utf8'));
  [
    '0110_time_attack.sql',
    '0111_time_attack_multi.sql',
    '0112_time_attack_reliability.sql',
    '0113_time_attack_sport_version.sql',
    '0114_time_attack_layout.sql',
    '0115_time_attack_world_record.sql'
  ].forEach(run);
  const add = sqlite.prepare("INSERT INTO time_attack_challenges(community_id,month,sim,car,circuit) VALUES(?,?,?,?,'Daytona')");
  add.run('a', '2027-01', 'lmu', 'HYPERCARS & LMP2 & GT3');
  add.run('b', '2027-01', 'lmu', 'HYPERCARS & LMP2 & GT3');
  add.run('a', '2026-12', 'ams2', 'Sprint Race');
  const lap = sqlite.prepare(
    "INSERT INTO time_attack_laps(community_id,month,sim,user_id,entry_id,name,ms,last_gain_ms) VALUES(?,?,?,'p',?,'P',?,?)"
  );
  lap.run('b', '2027-01', 'lmu', 'e1', 90000, null);
  lap.run('a', '2026-12', 'ams2', 'e2', 80000, 500);
  run('0130_time_attack_categories.sql');
  const list = sql =>
    sqlite
      .prepare(sql)
      .all()
      .map(row => Object.values(row));
  assert.deepEqual(list('SELECT community_id,month,car,categories FROM time_attack_challenges ORDER BY community_id,month'), [
    ['a', '2026-12', 'Sprint Race', '[]'],
    ['a', '2027-01', 'Hypercar, LMP2, GT3', '["Hypercar","LMP2","GT3"]'],
    ['b', '2027-01', 'HYPERCARS & LMP2 & GT3', '[]']
  ]);
  assert.deepEqual(list('SELECT entry_id,category,ms,last_gain_ms FROM time_attack_laps ORDER BY entry_id'), [
    ['e1', '', 90000, null],
    ['e2', '', 80000, 500]
  ]);
  assert.equal(sqlite.prepare('PRAGMA foreign_key_check').all().length, 0);
});
