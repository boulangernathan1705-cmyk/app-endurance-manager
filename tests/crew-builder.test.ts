import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {crewBuilderCars, crewBuilderCommunityOptions, crewBuilderGame} from '../front/crew-builder-logic.ts';
import type {Departure, RaceEvent, Registration} from '../front/types.ts';
import {hasCode, lacksCode} from './source.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('crewBuilderGame et crewBuilderCars suivent le simulateur de la course, pas du site ouvert', () => {
  const iracingEvent = {sim: 'iracing', circuit: 'iracing-sebring'};
  assert.equal(crewBuilderGame(iracingEvent, 'iracing', 'lmu'), 'iracing');
  assert.equal(crewBuilderGame(iracingEvent, null, 'lmu'), 'iracing');
  const gtpFromLmu = crewBuilderCars(iracingEvent, 'GTP', 'iracing', 'lmu');
  assert.equal(gtpFromLmu.length, 6);
  assert.ok(gtpFromLmu.includes('Cadillac V-Series.R GTP'));

  const gtpDetectedFromCircuit = crewBuilderCars(iracingEvent, 'GTP', null, 'lmu');
  assert.ok(gtpDetectedFromCircuit.includes('Cadillac V-Series.R GTP'));

  const lmuEvent = {sim: 'lmu', circuit: 'spa'};
  assert.equal(crewBuilderGame(lmuEvent, 'lmu', 'iracing'), 'lmu');
  const hypercarFromIracing = crewBuilderCars(lmuEvent, 'Hypercar', 'lmu', 'iracing');
  assert.ok(hypercarFromIracing.length > 0);
  assert.ok(!hypercarFromIracing.includes('Cadillac V-Series.R GTP'));
});

test('crewBuilderCommunityOptions masque les communautés iRacing éteint sur course officielle iRacing', () => {
  const iracingOfficial: Pick<RaceEvent, 'official' | 'sim' | 'circuit'> = {
    official: true,
    sim: 'iracing',
    circuit: 'iracing-sebring'
  };
  const lmuOfficial: Pick<RaceEvent, 'official' | 'sim' | 'circuit'> = {
    official: true,
    sim: 'lmu',
    circuit: 'spa'
  };
  const privateEvent: Pick<RaceEvent, 'official' | 'sim' | 'circuit'> = {
    official: false,
    sim: 'iracing',
    circuit: 'iracing-sebring'
  };
  const departure: Pick<Departure, 'availability'> = {
    availability: [{id: 'r1', mine: true, status: 'available', community: {id: 'c-off', name: 'Off'}} as Registration]
  };
  const session = {
    community: {id: 'c-off', name: 'Off'},
    permissions: ['crews'],
    communities: [
      {id: 'c-off', name: 'Off', iracingImport: false},
      {id: 'c-on', name: 'On', iracingImport: true}
    ]
  };

  assert.deepEqual(
    crewBuilderCommunityOptions(iracingOfficial, departure, session, 'iracing', 'lmu').map(item => item.id),
    ['c-on']
  );
  assert.deepEqual(
    crewBuilderCommunityOptions(
      iracingOfficial,
      departure,
      {
        community: {id: 'c-off', name: 'Off'},
        permissions: ['crews'],
        communities: [{id: 'c-off', name: 'Off', iracingImport: false}]
      },
      'iracing',
      'lmu'
    ),
    []
  );
  assert.deepEqual(
    crewBuilderCommunityOptions(
      iracingOfficial,
      departure,
      {community: {id: 'c-off', name: 'Off'}, permissions: ['crews'], iracingImport: false},
      'iracing',
      'lmu'
    ),
    []
  );
  assert.deepEqual(
    crewBuilderCommunityOptions(lmuOfficial, departure, session, 'lmu', 'iracing').map(item => item.id),
    ['c-off', 'c-on']
  );
  assert.deepEqual(crewBuilderCommunityOptions(privateEvent, departure, session, 'iracing', 'lmu'), []);
});

test('crew-builder.ts n’utilise plus le catalogue global CARS et réinitialise openedWith après choix de communauté', () => {
  const source = read('crew-builder.ts');
  lacksCode(source, /\bCARS\b/);
  hasCode(source, /crewBuilderCars\(/);
  hasCode(source, /crewBuilderCommunityOptions\(/);
  hasCode(
    source,
    /chooseCommunity\(current,departure,communityButton\.dataset\.crewBuilderCommunity\);renderPanel\(current,\{scroll:true\}\);openedWith=contents\(\);/
  );
});
