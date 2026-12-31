import {test, expect} from '@playwright/test';

// « Mes courses », on top of the calendar (Nathan 2026-12-23): it took the place of the « Mes inscriptions » page.
const NOW = Date.parse('2030-11-05T09:00:00Z');
const SPA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const uuid = (digit: string) => `${digit.repeat(8)}-${digit.repeat(4)}-4${digit.repeat(3)}-8${digit.repeat(3)}-${digit.repeat(12)}`;

async function mock(page, {alone = false} = {}) {
  const sent: any[] = [];
  let withdrawn = false;
  await page.clock.setFixedTime(NOW);
  const start = (id, date, time, reg, crews = [], others = []) => ({
    id: uuid(id),
    date,
    time,
    startsAt: Date.parse(`${date}T${time}:00+01:00`),
    availability: [
      {
        id: uuid(reg),
        participantId: 'me',
        name: 'Nathan',
        mine: true,
        canEdit: true,
        version: 3,
        category: 'Hypercar',
        status: 'whole',
        cars: []
      },
      ...others
    ],
    crews
  });
  const race = (id, name, departures) => ({
    id,
    name,
    format: 'endurance',
    eventType: 'special',
    categories: ['Hypercar', 'GT3'],
    circuit: 'spa',
    durationMinutes: 360,
    durationHours: 6,
    version: 1,
    details: {},
    departures
  });
  const mate = {id: uuid('9'), participantId: 'leo', name: 'Leo', category: 'Hypercar', status: 'whole', cars: []};
  const crew = {id: uuid('8'), name: 'Apex Racing #7', car: 'Porsche 963', category: 'Hypercar', registrationIds: [uuid('2'), mate.id]};
  const events = () => [
    race(SPA, '6h de Spa', [
      start('1', '2030-11-09', '15:00', '2', [crew], [mate]),
      ...(alone || withdrawn ? [] : [start('3', '2030-11-09', '21:00', '4')])
    ]),
    ...(alone
      ? []
      : ['5', '6', '7'].map((id, index) => race(uuid(id), `Course ${index + 1}`, [start(id, `2030-11-1${index + 5}`, '14:00', id)])))
  ];
  await page.route('**/api/**', route => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname;
    if (request.method() !== 'GET') sent.push([request.method(), path, request.postDataJSON()]);
    if (request.method() === 'DELETE') withdrawn = true;
    let data: any = {ok: true};
    if (path === '/api/session')
      data = {
        user: {id: '111111111111111111', name: 'Nathan', communityIntroSeen: true},
        access: 'member',
        permissions: ['access', 'endurance'],
        community: {id: 'test', slug: 'test', name: 'Test', appearance: {}},
        communities: []
      };
    else if (['/api/races', '/api/events'].includes(path)) data = {events: url.searchParams.get('game') === 'iracing' ? [] : events()};
    else if (path === '/api/participants') data = {participants: []};
    else if (path.includes('/notifications')) data = {notifications: [], unread: 0};
    return route.fulfill({json: data});
  });
  await page.addInitScript(() => localStorage.setItem('endurance_manager_locale', 'fr'));
  return sent;
}

for (const width of [1440, 390])
  test(`my races unfold, open in a window and can be withdrawn at ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height: 1000});
    const sent = await mock(page);
    // The former page's address leads to the calendar, whatever its case.
    await page.goto('/lmu/#Inscriptions');
    await expect(page).toHaveURL('/');
    await expect(page.locator('.nav-entries-button')).toHaveCount(0);
    const box = page.locator('.my-races'),
      lines = box.locator('.my-race').filter({visible: true}),
      toggle = box.locator('[data-action="my-races-toggle"]').filter({visible: true});
    // A phone shows the next start, a computer the first three.
    await expect(lines).toHaveCount(width < 761 ? 1 : 3);
    await expect(toggle).toContainText(width < 761 ? '4 autres · 4 sans équipage' : 'Voir les 5');
    await toggle.click();
    await expect(lines).toHaveCount(5);
    await expect(toggle).toHaveText(/Réduire/);
    await expect(lines.first()).toContainText('Apex Racing #7 · toute la course');
    await expect(lines.first()).toContainText('Équipage prêt');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    // Two own starts the same day: the crew of one, and the other still without any.
    const card = page.locator('.week-block').first();
    await expect(card.locator('.week-chip.is-ok')).toContainText('Apex Racing #7');
    await expect(card.locator('.week-chip.is-alert')).toHaveText('21h sans équipage');
    // The window: the essentials, then what can be done.
    await lines.first().click();
    const sheet = page.locator('dialog.start-window');
    await expect(sheet).toContainText('Porsche 963');
    await expect(sheet).toContainText('Leo');
    await expect(sheet).toContainText('Inscription LMU');
    await expect(sheet).toContainText('En attente du responsable');
    await expect(sheet.getByRole('link', {name: 'Voir la course'})).toHaveAttribute(
      'href',
      new RegExp(`event=${SPA}&departure=${uuid('1')}`)
    );
    await expect(sheet.getByRole('link', {name: 'Modifier'})).toHaveAttribute('href', new RegExp(`registration=${uuid('2')}`));
    await sheet.locator('.start-window-close').click();
    await expect(sheet).toHaveCount(0);
    // Withdrawing from one start is confirmed, with the start written, and leaves the others.
    await lines.nth(1).click();
    await sheet.getByRole('button', {name: 'Me désinscrire'}).click();
    const confirm = page.locator('.confirm-dialog');
    await expect(confirm).toContainText('6h de Spa · sam 9 nov · 21h');
    expect(sent).toHaveLength(0);
    await confirm.getByRole('button', {name: 'Me désinscrire'}).click();
    await expect(page.locator('.creation-success')).toHaveText('Tu n’es plus inscrit.');
    expect(sent).toEqual([['DELETE', `/api/registrations/${uuid('4')}`, {version: 3}]]);
    await expect(lines).toHaveCount(4);
    await expect(page).toHaveURL('/');
  });

test('a single race is one line, and « Mes courses » follows « Tout » in the filters', async ({page}) => {
  await mock(page, {alone: true});
  await page.goto('/lmu/#accueil');
  const box = page.locator('.my-races');
  await expect(box.locator('.my-race')).toHaveCount(1);
  await expect(box).toContainText('Ta prochaine course');
  await expect(box).toContainText('Apex Racing #7 · toute la course');
  await expect(box.locator('[data-action="my-races-toggle"]')).toHaveCount(0);
  const filters = page.locator('.week-filter');
  await expect(filters.nth(0)).toHaveText('Tout');
  await expect(filters.nth(1)).toHaveText('Mes courses');
});
