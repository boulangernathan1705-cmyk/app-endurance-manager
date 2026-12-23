import {test, expect} from '@playwright/test';

test('background refresh outside Time Attack skips its read and calendar return catches up', async ({page}) => {
  let reads = 0,
    sessionReads = 0,
    circuit = 'Ancien circuit',
    allowed = true;
  const month = '2030-11';
  await page.clock.setFixedTime(Date.parse('2030-11-06T09:00:00Z'));
  await page.addInitScript(() => localStorage.setItem('endurance_manager_locale', 'fr'));
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/session') {
      sessionReads++;
      return route.fulfill({
        json: {
          access: 'member',
          user: {id: '1', name: 'Pilote test', communityIntroSeen: true},
          permissions: ['access', 'endurance'],
          community: {id: 'tdz', slug: 'tdz', name: 'Test', appearance: {}},
          crewRequests: [],
          timeAttackPreview: allowed,
          timeAttackLive: allowed
        }
      });
    }
    if (path === '/api/time-attack') {
      reads++;
      return route.fulfill({
        json: {
          month,
          challenges: [{month, sim: 'ams2', car: 'Ultima', circuit, entries: [], photos: [], version: 1}],
          archives: [],
          upcoming: []
        }
      });
    }
    if (['/api/races', '/api/events'].includes(path)) return route.fulfill({json: {events: []}});
    if (path === '/api/participants') return route.fulfill({json: {participants: []}});
    if (path.includes('notifications')) return route.fulfill({json: {notifications: [], unread: 0}});
    return route.fulfill({json: {ok: true}});
  });
  // On phones the actual visible control lives in the bottom tab bar.
  const navigate = async css => {
    const desktop = page.locator('#navigation .' + css);
    const mobile = page.locator('.tab-bar [data-tab="' + css + '"]');
    await desktop.or(mobile).filter({visible: true}).click();
  };
  await page.goto('/lmu/#accueil');
  await expect(page.locator('.ta-home-card')).toContainText('Ancien circuit');
  await navigate('nav-entries-button');
  await expect(page).toHaveURL(/#inscriptions$/);
  const initial = reads,
    sessions = sessionReads;
  circuit = 'Nouveau circuit';
  await page.evaluate(async () => {
    const {refresh} = await import('/front/app/refresh.mjs');
    await refresh({background: true});
    await refresh({background: true});
  });
  expect(reads).toBe(initial);
  expect(sessionReads).toBe(sessions + 2);
  await navigate('nav-week-button');
  await expect(page.locator('.ta-home-card')).toContainText('Nouveau circuit');
  expect(reads).toBe(initial + 1);
  // A regular refresh on the calendar still fetches the complete challenge.
  await page.evaluate(async () => {
    const {refresh} = await import('/front/app/refresh.mjs');
    await refresh({background: true});
  });
  expect(reads).toBe(initial + 2);
  await navigate('nav-entries-button');
  await expect(page).toHaveURL(/#inscriptions$/);
  const beforeDisable = reads;
  allowed = false;
  await page.evaluate(async () => {
    const {refresh} = await import('/front/app/refresh.mjs');
    await refresh({background: true});
  });
  expect(reads).toBe(beforeDisable);
  expect(
    await page.evaluate(async () => {
      const {state} = await import('/front/app/core.mjs');
      return state.timeAttackData;
    })
  ).toBeNull();
  await navigate('nav-week-button');
  await expect(page.locator('.ta-home-card')).toHaveCount(0);
});
