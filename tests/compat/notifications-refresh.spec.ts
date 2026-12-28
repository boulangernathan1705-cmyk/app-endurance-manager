import {test, expect} from '@playwright/test';

test('notification returns reuse a fresh list but stale returns fetch again', async ({page}) => {
  const now = Date.parse('2030-11-06T09:00:00Z');
  await page.clock.setFixedTime(now);
  let reads = 0;
  let unread = 1;
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/session')
      return route.fulfill({
        json: {
          access: 'member',
          user: {id: '1', name: 'Pilote test', communityIntroSeen: true},
          permissions: ['access', 'endurance'],
          community: {id: 'test', name: 'Test', slug: 'test', appearance: {}},
          crewRequests: []
        }
      });
    if (path === '/api/notifications') {
      reads++;
      return route.fulfill({json: {notifications: [], unread}});
    }
    if (['/api/races', '/api/events'].includes(path)) return route.fulfill({json: {events: []}});
    if (path === '/api/participants') return route.fulfill({json: {participants: []}});
    return route.fulfill({json: {ok: true}});
  });
  await page.goto('/lmu/');
  await expect(page.locator('.notif-count')).toHaveText('1');
  expect(reads).toBe(1);
  // Simulate multiple rapid returns while preserving real visibility.
  await page.clock.setFixedTime(now + 10000);
  await page.evaluate(() => {
    for (let i = 0; i < 5; i++) document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.clock.setFixedTime(now + 21000);
  unread = 2;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('.notif-count')).toHaveText('2');
  expect(reads).toBe(2);
});

test('a failed notification read is retried on return without a freshness delay', async ({page}) => {
  let reads = 0;
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/session')
      return route.fulfill({
        json: {
          access: 'member',
          user: {id: '1', name: 'Pilote test', communityIntroSeen: true},
          permissions: ['access', 'endurance'],
          community: {id: 'test', name: 'Test', slug: 'test', appearance: {}},
          crewRequests: []
        }
      });
    if (path === '/api/notifications') {
      reads++;
      return reads === 1
        ? route.fulfill({status: 503, json: {error: 'temporaire'}})
        : route.fulfill({json: {notifications: [], unread: 3}});
    }
    if (['/api/races', '/api/events'].includes(path)) return route.fulfill({json: {events: []}});
    if (path === '/api/participants') return route.fulfill({json: {participants: []}});
    return route.fulfill({json: {ok: true}});
  });
  const first = page.waitForResponse(response => new URL(response.url()).pathname === '/api/notifications');
  await page.goto('/lmu/');
  await first;
  await expect
    .poll(async () => {
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      return reads;
    })
    .toBe(2);
  await expect(page.locator('.notif-count')).toHaveText('3');
});

test('unchanged notification markup preserves the focused link; changed content still renders', async ({page}) => {
  const now = Date.parse('2030-11-06T09:00:00Z');
  await page.clock.setFixedTime(now);
  let reads = 0,
    unread = 0;
  let item = {
    kind: 'entry',
    pilot: 'Alex',
    eventId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    eventName: '6h de Spa',
    game: 'lmu',
    createdAt: now / 1000,
    read: true
  };
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/session')
      return route.fulfill({
        json: {
          access: 'member',
          user: {id: '1', name: 'Pilote test', communityIntroSeen: true},
          permissions: ['access', 'endurance'],
          community: {id: 'test', name: 'Test', slug: 'test', appearance: {}},
          crewRequests: []
        }
      });
    if (path === '/api/notifications') {
      reads++;
      return route.fulfill({json: {notifications: [item], unread}});
    }
    if (['/api/races', '/api/events'].includes(path)) return route.fulfill({json: {events: []}});
    if (path === '/api/participants') return route.fulfill({json: {participants: []}});
    return route.fulfill({json: {ok: true}});
  });
  await page.goto('/lmu/');
  await expect(page.locator('.notif-list a')).toHaveCount(1);
  await page.locator('.notif-bell').click();
  const link = page.locator('.notif-list a');
  await link.focus();
  await expect(link).toBeFocused();
  await page.evaluate(() => {
    (window as any).originalNotificationLink = document.querySelector('.notif-list a');
  });
  // The aggregate unread count can change independently of the visible item.
  unread = 1;
  await page.clock.setFixedTime(now + 21000);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('.notif-count')).toHaveText('1');
  expect(reads).toBe(2);
  expect(await page.evaluate(() => (window as any).originalNotificationLink === document.querySelector('.notif-list a'))).toBe(true);
  await expect(link).toBeFocused();
  item = {...item, pilot: 'Camille'};
  await page.clock.setFixedTime(now + 42000);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(link).toContainText('Camille');
  expect(reads).toBe(3);
});

test('the bell shows the five latest, then five more at a time, and its switches stay within reach (Nathan 2026-12-24)', async ({page}) => {
  const now = Date.parse('2030-11-06T09:00:00Z');
  await page.clock.setFixedTime(now);
  const notifications = Array.from({length: 12}, (_, index) => ({
    kind: 'entry',
    pilot: `Pilote ${index + 1}`,
    eventId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    eventName: 'Endurance de Spa-Francorchamps, manche 3 du championnat',
    game: 'lmu',
    createdAt: now / 1000 - index * 3600,
    read: true
  }));
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/session')
      return route.fulfill({
        json: {
          access: 'member',
          user: {id: '1', name: 'Pilote test', communityIntroSeen: true},
          permissions: ['access', 'endurance'],
          community: {id: 'test', name: 'Test', slug: 'test', appearance: {}},
          crewRequests: []
        }
      });
    if (path === '/api/notifications') return route.fulfill({json: {notifications, unread: 0}});
    if (path === '/api/me/alerts') return route.fulfill({json: {discord: false, devices: [], key: ''}});
    if (['/api/races', '/api/events'].includes(path)) return route.fulfill({json: {events: []}});
    if (path === '/api/participants') return route.fulfill({json: {participants: []}});
    return route.fulfill({json: {ok: true}});
  });
  await page.goto('/lmu/');
  const items = page.locator('.notif-item'),
    more = page.getByRole('button', {name: 'Afficher plus'}),
    discord = page.locator('[data-alert="discord"]');
  await expect(items).toHaveCount(5);
  await page.locator('.notif-bell').click();
  await discord.click({trial: true});
  await more.click();
  await expect(items).toHaveCount(10);
  await expect(items.nth(5)).toBeFocused();
  await more.click();
  await expect(items).toHaveCount(12);
  await expect(more).toBeHidden();
  await discord.click();
  await expect(discord).toBeEnabled();
  // Closed then opened again: the five latest, and the switch as it was left.
  await page.keyboard.press('Escape');
  await expect(items.first()).toBeHidden();
  await page.locator('.notif-bell').click();
  await expect(items).toHaveCount(5);
  await expect(discord).toBeChecked();
  // A small panel under the bell, within the screen and above the bar at the bottom of a phone.
  const box = (await page.locator('.notif-panel').boundingBox())!,
    bell = (await page.locator('.notif-bell').boundingBox())!,
    bar = await page.evaluate(() => document.querySelector('.tab-bar')?.getBoundingClientRect().toJSON()),
    screen = page.viewportSize()!;
  expect(box.y - bell.y - bell.height).toBeGreaterThanOrEqual(0);
  expect(box.y - bell.y - bell.height).toBeLessThanOrEqual(16);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(screen.width);
  expect(box.y + box.height).toBeLessThanOrEqual(bar?.height ? bar.y : screen.height);
  // A long name of race leaves the time whole.
  const row = items.first();
  expect(await row.locator('.notif-time').evaluate(time => time.scrollWidth <= time.clientWidth + 1)).toBe(true);
  expect(await row.evaluate(item => item.scrollWidth <= item.clientWidth)).toBe(true);
});
