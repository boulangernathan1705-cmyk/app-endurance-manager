import {test, expect} from '@playwright/test';

// An event in several rounds (Nathan 2026-11-01): one entry block at the top, then a card per round with its pilots.
const pilot = (id, name, extra = {}) => ({id, name, status: 'whole', category: 'GT3', ...extra});
for (const width of [1366, 390])
  test(`one entry block for an event in two rounds at ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height: 1000});
    const departure = {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      date: '2090-10-15',
      time: '21:00',
      startsAt: Date.now() + 86400000,
      crews: [],
      availability: [pilot('p1', 'Sara Lopes'), pilot('p2', 'Nico Varga'), pilot('p3', 'Jules Martin')]
    };
    const race = {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      name: 'Sprint GT3 du jeudi',
      format: 'solo',
      sim: 'lmu',
      access: 'open',
      circuit: 'imola',
      durationHours: 1,
      durationMinutes: 50,
      categories: ['GT3'],
      capacity: 12,
      details: {type: 'OPEN'},
      rounds: [
        {circuit: 'imola', durationMinutes: 25, categories: ['GT3']},
        {circuit: 'spa', durationMinutes: 25, categories: ['GT3']}
      ],
      departures: [departure],
      version: 1
    };
    const sent: any[] = [],
      others = departure.availability;
    await page.route('**/api/**', route => {
      // Entered: the race comes back with the pilot on the rounds he chose.
      if (route.request().method() === 'POST' && route.request().url().endsWith('/registrations')) {
        sent.push(route.request().postDataJSON());
        departure.availability = [...others, pilot('me', 'Nathan', {mine: true, roundChoices: sent[0].choices})];
      }
      const path = new URL(route.request().url()).pathname;
      let data: any = {ok: true};
      if (path === '/api/session')
        data = {
          user: {id: '111111111111111111', name: 'Nathan', communityIntroSeen: true},
          permissions: ['access', 'endurance', 'solo_open'],
          access: 'member',
          discordReady: true,
          community: {id: 'alpha', slug: 'alpha', name: 'Alpha', modules: {soloRaces: true}},
          communities: []
        };
      else if (['/api/events', '/api/races'].includes(path)) data = {events: [race]};
      else if (path.includes('notifications')) data = {notifications: [], unread: 0};
      return route.fulfill({contentType: 'application/json', body: JSON.stringify(data)});
    });
    await page.goto('/lmu/');
    await page.waitForFunction(async () => {
      const {state} = await import('/front/app/core.mjs');
      return Boolean(state.user) && state.loaded;
    });
    // The app's own first render follows its last request: let it land before drawing the race by hand.
    await page.waitForLoadState('networkidle');
    const show = async availability =>
      page.evaluate(
        async ({race, availability}) => {
          const {state} = await import('/front/app/core.mjs');
          race.departures[0].availability = availability;
          state.events = [race];
          state.currentEventId = race.id;
          const {renderEvent} = await import('/front/app/event-view.mjs');
          renderEvent();
        },
        {race, availability}
      );
    await show(departure.availability);
    const block = page.locator('.solo-entry-block');
    await expect(block).toHaveCount(1);
    await expect(block).toContainText('3 / 12 places prises');
    await expect(block).toContainText('Une ou plusieurs manches');
    // A card per round, each with its pilots and its circuit; the date is in the header only.
    const cards = page.locator('.solo-round-card');
    await expect(cards).toHaveCount(2);
    await expect(cards.locator('[data-action]')).toHaveCount(0);
    await expect(cards.nth(0).locator('.solo-entry')).toHaveCount(3);
    await expect(cards.nth(1).locator('.solo-entry')).toHaveCount(3);
    const tabs = page.locator('.solo-round-tabs .planning-tab');
    if (width === 390) {
      await expect(tabs).toHaveCount(2);
      await expect(tabs.nth(0)).toBeVisible();
      await expect(cards.nth(0)).toBeVisible();
      await expect(cards.nth(1)).toBeHidden();
      await tabs.nth(1).click();
      await expect(cards.nth(0)).toBeHidden();
      await expect(cards.nth(1)).toBeVisible();
      await tabs.nth(0).click();
      await expect(cards.nth(0)).toBeVisible();
    } else {
      await expect(page.locator('.solo-round-tabs')).toBeHidden();
      await expect(cards.nth(0)).toBeVisible();
      await expect(cards.nth(1)).toBeVisible();
    }
    expect(
      await cards
        .nth(1)
        .locator('.solo-round-card-head')
        .evaluate(el => getComputedStyle(el).backgroundImage)
    ).toBe('none');
    await expect(cards.nth(1).locator('.solo-round-card-head')).toContainText('Spa-Francorchamps');
    await expect(cards.nth(1).locator('.solo-round-chips')).toContainText(/Course\s*·\s*25 min/);
    await expect(page.locator('.planning-day-head')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    // Entering: one screen, both rounds ticked. Unticking them all is said in the window, nothing is sent.
    await block.locator('[data-action="my-registration"]').click();
    const sheet = page.locator('.registration-sheet');
    const rounds = sheet.locator('[name="soloRound"]');
    await expect(rounds).toHaveCount(2);
    await expect(rounds.nth(1)).toBeChecked();
    // The window takes the focus on its title one frame after it opens: the keyboard comes after.
    await expect(sheet.locator('h2[tabindex]')).toBeFocused();
    await rounds.nth(1).press('Space');
    await expect(rounds.nth(1)).toBeFocused();
    await expect(sheet.locator('.registration-round').nth(1)).toContainText('Je ne la fais pas');
    await sheet.locator('.registration-round-head').nth(0).click();
    await sheet.getByRole('button', {name: 'M’inscrire'}).click();
    await expect(sheet.locator('.registration-step-error')).toHaveText('Choisis au moins une manche.');
    expect(sent).toHaveLength(0);
    await sheet.locator('.registration-round-head').nth(0).click();
    await sheet.getByRole('button', {name: 'M’inscrire'}).click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].choices).toEqual([{category: 'GT3', cars: [], carAny: true}, {skip: true}]);
    // Entered on the first round only: in its list, not in the other one. The withdrawal is asked in the page.
    await expect(block).toContainText('✓ Inscrit à la manche 1');
    await expect(cards.nth(0).locator('.solo-entry.is-mine')).toHaveCount(1);
    await expect(cards.nth(1).locator('.solo-entry.is-mine')).toHaveCount(0);
    if (width === 390) {
      await expect(tabs.nth(0).locator('.planning-tab-mine')).toHaveCount(1);
      await expect(tabs.nth(1).locator('.planning-tab-mine')).toHaveCount(0);
    }
    await block.locator('[data-action="delete-registration"]').click();
    const confirm = page.locator('dialog.confirm-dialog');
    await expect(confirm).toContainText('Te désinscrire ?');
    await confirm.getByRole('button', {name: 'Annuler'}).click();
    await expect(confirm).toHaveCount(0);
    // A category to choose: said under its round when it is missing.
    race.rounds[1].categories = ['GT3', 'Hypercar'];
    departure.availability = others;
    await show(others);
    await block.locator('[data-action="my-registration"]').click();
    await sheet.getByRole('button', {name: 'M’inscrire'}).click();
    await expect(sheet.locator('.registration-round').nth(1).locator('.registration-step-error')).toHaveText('Choisis une catégorie.');
    await sheet.locator('[data-action="solo-category"][data-value="Hypercar"]').click();
    await expect(sheet.locator('[data-value="Hypercar"]')).toHaveAttribute('aria-pressed', 'true');
  });
