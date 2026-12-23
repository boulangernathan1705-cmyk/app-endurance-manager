import {test, expect} from '@playwright/test';

for (const [width, asset] of [
  [390, 'endurance-manager-banner-mobile.webp'],
  [1440, 'endurance-manager-banner.webp']
]) {
  test('default banner loads only the appropriate resolution at ' + width, async ({page}) => {
    await page.setViewportSize({width: width as any, height: 844});
    const requests = [];
    page.on('request', req => {
      const path = new URL(req.url()).pathname;
      if (/\/endurance-manager-banner(?:-mobile)?\.webp$/.test(path)) requests.push(path);
    });
    await page.route('**/api/**', route => route.fulfill({json: {access: 'anonymous', discordReady: true}}));
    await page.goto('/lmu/');
    await expect.poll(() => page.locator('.hero-banner').evaluate((img: any) => new URL(img.currentSrc).pathname)).toBe('/images/' + asset);
    await page.waitForLoadState('networkidle');
    expect([...new Set(requests)]).toEqual(['/images/' + asset]);
  });
}

test('a session community banner overrides the mobile picture source', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  const banner = '/images/endurance-manager-logo.webp';
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({
      json:
        path === '/api/session'
          ? {access: 'anonymous', discordReady: true, community: {slug: 'test', name: 'Test', appearance: {bannerUrl: banner}}}
          : {}
    });
  });
  await page.goto('/lmu/');
  await expect(page.locator('source[data-em-mobile-banner]')).toHaveCount(0);
  await expect.poll(() => page.locator('.hero-banner').evaluate((img: any) => new URL(img.currentSrc).pathname)).toBe(banner);
});
