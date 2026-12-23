import {test, expect} from '@playwright/test';
import {createHash} from 'node:crypto';

test('common stylesheet is content-addressed, byte-identical to the fallback and cached independently', async ({page, request}) => {
  await page.goto('/lmu/');
  const link = page.locator('link[rel="stylesheet"][href^="/assets/css/app-"]');
  await expect(link).toHaveCount(1);
  const href = await link.getAttribute('href');
  expect(href).toMatch(/^\/assets\/css\/app-[a-f0-9]{24}\.css$/);
  const [versioned, alias] = await Promise.all([request.get(href), request.get('/app.css')]);
  expect(versioned.ok()).toBe(true);
  expect(alias.ok()).toBe(true);
  const content = await versioned.body();
  expect(content.equals(await alias.body())).toBe(true);
  expect(href).toBe('/assets/css/app-' + createHash('sha256').update(content).digest('hex').slice(0, 24) + '.css');
  expect(versioned.headers()['cache-control']).toContain('max-age=2592000');
  expect(versioned.headers()['cache-control']).toContain('immutable');
  expect(alias.headers()['cache-control'] || '').not.toContain('immutable');
  await expect.poll(() => link.evaluate((el: any) => Boolean(el.sheet))).toBe(true);
});

test('missing fingerprinted stylesheet retries the stable alias once', async ({page}) => {
  const paths = [];
  page.on('request', req => {
    const path = new URL(req.url()).pathname;
    if (path.endsWith('.css')) paths.push(path);
  });
  await page.route('**/assets/css/app-*.css', route => route.fulfill({status: 404, contentType: 'text/plain', body: 'missing'}));
  await page.goto('/lmu/');
  const link = page.locator('link[rel="stylesheet"][href="/app.css"]');
  await expect(link).toHaveCount(1);
  await expect.poll(() => link.evaluate((el: any) => Boolean(el.sheet))).toBe(true);
  expect(paths.filter(path => path === '/app.css')).toHaveLength(1);
});

test('a page script removed by a deployment reloads the page once, never in a loop', async ({page}) => {
  let missing = 1,
    asked = 0;
  await page.route('**/assets/js/page-*.js', route => {
    asked++;
    return asked <= missing ? route.fulfill({status: 404, contentType: 'text/plain', body: 'missing'}) : route.continue();
  });
  await page.goto('/privacy.html');
  await expect(page.locator('[data-language-toggle]')).toBeVisible();
  expect(asked).toBe(2);
  missing = Infinity;
  asked = 0;
  await page.evaluate(() => sessionStorage.clear());
  await page.goto('/privacy.html');
  await expect.poll(() => asked).toBe(2);
  await page.waitForTimeout(500);
  expect(asked).toBe(2);
});
