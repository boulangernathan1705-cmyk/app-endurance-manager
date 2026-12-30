import test from 'node:test';
import assert from 'node:assert/strict';
import {GAME_CATALOGS} from '../shared/catalog.ts';
import {circuitCountry, drawFlags, flagEmoji, trackFlag} from '../shared/circuit-flags.ts';

test('every circuit of the catalogs has its flag, a surprise or a circuit to come has none', () => {
  for (const {id, name} of Object.values(GAME_CATALOGS).flatMap(catalog => catalog.circuits)) {
    const known = !/(?:^|-)(?:random|tbd)$/.test(id);
    assert.equal(Boolean(trackFlag(id)), known, id);
    if (known) assert.equal(circuitCountry(name) || circuitCountry(id), circuitCountry(id), name);
  }
});

test('a layout keeps the flag of its circuit, a name typed by hand is recognised', () => {
  assert.equal(circuitCountry('spa-elms'), 'be');
  assert.equal(circuitCountry('iracing-nurburgring-gp'), 'de');
  assert.equal(circuitCountry('Nürburgring GP'), 'de');
  assert.equal(circuitCountry('Circuit de la Sarthe'), 'fr');
  for (const name of ['', null, 'Velo Città', 'Spanish stage', 'constructor']) assert.equal(circuitCountry(name), '');
});

test('Discord gets the emoji, the poster its drawing', () => {
  assert.equal(flagEmoji('monza'), '🇮🇹');
  assert.equal(flagEmoji('random'), '');
  assert.equal(drawFlags('🇮🇹 Monza'), `${trackFlag('monza')} Monza`);
  assert.equal(drawFlags('📍 Velo Città'), '📍 Velo Città');
});
