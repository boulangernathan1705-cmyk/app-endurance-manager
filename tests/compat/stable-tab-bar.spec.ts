import {test, expect} from '@playwright/test';

test('background refresh preserves unchanged mobile navigation and updates changed tabs', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.addInitScript(() => localStorage.setItem('endurance_manager_locale', 'fr'));
  let permissions = ['access', 'endurance', 'crews'],
    access = 'member',
    sessionReads = 0;
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    let data: any = {ok: true};
    if (path === '/api/session') {
      sessionReads++;
      data = {
        access,
        user: {id: '1', name: 'Pilote test', communityIntroSeen: true},
        permissions,
        timeAttackPreview: true,
        community: {id: 'test', name: 'Test', slug: 'test', appearance: {}},
        crewRequests: []
      };
    } else if (['/api/races', '/api/events'].includes(path)) data = {events: []};
    else if (path === '/api/time-attack') data = {month: '2030-11', challenges: [], archives: [], upcoming: []};
    else if (path === '/api/participants') data = {participants: []};
    else if (path.includes('notifications')) data = {notifications: [], unread: 0};
    return route.fulfill({json: data});
  });
  await page.goto('/lmu/#accueil');
  const bar = page.locator('.tab-bar'),
    calendar = bar.locator('[data-tab="nav-week-button"]');
  await expect(calendar).toBeVisible();
  await expect(bar.locator('[data-tab="nav-crews-button"]')).toHaveCount(1);
  // Allow the initial observer frame to settle, then keep the real focused link.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await calendar.focus();
  await page.evaluate(() => {
    (window as any).originalTab = document.querySelector('.tab-bar [data-tab="nav-week-button"]');
  });
  const refresh = async () =>
    page.evaluate(async () => {
      const {refresh} = await import('/front/app/refresh.mjs');
      await refresh();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
  const initial = sessionReads;
  await refresh();
  expect(sessionReads).toBe(initial + 1);
  expect(await page.evaluate(() => (window as any).originalTab === document.querySelector('.tab-bar [data-tab="nav-week-button"]'))).toBe(
    true
  );
  await expect(calendar).toBeFocused();
  // Permission changes still remove the associated tab.
  permissions = ['access', 'endurance'];
  await refresh();
  await expect(bar.locator('[data-tab="nav-crews-button"]')).toHaveCount(0);
  await calendar.click();
  await expect(page).toHaveURL(/#accueil$/);
  await expect(bar.locator('[data-tab="nav-week-button"]')).toHaveAttribute('aria-current', 'page');
  access = 'anonymous';
  await refresh();
  await expect(bar).toHaveCount(0);
  access = 'member';
  await refresh();
  await expect(bar.locator('[data-tab="nav-week-button"]')).toBeVisible();
});
