import {test, expect} from '@playwright/test';
import {parisMonth} from '../../shared/season.ts';
const month = parisMonth();
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4////fwAJ+wP9KobjigAAAABJRU5ErkJggg==';
async function fixture(page, {count = 2, pilots = 50, manager = false} = {}) {
  const errors = [],
    calls = [],
    writes = [];
  page.on('pageerror', (e: any) => errors.push(e.message));
  let challenges = ['ams2', 'acrally', 'acc'].slice(0, count).map((sim, index) => ({
    month,
    sim,
    car: 'Voiture de compétition avec un nom particulièrement long',
    circuit: 'Circuit ou rallye au nom particulièrement long pour vérifier le retour à la ligne',
    layout: index === 1 ? 'Spéciale avec un nom très long' : 'Tracé complet',
    dlc: index === 1,
    description: '',
    photos: [],
    version: 1,
    entries: Array.from({length: pilots}, (_, i) => ({
      id: i === 4 ? 'self' : 'pilot-' + i,
      name: i === 4 ? 'Pilote connecté' : 'Pilote ' + i + ' au nom particulièrement long',
      ms: 80500 + i * 123,
      ...(i === 0 ? {avatarUrl: 'https://cdn.discordapp.com/ta-avatar.png'} : {})
    }))
  }));
  await page.route('**/ta-avatar.png', r => r.fulfill({contentType: 'image/png', body: Buffer.from(png, 'base64')}));
  await page.route('**/api/**', async route => {
    const req = route.request(),
      u = new URL(req.url());
    calls.push(u.pathname);
    let data: any = {ok: true};
    if (u.pathname === '/api/session')
      data = {
        user: {id: '111111111111111111', name: 'Pilote connecté', communityIntroSeen: true},
        access: 'member',
        permissions: ['access', ...(manager ? ['time_attack'] : [])],
        soloRaces: true,
        eventTdz: true,
        timeAttackPreview: true,
        timeAttackLive: true,
        community: {id: 'tdz', slug: 'tdz', name: 'TDZ'}
      };
    else if (['/api/events', '/api/races'].includes(u.pathname)) data = {events: []};
    else if (u.pathname === '/api/participants') data = {participants: []};
    else if (u.pathname.includes('notifications')) data = {notifications: [], unread: 0};
    else if (u.pathname.startsWith('/api/time-attack')) {
      if (req.method() === 'POST') {
        const input = req.postDataJSON();
        writes.push(input);
        challenges = challenges.map(c =>
          c.sim === input.sim
            ? {...c, entries: [...c.entries.filter(r => r.id !== 'self'), {id: 'self', name: 'Pilote connecté', ms: input.ms}]}
            : c
        );
      }
      data = u.searchParams.has('sim')
        ? ({...challenges[0], month: '2026-01'} as any)
        : {month, challenges, archives: count ? [{...challenges[0], month: '2026-01'}] : [], upcoming: []};
    }
    await route.fulfill({json: data});
  });
  await page.addInitScript(() => {
    localStorage.setItem('endurance_manager_locale', 'fr');
    document.cookie = 'em_sim=lmu; Path=/';
  });
  await page.goto('/lmu/#time-attack');
  await expect(page.locator('.ta-live')).toBeVisible();
  return {errors, calls, writes};
}
for (const width of [320, 360, 390, 430, 760, 761, 1024, 1440])
  test('complete standings, own strip and tabs at ' + width, async ({page}) => {
    await page.setViewportSize({width, height: 900});
    const {errors, calls} = await fixture(page, {count: 3});
    const towers = page.locator('.ta-tower');
    await expect(towers).toHaveCount(3);
    for (const tower of await towers.all()) {
      // The recap keeps the first ten (the viewer is fifth): the simulator page has all fifty.
      await expect(tower.locator('.ta-row')).toHaveCount(10);
      await expect(tower.locator('.ta-avatar')).toHaveCount(10);
      await expect(tower.locator('.ta-own')).toContainText('Pilote connecté');
      await expect(tower.locator('.ta-avatar').nth(1)).toHaveText('P1');
      await expect(tower.locator('.ta-row').nth(1).locator('.ta-gap')).toHaveText('+0.123');
      await expect(tower.locator('.ta-row').first().locator('.ta-gap')).toHaveText('Meilleur');
      expect(await tower.evaluate((el: any) => getComputedStyle(el).overflowY)).not.toMatch(/auto|scroll/);
      expect(await tower.locator('.ta-poster').evaluate((el: any) => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
    }
    if (process.env.TA_CAPTURES && [390, 1440].includes(width)) {
      await page
        .locator('.ta-simulator-banner')
        .first()
        .evaluate((img: any) => img.decode());
      await page.screenshot({path: process.env.TA_CAPTURES + '/time-attack-' + width + '.png'});
    }
    await expect(towers.first().locator('.ta-avatar img')).toHaveAttribute('src', 'https://cdn.discordapp.com/ta-avatar.png');
    // The primary action sits above the standings, in the own strip.
    const submit = page.locator('.ta-me .ta-submit');
    expect(
      await submit.evaluate(
        (el: any) => el.getBoundingClientRect().bottom <= document.querySelector('.ta-tower').getBoundingClientRect().top
      )
    ).toBeTruthy();
    await expect(page.locator('.ta-me-cell')).toHaveCount(3);
    const tabTops = await page
      .locator('.ta-tabs > button')
      .evaluateAll(buttons => buttons.filter(b => b.getClientRects().length).map(b => Math.round(b.getBoundingClientRect().top)));
    expect(new Set(tabTops).size).toBe(1);
    const requestCount = calls.filter(p => p === '/api/time-attack').length;
    await towers.nth(1).getByRole('button', {name: 'Voir les 50 pilotes'}).click();
    await expect(page.locator('.ta-sim')).toHaveCount(1);
    await expect(page.locator('.ta-rows-full .ta-row')).toHaveCount(50);
    await expect(page.locator('.ta-tabs [aria-pressed=true]')).toBeFocused();
    expect(calls.filter(p => p === '/api/time-attack').length).toBe(requestCount);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    expect(await page.locator('.ta-live').evaluate((el: any) => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
    expect(errors).toEqual([]);
  });
for (const [count, pilots] of [
  [0, 0],
  [1, 0],
  [1, 1],
  [2, 8]
])
  test('challenge count ' + count + ' and pilots ' + pilots, async ({page}) => {
    const {errors} = await fixture(page, {count, pilots});
    await expect(page.locator('.ta-tower')).toHaveCount(count);
    if (!count) await expect(page.locator('.ta-live')).toContainText('Aucun combo publié');
    else {
      await expect(page.locator('.ta-row:not(.ta-ghost)')).toHaveCount(count * pilots);
      if (!pilots) {
        await expect(page.locator('.ta-empty')).toContainText('Ouvre le bal');
        await expect(page.locator('.ta-ghost')).toHaveCount(count);
      }
    }
    await expect(page.getByRole('button', {name: 'Gestion', exact: true})).toHaveCount(0);
    expect(errors).toEqual([]);
  });
test('entry, automatic formatting, improvement and read-only archives', async ({page}) => {
  const {writes, errors} = await fixture(page);
  await page.locator('[data-ta-live-view="sim:ams2"]').first().click();
  const sim = page.locator('.ta-sim');
  await sim.getByRole('button', {name: 'Améliorer mon chrono'}).click();
  await expect(sim.locator('[data-ta-lap]')).toBeFocused();
  await sim.locator('[data-ta-lap]').fill('120500');
  await expect(sim.locator('[data-ta-lap]')).toHaveValue('1:20.500');
  await sim.getByRole('button', {name: 'Enregistrer', exact: true}).click();
  await expect(sim.locator('.ta-own .ta-time')).toHaveText('1:20.500');
  await expect(page.locator('.ta-message')).toContainText('Chrono amélioré');
  await sim.getByRole('button', {name: 'Améliorer mon chrono'}).click();
  await sim.locator('[data-ta-lap]').fill('119000');
  await sim.getByRole('button', {name: 'Enregistrer', exact: true}).click();
  await expect(sim.locator('.ta-own .ta-time')).toHaveText('1:19.000');
  expect(writes.map(w => w.ms)).toEqual([80500, 79000]);
  await page.getByRole('button', {name: 'Archives', exact: true}).click();
  await expect(page.locator('.ta-tower')).toHaveCount(1);
  await expect(page.locator('.ta-archive-note')).toContainText('lecture seule');
  await expect(page.locator('.ta-submit')).toHaveCount(0);
  await expect(page.locator('.ta-ghost')).toHaveCount(0);
  expect(errors).toEqual([]);
});
