import test from 'node:test';
import assert from 'node:assert/strict';
import {planIracingEvents, specialStarts, articleFor} from '../server/iracing-import.ts';
import {gridSlots, irjaSlots, corroboratedSlots} from '../server/iracing-secondary.ts';
const at = Date.parse('2026-12-16T05:00:00Z');
const special = {name: 'THE Production Car Challenge @ViR', slug: 'pcc-vir', dateStart: '2026-12-18', dateEnd: '2026-12-19'};
const expected = [
  '2026-12-18T22:00:00Z',
  '2026-12-19T07:00:00Z',
  '2026-12-19T12:00:00Z',
  '2026-12-19T16:00:00Z',
  '2026-12-20T00:00:00Z'
].map(Date.parse);
const grid =
  '<h3>Production Car Challenge by Sim-Lab</h3><div>Scheduled start 18 Dec · 10:00 UTC 1 start time 18 Dec · 10:00 UTC</div><h3>THE Production Car Challenge</h3><div>Virginia International Raceway</div><span>Scheduled start</span><span>18 Dec · 22:00 UTC</span><span>5 start times</span><span>18 Dec · 22:00 UTC</span><span>19 Dec · 07:00 UTC</span><span>19 Dec · 12:00 UTC</span><span>19 Dec · 16:00 UTC</span><span>20 Dec · 00:00 UTC</span><h3>THE Production Car Challenge @ViR</h3><div>Status Start pending</div>';
const post = {
  date: '2026-12-16T06:00:00',
  title: {rendered: 'THE 2026 Production Car Challenge at ViR'},
  link: 'https://www.shupop.com/iracing/2026/12/16/the-2026-production-car-challenge-at-vir/',
  content: {
    rendered:
      '<a href="https://forums.iracing.com/discussion/102936/the-2026-production-car-challenge-at-vir/p1">forum</a><p>Timeslot #1 – 2026/12/19(土) 07:00<br>Timeslot #2 – 2026/12/19(土) 16:00<br>Timeslot #3 – 2026/12/19(土) 21:00<br>Timeslot #4 – 2026/12/20(日) 01:00<br>Timeslot #4 – 2026/12/20(日) 09:00</p>'
  }
};
test('PCC: the dated JST and UTC sources agree, including Sunday midnight and a duplicate slot label', () => {
  assert.deepEqual(gridSlots(grid, special), expected);
  assert.deepEqual(irjaSlots(post, special), expected);
  assert.deepEqual(corroboratedSlots(grid, [post], special)?.starts, expected);
});
test('a provisional, contradictory, stale, unlinked or ambiguous secondary publication is never used', () => {
  assert.equal(corroboratedSlots(grid.replace('Scheduled start</span>', 'Provisional start</span>'), [post], special), null);
  assert.equal(corroboratedSlots(grid, [{...post, content: {rendered: post.content.rendered.replace('21:00', '22:00')}}], special), null);
  assert.equal(corroboratedSlots(grid, [{...post, date: '2025-12-16T06:00:00'}], special), null);
  assert.equal(
    corroboratedSlots(
      grid,
      [{...post, content: {rendered: post.content.rendered.replace('forums.iracing.com', 'other.example')}}],
      special
    ),
    null
  );
  assert.equal(corroboratedSlots(grid, [post, post], special), null);
});
test('official slots include the immediately following Sunday at midnight but not an unrelated Sunday afternoon', () => {
  const text =
    'Timeslot #1: Friday at 22:00 GMT Timeslot #2: Saturday at 07:00 GMT Timeslot #3: Saturday at 12:00 GMT Timeslot #4: Saturday at 16:00 GMT Timeslot #5: Sunday at 00:00 GMT';
  assert.deepEqual(specialStarts(text, special.dateStart, special.dateEnd), expected);
  assert.deepEqual(specialStarts('Timeslot #1: Sunday at 16:00 GMT', special.dateStart, special.dateEnd), []);
  assert.ok(
    articleFor(
      [{date: '2026-12-16T08:00:00', title: {rendered: 'THE Production Car Challenge at ViR'}, content: {rendered: text}}],
      special
    )
  );
});
test('explicit UTC series cadence fills special slots but half-hour placeholder remains pending', () => {
  const event = {
    slug: 'pcc-vir',
    name: special.name,
    date_start: special.dateStart,
    date_end: special.dateEnd,
    track_name: 'ViR Grand Course',
    car_class: 'Production Car Challenge Cars',
    duration_minutes: 240
  };
  const series = {
    name: '2026 THE Production Car Challenge',
    category: 'SPORTS CAR',
    typical_session_duration_minutes: 240,
    cadence_text: 'Friday at 22 GMT, Saturday at 7, 12, 16 GMT, Sunday 00 GMT',
    session_times_by_day: {'4': ['22:00'], '5': ['07:00', '12:00', '16:00'], '6': ['00:00']},
    weeks: [
      {date_start: '2026-12-18', date_end: '2026-12-24', track_name: 'Virginia International Raceway - Grand Course', duration_minutes: 240}
    ]
  };
  const feed = {special_events: [event], championships: [series]};
  const plan = planIracingEvents(feed, at)[0];
  assert.deepEqual(plan.articleStarts, expected);
  assert.equal(plan.input.schedulePending, false);
  assert.equal(plan.metadata.startAuthority, 2);
  assert.equal(
    planIracingEvents(
      {
        ...feed,
        championships: [
          {
            ...series,
            cadence_text: '',
            session_times_by_day: {
              '4': Array.from({length: 48}, (_, i) => String(Math.floor(i / 2)).padStart(2, '0') + ':' + (i % 2 ? '30' : '00'))
            }
          }
        ]
      },
      at
    )[0].input.schedulePending,
    true
  );
});
