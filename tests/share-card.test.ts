import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PHOTO_CREDITS} from '../shared/photo-credits.ts';
import {cardFacts} from '../front/app/share-card.ts';
import {raceInfos} from '../front/app/share-infos.ts';
import {artworkTrack, eventBackdrop} from '../front/endurance-card.ts';
import {WEEK_FORMATS, groupWeekEntries, shownEntries} from '../front/app/share-week.ts';

const at = (...hours: string[]) => hours.map((hour, id) => ({id, startsAt: Date.parse(`2027-${hour}:00Z`)}));
const race = (changes = {}) => ({
  id: '9f1c3b7e',
  name: '6h de Spa',
  sim: 'lmu',
  circuit: 'spa',
  durationMinutes: 360,
  categories: ['Hypercar', 'GT3'],
  departures: at('01-02T14:00', '01-02T20:30'),
  ...changes
});

test('the picture of a race says its name, day, starts, circuit and categories, never when it ends', () => {
  const {outline, finish, ...facts} = cardFacts(race());
  assert.match(outline, /^M.*Z$/);
  assert.match(finish, /^M.*L/);
  assert.deepEqual(facts, {
    sim: 'lmu',
    name: '6h de Spa',
    weekday: 'samedi',
    date: '2 janvier',
    streams: [],
    starts: [{day: '', times: ['15h', '21h30']}],
    pending: false,
    circuit: 'Spa-Francorchamps WEC',
    flag: 'spa',
    photo: 'spa',
    categories: ['Hypercar', 'GT3']
  });
});

test('nobody is named on it, no number of entries, no password', () => {
  const {
    outline: _,
    finish: __,
    ...facts
  } = cardFacts(
    race({
      capacity: 37,
      details: {password: 'secret', note: 'privé', streamerName: 'Lopes'},
      departures: [{...at('01-02T14:00')[0], availability: [{name: 'Sara Lopes'}], crews: [{name: 'Équipage 1'}]}]
    })
  );
  const said = JSON.stringify(facts);
  assert.doesNotMatch(said, /secret|privé|Lopes|Équipage|37/);
});

test('several days, a schedule to come, a surprise', () => {
  const days = cardFacts(race({departures: at('01-30T19:00', '02-01T09:00', '02-01T15:00')}));
  assert.deepEqual([days.weekday, days.date], ['', 'du 30 janvier au 1er février']);
  assert.deepEqual(days.starts, [
    {day: 'SAM 30', times: ['20h']},
    {day: 'LUN 1', times: ['10h', '16h']}
  ]);
  const pending = cardFacts(race({schedulePending: true}));
  assert.deepEqual([pending.pending, pending.starts], [true, []]);
  for (const [circuit, label] of [
    ['random', 'Circuit surprise'],
    ['', 'Circuit à venir']
  ]) {
    const facts = cardFacts(race({circuit}));
    assert.deepEqual([facts.circuit, facts.photo, facts.outline], [label, '', '']);
  }
});

test('events in rounds, trainings, other simulators', () => {
  const rounds = cardFacts(race({rounds: [{circuit: 'monza'}, {circuit: 'spa'}]}));
  assert.deepEqual([rounds.circuit, rounds.photo, rounds.outline], ['2 manches', 'monza', '']);
  const training = cardFacts(race({durationMinutes: 120, details: {type: 'TONDEUZ TRAINING'}, departures: at('01-02T19:00')}));
  assert.deepEqual(training.starts[0].times, ['20h']);
  assert.equal(cardFacts(race({sim: 'ams2', circuit: 'Interlagos'})).circuit, 'Interlagos');
});

test('a stream says when it starts and ends, the race when it starts', () => {
  const hours = (changes: object) => {
    const {streams, starts} = cardFacts(race(changes));
    return [streams.map(({day, from, to}) => [day, from, to].filter(Boolean).join(' ')), starts.flatMap(row => row.times)];
  };
  const alone = {sim: 'stream', circuit: '', categories: [], departures: at('01-02T19:30')};
  assert.deepEqual(hours({...alone, details: {activity: 'Mario Kart', streamTime: '20:30', streamEnd: '00:00', isRace: false}}), [
    ['20h30 minuit'],
    []
  ]);
  assert.deepEqual(
    hours({...alone, details: {activity: 'LMU', streamTime: '20:00', streamEnd: '22:00', raceTime: '21:00', isRace: true}}),
    [['20h 22h'], ['21h']]
  );
  // An event of the community, streamed.
  assert.deepEqual(hours({departures: at('01-02T20:00'), details: {streamTime: '20:00', streamEnd: '23:30'}}), [['20h 23h30'], ['21h']]);
  // « Je streame ce départ »: by two pilots at the same hours, told once and without their names.
  const [first, second] = at('01-02T14:00', '01-03T20:00'),
    live = {status: 'whole', streamTime: '20:45', streamEnd: '00:00'};
  assert.deepEqual(
    hours({
      departures: [
        first,
        {
          ...second,
          availability: [
            {...live, name: 'Sara', streamUrl: 'https://twitch.tv/sara'},
            {...live, name: 'Tom', streamUrl: 'https://twitch.tv/tom'}
          ]
        }
      ]
    }),
    [['DIM 3 20h45 minuit'], ['15h', '21h']]
  );
});

test('a common start kept beside the real ones does not hide them', () => {
  const [first, second] = at('01-02T13:00', '01-02T19:00');
  assert.deepEqual(cardFacts(race({departures: [{...first, tbd: true}, second]})).starts, [{day: '', times: ['20h']}]);
  assert.equal(cardFacts(race({departures: [{...first, tbd: true}]})).pending, true);
});

test('the week: eight races at most, then how many are left', () => {
  const week = Array.from({length: 10}, (_, at) => ({at, race: race()}));
  assert.deepEqual([shownEntries(week).shown.length, shownEntries(week).left, shownEntries(week.slice(0, 3)).left], [8, 2, 0]);
});

test('the week groups consecutive races on the same Paris day', () => {
  const items = [
    {id: 'a', at: Date.parse('2027-01-02T14:00:00Z')},
    {id: 'b', at: Date.parse('2027-01-02T20:00:00Z')},
    {id: 'c', at: Date.parse('2027-01-02T23:30:00Z')}, // 00:30 on Jan 3 in Paris
    {id: 'd', at: Date.parse('2027-01-03T18:00:00Z')},
    {id: 'e', at: Date.parse('2027-01-04T19:00:00Z')}
  ];
  assert.deepEqual(
    groupWeekEntries(items).map(group => [group.dayKey, group.items.map(item => item.id)]),
    [
      ['2027-01-02', ['a', 'b']],
      ['2027-01-03', ['c', 'd']],
      ['2027-01-04', ['e']]
    ]
  );
  assert.deepEqual(groupWeekEntries([]), []);
});

test('the week offers post 4:5, story 9:16 and transparent OBS 16:9 formats', () => {
  assert.deepEqual(
    Object.entries(WEEK_FORMATS).map(([id, spec]) => [id, spec.width, spec.height, spec.suffix]),
    [
      ['post', 1080, 1350, ''],
      ['story', 1080, 1920, '-story'],
      ['obs', 1920, 1080, '-obs']
    ]
  );
});

test('every photo whose licence asks for it is credited', () => {
  const sources = readFileSync(new URL('../images/endurance/SOURCES.md', import.meta.url), 'utf8');
  const asked = sources
    .split('\n')
    .map(line => line.match(/^- (iracing-[\w-]+): .*, \[(CC BY[^\]]*)\]/))
    .filter(found => found !== null);
  assert.ok(asked.length > 50);
  for (const [, id, licence] of asked) assert.ok(PHOTO_CREDITS[id]?.endsWith(`, ${licence}`), id);
  assert.equal(Object.keys(PHOTO_CREDITS).length, asked.length);
});

test('the settings filled in are told, places of the grid included, nothing for those left empty', () => {
  const told = (event: object) => raceInfos(event).tiles.map(({label, value}) => `${label} ${value}`);
  const solo = race({
    format: 'solo',
    capacity: 30,
    rounds: [{circuit: 'spa', practice: 10, qualifying: 10, durationMinutes: 40, weather: 'cloud', fuel: 1, tyres: 2}],
    details: {password: 'secret', note: 'note'}
  });
  assert.deepEqual(told(solo), [
    'Essais 10 min',
    'Qualifs 10 min',
    'Course 40 min',
    'Grille 30 places',
    'Météo Nuageux',
    'Carburant ×1',
    'Usure pneus ×2'
  ]);
  const endurance = race({format: 'endurance', details: {grid: 44, tyres: 28, trackLimits: 'strict', fairShare: false}});
  assert.deepEqual(told(endurance), ['Course 6 h', 'Grille 44 voitures', 'Pneus 28', 'Limites Strictes', 'Volant partagé Non']);
  assert.deepEqual(told(race({format: 'endurance'})), ['Course 6 h']);
  assert.ok(raceInfos(solo).tiles.every(tile => tile.icon.startsWith('<svg')));
});

test('several rounds: one line each, with its circuit and the length of its race', () => {
  const rounds = [
    {circuit: 'monza', practice: 10, qualifying: 10, durationMinutes: 30},
    {circuit: 'spa', durationMinutes: 40}
  ];
  assert.deepEqual(raceInfos(race({format: 'solo', rounds})), {
    tiles: [],
    rounds: [
      {name: 'Monza WEC', flag: 'monza', length: '30 min'},
      {name: 'Spa-Francorchamps WEC', flag: 'spa', length: '40 min'}
    ]
  });
});

test('behind the logo of an event: its circuit, else the clean track-only backdrop of its simulator', () => {
  const backdrop = (sim: string, circuit: string) => eventBackdrop({sim, format: 'solo', rounds: [{circuit}]} as never);
  assert.equal(backdrop('lmu', 'le-mans').photo, '/images/endurance/lmu/le-mans.webp');
  assert.equal(backdrop('iracing', 'iracing-spa').photo, '/images/endurance/iracing/iracing-spa.webp');
  for (const sim of ['lmu', 'iracing', 'ams2', 'ace', 'acrally']) {
    const res = backdrop(sim, sim === 'lmu' || sim === 'iracing' ? '' : 'spa');
    assert.equal(res.night, true);
    assert.equal(res.photo, `/images/event-track/${sim}.webp`);
    assert.equal(res.panorama, `/images/event-track/${sim}.webp`);
  }
  // Free-text circuit names on iRacing and LMU resolve to the matching local artwork for events.
  assert.equal(artworkTrack({sim: 'iracing', circuit: 'DAYTONA'} as never, 'iracing'), '');
  assert.equal(artworkTrack({sim: 'iracing', circuit: 'DAYTONA'} as never, 'iracing', {allowFreeText: true}), 'iracing-daytona');
  assert.equal(backdrop('iracing', 'DAYTONA').night, false);
  assert.equal(backdrop('iracing', 'DAYTONA').photo, '/images/endurance/iracing/iracing-daytona.webp');
  assert.equal(backdrop('iracing', 'Spa').photo, '/images/endurance/iracing/iracing-spa.webp');
  assert.equal(backdrop('iracing', 'Spa-Francorchamps').photo, '/images/endurance/iracing/iracing-spa.webp');
  assert.equal(backdrop('iracing', 'Sebring International').photo, '/images/endurance/iracing/iracing-sebring.webp');
  assert.equal(backdrop('iracing', 'Mount Panorama').photo, '/images/endurance/iracing/iracing-bathurst.webp');
  assert.equal(backdrop('iracing', 'Nürburgring Nordschleife').photo, '/images/endurance/iracing/iracing-nordschleife.webp');
  assert.equal(backdrop('iracing', 'Circuit Inconnu').night, true);
  assert.equal(backdrop('iracing', 'Circuit Inconnu').photo, '/images/event-track/iracing.webp');
  assert.equal(backdrop('lmu', 'Le Mans').photo, '/images/endurance/lmu/le-mans.webp');
  assert.equal(backdrop('lmu', 'Circuit de la Sarthe').photo, '/images/endurance/lmu/le-mans.webp');
  assert.equal(backdrop('lmu', 'Spa').photo, '/images/endurance/lmu/spa.webp');
  assert.equal(backdrop('lmu', 'spa-elms').photo, '/images/endurance/lmu/spa.webp');
  assert.equal(backdrop('lmu', 'random').night, true);
  assert.equal(backdrop('lmu', 'random').photo, '/images/event-track/lmu.webp');
  assert.equal(backdrop('lmu', 'Circuit Inconnu').night, true);
  assert.equal(backdrop('lmu', 'Circuit Inconnu').photo, '/images/event-track/lmu.webp');
});
