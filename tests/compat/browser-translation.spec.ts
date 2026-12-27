import {test, expect} from '@playwright/test';

const RACE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const START = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

// The site is in French only: a foreign pilot reads it through the translation of his browser. Chrome puts every text
// in <font><font>…</font></font>, except under translate="no", and goes on with what the page draws later.
function translateLikeChrome() {
  const translate = (root: Node) => {
    const texts: Text[] = [];
    if (root.nodeType === Node.TEXT_NODE) texts.push(root as Text);
    else {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) texts.push(walker.currentNode as Text);
    }
    for (const text of texts) {
      if (!text.data.trim() || !text.parentElement || text.parentElement.closest('[translate="no"],script,style,textarea,font')) continue;
      const outer: any = document.createElement('font'),
        inner: any = document.createElement('font');
      inner.textContent = `EN ${text.data}`;
      outer.append(inner);
      text.replaceWith(outer);
    }
  };
  translate(document.body);
  new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) if (node.isConnected) translate(node);
  }).observe(document.body, {subtree: true, childList: true});
}

test('the site stays usable once translated by the browser, and names keep their spelling', async ({page}) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const race = {
    id: RACE,
    name: '6h de Spa',
    format: 'endurance',
    circuit: 'spa',
    eventType: 'private',
    categories: ['Hypercar', 'LMGT3'],
    durationHours: 6,
    durationMinutes: 360,
    version: 1,
    departures: [
      {
        id: START,
        date: '2090-10-15',
        time: '14:00',
        // Starts in a minute, so it stays in the current week on a Sunday night too.
        startsAt: Date.now() + 60000,
        endsAt: Date.now() + 21660000,
        availability: [],
        crews: []
      }
    ]
  };
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let data: any = {ok: true};
    if (path === '/api/session')
      data = {
        user: {id: '111111111111111111', name: 'Poulet', role: 'pilot', communityIntroSeen: true},
        permissions: ['access', 'endurance'],
        access: 'member',
        discordReady: true,
        community: {id: 'test', name: 'Test', slug: 'test', appearance: {}},
        communities: []
      };
    if (['/api/events', '/api/races'].includes(path)) data = {events: [race]};
    if (path.includes('notifications')) data = {notifications: [], unread: 0};
    if (path === '/api/participants') data = {participants: []};
    await route.fulfill({contentType: 'application/json', body: JSON.stringify(data)});
  });
  await page.goto('/lmu/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  const open = page.locator(`#app [data-action="open"][data-id="${RACE}"]`).first();
  await expect(open).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.evaluate(translateLikeChrome);
  await expect(page.locator('font').first()).toBeAttached();

  await open.click();
  await expect(page.locator('h1.event-name')).toHaveText('6h de Spa');
  await expect(page.locator('.account-trigger-copy strong')).toHaveText('Poulet');
  await page.locator('#app button[data-action]:visible').filter({hasText: 'M’inscrire'}).first().click();
  const dialog = page.locator('[role="dialog"]:visible').last();
  await expect(dialog).toContainText('EN Étape 1 sur 2');
  await dialog.getByText('EN Toutes', {exact: true}).click();
  await dialog.getByRole('button', {name: 'EN Continuer'}).click();
  await expect(page.locator('[role="dialog"]:visible').last()).toContainText('Étape 2 sur 2');
  expect(errors).toEqual([]);
});
