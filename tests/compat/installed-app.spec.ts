import {test, expect} from '@playwright/test';

// The app on the home screen: the phone opens any other address in a small browser over it (Nathan 2026-12-25).
const COMMUNITIES = [
  {id: 'fmt', slug: 'fmt', name: 'FMT', shortName: 'FMT', manageCrews: true, createRaces: true, administer: true},
  {
    id: 'tdz',
    slug: 'tdz',
    name: 'Tondeuz Agazon',
    shortName: 'TDZ',
    manageCrews: true,
    createRaces: true,
    administer: true,
    timeAttack: true
  }
];

test('installed app: another community’s pages open in place, and come back', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  const origin = {fmt: '', tdz: 'https://tdz.site.example'},
    asked = [],
    left = [];
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', {value: true});
    document.cookie = 'em_sim=lmu; Path=/';
  });
  await page.route('https://tdz.site.example/**', route => {
    left.push(route.request().url());
    return route.fulfill({body: 'mini-navigateur'});
  });
  await page.route('**/api/**', route => {
    const {pathname} = new URL(route.request().url()),
      slug = route.request().headers()['x-em-community'] || 'fmt',
      community = COMMUNITIES.find(item => item.slug === slug);
    asked.push(`${slug} ${pathname}`);
    let data: any = {ok: true};
    if (pathname === '/api/session')
      data = {
        user: {id: '111111111111111111', name: 'Max', role: 'admin', communityIntroSeen: true},
        access: 'member',
        permissions: ['access', 'admin', 'create_race', 'crews', 'endurance', ...(slug === 'tdz' ? ['time_attack'] : [])],
        soloRaces: true,
        eventTdz: slug === 'tdz',
        timeAttackPreview: slug === 'tdz',
        timeAttackLive: slug === 'tdz',
        community: {...community, appearance: {accent: slug === 'tdz' ? '#ff7a00' : '#d23b3b', ownBand: true}},
        communities: COMMUNITIES.map(item => ({...item, member: true, url: `${origin[item.slug]}/`, current: item.slug === slug}))
      };
    else if (['/api/events', '/api/races'].includes(pathname)) data = {events: []};
    else if (pathname === '/api/participants') data = {participants: []};
    else if (pathname === '/api/crew-requests') data = {requests: []};
    else if (pathname.startsWith('/api/planning')) data = {drafts: [], models: [], streamers: []};
    else if (pathname.startsWith('/api/time-attack')) data = {current: null, entries: [], archives: [], upcoming: []};
    else if (pathname.includes('notifications')) data = {notifications: [], unread: 0};
    return route.fulfill({json: data});
  });
  await page.goto('/lmu/');
  const here = new URL(page.url()).origin;
  origin.fmt = here;
  await page.reload();
  const bar = page.locator('.tab-bar');
  // The menu is FMT's; TDZ, chosen in the account menu, brings its own.
  await expect(bar.locator('[data-tab="nav-crews-button"]')).toBeVisible();
  await expect(bar.locator('[data-tab="nav-time-attack-button"]')).toHaveCount(0);
  const banner = page.locator('.site-hero .hero-picture');
  await expect(banner).toContainText('FMT');
  expect(asked.every(call => call.startsWith('fmt '))).toBe(true);

  await page.locator('.account-trigger').click();
  await expect(page.locator('.account-admin small')).toHaveText(['FMT', 'TDZ']);
  await page.locator('.account-community', {hasText: 'Tondeuz Agazon'}).click();
  await bar.locator('[data-tab="nav-time-attack-button"]').click();
  await expect(page.locator('.ta-page')).toContainText('Time Attack');
  await expect(banner).toContainText('Tondeuz Agazon');
  expect(page.url()).toBe(`${here}/time-attack`);
  expect(asked).toContain('tdz /api/time-attack');

  // « Équipages » says whose crews these are, and leads to the others.
  await bar.locator('[data-tab="nav-crews-button"]').click();
  const choice = page.locator('.community-switch');
  await expect(choice.locator('[aria-current]')).toHaveText('TDZ');
  asked.length = 0;
  await choice.getByRole('link', {name: 'FMT'}).click();
  await expect(choice.locator('[aria-current]')).toHaveText('FMT');
  expect(new URL(page.url()).origin).toBe(here);
  expect(asked.every(call => call.startsWith('fmt '))).toBe(true);

  await bar.locator('[data-tab="nav-planning-button"]').click();
  await expect(page.locator('.plan-page')).toBeVisible();
  await choice.getByRole('link', {name: 'TDZ'}).click();
  await expect(choice.locator('[aria-current]')).toHaveText('TDZ');
  expect(new URL(page.url()).origin).toBe(here);
  expect(left).toEqual([]);
});

// What sw.ts opens when a notification is touched: ?dans= names the community of its race.
for (const installed of [true, false])
  test(`a notification of another community opens ${installed ? 'inside the installed app' : 'at its address in a browser'}`, async ({
    page
  }) => {
    const asked: string[] = [];
    if (installed) await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', {value: true}));
    await page.route('https://tdz.site.example/**', route => route.fulfill({body: 'Tondeuz'}));
    await page.route('**/api/**', route => {
      const {pathname} = new URL(route.request().url()),
        slug = route.request().headers()['x-em-community'] || 'fmt';
      asked.push(slug);
      const data: Record<string, unknown> = {
        '/api/session': {
          user: {id: '111111111111111111', name: 'Max', role: 'pilot', communityIntroSeen: true},
          access: 'member',
          permissions: ['access', 'endurance'],
          community: {...COMMUNITIES.find(item => item.slug === slug), appearance: {}},
          communities: COMMUNITIES.map(item => ({
            ...item,
            administer: false,
            member: true,
            url: `https://${item.slug}.site.example/`,
            current: item.slug === slug
          }))
        },
        '/api/events': {events: []},
        '/api/races': {events: []},
        '/api/participants': {participants: []}
      };
      return route.fulfill({json: data[pathname] ?? {ok: true}});
    });
    await page.goto('/lmu/?dans=tdz#accueil');
    if (installed) {
      await expect(page.locator('.community-badge')).toContainText('TDZ');
      expect(page.url()).not.toContain('dans=');
      expect(new Set(asked)).toEqual(new Set(['tdz']));
      return;
    }
    await expect(page).toHaveURL('https://tdz.site.example/lmu/#accueil');
    // Its own community: only the address is put right.
    await page.goto('/lmu/?dans=fmt#accueil');
    await expect(page.locator('.community-badge')).toContainText('FMT');
    await expect.poll(() => page.url()).not.toContain('dans=');
  });
