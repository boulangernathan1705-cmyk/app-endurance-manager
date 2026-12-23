import {test, expect} from '@playwright/test';
for (const count of [1, 2])
  for (const tdz of [false, true])
    test(`solo header ${tdz ? 'TDZ' : 'SOLO'} ${count} rounds: larger logo and password only for entrants`, async ({page}) => {
      const departure = {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        date: '2090-10-15',
        time: '21:00',
        startsAt: Date.now() + 86400000,
        availability: [],
        crews: []
      };
      const race = {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        name: 'OPEN LMU',
        format: 'solo',
        sim: 'lmu',
        access: 'open',
        circuit: 'portimao',
        durationHours: 1,
        durationMinutes: 60,
        categories: [],
        details: {type: 'OPEN', password: 'test-password'},
        rounds: [
          {circuit: 'portimao', durationMinutes: 40, practice: 5, qualifying: 10, categories: ['GT3'], weather: 'cloud', fuel: 2, tyres: 2},
          {circuit: 'spa', durationMinutes: 40, categories: ['GT3']}
        ],
        departures: [departure],
        version: 1
      };
      race.rounds = race.rounds.slice(0, count);
      await page.route('**/api/**', route => {
        const path = new URL(route.request().url()).pathname;
        let data: any = {ok: true};
        if (path === '/api/session')
          data = {
            user: {id: '111111111111111111', name: 'Nathan', communityIntroSeen: true},
            permissions: ['access', 'endurance', 'manage_races', 'solo_open'],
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
        return Boolean(state.user) && state.participantsLoaded;
      });
      // The app's own first render follows its last request: let it land before drawing the race by hand.
      await page.waitForLoadState('networkidle');
      await page.evaluate(
        async ({race, tdz}) => {
          const {state} = await import('/front/app/core.mjs');
          state.eventTdz = tdz;
          state.manager = true;
          state.events = [race];
          state.currentEventId = race.id;
          const {renderEvent} = await import('/front/app/event-view.mjs');
          renderEvent();
        },
        {race, tdz}
      );
      await expect(page.locator('.race-header .event-access-logo')).toBeVisible();
      await expect(page.locator('.race-side .event-sim-badge')).toBeVisible();
      if (tdz) await expect(page.locator('.race-side .event-access-badge')).toBeVisible();
      const title = await page.locator('.race-head h1').boundingBox(),
        date = await page.locator('.race-date').boundingBox();
      if (tdz && page.viewportSize().width <= 760) {
        const logo = await page.locator('.race-header .event-access-logo').boundingBox();
        expect(title.y).toBeGreaterThanOrEqual(date.y + date.height);
        expect(logo.x).toBeGreaterThan(title.x);
        expect(logo.y).toBeLessThan(title.y + title.height);
        expect(await page.locator('.race-header').evaluate((el: any) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        const share = await page.locator('.race-controls-actions > [data-action="share-event"]').boundingBox();
        const menu = await page.locator('.race-controls .race-actions-menu > summary').boundingBox();
        expect(share.x + share.width).toBeLessThan(menu.x);
      } else expect(Math.abs(title.y - date.y)).toBeLessThan(15);
      await expect(page.locator('.race-header')).not.toContainText('test-password');
      await expect(page.locator('.race-controls-actions > [data-action="share-event"]')).toBeVisible();
      // The settings of each round are on its card, one round or several; the header keeps the date, the start and the stream.
      const cards = page.locator('.solo-round-card');
      await expect(cards).toHaveCount(count);
      await expect(page.locator('.race-header .solo-session-row')).toHaveCount(0);
      await expect(page.locator('.planning-day-head')).toHaveCount(0);
      if (count === 1) {
        await expect(cards.locator('.round-info')).toContainText(/Essais\s*5 min/);
        await expect(cards.locator('.round-info')).toContainText(/Qualifs\s*10 min/);
        await expect(cards.locator('.round-info')).toContainText(/Carburant\s*×2/);
      }
      await page.screenshot({path: `/tmp/solo-${count}-${tdz ? 'tdz' : 'plain'}-${test.info().project.name}.png`, fullPage: true});
      await page.evaluate(async () => {
        const {state} = await import('/front/app/core.mjs');
        state.events[0].departures[0].availability = [
          {id: 'r', mine: true, name: 'Nathan', status: 'whole', roundChoices: [{category: 'GT3'}, {skip: true}]}
        ];
        const {renderEvent} = await import('/front/app/event-view.mjs');
        renderEvent();
      });
      await expect(page.locator('.solo-password-near-entry')).toContainText('test-password');
      await expect(page.locator('.race-header')).not.toContainText('test-password');
    });
