import {test, expect} from '@playwright/test';

test('French pages do not request the English-only dictionaries, English pages still translate', async ({page}) => {
  const english = [];
  page.on('request', request => {
    const p = new URL(request.url()).pathname;
    if (p === '/front/i18n-content.mjs' || p === '/front/i18n-en.mjs') english.push(p);
  });
  await page.goto('/privacy.html');
  await page.evaluate(() => localStorage.setItem('endurance_manager_locale', 'fr'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await expect(page.getByText('2. Données traitées', {exact: true})).toBeVisible();
  expect(english).toHaveLength(0);
  await page.locator('[data-language-toggle]').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByText('2. Data processed', {exact: true})).toBeVisible();
  expect(english).toContain('/front/i18n-en.mjs');
  expect(english).toContain('/front/i18n-content.mjs');
  await page.evaluate(() => {
    const p: any = document.createElement('p');
    p.id = 'dynamic-translation-test';
    p.textContent = '2 h de course ne sont pas encore couvertes.';
    document.body.append(p);
  });
  await expect(page.locator('#dynamic-translation-test')).toHaveText('2 race hours are still not covered.');
  await page.locator('[data-language-toggle]').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await expect(page.getByText('2. Données traitées', {exact: true})).toBeVisible();
  await expect(page.locator('#dynamic-translation-test')).toHaveCount(0);
});
