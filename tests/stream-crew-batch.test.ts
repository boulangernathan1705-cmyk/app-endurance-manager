import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {streamCrew, streamCrews} from '../server/stream-crew.ts';

test('bulk stream lookup preserves community, simulator, nearest start and teammate visibility', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`CREATE TABLE events(id TEXT,name TEXT,departures TEXT,format TEXT,circuit TEXT,last_start INTEGER);
      CREATE TABLE crews(id TEXT,event_id TEXT,name TEXT,departure_id TEXT);
      CREATE TABLE registrations(id TEXT,user_id TEXT,community_id TEXT,status TEXT,participant_id TEXT,name TEXT,created_at INTEGER);
      CREATE TABLE crew_members(crew_id TEXT,registration_id TEXT);
      CREATE TABLE participants(id TEXT,name TEXT);`);
    const at = Date.now() + 86400000 * 2;
    const make = (id, circuit, community, users, startsAt = at) => {
      db.prepare('INSERT INTO events VALUES(?,?,?,?,?,?)').run(
        id,
        id,
        JSON.stringify([{id: 'dep', startsAt}]),
        'endurance',
        circuit,
        startsAt
      );
      db.prepare('INSERT INTO crews VALUES(?,?,?,?)').run(id, id, 'Crew ' + id, 'dep');
      users.forEach((user, i) => {
        const reg = id + i;
        db.prepare('INSERT INTO registrations VALUES(?,?,?,?,?,?,?)').run(reg, user, community, 'whole', null, user || 'Guest', i);
        db.prepare('INSERT INTO crew_members VALUES(?,?)').run(id, reg);
      });
    };
    make('lmu', 'spa', 'a', ['u1', 'u2', null]);
    make('other', 'spa', 'b', ['u1', 'hidden']);
    make('iracing', 'iracing-spa', 'a', ['u1', 'iRacing mate']);
    const reads = [];
    const env: any = {
      DB: {
        prepare(sql) {
          return {
            bind(...args) {
              return {
                async all() {
                  reads.push(sql);
                  return {results: db.prepare(sql).all(...args)};
                }
              };
            }
          };
        }
      }
    };
    const stream = (id, user, sim = 'lmu', startsAt = at) => ({
      id,
      sim: 'stream',
      created_by: user,
      details: JSON.stringify({raceSim: sim}),
      departures: JSON.stringify([{startsAt}])
    });
    const rows = [
      stream('one', 'u1'),
      stream('two', 'u2'),
      stream('three', 'u1', 'iracing'),
      stream('old', 'u1', 'lmu', Date.now() - 2 * 86400000),
      stream('missing', 'unknown')
    ];
    const bulk = await streamCrews(env, 'a', rows);
    assert.equal(reads.length, 3);
    assert.deepEqual([...bulk.keys()], ['one', 'two', 'three']);
    assert.deepEqual(bulk.get('one'), {eventId: 'lmu', departureId: 'dep', eventName: 'lmu', crew: 'Crew lmu', pilots: ['u2', 'Guest']});
    assert.deepEqual(bulk.get('two').pilots, ['u1', 'Guest']);
    assert.deepEqual(bulk.get('three').pilots, ['iRacing mate']);
    assert.deepEqual(await streamCrew(env, 'a', rows[0]), bulk.get('one'));
    reads.length = 0;
    assert.equal((await streamCrews(env, 'a', [rows[3]])).size, 0);
    assert.equal(reads.length, 0);
    reads.length = 0;
    await streamCrews(env, 'a', [rows[0], rows[1]]);
    assert.equal(reads.length, 2);
  } finally {
    db.close();
  }
});
