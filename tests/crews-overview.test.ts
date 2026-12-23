import test from 'node:test';
import assert from 'node:assert/strict';
import {availableMinutes, crewReady, groupStarts, concurrentEntries, blockedPilots} from '../front/crews-overview.ts';
const event: any = {id: 'race', durationMinutes: 150, categories: ['GT3', 'Hypercar']};
const reg = (id, name, status, category = 'GT3', foreign = false) => ({id, participantId: id, name, status, category, foreign});
const a = reg('a', 'Alex', 'whole'),
  b: any = reg('b', 'Bob', 'h2,h3'),
  c = reg('c', 'Camille', 'unavailable'),
  foreign: any = reg('f', 'Foreign', 'whole', 'GT3', true);
const d1: any = {id: 's1', availability: [a, b, c, foreign]},
  d2: any = {id: 's2', availability: [{...a, status: 'h1'}, c]};
test('available minutes count the last short hour as it is', () => assert.equal(availableMinutes(event, b), 90));
test('readiness requires a selected car and full coverage, independently of recruitment', () => {
  const crew: any = {gameEntered: true, car: 'Ferrari', registrationIds: ['a']};
  assert.equal(crewReady(event, d1, crew), true);
  assert.equal(crewReady(event, d1, {...crew, gameEntered: false} as any), true);
  assert.equal(crewReady(event, d1, {...crew, car: ''} as any), false);
  assert.equal(crewReady(event, d1, {...crew, registrationIds: ['b']} as any), false);
});
test('the starts of a race are grouped, one group per race and simulator', () => {
  const start = (departure, game = 'lmu'): any => ({event, game, departure, alone: [], requests: [], crews: []});
  const groups = groupStarts([start(d1), start(d1, 'iracing'), start(d2)]);
  assert.deepEqual(
    groups.map(group => [group.game, group.starts.map(item => item.departure.id)]),
    [
      ['lmu', ['s1', 's2']],
      ['iracing', ['s1']]
    ]
  );
});
test('concurrent entries stay in the community and preserve assigned entries on other starts', () => {
  const stamp = Date.parse('2030-11-06T09:00:00Z');
  const selected = {...a, community: {id: 'local'}};
  const first: any = {id: 's1', startsAt: stamp, availability: [selected, {...selected, id: 'other-category', category: 'Hypercar'}]};
  const second = {
    id: 's2',
    startsAt: stamp + 3600000,
    availability: [
      {...selected, id: 'same-day'},
      {...selected, id: 'foreign', foreign: true},
      {...selected, id: 'other-community', community: {id: 'other'}}
    ]
  };
  const third = {
    id: 's3',
    startsAt: stamp + 86400000,
    availability: [
      {...selected, id: 'other-day'},
      {...selected, id: 'assigned'}
    ],
    crews: [{registrationIds: ['assigned']}]
  };
  const race: any = {...event, departures: [first, second, third]};
  assert.deepEqual(
    concurrentEntries(race, first, [selected as any], {communityId: 'local'}).map(x => x.reg.id),
    ['other-category', 'same-day']
  );
  assert.deepEqual(
    concurrentEntries(race, first, [selected as any], {communityId: 'local', categoryEntry: true}).map(x => x.reg.id),
    ['other-category', 'same-day', 'other-day']
  );
});

test('moving a crew to another start names who cannot follow', () => {
  const crew: any = {category: 'GT3', registrationIds: ['a', 'b']},
    source: any = {availability: [a, b]};
  assert.deepEqual(blockedPilots(source, crew, {availability: [a]} as any), ['Bob']);
  assert.deepEqual(blockedPilots(source, crew, {availability: [a, b]} as any), []);
  assert.deepEqual(blockedPilots(source, crew, {availability: [a, b], crews: [{registrationIds: ['a']}]} as any), ['Alex']);
  assert.deepEqual(
    blockedPilots(source, crew, {
      availability: [
        {...a, category: 'Hypercar'},
        {...b, status: 'unavailable'}
      ]
    } as any),
    ['Alex', 'Bob']
  );
});
