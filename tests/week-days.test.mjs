import test from 'node:test';
import assert from 'node:assert/strict';
import {monthWeeks} from '../front/week-days.mjs';

test('the planning shows the exact month, cut in weeks from Monday to Sunday', () => {
  const january = monthWeeks('2027-01');
  assert.deepEqual(january[0], ['2027-01-01', '2027-01-02', '2027-01-03']);
  assert.equal(january[1][0], '2027-01-04');
  assert.equal(january.at(-1).at(-1), '2027-01-31');
  assert.equal(monthWeeks('2028-02').flat().length, 29);
});
