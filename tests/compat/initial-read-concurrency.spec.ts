import {test, expect} from '@playwright/test';

test('independent initial reads do not wait for the race response', async ({page}) => {
  const started = new Set();
  let release;
  const pending = new Promise(resolve => {
    release = resolve;
  });
  let participantReads = 0;
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === '/api/session')
      return route.fulfill({
        json: {
          access: 'member',
          user: {id: '1', name: 'Pilote test', communityIntroSeen: true},
          permissions: ['access', 'endurance'],
          community: {id: 'test', name: 'Test', slug: 'test', appearance: {}},
          crewRequests: [],
          timeAttackPreview: true,
          timeAttackLive: true
        }
      });
    if (path === '/api/races' || path === '/api/events') {
      if (url.searchParams.get('game') === 'lmu') {
        started.add('races');
        await pending;
      }
      return route.fulfill({json: {events: []}});
    }
    if (path === '/api/participants') {
      participantReads++;
      started.add('participants');
      return route.fulfill({json: {participants: []}});
    }
    if (path === '/api/time-attack') {
      started.add('time-attack');
      return route.fulfill({json: {challenges: [], archives: [], upcoming: []}});
    }
    if (path.includes('notifications')) return route.fulfill({json: {notifications: [], unread: 0}});
    return route.fulfill({json: {ok: true}});
  });
  try {
    await page.goto('/lmu/#accueil', {waitUntil: 'domcontentloaded'});
    await expect.poll(() => [...started].sort()).toEqual(['races', 'time-attack']);
  } finally {
    release();
  }
  await expect(page.locator('#app > p[role="status"]')).toHaveCount(0);
  expect(participantReads).toBe(0);
  // A later load of the same session still avoids fetching participants.
  await page.evaluate(async () => {
    const {load} = await import('/front/app/core.mjs');
    await load();
  });
  expect(participantReads).toBe(0);
  // Opening a form loads participants once and caches them for the session.
  await page.evaluate(async () => {
    const {ensureParticipants} = await import('/front/app/core.mjs');
    await ensureParticipants();
    await ensureParticipants();
  });
  expect(participantReads).toBe(1);
});

test('anonymous initial load does not fetch private race or participant data', async ({page}) => {
  const reads = [];
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    reads.push(path);
    if (path === '/api/session') return route.fulfill({json: {access: 'anonymous', discordReady: true}});
    return route.fulfill({json: {ok: true}});
  });
  await page.goto('/lmu/');
  await expect(page.locator('.community-gate')).toBeVisible();
  expect(reads.filter(path => ['/api/races', '/api/events', '/api/participants', '/api/time-attack'].includes(path))).toEqual([]);
});
