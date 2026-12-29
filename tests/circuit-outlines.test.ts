import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {GAME_CATALOGS} from '../shared/catalog.ts';
import {OUTLINE_FRAME, circuitOutline} from '../shared/circuit-outlines.ts';

test('an outline is one closed line that holds in its frame', () => {
  const drawn = Object.values(GAME_CATALOGS)
    .flatMap(catalog => catalog.circuits)
    .filter(circuit => circuitOutline(circuit.id));
  assert.ok(drawn.length >= 75, `${drawn.length} circuits`);
  for (const {id} of drawn) {
    const line = circuitOutline(id);
    assert.match(line, /^M[\d.]+ [\d.]+(?:L[\d.]+ [\d.]+){20,}Z$/, id);
    const points = line
      .slice(1, -1)
      .split('L')
      .map(point => point.split(' ').map(Number));
    assert.ok(
      points.every(([x, y]) => x >= 0 && x <= OUTLINE_FRAME.width && y >= 0 && y <= OUTLINE_FRAME.height),
      id
    );
  }
});

test('a layout never borrows the outline of another one', () => {
  assert.equal(circuitOutline('spa-elms'), circuitOutline('spa'));
  assert.equal(circuitOutline('iracing-spa'), circuitOutline('spa'));
  assert.notEqual(circuitOutline('le-mans-mulsanne'), circuitOutline('le-mans'));
  for (const id of ['bahrain-outer', 'watkins-glen-short', 'random', 'iracing-tbd', '', null, 'constructor'])
    assert.equal(circuitOutline(id), '', String(id));
});

test('OpenStreetMap is credited', () => {
  assert.match(readFileSync(new URL('../circuit-credits.html', import.meta.url), 'utf8'), /contributeurs d’OpenStreetMap/);
});
