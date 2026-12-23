import {test, expect} from '@playwright/test';

test('organiser overview groups future starts and compares availability without horizontal overflow', async ({page}) => {
  const now = Date.now(),
    day = 86400000;
  const reg = (id, name, status, category = 'GT3', foreign = false) => ({
    id,
    participantId: id,
    name,
    status,
    category,
    foreign,
    version: 1,
    carAny: true
  });
  const alex = reg('a', 'Alex longue identité pilote', 'whole'),
    bob = reg('b', 'Bob', 'unavailable'),
    chris = reg('c', 'Chris', 'h1'),
    foreign = reg('d', 'Foreign', 'whole', 'GT3', true);
  const event = {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    name: 'Endurance comparatif',
    format: 'endurance',
    circuit: 'portimao',
    categories: ['GT3', 'Hypercar'],
    durationHours: 4,
    durationMinutes: 240,
    version: 1,
    departures: [
      {id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', startsAt: now + day, time: '09:00', availability: [alex, bob, foreign], crews: []},
      {
        id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        startsAt: now + 2 * day,
        time: '09:00',
        availability: [{...alex, status: 'h1,h2'}, chris],
        crews: []
      },
      {id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', startsAt: now + 3 * day, time: '09:00', availability: [], crews: []}
    ]
  };
  const later = {
    ...event,
    id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
    name: 'Endurance lointaine',
    departures: [{id: '11111111-1111-4111-8111-111111111111', startsAt: now + 45 * day, time: '09:00', availability: [alex], crews: []}]
  };
  let mutations = 0;
  await page.route('**/api/**', async route => {
    const request = route.request(),
      url = new URL(request.url());
    if (request.method() !== 'GET') mutations++;
    let data: any = {ok: true};
    if (url.pathname === '/api/session')
      data = {
        user: {id: 'manager', name: 'Manager', communityIntroSeen: true},
        access: 'member',
        discordReady: true,
        permissions: ['access', 'endurance', 'crews', 'manage_registrations'],
        community: {id: 'test', slug: 'test', name: 'Test', appearance: {}},
        communities: [],
        crewRequests: []
      };
    else if (['/api/events', '/api/races'].includes(url.pathname))
      data = {events: url.searchParams.get('game') === 'iracing' ? [] : [event, later]};
    else if (url.pathname === '/api/participants') data = {participants: []};
    else if (url.pathname.includes('/notifications')) data = {notifications: [], unread: 0};
    await route.fulfill({contentType: 'application/json', body: JSON.stringify(data)});
  });
  await page.addInitScript(() => {
    localStorage.setItem('endurance_manager_locale', 'fr');
    document.cookie = 'em_sim=lmu; Path=/';
  });
  await page.goto('/lmu/#equipages');
  await expect(page.locator('[data-crews-page]')).toBeVisible();
  const group = page.locator('#crews-event-' + event.id);
  await expect(group.locator('.crews-start')).toHaveCount(3);
  await expect(page.locator('.crews-event:visible')).toHaveCount(1);
  await expect(group.locator('.crews-start:visible')).toHaveCount(1);
  const compare = group.locator('.crews-comparison');
  await expect(compare).not.toHaveAttribute('open', '');
  await compare.locator('summary').click();
  await expect(compare.locator('.crews-compare-table')).toBeVisible();
  await expect(compare.locator('.crews-compare-table tbody tr')).toHaveCount(3);
  await expect(compare.locator('.is-whole')).toHaveText('4h');
  await expect(compare.locator('.is-partial')).toHaveCount(2);
  await expect(compare.locator('.is-unavailable')).toHaveText('0h');
  await expect(compare.locator('.is-unknown')).toHaveCount(5);
  await expect(compare).not.toContainText('Foreign');
  await compare.locator('select').selectOption('Hypercar');
  await expect(compare).toContainText('Aucune disponibilité renseignée');
  await compare.locator('select').selectOption('GT3');
  await expect(compare.locator('.crews-compare-table')).toBeVisible();
  const second = group.locator('.crews-start').nth(1);
  await group.locator('[data-crews-departure]').selectOption({index: 1});
  await expect(group.locator('.crews-start:visible')).toHaveCount(1);
  if (await second.locator('[data-crews-tab="pilots"]').isVisible()) await second.locator('[data-crews-tab="pilots"]').click();
  await second.locator('[data-crews-pick]').nth(0).check();
  await expect(second.locator('.crews-suggestions')).toBeVisible();
  await second.locator('.crews-suggestions button').first().click();
  await expect(second.locator('[data-crews-preview]')).toBeVisible();
  await expect(second.locator('.crews-draft-summary')).toContainText('2h / 4h couvertes');
  await expect(second.locator('[data-crews-preview] .crews-draft-bar i')).toHaveText(['2', '1', '0', '0']);
  await expect(second.locator('[data-crews-create]')).toHaveAttribute('data-category', 'GT3');
  await second.locator('[data-crews-pick]').nth(0).uncheck();
  await second.locator('[data-crews-pick]').nth(1).uncheck();
  await expect(second.locator('[data-crews-preview]')).toBeHidden();
  await second.locator('[data-crews-propose]').click();
  await expect(second.locator('[data-crews-apply-proposal]').first()).toBeVisible();
  await second.locator('[data-crews-apply-proposal]').first().click();
  await expect(second.locator('[data-crews-pick]:checked')).toHaveCount(2);
  await second.locator('[data-crews-pick]').nth(0).uncheck();
  await second.locator('[data-crews-pick]').nth(1).uncheck();
  await expect(page.locator('#crews-event-' + later.id)).toHaveCount(0);
  await page.locator('[data-crews-period]').selectOption('60');
  await expect(page.locator('#crews-event-' + later.id)).toBeAttached();
  await expect(compare.locator('.crews-compare-table')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  expect(mutations).toBe(0);
});
