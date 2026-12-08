import {test,expect} from '@playwright/test';

test('French pages do not request the English-only dictionary, English pages still translate',async({page})=>{
  const extended=[];
  page.on('request',request=>{if(new URL(request.url()).pathname==='/front/i18n-content.mjs')extended.push(request.url());});
  await page.goto('/privacy.html');
  await page.evaluate(()=>localStorage.setItem('endurance_manager_locale','fr'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang','fr');
  await expect(page.getByText('2. Données traitées',{exact:true})).toBeVisible();
  expect(extended).toHaveLength(0);
  await page.locator('[data-language-toggle]').click();
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await expect(page.getByText('2. Data processed',{exact:true})).toBeVisible();
  expect(extended.length).toBeGreaterThan(0);
  await page.evaluate(()=>{
    const p=document.createElement('p');
    p.id='dynamic-translation-test';
    p.textContent='2 h de course ne sont pas encore couvertes.';
    document.body.append(p);
  });
  await expect(page.locator('#dynamic-translation-test')).toHaveText('2 race hours are still not covered.');
  await page.locator('[data-language-toggle]').click();
  await expect(page.locator('html')).toHaveAttribute('lang','fr');
  await expect(page.getByText('2. Données traitées',{exact:true})).toBeVisible();
  await expect(page.locator('#dynamic-translation-test')).toHaveCount(0);
});
