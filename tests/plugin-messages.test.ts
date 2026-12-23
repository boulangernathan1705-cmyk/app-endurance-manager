// The messages of plugin versions still installed at the drivers', read by today's site (fixtures/plugin/README.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {cleanFrames, cleanSnapshot, DELTA_VERSION, ingest, mergeSnapshot, publicFeed, raceGaps, type LiveFeed} from '../shared/live.ts';
import {cleanSession} from '../shared/combos.ts';

const read = (name: string): string => gunzipSync(readFileSync(new URL(`./fixtures/plugin/${name}.gz`, import.meta.url))).toString('utf8');
const near = (actual: number, expected: number, what: string, gap = 0.01) =>
  assert.ok(Math.abs(actual - expected) <= gap, `${what} : ${actual} au lieu de ${expected}`);

// Same steps as the room (server/live.ts, webSocketMessage).
function room(lines: string[]) {
  const feeds: Record<string, any> = {};
  let base: any = null,
    feed: any = null,
    frames = 0;
  for (const line of lines) {
    const {at, message} = JSON.parse(line);
    let input = JSON.parse(message);
    frames += cleanFrames(input.tm).length;
    delete input.tm;
    if (input.v === DELTA_VERSION) {
      base = mergeSnapshot(base, input);
      assert.ok(base, 'changement compris');
      input = {...base};
      delete base.map;
    }
    feed = ingest(feeds, cleanSnapshot(input), at, {id: 'pilote', name: 'Pilote'}, null);
  }
  return {feeds, feed: feed as LiveFeed, frames};
}

for (const {version, name, track, car, cars, stopLap} of [
  {version: '0.4.7', name: 'paul-ricard-oreca', track: 'Paul Ricard - ELMS', car: 'Oreca 07', cars: 4, stopLap: 9},
  {version: '0.4.15', name: 'le-mans-9x8', track: 'Circuit de la Sarthe', car: 'Peugeot 9x8', cars: 4, stopLap: 13}
]) {
  const file = `${version}-${name}`;
  const sessions = JSON.parse(read(`${file}.sessions.json`));

  test(`plugin ${version} : le mur comprend ses messages`, () => {
    const {feeds, feed, frames} = room(read(`${file}.jsonl`).trim().split('\n'));
    assert.equal(Object.keys(feeds).length, 1, 'une seule voiture suivie');
    assert.equal(feed.track, track);
    assert.equal(feed.snap.me.car, car);
    assert.equal(feed.snap.field.length, cars);
    assert.ok(frames > 500, 'la trace fine passe');
    assert.ok(
      feed.snap.me.fuel! > 0 && feed.snap.me.wheels.every((wheel: any) => wheel.left > 0 && wheel.kpa > 0),
      'carburant et pneus lus'
    );
    // The lap times and the stop, against what the plugin itself measured.
    const own = new Map<number, any>(sessions[0].laps.map((lap: any) => [lap.n, lap]));
    const timed = feed.ours.laps.filter((lap: any) => lap.t && own.get(lap.n)?.t);
    assert.ok(timed.length >= stopLap - 1, `${timed.length} tours lus`);
    for (const lap of timed) near(lap.t!, own.get(lap.n).t, `tour ${lap.n}`);
    const stops = feed.ours.stops as any[],
      expected = sessions[0].stops[0];
    assert.deepEqual(
      stops.map(stop => stop.lap),
      [stopLap]
    );
    near(stops[0].lane, expected.lane, 'temps dans les stands', 1);
    // What the pages get, through JSON.
    const page = JSON.parse(JSON.stringify(publicFeed(feed, raceGaps(feed, new Map()))));
    assert.equal(page.snap.track, track);
    assert.equal(page.snap.field.length, cars);
  });

  test(`plugin ${version} : sa séance est enregistrée entière`, () => {
    for (const sent of sessions) {
      const clean = cleanSession(sent) as any;
      assert.equal(clean.track, track);
      assert.equal(clean.car, car);
      assert.equal(clean.laps.length, sent.laps.length);
      assert.equal(clean.stops.length, sent.stops.length);
      sent.laps.forEach((lap: any, index: number) => {
        assert.equal(clean.laps[index].t, lap.t || null);
        assert.equal(clean.laps[index].fuel, lap.fuel);
      });
      assert.equal(Boolean(clean.trace), Boolean(sent.trace));
    }
  });
}
