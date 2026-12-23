import {test, expect} from '@playwright/test';
test('dev workshop shows prefilled examples when the real calendar is empty and never writes', async ({page}) => {
  let writes = 0;
  await page.route('**/api/**', async route => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    if (req.method() !== 'GET') writes++;
    let data: any = {ok: true};
    if (path === '/api/session')
      data = {
        user: {id: 'manager', name: 'Manager', communityIntroSeen: true},
        access: 'member',
        discordReady: true,
        permissions: ['access', 'endurance', 'crews'],
        community: {id: 'test', slug: 'test', name: 'Test', appearance: {}},
        communities: [],
        crewRequests: []
      };
    if (['/api/races', '/api/events'].includes(path)) data = {events: []};
    if (path === '/api/participants') data = {participants: []};
    if (path.includes('/notifications')) data = {notifications: [], unread: 0};
    await route.fulfill({json: data});
  });
  await page.addInitScript(() => {
    localStorage.setItem('endurance_manager_locale', 'fr');
    document.cookie = 'em_sim=lmu; Path=/';
  });
  await page.goto('/lmu/?crewWorkshop=1#equipages');
  await expect(page.locator('[data-cw-root]')).toBeVisible();
  await expect(page.locator('[data-cw-open]')).toHaveCount(2);
  await page.locator('[data-cw-open]').first().click();
  await expect(page.locator('.cw-pool .cw-pilot')).toHaveCount(5);
  await expect(page.locator('.cw-team')).toHaveCount(3);
  await page.locator('[data-cw-select="cw-demo-spa-alex"]').click();
  const team = page.locator('[data-cw-target="cw-demo-spa-hc1"]');
  const quick = page.locator('.cw-quick [data-cw-add="cw-demo-spa-hc1"]');
  await expect(quick).toContainText('+2h couvertes');
  await quick.click();
  await expect(team.locator('.cw-coverage')).toContainText('6h / 6h');
  await expect(page.locator('.cw-race-head .cw-progress strong')).toHaveText('5/9');
  await page.locator('[data-cw-team-filter]').selectOption('incomplete');
  await expect(page.locator('.cw-team')).toHaveCount(0);
  await page.locator('[data-cw-team-filter]').selectOption('all');
  await expect(page.locator('.cw-team')).toHaveCount(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  expect(writes).toBe(0);
});
