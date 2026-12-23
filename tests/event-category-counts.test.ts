import test from 'node:test';
import assert from 'node:assert/strict';
import {eventCategoryCounts} from '../front/event-category-counts.ts';

const original = (event, category) =>
  new Set(
    event.departures
      .flatMap(d => d.availability.filter(r => r.category === category))
      .filter(r => r.status !== 'unavailable')
      .map(r => r.participantId || r.id)
  ).size;

test('category counts preserve unique pilots across starts, availability and fallback identity', () => {
  const event: any = {
    categories: ['Hypercar', 'LMP2', 'GT3', 'GTE'],
    departures: [
      {
        availability: [
          {category: 'Hypercar', participantId: 'p1', id: 'r1', status: 'whole'},
          {category: 'Hypercar', participantId: 'p2', id: 'r2', status: 'unavailable'},
          {category: 'GT3', participantId: 'p1', id: 'r3', status: 'h1'},
          {category: 'LMP2', id: 'fallback', status: 'whole'},
          {category: 'other', id: 'ignored', status: 'whole'}
        ]
      },
      {
        availability: [
          {category: 'Hypercar', participantId: 'p1', id: 'r4', status: 'h2'},
          {category: 'Hypercar', participantId: 'p3', id: 'r5', status: 'whole'},
          {category: 'LMP2', participantId: '', id: 'fallback', status: 'whole'}
        ]
      }
    ]
  };
  assert.deepEqual(
    [...eventCategoryCounts(event)],
    [
      ['Hypercar', 2],
      ['LMP2', 1],
      ['GT3', 1],
      ['GTE', 0]
    ]
  );
  for (const category of event.categories) assert.equal(eventCategoryCounts(event).get(category), original(event, category));
  event.departures[1].availability[1].status = 'unavailable';
  assert.equal(eventCategoryCounts(event).get('Hypercar'), 1);
});

test('empty races and duplicate category labels preserve the original lookup', () => {
  const event: any = {categories: ['GT3', 'GT3', 'LMP2'], departures: []};
  const counts = eventCategoryCounts(event);
  assert.deepEqual(
    event.categories.map(c => counts.get(c)),
    [0, 0, 0]
  );
  assert.equal(eventCategoryCounts({categories: [], departures: []} as any).size, 0);
});

test('availability is read once per departure rather than once per category', () => {
  let reads = 0;
  const event: any = {
    categories: ['Hypercar', 'LMP2', 'GT3'],
    departures: [
      {
        get availability() {
          reads++;
          return [{category: 'GT3', id: 'p'}];
        }
      },
      {
        get availability() {
          reads++;
          return [];
        }
      }
    ]
  };
  assert.equal(eventCategoryCounts(event).get('GT3'), 1);
  assert.equal(reads, 2);
});
