import test from 'node:test';
import assert from 'node:assert/strict';
import {GAME_CATALOGS} from '../shared/catalog.ts';
import {shortCircuitName, calendarWeather, calendarOwnEntry, startsWithoutCrew} from '../front/calendar-card-labels.ts';

test('calendar circuit names stay compact, readable and unambiguous', () => {
  for (const [game, {circuits}] of Object.entries(GAME_CATALOGS)) {
    for (const circuit of circuits) {
      const label = (shortCircuitName as any)(circuit.id, circuit.name);
      assert.ok(label.length > 0, circuit.id);
      assert.ok(label.length <= 40, circuit.id);
    }
    assert.equal(new Set(circuits.map(c => (shortCircuitName as any)(c.id, c.name))).size, circuits.length, game);
  }

  const lmuLayouts = {
    bahrain: 'Bahreïn GP',
    'bahrain-endurance': 'Bahreïn Endurance',
    'bahrain-outer': 'Bahreïn Outer',
    'bahrain-paddock': 'Bahreïn Paddock',
    cota: 'COTA WEC',
    'cota-national': 'COTA National',
    fuji: 'Fuji GP',
    'fuji-classic': 'Fuji Classic – sans chicane',
    imola: 'Imola WEC',
    'imola-elms': 'Imola ELMS',
    'le-mans': 'Le Mans 24 Heures',
    'le-mans-mulsanne': 'Le Mans Mulsanne – sans chicanes',
    monza: 'Monza WEC',
    'monza-curva-grande': 'Monza Curva Grande',
    'paul-ricard': 'Paul Ricard 1A-V2',
    'paul-ricard-1a': 'Paul Ricard 1A',
    'paul-ricard-1a-v2-short': 'Paul Ricard 1A-V2 Short',
    'paul-ricard-3a': 'Paul Ricard 3A',
    portimao: 'Portimão WEC',
    'portimao-elms': 'Portimão ELMS',
    sebring: 'Sebring Full',
    'sebring-school': 'Sebring School',
    silverstone: 'Silverstone ELMS',
    'silverstone-wec': 'Silverstone WEC',
    'silverstone-national': 'Silverstone National',
    'silverstone-international': 'Silverstone International',
    spa: 'Spa-Francorchamps WEC',
    'spa-endurance': 'Spa-Francorchamps Endurance',
    'spa-elms': 'Spa-Francorchamps ELMS',
    'watkins-glen': 'Watkins Glen GP',
    'watkins-glen-short': 'Watkins Glen Short'
  };
  for (const [id, label] of Object.entries(lmuLayouts)) assert.equal((shortCircuitName as any)(id), label, id);

  assert.equal((shortCircuitName as any)('iracing-vir', 'Virginia International Raceway'), 'Virginia International');
  assert.equal((shortCircuitName as any)('iracing-cota', 'Circuit of the Americas'), 'COTA');
  assert.equal((shortCircuitName as any)('iracing-indianapolis', 'Indianapolis Motor Speedway'), 'Indianapolis Speedway');
  assert.equal((shortCircuitName as any)('iracing-mexico', 'Autódromo Hermanos Rodríguez'), 'Hermanos Rodríguez');
  assert.equal((shortCircuitName as any)('barcelona'), 'Barcelona ELMS');
  assert.equal((shortCircuitName as any)('Spa - layout custom', 'Spa - layout custom'), 'Spa - layout custom');
  assert.equal((shortCircuitName as any)('unknown', 'Unknown Custom Track'), 'Unknown Custom Track');
});

test('weather icons represent only known conditions; dry is not inferred to be sunny', () => {
  assert.deepEqual(calendarWeather({weather: 'dry'}), {kind: 'dry', label: 'Sec'});
  assert.deepEqual(calendarWeather({weather: 'rain'}), {kind: 'rain', label: 'Pluie'});
  assert.deepEqual(calendarWeather({weather: 'mixed'}), {kind: 'mixed', label: 'Variable'});
  assert.deepEqual(calendarWeather({weatherSlots: ['clear', 'clear']}), {kind: 'sun', label: 'Dégagé'});
  assert.deepEqual(calendarWeather({weatherSlots: ['overcast', 'mostlyCloudy']}), {kind: 'cloud', label: 'Couvert → Très nuageux'});
  assert.deepEqual(calendarWeather({weatherSlots: ['clear', 'partlyCloudy']}), {kind: 'partly', label: 'Dégagé → Partiellement nuageux'});
  assert.deepEqual(calendarWeather({weatherSlots: ['clear', 'overcastRain', 'clear']}), {
    kind: 'mixed',
    label: 'Dégagé → Couvert, pluie → Dégagé'
  });
  assert.deepEqual(calendarWeather({weatherSlots: ['overcastRain', 'overcastStorm']}), {
    kind: 'storm',
    label: 'Couvert, pluie → Couvert, orage'
  });
  assert.equal(calendarWeather({weatherSlots: ['unknown']}), null);
  assert.equal(calendarWeather({weather: 'unknown'}), null);
  assert.equal(calendarWeather(null), null);
});

test('crew count and personal status are independent across all starts', () => {
  const unrelated = {name: 'Autre équipage', registrationIds: ['other']};
  const departure = {availability: [{id: 'me-1', mine: true, status: 'whole'}], crews: [unrelated]};
  const next = {availability: [{id: 'me-2', mine: true, status: 'whole'}], crews: [{name: 'Mon équipage', registrationIds: ['me-2']}]};
  assert.equal(calendarOwnEntry([{departure: departure as any} as any, {departure: next as any} as any]).crew.name, 'Mon équipage');
  assert.equal(calendarOwnEntry([{departure: departure as any} as any]).crew, null);
  assert.equal(
    calendarOwnEntry([{departure: {...departure, availability: [{id: 'other', mine: false, status: 'whole'} as any]} as any} as any]),
    null
  );
  assert.equal(calendarOwnEntry([{departure: next as any} as any], true).crew, null);
});

test('the starts where I am entered without a crew, among several of the same day', () => {
  const start = (startsAt, id, crewed, mine = true, status = 'whole') => ({
    departure: {startsAt, availability: [{id, mine, status}], crews: crewed ? [{registrationIds: [id]}] : [{registrationIds: ['x']}]}
  });
  const starts: any[] = [
    start(200, 'a', true),
    start(300, 'b', false),
    start(50, 'past', false),
    start(400, 'other', false, false),
    start(500, 'away', false, true, 'unavailable')
  ];
  assert.deepEqual(
    startsWithoutCrew(starts, 100).map(item => item.departure.startsAt),
    [300]
  );
});
