import {test, expect} from '@playwright/test';

test('unchanged race, crew and entry views preserve their DOM outside active editing', async ({page}) => {
  const now = Date.parse('2030-11-06T09:00:00Z'),
    start = Date.parse('2030-11-09T14:00:00Z');
  await page.clock.setFixedTime(now);
  const event = {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    name: '6h de Spa',
    sim: 'lmu',
    format: 'endurance',
    eventType: 'private',
    createdByMe: true,
    categories: ['Hypercar'],
    circuit: 'spa',
    durationMinutes: 360,
    durationHours: 6,
    version: 1,
    departures: [
      {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        date: '2030-11-09',
        time: '15:00',
        startsAt: start,
        endsAt: start + 21600000,
        availability: [
          {
            id: 'reg',
            name: 'Pilote test',
            category: 'Hypercar',
            status: 'whole',
            cars: [],
            carAny: true,
            participantId: 'p1',
            version: 1,
            canEdit: true,
            mine: true
          }
        ],
        crews: []
      }
    ]
  };
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url()),
      path = url.pathname;
    if (path === '/api/session')
      return route.fulfill({
        json: {
          access: 'member',
          user: {id: '1', name: 'Pilote test', communityIntroSeen: true},
          permissions: ['access', 'endurance', 'crews'],
          community: {id: 'test', name: 'Test', slug: 'test', appearance: {}},
          crewRequests: []
        }
      });
    if (['/api/races', '/api/events'].includes(path))
      return route.fulfill({
        json: {events: url.searchParams.get('game') === 'iracing' || url.searchParams.get('scope') === 'archived' ? [] : [event]}
      });
    if (path === '/api/participants') return route.fulfill({json: {participants: []}});
    if (path === '/api/notifications') return route.fulfill({json: {notifications: [], unread: 0}});
    return route.fulfill({json: {ok: true}});
  });
  await page.goto('/lmu/#accueil');
  await expect(page.locator('.home-head')).toBeVisible();
  const outcome = await page.evaluate(async id => {
    const {app, state} = await import('/front/app/core.mjs');
    const {renderEvent} = await import('/front/app/event-view.mjs');
    const {renderCrewsPage} = await import('/front/app/crews-page.mjs');
    const {renderMyEntries} = await import('/front/app/entries-view.mjs');
    state.currentEventId = id;
    renderEvent();
    const race = app.firstElementChild;
    renderEvent();
    const sameRace = race === app.firstElementChild;
    state.busy = true;
    renderEvent();
    const actionRedraw = race !== app.firstElementChild;
    state.busy = false;
    renderCrewsPage('', {scroll: true});
    const crew = app.firstElementChild;
    renderCrewsPage('', {scroll: false});
    const sameCrew = crew === app.firstElementChild;
    renderMyEntries();
    const entry = app.firstElementChild;
    renderMyEntries();
    const sameEntry = entry === app.firstElementChild;
    return {sameRace, actionRedraw, sameCrew, sameEntry};
  }, event.id);
  expect(outcome).toEqual({sameRace: true, actionRedraw: true, sameCrew: true, sameEntry: true});
});
