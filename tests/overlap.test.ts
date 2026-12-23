import test from 'node:test';
import assert from 'node:assert/strict';
import {overlappingEntries} from '../front/app/overlap.ts';

// Vision pilote: entering two races at the same time is told (an alert), never refused.
const H = 3600000,
  now = 0;
const race = (id, startsAt, hours, mine = false, extra = {}) => ({
  id,
  name: id,
  ...extra,
  departures: [{id: `${id}-d`, startsAt, endsAt: startsAt + hours * H, availability: mine ? [{mine: true, status: 'whole'}] : []}]
});

test('a race is told when another race the pilot entered overlaps one of its starts', () => {
  const tdz = race('tdz', 10 * H, 2, true, {site: {shortName: 'TDZ'}});
  const fmt: any = race('fmt', 11 * H, 6);
  assert.deepEqual(
    overlappingEntries(fmt, [tdz, fmt], now).map(item => item.event.id),
    ['tdz']
  );
});

test('no alert for a race right after, an absence, a past start or the same race', () => {
  const fmt: any = race('fmt', 11 * H, 6);
  assert.deepEqual(overlappingEntries(fmt, [race('after', 17 * H, 2, true), fmt], now), []);
  const absent = race('absent', 12 * H, 2);
  absent.departures[0].availability = [{mine: true, status: 'unavailable'}];
  assert.deepEqual(overlappingEntries(fmt, [absent as any], now), []);
  assert.deepEqual(overlappingEntries(fmt, [race('busy', 12 * H, 2, true) as any], 20 * H), []);
  assert.deepEqual(overlappingEntries(race('self', 11 * H, 6, true) as any, [race('self', 11 * H, 6, true) as any], now), []);
});
