import test from 'node:test';
import assert from 'node:assert/strict';
import {raceHourLabel, renderAvailabilityTimeline, timelineLabelVisible} from '../front/timeline.ts';

const departure: any = {id: 'departure', startsAt: Date.parse('2026-09-09T20:30:00Z')};
test('every duration from 1 to 24 keeps all hourly intervals, final boundary and unchanged status keys', () => {
  for (let duration = 1; duration <= 24; duration++) {
    for (const status of ['', 'whole', 'unavailable', 'h1', `h1,h${duration}`, 'beginning,middle']) {
      const html = renderAvailabilityTimeline({departure, duration, status, interactive: true});
      assert.equal((html.match(/<button /g) || []).length, duration);
      // A long race is chosen day by day: no scale, the hour is written in each cell.
      if (duration > 12) {
        assert.match(html, /class="presence-days"/);
        assert.equal((html.match(/class="presence-hour/g) || []).length, duration);
      } else {
        assert.equal((html.match(/class="presence-boundary /g) || []).length, duration + 1);
        assert(html.indexOf('presence-edges') > html.indexOf('presence-track'));
      }
      assert(html.includes(`data-value="h${duration}"`));
      const selected = status === 'whole' ? duration : new Set(status.split(',').filter(x => /^h\d+$/.test(x))).size;
      assert.equal((html.match(/aria-pressed="true"/g) || []).length, selected);
      assert(!html.includes('style='));
      assert(!html.includes('phase-'));
    }
  }
});
test('real interval labels handle half hours, midnight and both Paris clock changes', () => {
  assert.equal(raceHourLabel(departure, 0), '22h30');
  assert.equal(raceHourLabel(departure, 2), '0h30');
  assert(renderAvailabilityTimeline({departure, duration: 2}).includes('23h30 → 0h30'));
  const spring: any = {startsAt: Date.parse('2026-03-29T00:00:00Z')};
  assert.equal(raceHourLabel(spring, 0), '1h');
  assert.equal(raceHourLabel(spring, 1), '3h');
  const autumn: any = {startsAt: Date.parse('2026-10-25T00:00:00Z')};
  assert.equal(raceHourLabel(autumn, 0), '2h');
  assert.equal(raceHourLabel(autumn, 1), '2h');
  const html = renderAvailabilityTimeline({departure: autumn, duration: 2});
  assert(html.includes('UTC+2'));
  assert(html.includes('UTC+1'));
});
test('crew coverage is read-only and distinguishes two pilots, one pilot and gaps', () => {
  const html = renderAvailabilityTimeline({departure, duration: 4, counts: [2, 0, 1, 3], label: 'Couverture'});
  assert(!html.includes('<button'));
  assert(html.includes('presence-timeline duration-4 is-coverage'));
  assert.equal((html.match(/coverage-two/g) || []).length, 2);
  assert.equal((html.match(/coverage-one/g) || []).length, 1);
  assert.equal((html.match(/coverage-none/g) || []).length, 1);
  assert.equal((html.match(/ is-present/g) || []).length, 3);
  assert(html.includes('2 pilote(s) disponible(s)'));
  assert(html.includes('0 pilote(s) disponible(s)'));
  assert(html.includes('>2</span>'));
  assert(html.includes('>1</span>'));
});
test('sparse labels retain endpoints without crowding the finish for odd durations', () => {
  for (let duration = 1; duration <= 24; duration++)
    for (const capacity of [4, 6, 10, 16, 24]) {
      const labels = Array.from({length: duration + 1}, (_, i) => i).filter(i => timelineLabelVisible(i, duration, capacity));
      assert.equal(labels[0], 0);
      assert.equal(labels.at(-1), duration);
      assert(labels.length <= capacity + 1);
      for (let i = 1; i < labels.length; i++) assert(labels[i] - labels[i - 1] >= Math.ceil(duration / capacity));
    }
});
test('timeline attributes escape untrusted labels and departure identifiers', () => {
  const html = renderAvailabilityTimeline({
    departure: {...departure, id: '" onfocus="alert(1)'},
    duration: 2,
    interactive: true,
    label: '<img src=x>'
  });
  assert(!html.includes(' onfocus="'));
  assert(html.includes('&quot;'));
  assert(!html.includes('<img'));
});
test('half-hour starts show fewer labels so a 24 h bar never glues them together', () => {
  const half = {...departure, startsAt: Date.parse('2026-10-17T13:30:00Z'), endsAt: Date.parse('2026-10-18T13:30:00Z')};
  const html = renderAvailabilityTimeline({departure: half, duration: 24});
  const narrow = [...html.matchAll(/<span class="presence-time ([^"]*)">([^<]*)</g)]
    .filter(m => m[1].split(' ').includes('ticks-4'))
    .map(m => m[2]);
  assert.deepEqual(narrow, ['15h30', '23h30', '7h30', '15h30']);
});
test('choosing absences: the line ends at the real finish, like the race page (« fin 20h30 »), without changing the hours sent', () => {
  const race = {...departure, startsAt: Date.parse('2027-01-08T13:00:00Z'), endsAt: Date.parse('2027-01-08T19:00:00Z')};
  const html = renderAvailabilityTimeline({
    departure: race,
    duration: 6,
    interactive: true,
    absence: true,
    finishAt: Date.parse('2027-01-08T19:30:00Z')
  });
  assert.equal([...html.matchAll(/<span class="presence-time [^"]*">([^<]*)</g)].at(-1)?.[1], '20h30');
  assert.equal((html.match(/data-value="h\d+"/g) || []).length, 6);
  assert.doesNotMatch(html, /presence-edges/);
});
