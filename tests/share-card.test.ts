import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PHOTO_CREDITS} from '../shared/photo-credits.ts';
import {cardFacts} from '../front/app/share-card.ts';
import {mainEntry, shownEntries} from '../front/app/share-week.ts';
import {weekStyle} from '../shared/week-style.ts';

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

test('the picture of a race says its name, day, length, starts, circuit and categories', () => {
  const {outline, finish, ...facts} = cardFacts(race());
  assert.match(outline, /^M.*Z$/);
  assert.match(finish, /^M.*L/);
  assert.deepEqual(facts, {
    sim: 'lmu',
    name: '6h de Spa',
    when: 'Samedi 2 janvier · 6 h',
    rows: [{day: '', times: ['15h', '21h30']}],
    circuit: 'Circuit de Spa-Francorchamps',
    layout: 'WEC',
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
  assert.equal(days.when, 'Du 30 janvier au 1er février · 6 h');
  assert.deepEqual(
    days.rows.map(row => row.times),
    [['20h'], ['10h', '16h']]
  );
  assert.deepEqual(cardFacts(race({schedulePending: true})).rows, [{day: '', times: ['Horaire à venir']}]);
  for (const [circuit, label] of [
    ['random', 'Circuit surprise'],
    ['', 'Circuit à venir']
  ]) {
    const facts = cardFacts(race({circuit}));
    assert.deepEqual([facts.circuit, facts.photo, facts.outline], [label, '', '']);
  }
});

test('events in rounds, trainings, other simulators and streams', () => {
  const rounds = cardFacts(race({rounds: [{circuit: 'monza'}, {circuit: 'spa'}]}));
  assert.deepEqual([rounds.circuit, rounds.photo, rounds.outline, rounds.when], ['2 manches', 'monza', '', 'Samedi 2 janvier']);
  const training = cardFacts(race({durationMinutes: 120, details: {type: 'TONDEUZ TRAINING'}, departures: at('01-02T19:00')}));
  assert.deepEqual(training.rows[0].times, ['20h–22h']);
  assert.equal(cardFacts(race({sim: 'ams2', circuit: 'Interlagos'})).circuit, 'Interlagos');
  const stream = cardFacts(
    race({
      sim: 'stream',
      circuit: '',
      categories: [],
      departures: at('01-02T19:30'),
      details: {activity: 'Mario Kart', streamTime: '20:30', streamEnd: '23:00', isRace: false}
    })
  );
  assert.deepEqual([stream.circuit, stream.when, stream.rows[0].times[0]], ['Mario Kart', 'Samedi 2 janvier', '20h30–23h']);
  // A race on a stream keeps both hours, its start first.
  const joined = cardFacts(
    race({
      sim: 'stream',
      categories: [],
      details: {activity: 'LMU', streamTime: '20:00', streamEnd: '22:00', raceTime: '21:00', isRace: true}
    })
  );
  assert.deepEqual(joined.rows, [
    {day: 'DÉPART', times: ['21h']},
    {day: 'STREAM', times: ['20h–22h']}
  ]);
});

test('a common start kept beside the real ones does not hide them', () => {
  const [first, second] = at('01-02T13:00', '01-02T19:00');
  assert.deepEqual(cardFacts(race({departures: [{...first, tbd: true}, second]})).rows, [{day: '', times: ['20h']}]);
  assert.deepEqual(cardFacts(race({departures: [{...first, tbd: true}]})).rows[0].times, ['Horaire à venir']);
});

test('the week: the longest race large, eight bands or seven cards at most, « Bandes » unless chosen', () => {
  const entry = (name: string, durationMinutes?: number) => ({at: 0, race: race({name, durationMinutes})});
  const week = [entry('a', 40), entry('b'), entry('c', 480), entry('d', 480)];
  assert.equal(mainEntry(week)?.race.name, 'c');
  assert.equal(mainEntry(week.slice(0, 2)), null);
  const full = Array.from({length: 10}, (_, index) => entry(String(index), 60));
  assert.deepEqual([shownEntries(full, 'bandes').left, shownEntries(full, 'mosaique').left, shownEntries(week, 'bandes').left], [2, 3, 0]);
  assert.deepEqual([weekStyle(undefined), weekStyle('constructor'), weekStyle('mosaique')], ['bandes', 'bandes', 'mosaique']);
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
