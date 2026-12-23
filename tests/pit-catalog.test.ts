import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildPitCatalogue} from '../scripts/pit-catalog.ts';
const geometry = {track: 'Test', length: 7000, revision: 'r1', entry: 6900, span: 300, slipIn: 100, slipOut: 100, validated: true};
const snapshot = {format: 1, revision: 1, allKnownValidated: false, circuits: [geometry]};
test('stable manifest matches byte-exact catalogue', () => {
  const a = buildPitCatalogue(snapshot),
    b = buildPitCatalogue(snapshot);
  assert.deepEqual(a, b);
  assert.equal(a.manifest.size, Buffer.byteLength(a.body));
  assert.equal(a.manifest.sha256, createHash('sha256').update(a.body).digest('hex'));
  assert.notEqual(a.manifest.sha256, buildPitCatalogue({...snapshot, revision: 2}).manifest.sha256);
});
test('reject draft, invalid geometry and duplicate layout', () => {
  for (const circuits of [
    [{...geometry, validated: false}],
    [{...geometry, span: 4000}],
    [geometry, {...geometry, length: 7000.1}],
    [{...geometry, entry: NaN}]
  ])
    assert.throws(() => buildPitCatalogue({...snapshot, circuits}));
  assert.throws(() => buildPitCatalogue({...snapshot, circuits: [], allKnownValidated: true}));
  assert.equal(buildPitCatalogue({...snapshot, circuits: []}).manifest.count, 0);
});
