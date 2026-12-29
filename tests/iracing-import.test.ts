import test from 'node:test';
import assert from 'node:assert/strict';
import {planIracingEvents, circuitFor, categoriesFor, cleanName, weekStarts} from '../server/iracing-import.ts';
import {validateEvent} from '../server/core.ts';
import {SEASON} from './fixtures/iracing-season.ts';

const NOW = Date.parse('2026-09-28T12:00:00Z');

test('endurance series become one race per week with every official start, in Paris time', () => {
  const plans = planIracingEvents(SEASON, NOW);
  const imsa = plans.filter(plan => plan.externalId.startsWith('series:imsa-endurance-series:'));
  assert.deepEqual(
    imsa.map(plan => plan.externalId),
    ['series:imsa-endurance-series:2026-10-17'],
    'past weeks are skipped'
  );
  const race = imsa[0].input;
  assert.equal(race.circuit, 'iracing-long-beach');
  assert.equal(race.durationMinutes, 160);
  assert.equal(race.eventType, 'lmu');
  assert.equal(race.schedulePending, false);
  assert.deepEqual(race.categories, ['GTP', 'LMP2 P217', 'GT3']);
  // Saturday 2, 7, 18 GMT and Sunday 14 GMT = 4, 9, 20 and 16 in Paris (summer time).
  assert.deepEqual(
    race.departures.map(({date, time}) => ({date, time})),
    [
      {date: '2026-10-17', time: '04:00'},
      {date: '2026-10-17', time: '09:00'},
      {date: '2026-10-17', time: '20:00'},
      {date: '2026-10-18', time: '16:00'}
    ]
  );
  assert.ok(validateEvent(race));
  assert.ok(!plans.some(plan => plan.input.name.startsWith('Formula')), 'sprints are not endurances');
  assert.ok(
    plans.some(plan => plan.input.name.startsWith('IMSA Sportscar') && plan.input.format === 'solo'),
    'solo endurances use the solo calendar'
  );
});

test('official UTC starts survive the repeated Paris hour without guessing a manual time', () => {
  const race = planIracingEvents(SEASON, NOW).find(plan => plan.externalId.includes('production-endurance')).input;
  assert.deepEqual(
    race.departures.map(d => `${d.date} ${d.time}`),
    ['2026-10-24 06:00', '2026-10-24 17:00', '2026-10-25 02:00', '2026-10-25 21:00']
  );
  const imported = validateEvent(race, null, {officialImport: true});
  assert.equal(imported.departures[2].startsAt, Date.parse('2026-10-25T00:00:00Z'));
  assert.throws(() => validateEvent(race), /ambiguë/);
});

test('special events are created with "Horaires à confirmer"; placeholder times of the schedule are ignored', () => {
  const plans = planIracingEvents(SEASON, NOW);
  const petit = plans.find(plan => plan.externalId.startsWith('special:petit-le-mans'));
  assert.equal(petit.input.circuit, 'iracing-road-atlanta', 'track taken from the schedule entry');
  assert.equal(petit.input.durationMinutes, 600);
  assert.equal(petit.input.schedulePending, true);
  assert.equal(petit.input.eventType, 'special');
  assert.equal(petit.input.departures.length, 1);
  assert.ok(!plans.some(plan => plan.externalId.startsWith('series:petit')), 'no race with 48 starts a day');
  const indy = plans.find(plan => plan.externalId.startsWith('special:indy-8hr')).input;
  assert.equal(indy.circuit, 'iracing-indianapolis');
  assert.equal(indy.durationMinutes, 480);
  assert.ok(!plans.some(plan => plan.externalId.includes('daytona-500')), 'NASCAR is not an endurance');
  for (const plan of plans) assert.ok(validateEvent(plan.input, null, {officialImport: true}), plan.externalId);
});

test('names, tracks and classes of the schedule match the site catalog', () => {
  assert.equal(cleanName('Nurburgring Endurance Championship - 2026 Season'), 'Nurburgring Endurance Championship');
  assert.equal(cleanName('2026 Britcar 24 Presented by Cosworth'), 'Britcar 24');
  assert.equal(circuitFor('Nürburgring Combined - Gesamtstrecke VLN'), 'iracing-nordschleife');
  assert.equal(circuitFor('Nürburgring Grand-Prix-Strecke - BES/WEC'), 'iracing-nurburgring-gp');
  assert.equal(circuitFor('Autódromo José Carlos Pace - Grand Prix'), 'iracing-interlagos');
  assert.equal(circuitFor('Somewhere new'), 'iracing-tbd');
  // Road tracks of the 2026 S4 and 2027 S1 schedules that were missing (2026-12-15).
  for (const [name, id] of [
    ['Barber Motorsports Park', 'iracing-barber'],
    ['Canadian Tire Motorsports Park', 'iracing-mosport'],
    ['Chicago Street Course - 2023 Cup', 'iracing-chicago'],
    ['Circuit de Lédenon', 'iracing-ledenon'],
    ['Circuit Paul Ricard - Grand Prix', 'iracing-paul-ricard'],
    ['Circuito de Jerez - Ángel Nieto - Grand Prix', 'iracing-jerez'],
    ['Detroit Grand Prix at Belle Isle - Belle Isle', 'iracing-detroit'],
    ['Donington Park Racing Circuit - Grand Prix', 'iracing-donington'],
    ['Miami International Autodrome - Grand Prix', 'iracing-miami'],
    ['Homestead Miami Speedway - Road Course B', 'iracing-tbd'],
    ['Mid-Ohio Sports Car Course - Full Course', 'iracing-mid-ohio'],
    ['MotorLand Aragón - Grand Prix', 'iracing-aragon'],
    ['Okayama International Circuit - Full Course', 'iracing-okayama'],
    ['Phillip Island Circuit', 'iracing-phillip-island'],
    ['St. Petersburg Grand Prix - Grand Prix', 'iracing-st-petersburg'],
    ['Tsukuba Circuit - 2000 Full', 'iracing-tsukuba'],
    ['New Hampshire Motor Speedway - Road Course', 'iracing-new-hampshire'],
    ['[Legacy] Phoenix Raceway - 2008 - Road', 'iracing-phoenix'],
    ['Winton Motor Raceway - National Circuit', 'iracing-winton'],
    ['Willow Springs International Raceway - Big', 'iracing-willow-springs']
  ])
    assert.equal(circuitFor(name), id, name);
  assert.deepEqual(categoriesFor('Nürburgring 24h', 'GT3 // Porsche Cup // GT4 // TCR // BMW M2 CS Racing'), [
    'GT3',
    'GT4',
    'TCR',
    'Porsche Cup',
    'M2'
  ]);
  assert.deepEqual(weekStarts({date_start: '2026-10-17', date_end: '2026-10-18'}, {'5': ['10:00']}), [Date.parse('2026-10-17T10:00:00Z')]);
});

test('« Daytona 24 » and « Bathurst 12 » last 24 and 12 hours; a distance is never read as hours', () => {
  const special = (name, slug) => ({
    name,
    slug,
    date_start: '2099-01-22',
    date_end: '2099-01-24',
    track_name: null,
    car_class: 'GT3 Class'
  });
  const plans = planIracingEvents(
    {
      championships: [],
      special_events: [
        special('Daytona 24', 'daytona-24'),
        special('Bathurst 12', 'bathurst-12'),
        special('Spa 24HR', 'spa-24'),
        special('Bathurst 1000', 'bathurst-1000'),
        special('Suzuka 1000km', 'suzuka-1000km')
      ]
    },
    NOW
  );
  assert.deepEqual(
    plans.map(plan => [plan.input.name, plan.input.durationMinutes]),
    [
      ['Daytona 24', 1440],
      ['Bathurst 12', 720],
      ['Spa 24HR', 1440],
      ['Bathurst 1000', null],
      ['Suzuka 1000km', null]
    ]
  );
});

test('the feed does not invent a special event or an unknown duration', () => {
  const plans = planIracingEvents(
    {
      championships: [],
      special_events: [
        {
          slug: 'pcc-vir',
          name: 'THE Production Car Challenge @ViR',
          date_start: '2099-12-18',
          date_end: '2099-12-19',
          track_name: 'ViR Grand Course',
          car_class: 'Production Car Challenge Cars'
        }
      ]
    },
    NOW
  );
  assert.deepEqual(
    plans.map(plan => plan.input.name),
    ['THE Production Car Challenge @ViR']
  );
  assert.equal(plans[0].input.durationMinutes, null);
});

test('special event time slots are read from the iracing.com article of the race week', async () => {
  const {articleFor, specialStarts} = await import('../server/iracing-import.ts');
  const posts = [
    {
      date: '2099-09-21T10:00:25',
      title: {rendered: 'THIS WEEK: iRacing Creventic Endurance Series at Barcelona (24H)'},
      content: {rendered: '<p>Endurance</p>'}
    },
    {
      date: '2099-09-28T09:00:21',
      title: {rendered: 'THIS WEEK: iRacing Bathurst 1000 presented by Next Level Racing | Special Event'},
      content: {
        rendered:
          '<ul><li>Timeslot #1: Saturday at 03:00 GMT on the Australian servers (11:00 p.m. ET Friday night)</li><li>Timeslot #2: Saturday at 7:00 GMT (3:00 a.m. ET)</li><li>Timeslot #5: Sunday at 00:00 GMT (8:00 p.m. ET Saturday)</li></ul>'
      }
    }
  ];
  const special = {name: 'Bathurst 1000', dateStart: '2099-10-02', dateEnd: '2099-10-04'};
  const article = articleFor(posts, special);
  assert.match(article.title.rendered, /Bathurst 1000/);
  assert.equal(
    articleFor(posts, {name: '8 Hours of Indianapolis', dateStart: '2099-10-16', dateEnd: '2099-10-18'}),
    null,
    'no article yet'
  );
  assert.equal(
    articleFor(posts, {name: 'Bathurst 1000', dateStart: '2099-12-02', dateEnd: '2099-12-04'}),
    null,
    'an old article is not reused'
  );
  assert.deepEqual(
    specialStarts(article.content.rendered, special.dateStart, special.dateEnd).map(start => new Date(start).toISOString()),
    ['2099-10-03T03:00:00.000Z', '2099-10-03T07:00:00.000Z', '2099-10-04T00:00:00.000Z']
  );
});

test('a special event article using the short name of the slug is found (Indy 8 Hour)', async () => {
  const {articleFor, specialStarts} = await import('../server/iracing-import.ts');
  const posts = [
    {
      date: '2099-10-12T09:00:00',
      title: {rendered: 'THIS WEEK: iRacing Indy 8 Hour presented by PC&#8217;s by THOMAS | Special Event'},
      content: {
        rendered:
          '<li>Timeslot #1: Friday at 22:00 GMT (6:00 p.m. ET)</li><li>Timeslot #2: Saturday at 07:00 GMT (3:00 a.m. ET)</li><li>Timeslot #3: Saturday at 12:00 GMT (8:00 a.m. ET)</li><li>Timeslot #4: Saturday at 16:00 GMT (12:00 p.m. ET)</li><li>Timeslot #5: Sunday at 00:00 GMT (8:00 p.m. ET Saturday)</li>'
      }
    }
  ];
  const special = {name: '8 Hours of Indianapolis', slug: 'indy-8hr', dateStart: '2099-10-16', dateEnd: '2099-10-18'};
  const article = articleFor(posts, special);
  assert.ok(article);
  assert.equal(specialStarts(article.content.rendered, special.dateStart, special.dateEnd).length, 5);
  const two = [
    ...posts,
    {date: '2099-10-12T10:00:00', title: {rendered: 'THIS WEEK: iRacing Bathurst 1000 | Special Event'}, content: {rendered: ''}}
  ];
  assert.match(articleFor(two, special).title.rendered, /Indy/);
  assert.match(
    articleFor(two, {name: 'Bathurst 1000', slug: 'bathurst-1000', dateStart: '2099-10-16', dateEnd: '2099-10-18'}).title.rendered,
    /Bathurst/
  );
});

test('an unrelated special event article is never used even when it is the only one of the race week', async () => {
  const {articleFor} = await import('../server/iracing-import.ts');
  const posts = [
    {
      date: '2099-10-12T09:00:00',
      title: {rendered: 'THIS WEEK: iRacing Brickyard Sprint presented by Someone | Special Event'},
      content: {rendered: ''}
    }
  ];
  const special = {name: '8 Hours of Indianapolis', slug: 'indy-8hr', dateStart: '2099-10-16', dateEnd: '2099-10-18'};
  assert.equal(articleFor(posts, special), null);
  assert.equal(
    articleFor([...posts, {...posts[0], title: {rendered: 'THIS WEEK: Other Race | Special Event'}}], special),
    null,
    'two articles: no guess'
  );
  assert.equal(articleFor([{...posts[0], date: '2099-10-08T09:00:00'}], special), null, 'last week article is not taken');
});

test('a lap race whose schedule only gives a session placeholder has no verified duration', () => {
  const HALF_HOURS = Array.from({length: 48}, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
  const plans = planIracingEvents(
    {
      championships: [
        {
          name: '2026 Bathurst 1000 AU Presented by Next Level Racing',
          category: 'SPORTS CAR',
          typical_session_duration_minutes: 15,
          session_times_by_day: Object.fromEntries(Array.from({length: 7}, (_, day) => [String(day), HALF_HOURS])),
          weeks: [
            {week_number: 1, track_name: 'Mount Panorama Circuit', date_start: '2099-10-03', date_end: '2099-10-09', duration_minutes: null}
          ]
        }
      ],
      special_events: [
        {
          slug: 'bathurst-1000',
          name: 'Bathurst 1000',
          date_start: '2099-10-02',
          date_end: '2099-10-04',
          track_name: 'Mount Panorama Circuit',
          car_class: 'Supercars'
        }
      ]
    },
    NOW
  );
  const bathurst = plans.filter(plan => plan.externalId.startsWith('special:bathurst-1000'));
  assert.equal(bathurst.length, 1, 'one race, not one per schedule entry');
  assert.equal(bathurst[0].input.durationMinutes, null);
});

test('a special event listed as a series with real-looking times still gives one race', () => {
  const plans = planIracingEvents(
    {
      championships: [
        {
          name: '2099 Bathurst 1000 AU',
          category: 'SPORTS CAR',
          typical_session_duration_minutes: 400,
          session_times_by_day: {'5': ['03:00', '12:00']},
          weeks: [
            {week_number: 1, track_name: 'Mount Panorama Circuit', date_start: '2099-10-03', date_end: '2099-10-09', duration_minutes: 400}
          ]
        }
      ],
      special_events: [
        {
          slug: 'bathurst-1000',
          name: 'Bathurst 1000',
          date_start: '2099-10-02',
          date_end: '2099-10-04',
          track_name: 'Mount Panorama Circuit',
          car_class: 'Supercars'
        }
      ]
    },
    NOW
  );
  assert.deepEqual(
    plans.filter(plan => /bathurst/.test(plan.externalId)).map(plan => plan.externalId),
    ['special:bathurst-1000:2099-10-02']
  );
  assert.equal(plans.find(plan => /bathurst/.test(plan.externalId)).input.durationMinutes, 400);
});

test('an event name made of generic words is found by its whole name', async () => {
  const {articleFor} = await import('../server/iracing-import.ts');
  const posts = [
    {date: '2099-11-23T09:00:00', title: {rendered: 'THIS WEEK: iRacing Creventic Endurance Series at Spa'}, content: {rendered: ''}},
    {
      date: '2099-11-23T10:00:00',
      title: {rendered: 'THIS WEEK: iRacing 992 Endurance Cup presented by Porsche | Special Event'},
      content: {rendered: ''}
    }
  ];
  assert.match(
    articleFor(posts, {name: '992 Endurance Cup', dateStart: '2099-11-27', dateEnd: '2099-11-29'}).title.rendered,
    /992 Endurance Cup/
  );
  assert.equal(articleFor(posts.slice(0, 1), {name: '992 Endurance Cup', dateStart: '2099-11-27', dateEnd: '2099-11-29'}), null);
});

test('a regular series is never taken for a special event with a similar name', () => {
  const plans = planIracingEvents(
    {
      championships: [
        {
          name: 'Production Endurance Challenge',
          category: 'SPORTS CAR',
          typical_session_duration_minutes: 120,
          session_times_by_day: {'4': ['19:00'], '5': ['07:00']},
          weeks: [
            {
              week_number: 1,
              track_name: 'Snetterton Circuit - 300',
              date_start: '2099-10-02',
              date_end: '2099-10-08',
              duration_minutes: 120
            },
            {
              week_number: 2,
              track_name: 'Silverstone Circuit - International',
              date_start: '2099-10-09',
              date_end: '2099-10-15',
              duration_minutes: 120
            }
          ]
        }
      ],
      special_events: [
        {
          slug: 'pcc-vir',
          name: 'THE Production Car Challenge @ViR',
          date_start: '2099-10-02',
          date_end: '2099-10-03',
          track_name: 'ViR Grand Course',
          car_class: 'Production Car Challenge Cars'
        }
      ]
    },
    NOW
  );
  assert.equal(plans.filter(plan => plan.externalId.startsWith('series:production-endurance-challenge')).length, 2);
  assert.equal(plans.filter(plan => plan.externalId.startsWith('special:pcc-vir')).length, 1);
});

test('Gilles-Villeneuve accepts the hyphenated name and track data wins over the event name', () => {
  assert.equal(circuitFor('Circuit Gilles-Villeneuve'), 'iracing-montreal');
  assert.equal(circuitFor('Circuit Gilles Villeneuve'), 'iracing-montreal');
  assert.equal(circuitFor('Circuit Gilles-Villeneuve', 'Road America special'), 'iracing-montreal');
  assert.equal(circuitFor(null, 'Circuit de Spa-Francorchamps', 'Road America special'), 'iracing-spa');
});

test('solo endurance series keep the four starts together, with their own categories', () => {
  const series = {
    category: 'SPORTS CAR',
    typical_session_duration_minutes: 120,
    session_times_by_day: {'5': ['04:00', '15:00'], '6': ['00:00', '20:00']},
    weeks: [{date_start: '2099-10-17', date_end: '2099-10-23', track_name: 'Summit Point Raceway', duration_minutes: 120}]
  };
  const plans = planIracingEvents(
    {
      championships: [
        {...series, name: 'IMSA Michelin Pilot Challenge'},
        {...series, name: 'IMSA Sportscar Endurance Challenge'}
      ]
    },
    NOW
  ).filter(plan => plan.input.format === 'solo');
  assert.equal(plans.length, 2);
  for (const plan of plans) {
    assert.ok(plan.externalId.startsWith('solo-series:'));
    assert.equal(plan.input.departures.length, 4);
    assert.equal(plan.input.rounds.length, 1);
    assert.equal(plan.input.sim, 'iracing');
    assert.ok(validateEvent(plan.input, null, {officialImport: true}));
    assert.throws(() => validateEvent(plan.input), /seul départ/, 'community solo events retain the one-start rule');
  }
  assert.deepEqual(plans[0].input.rounds[0].categories, ['GT4', 'TCR']);
  assert.deepEqual(plans[1].input.rounds[0].categories, ['LMP3 P320', 'GT4']);
});

test('invalid source clock values are ignored and duplicate slots do not drop a race', () => {
  const starts = weekStarts({date_start: '2099-10-17', date_end: '2099-10-17'}, {'5': ['04:00', '04:00', '24:00', '12:99', 'oops']});
  assert.deepEqual(starts, [Date.parse('2099-10-17T04:00:00Z')]);
});

test('Creventic classes retain the verified catalogue', () => {
  assert.deepEqual(categoriesFor('Creventic Endurance Series'), ['GT3', 'Porsche Cup', 'GT4']);
});

test('solo import requires a verified endurance series and at least 90 minutes of racing', () => {
  const base = {
    name: 'IMSA Michelin Pilot Challenge',
    category: 'SPORTS CAR',
    session_times_by_day: {'5': ['04:00']},
    weeks: [{date_start: '2099-10-17', date_end: '2099-10-23', track_name: 'Spa'}]
  };
  const solo = series => planIracingEvents({championships: [series]}, NOW).filter(plan => plan.input.format === 'solo');
  for (const minutes of [30, 60, 89]) assert.equal(solo({...base, typical_session_duration_minutes: minutes}).length, 0);
  for (const minutes of [90, 120]) assert.equal(solo({...base, typical_session_duration_minutes: minutes}).length, 1);
  assert.equal(solo({...base, name: 'GT Sprint Championship', typical_session_duration_minutes: 180}).length, 0);
  assert.equal(
    solo({...base, typical_session_duration_minutes: 120, weeks: [{...base.weeks[0], duration_minutes: 60}]}).length,
    0,
    'race duration wins over the typical session length'
  );
});

test('source reconciliation keeps unchanged departure IDs and historical departures', async () => {
  const {reconcileStarts} = await import('../server/iracing-sync.ts');
  const old = [
    {id: 'past', startsAt: 10},
    {id: 'same', startsAt: 30},
    {id: 'removed', startsAt: 40}
  ];
  const incoming = [{startsAt: 30}, {startsAt: 50}];
  const result = reconcileStarts(old, incoming, 20);
  assert.deepEqual(
    result.map(d => d.startsAt),
    [10, 30, 50]
  );
  assert.equal(result[0].id, 'past');
  assert.equal(result[1].id, 'same');
  assert.notEqual(result[2].id, 'removed');
});
test('invalid times in an official article are ignored', async () => {
  const {specialStarts} = await import('../server/iracing-import.ts');
  assert.deepEqual(specialStarts('Timeslot #1: Saturday at 25:00 GMT Timeslot #2: Saturday at 12:99 GMT', '2099-10-16', '2099-10-18'), []);
});

test('verified official supplements fill omissions but respect a live report or cancellation', async () => {
  const {supplementSpecialEvents} = await import('../server/iracing-import.ts');
  const supplemented = supplementSpecialEvents([], '2026S4');
  assert.equal(supplemented.length, 2);
  assert.equal(supplemented.find(item => item.slug === '992-endurance-cup').duration_minutes, 720);
  const listed = {
    slug: '992-endurance-cup',
    name: '992 Endurance Cup',
    date_start: '2026-12-04',
    date_end: '2026-12-06',
    status: 'postponed',
    duration_minutes: 600
  };
  const result = supplementSpecialEvents([listed], '2026S4');
  assert.equal(result.filter(item => item.slug === listed.slug).length, 1);
  assert.deepEqual(
    result.find(item => item.slug === listed.slug),
    listed
  );
  assert.deepEqual(supplementSpecialEvents([], '2027S4'), []);
  const pcc = supplementSpecialEvents(
    [{slug: 'pcc-vir', name: 'THE Production Car Challenge @ViR', date_start: '2026-12-18', date_end: '2026-12-19'}],
    '2026S4'
  );
  assert.equal(pcc.find(item => item.slug === 'pcc-vir').duration_minutes, 240);
  // The next season's file lists the event too (13th week): it keeps the verified duration, without adding the others.
  const next = supplementSpecialEvents(
    [{slug: 'pcc-vir', name: 'THE Production Car Challenge @ViR', date_start: '2026-12-18', date_end: '2026-12-19'}],
    '2027S1'
  );
  assert.deepEqual(
    next.map(item => [item.slug, item.duration_minutes]),
    [['pcc-vir', 240]]
  );
});

test('an official sports-car endurance missing from the feed is flagged for review, not blindly created', async () => {
  const {unmatchedOfficialSpecials} = await import('../server/iracing-import.ts');
  const post = {
    id: 123,
    date: '2026-11-23T09:00:00',
    title: {rendered: 'THIS WEEK: iRacing 992 Endurance Cup | Special Event'},
    link: 'https://www.iracing.com/this-week-iracing-creventic-992-endurance-cup-special-event/',
    content: {
      rendered:
        '<p>12 hours of team racing</p><h3>TRACK: CIRCUIT DE SPA-FRANCORCHAMPS</h3><h3>CAR COMPETING:</h3><p>Porsche 911 Cup (992.2)</p><p>Timeslot #1: Friday at 22:00 GMT</p><p>Timeslot #2: Saturday at 07:00 GMT</p>'
    }
  };
  const unrelated = {
    ...post,
    id: 124,
    title: {rendered: 'THIS WEEK: Winter Derby | Special Event'},
    content: {rendered: '<p>Stock car racing</p><p>Timeslot #1: Saturday at 07:00 GMT</p>'}
  };
  const at = Date.parse('2026-11-26T12:00:00Z');
  const findings = unmatchedOfficialSpecials([post, unrelated], [], at);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].externalId, 'official-article:123');
  assert.equal(findings[0].value.durationMinutes, 720);
  assert.deepEqual(findings[0].value.starts, ['2026-11-27T22:00:00.000Z', '2026-11-28T07:00:00.000Z']);
  assert.deepEqual(
    unmatchedOfficialSpecials(
      [post],
      [{special: {name: '992 Endurance Cup', slug: '992-endurance-cup', dateStart: '2026-11-27', dateEnd: '2026-11-29'}}],
      at
    ),
    []
  );
  assert.deepEqual(unmatchedOfficialSpecials([post], [], Date.parse('2026-12-01T12:00:00Z')), []);
});

test('the « Timeslot #N – Friday 22:00 GMT » wording of the PCC @ViR article gives its five starts', async () => {
  const {specialStarts} = await import('../server/iracing-import.ts');
  const text =
    '<p>Timeslot #1 &#8211; Friday 22:00 GMT (5:00 PM ET)<br>Timeslot #2 &#8211; Saturday 07:00 GMT (2:00 AM ET)<br>' +
    'Timeslot #3 &#8211; Saturday 12:00 GMT (7:00 AM ET)<br>Timeslot #4 &#8211; Saturday 16:00 GMT (11:00 AM ET)<br>' +
    'Timeslot #5 &#8211; Sunday 00:00 GMT (7:00 PM ET Saturday)</p>';
  assert.deepEqual(
    specialStarts(text, '2026-12-18', '2026-12-19').map(t => new Date(t).toISOString()),
    [
      '2026-12-18T22:00:00.000Z',
      '2026-12-19T07:00:00.000Z',
      '2026-12-19T12:00:00.000Z',
      '2026-12-19T16:00:00.000Z',
      '2026-12-20T00:00:00.000Z'
    ]
  );
});
