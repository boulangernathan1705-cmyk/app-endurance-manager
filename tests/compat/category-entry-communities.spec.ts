import {test, expect} from '@playwright/test';

// « Inscription par catégorie » on an official race whose starts were entered through two communities: the server takes one
// community at a time, so withdrawing or changing everything sends one request for each.
test('category entry sends one request for each community of the pilot', async ({page}) => {
  const reg = (id: string, category: string, community: string) => ({
    id,
    participantId: `pilot-${community}`,
    name: 'Nathan',
    mine: true,
    category,
    status: 'whole',
    cars: [],
    carAny: true,
    version: 1,
    community: {id: community, name: community}
  });
  const start = (id: string, day: string, availability: any[]) => ({
    id,
    date: `2090-10-${day}`,
    time: '14:00',
    startsAt: Date.parse(`2090-10-${day}T14:00:00+02:00`),
    availability,
    crews: []
  });
  const event = {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    name: '4h de Portimao',
    format: 'endurance',
    sim: 'lmu',
    official: true,
    eventType: 'special',
    capacity: 30,
    categories: ['Hypercar', 'GT3'],
    circuit: 'portimao',
    durationMinutes: 240,
    durationHours: 4,
    version: 1,
    departures: [
      start('start-1', '16', [reg('reg-1', 'Hypercar', 'test'), reg('reg-2', 'GT3', 'test')]),
      start('start-2', '17', [reg('reg-3', 'Hypercar', 'other')])
    ]
  };
  const sent: any[] = [];
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    let data: any = {ok: true};
    if (path === '/api/session')
      data = {
        user: {id: '111111111111111111', name: 'Nathan', communityIntroSeen: true},
        access: 'member',
        permissions: ['access', 'endurance'],
        categoryEntry: true,
        community: {id: 'test', slug: 'test', name: 'Test', appearance: {}},
        communities: []
      };
    else if (['/api/races', '/api/events'].includes(path)) data = {events: [event]};
    else if (path === `/api/races/${event.id}/entries`) sent.push(route.request().postDataJSON());
    else if (path === '/api/participants') data = {participants: []};
    else if (path.includes('/notifications')) data = {notifications: [], unread: 0};
    return route.fulfill({contentType: 'application/json', body: JSON.stringify(data)});
  });
  await page.addInitScript(() => localStorage.setItem('endurance_manager_locale', 'fr'));
  page.on('dialog', dialog => dialog.accept());
  await page.goto(`/lmu/#event=${event.id}`);
  await page.locator('[data-action="category-entry-withdraw"]').click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent.map(({remove, communityId}) => ({ids: remove.map((item: any) => item.id), communityId}))).toEqual([
    {ids: ['reg-1', 'reg-2'], communityId: undefined},
    {ids: ['reg-3'], communityId: 'other'}
  ]);
  // GT3 added everywhere: the start entered with the other community keeps it.
  sent.length = 0;
  await page.evaluate(async () => {
    const {state} = await import('/front/app/core.mjs' as string),
      entry = await import('/front/app/category-entry.mjs' as string),
      event = state.events[0];
    entry.openCategoryEntry(event);
    await entry.saveCategoryEntry(event);
  });
  expect(sent.map(({items, communityId}) => ({starts: items.map((item: any) => [item.departureId, item.category]), communityId}))).toEqual([
    {starts: [['start-2', 'GT3']], communityId: 'other'}
  ]);
  // On the starts, « M'inscrire » alone: a click enters, a second one takes it back; no « Absent » per start.
  await page.evaluate(async () => {
    const {state} = await import('/front/app/core.mjs' as string);
    (await import('/front/app/category-entry.mjs' as string)).openCategoryEntry(state.events[0]);
  });
  const sheet = page.locator('.category-entry-sheet');
  await sheet.locator('.registration-next').click();
  await expect(sheet.locator('.ce-start-choice button')).toHaveText(['Inscrit', 'Inscrit']);
  await sheet.locator('.ce-start-choice button').first().click();
  await expect(sheet.locator('.ce-start-choice button')).toHaveText(['M’inscrire', 'Inscrit']);
  await sheet.locator('.ce-start-choice button').first().click();
  await expect(sheet.locator('.ce-start-choice button')).toHaveText(['Inscrit', 'Inscrit']);
  // Absent: the bar gives both ways out, entering or taking the absence back.
  await page.evaluate(async () => {
    const {state} = await import('/front/app/core.mjs' as string),
      entry = await import('/front/app/category-entry.mjs' as string),
      {renderEvent} = await import('/front/app/event-view.mjs' as string),
      event = state.events[0];
    entry.closeCategoryEntry();
    for (const departure of event.departures) departure.availability = [];
    event.absences = [{name: 'Nathan', mine: true}];
    renderEvent();
  });
  await expect(page.locator('.category-entry-bar button')).toHaveText(['M’inscrire', 'Retirer mon absence']);
});
