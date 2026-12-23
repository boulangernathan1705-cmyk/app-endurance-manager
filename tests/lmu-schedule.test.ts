import test from 'node:test';
import assert from 'node:assert/strict';
import {roundStartsFromRules} from '../shared/lmu-schedule.ts';

const iso = list => list.map(ms => new Date(ms).toISOString().slice(0, 16));
const rule = (days, ...hours) => ({days, times: hours.map(h => ({h, min: 0}))});

test('« Tuesday (next day UTC) » after Monday is the end of the round, not its first day', () => {
  // ELMS Sprint Trophy, Season 14: « Wednesday & Monday: 1500… | Thursday & Tuesday (next day UTC): 0100… ».
  const starts = roundStartsFromRules([rule([3, 1], 15, 21), rule([4, 2], 1, 11)], '2026-12-15');
  assert.deepEqual(iso(starts), [
    '2026-12-16T15:00',
    '2026-12-16T21:00',
    '2026-12-17T01:00',
    '2026-12-17T11:00',
    '2026-12-21T15:00',
    '2026-12-21T21:00',
    '2026-12-22T01:00',
    '2026-12-22T11:00'
  ]);
});

test('a start on the first day after the opening hour stays at the start of the round', () => {
  // Golden Hour GTs: « Tuesday, Saturday: 1500… | Wednesday, Sunday (next day UTC): 0100… ».
  const starts = roundStartsFromRules([rule([2, 6], 15), rule([3, 0], 1)], '2026-12-15');
  assert.deepEqual(iso(starts), ['2026-12-15T15:00', '2026-12-16T01:00', '2026-12-19T15:00', '2026-12-20T01:00']);
});

test('the opening hour comes from the season line and a missing week gives no start', () => {
  assert.deepEqual(iso(roundStartsFromRules([rule([2], 13)], '2026-12-15', 12 * 60)), ['2026-12-15T13:00']);
  assert.deepEqual(iso(roundStartsFromRules([rule([2], 13)], '2026-12-15')), ['2026-12-22T13:00']);
  assert.deepEqual(roundStartsFromRules([rule([2], 13)], ''), []);
});
