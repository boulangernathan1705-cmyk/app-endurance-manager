import {test, expect} from '@playwright/test';

const PILOT_ID = '11111111-1111-4111-8111-111111111111';
const MATE_ID = '44444444-4444-4444-8444-444444444444';
const RACE_ID = '22222222-2222-4222-8222-222222222222';
const DEP_ID = '33333333-3333-4333-8333-333333333333';

function sampleEvent(withMine = false) {
  const startsAt = Date.parse('2030-11-08T20:00:00Z');
  return {
    id: RACE_ID,
    name: '6h de Spa',
    sim: 'lmu',
    format: 'endurance',
    eventType: 'private',
    categories: ['Hypercar', 'GT3'],
    circuit: 'spa',
    durationMinutes: 360,
    durationHours: 6,
    version: 1,
    departures: [
      {
        id: DEP_ID,
        date: '2030-11-08',
        time: '21:00',
        startsAt,
        endsAt: startsAt + 21_600_000,
        availability: [
          ...(withMine
            ? [
                {
                  id: 'reg-mine',
                  name: 'Camille',
                  category: 'GT3',
                  cars: ['BMW M4 LMGT3'],
                  carAny: false,
                  status: 'whole',
                  mine: true,
                  canEdit: true,
                  discordLinked: true,
                  participantId: PILOT_ID,
                  version: 1
                }
              ]
            : []),
          {
            id: 'reg-mate',
            name: 'Lucas',
            category: 'Hypercar',
            cars: [],
            carAny: true,
            status: 'whole',
            mine: false,
            canEdit: false,
            discordLinked: true,
            participantId: MATE_ID,
            version: 1
          }
        ],
        crews: [
          {
            id: 'crew-1',
            name: 'Équipage Alpha',
            category: 'Hypercar',
            car: 'Ferrari 499P',
            version: 1,
            registrationIds: ['reg-mate']
          }
        ]
      }
    ]
  };
}

async function mockApp(
  page: import('@playwright/test').Page,
  {
    withMine = false,
    profilePrefs = {simulators: ['lmu'], preferredCategories: ['Hypercar'], preferredCars: {'lmu:Hypercar': 'Ferrari 499P'}}
  } = {}
) {
  let storedProfile = {
    simulators: ['lmu'],
    preferredCategories: ['Hypercar', 'GT3'],
    preferredCars: {'lmu:Hypercar': 'Ferrari 499P'},
    usualSlots: ['weekday_evening'],
    bio: 'Endurance propre et régulière.',
    channelUrl: 'https://twitch.tv/camille'
  };
  await page.clock.setFixedTime(Date.parse('2030-11-06T09:00:00Z'));
  await page.route('**/api/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (path === '/api/session') {
      return route.fulfill({
        json: {
          access: 'member',
          user: {id: 'u1', name: 'Camille', communityIntroSeen: true},
          permissions: ['access', 'endurance'],
          pilotProfile: profilePrefs,
          community: {id: 'test', name: 'Test', slug: 'test', appearance: {}},
          crewRequests: []
        }
      });
    }
    if (path === '/api/pilots/me' && req.method() === 'PUT') {
      storedProfile = JSON.parse(req.postData() || '{}');
      return route.fulfill({json: {ok: true, profile: storedProfile}});
    }
    if (path.startsWith('/api/pilots/')) {
      return route.fulfill({
        json: {
          pilot: {
            participantId: PILOT_ID,
            name: 'Camille',
            isOwn: true,
            canEdit: true,
            communities: [{id: 'test', name: 'Test', shortName: 'TST', logoUrl: null, accent: null}]
          },
          profile: storedProfile,
          upcomingRaces: [
            {
              eventId: RACE_ID,
              name: '6h de Spa',
              sim: 'lmu',
              format: 'endurance',
              circuit: 'spa',
              startsAt: Date.parse('2030-11-08T20:00:00Z'),
              time: '21:00',
              durationMinutes: 360,
              categories: ['Hypercar'],
              crewName: 'Équipage Alpha',
              official: false,
              community: null,
              path: '/c/spa-222222'
            }
          ]
        }
      });
    }
    if (['/api/races', '/api/events'].includes(path)) {
      return route.fulfill({
        json: {
          events: url.searchParams.get('game') === 'iracing' || url.searchParams.get('scope') === 'archived' ? [] : [sampleEvent(withMine)]
        }
      });
    }
    if (path === '/api/notifications') return route.fulfill({json: {notifications: [], unread: 0}});
    return route.fulfill({json: {ok: true, participants: []}});
  });
}

for (const width of [320, 390, 1440]) {
  test(`pilot profile layout has zero overflow and meets typography/logo sizes at ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height: 900});
    await mockApp(page);
    await page.goto('/lmu/#profil');
    await expect(page.locator('.pilot-profile-name')).toHaveText('Camille');
    await expect(page.locator('.pilot-profile-race-flag .track-flag')).toBeVisible();

    const metrics = await page.evaluate(() => {
      const name = document.querySelector('.pilot-profile-name') as HTMLElement;
      const logo = document.querySelector('.pilot-profile-cat-logo .category-logo') as HTMLElement;
      const flag = document.querySelector('.pilot-profile-race-flag .track-flag') as SVGElement;
      return {
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        nameSize: parseFloat(getComputedStyle(name).fontSize),
        logoWidth: logo.getBoundingClientRect().width,
        flagWidth: flag.getBoundingClientRect().width,
        flagHeight: flag.getBoundingClientRect().height
      };
    });
    expect(metrics.overflow).toBeLessThanOrEqual(0);
    expect(metrics.nameSize).toBeGreaterThanOrEqual(width <= 760 ? 24 : 30);
    expect(metrics.logoWidth).toBeGreaterThanOrEqual(27);
    expect(metrics.flagWidth).toBeGreaterThanOrEqual(21);
    expect(metrics.flagHeight).toBeGreaterThanOrEqual(13);
  });
}

test('open Mon profil from account menu, edit preferred car and save', async ({page}) => {
  await page.setViewportSize({width: 1280, height: 900});
  await mockApp(page);
  await page.goto('/lmu/');
  await page.locator('.account-trigger').click();
  await page.getByRole('link', {name: 'Mon profil'}).click();
  await expect(page.locator('.pilot-profile-page')).toBeVisible();

  await page.getByRole('button', {name: 'Modifier mon profil'}).click();
  await page.locator('select[data-profile-car="lmu:GT3"]').selectOption('Porsche 911 GT3 R LMGT3');
  await page.locator('textarea[name="bio"]').fill('Nouvelle bio test.');
  await page.getByRole('button', {name: 'Enregistrer'}).click();

  await expect(page.locator('.pilot-profile-flash')).toContainText('Profil enregistré.');
  await expect(page.locator('.pilot-profile-bio')).toHaveText('Nouvelle bio test.');
  await expect(page.locator('.pilot-profile-categories')).toContainText('911 GT3 R');
});

test('underlined pilot name opens profile from crew card without opening crew modal', async ({page}) => {
  await page.setViewportSize({width: 1280, height: 900});
  await mockApp(page);
  await page.goto(`/lmu/#event=${RACE_ID}`);
  const link = page.locator('[data-crew-line] a.pilot-id-name[data-action="open-pilot"]').first();
  await expect(link).toBeVisible();
  await link.click();
  await expect(page.locator('.pilot-profile-name')).toHaveText('Camille');
  await expect(page.locator('dialog.start-window')).toHaveCount(0);
});

test('endurance registration prefills preferred category & car on new entry, not on edit', async ({page}) => {
  await page.setViewportSize({width: 1280, height: 900});
  await mockApp(page, {withMine: false});
  await page.goto(`/lmu/#event=${RACE_ID}`);
  await page
    .getByRole('button', {name: /S’inscrire|M’inscrire/i})
    .first()
    .click();
  await expect(page.locator('.registration-profile-prefill')).toContainText('Pré-coché depuis ton profil');
  await expect(page.locator('.category-button[data-value="Hypercar"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.entry-car-list button[data-value="Ferrari 499P"]')).toHaveAttribute('aria-pressed', 'true');

  // Existing registration edit must keep its saved category (GT3) and NOT show prefill banner.
  await mockApp(page, {withMine: true});
  await page.goto(`/lmu/#event=${RACE_ID}`);
  await page.locator('.planning-free-pilot').first().click();
  await expect(page.locator('dialog.start-window')).toBeVisible();
  await page
    .locator('dialog.start-window')
    .getByRole('button', {name: /Modifier l’inscription/i})
    .click();
  await expect(page.locator('.registration-profile-prefill')).toHaveCount(0);
  await expect(page.locator('.category-button[data-value="GT3"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.category-button[data-value="Hypercar"]')).toHaveAttribute('aria-pressed', 'false');
});
