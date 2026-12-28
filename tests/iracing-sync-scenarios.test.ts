import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import {syncIracingEvents} from '../server/iracing-import.ts';
import {iracingSupervision, resolveIracingConflict} from '../server/iracing-supervision.ts';

// The official calendar replayed against a local database: each scenario changes the fixture feed, then checks
// that the site keeps its entries, crews and start ids, raises conflicts and tells only the pilots concerned.
const MIGRATIONS = readdirSync(new URL('../migrations/', import.meta.url))
  .filter(name => name.endsWith('.sql'))
  .sort();
const C1 = 'e0a1c0de-0000-4000-8000-000000000001',
  C2 = 'c-two';
const NOW = Date.parse('2026-10-01T12:00:00Z');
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
const series = (over = {}) => ({
  name: 'IMSA Endurance Series',
  series_id: 447,
  category: 'SPORTS CAR',
  typical_session_duration_minutes: 160,
  car_class: 'GTP // LMP2 // GT3',
  session_times_by_day: {'5': ['02:00', '07:00', '18:00'], '6': ['14:00']},
  weeks: [
    {week_number: 2, track_name: 'Long Beach Street Circuit', date_start: '2026-10-17', date_end: '2026-10-23', duration_minutes: 160}
  ],
  ...over
});
const filler = i => ({
  name: `Formula ${i}`,
  category: 'FORMULA CAR',
  typical_session_duration_minutes: 30,
  session_times_by_day: {'5': ['10:00']},
  weeks: [{week_number: 1, track_name: 'Monza', date_start: '2026-10-17', date_end: '2026-10-23', duration_minutes: 30}]
});
function harness() {
  const DB = new D1(),
    db = DB.db;
  db.prepare('INSERT INTO communities(id,slug,name,short_name,created_at) VALUES(?,?,?,?,0)').run(C2, 'two', 'Two', 'TWO');
  const feed: any = {season: {championships: [series(), filler(1), filler(2), filler(3), filler(4)], special_events: []}};
  const fetchImpl = async url => {
    const text = String(url);
    if (text.endsWith('manifest.json')) return Response.json({current: '2026S4', next: null});
    if (text.includes('2026_s4')) return Response.json(feed.season);
    if (text.includes('wp-json')) return Response.json(feed.posts || []);
    return new Response('', {status: 404});
  };
  const env: any = {DB};
  const sync = (at = NOW) => syncIracingEvents(env, {timestamp: at, fetchImpl});
  const event = () => {
    const row = db
      .prepare(
        "SELECT e.* FROM events e JOIN iracing_imports i ON i.event_id=e.id WHERE i.external_id LIKE 'series:imsa-endurance-series:%'"
      )
      .get();
    return row && {...row, departures: JSON.parse(row.departures), categories: JSON.parse(row.categories)};
  };
  const starts = () =>
    event()
      .departures.filter(d => !d.tbd)
      .map(d => new Date(d.startsAt).toISOString().slice(5, 16));
  const at = time => event().departures.find(d => !d.tbd && new Date(d.startsAt).toISOString().slice(5, 16) === time);
  let n = 0;
  function pilot(user, community = C1) {
    db.prepare('INSERT OR IGNORE INTO users(id,name,created_at) VALUES(?,?,0)').run(user, `P${user}`);
    db.prepare('INSERT OR IGNORE INTO participants(id,name,user_id,created_by,created_at,community_id) VALUES(?,?,?,?,0,?)').run(
      `p-${user}-${community}`,
      `P${user}`,
      user,
      user,
      community
    );
    return `p-${user}-${community}`;
  }
  function enter(user, departure, {community = C1, category = 'GT3'} = {}) {
    const id = `reg-${++n}`;
    db.prepare(
      `INSERT INTO registrations(id,event_id,departure_id,user_id,owner_user_id,name,name_key,category,car,car_preferences,car_any,status,created_at,participant_id,community_id)
      VALUES(?,?,?,?,?,?,?,?,'x','[]',1,'whole',?,?,?)`
    ).run(id, event().id, departure.id, user, user, `P${user}`, `p${user}`, category, n, pilot(user, community), community);
    return id;
  }
  function crew(owner, departure, members, {community = C1} = {}) {
    const id = `crew-${++n}`;
    db.prepare(
      `INSERT INTO crews(id,event_id,departure_id,name,category,car,version,created_at,locked,owner_user_id,community_id) VALUES(?,?,?,?,'GT3','x',1,0,0,?,?)`
    ).run(id, event().id, departure.id, `Team ${n}`, owner, community);
    for (const reg of members) db.prepare('INSERT INTO crew_members(registration_id,crew_id) VALUES(?,?)').run(reg, id);
    return id;
  }
  const notes = kind =>
    db
      .prepare('SELECT user_id,community_id,data FROM notifications WHERE kind=? ORDER BY user_id')
      .all(kind)
      .map(r => ({...r, data: JSON.parse(r.data)}));
  const conflict = () => {
    const row = db.prepare('SELECT details FROM iracing_sync_conflicts WHERE resolved_at IS NULL ORDER BY updated_at DESC').get();
    return row ? JSON.parse(row.details) : null;
  };
  return {db, env, feed, sync, event, starts, at, enter, crew, notes, conflict};
}

test('1-4: new race, idempotent replay, an added start and an unused start removed keep the other ids', async () => {
  const h = harness();
  const first = await h.sync();
  assert.ok(first.created >= 1);
  assert.deepEqual(h.starts(), ['10-17T02:00', '10-17T07:00', '10-17T18:00', '10-18T14:00']);
  const before = h.event();
  const again = await h.sync(NOW + 60000);
  assert.equal(again.created, 0);
  assert.equal(again.updated, 0);
  assert.equal(h.event().version, before.version, 'an unchanged source writes nothing');
  h.feed.season.championships[0] = series({session_times_by_day: {'5': ['02:00', '07:00', '18:00', '22:00'], '6': ['14:00']}});
  assert.equal((await h.sync(NOW + 120000)).updated, 1);
  assert.deepEqual(h.starts(), ['10-17T02:00', '10-17T07:00', '10-17T18:00', '10-17T22:00', '10-18T14:00']);
  for (const d of before.departures)
    assert.ok(
      h.event().departures.some(x => x.id === d.id),
      'kept start keeps its id'
    );
  h.feed.season.championships[0] = series({session_times_by_day: {'5': ['07:00', '18:00', '22:00'], '6': ['14:00']}});
  await h.sync(NOW + 180000);
  assert.deepEqual(h.starts(), ['10-17T07:00', '10-17T18:00', '10-17T22:00', '10-18T14:00']);
  assert.equal(h.notes('race_changed').length, 0, 'nobody entered: nobody told');
  const stable = h.event().version;
  assert.equal((await h.sync(NOW + 240000)).updated, 0);
  assert.equal(h.event().version, stable);
});

test('5, 6, 15: a removed start with entries and crews of two communities moves them to the waiting start, nothing lost', async () => {
  const h = harness();
  await h.sync();
  const seven = h.at('10-17T07:00'),
    eighteen = h.at('10-17T18:00');
  const alone = h.enter('101', seven),
    m1 = h.enter('102', seven),
    m2 = h.enter('103', seven),
    other = h.enter('201', seven, {community: C2});
  const otherMate = h.enter('202', seven, {community: C2});
  const crewA = h.crew('102', seven, [m1, m2]),
    crewB = h.crew('201', seven, [other, otherMate], {community: C2});
  const keeper = h.enter('104', eighteen);
  h.feed.season.championships[0] = series({session_times_by_day: {'5': ['02:00', '18:00'], '6': ['14:00']}});
  await h.sync(NOW + 60000);
  const event = h.event(),
    waiting = event.departures.find(d => d.tbd);
  assert.ok(waiting, 'a waiting start exists');
  assert.ok(!event.departures.some(d => d.id === seven.id));
  const regs = h.db.prepare('SELECT id,departure_id,community_id FROM registrations ORDER BY id').all();
  assert.equal(regs.length, 6, 'no entry deleted');
  for (const id of [alone, m1, m2, other, otherMate]) assert.equal(regs.find(r => r.id === id).departure_id, waiting.id, id);
  assert.equal(regs.find(r => r.id === keeper).departure_id, eighteen.id, 'the other start is untouched');
  for (const crew of [crewA, crewB]) {
    assert.equal(h.db.prepare('SELECT departure_id FROM crews WHERE id=?').get(crew).departure_id, waiting.id);
  }
  assert.equal(h.db.prepare('SELECT COUNT(*) n FROM crew_members').get().n, 4, 'crews keep their pilots');
  const told = h.notes('choose_departure');
  assert.ok(
    told.some(n => n.user_id === '102' && n.data.manage),
    'crew A manager picks the time'
  );
  assert.ok(
    told.some(n => n.user_id === '201' && n.community_id === C2 && n.data.manage),
    'crew B manager, in his community'
  );
  assert.ok(
    told.some(n => n.user_id === '101'),
    'a pilot alone picks his own time'
  );
  assert.ok(!told.some(n => n.user_id === '104'), 'a pilot of another start is not told');
  const count = told.length;
  await h.sync(NOW + 120000);
  assert.equal(h.notes('choose_departure').length, count, 'a replay does not notify again');
});

test('7-9, 13: circuit, duration and categories change on an occupied race become conflicts; a manual edit is kept', async () => {
  const h = harness();
  await h.sync();
  h.enter('101', h.at('10-17T07:00'));
  const before = h.event();
  h.feed.season.championships[0] = series({
    typical_session_duration_minutes: 180,
    car_class: 'GTP // GT3',
    weeks: [
      {week_number: 2, track_name: 'Road Atlanta - Full Course', date_start: '2026-10-17', date_end: '2026-10-23', duration_minutes: 180}
    ]
  });
  await h.sync(NOW + 60000);
  const after = h.event();
  assert.equal(after.circuit, before.circuit);
  assert.equal(after.duration_minutes, before.duration_minutes);
  assert.deepEqual(after.categories, before.categories);
  const fields = h
    .conflict()
    .fields.filter(f => f.reason === 'occupied')
    .map(f => f.field)
    .sort();
  assert.deepEqual(fields, ['categories', 'circuit', 'durationMinutes']);
  assert.equal(h.notes('race_changed').filter(n => n.data.officialReview).length, 1, 'the entered pilot is told once');
  await h.sync(NOW + 120000);
  assert.equal(h.notes('race_changed').filter(n => n.data.officialReview).length, 1, 'not twice');
  // Without entries, the same change applies; an admin's manual edit is kept and flagged.
  const free = harness();
  await free.sync();
  free.db.prepare("UPDATE events SET name='Nom choisi par l’admin',version=version+1").run();
  free.feed.season.championships[0] = series({
    typical_session_duration_minutes: 180,
    weeks: [
      {week_number: 2, track_name: 'Road Atlanta - Full Course', date_start: '2026-10-17', date_end: '2026-10-23', duration_minutes: 180}
    ]
  });
  await free.sync(NOW + 60000);
  assert.equal(free.event().circuit, 'iracing-road-atlanta');
  assert.equal(free.event().duration_minutes, 180);
  assert.equal(free.event().name, 'Nom choisi par l’admin');
});

test('one confirmation applies what iRacing changed on an occupied race: circuit, duration, categories and starts', async () => {
  const h = harness();
  await h.sync();
  const seven = h.at('10-17T07:00'),
    eighteen = h.at('10-17T18:00');
  // The same pilot is entered twice: alone at 7h, in a crew at 18h. Only the manager may bring his entries together.
  const alone = h.enter('101', seven),
    member = h.enter('101', eighteen),
    other = h.enter('102', seven, {category: 'LMP2 P217'});
  const crew = h.crew('101', eighteen, [member]);
  h.feed.season.championships[0] = series({
    typical_session_duration_minutes: 180,
    car_class: 'GTP // GT3',
    session_times_by_day: {'5': ['17:00']},
    weeks: [
      {week_number: 2, track_name: 'Road Atlanta - Full Course', date_start: '2026-10-17', date_end: '2026-10-23', duration_minutes: 180}
    ]
  });
  await h.sync(NOW + 60000);
  const [point] = (await iracingSupervision(h.env, NOW)).conflicts;
  assert.equal(point.canApply, true);
  assert.deepEqual(point.details.fields.map(field => field.field).sort(), ['categories', 'circuit', 'durationMinutes', 'starts']);
  assert.equal((await resolveIracingConflict(h.env, point.source_key, point.updated_at, 'apply', {at: NOW})).ok, true);
  const event = h.event();
  assert.equal(event.circuit, 'iracing-road-atlanta');
  assert.equal(event.duration_minutes, 180);
  assert.ok(
    ['GTP', 'GT3', 'LMP2 P217'].every(category => event.categories.includes(category)),
    'a used category stays'
  );
  assert.deepEqual(h.starts(), ['10-17T17:00']);
  const start = h.at('10-17T17:00').id;
  assert.equal(h.db.prepare('SELECT departure_id FROM crews WHERE id=?').get(crew).departure_id, start);
  assert.deepEqual(
    h.db
      .prepare('SELECT id,departure_id FROM registrations ORDER BY id')
      .all()
      .map(row => ({...row})),
    [member, other].sort().map(id => ({id, departure_id: start})),
    'one entry left per pilot, the one of his crew'
  );
  assert.ok(!h.db.prepare('SELECT 1 FROM registrations WHERE id=?').get(alone));
  assert.equal(h.db.prepare('SELECT crew_id FROM crew_members WHERE registration_id=?').get(member).crew_id, crew);
  const after = h.event().version;
  await h.sync(NOW + 120000);
  assert.equal(h.event().version, after, 'the next check agrees');
  assert.equal(h.conflict(), null);
});

test('another name for the same track asks for nothing, nor does a race iRacing has not completed yet', async () => {
  const h = harness();
  await h.sync();
  h.feed.season.championships[0] = series({
    weeks: [
      {
        week_number: 2,
        track_name: 'Long Beach Street Circuit - 2026',
        date_start: '2026-10-17',
        date_end: '2026-10-23',
        duration_minutes: 160
      }
    ]
  });
  h.feed.season.special_events = [
    {name: 'Daytona 24', slug: 'daytona-24', date_start: '2027-01-22', date_end: '2027-01-24', car_class: 'GT3'}
  ];
  await h.sync(NOW + 60000);
  assert.equal(h.event().circuit, 'iracing-long-beach');
  assert.deepEqual((await iracingSupervision(h.env, NOW)).conflicts, []);
});

test('10: a partial or failing source never removes a race; a vanished series is flagged for review', async () => {
  const h = harness();
  await h.sync();
  const kept = h.event();
  h.feed.season.championships = [filler(1)];
  const partial = await h.sync(NOW + 60000).then(
    result => result.errors.join(' '),
    (error: any) => error.message
  );
  assert.match(partial, /couverture/, 'a drop of coverage is refused');
  assert.deepEqual(h.event().departures, kept.departures);
  h.feed.season.championships = [filler(1), filler(2), filler(3), filler(4), filler(5)];
  await h.sync(NOW + 120000);
  assert.ok(h.event(), 'the race stays');
  assert.deepEqual(h.event().departures, kept.departures);
  const absent = h.db
    .prepare('SELECT details FROM iracing_sync_conflicts WHERE resolved_at IS NULL')
    .all()
    .map(r => JSON.parse(r.details));
  assert.ok(
    absent.some(d => d.reason === 'absent'),
    'flagged for review'
  );
});

test('14: an entry made while the sync reads its plan makes the sync stop without losing it', async () => {
  const h = harness();
  await h.sync();
  const seven = h.at('10-17T07:00');
  h.enter('101', seven);
  h.feed.season.championships[0] = series({session_times_by_day: {'5': ['02:00', '18:00'], '6': ['14:00']}});
  const DB = h.db,
    realBatch = D1.prototype.batch;
  let raced = false;
  D1.prototype.batch = async function (statements) {
    if (!raced && statements.length > 3) {
      raced = true;
      DB.prepare(
        `INSERT INTO registrations(id,event_id,departure_id,user_id,owner_user_id,name,name_key,category,car,car_preferences,car_any,status,created_at,participant_id,community_id)
      VALUES('late',?,?,'101','101','P101','p101','LMP2','x','[]',1,'whole',99,'p-101-${C1}',?)`
      ).run(h.event().id, seven.id, C1);
    }
    return realBatch.call(this, statements);
  };
  try {
    await h.sync(NOW + 60000);
  } finally {
    D1.prototype.batch = realBatch;
  }
  assert.ok(raced);
  const late = DB.prepare("SELECT departure_id FROM registrations WHERE id='late'").get();
  assert.ok(late, 'the late entry exists');
  const departures = h.event().departures;
  assert.ok(
    departures.some(d => d.id === late.departure_id),
    'it points to an existing start'
  );
  await h.sync(NOW + 120000);
  assert.ok(
    h.event().departures.some(d => d.id === DB.prepare("SELECT departure_id FROM registrations WHERE id='late'").get().departure_id)
  );
  assert.equal(DB.prepare('SELECT COUNT(*) n FROM registrations').get().n, 2);
});

test('11: a postponed race keeps its starts and entries and suspends new ones; a confirmation reopens it', async () => {
  const h = harness();
  await h.sync();
  const seven = h.at('10-17T07:00'),
    reg = h.enter('101', seven),
    ids = h.event().departures.map(d => d.id);
  const week = status => [
    {
      week_number: 2,
      track_name: 'Long Beach Street Circuit',
      date_start: '2026-10-17',
      date_end: '2026-10-23',
      duration_minutes: 160,
      status
    }
  ];
  h.feed.season.championships[0] = series({weeks: week('postponed')});
  await h.sync(NOW + 60000);
  assert.equal(h.event().official_schedule_status, 'postponed');
  assert.deepEqual(
    h.event().departures.map(d => d.id),
    ids,
    'starts kept'
  );
  assert.ok(h.db.prepare('SELECT 1 FROM registrations WHERE id=?').get(reg), 'entry kept');
  assert.equal(h.notes('race_changed').filter(n => n.data.officialStatus === 'postponed').length, 1);
  // Even if the postponed week also drops a start, nothing moves while it is suspended.
  h.feed.season.championships[0] = series({weeks: week('postponed'), session_times_by_day: {'5': ['02:00'], '6': ['14:00']}});
  await h.sync(NOW + 120000);
  assert.deepEqual(
    h.event().departures.map(d => d.id),
    ids
  );
  h.feed.season.championships[0] = series({weeks: week('confirmed')});
  await h.sync(NOW + 180000);
  assert.equal(h.event().official_schedule_status, null);
  assert.equal(h.notes('race_changed').filter(n => n.data.officialStatus === 'confirmed').length, 1, 'pilots told it is back');
  assert.equal(h.db.prepare('SELECT departure_id FROM registrations WHERE id=?').get(reg).departure_id, seven.id);
});

test('12: a special event entered before its times are known keeps its pilots when the article publishes them', async () => {
  const h: any = harness();
  h.feed.season.championships.push({
    name: '2026 Indy 8 Hour',
    category: 'SPORTS CAR',
    typical_session_duration_minutes: 480,
    session_times_by_day: {'4': ['22:00']} as any,
    weeks: [
      {
        week_number: 1,
        track_name: 'Indianapolis Motor Speedway - Road Course',
        date_start: '2026-10-16',
        date_end: '2026-10-22',
        duration_minutes: 480
      }
    ]
  });
  h.feed.season.special_events = [
    {
      slug: 'indy-8hr',
      name: '8 Hours of Indianapolis',
      date_start: '2026-10-16',
      date_end: '2026-10-18',
      track_name: null,
      car_class: 'GT3'
    }
  ];
  await h.sync();
  const special = () => {
    const row = h.db
      .prepare("SELECT e.* FROM events e JOIN iracing_imports i ON i.event_id=e.id WHERE i.external_id LIKE 'special:indy-8hr%'")
      .get();
    return {...row, departures: JSON.parse(row.departures)};
  };
  const pending = special();
  assert.equal(pending.schedule_pending, 1);
  const tbd = pending.departures.find(d => d.tbd);
  assert.ok(tbd, 'one waiting start');
  h.db.prepare('INSERT INTO users(id,name,created_at) VALUES(?,?,0)').run('301', 'P301');
  h.db
    .prepare('INSERT INTO participants(id,name,user_id,created_by,created_at,community_id) VALUES(?,?,?,?,0,?)')
    .run('p301', 'P301', '301', '301', C1);
  h.db
    .prepare(
      `INSERT INTO registrations(id,event_id,departure_id,user_id,owner_user_id,name,name_key,category,car,car_preferences,car_any,status,created_at,participant_id,community_id)
    VALUES('early',?,?,'301','301','P301','p301','GT3','x','[]',1,'whole',0,'p301',?)`
    )
    .run(pending.id, tbd.id, C1);
  h.feed.posts = [
    {
      id: 9,
      date: '2026-10-12T09:00:00',
      link: 'https://www.iracing.com/x',
      title: {rendered: 'THIS WEEK: iRacing Indy 8 Hour | Special Event'},
      content: {
        rendered:
          '<p>8 hours</p><li>Timeslot #1: Friday at 22:00 GMT</li><li>Timeslot #2: Saturday at 07:00 GMT</li><li>Timeslot #3: Saturday at 12:00 GMT</li>'
      }
    }
  ];
  await h.sync(NOW + 60000);
  const published = special();
  assert.equal(published.schedule_pending, 0, 'times published');
  assert.equal(published.departures.filter(d => !d.tbd).length, 3);
  const reg = h.db.prepare("SELECT departure_id FROM registrations WHERE id='early'").get();
  assert.ok(reg, 'the early entry is kept');
  assert.equal(reg.departure_id, tbd.id, 'it waits on the same start until the pilot picks a time');
  assert.ok(
    published.departures.some(d => d.id === tbd.id && d.tbd),
    'the waiting start stays while used'
  );
  assert.equal(h.notes('choose_departure').filter(n => n.user_id === '301').length, 1, 'the pilot is asked to pick a time');
  await h.sync(NOW + 120000);
  assert.equal(h.notes('choose_departure').filter(n => n.user_id === '301').length, 1, 'once');
});

test('new season switched early: the ending season still syncs, and unpublished races are reported, not silently missing', async () => {
  const DB = new D1(),
    env: any = {DB};
  const week13 = {
    name: '13th Week - GT3 Challenge Fixed',
    series_id: 900,
    category: 'SPORTS CAR',
    typical_session_duration_minutes: 20,
    car_class: 'GT3',
    session_times_by_day: {'5': ['10:00']},
    weeks: [{week_number: 1, track_name: 'Monza', date_start: '2026-10-03', date_end: '2026-10-09', duration_minutes: 20}]
  };
  const feed = {
    old: {
      championships: [
        series({
          weeks: [
            {
              week_number: 12,
              track_name: 'Long Beach Street Circuit',
              date_start: '2026-10-03',
              date_end: '2026-10-09',
              duration_minutes: 160
            }
          ]
        })
      ],
      special_events: []
    },
    next: {championships: [week13], special_events: []}
  };
  let oldServed = true;
  const fetchImpl = async url => {
    const text = String(url);
    if (text.endsWith('manifest.json')) return Response.json({current: '2027S1', previous: '2026S4'});
    if (text.includes('2026_s4')) return oldServed ? Response.json(feed.old) : new Response('', {status: 404});
    if (text.includes('2027_s1')) return Response.json(feed.next);
    if (text.includes('wp-json')) return Response.json([]);
    return new Response('', {status: 404});
  };
  const imported = () =>
    DB.db
      .prepare("SELECT external_id FROM iracing_imports WHERE external_id LIKE 'series:%' ORDER BY external_id")
      .all()
      .map(row => row.external_id);
  const first = await syncIracingEvents(env, {timestamp: NOW, fetchImpl});
  assert.deepEqual(imported(), ['series:imsa-endurance-series:2026-10-03'], 'the last week of the ending season is still imported');
  assert.equal(first.awaitingCalendar, true);
  assert.deepEqual(first.errors, []);
  oldServed = false;
  feed.next.championships.push(
    series({
      series_id: 448,
      weeks: [{week_number: 1, track_name: 'Road Atlanta', date_start: '2026-10-17', date_end: '2026-10-23', duration_minutes: 160}]
    })
  );
  const second = await syncIracingEvents(env, {timestamp: NOW + 60000, fetchImpl});
  assert.deepEqual(
    imported(),
    ['series:imsa-endurance-series:2026-10-03', 'series:imsa-endurance-series:2026-10-17'],
    'the published races of the new season arrive'
  );
  assert.equal(second.awaitingCalendar, undefined);
  assert.deepEqual(second.errors, [], 'an ended season the feed no longer serves is not an error');
});

test('a special event left out for its unknown duration is told to the manager two months before, then forgotten once created', async () => {
  const h = harness();
  const special = name => [
    {
      name,
      slug: 'big-race',
      date_start: '2026-11-20',
      date_end: '2026-11-22',
      track_name: 'Daytona International Speedway',
      car_class: 'GT3 Class'
    }
  ];
  const told = async at => (await iracingSupervision(h.env, at)).conflicts.map(row => row.name);
  h.feed.season.special_events = special('Daytona Classic');
  await h.sync(Date.parse('2026-09-01T12:00:00Z'));
  assert.deepEqual(await told(Date.parse('2026-09-01T12:00:00Z')), []);
  assert.deepEqual(await told(NOW), ['Daytona Classic']);
  assert.deepEqual(await told(Date.parse('2026-11-23T12:00:00Z')), []);
  h.feed.season.special_events = special('Daytona 24');
  await h.sync(NOW);
  assert.deepEqual(await told(NOW), []);
  const race = h.db.prepare("SELECT * FROM events WHERE name='Daytona 24'").get();
  assert.equal(race.duration_minutes, 1440);
  assert.equal(race.schedule_pending, 1);
});
