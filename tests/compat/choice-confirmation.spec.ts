import {test} from '@playwright/test';
import assert from 'node:assert/strict';

// All API calls are mocked: no real events or registrations are changed.
test('the rally form keeps the event type, and the community choice requires Continue', async ({page}) => {
  const errors = [];
  page.on('pageerror', (error: any) => errors.push(error.message));
  // Keep all three starts inside the currently visible week, regardless of the CI day.
  // A Sunday run otherwise places tomorrow in the next week and the fixture is invisible.
  const today = Date.parse('2026-12-16T10:00:00Z');
  await page.clock.setFixedTime(today);
  const firstStart = Date.parse('2026-12-17T20:00:00Z');
  const departure = {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    date: '2026-12-17',
    time: '21:00',
    startsAt: firstStart,
    endsAt: firstStart + 21600000,
    availability: [],
    crews: []
  };
  const race = {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    name: 'Official endurance',
    format: 'endurance',
    official: true,
    circuit: 'portimao',
    eventType: 'special',
    categories: ['GT3'],
    durationHours: 6,
    durationMinutes: 360,
    details: {
      trackLimits: 'strict',
      tyres: 14,
      grid: 44,
      fairShare: true,
      weatherSlots: ['clear', '', 'overcastRain', '', ''],
      weatherNote: 'Pluie la nuit'
    },
    departures: [0, 1, 2].map(i => ({
      ...departure,
      id: i ? departure.id.slice(0, -1) + i : departure.id,
      date: '2026-12-' + (17 + i),
      startsAt: departure.startsAt + i * 86400000,
      endsAt: departure.endsAt + i * 86400000,
      time: '21:00'
    })),
    version: 1
  };
  const communities = [
    {id: 'alpha', slug: 'alpha', name: 'Alpha', appearance: {}},
    {id: 'beta', slug: 'beta', name: 'Beta', appearance: {}}
  ];
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let data: any = {ok: true};
    if (path === '/api/session')
      data = {
        user: {id: '111111111111111111', name: 'Nathan', communityIntroSeen: true},
        permissions: ['access', 'endurance', 'create_race', 'manage_races', 'solo_open', 'solo_safe'],
        access: 'member',
        discordReady: true,
        community: {...communities[0], modules: {soloRaces: true, eventTdz: true}},
        communities
      };
    else if (['/api/events', '/api/races'].includes(path)) data = {events: [race]};
    else if (path.includes('notifications')) data = {notifications: [], unread: 0};
    else if (path === '/api/participants') data = {participants: []};
    await route.fulfill({contentType: 'application/json', body: JSON.stringify(data)});
  });
  await page.goto('/lmu/');
  await page.waitForFunction(async () => {
    const {state} = await import('/front/app/core.mjs');
    return state.user?.name === 'Nathan';
  });
  // The list renders once the races arrive: open the form after it, or that render replaces the form.
  await page.getByText('Official endurance').first().waitFor();
  await page.evaluate(async () => {
    const {state} = await import('/front/app/core.mjs');
    state.eventTypes = ['OPEN', 'SAFE', 'BOULOULES'];
    const {renderPlanEvent} = await import('/front/app/plan-event-form.mjs');
    renderPlanEvent(null, {date: '2026-12-18', type: 'BOULOULES'});
  });
  assert.equal(await page.locator('[data-kind="solo-event"]').count(), 1);
  await page
    .locator('label')
    .filter({has: page.locator('[name="eventSim"][value="acrally"]')})
    .click();
  assert.equal(await page.locator('[data-kind="rally-event"]').count(), 1);
  assert.equal(await page.locator('input[type="hidden"][name="eventType"]').inputValue(), 'BOULOULES');
  assert.equal(await page.locator('[name="eventType"][type="radio"]').count(), 0);
  await page.locator('[data-action="close-form"]').click();
  await page.locator('.form-sheet-overlay').waitFor({state: 'detached'});
  await page.evaluate(
    async ({race, communities}) => {
      const {state} = await import('/front/app/core.mjs');
      state.events = [race];
      state.communities = communities;
      state.page = 'event';
      state.currentEventId = race.id;
      state.drafts = {};
      state.registrationOpen.add(race.departures[0].id);
      const {renderEvent} = await import('/front/app/event-view.mjs');
      renderEvent();
    },
    {race, communities}
  );
  // Vision pilote: on an official race nothing is chosen for him: the community step comes first, Continue waits for a choice.
  assert.equal(
    await page.evaluate(async id => {
      const {state} = await import('/front/app/core.mjs');
      return state.drafts[id].communityId || '';
    }, departure.id),
    ''
  );
  assert.equal(
    await page.locator('[data-step="0"][data-kind="registration"] [data-action="registration-community-confirm"]').first().isDisabled(),
    true
  );
  const chooser = page.locator('[data-step="0"][data-kind="registration"]');
  await chooser.waitFor();
  await chooser.locator('[data-community="alpha"]').click();
  assert.equal(await chooser.count(), 1);
  assert.equal(
    await page.evaluate(async id => {
      const {state} = await import('/front/app/core.mjs');
      return state.drafts[id].communityId || '';
    }, departure.id),
    ''
  );
  await chooser.locator('[data-community="beta"]').click();
  assert.equal(await chooser.locator('[data-community="beta"]').getAttribute('aria-pressed'), 'true');
  await chooser.locator('[data-action="registration-community-confirm"]').click();
  assert.equal(
    await page.evaluate(async id => {
      const {state} = await import('/front/app/core.mjs');
      return state.drafts[id].communityId;
    }, departure.id),
    'beta'
  );
  assert.equal(await page.locator('[data-step="0"][data-kind="registration"]').count(), 0);
  assert.equal(await page.locator('.planning-heading h2').count(), 0);
  assert.equal(await page.locator('.race-controls-actions > [data-action="share-event"]').count(), 1);
  assert.equal(await page.locator('.race-community-filter [data-community="alpha"]').count(), 1);
  assert.equal(await page.locator('.race-community-filter [data-community="beta"]').count(), 1);
  assert.equal(await page.locator('.race-header .race-starts').count(), 0);
  assert.equal(await page.locator('.race-info-chip').count(), 5);
  assert.equal(
    await page.locator('.race-info-chip').nth(3).getAttribute('data-tip'),
    'Météo prévue : 1 Dégagé · 2 — · 3 Couvert, pluie. Pluie la nuit'
  );
  for (const chip of await page.locator('.race-info-chip').all()) assert.ok((await chip.boundingBox()).height < 50);
  assert.equal(await page.locator('.race-header .race-my-start').count(), 0);
  assert.equal(await page.locator('.race-controls-actions .race-header-actions').count(), 1);
  assert.deepEqual(errors, []);
});
