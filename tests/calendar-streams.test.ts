import test from 'node:test';
import assert from 'node:assert/strict';
import {calendarEventsWithStreams, departureCalendarStreams} from '../front/calendar-streams.ts';
const date = '2026-12-16',
  at = Date.parse(date + 'T19:00:00Z');
const race: any = {
  id: 'race',
  name: 'Endurance',
  format: 'endurance',
  circuit: 'spa',
  site: {id: 'tdz'},
  departures: [
    {id: 'd1', startsAt: at, date, availability: [], crews: []},
    {id: 'd2', startsAt: at + 3600000, date, availability: [], crews: []}
  ]
};
const stream = {
  id: 'stream',
  format: 'solo',
  sim: 'stream',
  site: {id: 'tdz'},
  details: {
    isRace: true,
    activity: 'LMU',
    streamTime: '19:30',
    streamEnd: '23:00',
    raceTime: '20:00',
    streamUrl: 'https://www.twitch.tv/tondeuz'
  },
  departures: [{id: 's', startsAt: at - 1800000, date}],
  streamCrew: {eventId: 'race', departureId: 'd1', crew: 'A'}
};
test('crew-linked stream attaches only to the right departure without mutating race data', () => {
  const result = calendarEventsWithStreams([race, stream]);
  assert.equal(result.length, 1);
  assert.equal(result[0].departures[0].calendarStreams[0].streamEnd, '23:00');
  assert.equal(result[0].departures[1].calendarStreams, undefined);
  assert.equal(race.departures[0].calendarStreams, undefined);
  assert.deepEqual(result[0].departures[0].availability, []);
});
test('unrelated, cross-community and ambiguous streams stay independent', () => {
  const discussion: any = {...stream, id: 'discussion', details: {activity: 'Discussion', streamTime: '19:30'}, streamCrew: undefined};
  const foreign: any = {...stream, id: 'foreign', site: {id: 'fmt'}};
  const ambiguous = {...stream, id: 'ambiguous', streamCrew: {eventId: 'race'}};
  assert.deepEqual(
    calendarEventsWithStreams([race, discussion, foreign, ambiguous]).map(e => e.id),
    ['race', 'discussion', 'foreign', 'ambiguous']
  );
});
test('a streamed Daily pilots enter stays its own case, even beside a streamed endurance', () => {
  const daily = {...stream, id: 'daily', details: {...stream.details, isRace: false, join: {kind: 'daily', label: 'Daily Argent'}}};
  assert.deepEqual(
    calendarEventsWithStreams([race, daily]).map(e => e.id),
    ['race', 'daily']
  );
});
test('matching registration and announcement times produce one stream line with its URL', () => {
  const d: any = {
    availability: [{id: 'r', name: 'Pilote', status: 'whole', streamTime: '19:30', streamEnd: '23:00'}],
    calendarStreams: [{streamTime: '19:30', streamEnd: '23:00', streamUrl: 'https://www.twitch.tv/tondeuz'}]
  };
  const entries = departureCalendarStreams(d);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].streamUrl, 'https://www.twitch.tv/tondeuz');
});

test('two broadcasters with the same hours retain separate links', () => {
  const base = {streamTime: '19:30', streamEnd: '23:00'};
  const d: any = {
    calendarStreams: [
      {...base, name: 'A', streamUrl: 'https://www.twitch.tv/a'},
      {...base, name: 'B', streamUrl: 'https://www.twitch.tv/b'}
    ]
  };
  assert.deepEqual(
    departureCalendarStreams(d).map(e => e.name),
    ['A', 'B']
  );
});
