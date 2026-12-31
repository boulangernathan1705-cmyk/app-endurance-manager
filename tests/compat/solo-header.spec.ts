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
        return Boolean(state.user) && state.loaded;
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
      // The header of every race: its simulator and type, the date, the title, the logo on the right, the menu in the corner.
      await expect(page.locator('.race-header .endurance-card-label')).toHaveText(tdz ? 'OPENLMU' : 'EventLMU');
      const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
      const header = await box('.race-header'),
        title = await box('.race-head h1'),
        date = await box('.race-date'),
        logo = await box('.race-header .event-access-logo'),
        menu = await box('.race-controls .race-actions-menu > summary');
      expect(title.y).toBeGreaterThanOrEqual(date.y + date.height);
      expect(logo.x).toBeGreaterThan(title.x);
      expect(menu.y).toBeGreaterThanOrEqual(header.y);
      expect(menu.y + menu.height).toBeLessThanOrEqual(header.y + header.height);
      expect(await page.locator('.race-header').evaluate((el: any) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      await expect(page.locator('.race-header')).not.toContainText('test-password');
      // « Partager »: next to the menu, inside it on a narrow header, as on the endurances.
      if (page.viewportSize()!.width <= 1000) await page.locator('.race-actions-menu > summary').click();
      await expect(page.locator('.race-controls [data-action="share-event"]:visible')).toHaveCount(1);
      // One round: circuit and compact chips live in the header; multi-round events put compact chips on each card without a photo.
      const cards = page.locator('.solo-round-card');
      await expect(cards).toHaveCount(count);
      await expect(page.locator('.race-header .solo-session-row')).toHaveCount(0);
      await expect(page.locator('.planning-day-head')).toHaveCount(0);
      if (count === 1) {
        await expect(cards.locator('.solo-round-card-head')).toHaveCount(0);
        await expect(page.locator('.race-header .solo-round-chips')).toContainText(/Essais\s*·\s*5 min/);
        await expect(page.locator('.race-header .solo-round-chips')).toContainText(/Qualifs\s*·\s*10 min/);
        await expect(page.locator('.race-header .solo-round-chips')).toContainText(/Carburant\s*·\s*×2/);
      } else {
        await expect(page.locator('.race-header .solo-round-chips')).toHaveCount(0);
        await expect(cards.locator('.solo-round-card-head')).toHaveCount(count);
        await expect(cards.first().locator('.solo-round-chips')).toContainText(/Essais\s*·\s*5 min/);
        expect(
          await cards
            .first()
            .locator('.solo-round-card-head')
            .evaluate(el => getComputedStyle(el).backgroundImage)
        ).toBe('none');
      }
      await expect(page.locator('.solo-entry-password')).toHaveCount(0);
      await expect(page.locator('body')).not.toContainText('test-password');
      await page.screenshot({path: `/tmp/solo-${count}-${tdz ? 'tdz' : 'plain'}-${test.info().project.name}.png`, fullPage: true});
      await page.evaluate(async () => {
        const {state} = await import('/front/app/core.mjs');
        state.events[0].departures[0].availability = [
          {id: 'r', mine: true, name: 'Nathan', status: 'whole', roundChoices: [{category: 'GT3'}, {skip: true}]}
        ];
        const {renderEvent} = await import('/front/app/event-view.mjs');
        renderEvent();
      });
      const passBox = page.locator('.solo-entry-block.is-mine .solo-entry-password');
      await expect(passBox).toBeVisible();
      await expect(passBox.locator('.solo-entry-password-value')).toHaveText('••••••••');
      await expect(page.locator('.solo-password-near-entry')).toHaveCount(0);
      await expect(page.locator('body')).not.toContainText('test-password');
      await passBox.locator('[data-action="solo-password-toggle"]').click();
      await expect(passBox.locator('.solo-entry-password-value')).toHaveText('test-password');
      await expect(passBox.locator('[data-action="solo-password-toggle"]')).toHaveText('Masquer');
      await passBox.locator('[data-action="solo-password-toggle"]').click();
      await expect(passBox.locator('.solo-entry-password-value')).toHaveText('••••••••');
      await passBox.locator('[data-action="solo-password-copy"]').click();
      await expect(passBox.locator('[data-action="solo-password-copy"]')).toHaveText('Copié ✓');
      await expect(page.locator('.race-header')).not.toContainText('test-password');
    });
