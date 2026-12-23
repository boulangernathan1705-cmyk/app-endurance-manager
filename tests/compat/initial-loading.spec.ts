import {test, expect} from '@playwright/test';

for (const outcome of ['member', 'anonymous', 'error']) {
  test('initial application loading does not flash the footer: ' + outcome, async ({page}) => {
    let release;
    const pending = new Promise(resolve => {
      release = resolve;
    });
    await page.route('**/api/**', async route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/session') {
        await pending;
        if (outcome === 'error') return route.fulfill({status: 503, json: {error: 'Service indisponible'}});
        if (outcome === 'anonymous') return route.fulfill({json: {access: 'anonymous', discordReady: true}});
        return route.fulfill({
          json: {
            access: 'member',
            user: {id: '1', name: 'Pilote test', communityIntroSeen: true},
            permissions: ['access', 'endurance'],
            community: {id: 'test', name: 'Test', slug: 'test', appearance: {}},
            crewRequests: []
          }
        });
      }
      if (['/api/races', '/api/events'].includes(url.pathname)) return route.fulfill({json: {events: []}});
      if (url.pathname === '/api/participants') return route.fulfill({json: {participants: []}});
      if (url.pathname.includes('notifications')) return route.fulfill({json: {notifications: [], unread: 0}});
      return route.fulfill({json: {ok: true}});
    });
    try {
      await page.goto('/lmu/#accueil', {waitUntil: 'domcontentloaded'});
      await expect(page.locator('.app-initial-loading')).toBeVisible();
      await expect(page.locator('#app + .site-footer')).toBeHidden();
    } finally {
      release();
    }
    await expect(page.locator('.app-initial-loading')).toHaveCount(0);
    // The error modal may overlay the footer, but the links must be back in the layout.
    await expect(page.locator('#app + .site-footer')).toBeVisible();
  });
}

test('legal footer remains available with scripting disabled', async ({browser, baseURL}) => {
  const context = await browser.newContext({javaScriptEnabled: false, baseURL});
  try {
    const page = await context.newPage();
    await page.goto('/lmu/');
    await expect(page.locator('#app + .site-footer')).toBeVisible();
  } finally {
    await context.close();
  }
});
