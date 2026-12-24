import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {firstRaceEntries} from '../server/first-race.ts';

const NOW = 1_800_000_000_000,
  DAY = 86400000;
function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE events(id TEXT, last_start INTEGER);
    CREATE TABLE participants(id TEXT, user_id TEXT);
    CREATE TABLE registrations(id TEXT, event_id TEXT, participant_id TEXT, community_id TEXT, status TEXT);`);
  const events = [
    {id: 'past', last_start: NOW - DAY},
    {id: 'next', last_start: NOW + DAY},
    {id: 'later', last_start: NOW + 9 * DAY}
  ];
  for (const event of events) db.prepare('INSERT INTO events VALUES(?,?)').run(event.id, event.last_start);
  const registrations: any[] = [];
  const enter = (pilot: string, event: string, status = 'whole', community = 'here') => {
    const id = `${pilot}-${event}`;
    db.prepare('INSERT INTO registrations VALUES(?,?,?,?,?)').run(id, event, pilot, community, status);
    if (event !== 'past')
      registrations.push({id, event_id: event, participant_id: pilot, community_id: community, status, participant_user_id: pilot});
  };
  for (const pilot of ['new', 'regular', 'absent', 'elsewhere']) db.prepare('INSERT INTO participants VALUES(?,?)').run(pilot, pilot);
  const env: any = {
    DB: {prepare: (sql: string) => ({bind: (...values: any[]) => ({all: async () => ({results: db.prepare(sql).all(...values)})})})}
  };
  const read = () => firstRaceEntries(env, registrations, new Map(events.map(event => [event.id, event])), 'here', NOW);
  return {enter, read};
}

test('a pilot without any past race has his first one marked, a regular has none', async () => {
  const {enter, read} = setup();
  enter('new', 'next');
  enter('regular', 'past');
  enter('regular', 'next');
  assert.deepEqual([...(await read())], ['new-next']);
});

test('only the soonest race is the first one; « Absent » is not a race', async () => {
  const {enter, read} = setup();
  enter('new', 'later');
  enter('new', 'next');
  enter('absent', 'past', 'unavailable');
  enter('absent', 'next');
  assert.deepEqual([...(await read())].sort(), ['absent-next', 'new-next']);
});

test('an entry of another community is never marked here', async () => {
  const {enter, read} = setup();
  enter('elsewhere', 'next', 'whole', 'other');
  assert.equal((await read()).size, 0);
});
