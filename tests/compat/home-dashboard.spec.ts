import {test, expect} from '@playwright/test';

// « Accueil »: the week with both simulators' endurances, and the pilot's next race beside it.
for (const width of [1440, 390])
  test(`the home shows the week and the next race at ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height: 1000});
    // Both starts in a few minutes: always in this week.
    const now = Date.parse('2030-11-06T09:00:00Z'),
      soon = now + 5 * 60000;
    await page.clock.setFixedTime(now);
    const reg = {
      id: 'reg-1',
      participantId: 'pilot',
      name: 'Nathan',
      mine: true,
      category: 'Hypercar',
      status: 'whole',
      cars: [],
      carAny: true
    };
    const race = (id, name, circuit, startsAt, availability = [], crews = []) => ({
      id,
      name,
      format: 'endurance',
      eventType: 'special',
      capacity: 30,
      categories: ['Hypercar'],
      circuit,
      durationMinutes: 360,
      durationHours: 6,
      version: 1,
      departures: [{id: `${id}-d`, date: new Date(startsAt).toISOString().slice(0, 10), time: '15:00', startsAt, availability, crews}]
    });
    const lmu = race(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      '6h de Spa',
      'spa',
      soon,
      [reg],
      [{id: 'crew', name: 'Apex Racing', category: 'Hypercar', registrationIds: ['reg-1']}]
    );
    lmu.departures.unshift({
      ...lmu.departures[0],
      id: 'spa-live',
      startsAt: now - 3600000,
      endsAt: now + 3600000,
      availability: [],
      crews: []
    } as any);
    const iracing = race('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Production Endurance Challenge', 'iracing-sebring', soon + 24 * 3600000);
    await page.route('**/api/**', route => {
      const url = new URL(route.request().url()),
        path = url.pathname;
      let data: any = {ok: true};
      if (path === '/api/session')
        data = {
          user: {id: '111111111111111111', name: 'Nathan', communityIntroSeen: true},
          access: 'member',
          permissions: ['access', 'endurance'],
          community: {id: 'test', slug: 'test', name: 'Test', appearance: {}},
          communities: []
        };
      else if (['/api/races', '/api/events'].includes(path))
        data = {events: url.searchParams.get('game') === 'iracing' ? [iracing] : [lmu]};
      else if (path === '/api/participants') data = {participants: []};
      else if (path.includes('/notifications')) data = {notifications: [], unread: 0};
      return route.fulfill({contentType: 'application/json', body: JSON.stringify(data)});
    });
    await page.addInitScript(() => localStorage.setItem('endurance_manager_locale', 'fr'));
    await page.goto('/lmu/#accueil');
    const next = page.locator('.home-next-box');
    await expect(next).toContainText('6h de Spa');
    await expect(next).toContainText('Apex Racing');
    // No cards repeating the navigation bar.
    await expect(page.locator('.home-card')).toHaveCount(0);
    await expect(page.locator('.week-block')).toHaveCount(2);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('.week-block.is-endurance .endurance-card-head')).toHaveCount(2);
    // Both static photos must load from our own site and the mobile card must leave room for its body.
    for (const sim of ['lmu', 'iracing']) {
      const card = page.locator('.week-block.is-' + sim);
      const art = card.locator('.endurance-card-head');
      const badge = card.locator('.calendar-card-top .endurance-card-identity');
      await expect(card.locator('.calendar-card-top .endurance-card-duration')).toHaveText('6 h');
      await expect(badge).toHaveText(sim === 'lmu' ? 'LMU Endurance' : 'iRacing Endurance');
      await expect(art.locator('.endurance-card-caption')).toHaveCount(0);
      await expect(card.locator('.circuit-visual')).toHaveCount(0);
      await expect(card.locator('.calendar-race-line')).toBeVisible();
      if (sim === 'lmu') {
        const live = card.locator('.calendar-card-top .week-chip.is-live');
        await expect(live).toBeVisible();
        if (width === 390) {
          const [statusBox, badgeBox] = await Promise.all([live.boundingBox(), badge.boundingBox()]);
          expect(Math.abs(statusBox.y + statusBox.height / 2 - badgeBox.y - badgeBox.height / 2)).toBeLessThan(1);
          expect(statusBox.x).toBeGreaterThanOrEqual(badgeBox.x);
        }
      }
      const artwork = sim === 'lmu' ? '/images/endurance/lmu/spa.webp' : '/images/endurance/iracing/iracing-sebring.webp';
      // Compact photos are intentionally deferred: bring the card into view and wait for the observer.
      await art.scrollIntoViewIfNeeded();
      await expect.poll(() => art.evaluate((el: any) => getComputedStyle(el, '::before').backgroundImage)).toContain(artwork);
      if (await page.evaluate(() => matchMedia('(hover:hover) and (pointer:fine)').matches)) {
        await card.hover();
        expect(await card.evaluate((el: any) => getComputedStyle(el).backgroundImage)).toContain(
          sim === 'lmu' ? '/images/endurance/lmu-pano/spa.webp' : '/images/endurance/iracing-pano/iracing-sebring.webp'
        );
        await page.mouse.move(0, 0);
      }
      expect(
        await page.evaluate(async artwork => {
          const image = new Image();
          image.src = artwork;
          try {
            await image.decode();
            return image.naturalWidth >= 250;
          } catch {
            return false;
          }
        }, artwork)
      ).toBe(true);
      {
        expect(await art.evaluate((el: any) => getComputedStyle(el).clipPath)).toContain('polygon');
        expect(await art.evaluate((el: any) => getComputedStyle(el, '::after').clipPath)).toContain('polygon');
        const a = await art.boundingBox(),
          b = await card.locator('.week-block-body').boundingBox();
        expect(Math.abs(a.height - (await card.evaluate((el: any) => el.clientHeight)))).toBeLessThanOrEqual(0.5);
        expect(a.height).toBeGreaterThanOrEqual(104);
        expect(
          await art.evaluate((el: any) =>
            getComputedStyle(el, '::before')
              .backgroundSize.split(',')
              .map(size => size.trim())
              .every(size => size === 'cover')
          )
        ).toBe(true);
        expect(a.x + a.width).toBeLessThanOrEqual(b.x + 1);
        expect((await badge.boundingBox()).x).toBeGreaterThanOrEqual(b.x);
        expect(b.width).toBeGreaterThan(width === 390 ? 150 : 80);
      }
    }
    await expect(page.locator('.week-block.is-lmu .calendar-card-top .endurance-card-duration')).toHaveText('6 h');
    await expect(page.locator('.week-block.is-iracing .calendar-card-top .endurance-card-duration')).toHaveText('6 h');
    await expect(page.locator('.week-block.is-endurance .week-block-logo')).toHaveCount(0);
    await expect(page.locator('.week-block.is-endurance .week-block-plan:visible')).toHaveCount(2);
    await expect(page.locator('.week-block.is-mine')).toContainText('Apex Racing');
    const sebring = page.locator('.week-block').filter({hasText: 'Production Endurance Challenge'}).locator('.week-block-circuit');
    await expect(sebring).toHaveText('Sebring International');
    await expect(sebring).toHaveAttribute('title', 'Sebring International Raceway');
    // No end time on the cards (Nathan 2026-11-01): the circuit instead.
    await expect(page.locator('.week-grid')).not.toContainText('fin ');
    await expect(page.locator('.week-block.is-endurance .week-plan-row em')).toHaveCount(0);
    await expect(page.locator('.week-block.is-endurance .calendar-race-line .week-plan-time i')).toHaveCount(0);
    const geometry = await page.locator('.week-grid .calendar-universal-card').evaluateAll(cards =>
      cards.map((c: any) => {
        const b = c.querySelector('.week-block-body');
        return {height: c.offsetHeight, overflow: b.scrollHeight - b.clientHeight, align: getComputedStyle(b).alignContent};
      })
    );
    expect(geometry).toHaveLength(2);
    for (const card of geometry) {
      expect(card.height).toBeGreaterThanOrEqual(width <= 760 ? 136 : 150);
      expect(card.overflow).toBeLessThanOrEqual(1);
      expect(card.align).toBe('center');
    }
    expect(await page.locator('.home-week').evaluate((el: any) => el.style.getPropertyValue('--calendar-equal-height'))).toBe('');
    await expect(page.locator('.home-head')).not.toContainText('départ');
    await page.locator('[data-action="week-filter"][data-filter="iracing"]').click();
    await expect(page.locator('.week-block')).toHaveCount(1);
    await expect(page.locator('.week-block')).toContainText('Production Endurance Challenge');
    // Several filters at once (Nathan 2026-11-02), kept after a reload; « Tout » clears them.
    await page.locator('[data-action="week-filter"][data-filter="lmu"]').click();
    await expect(page.locator('.week-block')).toHaveCount(2);
    await page.reload();
    await expect(page.locator('[data-action="week-filter"][aria-pressed="true"]')).toHaveCount(2);
    await page.locator('[data-action="week-filter"][data-filter="mine"]').click();
    await expect(page.locator('.week-block')).toHaveCount(1);
    await expect(page.locator('.week-block')).toContainText('6h de Spa');
    await page.locator('[data-action="week-filter"][data-filter="all"]').click();
    await expect(page.locator('[data-action="week-filter"][data-filter="all"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.week-block')).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    // Phone: the box is one line, the whole line opens the race (Nathan 2026-12-15).
    await next.locator(width <= 760 ? '.home-next-compact' : '.home-next-go').click();
    await expect(page).toHaveURL(/#event=aaaaaaaa/);
  });

// Signed up nowhere: no next-race box. Those who may create races add an event or announce a stream from here.
test('the home of an organiser signed up nowhere', async ({page}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url()),
      path = url.pathname;
    let data: any = {ok: true};
    if (path === '/api/session')
      data = {
        user: {id: '111111111111111111', name: 'Nathan', communityIntroSeen: true},
        access: 'member',
        permissions: ['access', 'endurance', 'create_race'],
        soloRaces: true,
        community: {id: 'test', slug: 'test', name: 'Test', appearance: {}},
        communities: []
      };
    else if (['/api/races', '/api/events'].includes(path)) data = {events: []};
    else if (path === '/api/participants') data = {participants: []};
    else if (path.includes('/notifications')) data = {notifications: [], unread: 0};
    return route.fulfill({contentType: 'application/json', body: JSON.stringify(data)});
  });
  await page.addInitScript(() => localStorage.setItem('endurance_manager_locale', 'fr'));
  await page.goto('/lmu/#accueil');
  await expect(page.locator('.home-layout.is-full')).toBeVisible();
  await expect(page.locator('.home-next-box')).toHaveCount(0);
  // Nothing is created from the calendar: the « Planning » tab is for that (Nathan 2026-12-21).
  await expect(page.locator('#app .page-head').getByText('Ajouter')).toHaveCount(0);
  await expect(page.locator('.nav-planning-button').first()).toBeAttached();
});

test('desktop weekly calendar aligns day headers, keeps arrows stable, handles empty weeks and balances home-side actions', async ({
  page
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  const now = Date.parse('2030-11-06T09:00:00Z'),
    sat = Date.parse('2030-11-09T14:00:00Z');
  await page.clock.setFixedTime(now);
  const reg = {
    id: 'reg-1',
    participantId: 'pilot',
    name: 'Nathan',
    mine: true,
    category: 'Hypercar',
    status: 'whole',
    cars: [],
    carAny: true
  };
  const spa = {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    name: '6h de Spa',
    format: 'endurance',
    eventType: 'private',
    categories: ['Hypercar', 'GT3'],
    circuit: 'spa',
    durationMinutes: 360,
    durationHours: 6,
    version: 1,
    departures: [
      {
        id: 'spa-d',
        date: '2030-11-09',
        time: '15:00',
        startsAt: sat,
        availability: [reg],
        crews: [{id: 'crew', name: 'Apex Racing', category: 'Hypercar', registrationIds: ['reg-1']}]
      }
    ]
  };
  const req = {
    id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    eventId: spa.id,
    departureId: 'spa-d',
    game: 'lmu',
    name: 'Les Tortues',
    category: 'GT3',
    car: '',
    registrationIds: ['reg-1'],
    requester: 'Jules',
    mine: false,
    createdAt: now / 1000 - 600
  };
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url()),
      path = url.pathname;
    let data: any = {ok: true};
    if (path === '/api/session')
      data = {
        user: {id: '111111111111111111', name: 'Nathan', communityIntroSeen: true},
        access: 'member',
        permissions: ['access', 'endurance', 'crews'],
        community: {id: 'test', slug: 'test', name: 'Test', appearance: {}},
        communities: []
      };
    else if (['/api/races', '/api/events'].includes(path)) data = {events: url.searchParams.get('game') === 'iracing' ? [] : [spa]};
    else if (path === '/api/participants') data = {participants: []};
    else if (path === '/api/crew-requests') data = {requests: [req]};
    else if (path.includes('/notifications')) data = {notifications: [], unread: 0};
    return route.fulfill({contentType: 'application/json', body: JSON.stringify(data)});
  });
  await page.addInitScript(() => localStorage.setItem('endurance_manager_locale', 'fr'));
  await page.goto('/lmu/#accueil');
  await expect(page.locator('.week-block')).toHaveCount(1);
  // All seven day headings stay aligned at the exact same height (no Today float wrap).
  const headHeights = await page.locator('.week-day-head').evaluateAll(els => els.map(el => el.getBoundingClientRect().height));
  expect(Math.max(...headHeights) - Math.min(...headHeights)).toBeLessThanOrEqual(1);
  // Busy day lists expand naturally without the legacy 452px scroll cap.
  expect(
    await page
      .locator('.week-day-list')
      .first()
      .evaluate((el: any) => getComputedStyle(el).maxHeight)
  ).toBe('none');
  // Below 1815px, side cards share the same height and keep natural-width action buttons.
  const [nextBox, crewsBox, crewsBtn] = await Promise.all([
    page.locator('.home-next-box').boundingBox(),
    page.locator('.home-crews-box').boundingBox(),
    page.locator('.home-crews-box .home-next-go').boundingBox()
  ]);
  expect(Math.abs(nextBox.height - crewsBox.height)).toBeLessThanOrEqual(1);
  expect(crewsBtn.width).toBeLessThan(crewsBox.width * 0.6);
  // Stepping to the next week must not shift the next-week arrow horizontally.
  const nextStep = page.locator('.week-nav').getByRole('button', {name: 'Semaine suivante'});
  const beforeStep = await nextStep.boundingBox();
  await nextStep.click();
  await expect(page.locator('.week-back')).toBeVisible();
  const afterStep = await nextStep.boundingBox();
  expect(Math.abs(afterStep.x - beforeStep.x)).toBeLessThanOrEqual(1);
  // Empty week shows the desktop quiet banner with a direct action.
  await expect(page.locator('.week-quiet-banner')).toContainText('Aucune course prévue cette semaine.');
  await page.locator('.week-back').click();
  // Filtering out all races shows the reset-filters banner and restores the week on click.
  await page.locator('[data-action="week-filter"][data-filter="iracing"]').click();
  await expect(page.locator('.week-block')).toHaveCount(0);
  await expect(page.locator('.week-quiet-banner')).toContainText('Aucune course ne correspond aux filtres');
  await page.locator('.week-quiet-banner [data-action="week-reset-filters"]').click();
  await expect(page.locator('.week-block')).toHaveCount(1);
});

test('desktop List view enriches cards with pilot data, keeps home-side panels and formats 1er dates', async ({page}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  // Friday 1 November 2030 (tests "1er novembre" and today countdown).
  const now = Date.parse('2030-11-01T09:00:00Z'),
    start1 = Date.parse('2030-11-01T14:00:00Z'),
    start2 = Date.parse('2030-11-01T18:00:00Z');
  await page.clock.setFixedTime(now);
  const reg1 = {id: 'r1', participantId: 'p1', name: 'Nathan', mine: true, category: 'Hypercar', status: 'whole', cars: [], carAny: true};
  const reg2 = {id: 'r2', participantId: 'p2', name: 'Alex', category: 'GT3', status: 'whole', cars: [], carAny: true};
  const reg3 = {id: 'r3', participantId: 'p3', name: 'Tom', category: 'Hypercar', status: 'whole', cars: [], carAny: true};
  const spa = {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    name: '6h de Spa',
    format: 'endurance',
    eventType: 'special',
    categories: ['Hypercar', 'GT3'],
    circuit: 'spa',
    durationMinutes: 360,
    durationHours: 6,
    version: 1,
    details: {
      trackLimits: 'strict',
      tyres: 40,
      grid: 38,
      fairShare: true,
      weatherSlots: ['clear', 'overcastRain'],
      weatherNote: 'pluie le soir'
    },
    departures: [
      {
        id: 'spa-1',
        date: '2030-11-01',
        time: '15:00',
        startsAt: start1,
        availability: [reg1, reg2],
        crews: [{id: 'c1', name: 'Apex Racing #7', car: 'Porsche 963', category: 'Hypercar', gameEntered: false, registrationIds: ['r1']}]
      },
      {id: 'spa-2', date: '2030-11-01', time: '19:00', startsAt: start2, availability: [reg3], crews: []}
    ]
  };
  const solo = {
    id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    name: 'Soirée Sprint',
    format: 'solo',
    sim: 'lmu',
    access: 'open',
    details: {type: 'OPEN'},
    circuit: 'monza',
    rounds: [{circuit: 'monza', practice: 15, qualifying: 10, durationMinutes: 45, categories: ['GT3']}],
    categories: [],
    version: 1,
    departures: [
      {
        id: 'solo-1',
        date: '2030-11-01',
        time: '21:00',
        startsAt: Date.parse('2030-11-01T20:00:00Z'),
        endsAt: Date.parse('2030-11-01T20:45:00Z'),
        availability: [],
        crews: []
      }
    ]
  };
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url()),
      path = url.pathname;
    let data: any = {ok: true};
    if (path === '/api/session')
      data = {
        user: {id: '111111111111111111', name: 'Nathan', communityIntroSeen: true},
        access: 'member',
        permissions: ['access', 'endurance'],
        soloRaces: true,
        eventTdz: true,
        eventTypes: ['OPEN'],
        community: {id: 'test', slug: 'test', name: 'Test', appearance: {}},
        communities: []
      };
    else if (['/api/races', '/api/events'].includes(path)) data = {events: url.searchParams.get('game') === 'iracing' ? [] : [spa, solo]};
    else if (path === '/api/participants') data = {participants: []};
    else if (path.includes('/notifications')) data = {notifications: [], unread: 0};
    return route.fulfill({contentType: 'application/json', body: JSON.stringify(data)});
  });
  await page.addInitScript(() => localStorage.setItem('endurance_manager_locale', 'fr'));
  await page.goto('/lmu/#accueil');
  await page.getByRole('button', {name: 'Tout', exact: true}).click();
  await page.getByRole('button', {name: 'Liste', exact: true}).click();
  // Date formatting ("1er novembre"), race count, today countdown and sticky header on PC.
  const dayHead = page.locator('.tdz-agenda-date').first();
  await expect(dayHead).toContainText('1er novembre');
  await expect(dayHead).toContainText('2 courses');
  await expect(dayHead).toContainText('Aujourd’hui');
  expect(await dayHead.evaluate((el: any) => getComputedStyle(el).position)).toBe('sticky');
  // Pilot next-race panel remains available in List view alongside the agenda on 1440px.
  await expect(page.locator('.home-layout-list .home-next-box')).toContainText('6h de Spa');
  // Enriched endurance card details visible on PC List (>680px).
  const endu = page.locator('.tdz-agenda .calendar-universal-card.is-endurance');
  await expect(endu.locator('.calendar-list-event-type')).toHaveText('Spéciale');
  await expect(endu.locator('.calendar-category-count')).toHaveText(['2', '1']);
  await expect(endu.locator('.calendar-slot-count')).toHaveText(['2', '1']);
  await expect(endu.locator('.calendar-weather-label')).toContainText('Dégagé → Couvert, pluie');
  await expect(endu.locator('.calendar-list-meta')).toContainText('Limites strictes');
  await expect(endu.locator('.calendar-list-meta')).toContainText('40 pneus');
  await expect(endu.locator('.calendar-list-crew-hint')).toContainText('1 équipage à rejoindre');
  await expect(endu.locator('.calendar-list-crew-hint')).toContainText('2 pilotes seuls');
  await expect(endu.locator('.week-chip.is-ok')).toContainText('Porsche 963');
  // Enriched solo card session summary visible on PC List.
  const soloCard = page.locator('.tdz-agenda .calendar-universal-card.is-event');
  await expect(soloCard.locator('.calendar-list-meta')).toContainText('Essais 15 min');
  await expect(soloCard.locator('.calendar-list-meta')).toContainText('Course 45 min');
  // Filtering out all races shows the actionable empty banner and restores the list.
  await page.locator('[data-action="week-filter"][data-filter="iracing"]').click();
  await expect(page.locator('.tdz-agenda .calendar-universal-card')).toHaveCount(0);
  await expect(page.locator('.home-list-pane .week-quiet-banner')).toContainText('Aucune course ne correspond aux filtres');
  await page.locator('.home-list-pane [data-action="week-reset-filters"]').click();
  await expect(page.locator('.tdz-agenda .calendar-universal-card')).toHaveCount(2);
});

test('multi-community FMT view separates official iRacing solo from TDZ events, keeps TDZ logos/streams and sorts solo first', async ({
  page
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  const now = Date.parse('2030-11-06T09:00:00Z'),
    sat = Date.parse('2030-11-09T04:00:00Z');
  await page.clock.setFixedTime(now);
  const fmtSite = {
    id: 'fmt',
    slug: 'fmt',
    name: 'FMT',
    shortName: 'FMT',
    url: 'https://fmt.example/',
    accent: '#28c76f',
    eventTdz: false,
    soloRaces: true,
    iracingSolo: true
  };
  const tdzSite = {
    id: 'tdz',
    slug: 'tdz',
    name: 'TDZ',
    shortName: 'TDZ',
    url: 'https://tdz.example/',
    accent: '#ff9f43',
    eventTdz: true,
    soloRaces: true,
    iracingSolo: false,
    streamUrl: 'https://www.twitch.tv/tdz_live'
  };
  const imsa = {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'IMSA Sportscar Endurance Challenge',
    official: true,
    format: 'solo',
    sim: 'iracing',
    access: 'open',
    circuit: 'iracing-hockenheim',
    durationMinutes: 120,
    durationHours: 2,
    eventType: 'lmu',
    categories: ['LMP3', 'GT4'],
    rounds: [{circuit: 'iracing-hockenheim', durationMinutes: 120, categories: ['LMP3', 'GT4']}],
    version: 1,
    departures: [
      {id: 'imsa-1', date: '2030-11-09', time: '05:00', startsAt: sat, endsAt: sat + 7200000, availability: [], crews: []},
      {
        id: 'imsa-2',
        date: '2030-11-09',
        time: '16:00',
        startsAt: sat + 11 * 3600000,
        endsAt: sat + 13 * 3600000,
        availability: [],
        crews: []
      }
    ]
  };
  const pcc = {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'THE Production Car Challenge @ViR',
    official: true,
    format: 'endurance',
    circuit: 'iracing-vir',
    durationMinutes: 240,
    durationHours: 4,
    eventType: 'special',
    categories: ['Production'],
    version: 1,
    departures: [
      {
        id: 'pcc-1',
        date: '2030-11-09',
        time: '08:00',
        startsAt: sat + 3 * 3600000,
        endsAt: sat + 7 * 3600000,
        availability: [
          {
            id: 'r-tdz',
            participantId: 'p-tdz',
            name: 'La Praline',
            category: 'Production',
            status: 'whole',
            foreign: true,
            streamTime: '07:50',
            streamEnd: '14:00',
            streamUrl: 'https://www.twitch.tv/tdz_live'
          }
        ],
        crews: []
      }
    ]
  };
  const openTdz = {
    id: '33333333-3333-4333-8333-333333333333',
    name: 'OPEN iRACING',
    official: false,
    format: 'solo',
    sim: 'iracing',
    access: 'open',
    site: tdzSite,
    details: {type: 'OPEN', streamTime: '20:00', streamEnd: '23:30'},
    circuit: '',
    durationMinutes: 120,
    rounds: [{circuit: 'iracing-hockenheim', durationMinutes: 60, categories: ['FF1600']}],
    categories: [],
    version: 1,
    departures: [
      {
        id: 'open-1',
        date: '2030-11-09',
        time: '21:00',
        startsAt: sat + 16 * 3600000,
        endsAt: sat + 18 * 3600000,
        availability: [],
        crews: []
      }
    ]
  };
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url()),
      path = url.pathname;
    let data: any = {ok: true};
    if (path === '/api/session')
      data = {
        user: {id: '111111111111111111', name: 'Nathan', communityIntroSeen: true},
        access: 'member',
        permissions: ['access', 'endurance'],
        soloRaces: true,
        iracingImport: true,
        soloLabel: 'EVENT SOLO',
        eventTdz: false,
        community: fmtSite,
        communities: [fmtSite, tdzSite]
      };
    else if (['/api/races', '/api/events'].includes(path))
      data = {events: url.searchParams.get('game') === 'iracing' ? [imsa, pcc, openTdz] : [openTdz]};
    else if (path === '/api/participants') data = {participants: []};
    else if (path.includes('/notifications')) data = {notifications: [], unread: 0};
    return route.fulfill({contentType: 'application/json', body: JSON.stringify(data)});
  });
  await page.addInitScript(() => localStorage.setItem('endurance_manager_locale', 'fr'));
  await page.goto('/iracing/#accueil');
  const saturdayCards = page.locator('.week-day').nth(5).locator('.week-block');
  await expect(saturdayCards).toHaveCount(3);
  // Community events & streamed races sort above plain official solo / endurance even on FMT (non-TDZ).
  await expect(saturdayCards.nth(2)).toContainText('IMSA Sportscar Endurance Challenge');
  // Official solo iRacing uses track artwork, Solo identity and duration pill — never TDZ OPEN logo.
  const imsaCard = page.locator('.week-block', {hasText: 'IMSA Sportscar Endurance Challenge'});
  await expect(imsaCard).toHaveClass(/is-endurance/);
  await expect(imsaCard.locator('.endurance-card-head.endurance-track-iracing-hockenheim')).toBeVisible();
  await expect(imsaCard.locator('.endurance-card-identity')).toContainText('iRacing Solo');
  await expect(imsaCard.locator('.endurance-card-duration')).toHaveText('2 h');
  await expect(imsaCard.locator('.event-access-logo')).toHaveCount(0);
  // TDZ event viewed on FMT keeps its OPEN logo, links to TDZ Twitch, and renders a real pill on uncatalogued category FF1600.
  const tdzCard = page.locator('.week-block', {hasText: 'OPEN iRACING'});
  await expect(tdzCard.locator('img.event-access-logo')).toHaveAttribute('src', /open-iracing\.png$/);
  await expect(tdzCard.locator('[data-stream-url="https://www.twitch.tv/tdz_live"]')).toHaveAttribute('aria-label', 'Ouvrir Twitch');
  for (const card of [tdzCard, page.locator('.week-block', {hasText: 'THE Production Car Challenge @ViR'})]) {
    const live = card.locator('.calendar-stream-line');
    await expect(live.locator('.calendar-platform-link svg')).toBeVisible();
    await expect(live).not.toContainText(/Twitch|Stream/);
    expect(await live.locator('.week-plan-time b').evaluate((el: any) => getComputedStyle(el).color)).toBe(
      await live.locator('.calendar-platform-link').evaluate((el: any) => getComputedStyle(el).color)
    );
    expect(
      await live.locator('.week-plan-time b').evaluate((el: any) => {
        const probe: any = document.createElement('span');
        probe.style.color = 'var(--em-kind-stream)';
        el.append(probe);
        const color = getComputedStyle(probe).color;
        probe.remove();
        return getComputedStyle(el).color === color;
      })
    ).toBe(true);
  }
  const ffBadge = tdzCard.locator('.event-category-badge', {hasText: 'FF1600'});
  expect(await ffBadge.evaluate((el: any) => getComputedStyle(el).borderTopWidth)).toBe('1px');
  // Official endurance streamed by TDZ keeps its Twitch link on FMT.
  const pccCard = page.locator('.week-block', {hasText: 'THE Production Car Challenge @ViR'});
  await expect(pccCard.locator('[data-stream-url="https://www.twitch.tv/tdz_live"]')).toHaveAttribute('aria-label', 'Ouvrir Twitch');
  // Click either part of the one link without navigating to the race itself.
  const streamRow = pccCard.locator('.calendar-stream-line[data-stream-url]');
  await expect(streamRow).toHaveAttribute('role', 'link');
  await expect(streamRow).toHaveAttribute('tabindex', '0');
  await page.mouse.move(0, 0);
  const idleColor = await streamRow.locator('.week-plan-time b').evaluate((el: any) => getComputedStyle(el).color);
  await streamRow.locator('.week-plan-time b').hover();
  expect(await streamRow.locator('.week-plan-time b').evaluate((el: any) => getComputedStyle(el).color)).not.toBe(idleColor);
  await expect(streamRow).toHaveCSS('cursor', 'pointer');
  await page.evaluate(() => {
    (window as any).__streamOpens = [];
    window.open = (...args) => {
      (window as any).__streamOpens.push(args);
      return null;
    };
  });
  const before = page.url();
  await streamRow.locator('.week-plan-time b').click();
  await streamRow.locator('.calendar-platform-link').click();
  await streamRow.focus();
  await streamRow.press('Enter');
  expect(await page.evaluate(() => (window as any).__streamOpens.map(args => args[0]))).toEqual(
    Array(3).fill('https://www.twitch.tv/tdz_live')
  );
  expect(page.url()).toBe(before);
  await page.mouse.move(0, 0);

  // Filter separation: Events solo hides IMSA; Endurance iRacing shows IMSA and hides OPEN iRACING; Streams chip has clean label.
  await expect(page.getByRole('button', {name: 'Streams', exact: true})).toBeVisible();
  await page.getByRole('button', {name: 'Events solo', exact: true}).click();
  await expect(page.locator('.week-block', {hasText: 'OPEN iRACING'})).toBeVisible();
  await expect(page.locator('.week-block', {hasText: 'IMSA Sportscar Endurance Challenge'})).toHaveCount(0);
  await page.getByRole('button', {name: 'Events solo', exact: true}).click();
  await page.getByRole('button', {name: 'Endurance iRacing', exact: true}).click();
  await expect(page.locator('.week-block', {hasText: 'IMSA Sportscar Endurance Challenge'})).toBeVisible();
  await expect(page.locator('.week-block', {hasText: 'OPEN iRACING'})).toHaveCount(0);
});

// A deliberately busy week: each day has a race, with long titles and five or
// eight starts. Preserve every start, the brand marks and the natural artwork.
for (const width of [1920, 1536, 1280, 1024, 390])
  test(`dense endurance week at ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height: 1000});
    const monday = Date.parse('2030-11-04T00:00:00Z');
    await page.clock.setFixedTime(monday + 3600000);
    const events = Array.from({length: 7}, (_, day) => {
      const id = 'dense-' + day,
        date = new Date(monday + day * 86400000).toISOString().slice(0, 10);
      const hours = day === 6 ? [3, 5, 7, 9, 11, 13, 17, 21] : [3, 9, 13, 17, 22];
      return {
        id,
        name: day === 0 ? '6h de Watkins Glen' : 'Endurance internationale du championnat de Watkins Glen',
        official: true,
        format: 'endurance',
        eventType: 'lmu',
        circuit: 'watkins-glen',
        categories: ['Hypercar', 'LMP2 WEC', 'GT3'],
        durationMinutes: 360,
        version: 1,
        details: {
          streamTime: '13:00',
          streamEnd: '22:00',
          streamUrl: day % 2 ? 'https://www.youtube.com/watch?v=test' : 'https://www.twitch.tv/tondeuz'
        },
        departures: hours.map((h, i) => ({
          id: id + '-' + i,
          date,
          time: String(h + 1).padStart(2, '0') + ':00',
          startsAt: monday + day * 86400000 + h * 3600000,
          availability: [],
          crews: []
        }))
      };
    });
    await page.route('**/api/**', route => {
      const url = new URL(route.request().url()),
        path = url.pathname;
      let data: any = {ok: true};
      if (path === '/api/session')
        data = {
          user: {id: '111111111111111111', name: 'Nathan', communityIntroSeen: true},
          access: 'member',
          permissions: ['access', 'endurance'],
          community: {id: 'test', slug: 'test', name: 'Test', appearance: {}},
          communities: []
        };
      else if (['/api/races', '/api/events'].includes(path)) data = {events: url.searchParams.get('game') === 'iracing' ? [] : events};
      else if (path === '/api/participants') data = {participants: []};
      else if (path.includes('/notifications')) data = {notifications: [], unread: 0};
      return route.fulfill({json: data});
    });
    await page.addInitScript(() => localStorage.setItem('endurance_manager_locale', 'fr'));
    await page.goto('/lmu/#accueil');
    await page.getByRole('button', {name: 'Tout', exact: true}).click();
    const verify = async scope => {
      const cards = scope.locator('.calendar-universal-card.is-endurance');
      await expect(cards).toHaveCount(7);
      for (let i = 0; i < 7; i++) {
        const card = cards.nth(i),
          starts = card.locator('.calendar-time-wide .week-plan-row'),
          link = card.locator('.calendar-stream-line[data-stream-url]');
        await expect(starts).toHaveCount(i === 6 ? 8 : 5);
        await expect(card.locator('.week-block-name')).toHaveText(events[i].name);
        await expect(link).toHaveAttribute('aria-label', i % 2 ? 'Ouvrir YouTube' : 'Ouvrir Twitch');
        await expect(link.locator('svg')).toBeVisible();
        await expect(card.locator('.calendar-stream-line')).not.toContainText('Stream');
        await expect(card.locator('.calendar-stream-line')).toContainText('13h – 22h');
        const geometry = await card.evaluate((el: any) => {
          const body = el.querySelector('.week-block-body'),
            rect = body.getBoundingClientRect();
          const tokens = [
            ...el.querySelectorAll(
              '.calendar-time-wide .week-plan-row,.calendar-card-type,.calendar-card-top .community-tag,.calendar-card-top .endurance-card-duration'
            )
          ];
          return {
            overflow: body.scrollWidth - body.clientWidth,
            visible: tokens.every(t => {
              const r = t.getBoundingClientRect();
              return r.width > 0 && r.right <= rect.right + 1 && r.bottom <= rect.bottom + 1;
            })
          };
        });
        expect(geometry.overflow).toBeLessThanOrEqual(1);
        expect(geometry.visible).toBe(true);
      }
    };
    await verify(page.locator('.week-grid'));
    await page.getByRole('button', {name: 'Liste', exact: true}).click();
    await verify(page.locator('.tdz-agenda'));
  });

// An official endurance has one feedback session across the weekend, but
// each dated calendar card exposes it only after that day's first start.
for (const width of [1440, 390])
  test(`shared endurance feedback appears on started days only at ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height: 1000});
    const friday = Date.parse('2030-11-01T08:00:00Z');
    // Saturday 00:30 in Paris is still Friday in UTC.
    const saturday = Date.parse('2030-11-01T23:30:00Z'),
      sunday = Date.parse('2030-11-03T04:00:00Z');
    const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const event = {
      id,
      name: '6h de Watkins Glen',
      official: true,
      communityId: 'official',
      format: 'endurance',
      eventType: 'lmu',
      circuit: 'watkins-glen',
      durationMinutes: 360,
      categories: ['Hypercar', 'GT3'],
      version: 1,
      departures: [
        [friday, '2030-11-01', '09:00'],
        [saturday, '2030-11-02', '00:30'],
        [saturday + 36000000, '2030-11-02', '10:30'],
        [sunday, '2030-11-03', '05:00']
      ].map(([startsAt, date, time], i) => ({id: 'day-start-' + i, startsAt, date, time, availability: [], crews: []}))
    };
    const summary = {
      id,
      name: event.name,
      game: 'lmu',
      opensAt: friday,
      activity: friday,
      average: 4.5,
      count: 2,
      comments: 3,
      canRead: true
    };
    await page.route('**/api/**', route => {
      const url = new URL(route.request().url()),
        path = url.pathname;
      let data: any = {ok: true};
      if (path === '/api/session')
        data = {
          user: {id: '111111111111111111', name: 'Nathan', communityIntroSeen: true},
          access: 'member',
          permissions: ['access', 'endurance'],
          eventReviews: true,
          soloRaces: true,
          eventTdz: true,
          community: {id: 'test', slug: 'test', name: 'Test', appearance: {}},
          communities: []
        };
      else if (['/api/races', '/api/events'].includes(path)) data = {events: url.searchParams.get('game') === 'iracing' ? [] : [event]};
      else if (path === '/api/event-reviews/summaries')
        data = {items: (url.searchParams.get('ids') || '').split(',').includes(id) ? [summary] : [], more: false};
      else if (path === '/api/event-reviews/feed') data = {items: [], more: false};
      else if (path === '/api/participants') data = {participants: []};
      else if (path.includes('/notifications')) data = {notifications: [], unread: 0};
      return route.fulfill({json: data});
    });
    await page.addInitScript(() => {
      localStorage.setItem('endurance_manager_locale', 'fr');
      document.cookie = 'em_sim=lmu; Path=/';
    });
    const links = scope => scope.locator('.after-race-card-link');
    async function checkView(scope, expected) {
      await expect(scope.locator('.week-block.is-endurance')).toHaveCount(3);
      const started = scope.locator('[data-review-card-id="' + id + '"]');
      await expect(started).toHaveCount(expected);
      await expect(links(scope)).toHaveCount(expected);
      for (const link of await links(scope).all()) await expect(link).toHaveAttribute('href', '/lmu/#event=' + id + '&view=reviews');
      const cards = scope.locator('.week-block.is-endurance');
      for (let i = 0; i < 3; i++)
        expect(await cards.nth(i).evaluate((el: any) => el.parentElement.classList.contains('after-race-card'))).toBe(i < expected);
    }
    await page.clock.setFixedTime(friday + 60000);
    await page.goto('/lmu/#accueil');
    await page.getByRole('button', {name: 'Tout', exact: true}).click();
    await checkView(page.locator('.week-grid'), 1);
    await page.getByRole('button', {name: 'Liste', exact: true}).click();
    await checkView(page.locator('.tdz-agenda'), 1);
    // Before Saturday's first start (already Saturday in Paris), still hidden.
    await page.clock.setFixedTime(saturday - 60000);
    await page.getByRole('button', {name: 'Semaine', exact: true}).click();
    await checkView(page.locator('.week-grid'), 1);
    // From the first Saturday start, both cards link to the same discussion.
    await page.clock.setFixedTime(saturday);
    await page.getByRole('button', {name: 'Liste', exact: true}).click();
    await checkView(page.locator('.tdz-agenda'), 2);
    await page.getByRole('button', {name: 'Mois', exact: true}).click();
    const monthDay = width > 760 ? '.cal-num' : '.cal-tap';
    await page.locator(`${monthDay}[data-day="2030-11-03"]`).click();
    await expect(page.locator('.cal-side .calendar-universal-card')).toHaveCount(1);
    await expect(links(page.locator('.cal-side'))).toHaveCount(0);
    await page.locator(`${monthDay}[data-day="2030-11-02"]`).click();
    await expect(page.locator('.cal-side .calendar-universal-card')).toHaveCount(1);
    await expect(links(page.locator('.cal-side'))).toHaveCount(1);
    await page.clock.setFixedTime(sunday);
    await page.getByRole('button', {name: 'Semaine', exact: true}).click();
    await checkView(page.locator('.week-grid'), 3);
  });
