import {test, expect} from '@playwright/test';

for (const routePath of ['/lmu/', '/iracing/', '/events/']) {
  test('game startup shares the session on ' + routePath, async ({page}) => {
    const sessions = [];
    let release;
    const pending = new Promise(resolve => {
      release = resolve;
    });
    const session = {
      access: 'member',
      user: {id: '1', name: 'Pilote test', communityIntroSeen: true},
      permissions: ['access', 'endurance'],
      community: {id: 'test', name: 'Test', slug: 'test', appearance: {}},
      crewRequests: []
    };
    await page.route('**/api/**', async route => {
      const url = new URL(route.request().url()),
        path = url.pathname;
      if (path === '/api/session') {
        sessions.push(url.search);
        await pending;
        return route.fulfill({json: session});
      }
      if (['/api/races', '/api/events'].includes(path)) return route.fulfill({json: {events: []}});
      if (path === '/api/participants') return route.fulfill({json: {participants: []}});
      if (path.includes('notifications')) return route.fulfill({json: {notifications: [], unread: 0}});
      return route.fulfill({json: {ok: true}});
    });
    try {
      await page.goto(routePath, {waitUntil: 'domcontentloaded'});
      await expect.poll(() => sessions.length).toBe(1);
    } finally {
      release();
    }
    await expect(page.locator('.account-trigger')).toBeVisible();
    await expect(page.locator('.app-initial-loading')).toHaveCount(0);
    expect(sessions).toEqual(['?crewRequests=1']);
    await page.evaluate(async () => {
      const {load} = await import('/front/app/core.mjs');
      await load();
    });
    expect(sessions).toEqual(['?crewRequests=1', '?crewRequests=1']);
  });
}

test('standalone account keeps its ordinary session endpoint', async ({page}) => {
  const sessions = [];
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/session') {
      sessions.push(url.search);
      return route.fulfill({json: {access: 'anonymous', discordReady: true}});
    }
    return route.fulfill({json: {ok: true}});
  });
  await page.goto('/help.html');
  await expect(page.locator('.account-discord-login')).toBeVisible();
  expect(sessions.length).toBeGreaterThan(0);
  expect(sessions.every(search => search === '')).toBe(true);
});

test('account recovers independently if the shared session fails', async ({page}) => {
  const sessions = [];
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/session') {
      sessions.push(url.search);
      if (url.searchParams.has('crewRequests')) return route.fulfill({status: 503, json: {error: 'Service indisponible'}});
      return route.fulfill({json: {access: 'anonymous', discordReady: true}});
    }
    return route.fulfill({json: {ok: true}});
  });
  await page.goto('/lmu/');
  await expect(page.locator('.account-discord-login')).toBeVisible();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  expect(sessions).toContain('?crewRequests=1');
  expect(sessions).toContain('');
});
