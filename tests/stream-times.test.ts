import test from 'node:test';
import assert from 'node:assert/strict';
import {entryStreamEndWrong, minutesToRace, raceNextDay, streamMinutes, streamStart} from '../shared/stream.ts';
import {weeklyRaceStarts} from '../shared/lmu-schedule.ts';
import {parisStart} from '../shared/start-times.ts';
import {calendarDayItems} from '../front/week-days.ts';
import {validateEvent} from '../server/core.ts';

const stream = details => ({sim: 'stream', details: {isRace: Boolean(details.raceTime), ...details}});

test('a stream and its race may be on both sides of midnight', () => {
  assert.equal(raceNextDay('23:30', '00:15'), true);
  assert.equal(raceNextDay('19:30', '20:00'), false);
  assert.equal(raceNextDay('21:00', '20:00'), false, 'joined after the start');
  assert.equal(streamStart('23:30', '00:15'), '23:30');
  assert.equal(streamStart('21:00', '20:00'), '20:00');
  assert.equal(minutesToRace('23:30', '00:15'), 45);
  assert.equal(streamMinutes(stream({streamTime: '23:30', streamEnd: '01:00', raceTime: '00:15'})), 90);
  assert.equal(streamMinutes(stream({streamTime: '20:00', streamEnd: ''})), 0);
});
test('the saved start is the evening of the stream; its card ends the next morning', () => {
  const data = validateEvent({
    name: 'Golden Hour',
    format: 'solo',
    sim: 'stream',
    access: 'open',
    categories: [],
    rounds: [{circuit: '', durationMinutes: 60, categories: []}],
    details: {streamTime: '23:30', streamEnd: '01:00', isRace: true, raceTime: '00:15'},
    departures: [{date: '2090-10-15', time: '23:30'}]
  });
  const start = Date.parse('2090-10-15T21:30:00Z');
  assert.equal(data.departures[0].startsAt, start);
  const [item] = [
    ...calendarDayItems([{...data, id: 'x', departures: [{...data.departures[0], availability: [], crews: []}]} as any]).values()
  ][0];
  assert.equal(item.endsAt, start + 90 * 60000);
});
test('Paris hours are right around both clock changes', () => {
  const at = (date, time) => new Date(parisStart(date, time)).toISOString();
  assert.equal(at('2027-03-27', '20:00'), '2027-03-27T19:00:00.000Z');
  assert.equal(at('2027-03-28', '01:30'), '2027-03-28T00:30:00.000Z');
  assert.equal(at('2027-03-28', '03:30'), '2027-03-28T01:30:00.000Z');
  assert.equal(at('2027-10-31', '01:30'), '2027-10-30T23:30:00.000Z');
  assert.equal(at('2027-10-31', '03:30'), '2027-10-31T02:30:00.000Z');
});
test('an Hebdo has real starts when the forum dates them or gives a step in hours', () => {
  const race = {cadence: 'every 3h from 0100 UTC', scheduleDays: [5]};
  const starts = weeklyRaceStarts(race, '2026-12-22').map(at => new Date(at).toISOString());
  assert.equal(starts.length, 8);
  assert.equal(starts[0], '2026-12-25T01:00:00.000Z');
  assert.equal(starts.at(-1), '2026-12-25T22:00:00.000Z');
  assert.deepEqual(weeklyRaceStarts({starts: [3, 1]}, ''), [1, 3]);
  // A frequency alone never becomes an invented start.
  assert.deepEqual(weeklyRaceStarts({cadence: 'every hour', scheduleDays: [4]}, '2026-12-22'), []);
  assert.deepEqual(weeklyRaceStarts({cadence: 'every 12min'}, '2026-12-22'), []);
});
test('« Je streame ce départ »: the end follows the race, however long, and a mistake is refused', () => {
  assert.equal(entryStreamEndWrong('20:00', '08:30', 720), false, '12 h from 20h');
  assert.equal(entryStreamEndWrong('21:00', '03:30', 360), false);
  assert.equal(entryStreamEndWrong('21:00', '', 360), false, 'no end');
  assert.equal(entryStreamEndWrong('21:00', '21:00', 360), true);
  assert.equal(entryStreamEndWrong('21:00', '20:00', 360), true, 'a mistake on a 6 h race');
});
