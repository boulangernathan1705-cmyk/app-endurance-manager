import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {GAME_CATALOGS} from '../shared/catalog.ts';
import {circuitMapConfig} from '../shared/circuit-maps.ts';

// Alternate geometries without a verified dedicated map must show the neutral placeholder.
const LMU_WITHOUT_MAP = new Set([
  'bahrain-endurance',
  'bahrain-outer',
  'bahrain-paddock',
  'cota-national',
  'fuji-classic',
  'le-mans-mulsanne',
  'monza-curva-grande',
  'paul-ricard-1a',
  'paul-ricard-1a-v2-short',
  'paul-ricard-3a',
  'sebring-school',
  'silverstone-national',
  'silverstone-international'
]);

test('every mapped LMU circuit has a map and a credit line; unverified layouts have no misleading map', () => {
  const credits = readFileSync(new URL('../circuit-credits.html', import.meta.url), 'utf8');
  for (const circuit of GAME_CATALOGS.lmu.circuits.filter(item => !item.random)) {
    const map = circuitMapConfig(circuit.id);
    if (LMU_WITHOUT_MAP.has(circuit.id)) {
      assert.equal(map, null, `${circuit.id} must not use a different racing route`);
      continue;
    }
    assert.ok(map, `${circuit.id} has no map`);
    assert.ok(
      credits.includes(`File:${map.file.replaceAll(' ', '_')}`.replace(/[^\x00-\x7F]/g, c => encodeURIComponent(c))),
      `${map.file} is not credited`
    );
  }
});

test('LMU offers Long Beach and Road Atlanta; Road Atlanta shares its map with iRacing', () => {
  const ids = GAME_CATALOGS.lmu.circuits.map(circuit => circuit.id);
  assert.ok(ids.includes('long-beach'));
  assert.ok(ids.includes('road-atlanta'));
  assert.equal(circuitMapConfig('iracing-road-atlanta').file, circuitMapConfig('road-atlanta').file);
});

// No free track map on Wikimedia Commons (checked 2026-12-15): these keep the neutral placeholder.
// New Hampshire: the free map draws the oval, not the road course raced in iRacing (checked 2026-12-16).
const IRACING_WITHOUT_MAP = new Set(['iracing-tbd', 'iracing-coronado', 'iracing-willow-springs', 'iracing-new-hampshire']);

test('every named iRacing circuit has a map and a source credit, including Gilles-Villeneuve', () => {
  const credits = readFileSync(new URL('../circuit-credits.html', import.meta.url), 'utf8');
  for (const circuit of GAME_CATALOGS.iracing.circuits.filter(item => !item.random && !IRACING_WITHOUT_MAP.has(item.id))) {
    const map = circuitMapConfig(circuit.id);
    assert.ok(map, `${circuit.id} has no map`);
    assert.ok(
      credits.includes(`File:${map.file.replaceAll(' ', '_')}`.replace(/[^\x00-\x7F]/g, c => encodeURIComponent(c))),
      `${map.file} is not credited`
    );
  }
});
