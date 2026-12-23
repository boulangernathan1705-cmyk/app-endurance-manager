import {test, expect} from '@playwright/test';

// The short addresses (Nathan 2026-12-24): a race is /c/<circuit>-<code>, the « Accueil » is « / », and Time Attack has
// its own. The older links, already posted on Discord, still open their page.
const SPA = '9f1c3b7e-52d4-4c0a-8e1b-6a7d90c2f514',
  START = '11111111-1111-4111-8111-111111111111';

async function mock(page, access = 'member') {
  await page.clock.setFixedTime(Date.parse('2030-11-05T09:00:00Z'));
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    let data: any = {ok: true};
    if (url.pathname === '/api/session')
      data = {
        user: access === 'member' ? {id: '111111111111111111', name: 'Max', communityIntroSeen: true} : null,
        access,
        discordReady: true,
        permissions: access === 'member' ? ['access', 'endurance'] : [],
        community: {id: 'test', slug: 'test', name: 'Test', appearance: {}},
        communities: []
      };
    else if (['/api/races', '/api/events'].includes(url.pathname))
      data = {
        events:
          url.searchParams.get('game') === 'iracing'
            ? []
            : [
                {
                  id: SPA,
                  name: '6h de Spa',
                  format: 'endurance',
                  eventType: 'special',
                  categories: ['Hypercar'],
                  circuit: 'spa',
                  durationMinutes: 360,
                  durationHours: 6,
                  version: 1,
                  details: {},
                  departures: [
                    {
                      id: START,
                      date: '2030-11-09',
                      time: '15:00',
                      startsAt: Date.parse('2030-11-09T14:00:00Z'),
                      availability: [],
                      crews: []
                    }
                  ]
                }
              ]
      };
    else if (url.pathname === '/api/participants') data = {participants: []};
    else if (url.pathname.includes('/notifications')) data = {notifications: [], unread: 0};
    return route.fulfill({json: data});
  });
}
const title = page => page.getByRole('heading', {name: '6h de Spa', level: 1});

test('a race opens from its short link and from an older one, and « Back » leaves it', async ({page}) => {
  await mock(page);
  await page.goto('/');
  await expect(page).toHaveURL('/');
  await expect(page.locator('.week-block')).toHaveCount(1);
  await page.goto('/c/spa-9f1c3b');
  await expect(title(page)).toBeVisible();
  await expect(page).toHaveURL('/c/spa-9f1c3b');
  // The circuit of the link was changed since: the code finds the race, which takes its address again.
  await page.goto(`/c/monza-9f1c3b#departure=${START}`);
  await expect(title(page)).toBeVisible();
  await expect(page).toHaveURL(`/c/spa-9f1c3b#departure=${START}`);
  await page.goto('/');
  await page.goto(`/lmu/#event=${SPA}`);
  await expect(title(page)).toBeVisible();
  await expect(page).toHaveURL('/c/spa-9f1c3b');
  await page.goBack();
  await expect(page).toHaveURL('/');
  await expect(page.locator('.week-block')).toHaveCount(1);
});

test('the logo and the calendar change page without loading the site again', async ({page}) => {
  await mock(page);
  await page.goto('/c/spa-9f1c3b');
  await expect(title(page)).toBeVisible();
  await page.evaluate(() => ((window as any).sameDocument = true));
  await page.locator('a.brand-button').click();
  await expect(page).toHaveURL('/');
  await expect(page.locator('.week-block')).toHaveCount(1);
  await page.goBack();
  await expect(title(page)).toBeVisible();
  await expect(page).toHaveURL('/c/spa-9f1c3b');
  expect(await page.evaluate(() => (window as any).sameDocument)).toBe(true);
});

for (const path of ['/lmu/#accueil', '/lmu/#semaine', '/time-attack', '/solo', '/c/spa-ffffff'])
  test(`${path} leads home when older or closed, and « Back » does not come back to it`, async ({page}) => {
    await mock(page);
    await page.goto('/help.html');
    await page.goto(path);
    await expect(page.locator('.week-block, .event-card, .page-title').filter({visible: true}).first()).toBeVisible();
    await expect(page).not.toHaveURL(/#|time-attack|solo|\/c\//);
    await page.goBack();
    await expect(page).toHaveURL(/\/help/);
  });

test('a visitor comes back to the race once signed in', async ({page}) => {
  await mock(page, 'anonymous');
  await page.goto('/c/spa-9f1c3b');
  const login = page.locator('.community-gate .welcome-discord');
  await expect(login).toHaveAttribute('href', '/api/auth/discord?return=' + encodeURIComponent('/c/spa-9f1c3b'));
  await expect(page).toHaveURL('/c/spa-9f1c3b');
});
