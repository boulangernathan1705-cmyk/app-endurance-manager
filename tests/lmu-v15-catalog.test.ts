import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {GAME_CATALOGS, CIRCUIT_IDS, CATEGORIES, CARS, gameForEvent} from '../shared/catalog.ts';
import {circuitMapConfig} from '../shared/circuit-maps.ts';
import {carBrand, carShortName} from '../shared/car-brands.ts';

test('LMU 1.5 circuits are separate from iRacing and each other', () => {
  const ids = ['indianapolis', 'watkins-glen', 'watkins-glen-short'];
  for (const id of ids) {
    assert.ok(GAME_CATALOGS.lmu.circuits.some(c => c.id === id));
    assert.ok(CIRCUIT_IDS.includes(id));
    assert.equal(gameForEvent({circuit: id}), 'lmu');
  }
  assert.equal(new Set(ids.map(id => circuitMapConfig(id).file)).size, 3);
  assert.equal(gameForEvent({circuit: 'iracing-indianapolis'}), 'iracing');
  assert.equal(gameForEvent({circuit: 'iracing-watkins-glen'}), 'iracing');
});
test('Innovative (Garage 56 Camaro) is an LMU category, not GT3 or GTE', () => {
  const cat = 'Innovative',
    car = 'Chevrolet Camaro ZL1';
  assert.deepEqual(GAME_CATALOGS.lmu.cars[cat], [car]);
  assert.ok(CATEGORIES.includes(cat));
  assert.ok(CARS[cat].includes(car));
  assert.ok(!GAME_CATALOGS.iracing.categories[cat]);
  assert.ok(!GAME_CATALOGS.lmu.cars.GT3.includes(car));
  assert.ok(!GAME_CATALOGS.lmu.cars.GTE.includes(car));
  assert.equal(carBrand(car).logo, 'chevrolet');
  assert.equal(carShortName(car), 'Camaro ZL1');
  const config = GAME_CATALOGS.lmu.categories[cat];
  assert.ok(existsSync(new URL('../images/' + config.image, import.meta.url)));
  assert.ok(
    readFileSync(new URL('../styles/application.css', import.meta.url), 'utf8').includes('.' + config.css + ' { --category-color:')
  );
});
