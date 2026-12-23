import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {carBrand} from '../shared/car-brands.ts';
import {GAME_CATALOGS} from '../shared/catalog.ts';

test('every catalogue car has a brand, and every logo file exists', () => {
  for (const game of Object.values(GAME_CATALOGS))
    for (const cars of Object.values(game.cars))
      for (const car of cars) {
        const brand = carBrand(car);
        assert.ok(brand, car);
        assert.equal(brand.initials.length, 2, car);
        if (brand.logo) assert.ok(existsSync(new URL(`../images/brands/${brand.logo}.webp`, import.meta.url)), brand.logo);
      }
});

test('brand matching', () => {
  assert.equal(carBrand('Corvette Z06 LMGT3.R').logo, 'corvette');
  assert.equal(carBrand('HPD ARX-01c').name, 'Honda');
  assert.equal(carBrand('Isotta Fraschini Tipo 6-C').initials, 'IF');
  assert.equal(carBrand('Mercedes-AMG LMGT3').initials, 'ME');
  assert.equal(carBrand(''), null);
  assert.equal(carBrand('Voiture inconnue'), null);
});

test('short names: every catalogue car has one, and two different cars of one game never share it', async () => {
  const {carShortName} = await import('../shared/car-brands.ts');
  for (const [game, catalog] of Object.entries(GAME_CATALOGS)) {
    const seen = new Map();
    for (const cars of Object.values(catalog.cars))
      for (const car of cars) {
        const short = carShortName(car);
        assert.ok(short && short.length <= car.length, car);
        assert.ok(!seen.has(short) || seen.get(short) === car, `${game}: « ${short} » = ${seen.get(short)} et ${car}`);
        seen.set(short, car);
      }
  }
  assert.equal(carShortName('Porsche 911 Cup (992.2)'), '911 Cup');
  assert.equal(carShortName('Voiture inconnue'), 'Voiture inconnue');
});

test('beside its logo a car loses its brand; a brand without a logo keeps it; two cars never look the same', async () => {
  const {carModelName} = await import('../shared/car-brands.ts');
  assert.equal(carModelName('Ferrari 499P'), '499P');
  assert.equal(carModelName('Aston Martin DBR9 GT1'), 'DBR9');
  assert.equal(carModelName('BMW M4 LMGT3'), 'M4');
  assert.equal(carModelName('Porsche 911 GT3 R LMGT3'), '911 GT3 R');
  assert.equal(carModelName('Isotta Fraschini Tipo 6-C'), 'Isotta Tipo 6');
  assert.equal(carModelName('Voiture inconnue'), 'Voiture inconnue');
  for (const [game, catalog] of Object.entries(GAME_CATALOGS)) {
    const seen = new Map();
    for (const cars of Object.values(catalog.cars))
      for (const car of cars) {
        const shown = `${carBrand(car)?.logo || ''} ${carModelName(car)}`;
        assert.ok(carModelName(car), car);
        assert.ok(!seen.has(shown) || seen.get(shown) === car, `${game}: « ${shown} » = ${seen.get(shown)} et ${car}`);
        seen.set(shown, car);
      }
  }
});
