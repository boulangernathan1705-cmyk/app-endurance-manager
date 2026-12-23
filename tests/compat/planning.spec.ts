import {test, expect} from '@playwright/test';
import {add, openPlanning, clock} from './planning-mock.ts';

// « Course officielle »: straight to the LMU programme on a day without endurance.
const official = (page, date) => add(page, date, '[data-plan-kind="races-lmu"]');
const weekly = {
  weeks: [{weekStart: '2030-11-05', daily: {silver: {races: [{name: 'Garage 56 Sprint', circuit: 'spa', categories: ['GT3']}]}}}],
  season: {}
};
for (const width of [1440, 390])
  test(`the planning is prepared, then published at the chosen time at ${width}px`, async ({page}) => {
    test.setTimeout(60000);
    await page.setViewportSize({width, height: 1000});
    const store = await openPlanning(page, {
      weekly,
      models: [
        {
          type: 'SAFE',
          sim: 'lmu',
          name: 'SAFE LMU',
          access: 'safe',
          time: '21:00',
          rounds: [{circuit: 'spa', durationMinutes: 40, qualifying: 10, categories: ['GT3']}],
          details: {type: 'SAFE', streamTime: '20:00', streamEnd: '23:30'}
        }
      ]
    });
    // The exact month: from the 1st to the last day, nothing to add on a past day.
    await expect(page.locator('.plan-page .week-day')).toHaveCount(30);
    await expect(page.locator('[data-plan-new="2030-11-03"]')).toHaveCount(0);
    await expect(page.locator('.plan-bar')).toHaveCount(0);

    // One question, by names only, then one page filled like the last SAFE.
    await page.locator('[data-plan-new="2030-11-06"]').click();
    await expect(page.locator('.plan-type')).toHaveText([
      'OPEN',
      'SAFE',
      'BOULOULES',
      'TONDEUZ TRAINING',
      'Endurance LMU',
      'Endurance iRacing'
    ]);
    await expect(page.locator('.plan-types img')).toHaveCount(0);
    await page.locator('[data-type="SAFE"]').click();
    const form = page.locator('form.plan-event');
    await expect(form.locator('.plan-same')).toHaveText('Déjà rempli comme ton dernier SAFE LMU');
    await expect(form.locator('[data-plan-fold="round"] summary')).toContainText('Course 40 min · qualifs 10 min');
    await expect(form.locator('[data-plan-fold="stream"] summary')).toContainText('20h–23h30');
    await expect(form.locator('[data-plan-preview] .week-block')).toContainText('SAFE LMU');
    // It may wait without its circuit.
    await form.locator('[type="submit"]').click();
    const cards = page.locator('.plan-draft');
    await expect(cards).toHaveCount(1);
    await expect(cards.locator('.plan-tag b')).toHaveText('Circuit à choisir');
    expect(store.saved.event).toMatchObject({access: 'safe', departures: [{date: '2030-11-06', time: '21:00'}], details: {type: 'SAFE'}});

    // A Daily raced with the community becomes its card.
    await official(page, '2030-11-07');
    const solo = page.locator('form[data-kind="plan-solo"]');
    await solo.locator('label:has([value="silver"])').click();
    await expect(solo.locator('[name="soloRace"]')).toHaveCount(2);
    await solo.locator('[type="submit"]').click();
    await expect(cards).toHaveCount(2);
    await expect(page.locator('.solo-card.is-joined')).toContainText('Garage 56 Sprint');
    expect(store.saved.event.details.join).toMatchObject({kind: 'daily', rank: 'silver', circuitId: 'spa'});

    // Published later: the incomplete event stays behind.
    await expect(page.locator('.plan-bar')).toContainText('2 events pas publiés');
    await page.locator('[data-plan-publish]').click();
    const publish = page.locator('form[data-kind="plan-publish"]');
    await expect(publish.locator('.plan-tick').first()).toContainText('Circuit à choisir');
    await expect(publish.locator('[name="planEvent"]:checked')).toHaveCount(1);
    await expect(publish.locator('[data-plan-send]')).toHaveText('Publier 1 event');
    await publish.locator('label:has([value="later"])').click();
    // Never after the first start of what is chosen.
    await expect(publish.locator('[name="planDate"]')).toHaveValue('2030-11-05');
    await publish.locator('[name="planDate"]').fill('2030-11-10');
    await publish.locator('[type="submit"]').click();
    await expect(publish.locator('[data-plan-error]')).toContainText('Commence avant la publication');
    await publish.locator('[name="planDate"]').fill('2030-11-05');
    await publish.locator('[type="submit"]').click();
    await expect(page.locator('.plan-bar')).toContainText('1 event en ligne mardi 5 à 18h');
    await expect(cards.last().locator('.plan-tag b')).toHaveText('Mardi 5 · 18h');
    expect(store.drafts.find(draft => draft.publishAt).publishAt).toBe(Date.parse('2030-11-05T17:00:00Z'));

    // Completed, then everything goes online now.
    await cards.first().locator('[data-plan-edit]').click();
    await form.locator('[name="roundCircuit"]').selectOption('monza');
    await form.locator('[type="submit"]').click();
    await expect(cards.first().locator('.plan-tag b')).toHaveText('Prêt');
    await page.locator('[data-plan-publish]').click();
    await publish.locator('.plan-week-tick').click();
    await expect(publish.locator('[data-plan-send]')).toHaveText('Publier 2 events');
    await publish.locator('label:has([value="now"])').click();
    await publish.locator('[type="submit"]').click();
    await expect(page.locator('.creation-success')).toHaveText('2 events en ligne.');
    await expect(cards).toHaveCount(0);
    expect(store.published).toHaveLength(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    expect(store.errors).toEqual([]);
  });
test('a championship is offered only on the days it races, and a prepared event can be taken out', async ({page}) => {
  // Thursdays at 18:00 UTC only.
  const golden = {
    name: 'Golden Hour',
    durationMinutes: 50,
    requirement: 'Gold',
    categories: ['GT3'],
    opensMinutes: 840,
    scheduleRules: [{days: [4], times: [{h: 18, min: 0}]}],
    rounds: [{weekNumber: 2, weekStart: '2030-11-05', circuit: 'monza'}]
  };
  const store = await openPlanning(page, {weekly: {weeks: [], season: {soloChampionships: [golden]}}});
  await official(page, '2030-11-07');
  await expect(page.locator('[value^="championship"]')).toHaveCount(1);
  await expect(page.locator('form[data-kind="plan-solo"]')).toContainText('Golden Hour');
  // Its only start that day is taken: the stream follows it.
  const solo = page.locator('form[data-kind="plan-solo"]');
  await solo.locator('label:has([value^="championship"])').click();
  await expect(solo.locator('[name="soloStart"]')).toBeChecked();
  await expect(solo.locator('[name="streamStart"]')).toHaveValue('18:30');
  await page.locator('[data-action="close-form"]').click();
  await official(page, '2030-11-06');
  await expect(page.locator('form[data-kind="plan-solo"] [name="streamStart"]')).toHaveCount(1);
  await expect(page.locator('[value^="championship"]')).toHaveCount(0);
  // Nothing chosen: said under the title.
  await page.locator('form[data-kind="plan-solo"] [type="submit"]').click();
  await expect(page.locator('[data-plan-error]')).toHaveText('Choisis une course.');
  await page.locator('[data-action="close-form"]').click();
  await add(page, '2030-11-08', '[data-plan-kind="stream"]');
  await page.locator('[name="eventName"]').fill('Téléthon');
  await page.locator('form.plan-event [type="submit"]').click();
  await expect(page.locator('.plan-draft')).toContainText('Téléthon');
  await page.locator('[data-plan-edit]').click();
  await page.locator('[data-plan-remove]').click();
  await expect(page.locator('.plan-draft')).toHaveCount(0);
  expect(store.errors).toEqual([]);
});
test('a championship asks which start; the card is red as every LMU race and says the SR', async ({page}) => {
  const golden = {
    name: 'Golden Hour',
    durationMinutes: 50,
    requirement: 'Gold',
    categories: ['GT3'],
    opensMinutes: 840,
    scheduleRules: [
      {
        days: [4],
        times: [
          {h: 16, min: 0},
          {h: 19, min: 0}
        ]
      }
    ],
    rounds: [{weekNumber: 2, weekStart: '2030-11-05', circuit: 'monza'}]
  };
  const store = await openPlanning(page, {weekly: {weeks: [], season: {soloChampionships: [golden]}}});
  await official(page, '2030-11-07');
  const solo = page.locator('form[data-kind="plan-solo"]');
  await solo.locator('label:has([value^="championship"])').click();
  await expect(solo.locator('[name="soloStart"]')).toHaveCount(2);
  await solo.locator('[type="submit"]').click();
  await expect(solo.locator('[data-plan-error]')).toHaveText('Choisis ton départ officiel.');
  await solo.locator('label:has([value="20:00"])').click();
  await expect(solo.locator('[data-plan-error]')).toBeHidden();
  await expect(solo.locator('[data-plan-preview]')).toContainText('20h');
  await solo.locator('[type="submit"]').click();
  const card = page.locator('.plan-draft .solo-card.is-joined');
  await expect(card.locator('.solo-card-sr')).toHaveText('SR Or');
  expect(store.saved.event).toMatchObject({
    details: {isRace: true, raceTime: '20:00', streamTime: '19:30', streamEnd: '21:00', join: {kind: 'championship'}},
    departures: [{time: '19:30'}]
  });
  const [border, lmu] = await card.evaluate((node: any) => {
    const probe: any = document.createElement('i');
    probe.style.color = 'var(--em-kind-lmu)';
    node.append(probe);
    const colors = [getComputedStyle(node).borderLeftColor, getComputedStyle(probe).color];
    probe.remove();
    return colors;
  });
  expect(border).toBe(lmu);
  // Changed later: the start is still there.
  await page.locator('[data-plan-edit]').click();
  await expect(solo.locator('[name="soloStart"][value="20:00"]')).toBeChecked();
  expect(store.errors).toEqual([]);
});
test('a race of the day is found by its simulator; its start opens the entry with the stream ticked', async ({page}) => {
  const race = (key, name, times, extra = {}) => ({
    id: `${key}1111111-1111-4111-8111-111111111111`,
    name,
    format: 'endurance',
    eventType: 'lmu',
    official: true,
    circuit: 'spa',
    durationHours: 6,
    durationMinutes: 360,
    categories: ['GT3'],
    version: 1,
    rounds: [],
    details: {},
    ...extra,
    departures: times.map((time, index) => ({
      id: `${key}2222222-2222-4222-8222-22222222222${index}`,
      date: '2030-11-09',
      time,
      startsAt: Date.parse(`2030-11-09T${time}:00+01:00`),
      availability: [],
      crews: []
    }))
  });
  const store = await openPlanning(page, {
      session: {lmuWeeklySolo: false},
      events: [
        race(1, 'Championnat WEC', ['09:00']),
        race(2, '6h de Spa', ['15:00', '21:00'], {eventType: 'special'}),
        race(3, 'Notre endurance', ['20:00'], {official: false, eventType: 'private'}),
        race(4, 'Global Endurance Tour', ['19:00'], {circuit: 'iracing-spa'})
      ]
    }),
    sheet = page.locator('.plan-sheet');
  // Another day: nothing to take part in but the LMU solo programme, there without its module (the pilots' tab); creating never lists the races that exist.
  await page.locator('[data-plan-new="2030-11-08"]').click();
  await expect(sheet.locator('[data-plan-kind="races-iracing"]')).toHaveCount(0);
  await expect(sheet.locator('[data-plan-kind="races-lmu"]')).toHaveText(/^LMUDaily, Hebdo, championnats/);
  await page.locator('[data-action="close-form"]').click();
  await page.locator('[data-plan-new="2030-11-09"]').click();
  await expect(sheet.locator('[data-plan-kind="races-lmu"]')).toContainText('3 endurances · Daily, Hebdo, championnats');
  await sheet.locator('[data-plan-kind="races-iracing"]').click();
  await expect(sheet.locator('.plan-race')).toHaveCount(1);
  await expect(sheet.locator('.plan-race')).toContainText('Global Endurance Tour');
  await expect(sheet.locator('[data-plan-kind="lmu-solo"]')).toHaveCount(0);
  await sheet.locator('[data-plan-new]').click();
  await sheet.locator('[data-plan-kind="races-lmu"]').click();
  // Each race once, the community's first, then the special ones, then the championships.
  await expect(sheet.locator('.plan-race .week-block-name')).toHaveText(['Notre endurance', '6h de Spa', 'Championnat WEC']);
  await expect(sheet.locator('[data-plan-kind="lmu-solo"]')).toHaveCount(1);
  await sheet.getByRole('button', {name: '6h de Spa, départ 21h'}).click();
  await expect(page.locator('.fold-registration')).toBeVisible();
  await expect(page.locator('[name="registrationStream"]')).toBeChecked();
  await expect(page.locator('[name="registrationStreamStart"]')).toHaveValue('21:00');
  expect(store.errors).toEqual([]);
});
test('the streamer enters a race over the planning, sees its card, and comes back to that day', async ({page}) => {
  // 12 h from 20h: the stream ends at 8h30 the next morning.
  const race = {
    id: '11111111-1111-4111-8111-111111111111',
    name: '12h de Spa',
    format: 'endurance',
    eventType: 'special',
    official: true,
    circuit: 'spa',
    durationHours: 12,
    durationMinutes: 720,
    categories: ['LMGT3', 'HYPERCAR'],
    version: 1,
    rounds: [],
    details: {},
    departures: [
      {
        id: '22222222-2222-4222-8222-222222222222',
        date: '2030-12-28',
        time: '20:00',
        startsAt: Date.parse('2030-12-28T20:00:00+01:00'),
        availability: [],
        crews: []
      }
    ]
  };
  const store: any = await openPlanning(page, {events: [race]}),
    sheet = page.locator('.fold-registration'),
    card = sheet.locator('[data-plan-preview] .week-block'),
    next = sheet.locator('.registration-next');
  await page.route('**/api/races/*/entries', route => {
    const sent = (store.entry = route.request().postDataJSON().items[0]);
    race.departures[0].availability = [
      {
        ...sent,
        id: '33333333-3333-4333-8333-333333333333',
        mine: true,
        canEdit: true,
        version: 1,
        streamTime: sent.stream.start,
        streamEnd: sent.stream.end
      }
    ];
    return route.fulfill({json: {ok: true, ids: ['33333333-3333-4333-8333-333333333333']}});
  });
  const open = async () => {
    await page.locator('[data-plan-new="2030-12-28"]').click();
    await page.locator('[data-plan-kind="races-lmu"]').click();
    await page.locator('.plan-race [data-plan-stream]').click();
  };
  await page.locator('[data-action="plan-month"][data-by="1"]').click();
  await open();
  // Over the planning, never the race's page; closed, the planning is there, on the same month.
  await expect(card).toContainText('12h de Spa');
  await expect(card).toContainText('20h – 8h30');
  await expect(page.locator('.plan-page')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('.week-day[data-date="2030-12-28"]')).toBeInViewport();
  await expect(page.locator('[data-plan-new="2030-12-28"]')).toBeFocused();
  await open();
  await sheet.locator('[data-action="category"][data-value="LMGT3"]').click();
  await next.click();
  await expect(sheet.locator('.registration-step-label')).toHaveText('Étape 2 sur 3 · Stream et présence');
  // The card follows the stream; what is wrong is said under the title.
  const end = clock(sheet, 'registrationStreamEnd');
  await end.set('20:00');
  await next.click();
  await expect(sheet.locator('.registration-step-error')).toHaveText('La fin du stream doit être après son début.');
  await end.set('23:30');
  await expect(card).toContainText('20h – 23h30');
  await next.click();
  await expect(card).toContainText('20h – 23h30');
  await expect(sheet.locator('.registration-summary')).toContainText('20h–23h30');
  await next.click();
  // Back on that day, with what was done and the stream on the card.
  const day = page.locator('.week-day[data-date="2030-12-28"]');
  await expect(day.locator('.creation-success')).toHaveText('Inscription enregistrée.');
  await expect(day).toContainText('20h – 23h30');
  await expect(day).toBeInViewport();
  await expect(page).toHaveURL(/#planning$/);
  expect(store.entry).toMatchObject({category: 'LMGT3', status: 'whole', stream: {start: '20:00', end: '23:30'}});
  expect(store.errors).toEqual([]);
});
test('the other simulator arrives late: its races join the open window', async ({page}) => {
  let release;
  const late = new Promise(resolve => {
    release = resolve;
  });
  const race = {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Global Endurance Tour',
    format: 'endurance',
    eventType: 'lmu',
    official: true,
    circuit: 'iracing-spa',
    durationHours: 4,
    durationMinutes: 240,
    categories: ['GT3'],
    version: 1,
    rounds: [],
    details: {},
    departures: [
      {
        id: '22222222-2222-4222-8222-222222222222',
        date: '2030-11-09',
        time: '19:00',
        startsAt: Date.parse('2030-11-09T18:00:00Z'),
        availability: [],
        crews: []
      }
    ]
  };
  await page.addInitScript(() => {
    const send = window.fetch;
    window.fetch = (url, options) =>
      send(String(url).includes('game=iracing') ? String(url).replace('/api/races', '/late/races') : url, options);
  });
  await page.route('**/late/races**', async route => {
    await late;
    return route.fulfill({json: {events: [race]}});
  });
  const store = await openPlanning(page);
  await page.locator('[data-plan-new="2030-11-09"]').click();
  await expect(page.locator('[data-plan-kind="races-lmu"]')).toBeVisible();
  await expect(page.locator('[data-plan-kind="races-iracing"]')).toHaveCount(0);
  release();
  await expect(page.locator('[data-plan-kind="races-iracing"]')).toContainText('1 endurance');
  expect(store.errors).toEqual([]);
});
test('the endurance and AC Rally forms show their card as they are filled', async ({page}) => {
  const store = await openPlanning(page),
    card = page.locator('[data-plan-preview] .week-block');
  await add(page, '2030-11-09', '[data-plan-kind="lmu"]');
  await page.locator('[name="eventName"]').fill('6h de Monza');
  await page.locator('[name="eventCircuit"]').selectOption('monza');
  await expect(card).toContainText('6h de Monza');
  await expect(card.locator('.week-block-circuit')).toContainText('Monza');
  await page.locator('[data-action="event-step"][data-step="next"]').click();
  await page.locator('label:has([name="eventCategory"][value="GT3"])').click();
  await expect(card.locator('.calendar-card-categories')).toHaveAttribute('title', 'GT3');
  await page.locator('[data-action="close-form"]').click();
  await add(page, '2030-11-09', '[data-type="OPEN"]');
  await page.locator('label:has([value="acrally"])').click();
  await expect(page.locator('[data-kind="rally-event"]')).toBeVisible();
  for (const line of ['more', 'start']) await page.locator(`[data-plan-fold="${line}"] > summary`).click();
  await page.locator('[name="eventName"]').fill('Soirée Monte-Carlo');
  await page.locator('[name="timeHour"]').selectOption('20');
  await expect(card).toContainText('Soirée Monte-Carlo');
  await expect(card).toContainText('20h');
  expect(store.errors).toEqual([]);
});
test("a Gridfest asks for its streamers; a stream starts like one's own only; the page follows the others", async ({page}) => {
  const store = await openPlanning(page, {session: {eventTypes: ['OPEN', 'Gridfest'], grindfest: true}});
  await add(page, '2030-11-07', '[data-type="Gridfest"]');
  const form = page.locator('form.plan-event');
  await form.locator('[data-plan-fold="more"] summary').click();
  await expect(form.locator('[name="streamerName"]')).toHaveCount(2);
  await expect(form.locator('[name="streamerName"]').first()).toBeEditable();
  await form.locator('[data-plan-fold="more"] summary').click();
  await form.locator('[type="submit"]').click();
  await expect(form.locator('[data-plan-error]')).toHaveText('À corriger : Streamer.');
  for (const [index, name] of ['Max', 'Leo'].entries()) await form.locator('[name="streamerName"]').nth(index).fill(name);
  await form.locator('[type="submit"]').click();
  await expect(page.locator('.plan-draft')).toHaveCount(1);
  expect(store.saved.event.details.streamers.map(streamer => streamer.name)).toEqual(['Max', 'Leo']);

  // Another admin's stream shows by itself, and is not the model of the next one.
  const other = {
    name: 'Stream de Leo',
    format: 'solo',
    sim: 'stream',
    categories: [],
    rounds: [{circuit: 'Discussion', durationMinutes: 120}],
    details: {type: '', streamTime: '20:00', streamEnd: '22:00', streamerName: 'Leo'},
    departures: [{id: 'leo', date: '2030-11-08', time: '20:00', startsAt: Date.parse('2030-11-08T19:00:00Z')}]
  };
  store.drafts.push({
    id: 'draft-leo',
    version: 1,
    publishAt: null,
    official: false,
    mine: false,
    createdByMe: false,
    creator: 'Leo',
    streamer: {id: '222', name: 'Leo'},
    missing: '',
    event: other
  });
  expect(await page.evaluate(async () => (await import('/front/app/auto-refresh.mjs')).pilotIsBusy())).toBe(false);
  await page.evaluate(async () => (await import('/front/app/refresh.mjs')).refresh({background: true}));
  await expect(page.locator('.plan-draft')).toHaveCount(2);
  await add(page, '2030-11-09', '[data-plan-kind="stream"]');
  await expect(page.locator('form.plan-event [name="eventName"]')).not.toHaveValue('Stream de Leo');
  expect(await page.evaluate(async () => (await import('/front/app/auto-refresh.mjs')).pilotIsBusy())).toBe(true);
  expect(store.errors).toEqual([]);
});
test("the calendar's filters, that can all be off: a blank month that fills with what is prepared", async ({page}) => {
  const day = (date, time) => [
    {id: `${date}-start`, date, time, startsAt: Date.parse(`${date}T${time}:00+01:00`), availability: [], crews: []}
  ];
  const race = {
    name: 'ELMS Spa',
    format: 'endurance',
    eventType: 'lmu',
    official: true,
    circuit: 'spa',
    durationMinutes: 240,
    categories: ['GT3'],
    version: 1,
    rounds: [],
    details: {}
  };
  const streamed = day('2030-11-10', '15:00').map(start => ({
    ...start,
    availability: [{id: 'reg', name: 'Leo', status: 'whole', streamTime: '15:00', streamEnd: '19:00'}]
  }));
  const store = await openPlanning(page, {
    events: [
      {...race, id: '11111111-1111-4111-8111-111111111111', departures: day('2030-11-09', '15:00')},
      {...race, id: '22222222-2222-4222-8222-222222222222', name: 'Spa en stream', departures: streamed},
      {
        ...race,
        id: '33333333-3333-4333-8333-333333333333',
        name: 'OPEN LMU',
        format: 'solo',
        sim: 'lmu',
        access: 'open',
        official: false,
        eventType: 'private',
        rounds: [{circuit: 'spa', durationMinutes: 60, categories: ['GT3']}],
        details: {type: 'OPEN'},
        departures: day('2030-11-16', '21:00')
      }
    ]
  });
  const filter = key => page.locator(`[data-action="plan-filter"][data-filter="${key}"]`),
    names = page.locator('.plan-page .week-block-name'),
    cards = page.locator('.plan-draft');
  await expect(page.locator('[data-action="plan-filter"]')).toHaveText([
    'Tout',
    'Mes courses',
    'Endurance LMU',
    'Endurance iRacing',
    'Events TDZ',
    'Streams'
  ]);
  // At first: the community's events and streams, not every race of the games.
  await expect(names).toHaveText(['Spa en stream', 'OPEN LMU']);
  await filter('lmu').click();
  await expect(names).toHaveText(['ELMS Spa', 'Spa en stream', 'OPEN LMU']);
  for (const key of ['lmu', 'event', 'stream']) await filter(key).click();
  await expect(names).toHaveCount(0);
  await expect(page.locator('.plan-page .week-day')).toHaveCount(30);
  await filter('all').click();
  await expect(names).toHaveCount(3);
  await filter('all').click();
  // Kept from one visit to the next.
  await page.reload();
  await expect(filter('event')).toHaveAttribute('aria-pressed', 'false');
  await expect(names).toHaveCount(0);
  for (const [date, circuit] of [
    ['2030-11-06', 'spa'],
    ['2030-11-07', ''],
    ['2030-11-08', 'monza']
  ]) {
    await add(page, date, '[data-type="OPEN"]');
    await page.locator('[name="roundCircuit"]').selectOption(circuit);
    await page.locator('form.plan-event [type="submit"]').click();
  }
  await expect(cards).toHaveCount(3);
  await expect(names).toHaveCount(3);
  Object.assign(
    store.drafts.find(draft => draft.event.departures[0].date === '2030-11-08'),
    {mine: false, createdByMe: false, creator: 'Leo', streamer: {id: '222', name: 'Leo'}}
  );
  await page.evaluate(async () => (await import('/front/app/plan-page.mjs')).openPlanning());
  await expect(cards.last().locator('.plan-tag')).toContainText('Leo');
  await filter('mine').click();
  await expect(cards).toHaveCount(2);
  await filter('mine').click();
  // Taking away what Leo prepared is asked twice, on the button.
  await cards.last().locator('[data-plan-edit]').click();
  const remove = page.locator('[data-plan-remove]');
  await remove.click();
  await expect(remove).toHaveText('Retirer l’event de Leo ?');
  await expect(page.locator('form.plan-event')).toBeVisible();
  await remove.click();
  await expect(cards).toHaveCount(2);
  expect(store.errors).toEqual([]);
});
test("each streamer keeps his channel; another one's name, link and hours come with him", async ({page}) => {
  const leo = {
    id: '222222222222222222',
    name: 'Leo TV',
    streamUrl: 'https://www.twitch.tv/leotv',
    streamUrl2: '',
    logoUrl: '',
    streamTime: '19:00',
    streamEnd: '21:00',
    mine: false
  };
  const store = await openPlanning(page, {streamers: [leo]});
  await page.locator('[data-plan-channel]').click();
  const channel = page.locator('form[data-kind="plan-channel"]');
  await channel.locator('[name="streamerName"]').fill('Max TV');
  await channel.locator('[name="streamTime"]').fill('20:45');
  await channel.locator('[name="streamEnd"]').fill('23:15');
  await channel.locator('[type="submit"]').click();
  await expect(page.locator('.creation-success')).toHaveText('Ta chaîne est enregistrée.');
  expect(store.channel).toMatchObject({name: 'Max TV', streamTime: '20:45', streamEnd: '23:15'});
  await add(page, '2030-11-08', '[data-plan-kind="stream"]');
  const form = page.locator('form[data-kind="stream-event"]');
  await expect(form.locator('[name="streamerName"]')).toHaveValue('Max TV');
  await expect(form.locator('[name="streamTime"]')).toHaveValue('20:45');
  await form.locator('[data-plan-fold="stream"] > summary').click();
  await form.locator('[name="streamerId"]').selectOption(leo.id);
  await expect(form.locator('[name="streamerName"]')).toHaveValue('Leo TV');
  await expect(form.locator('[name="streamUrl"]')).toHaveValue(leo.streamUrl);
  await expect(form.locator('[name="streamTime"]')).toHaveValue('19:00');
  await form.locator('[name="eventName"]').fill('Soirée Leo');
  await form.locator('[type="submit"]').click();
  await expect(page.locator('.plan-tag')).toContainText('Leo TV');
  expect(store.saved).toMatchObject({streamerId: leo.id, event: {details: {streamerName: 'Leo TV'}}});
  // An OPEN he streams on his channel, not the community's.
  await add(page, '2030-11-09', '[data-type="OPEN"]');
  const event = page.locator('form.plan-event');
  await event.locator('[data-plan-fold="stream"] summary').click();
  await event.locator('[name="streamerId"]').selectOption(leo.id);
  await expect(event.locator('[data-plan-fold="stream"] summary')).toContainText('19h–21h');
  await event.locator('[type="submit"]').click();
  await expect(page.locator('.plan-draft')).toHaveCount(2);
  expect(store.saved.event.details).toMatchObject({streamUrl: leo.streamUrl, streamerName: 'Leo TV'});
  expect(store.errors).toEqual([]);
});
test('a race around midnight, then moved by the official programme', async ({page}) => {
  // Fridays at 23:15 UTC: 0h15 on Saturday in Paris.
  const golden = {
    name: 'Golden Hour',
    durationMinutes: 50,
    requirement: 'Gold',
    categories: ['GT3'],
    opensMinutes: 840,
    scheduleRules: [{days: [5], times: [{h: 23, min: 15}]}],
    rounds: [{weekNumber: 2, weekStart: '2030-11-05', circuit: 'monza'}]
  };
  const store = await openPlanning(page, {weekly: {weeks: [], season: {soloChampionships: [golden]}}});
  await official(page, '2030-11-09');
  const solo = page.locator('form[data-kind="plan-solo"]');
  await solo.locator('label:has([value^="championship"])').click();
  await expect(solo.locator('[name="streamStart"]')).toHaveValue('23:45');
  await solo.locator('[type="submit"]').click();
  // The stream starts the evening before.
  const card = page.locator('.week-day[data-date="2030-11-08"] .plan-draft');
  await expect(card).toContainText('Départ officiel');
  await expect(card.locator('.calendar-stream-line')).toContainText('23h45');
  expect(store.saved.event).toMatchObject({departures: [{date: '2030-11-08', time: '23:45'}], details: {raceTime: '00:15'}});
  await card.locator('[data-plan-edit]').click();
  await expect(solo.locator('[name="soloStart"][value="00:15"]')).toBeChecked();
  golden.scheduleRules[0].times[0].min = 45;
  await page.reload();
  await expect(card.locator('.plan-tag b')).toHaveText('Départ officiel changé : 0h45');
  expect(store.errors).toEqual([]);
});
test('a published event changes on the page that made it; another organiser first is said in the window', async ({page}) => {
  const id = '11111111-1111-4111-8111-111111111111';
  const published = {
    id,
    name: 'OPEN LMU',
    format: 'solo',
    sim: 'lmu',
    access: 'open',
    eventType: 'private',
    version: 3,
    createdByMe: true,
    capacity: 20,
    categories: ['GT3'],
    circuit: 'spa',
    durationMinutes: 60,
    rounds: [{circuit: 'spa', durationMinutes: 60, categories: ['GT3']}],
    details: {type: 'OPEN'},
    departures: [
      {
        id: '22222222-2222-4222-8222-222222222222',
        date: '2030-11-07',
        time: '21:00',
        startsAt: Date.parse('2030-11-07T20:00:00Z'),
        crews: [],
        availability: []
      }
    ]
  };
  const store: any = await openPlanning(page, {events: [published]});
  let saved = null;
  await page.route(`**/api/races/${id}`, route => {
    saved = route.request().postDataJSON();
    return route.fulfill({json: {id}});
  });
  await expect(page.locator('.plan-page .week-block-name')).toHaveText('OPEN LMU');
  await page.evaluate(async () => {
    const {state} = await import('/front/app/core.mjs');
    (await import('/front/app/event-form.mjs')).renderEventForm(state.events[0]);
  });
  const form = page.locator('form.plan-event');
  await expect(form.locator('[data-plan-remove]')).toHaveCount(0);
  // Its old limit stays until it is emptied; no other event has the field.
  await form.locator('[data-plan-fold="round"] summary').click();
  await expect(form.locator('[name="roundCapacity"]')).toHaveValue('20');
  await form.locator('[name="roundCircuit"]').selectOption('monza');
  await form.locator('[type="submit"]').click();
  await expect.poll(() => saved?.version).toBe(3);
  expect(saved.rounds[0]).toMatchObject({circuit: 'monza', capacity: 20});
  // Same start: those who entered stay on it.
  expect(saved.departures[0].id).toBe('22222222-2222-4222-8222-222222222222');

  await page.evaluate(async () => (await import('/front/app/plan-page.mjs')).openPlanning());
  await add(page, '2030-11-08', '[data-type="OPEN"]');
  await expect(form.locator('[name="roundCapacity"]')).toHaveCount(0);
  await form.locator('[name="roundCircuit"]').selectOption('spa');
  await form.locator('[type="submit"]').click();
  await expect(page.locator('.plan-draft')).toHaveCount(1);
  await add(page, '2030-11-09', '[data-type="OPEN"]');
  await form.locator('[name="roundCircuit"]').selectOption('spa');
  await form.locator('[type="submit"]').click();
  await expect(page.locator('.plan-draft')).toHaveCount(2);
  await page.locator('[data-plan-publish]').click();
  await page.locator('[name="planEvent"]').last().uncheck();
  store.conflict = true;
  store.drafts[0].version = 2;
  await page.locator('[data-plan-send]').click();
  await expect(page.locator('[data-plan-error]')).toContainText('Le planning a changé');
  // Read again, the choice kept.
  await expect(page.locator('[data-plan-send]')).toHaveText('Publier 1 event');
  await expect(page.locator('[name="planEvent"]').last()).not.toBeChecked();
  await page.locator('[data-plan-send]').click();
  await expect(page.locator('.creation-success')).toHaveText('1 event en ligne.');
  expect(store.sent).toMatchObject({events: [{version: 2}], at: 'now'});
  expect(store.errors).toEqual([]);
});
test('a window that opens never takes the focus back from a field already being filled', async ({page}) => {
  await openPlanning(page);
  await expect(page.locator('.plan-page')).toBeVisible();
  const focused = await page.evaluate(async () => {
    const {formSheet} = await import('/front/app/event-form-shell.mjs'),
      frame = () => new Promise(requestAnimationFrame),
      names = [];
    for (const typing of [true, false]) {
      const body = formSheet(null, 'Test', 'planning');
      body.innerHTML = '<input name="first">';
      if (typing) body.firstChild.focus();
      await frame();
      await frame();
      names.push(document.activeElement.name || document.activeElement.id);
    }
    return names;
  });
  expect(focused).toEqual(['first', 'form-sheet-title']);
});
test('opened from its tab, coming from another page, the planning answers at once', async ({page}) => {
  const store = await openPlanning(page, {path: '/lmu/'});
  // On a phone the tabs are at the bottom; those of the top are hidden once the bar is there.
  await page.locator(page.viewportSize().width <= 760 ? '[data-tab="nav-planning-button"]' : '[data-action="planning"]').click();
  await page.locator('[data-plan-new="2030-11-08"]').click();
  await expect(page.locator('.plan-sheet')).toBeVisible();
  expect(store.errors).toEqual([]);
});
test('a large screen shows the whole month at once', async ({page}) => {
  test.skip(page.viewportSize().width <= 760, 'computer only');
  await page.setViewportSize({width: 2560, height: 1240});
  await openPlanning(page);
  await expect(page.locator('.week-day[data-date="2030-11-05"]')).toBeInViewport({ratio: 1});
  await expect(page.locator('.week-day[data-date="2030-11-30"]')).toBeInViewport({ratio: 1});
});
test('pilots have neither the tab nor the page', async ({page}) => {
  await openPlanning(page, {session: {permissions: ['access', 'endurance', 'solo_open']}});
  await expect(page.locator('#app .page-head')).toBeVisible();
  await expect(page.locator('.nav-planning-button')).toHaveCount(0);
  await expect(page.locator('.plan-page')).toHaveCount(0);
});
