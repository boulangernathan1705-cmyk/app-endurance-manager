import {test, expect} from '@playwright/test';

test('a late background read does not replace a busy view but revoked access is rendered', async ({page}) => {
  let access = 'member';
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/session')
      return route.fulfill({
        json: {
          access,
          user: {id: '1', name: 'Pilote test', communityIntroSeen: true},
          permissions: access === 'member' ? ['access', 'endurance'] : [],
          community: {id: 'test', name: 'Test', slug: 'test', appearance: {}},
          crewRequests: []
        }
      });
    if (['/api/races', '/api/events'].includes(path)) return route.fulfill({json: {events: []}});
    if (path === '/api/participants') return route.fulfill({json: {participants: []}});
    if (path === '/api/notifications') return route.fulfill({json: {notifications: [], unread: 0}});
    return route.fulfill({json: {ok: true}});
  });
  await page.goto('/lmu/#accueil');
  await expect(page.locator('.home-head')).toBeVisible();
  const outcome = await page.evaluate(async () => {
    const {app, state} = await import('/front/app/core.mjs');
    const {refresh} = await import('/front/app/refresh.mjs');
    const first = app.firstChild;
    state.drafts = {pending: {name: 'Saisie en cours'}};
    const result = await refresh({background: true, canRender: () => false});
    return {result, same: app.firstChild === first, draft: state.drafts.pending?.name};
  });
  expect(outcome).toEqual({result: false, same: true, draft: 'Saisie en cours'});
  access = 'anonymous';
  const revoked = await page.evaluate(async () => {
    const {state} = await import('/front/app/core.mjs');
    const {refresh} = await import('/front/app/refresh.mjs');
    const result = await refresh({background: true, canRender: () => false});
    return {result, access: state.access, drafts: Object.keys(state.drafts)};
  });
  expect(revoked).toEqual({result: 'session-changed', access: 'anonymous', drafts: []});
  await expect(page.locator('.home-head')).toHaveCount(0);
});

test('hidden registration dialog does not block background refresh', async ({page}) => {
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/session')
      return route.fulfill({
        json: {
          access: 'member',
          user: {id: '1', name: 'Pilote test', communityIntroSeen: true},
          permissions: ['access', 'endurance'],
          community: {id: 'test', name: 'Test', slug: 'test', appearance: {}},
          crewRequests: []
        }
      });
    if (['/api/races', '/api/events'].includes(path)) return route.fulfill({json: {events: []}});
    if (path === '/api/participants') return route.fulfill({json: {participants: []}});
    if (path === '/api/notifications') return route.fulfill({json: {notifications: [], unread: 0}});
    return route.fulfill({json: {ok: true}});
  });
  await page.goto('/lmu/#accueil');
  await expect(page.locator('.home-head')).toBeVisible();
  const outcome = await page.evaluate(async () => {
    const {app, state} = await import('/front/app/core.mjs');
    const {pilotIsBusy} = await import('/front/app/auto-refresh.mjs');
    state.page = 'event';
    const host = document.createElement('section');
    host.hidden = true;
    host.innerHTML = '<div aria-modal="true" role="dialog">Inscription</div>';
    app.append(host);
    const hidden = pilotIsBusy();
    host.hidden = false;
    const visible = pilotIsBusy();
    host.remove();
    return {hidden, visible};
  });
  expect(outcome).toEqual({hidden: false, visible: true});
});
