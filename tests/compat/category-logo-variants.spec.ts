import {test, expect} from '@playwright/test';

test('category badges use compact LMU assets without changing the original catalog images', async ({page, request}) => {
  await page.goto('/lmu/');
  const badges = await page.evaluate(async () => {
    const {logo} = await import('/front/app/core.mjs');
    const {GAME_CATALOGS} = await import('/shared/catalog.mjs');
    return ['LMP3', 'GT3', 'GTE', 'Hypercar', 'LMP2 WEC'].map(category => {
      const template = document.createElement('template');
      template.innerHTML = logo(category, 'lmu');
      return {
        category,
        src: template.content.querySelector('img')?.getAttribute('src'),
        original: GAME_CATALOGS.lmu.categories[category].image
      };
    });
  });
  const expected = ['P3.webp', 'GT3.webp', 'GTE.webp', 'HC.png', 'LMP2.png'];
  for (const [index, badge] of badges.entries()) {
    expect(badge.original).toBe(expected[index]);
    expect(badge.src).toBe('/images/' + (index < 3 ? 'category-small/' : '') + expected[index]);
    if (index >= 3) continue;
    const image = await request.get(badge.src);
    expect(image.ok()).toBe(true);
    expect((await image.body()).length).toBeLessThanOrEqual(20000);
  }
  const iracing = await page.evaluate(async () => {
    const {logo} = await import('/front/app/core.mjs');
    return logo('GT3', 'iracing');
  });
  expect(iracing).toContain('/images/iracing-gt3.svg');
});

test('LMU class marks omit redundant text, retain distinctions and accessible category names', async ({page}) => {
  await page.goto('/lmu/');
  const result = await page.evaluate(async () => {
    const {badge, eventBadge} = await import('/front/app/core.mjs');
    const {GAME_CATALOGS} = await import('/shared/catalog.mjs');
    const read = html => {
      const template = document.createElement('template');
      template.innerHTML = html;
      const root: any = template.content.firstElementChild,
        copy = root.querySelector('.event-category-copy');
      return {
        text: (copy ? copy.querySelector('strong') : root.querySelector(':scope > span:last-child'))?.textContent?.trim() || '',
        count: copy?.querySelector('small')?.textContent || '',
        alt: root.querySelector('img')?.alt,
        src: root.querySelector('img')?.getAttribute('src'),
        tip: root.title || root.dataset.tip || '',
        mark: root.classList.contains('lmu-category-mark')
      };
    };
    return {
      lmu: Object.keys(GAME_CATALOGS.lmu.categories).map(category => ({
        category,
        original: GAME_CATALOGS.lmu.categories[category].image,
        normal: read(badge(category, 'lmu')),
        compact: read(badge(category, 'lmu', {compact: true})),
        count: read(eventBadge(category, 2, 'lmu'))
      })),
      ir: read(badge('LMP2 P217', 'iracing', {compact: true})),
      unknown: read(badge('Custom class', 'lmu', {compact: true}))
    };
  });
  const expected = {
    Hypercar: ['', 'Hypercar', 'HC.png'],
    'LMP2 ELMS': ['ELMS', 'P2', 'LMP2.png'],
    'LMP2 WEC': ['WEC', 'P2', 'LMP2.png'],
    LMP3: ['', 'LMP3', 'category-small/P3.webp'],
    GT3: ['', 'GT3', 'category-small/GT3.webp'],
    GTE: ['', 'GTE', 'category-small/GTE.webp'],
    Innovative: ['Innovative', '', 'category-small/innovative.webp']
  };
  expect(result.lmu).toHaveLength(Object.keys(expected).length);
  for (const item of result.lmu) {
    const [label, alt, file] = expected[item.category];
    expect(item.original).toBe(file.split('/').pop());
    for (const variant of [item.normal, item.compact, item.count]) {
      expect(variant).toMatchObject({text: label, alt, src: '/images/' + file, mark: true});
      expect(variant.tip).toContain(item.category);
    }
    expect(item.count.count).toBe('2 inscrits');
  }
  expect(result.ir).toMatchObject({text: 'LMP2', mark: false});
  expect(result.unknown).toMatchObject({text: 'Custom class', mark: false});
});
