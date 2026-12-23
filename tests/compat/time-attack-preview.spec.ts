import {test, expect} from '@playwright/test';
import {weekStart} from '../../front/week-days.ts';

// One width per layout the test checks: side by side (2560), the 1536 case, between 980 and 1280, just above the
// phone limit (760), phone, smallest phone.
for (const width of [2560, 1536, 1024, 768, 390, 320])
  test('TDZ Time Attack dev preview at ' + width + 'px', async ({page}) => {
    // The whole home, Time Attack and calendar tour: at the widest screen on the emulated iPhone it passes 30 s on a busy runner.
    test.setTimeout(60000);
    await page.setViewportSize({width, height: 900});
    const errors = [],
      writes = [];
    const oldStart = (weekStart(Date.now(), -1) + 1) * 86400000 + 18 * 3600000;
    const oldRace = {
      id: 'review-demo',
      name: 'Sprint test terminé',
      format: 'solo',
      eventType: 'private',
      sim: 'lmu',
      circuit: 'monza',
      access: 'open',
      durationMinutes: 45,
      durationHours: 1,
      categories: ['GT3'],
      details: {type: 'OPEN'},
      communityId: 'test',
      departures: [
        {
          id: 'review-start',
          date: new Date(oldStart).toISOString().slice(0, 10),
          time: '19:00',
          startsAt: oldStart,
          availability: [],
          crews: []
        }
      ]
    };
    const currentWeek = weekStart(Date.now());
    const busyRaces = Array.from({length: 7}, (_, i) => {
      const start =
        i === 0 ? Math.min((currentWeek + i) * 86400000 + 18 * 3600000, Date.now() - 1000) : (currentWeek + i) * 86400000 + 18 * 3600000;
      const solo = i % 2 === 0;
      const track = ['monza', 'spa', 'fuji', 'iracing-daytona', 'imola', 'le-mans', 'portimao'][i];
      return {
        ...oldRace,
        id: 'busy-' + i,
        name: i % 2 === 0 ? 'Événement de démonstration particulièrement long ' + i : 'Endurance ' + i,
        format: solo ? 'solo' : 'endurance',
        sim: track.startsWith('iracing-') ? 'iracing' : 'lmu',
        circuit: track,
        details: solo ? {type: 'OPEN'} : {},
        durationHours: 2,
        durationMinutes: solo ? 45 : 120,
        departures: [{...oldRace.departures[0], id: 'busy-start-' + i, date: new Date(start).toISOString().slice(0, 10), startsAt: start}]
      };
    });
    // Next week, a pilot without a crew: « Équipages à former » only shows when there is something to do.
    const waitingStart = (currentWeek + 8) * 86400000 + 18 * 3600000;
    const waitingRace = {
      ...oldRace,
      id: 'waiting',
      name: 'Endurance à préparer',
      format: 'endurance',
      details: {},
      departures: [
        {
          ...oldRace.departures[0],
          id: 'waiting-start',
          date: new Date(waitingStart).toISOString().slice(0, 10),
          startsAt: waitingStart,
          availability: [{id: 'alone', participantId: 'leo', name: 'Leo', category: 'GT3', status: 'whole', cars: []}]
        }
      ]
    };
    page.on('pageerror', (error: any) => errors.push(error.message));
    await page.route('**/api/**', route => {
      const request = route.request(),
        url = new URL(request.url());
      if (request.method() !== 'GET' && url.pathname.includes('time-attack')) writes.push(url.pathname);
      let data: any = {ok: true};
      if (url.pathname === '/api/session')
        data = {
          user: {id: '111111111111111111', name: 'Pilote test', communityIntroSeen: true},
          access: 'member',
          permissions: ['access', 'admin', 'crews'],
          eventReviews: true,
          soloRaces: true,
          eventTdz: true,
          timeAttackPreview: true,
          combos: true,
          community: {id: 'test', slug: 'test', name: 'Test', appearance: {logoUrl: '/not-tdz-logo.png'}},
          communities: [
            {id: 'test', slug: 'test', logoUrl: '/not-tdz-logo.png'},
            {id: 'tdz', slug: 'tdz', logoUrl: '/tdz-test-logo.png'}
          ]
        };
      else if (['/api/events', '/api/races'].includes(url.pathname))
        data = {
          events:
            url.searchParams.get('scope') === 'archived'
              ? url.searchParams.get('game') === 'lmu'
                ? [oldRace]
                : []
              : [...busyRaces, waitingRace].filter(
                  r => (r.circuit.startsWith('iracing-') ? 'iracing' : 'lmu') === (url.searchParams.get('game') || 'lmu')
                )
        };
      else if (['/api/event-reviews/feed', '/api/event-reviews/summaries'].includes(url.pathname)) {
        const items = [
          {
            id: 'review-demo',
            name: 'Sprint test',
            game: 'lmu',
            opensAt: oldStart,
            activity: Date.now() - 3600000,
            average: 4.5,
            count: 4,
            comments: 3,
            canRead: true,
            preview: {author: 'Pilote test', text: 'Belle course !'}
          },
          {
            id: 'busy-0',
            name: busyRaces[0].name,
            game: 'lmu',
            opensAt: busyRaces[0].departures[0].startsAt,
            activity: Date.now() - 3600000,
            average: 4.6,
            count: 5,
            comments: 7,
            canRead: true
          }
        ];
        if (url.pathname.endsWith('/summaries')) {
          const ids = (url.searchParams.get('ids') || '').split(',');
          data = {items: items.filter(item => ids.includes(item.id) && item.opensAt <= Date.now()), more: false};
        } else
          data = {items: items.filter(item => url.searchParams.get('mode') !== 'comments' || item.preview), more: false, nextOffset: 0};
      } else if (url.pathname === '/api/participants') data = {participants: []};
      else if (url.pathname.includes('notifications')) data = {notifications: [], unread: 0};
      return route.fulfill({contentType: 'application/json', body: JSON.stringify(data)});
    });
    await page.addInitScript(() => {
      document.cookie = 'em_sim=lmu; Path=/';
    });
    await page.route('**/tdz-test-logo.png', route =>
      route.fulfill({
        contentType: 'image/png',
        body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR2kAAAAASUVORK5CYII=', 'base64')
      })
    );
    await page.goto('/lmu/#time-attack');
    await expect(page.locator('.ta-hero')).toContainText('Cadwell Park');
    await expect(page.locator('.ta-deadline')).toBeVisible();
    await expect(page.locator('.ta-line:not(.ta-table-head)')).toHaveCount(12);
    await expect(page.locator('.ta-podium, .ta-reference, .ta-prev')).toHaveCount(0);
    await expect(page.locator('.ta-mark .ta-academy')).toContainText('TONDEUZ AGAZON Driver Academy');
    await expect(page.locator('.ta-academy .ta-community-logo')).toHaveAttribute('src', '/tdz-test-logo.png');
    await expect(page.locator('.ta-table-head [role=columnheader]')).toHaveText(['Pos.', 'Pilote', 'Chrono', 'Écart leader']);
    await expect(page.locator('.ta-line:not(.ta-table-head)').nth(1).locator('.ta-gap')).toHaveText('+0.099');
    const [hero, board] = await Promise.all([page.locator('.ta-hero').boundingBox(), page.locator('.ta-board').boundingBox()]);
    if (width >= 980) {
      expect(board.x).toBeGreaterThan(hero.x + hero.width - 1);
      expect(Math.abs(board.y - hero.y)).toBeLessThan(3);
    } else {
      expect(board.y).toBeGreaterThan(hero.y + hero.height - 1);
    }
    await page.getByRole('button', {name: 'Ajouter mon chrono', exact: true}).click();
    await expect(page.locator('#ta-lap')).toHaveAttribute('inputmode', 'numeric');
    await page.locator('#ta-lap').pressSequentially('120500');
    await expect(page.locator('#ta-lap')).toHaveValue('1:20.500');
    await page.locator('#ta-lap').press('Backspace');
    await expect(page.locator('#ta-lap')).toHaveValue('1:20.50');
    await page.locator('#ta-lap').pressSequentially('0');
    await expect(page.locator('#ta-lap')).toHaveValue('1:20.500');
    await page.getByRole('button', {name: 'Enregistrer', exact: true}).click();
    await expect(page.locator('.ta-line:not(.ta-table-head)').first()).toContainText('Pilote test');
    await expect(page.locator('.ta-line:not(.ta-table-head)').first()).toContainText('1:20.500');
    await expect(page.locator('.ta-line:not(.ta-table-head)').nth(1).locator('.ta-gap')).toHaveText('+0.317');
    await page.getByRole('button', {name: 'Améliorer mon chrono', exact: true}).click();
    await page.locator('#ta-lap').fill('160000');
    await page.getByRole('button', {name: 'Enregistrer', exact: true}).click();
    await expect(page.locator('#ta-lap')).toHaveValue('1:60.000');
    await page.locator('#ta-lap').fill('1:24.000');
    await expect(page.locator('#ta-lap')).toHaveValue('1:24.000');
    await page.getByRole('button', {name: 'Enregistrer', exact: true}).click();
    await expect(page.locator('.ta-own')).toContainText('1:20.500');
    await page.getByRole('button', {name: 'Archives', exact: true}).click();
    await expect(page.locator('.ta-line:not(.ta-table-head)')).toHaveCount(12);
    await expect(page.locator('.ta-own')).toHaveCount(0);
    await expect(page.locator('[data-ta-archive]')).toHaveValue('2026-09');
    await expect(page.locator('[data-ta-open]')).toHaveCount(0);
    await page.getByRole('button', {name: 'Défi du mois', exact: true}).click();
    await expect(page.locator('.ta-own')).toContainText('1:20.500');
    expect(await page.locator('.ta-page').evaluate((el: any) => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBeTruthy();
    if (width <= 760) {
      const bar = page.locator('.tab-bar');
      await expect(bar).toBeVisible();
      expect(await bar.evaluate((el: any) => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
    }
    await page.goto('/lmu/#accueil');
    await expect(page.locator('.home-side .ta-home-card')).toContainText('Cadwell Park');
    await expect(page.locator('.ta-home-card')).toContainText('TIME ATTACK');
    await expect(page.locator('#after-race')).toContainText('Sprint test');
    await expect(page.locator('.home-crews-box')).toBeVisible();
    await page.locator('[data-action="week-filter"][data-filter="all"]').click();
    await expect(page.locator('.week-grid .week-block')).toHaveCount(7);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBeTruthy();
    const social = page.locator('.week-grid [data-review-card-id="busy-0"] .after-race-card-link');
    await expect(social).toBeVisible();
    await expect(social.locator('.review-social-score')).toContainText('4,6');
    await expect(social.locator('.review-social-count')).toHaveText('(5)');
    await expect(social.locator('.review-social-comments')).toContainText('7');
    await expect(social).toHaveAttribute('href', '/lmu/#event=busy-0&view=reviews');
    await expect(page.locator('.week-grid .after-race-card-link')).toHaveCount(1);
    if (width > 760) {
      const geometry = await page.locator('.week-grid .week-block[data-week-simple="true"]').evaluateAll(cards =>
        cards.map((card: any) => {
          const r = card.getBoundingClientRect(),
            body = card.querySelector('.week-block-body').getBoundingClientRect(),
            panel = card.querySelector('.endurance-card-head,.week-block-head').getBoundingClientRect();
          const style = getComputedStyle(card);
          // The design height is in layout CSS pixels. A zoomed wide-screen
          // viewport can scale the rendered rectangle, not the layout dimensions.
          // Independently verify the rectangle scales equally on both axes.
          return {
            name: card.querySelector('.week-block-name')?.textContent,
            height: card.offsetHeight,
            cssHeight: parseFloat(style.height),
            renderedHeight: r.height,
            renderedWidth: r.width,
            layoutWidth: card.offsetWidth,
            width: r.width,
            ratio: panel.width / r.width,
            bodyFits:
              body.top >= r.top - 1 &&
              body.bottom <= r.bottom + 1 &&
              card.querySelector('.week-block-body').scrollHeight <= card.querySelector('.week-block-body').clientHeight + 1,
            diagonal: card.classList.contains('tdz-event-artwork')
              ? getComputedStyle(card.querySelector('.week-block-head')).clipPath
              : getComputedStyle(card.querySelector('.endurance-card-head')).clipPath
          };
        })
      );
      expect(geometry).toHaveLength(7);
      expect(await page.locator('.home-week').evaluate((el: any) => el.style.getPropertyValue('--calendar-equal-height'))).toBe('');
      if (width === 1536) {
        const dayRects = await page
          .locator('.week-grid .week-day')
          .evaluateAll(days => days.map(day => ({y: day.getBoundingClientRect().y, width: day.getBoundingClientRect().width})));
        expect(dayRects.every(d => Math.abs(d.y - dayRects[0].y) < 1)).toBeTruthy();
        expect(Math.min(...geometry.map(card => card.width))).toBeGreaterThanOrEqual(195);
      }
      for (const card of geometry) {
        expect(card.cssHeight, JSON.stringify(card)).toBeGreaterThanOrEqual(150);
        // offsetHeight is rounded to an integer, CSS height may be fractional.
        // Chromium returns 161 for 160.5: that is not overflow or a layout shift.
        expect(Math.abs(card.height - card.cssHeight), JSON.stringify(card)).toBeLessThanOrEqual(0.5);
        expect(Math.abs(card.renderedHeight / card.height - card.renderedWidth / card.layoutWidth), JSON.stringify(card)).toBeLessThan(
          0.02
        );
        expect(card.ratio).toBeLessThan(0.5);
        expect(card.bodyFits).toBeTruthy();
        expect(card.diagonal).toContain('polygon');
      }
      await expect(page.locator('.week-grid .week-block-name').first()).toHaveAttribute('title', /particulièrement long/);
    }
    await expect(page.locator('#after-race .side-box-head')).toBeVisible();
    await expect(page.locator('#after-race header')).toHaveCount(0);
    await expect(page.locator('#after-race .side-box-head')).toHaveCSS('background-image', 'none');
    const [week, shortcut, afterRace, crews] = await Promise.all([
      page.locator('.home-week').boundingBox(),
      page.locator('.ta-home-card').boundingBox(),
      page.locator('#after-race').boundingBox(),
      page.locator('.home-crews-box').boundingBox()
    ]);
    const sideBySide = width > 760 && shortcut.x >= week.x + week.width - 1;
    if (width <= 760 || sideBySide) {
      expect(afterRace.y).toBeGreaterThanOrEqual(shortcut.y + shortcut.height - 1);
      expect(afterRace.y).toBeGreaterThanOrEqual(crews.y + crews.height - 1);
    }
    if (!sideBySide) {
      expect(afterRace.y).toBeGreaterThanOrEqual(week.y + week.height - 1);
      expect(shortcut.y).toBeGreaterThanOrEqual(week.y + week.height - 1);
    }
    if (width >= 1280 && !sideBySide) {
      expect(shortcut.x).toBeGreaterThanOrEqual(crews.x + crews.width - 1);
      expect(afterRace.x).toBeGreaterThanOrEqual(shortcut.x + shortcut.width - 1);
    }
    if (width === 1536) expect(sideBySide).toBeFalsy();
    if (width >= 2560) expect(sideBySide).toBeTruthy();
    if (sideBySide) {
      const cards = await page.locator('.week-grid .week-block').evaluateAll(cards => cards.map(c => c.getBoundingClientRect().width));
      expect(Math.min(...cards)).toBeGreaterThanOrEqual(204);
    }
    await page.getByRole('button', {name: 'Semaine précédente'}).click();
    const finished = page.locator('.week-block.is-past').filter({hasText: 'Sprint test terminé'});
    await expect(finished).toBeVisible();
    await expect(finished.locator('.week-block-name')).toBeVisible();
    await expect(page.locator('[data-review-card-id="review-demo"] .review-social-score')).toContainText('4,5');
    await expect(finished.locator('.week-block-circuit')).toBeVisible();
    await expect(finished.locator('.calendar-card-extra')).toContainText('Terminé');
    await expect(finished).toHaveCSS('filter', 'grayscale(0.85)');
    await expect(page.locator('.week-done')).toHaveCount(0);
    await page.locator('.ta-home-card').click();
    await expect(page.locator('.ta-page')).toBeVisible();
    expect(errors).toEqual([]);
    expect(writes).toEqual([]);
  });
