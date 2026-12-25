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
  await page.goto(`/lmu/#event=${event.id}`);
  await page.locator('[data-action="category-entry-withdraw"]').click();
  await page.locator('.confirm-dialog [data-confirm="yes"]').click();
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

// The community first, whatever the address (Nathan 2026-12-25): his entry then follows the settings of the one he picks, and
// « Toujours avec celle-ci » is only his own choice.
test('an official race asks which community before « Inscription par catégorie »', async ({page}) => {
  const start = (id: string, day: string) => ({
    id,
    date: `2090-10-${day}`,
    time: '14:00',
    startsAt: Date.parse(`2090-10-${day}T14:00:00+02:00`),
    availability: [],
    crews: []
  });
  const event = {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    name: '6h de Spa',
    format: 'endurance',
    sim: 'lmu',
    official: true,
    eventType: 'special',
    capacity: 30,
    categories: ['Hypercar', 'GT3'],
    circuit: 'spa',
    durationMinutes: 360,
    durationHours: 6,
    version: 1,
    departures: [start('start-1', '16'), start('start-2', '17')]
  };
  const sent: any[] = [];
  let entryCommunityId = '';
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    let data: any = {ok: true};
    if (path === '/api/session')
      data = {
        user: {id: '111111111111111111', name: 'Lou', communityIntroSeen: true, entryCommunityId},
        access: 'member',
        permissions: ['access', 'endurance'],
        categoryEntry: true,
        community: {id: 'here', slug: 'here', name: 'Ici', appearance: {}},
        communities: [
          {id: 'here', name: 'Ici', shortName: 'ICI', current: true, categoryEntry: true},
          {id: 'there', name: 'Ailleurs', shortName: 'LA', url: 'https://ailleurs.test/', categoryEntry: false}
        ]
      };
    else if (['/api/races', '/api/events'].includes(path)) data = {events: [event]};
    else if (path === '/api/me/entry-community') entryCommunityId = route.request().postDataJSON().communityId;
    else if (path === `/api/races/${event.id}/entries`) sent.push(route.request().postDataJSON());
    else if (path === '/api/participants') data = {participants: []};
    else if (path.includes('/notifications')) data = {notifications: [], unread: 0};
    return route.fulfill({contentType: 'application/json', body: JSON.stringify(data)});
  });
  const sheet = page.locator('.category-entry-sheet'),
    next = sheet.locator('.registration-next'),
    always = page.locator('[name="entryAlways"]');
  await page.goto(`/lmu/#event=${event.id}`);
  await page.locator('[data-action="category-entry-open"]').click();
  await expect(sheet.locator('.community-choice-button')).toHaveText([/Ici/, /Ailleurs/]);
  await expect(next).toBeDisabled();
  await sheet.locator('[data-community="here"]').click();
  await expect(always).not.toBeChecked();
  await always.check();
  await next.click();
  // The box says « always » for the one picked: the next race goes straight to the categories, and the summary can change it.
  await expect(sheet.locator('.ce-tabs .active')).toHaveText('2. Catégories');
  expect(entryCommunityId).toBe('here');
  await page.reload();
  await page.locator('[data-action="category-entry-open"]').click();
  await expect(sheet.locator('.ce-tabs .active')).toHaveText('2. Catégories');
  await sheet.locator('[data-value="GT3"]').first().click();
  await next.click();
  await sheet.locator('.ce-start-choice button').first().click();
  await next.click();
  await sheet.locator('.registration-summary-row', {hasText: 'Communauté'}).click();
  await expect(always).toBeChecked();
  // The other community has no « Inscription par catégorie »: the usual entry of each start takes over.
  await sheet.locator('[data-community="there"]').click();
  await expect(always).not.toBeChecked();
  await next.click();
  await expect(sheet).toHaveCount(0);
  expect(entryCommunityId).toBe('here');
  await page.locator('[data-action="my-registration"]').first().click();
  await expect(page.locator('.registration-community-line strong')).toHaveText('Ailleurs');
  // Back to the first one from there: its own form opens, and the entry goes to it.
  await page.locator('[data-action="registration-community"]').click();
  await page.locator('[data-action="registration-community"][data-community="here"]').click();
  await page.locator('[data-action="registration-community-confirm"]').click();
  await sheet.locator('[data-value="GT3"]').first().click();
  await next.click();
  await sheet.locator('.ce-start-choice button').first().click();
  await next.click();
  await sheet.locator('[data-action="category-entry-save"]').click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].communityId).toBeUndefined();
  expect(sent[0].items.map((item: any) => [item.departureId, item.category])).toEqual([['start-1', 'GT3']]);
});
