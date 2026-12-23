import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseLap, lapLabel, rankLaps, formatLapInput} from '../shared/time-attack.ts';
test('lap format and exact millisecond roundtrip', () => {
  assert.equal(parseLap('01:20.817'), 80817);
  assert.equal(parseLap('1:20,817'), 80817);
  assert.equal(lapLabel(80817), '1:20.817');
  for (const value of ['0:00.000', '1:60.000', '1:20.81', '-1:20.817', '1:20.817junk', '']) assert.equal(parseLap(value), null);
});
test('rank, exact gaps, tie and unchanged input', () => {
  const entries = [
    {id: 'b', ms: 80916},
    {id: 'c', ms: 80916},
    {id: 'a', ms: 80817},
    {id: 'd', ms: 81072}
  ];
  const rows = rankLaps(entries);
  assert.deepEqual(
    rows.map(r => [r.id, r.rank, r.gap, r.relative]),
    [
      ['a', 1, 0, null],
      ['b', 2, 99, 99],
      ['c', 2, 99, 0],
      ['d', 4, 255, 156]
    ]
  );
  assert.equal(entries[0].id, 'b');
  assert.deepEqual(rankLaps([]), []);
});

test('digits-only lap entry formats progressively without truncating or accepting invalid seconds', () => {
  const partial = ['', '1', '12', '121', '1215', '12150', '121500'];
  assert.deepEqual(partial.map(formatLapInput), ['', '1', '1:2', '1:21', '1:21.5', '1:21.50', '1:21.500']);
  for (const [raw, formatted] of [
    ['059999', '0:59.999'],
    ['1021500', '10:21.500'],
    ['01:20,817', '01:20.817'],
    ['1:21.500', '1:21.500']
  ]) {
    assert.equal(formatLapInput(raw), formatted);
    assert.notEqual(parseLap(formatted), null);
  }
  assert.equal(parseLap(formatLapInput('160000')), null);
  assert.equal(parseLap(formatLapInput('12150099')), null);
  assert.equal(parseLap(formatLapInput('12150')), null);
});
