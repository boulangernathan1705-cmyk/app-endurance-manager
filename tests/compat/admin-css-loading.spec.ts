import {test, expect} from '@playwright/test';

test('calendar does not load administration CSS; administration and charter declare it', async ({page, request}) => {
  const paths = [];
  page.on('request', req => paths.push(new URL(req.url()).pathname));
  await page.goto('/lmu/');
  await expect(page.locator('link[rel="stylesheet"][href^="/assets/css/app-"]')).toHaveCount(1);
  await expect(page.locator('link[href*="page-admin"]')).toHaveCount(0);
  expect(paths.filter(path => path.includes('page-admin'))).toEqual([]);
  // Use the built HTML: this check is independent of real account permissions.
  for (const path of ['/members.html', '/charte.html']) {
    const response = await request.get(path);
    expect(response.ok()).toBe(true);
    expect(await response.text()).toMatch(/href="\/assets\/css\/page-admin-[a-f0-9]{24}\.css" data-em-css-fallback="\/page-admin\.css"/);
  }
  const common = await request.get('/app.css');
  const admin = await request.get('/page-admin.css');
  expect(common.ok()).toBe(true);
  expect(admin.ok()).toBe(true);
  expect(await common.text()).not.toContain('/* styles/admin.css */');
  expect(await admin.text()).toContain('.adm-panel[hidden]');
});
