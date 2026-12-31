import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  addToPath,
  cleanFrames,
  cleanPositions,
  cleanSnapshot,
  diff,
  ingest,
  mergeSnapshot,
  outlineLines,
  patch,
  publicFeed,
  raceGaps,
  readFeed,
  fairShare,
  rejoin,
  stationary,
  lapsLeft,
  timeAt,
  FIELD,
  prune,
  STALE_DROP
} from '../shared/live.ts';
import {LiveRoom, liveBudget} from '../server/live.ts';
import {hasCode} from './source.ts';

const TRACK = 'Circuit de la Sarthe';
// A field row in the plugin's order (shared/live.ts FIELD).
function row(car) {
  const base = {
    place: 1,
    cls: 'Hypercar',
    driver: 'R. Rival',
    vehicle: 'Rival #7',
    num: '7',
    laps: 10,
    dist: 0,
    pit: 0,
    stops: 0,
    pen: 0,
    last: 210,
    best: 209,
    ls1: 40,
    ls2: 120,
    bs1: 39.8,
    bs2: 119.5,
    cs1: null,
    cs2: null,
    behind: 0,
    lapsBehind: 0,
    next: 0,
    lapsNext: 0,
    finish: 0,
    x: 0,
    z: 0,
    ...car
  };
  return FIELD.map(key => base[key]);
}
// A snapshot: our car (id 1) and the field, the session at `et` seconds.
function snap({et = 1000, me = {}, field = [], session = 10, ...rest}: any = {}) {
  const ours = {id: 1, laps: 10, dist: 6000, place: 2, vehicle: 'FMT #17', num: '17', driver: 'N. Boulanger', ...(me.row || {})};
  return {
    v: 1,
    track: TRACK,
    session,
    et,
    end: 86400,
    maxLaps: 2147483647,
    length: 13626,
    air: 22,
    trackTemp: 31,
    rain: 0,
    wet: 0,
    me: {
      id: 1,
      driver: ours.driver,
      car: 'Ferrari 499P',
      vehicle: ours.vehicle,
      cls: 'Hypercar',
      compound: 'Medium',
      cur: 80,
      pit: ours.pit || 0,
      ve: 60,
      fuel: 50,
      capacity: 90,
      wheels: [
        [90, 85, 168, 600],
        [91, 86, 169, 610],
        [88, 90, 172, 450],
        [89, 91, 173, 455]
      ],
      damage: 0,
      stops: [],
      service: null,
      profile: null,
      ...me,
      row: undefined
    },
    field: [row(ours), ...field.map(row)],
    ...rest
  };
}

test('a snapshot is checked: our car must be in the field, numbers bounded, anything odd dropped', () => {
  assert.throws(() => cleanSnapshot({v: 3}), /Format/);
  assert.throws(() => cleanSnapshot({...snap(), track: ''}), /incomplète/);
  assert.throws(() => cleanSnapshot(snap({me: {id: 99}})), /Notre voiture/);
  const clean = cleanSnapshot(
    snap({
      field: [
        {id: 2, driver: '<b>x</b>\u0007', last: -1},
        {id: 3, laps: '12'}
      ],
      me: {ve: 400, profile: [1, 2, 3]},
      map: [[1, 2]]
    })
  );
  const rival = clean.field.find(car => car.id === 2);
  assert.equal(rival.driver, '<b>x</b>', 'control characters dropped, text kept as text (the page escapes it)');
  assert.equal(clean.field.length, 2, 'a row whose laps are not a number is dropped');
  assert.equal(clean.me.ve, null);
  assert.equal(clean.me.profile, null, 'a profile is 101 rising times or nothing');
  assert.equal(clean.map, null, 'a map has at least 50 points');
  assert.equal(clean.maxLaps, null, 'a time race has no lap count');
});

test("the room keeps each car's laps and stops, our energy and tyres per lap, stints and laps per driver", () => {
  const feeds = {};
  let et = 1000,
    laps = 10,
    rival = 10,
    ve = 60,
    wear = 90;
  const send = (extra: any = {}) =>
    ingest(
      feeds,
      cleanSnapshot(
        snap({
          et,
          me: {
            ve,
            row: {laps, dist: 100},
            wheels: [
              [wear, 85, 168, 600],
              [wear, 86, 169, 610],
              [wear, 90, 172, 450],
              [wear, 91, 173, 455]
            ],
            ...extra.me
          },
          field: [{id: 2, laps: rival, last: 211 + (rival % 2) * 0.4, pit: extra.rivalPit || 0, stops: extra.rivalStops || 0, place: 1}]
        })
      ),
      et * 1000,
      {id: 'u1', name: 'Nathan', color: '#b98cff'}
    );
  send();
  for (let lap = 0; lap < 6; lap++) {
    et += 210;
    laps++;
    rival++;
    ve -= 7;
    wear -= 0.6;
    send();
  }
  let feed = publicFeed(feeds[Object.keys(feeds)[0]]);
  assert.equal(feed.ours.ve5, 7);
  assert.equal(feed.ours.wear5[0], 0.6);
  assert.equal(feed.ours.lastWear[0], 0.6, "the last lap's wear per tyre, for the mur in SimHub");
  assert.ok(Math.abs(feed.cars[2].avg5 - 211.16) < 0.01, "the rival's last 5 laps");
  assert.deepEqual(feed.ours.drivers, {'N. Boulanger': 6});
  assert.equal(feed.pilot.name, 'Nathan');

  // The rival stops: 40 s from the lane entry to its exit, then 2 laps on.
  et += 5;
  send({rivalPit: 1});
  et += 40;
  send({rivalPit: 0, rivalStops: 1});
  et += 205;
  rival++;
  send({rivalStops: 1});
  et += 210;
  rival++;
  send({rivalStops: 1});
  feed = publicFeed(feeds[Object.keys(feeds)[0]]);
  assert.equal(feed.cars[2].stop, 40);
  assert.equal(feed.cars[2].sinceStop, 2);

  // We stop and Lucas takes the car: a new stint, his laps count for him; our stop as the plugin measured it.
  et += 30;
  send({me: {pit: 1, row: {laps, pit: 1}}});
  et += 60;
  send({
    me: {
      driver: 'L. Martin',
      row: {laps, driver: 'L. Martin'},
      stops: [{lap: laps, lane: 62.5, stopped: 31, ve: 60, tyres: 4, drive: 21.2, driver: 'N. Boulanger'}]
    }
  });
  for (let lap = 0; lap < 3; lap++) {
    et += 210;
    laps++;
    ve -= 7;
    send({me: {driver: 'L. Martin', row: {laps, driver: 'L. Martin'}}});
  }
  feed = publicFeed(feeds[Object.keys(feeds)[0]]);
  assert.deepEqual(feed.ours.drivers, {'N. Boulanger': 6, 'L. Martin': 3});
  assert.deepEqual(
    feed.ours.stints.map(stint => [stint.driver, stint.laps]),
    [
      ['N. Boulanger', 6],
      ['L. Martin', 3]
    ]
  );
  assert.equal(feed.ours.stops.length, 1);
  assert.equal(feed.ours.stops[0].drive, 21.2);
  // Each stint sums itself up: energy per lap and the stop that ended it.
  assert.equal(feed.ours.stints[0].ve, 7);
  assert.equal(feed.ours.stints[0].stop.lane, 62.5);
  assert.equal(feed.ours.stints[1].stop, null);

  // The session starts again: history from scratch.
  et = 10;
  send();
  assert.deepEqual(publicFeed(feeds[Object.keys(feeds)[0]]).ours.drivers, {});
  assert.deepEqual(prune(feeds, et * 1000 + STALE_DROP + 1), {});
});

test("LMU's fair share: 50 % / N of the team's laps each, rounded down, today and at the flag", () => {
  assert.deepEqual(fairShare({A: 30, B: 20}), {
    share: 0.25,
    team: 50,
    now: 12,
    end: 12,
    rows: [
      {name: 'A', laps: 30, missingNow: 0, missingEnd: 0},
      {name: 'B', laps: 20, missingNow: 0, missingEnd: 0}
    ]
  });
  const three = fairShare({A: 200, B: 120, C: 10}, 60);
  assert.equal(three.now, Math.floor(330 / 6));
  assert.equal(three.end, Math.floor(390 / 6));
  assert.equal(three.rows.find(item => item.name === 'C').missingEnd, 65 - 10);
  assert.equal(fairShare({}).rows.length, 0);
});

test("a stop's time stopped: refill at the game's rate, tyres during or after it, else our own stops", () => {
  const service = {connect: 2, energyRate: 2.5, fuelRate: 2, tyres4: 22, tyresAlong: 1};
  assert.equal(stationary('energy', {service, energy: 40, fuel: null, capacity: 90}), 2 + 60 / 2.5);
  assert.equal(stationary('tyres', {service, energy: 40, fuel: null, capacity: 90}), 26);
  assert.equal(stationary('tyres', {service: {...service, tyresAlong: 0}, energy: 90, fuel: null, capacity: 90}), 2 + 4 + 22);
  assert.equal(stationary('energy', {service, energy: null, fuel: 30, capacity: 90}), 2 + 60 / 2, 'no virtual energy: the fuel tank');
  assert.equal(
    stationary('tyres', {
      service: null,
      energy: 50,
      stops: [
        {tyres: 4, stopped: 30},
        {tyres: 4, stopped: 34},
        {tyres: 0, stopped: 20}
      ]
    }),
    32
  );
});

test('the rejoin: each car moved at its own pace until we are out of the pits, the gap on track at our pace', () => {
  const feeds = {};
  const base = {length: 10000, me: {row: {laps: 10, dist: 5000}}};
  // A car 10 s behind us on track, as fast; one 30 s ahead; one in the pits 8 s ahead.
  const field = [
    {id: 2, laps: 10, dist: 4500, place: 3, vehicle: 'Behind #2'},
    {id: 3, laps: 10, dist: 6500, place: 1, vehicle: 'Ahead #3'},
    {id: 4, laps: 10, dist: 5400, place: 2, pit: 1, vehicle: 'Pits #4'}
  ];
  const feed = ingest(feeds, cleanSnapshot(snap({...base, field})), 0);
  const view = readFeed(publicFeed(feed));
  // Pace 200 s a lap for everyone (straight-line lap, no recorded one yet).
  view.ours.avg5 = 200;
  for (const id of [1, 2, 3, 4]) view.cars[id].avg5 = 200;
  const result = rejoin(view, 50);
  // Half a lap to the line (100 s) and the stop: 150 s on; the others moved the same 150 s, we only 100 s.
  assert.equal(result.tau, 150);
  const gap = id => [...result.ahead, ...result.behind].find(item => item.car.id === id).gap;
  assert.equal(gap(2), 40, 'the car 10 s behind is 40 s ahead once we lost 50 s');
  assert.equal(gap(3), 80);
  assert.equal(gap(4), -92, 'a car in the pits is not moved: we rejoin ahead of it');
  assert.ok(result.ahead.every(item => item.plus > 0.3));
  assert.equal(result.place, 3, 'the car 10 s behind passed us during the stop');
  assert.equal(timeAt(null, 0.25, 200), 50);
  assert.equal(
    timeAt(
      [...Array(101).keys()].map(k => k * 2),
      0.5,
      100
    ),
    50
  );
});

test('laps to the flag: the rest of this lap, then whole laps until the clock runs out', () => {
  const s = cleanSnapshot(snap({et: 1000, end: 1000 + 650, length: 10000, me: {row: {dist: 5000}}} as any));
  assert.equal(lapsLeft(s, 200), 3.5, 'half a lap, then laps ending 300, 500 and 700 s from now');
  assert.equal(lapsLeft(cleanSnapshot(snap({maxLaps: 30, field: [{id: 2, laps: 12}]} as any)), 200), 18);
});

// The hibernation API of a Durable Object, enough for the room.
function fakeRoom() {
  const stored = new Map(),
    sockets = [];
  const state: any = {
    storage: {
      list: async ({prefix}) => new Map([...stored].filter(([key]) => key.startsWith(prefix))),
      put: async items => {
        for (const [key, value] of Object.entries(items)) stored.set(key, structuredClone(value));
      },
      delete: async keys => {
        for (const key of keys) stored.delete(key);
      }
    },
    getWebSockets: tag => sockets.filter(socket => socket.tag === tag)
  };
  const socket = (tag, attachment) => {
    const item = {
      tag,
      sent: [],
      closed: null,
      attachment,
      deserializeAttachment: () => item.attachment,
      serializeAttachment: value => {
        item.attachment = value;
      },
      send: message => item.sent.push(message),
      close: code => {
        item.closed = code;
      }
    };
    sockets.push(item);
    return item;
  };
  return {room: new LiveRoom(state, {}), stored, socket};
}

test("the room passes a pilot's snapshot to every page watching, then only what changed, and writes the history aside", async () => {
  const {room, stored, socket} = fakeRoom();
  const until = Date.now() + 60_000;
  const driver: any = socket('driver', {role: 'driver', user: 'u1', name: 'Nathan', color: '#b98cff', until});
  const viewer: any = socket('viewer', {role: 'viewer', user: 'u2', until});
  const late = socket('viewer', {role: 'viewer', user: 'u3', until: Date.now() - 1});
  await room.webSocketMessage(driver, JSON.stringify(snap({field: [{id: 2, x: 120.4, z: -30.6}]})));
  assert.equal(viewer.sent.length, 1);
  const message = JSON.parse(viewer.sent[0]);
  assert.equal(message.type, 'feed', 'the room has no copy yet: the whole feed');
  assert.equal(message.feed.pilot.name, 'Nathan');
  assert.equal(late.closed, 4001, 'a page past its time reconnects, so its rights are checked again');
  assert.equal(driver.sent.length, 0, 'plugin 1.5 never hears from the room (it would close)');
  await room.webSocketMessage(viewer, JSON.stringify(snap()));
  await room.webSocketMessage(driver, '{"v":1}');
  await room.webSocketMessage(driver, 'x'.repeat(300_000));
  assert.equal(viewer.sent.length, 1, "only a pilot's valid snapshot is passed on");
  // Then only what changed; the page rebuilds the same feed from its copy.
  await room.webSocketMessage(driver, JSON.stringify(snap({et: 1000.5, field: [{id: 2, x: 125, z: -30.6, dist: 50}]})));
  const second = JSON.parse(viewer.sent[1]);
  assert.equal(second.type, 'patch');
  assert.ok(viewer.sent[1].length < viewer.sent[0].length / 4, `${viewer.sent[1].length} vs ${viewer.sent[0].length}`);
  const rebuilt = patch(message.feed, second.patch);
  assert.deepEqual(rebuilt, room.sent.get(`${TRACK}|10|FMT #17`));
  assert.equal(readFeed(rebuilt).snap.field[1].dist, 50);
  assert.equal(readFeed(rebuilt).snap.field[0].vehicle, 'FMT #17', 'the field comes as rows, read back into cars');
  assert.equal(readFeed(rebuilt).snap.field[1].x, null, 'no positions for a page without the map');
  assert.equal(second.pos, undefined);
  // The map shown: the positions too, to the metre.
  await room.webSocketMessage(viewer, JSON.stringify({type: 'view', watch: true, map: true}));
  await room.webSocketMessage(driver, JSON.stringify(snap({et: 1000.8, field: [{id: 2, x: 125, z: -30.6, dist: 60}]})));
  assert.deepEqual(JSON.parse(viewer.sent.at(-1)).pos, [
    [1, 0, 0],
    [2, 125, -31]
  ]);
  // Hidden: nothing; shown again: everything.
  await room.webSocketMessage(viewer, JSON.stringify({type: 'view', watch: false}));
  const count = viewer.sent.length;
  await room.webSocketMessage(driver, JSON.stringify(snap({et: 1000.9})));
  assert.equal(viewer.sent.length, count);
  assert.equal(room.sent.size, 0, 'nobody watching: no copy kept');
  await room.webSocketMessage(viewer, JSON.stringify({type: 'view', watch: true}));
  const hello = JSON.parse(viewer.sent.at(-1));
  assert.equal(hello.type, 'hello');
  assert.equal(hello.feeds[0].snap.et, 1000.9);
  assert.deepEqual(hello.pos[`${TRACK}|10|FMT #17`][0], [1, 0, 0]);
  room.savedAt = 0;
  await room.webSocketMessage(driver, JSON.stringify(snap({et: 1001})));
  assert.deepEqual([...stored.keys()].sort(), [`feed:${TRACK}|10|FMT #17`, `path:${TRACK}`]);
  assert.equal(stored.get(`feed:${TRACK}|10|FMT #17`).snap.et, 1001);

  // The car goes on to the qualifying: only that session is shown and kept, the field's path carries on.
  await room.webSocketMessage(driver, JSON.stringify(snap({et: 20, session: 6})));
  room.savedAt = 0;
  await room.webSocketMessage(driver, JSON.stringify(snap({et: 21, session: 6})));
  assert.deepEqual([...stored.keys()].sort(), [`feed:${TRACK}|6|FMT #17`, `path:${TRACK}`]);
  assert.ok(stored.get(`feed:${TRACK}|6|FMT #17`).path.some(Boolean));
  assert.deepEqual([...room.sent.keys()], [`${TRACK}|6|FMT #17`], "the earlier session's copy is dropped");
});

test('plugin 1.6 sends only what changed; the room asks for everything when it lost the snapshot, and says who watches', async () => {
  const {room, socket} = fakeRoom();
  const until = Date.now() + 60_000;
  const driver: any = socket('driver', {role: 'driver', user: 'u1', name: 'Nathan', until, conn: 'c1'});
  const full = {...snap(), v: 2, full: true};
  await room.webSocketMessage(driver, JSON.stringify({v: 2, et: 1001, fd: [[1, 7, 6100]]}));
  assert.deepEqual(JSON.parse(driver.sent.at(-1)), {type: 'full'}, 'changes with nothing to build on: everything is asked for');
  await room.webSocketMessage(driver, JSON.stringify(full));
  assert.deepEqual(JSON.parse(driver.sent.at(-1)), {type: 'mode', watch: false, map: false}, 'nobody watching: the plugin is told');
  const feed = () => Object.values(room.feeds)[0];
  await room.webSocketMessage(driver, JSON.stringify({v: 2, et: 1001, me: {ve: 58}, fd: [[1, 7, 6100, 6, 11, 11, 211.5]]}));
  assert.equal(feed().snap.et, 1001);
  assert.equal(feed().snap.me.ve, 58);
  assert.equal(feed().snap.me.driver, 'N. Boulanger', 'what did not change stays');
  const me = feed().snap.field.find(car => car.id === 1);
  assert.deepEqual([me.dist, me.laps, me.last], [6100, 11, 211.5]);
  assert.equal(feed().ours.laps.at(-1).ve, 2, 'the history goes on from the changes');
  await room.webSocketMessage(driver, JSON.stringify({v: 2, et: 1002, fd: [[99, 7, 10]]}));
  assert.deepEqual(JSON.parse(driver.sent.at(-1)), {type: 'full'}, 'a car the room does not know: everything again');
  const sentBefore = driver.sent.length;
  const viewer: any = socket('viewer', {role: 'viewer', user: 'u2', until, watch: true, map: false});
  await room.tellDrivers();
  assert.deepEqual(JSON.parse(driver.sent.at(-1)), {type: 'mode', watch: true, map: false});
  await room.webSocketMessage(viewer, JSON.stringify({type: 'view', watch: true, map: true}));
  assert.deepEqual(JSON.parse(driver.sent.at(-1)), {type: 'mode', watch: true, map: true});
  await room.webSocketMessage(viewer, JSON.stringify({type: 'view', watch: true, map: true}));
  assert.equal(driver.sent.length, sentBefore + 2, 'told only when it changes');
  await room.webSocketClose(viewer, 1000);
  assert.deepEqual(JSON.parse(driver.sent.at(-1)), {type: 'mode', watch: false, map: false}, 'the last page gone');
  assert.equal(mergeSnapshot(null, {v: 1}), null);
});

test('plugin 2.0: the last second of our car goes to the pages watching with the snapshot, never into the history', async () => {
  const {room, socket} = fakeRoom();
  const until = Date.now() + 60_000;
  const driver: any = socket('driver', {role: 'driver', user: 'u1', name: 'Nathan', until, conn: 'c1'});
  const viewer = socket('viewer', {role: 'viewer', user: 'u2', until, watch: true, map: false});
  const frames = Array.from({length: 10}, (_, k) => [6000 + k * 7.4, 266.4, 100, 0, -3, 6]);
  const settings = {
    control: {tc: 4, cut: 3, slip: 5, abs: 7, map: 2, mig: 1, arbF: 3, arbR: 4, bias: 54.2, odd: 9},
    limits: 1.5,
    battery: 62,
    regen: 180,
    delta: -0.21,
    water: 88,
    oil: 102
  };
  await room.webSocketMessage(driver, JSON.stringify({...snap({me: settings}), v: 2, full: true, tm: frames}));
  const shown = JSON.parse(viewer.sent.at(-1)).feed;
  assert.deepEqual(
    shown.snap.me.control,
    {tc: 4, cut: 3, slip: 5, abs: 7, map: 2, mig: 1, arbF: 3, arbR: 4, bias: 54.2},
    'the settings in the car, nothing else'
  );
  assert.deepEqual([shown.snap.me.battery, shown.snap.me.delta, shown.snap.me.water], [62, -0.21, 88]);
  assert.ok(Array.isArray(shown.ours.laps), 'our laps for the lap history');
  assert.deepEqual(JSON.parse(viewer.sent.at(-1)).tm, cleanFrames(frames));
  await room.webSocketMessage(driver, JSON.stringify({v: 2, et: 1001, me: {ve: 58}, tm: frames.slice(0, 3)}));
  assert.equal(JSON.parse(viewer.sent.at(-1)).tm.length, 3, 'with the changes too');
  const feed: any = Object.values(room.feeds)[0];
  assert.equal(feed.snap.tm, undefined);
  assert.equal(room.bases.get('c1').tm, undefined, 'the next changes do not carry old frames');
  await room.webSocketMessage(driver, JSON.stringify({v: 2, et: 1002, me: {ve: 57}}));
  assert.equal(JSON.parse(viewer.sent.at(-1)).tm, undefined);
  assert.deepEqual(cleanFrames([[10.4, 120.06, 140, -5, -150, 3], ['x', 1], [null, 2], 'odd']), [[10, 120.1, null, null, null, 3]]);
  assert.equal(cleanFrames(Array.from({length: 80}, () => [1, 1, 1, 1, 1, 1])).length, 60);
  assert.equal(cleanFrames(null).length, 0);
});

test("plugin 2.4: quick messages pass our car's frames to every page shown and the positions to the map, nothing stored", async () => {
  const {room, stored, socket} = fakeRoom();
  const until = Date.now() + 60_000;
  const driver: any = socket('driver', {role: 'driver', user: 'u1', name: 'Nathan', until, conn: 'c1'});
  const board = socket('viewer', {role: 'viewer', user: 'u2', until, watch: true, map: false});
  const mapPage = socket('viewer', {role: 'viewer', user: 'u3', until, watch: true, map: true});
  const hidden = socket('viewer', {role: 'viewer', user: 'u4', until, watch: false, map: true});
  const quick = {
    v: 2,
    f: 1,
    et: 1000.2,
    tm: [
      [6000, 266.4, 100, 0, -3, 6],
      [6007, 266.9, 100, 0, -2, 6]
    ],
    pos: [
      [2, 130.4, -28.6],
      [1, 'x', 0]
    ]
  };
  await room.webSocketMessage(driver, JSON.stringify(quick));
  assert.equal(board.sent.length, 0, 'before its first snapshot the room does not know the car');
  await room.webSocketMessage(driver, JSON.stringify(snap({field: [{id: 2, x: 120, z: -30}]})));
  const counts = [board.sent.length, mapPage.sent.length, hidden.sent.length];
  room.savedAt = Date.now();
  await room.webSocketMessage(driver, JSON.stringify(quick));
  const toBoard = JSON.parse(board.sent.at(-1)),
    toMap = JSON.parse(mapPage.sent.at(-1));
  assert.equal(toBoard.type, 'fast');
  assert.equal(toBoard.key, `${TRACK}|10|FMT #17`);
  assert.equal(toBoard.et, 1000.2);
  assert.deepEqual(toBoard.tm, cleanFrames(quick.tm));
  assert.equal(toBoard.pos, undefined, 'no positions for a page without the map');
  assert.deepEqual(toMap.pos, [[2, 130, -29]]);
  assert.equal(hidden.sent.length, counts[2], 'nothing to a hidden page');
  assert.deepEqual(
    [room.feeds[toBoard.key].snap.field[1].x, room.feeds[toBoard.key].snap.field[1].z],
    [130, -29],
    'a page opening gets the latest place'
  );
  assert.equal(room.feeds[toBoard.key].snap.et, 1000, 'the snapshot itself is untouched');
  // Positions alone go only to the map.
  await room.webSocketMessage(driver, JSON.stringify({v: 2, f: 1, et: 1000.4, pos: [[2, 131, -28]]}));
  assert.equal(board.sent.length, counts[0] + 1);
  assert.equal(mapPage.sent.length, counts[1] + 2);
  assert.equal(stored.size, 0, 'nothing written');
  assert.equal(cleanPositions('x'), null);
  assert.equal(cleanPositions(Array.from({length: 200}, (_, k) => [k, 1, 1])).length, 120);
});

test("plugin 2.4: the tread's three temperatures per wheel, as the game shows them; none from older plugins", () => {
  const wheels = [
    [90, 85, 170, 500, [92, 88, 81]],
    [90, 85, 170, 500],
    [90, 85, 170, 500, [92, 'x', 81]],
    [90, 85, 170, 500, [92, 88, 900]]
  ];
  const read = cleanSnapshot(snap({me: {wheels}})).me.wheels;
  assert.deepEqual(
    read.map(wheel => wheel.tread),
    [[92, 88, 81], null, null, null]
  );
  assert.equal(read[0].carcass, 85);
});

test('plugin 2.4: the eight dent zones and the rear wing come off; none from older plugins', () => {
  const read = dents => cleanSnapshot(snap({me: {dents, detached: true}})).me;
  assert.deepEqual(read([0, 1, 0, 0, 2, 0, 0, 0]).dents, [0, 1, 0, 0, 2, 0, 0, 0]);
  assert.equal(read([0, 1, 0, 0, 2, 0, 0, 0]).detached, true);
  for (const bad of [undefined, [0, 1], [0, 1, 0, 0, 3, 0, 0, 0], 'x']) assert.equal(read(bad).dents, null);
  assert.equal(cleanSnapshot(snap({me: {detached: 1}})).me.detached, false);
});

test('only what changed, and the same value back once applied', () => {
  const before = {a: 1, list: [1, 2, {x: 1}], gone: true, keep: {deep: [1, 2]}, swap: [1]};
  const after = {a: 2, list: [1, 3, {x: 1, y: null}, 4], keep: {deep: [1, 2]}, swap: {n: 1}, fresh: 'é'};
  const change: any = diff(before, after);
  assert.equal(change.keep, undefined, 'nothing about what stays');
  assert.deepEqual(patch(before, change), after);
  assert.deepEqual(before.list, [1, 2, {x: 1}], 'the copy it builds on is left as it was');
  assert.deepEqual(patch([1, 2, 3], diff([1, 2, 3], [1])), [1]);
  assert.equal(diff({a: [1]}, {a: [1]}), undefined);
});

test('the room measures the race gaps by class: seconds to the class leader and to the car ahead, laps once lapped', () => {
  const feeds = {},
    trails = new Map();
  let feed;
  // Cars 1 (ours, P2) and 3 (P1) Hypercars, 1 runs 100 m behind 3; car 2 a GT3 two laps down.
  for (let et = 1000; et <= 1010; et++) {
    feed = ingest(
      feeds,
      cleanSnapshot(
        snap({
          et,
          me: {row: {place: 2, dist: 5000 + (et - 1000) * 50}},
          field: [
            {id: 3, place: 1, dist: 5100 + (et - 1000) * 50, laps: 10},
            {id: 2, place: 3, cls: 'GT3', laps: 8, dist: 1000}
          ]
        })
      ),
      et * 1000
    );
    var gaps = raceGaps(feed, trails);
  }
  assert.deepEqual(gaps[1], {lead: 2, ahead: 2}, '100 m at 50 m/s');
  assert.equal(gaps[3], undefined, 'the class leader has none');
  assert.equal(gaps[2], undefined, 'alone in its class');
  feed = ingest(
    feeds,
    cleanSnapshot(snap({et: 1011, me: {row: {place: 2, laps: 8, dist: 5000}}, field: [{id: 3, place: 1, dist: 5100, laps: 10}]})),
    1011_000
  );
  assert.deepEqual(raceGaps(feed, trails)[1], {leadLaps: 2, aheadLaps: 2});
  assert.deepEqual(publicFeed(feed, {1: {leadLaps: 2}}).cars[1].leadLaps, 2);
  assert.deepEqual(
    raceGaps(ingest(feeds, cleanSnapshot(snap({et: 1011, session: 1})), 1012_000), trails),
    {},
    'practice: the page compares best laps'
  );
});

test('only the session under way counts: a restart, a server joined mid-session or another end starts the feed over', () => {
  const feeds = {},
    paths = {};
  const send = (et, at, extra: any = {}) => ingest(feeds, cleanSnapshot(snap({et, session: 1, ...extra})), at * 1000, null, paths);
  const first = send(1000, 0);
  send(1100, 100);
  assert.equal(send(1200, 200), first, 'the same session goes on');
  assert.equal(send(1300, 2000), first, 'a long drop (paused game, PC changed for a swap) keeps it');
  const joined = send(5000, 2100);
  assert.notEqual(joined, first, "the game's clock ran ahead of the real one: another server");
  assert.notEqual(send(4990, 2101), joined, 'the clock went back: a restart');
  const now = Object.values(feeds)[0];
  assert.notEqual(send(5000, 2110, {end: 7200}), now, 'another planned end');
  assert.equal(Object.keys(feeds).length, 1);
  assert.ok(paths[TRACK].some(Boolean), "the field's path is kept for the next session on the track");
  const other = send(10, 2120, {session: 2});
  assert.deepEqual(Object.keys(feeds), [other.key], 'a new session of the same car drops its earlier ones');
  assert.deepEqual(other.path, paths[TRACK]);
  assert.ok(publicFeed(other).since > publicFeed(first).since);
});

test('two of us in the same car, each in a session of his own, keep a feed each; a driver swap stays in one', () => {
  const feeds = {},
    nathan = {id: 'u1', name: 'Nathan'},
    hugo = {id: 'u2', name: 'Hugo'};
  const send = (who, et, at, extra: any = {}) => ingest(feeds, cleanSnapshot(snap({et, session: 1, ...extra})), at * 1000, who);
  const mine = send(nathan, 1000, 0),
    his = send(hugo, 300, 0.5);
  assert.notEqual(his, mine);
  for (let at = 1; at < 30; at++) {
    assert.equal(send(nathan, 1000 + at, at), mine, 'no swapping back and forth');
    assert.equal(send(hugo, 300 + at, at + 0.5), his);
  }
  assert.equal(Object.keys(feeds).length, 2);
  assert.equal(his.pilot.name, 'Hugo');
  assert.equal(mine.ours.laps.length + his.ours.laps.length, 0);
  // Hugo stops; later Nathan restarts his session: Hugo's old feed goes with the earlier sessions.
  const again = send(nathan, 10, 200);
  assert.deepEqual(Object.keys(feeds), [again.key]);
  // A driver swap: Nathan hands the car to Hugo in the same session, a second apart.
  const swap = {};
  const into = (who, et, at) => ingest(swap, cleanSnapshot(snap({et})), at * 1000, who);
  const race = into(nathan, 5000, 0);
  into(nathan, 5010, 10);
  assert.equal(into(hugo, 5012, 12), race, 'the same session: one feed');
  assert.equal(Object.keys(swap).length, 1);
  // Two of our cars in that session, even under the same name: two feeds.
  const other = ingest(swap, cleanSnapshot(snap({et: 5013, me: {id: 2, row: {id: 2}}, field: [{id: 1}]})), 13_000, {id: 'u3', name: 'Léo'});
  assert.notEqual(other, race);
  assert.equal(Object.keys(swap).length, 2);
});

test('the plugin and the pages reach the room only through their checks', async () => {
  const live = readFileSync(new URL('../server/live.ts', import.meta.url), 'utf8');
  const combos = readFileSync(new URL('../server/combos.ts', import.meta.url), 'utf8');
  hasCode(
    combos,
    /path === '\/api\/combos\/plugin\/live' \|\| path === '\/api\/combos\/plugin\/live\/pass'\) \{\n\s+const \{community, user\} = await pluginAccess\(request, env(?:, ctx)?\);/
  );
  // The relay (second Cloudflare account) opens a room only with a pass the site signed after those same checks.
  const relay = readFileSync(new URL('../relay/worker.ts', import.meta.url), 'utf8');
  hasCode(relay, /const pass = await readPass\(env\.RELAY_SECRET, url\.searchParams\.get\('pass'\)\);\n\s+if \(!pass\) return text\(/);
  hasCode(relay, /openLive\(request, env, pass\.c, \{Role:pass\.r/);
  hasCode(
    combos,
    /path === '\/api\/combos\/live'\) \{\n\s+if \(request\.headers\.get\('Origin'\) !== siteOrigin\(request, env\)\) fail\(403/
  );
  hasCode(live, /env\.LIVE\.idFromName\(communityId\)/);
  const entry = readFileSync(new URL('../server/worker-with-migrations.ts', import.meta.url), 'utf8');
  hasCode(entry, /export \{LiveRoom\} from '\.\/live\.ts';/);
  hasCode(entry, /if \(response\.status === 101\) return response;\n\s+const page = withoutEdgeScripts\(response\);/);
  for (const file of [
    'wrangler.jsonc',
    'wrangler.dev.jsonc',
    'wrangler.prod.jsonc',
    'wrangler.relay-dev.jsonc',
    'wrangler.relay-prod.jsonc'
  ]) {
    const config = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.match(config, /"durable_objects": \{ "bindings": \[\{ "name": "LIVE", "class_name": "LiveRoom" \}\] \}/, file);
    assert.match(config, /"new_sqlite_classes": \["LiveRoom"\]/, file);
  }
  // The mur (PitData's organisation): full screen, five tabs, CSP checks.
  const wall = readFileSync(new URL('../mur.html', import.meta.url), 'utf8');
  assert.match(wall, /<main id="pw-app"/);
  assert.doesNotMatch(wall, /<script>|\son[a-z]+=/i);
  const wallCode = readFileSync(new URL('../front/pit-wall.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(wallCode, /\son[a-z]+="/i);
  for (const tab of ['board', 'chrono', 'car', 'tele', 'map']) hasCode(wallCode, new RegExp(`\\['${tab}', '`));
});

test("without the game's map, the outline is the path the field drives, drawn as far as it is known", () => {
  const feeds = {};
  // 12 rivals spread over the lap, moving 300 m a second; our car in the pit lane.
  const send = et =>
    ingest(
      feeds,
      cleanSnapshot(
        snap({
          et,
          me: {row: {pit: 1, x: 1, z: 1}},
          field: Array.from({length: 12}, (_, index) => {
            const dist = (et * 300 + index * 1135) % 13626,
              angle = (dist / 13626) * 2 * Math.PI;
            return {id: index + 2, dist, x: Math.cos(angle) * 2000, z: Math.sin(angle) * 2000, pit: index === 11 ? 1 : 0};
          })
        })
      ),
      et * 1000
    );
  send(1000);
  const feed = feeds[Object.keys(feeds)[0]];
  let outline = publicFeed(feed).outline;
  assert.equal(outline.length, 546, 'one place per 25 m of the lap');
  assert.equal(outline.filter(Boolean).length, 11, 'one point per car on track, none for the one in the pit lane');
  assert.equal(outlineLines(outline, 13626).length, 0, 'lone points are not drawn');
  for (let et = 1001; et < 1200; et++) send(et);
  outline = publicFeed(feed).outline;
  assert.ok(
    outline.every(point => !point || Math.abs(Math.hypot(...point) - 2000) < 1),
    'only cars on track, never the one in the pit lane'
  );
  const lines = outlineLines(outline, 13626);
  assert.equal(lines.length, 1);
  assert.ok(lines[0].closed && lines[0].points.length === outline.filter(Boolean).length);
  // The page fills the room's gaps with its own: an addToPath of the same snapshots gives the same places.
  const mine = addToPath(null, cleanSnapshot(snap({et: 1300, field: [{id: 2, dist: 100, x: 5, z: 6}]})));
  assert.deepEqual(mine[4], [5, 6]);
});

test('the outline is cut where a stretch of the lap is unknown, and joined over the line', () => {
  const path: any = Array(100)
    .fill(null)
    .map((_, index) => (index < 40 || index > 60 ? [index, 0] : null));
  const lines = outlineLines(path, 10000);
  assert.equal(lines.length, 1, 'the two ends meet over the line: one open line from index 61 round to 39');
  assert.equal(lines[0].closed, false);
  assert.deepEqual(lines[0].points[0], [61, 0]);
  assert.deepEqual(lines[0].points.at(-1), [39, 0]);
  assert.deepEqual(
    outlineLines(Array.from({length: 30}, (_, index) => [index, 1])),
    [{points: Array.from({length: 30}, (_, index) => [index, 1]), closed: true}],
    "the game's map is one closed line"
  );
});

test('gaps on track: seconds since the car ahead was here, laps once a whole lap down', async () => {
  const {addToTrail, trackGap, runOf} = await import('../shared/live.ts');
  const L = 10000,
    trail = [];
  // The car ahead runs 50 m/s: at et 100 it is 500 m in lap 3.
  for (let et = 0; et <= 100; et++) addToTrail(trail, et, 2 * L + et * 50 - 4500 + 4500);
  const ref: any = {laps: 2, dist: 5000},
    car = {laps: 2, dist: 4000};
  assert.equal(runOf(ref, L), 25000);
  assert.deepEqual(trackGap(car as any, ref, L, 100, trail), {seconds: 20});
  assert.deepEqual(
    trackGap({laps: 1, dist: 4000} as any, ref, L, 100, trail),
    {laps: 1},
    'lapped: the game gives no seconds, we give laps'
  );
  assert.deepEqual(trackGap(car as any, ref, L, 100, [], 200), {seconds: 20}, 'no trail yet: the distance at their pace');
  assert.equal(trackGap(car as any, ref, L, 100, []), null);
  assert.deepEqual(trackGap(ref, car as any, L, 100, trail), {seconds: 0});
  // One reading behind at the line is skipped, a car sent back to the garage starts over.
  const odd = [{et: 0, d: 9990}];
  addToTrail(odd, 1, 0);
  assert.equal(odd.length, 1);
  addToTrail(odd, 2, 10040);
  assert.equal(odd.length, 2);
  for (let et = 3; et < 8; et++) addToTrail(odd, et, 100);
  assert.equal(odd.length, 1);
});

test("every car's tyres, damage and energy per lap: the game's figures kept, bounded, averaged over 5 laps", () => {
  const clean = cleanSnapshot(snap({field: [{id: 2, cmp: 'Medium', dmg: 140, veLap: 6.5}, {id: 3}]}));
  const rival = clean.field.find(car => car.id === 2),
    old = clean.field.find(car => car.id === 3);
  assert.equal(rival.cmp, 'Medium');
  assert.equal(rival.dmg, null, 'damage is 0 to 100');
  assert.equal(rival.veLap, 6.5);
  assert.deepEqual([old.cmp, old.dmg, old.veLap], [null, null, null], 'a row from an older plugin has none');

  // Car 2 gives its energy per lap, car 3 only its tank: what each lap used comes from the drop of the tank.
  const feeds = {};
  let et = 1000,
    laps = 10,
    tank2 = 80,
    tank3 = 90;
  const send = () =>
    ingest(
      feeds,
      cleanSnapshot(
        snap({
          et,
          me: {row: {laps, dist: 100}},
          field: [
            {id: 2, laps, tank: tank2, veLap: 7.2, place: 1},
            {id: 3, laps, tank: tank3, place: 3}
          ]
        })
      ),
      et * 1000
    );
  send();
  for (let lap = 0; lap < 3; lap++) {
    et += 210;
    laps++;
    tank2 -= 7;
    tank3 -= 6;
    send();
  }
  const feed = publicFeed(feeds[Object.keys(feeds)[0]]);
  assert.equal(feed.cars[2].use5, 7.2, "the game's figure first");
  assert.equal(feed.cars[3].use5, 6, 'the first lap seen has no start, the next two used 6 each');
});

test('plugin 2.5: what LMU Drive reads (inner layer, compound per wheel, aids, hybrid, game gaps, session); none from older plugins', () => {
  const wheels = [
    [90, 85, 170, 500, [92, 88, 81], [95, 93, 90], 85, 1, 0, false, false],
    [90, 85, 170, 500, [92, 88, 81], [95, 'x', 90], 0, 300, 0, 'yes', true],
    [90, 85, 170, 500],
    [90, 85, 170, 500]
  ];
  const me = {
    wheels,
    aids: {abs: true, tc: false, pitLimiter: false, limiter: false, wipers: 1, lights: 0},
    liftCoast: 120,
    motor: {state: 2, temp: 61.5, water: 44, rpm: 8000, torque: 150, soc: 54.2},
    gaps: [1.234, 'x'],
    impact: [812.5, 4200],
    flag: 6,
    pitState: 0,
    optimal: 207.9,
    predicted: -3,
    impacts: 2,
    lockups: 1
  };
  const read = cleanSnapshot(
    snap({
      me,
      sectorFlags: [0, 1, 0],
      grip: 3,
      clouds: 2,
      tod: 58788,
      wetAvg: 0.1,
      wind: 3.2,
      limitsPenalty: 4,
      field: [
        {id: 2, wcmp: '1.0 1.0 2.0 2.0', pst: 4, flag: 0, yellow: 0, outLaps: 2, lane: 53.6, box: 18.1},
        {id: 3, wcmp: 'medium'}
      ]
    } as any)
  );
  assert.deepEqual(read.me.wheels[0].inner, [95, 93, 90]);
  assert.equal(read.me.wheels[0].optimal, 85);
  assert.equal(read.me.wheels[0].compound, 1);
  assert.equal(read.me.wheels[1].inner, null);
  assert.equal(read.me.wheels[1].optimal, null);
  assert.equal(read.me.wheels[1].compound, null);
  assert.equal(read.me.wheels[1].flat, false);
  assert.equal(read.me.wheels[1].off, true);
  assert.equal(read.me.wheels[2].inner, null);
  assert.deepEqual(read.me.aids, {abs: true, tc: false, pitLimiter: false, limiter: false, wipers: 1, lights: 0});
  assert.equal(read.me.motor.soc, 54.2);
  assert.deepEqual(read.me.gaps, [1.234, null]);
  assert.deepEqual(read.me.impact, [812.5, 4200]);
  assert.equal(read.me.flag, 6);
  assert.deepEqual(read.sectorFlags, [0, 1, 0]);
  assert.equal(read.tod, 58788);
  const cars = Object.fromEntries(read.field.map(car => [car.id, car]));
  assert.equal(cars[2].wcmp, '1.0 1.0 2.0 2.0');
  assert.equal(cars[2].pst, 4);
  assert.equal(cars[3].wcmp, null);
  assert.equal(cars[2].outLaps, 2);
  assert.equal(cars[2].box, 18.1);
  assert.equal(read.me.optimal, 207.9);
  assert.equal(read.me.predicted, null);
  assert.equal(read.me.impacts, 2);
  // An older plugin: nothing of it.
  const old = cleanSnapshot(snap());
  assert.equal(old.me.aids, null);
  assert.equal(old.me.motor, null);
  assert.equal(old.sectorFlags, null);
  assert.equal(old.field[0].wcmp, null);
});

test('live guard sustains normal telemetry and generous bursts without a global room limit', () => {
  let budget;
  for (let i = 0; i < 36_000; i++) {
    budget = liveBudget(budget, 'driver', i * 100);
    assert.equal(budget.blocked, false);
  }
  budget = undefined;
  for (let i = 0; i < 120; i++) {
    budget = liveBudget(budget, 'driver', 0);
    assert.equal(budget.blocked, false);
  }
  assert.equal(liveBudget(budget, 'driver', 0).blocked, true);
  assert.equal(liveBudget(budget, 'driver', 1000).blocked, false);
  let viewer;
  for (let i = 0; i < 40; i++) {
    viewer = liveBudget(viewer, 'viewer', 0);
    assert.equal(viewer.blocked, false);
  }
  assert.equal(liveBudget(viewer, 'viewer', 0).blocked, true);
});

test('guarded connections close on sustained excess without affecting another driver or the unguarded room', async t => {
  const at = Date.now();
  t.mock.method(Date, 'now', () => at);
  const {room, socket} = fakeRoom();
  let received = 0;
  room.fast = () => {
    received++;
  };
  const driver: any = socket('driver', {role: 'driver', guarded: true, until: at + 60_000});
  const second: any = socket('driver', {role: 'driver', guarded: true, until: at + 60_000});
  const legacy: any = socket('driver', {role: 'driver', until: at + 60_000});
  for (let i = 0; i < 125; i++) await room.webSocketMessage(driver, '{"f":1}');
  assert.equal(received, 120);
  assert.equal(driver.closed, 1013);
  await room.webSocketMessage(second, '{"f":1}');
  assert.equal(received, 121);
  for (let i = 0; i < 125; i++) await room.webSocketMessage(legacy, '{"f":1}');
  assert.equal(received, 246);
  assert.equal(legacy.closed, null);
});

test('connection cap applies to the same user and role only in guarded rooms', async () => {
  const {room, socket} = fakeRoom();
  for (let i = 0; i < 12; i++) socket('driver', {role: 'driver', user: 'one', until: Date.now() + 60_000});
  const response = await room.fetch(
    new Request('https://live.invalid/socket', {
      headers: {Upgrade: 'websocket', 'X-Live-Role': 'driver', 'X-Live-User': 'one', 'X-Live-Guard': '1'}
    })
  );
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('Retry-After'), '10');
});

test('« Mon équipe » of the plugin: who is driving now, without the one asking and without waking the plugins', async () => {
  const at = Date.now(),
    feeds = {};
  ingest(feeds, cleanSnapshot(snap()), at, {id: 'u1', name: 'Max', color: null});
  ingest(feeds, cleanSnapshot(snap({me: {row: {vehicle: 'FMT #18'}}})), at - 60_000, {id: 'u2', name: 'Leo', color: null});
  const room: any = Object.assign(Object.create(LiveRoom.prototype), {feeds});
  const ask = async (user: string) =>
    (await room.fetch(new Request('https://live.invalid/drivers', {headers: {'X-Live-User': user}}))).json();
  assert.deepEqual(await ask('u2'), {drivers: [{name: 'Max', track: TRACK, car: 'Ferrari 499P'}]}, 'Leo stopped a minute ago');
  assert.deepEqual(await ask('u1'), {drivers: []});
});

test('retired /mur-des-stands addresses redirect 301 to /mur.html', async () => {
  const {default: workerWithMigrations} = await import('../server/worker-with-migrations.ts');
  for (const path of ['/mur-des-stands', '/mur-des-stands.html']) {
    const response = await workerWithMigrations.fetch(
      new Request(`https://endurance-manager.app${path}`, {headers: {Accept: 'text/html'}}),
      {APP_ORIGIN: 'https://endurance-manager.app', ASSETS: {fetch: async () => new Response('ok')}} as any,
      {waitUntil() {}} as any
    );
    assert.equal(response.status, 301, path);
    assert.equal(response.headers.get('Location'), '/mur.html', path);
  }
});

test('energy model v1: preserves averages, zero and null, sanitizes bounds, merges deltas and keeps legacy fallback', () => {
  const model = {
    version: 1,
    hasVe: true,
    fuelAvg: 3.1,
    veAvg: 4.2,
    fuelLast: 3.2,
    veLast: 4.1,
    ratio: 0.75,
    ratioSamples: 5,
    fuelSamples: 5,
    veSamples: 5,
    fuelStrategic: 3.05,
    veStrategic: 4.15,
    fuelStrategicSamples: 4,
    veStrategicSamples: 4,
    fuelLaps: 12.3,
    veLaps: 0,
    fuelLapsSource: 'EM',
    veLapsSource: 'HUD',
    safeLaps: 0,
    pacePerformance: 120,
    paceStrategic: 124,
    raceLapsLeft: 0,
    fuelNeeded: 0,
    veNeeded: 0,
    remainingStops: 0
  };
  const clean = cleanSnapshot(snap({me: {energyModel: model}} as any));
  assert.deepEqual(clean.me.energyModel, model);
  assert.equal(lapsLeft(clean, 120), 0);

  const feeds = {};
  const feed = ingest(feeds, clean, 100_000);
  const out = publicFeed(feed);
  assert.equal(out.ours.fuel5, 3.1);
  assert.equal(out.ours.ve5, 4.2);
  assert.equal(out.ours.lastFuel, 3.2);
  assert.equal(out.ours.lastVe, 4.1);
  assert.equal(out.ours.ratioPaired, 0.75);
  assert.equal(out.ours.ratioSamples, 5);
  assert.equal(out.ours.avg5, 120);

  // Null values inside a valid v1 model are never recomputed by legacy formulas.
  const missing = cleanSnapshot(
    snap({
      me: {
        energyModel: {
          ...model,
          veAvg: null,
          veLaps: null,
          safeLaps: null,
          raceLapsLeft: null,
          remainingStops: null,
          fuelStrategic: null
        }
      }
    } as any)
  );
  assert.equal(missing.me.energyModel.veLaps, null);
  assert.equal(missing.me.energyModel.fuelStrategic, null);
  assert.equal(lapsLeft(missing, 120), null);
  const missingOut = publicFeed(ingest({}, missing, 100_000));
  assert.equal(missingOut.ours.ve5, null);

  // Legacy frames without energyModel keep historical behavior unchanged.
  const legacy = cleanSnapshot(snap());
  assert.equal(legacy.me.energyModel, undefined);
  const legacyOut = publicFeed(ingest({}, legacy, 100_000));
  assert.equal('ratioPaired' in legacyOut.ours, false);

  // Invalid bounds or malformed payloads are sanitized / rejected cleanly.
  const invalid = cleanSnapshot(
    snap({
      me: {
        energyModel: {
          ...model,
          fuelLaps: -2,
          ratioSamples: 50,
          fuelStrategicSamples: 6,
          veLapsSource: 'untrusted',
          remainingStops: 1.5
        }
      }
    } as any)
  );
  assert.equal(invalid.me.energyModel.fuelLaps, null);
  assert.equal(invalid.me.energyModel.ratioSamples, null);
  assert.equal(invalid.me.energyModel.fuelStrategicSamples, null);
  assert.equal(invalid.me.energyModel.veLapsSource, null);
  assert.equal(invalid.me.energyModel.remainingStops, null);
  assert.equal(cleanSnapshot(snap({me: {energyModel: {...model, hasVe: 'yes'}}} as any)).me.energyModel, undefined);
  assert.equal(cleanSnapshot(snap({me: {energyModel: {...model, version: 2}}} as any)).me.energyModel, undefined);

  // Delta protocol (v2) + page diff/patch/readFeed keep and update energyModel cleanly.
  const base = mergeSnapshot(null, {...snap({v: 2, me: {energyModel: model}} as any), full: 1});
  assert.deepEqual(cleanSnapshot(base).me.energyModel, model);
  const unchanged = mergeSnapshot(base, {v: 2, et: 1001, me: {cur: 12}});
  assert.deepEqual(cleanSnapshot(unchanged).me.energyModel, model);
  const updatedModel = {...model, veLaps: 5.5, remainingStops: 2};
  const updated = mergeSnapshot(unchanged, {v: 2, et: 1002, me: {energyModel: updatedModel}});
  const out2 = publicFeed(ingest({}, cleanSnapshot(updated), 102_000));
  const patched = patch(JSON.parse(JSON.stringify(out)), diff(out, out2));
  assert.deepEqual(readFeed(patched).snap.me.energyModel, updatedModel);

  // Pit wall consumes the shared energy model fields without bypassing them.
  const wallCode = readFileSync(new URL('../front/pit-wall.ts', import.meta.url), 'utf8');
  for (const field of [
    'energyModel',
    'hasVe',
    'veNeeded',
    'fuelNeeded',
    'remainingStops',
    'safeLaps',
    'veLaps',
    'fuelLaps',
    'veLapsSource',
    'fuelLapsSource'
  ]) {
    hasCode(wallCode, new RegExp(`\\.${field}\\b`));
  }
});
