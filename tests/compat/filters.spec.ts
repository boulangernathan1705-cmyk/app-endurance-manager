import {test, expect} from '@playwright/test';

const alpha = {id: 'alpha', slug: 'alpha', name: 'Alpha', shortName: 'A'},
  beta = {id: 'beta', slug: 'beta', name: 'Beta', shortName: 'B'};
const start = (id = 'start') => ({
  id,
  date: '2090-10-15',
  time: '14:00',
  startsAt: Date.parse('2090-10-15T12:00:00Z'),
  availability: [],
  crews: []
});
const race = (game, extras = {}) => ({
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  name: 'Special official',
  official: true,
  format: 'endurance',
  circuit: game === 'iracing' ? 'iracing-spa' : 'spa',
  eventType: 'special',
  categories: ['GT3'],
  details: {},
  durationHours: 2,
  durationMinutes: 120,
  departures: [start()],
  version: 1,
  ...extras
});
async function boot(page, game, events, combos = false, home = false) {
  if (!home && events.every(e => (e.departures || []).every(d => d.date?.startsWith('2090-10-'))))
    await page.clock.setFixedTime(Date.parse('2090-10-13T08:00:00Z'));
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let data: any = {ok: true};
    if (path === '/api/session')
      data = {
        user: {id: '111111111111111111', name: 'Nathan', communityIntroSeen: true},
        access: 'member',
        permissions: ['access', 'endurance', 'crews', 'solo_open', ...(combos ? ['combos'] : [])],
        combos,
        community: alpha,
        communities: [alpha, beta],
        soloRaces: true,
        eventTypes: ['OPEN', 'SAFE'],
        eventTdz: true
      };
    else if (['/api/events', '/api/races'].includes(path)) data = {events};
    else if (path === '/api/participants') data = {participants: []};
    else if (path.includes('notifications')) data = {notifications: [], unread: 0};
    await route.fulfill({contentType: 'application/json', body: JSON.stringify(data)});
  });
  await page.goto(`/${game}/${home ? '#accueil' : ''}`);
  await page.waitForFunction(async () => {
    const {state} = await import('/front/app/core.mjs');
    return state.access === 'member' && state.events.length > 0;
  });
  // The app's own first display done (Firefox may finish it after the events): it would otherwise redraw over the test's.
  await page.waitForFunction(() => document.documentElement.dataset.view);
  // Then what is still loading. Firefox never ends the request of a picture taken off the page while it loads: a bounded
  // wait, each test then checks what it needs.
  await page.waitForLoadState('networkidle', {timeout: 5000}).catch(() => {});
}

test('Endurance month shows all starts for the selected day', async ({page}) => {
  await page.clock.setFixedTime(Date.parse('2030-11-26T08:00:00Z'));
  const slot = (date, time) => ({
    ...start(`${date}-${time}`),
    date,
    time,
    startsAt: Date.parse(`${date}T${time}:00+01:00`)
  });
  const departures = ['21:00', '00:00', '15:30', '06:00', '18:00', '03:00', '12:00'].map(time => slot('2030-11-15', time));
  departures.push(slot('2030-11-16', '08:45'));
  await boot(page, 'lmu', [race('lmu', {name: '6h de COTA', circuit: 'cota', departures})]);
  await page.locator('[data-action="tdz-home-view"][data-view="month"]').click();
  const card: any = page.locator('.cal-side .calendar-universal-card.is-endurance');
  for (const [width, dayButton] of [
    [1440, '.cal-num'],
    [390, '.cal-tap']
  ]) {
    await page.setViewportSize({width: width as any, height: 900});
    await page.locator(`${dayButton}[data-day="2030-11-15"]`).click();
    await expect(card).toHaveCount(1);
    await expect(card.locator('.calendar-time-wide .week-plan-time > b')).toHaveText(['0h', '3h', '6h', '12h', '15h30', '18h', '21h']);
    await expect(card.locator('.community-tag.is-official.is-special')).toHaveText('Special Event');
    await expect(card).not.toContainText('+6');
    await expect(card.locator('.calendar-time-narrow')).toHaveCount(0);
    for (const time of await card.locator('.calendar-time-wide .week-plan-time > b').all()) await expect(time).toBeVisible();

    await page.locator(`${dayButton}[data-day="2030-11-16"]`).click();
    await expect(card).toHaveCount(1);
    await expect(card).toContainText('8h45');
    await expect(card.locator('.calendar-time-wide .week-plan-row')).toHaveCount(1);
  }
});

for (const game of ['lmu', 'iracing'])
  test(`${game}: mobile cards show the simulator and duration without the circuit drawing`, async ({page}) => {
    const circuits = game === 'iracing' ? ['iracing-indianapolis', 'iracing-nurburgring-gp', 'iracing-montreal'] : ['spa', 'le-mans'];
    await boot(
      page,
      game,
      circuits.map((circuit, index) =>
        race(game, {
          id: `mobile-${index}`,
          circuit,
          name: index === 0 ? 'Spa' : 'Production Endurance Challenge',
          departures: [start(), {...start('next'), date: '2090-10-15', startsAt: Date.parse('2090-10-15T18:00:00Z')}]
        })
      )
    );
    for (const width of [320, 390, 430, 760]) {
      await page.setViewportSize({width, height: 844});
      const cards = page.locator('.calendar-universal-card.is-endurance');
      await expect(cards).toHaveCount(circuits.length);
      const artworkSizes = [];
      const artworkShapes = [];
      for (const card of await cards.all()) {
        await expect(card.locator('.circuit-visual')).toHaveCount(0);
        const art = card.locator('.endurance-card-head'),
          head = card.locator('.calendar-card-top'),
          times: any = card.locator('.calendar-race-line');
        await expect(art).toBeVisible();
        const badge = head.locator('.endurance-card-identity');
        await expect(badge).toHaveText(game === 'lmu' ? 'LMU Endurance' : 'iRacing Endurance');
        await expect(head.locator('.endurance-card-duration')).toHaveText('2 h');
        await expect(art.locator('.endurance-card-caption')).toHaveCount(0);
        await expect(card).toHaveClass(/endurance-preview/);
        expect(await art.evaluate((el: any) => getComputedStyle(el).clipPath)).toContain('polygon');
        const [a, h, t, badgeBox, body] = await Promise.all([
          art.boundingBox(),
          head.boundingBox(),
          times.boundingBox(),
          badge.boundingBox(),
          card.locator('.week-block-body').boundingBox()
        ]);
        artworkSizes.push(Math.round(a.width));
        artworkShapes.push(
          await art.evaluate((el: any) => [getComputedStyle(el).clipPath, getComputedStyle(el, '::after').clipPath].join('|'))
        );
        expect(a.height).toBeCloseTo(body.height, 0);
        expect(a.width).toBeGreaterThanOrEqual(32);
        expect(a.height).toBeGreaterThanOrEqual(82);
        expect(a.x + a.width).toBeLessThanOrEqual(h.x + 1);
        expect(h.width).toBeGreaterThan(a.width);
        expect(badgeBox.x).toBeGreaterThanOrEqual(h.x);
        expect(t.y).toBeGreaterThanOrEqual(h.y);
        expect(t.x).toBeGreaterThanOrEqual(a.x + a.width - 1);
        expect(t.x + t.width).toBeLessThanOrEqual(body.x + body.width + 1);
        expect(await card.evaluate((el: any) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      }
      expect(new Set(artworkSizes).size).toBe(1);
      expect(new Set(artworkShapes).size).toBe(1);
    }
  });

for (const game of ['lmu', 'iracing'])
  test(`${game}: desktop artwork geometry is independent of the title and schedule`, async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    const circuits = game === 'lmu' ? ['spa', 'le-mans'] : ['iracing-spa', 'iracing-sebring'];
    const events = circuits.map((circuit, index) =>
      race(game, {
        id: 'desktop-' + index,
        circuit,
        name: index ? 'Production Endurance Challenge with a long title' : 'Spa',
        departures: index ? [start(), {...start('second'), date: '2090-10-15', startsAt: Date.parse('2090-10-15T18:00:00Z')}] : [start()]
      })
    );
    await boot(page, game, events);
    await page.mouse.move(0, 0);
    const cards = page.locator('.calendar-universal-card.is-endurance');
    await expect(cards).toHaveCount(2);
    const geometry = [];
    for (const card of await cards.all()) {
      const art = card.locator('.endurance-card-head'),
        head = card.locator('.calendar-card-top'),
        times: any = card.locator('.calendar-race-line');
      await expect(art).toBeVisible();
      await expect(times).toBeVisible();
      const [a, h, t, body] = await Promise.all([
        art.boundingBox(),
        head.boundingBox(),
        times.boundingBox(),
        card.locator('.week-block-body').boundingBox()
      ]);
      expect(a.height).toBeCloseTo(body.height, 0);
      expect(t.y).toBeGreaterThanOrEqual(h.y);
      expect(t.x).toBeGreaterThanOrEqual(a.x + a.width - 1);
      expect(await card.evaluate((el: any) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      geometry.push(
        await art.evaluate((el: any) =>
          [Math.round(el.getBoundingClientRect().width), getComputedStyle(el).clipPath, getComputedStyle(el, '::after').clipPath].join('|')
        )
      );
    }
    expect(new Set(geometry).size).toBe(1);
  });

test('LMU mobile: a full ten-start weekend stays compact without hiding departures or categories', async ({page}) => {
  const departures = [
    [13, ['12:00', '20:00']],
    [14, ['03:00', '09:00', '15:00', '21:00']],
    [15, ['03:00', '09:00', '15:00', '21:00']]
  ].flatMap(([day, times]: any) =>
    times.map(time => {
      const date = '2090-10-' + day;
      return {...start(date + '-' + time), date, time, startsAt: Date.parse(date + 'T' + time + ':00+02:00')};
    })
  );
  await page.addInitScript(() => localStorage.setItem('endurance_manager_locale', 'fr'));
  await boot(page, 'lmu', [
    race('lmu', {
      name: 'Championnat Endurance du Mans',
      circuit: 'le-mans',
      categories: ['Hypercar', 'LMP2 WEC', 'GT3'],
      departures,
      durationHours: 6,
      durationMinutes: 360
    })
  ]);
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({width, height: 844});
    const cards = page.locator('.calendar-universal-card.is-endurance');
    await expect(cards).toHaveCount(3);
    await expect(cards.locator('.calendar-time-wide .week-plan-row')).toHaveCount(10);
    await expect(cards.locator('.event-category-badge')).toHaveCount(9);
    for (const card of await cards.all()) {
      for (const item of await card.locator('.calendar-time-wide .week-plan-row,.event-category-badge').all()) {
        await expect(item).toBeVisible();
        expect(await item.evaluate((el: any) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      }
      expect(
        await card.locator('.calendar-time-wide .week-plan-row').evaluateAll(rows =>
          rows.every(row => {
            const r = row.getBoundingClientRect(),
              b = row.closest('.week-block-body').getBoundingClientRect();
            return r.right <= b.right + 1 && r.bottom <= b.bottom + 1;
          })
        )
      ).toBe(true);
      const rect = await card.boundingBox();
      expect(rect.height).toBeLessThanOrEqual(255);
      expect(await card.evaluate((el: any) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    }
  }
});

for (const game of ['lmu', 'iracing'])
  test(`${game}: official special filter, reset, and corrupt saved filters`, async ({page}) => {
    const errors = [];
    page.on('pageerror', (error: any) => errors.push(error.message));
    const events = [
      race(game),
      race(game, {id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: 'Regular series', eventType: 'lmu'}),
      race(game, {id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', name: 'Community race', official: false, eventType: 'private'})
    ];
    await boot(page, game, events);
    // The outer border and stripe follow the simulator, not special/series/private badges.
    for (const width of [390, 1366]) {
      await page.setViewportSize({width, height: 900});
      for (const card of await page.locator('.calendar-universal-card.is-endurance').all()) {
        const colors = await card.evaluate((el, sim) => {
          const sample: any = document.createElement('span');
          sample.style.cssText =
            'position:absolute;pointer-events:none;background:var(--em-kind-' +
            sim +
            ');border:1px solid color-mix(in srgb,var(--em-kind-' +
            sim +
            ') 40%,var(--em-border))';
          el.append(sample);
          const expected = getComputedStyle(sample),
            actual = getComputedStyle(el),
            stripe = getComputedStyle(el, '::before');
          const result = {
            border: actual.borderTopColor,
            expectedBorder: expected.borderTopColor,
            stripe: stripe.backgroundColor,
            expectedStripe: expected.backgroundColor
          };
          sample.remove();
          return result;
        }, game);
        expect(colors.border).toBe(colors.expectedBorder);
        expect(colors.stripe).toBe(colors.expectedStripe);
      }
    }
    await page.locator('[data-action="home-advanced-toggle"]').click();
    await page.locator('[data-action="home-advanced-filter"][data-group="types"][data-value="special"]').click();
    await expect(page.locator('.calendar-universal-card')).toHaveCount(1);
    await expect(page.locator('.calendar-universal-card')).toContainText('Special official');
    await page.locator('[data-action="home-advanced-reset"]').click();
    await expect(page.locator('.calendar-universal-card')).toHaveCount(3);
    await page.evaluate(async () => {
      const {state} = await import('/front/app/core.mjs');
      const {filterStorageKey} = await import('/front/filter-state.mjs');
      const key = filterStorageKey('unified-home-advanced', {communityId: state.community.id, userId: state.user.id});
      localStorage.setItem(key, JSON.stringify({categories: null, types: {}, communities: ['removed'], kinds: ['SAFE']}));
      state.homeAdvancedScope = null;
      const {renderHome} = await import('/front/app/home-view.mjs');
      renderHome();
    });
    await expect(page.locator('.calendar-universal-card')).toHaveCount(3);
    expect(errors).toEqual([]);
  });

test('TDZ agenda groups Paris days, uses one filter bar and ignores obsolete advanced filters', async ({page}) => {
  await page.clock.setFixedTime(Date.parse('2090-10-13T08:00:00Z'));
  const base = {...start(), date: '2090-10-13', startsAt: Date.parse('2090-10-13T12:00:00Z')};
  const tomorrow = {...base, id: 'tomorrow', date: '2090-10-14', startsAt: Date.parse('2090-10-14T12:00:00Z')};
  const second = {...base, id: 'second', time: '18:00', startsAt: Date.parse('2090-10-13T16:00:00Z')};
  const solo = race('lmu', {
    format: 'solo',
    sim: 'lmu',
    name: 'Solo OPEN',
    access: 'open',
    official: false,
    rounds: [{circuit: 'spa', durationMinutes: 120, categories: []}],
    details: {type: 'OPEN'},
    categories: [],
    departures: [base, second, tomorrow]
  });
  await page.addInitScript(() => {
    localStorage.setItem('endurance_manager_locale', 'fr');
    if (!localStorage.getItem('em_filters_v3:tdz-home:all:alpha:111111111111111111'))
      localStorage.setItem(
        'em_filters_v3:tdz-home:all:alpha:111111111111111111',
        JSON.stringify({view: 'list', advanced: {sims: ['iracing'], kinds: ['SAFE'], from: '2091-01-01'}})
      );
  });
  await boot(page, 'lmu', [solo], false, true);
  await page.goto('/lmu/#accueil');
  const list = page.locator('.tdz-agenda'),
    days = list.locator('.tdz-agenda-day[data-day]');
  await expect(days).toHaveCount(2);
  // Vision pilote: a pilot of several communities sees his whole calendar by default (no implicit « Events TDZ »).
  await expect(page.getByRole('button', {name: 'Events TDZ', exact: true})).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', {name: 'Tout', exact: true})).toHaveAttribute('aria-pressed', 'true');
  await expect(days.first()).toHaveAttribute('data-day', '2090-10-13');
  await expect(days.last()).toHaveAttribute('data-day', '2090-10-14');
  await expect(days.first().locator('.calendar-universal-card')).toHaveCount(1);
  await expect(days.first().locator('.calendar-time-wide .week-plan-row')).toHaveCount(2);
  await expect(days.last().locator('.calendar-universal-card')).toHaveCount(1);
  for (const width of [1440, 390]) {
    await page.setViewportSize({width, height: 900});
    const heading = await days.first().locator('h2').boundingBox(),
      card: any = await days.first().locator('.calendar-universal-card').boundingBox(),
      row = await days.first().boundingBox();
    if (width > 760) {
      // List uses a fixed date column rather than the old 25% split.
      expect(heading.width).toBeGreaterThanOrEqual(130);
      expect(heading.width).toBeLessThanOrEqual(170);
      expect(card.x).toBeGreaterThanOrEqual(heading.x + heading.width - 1);
      expect(card.width / row.width).toBeGreaterThan(0.85);
      expect(card.x + card.width).toBeCloseTo(row.x + row.width, 0);
    } else {
      expect(card.y).toBeGreaterThan(heading.y);
      expect(card.width / row.width).toBeGreaterThan(0.95);
    }
    expect(await list.evaluate((el: any) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
  // « Tout » by default (several communities): the endurance filters are offered.
  await expect(page.locator('[data-action="home-advanced-toggle"]')).toHaveCount(1);
  await page.getByRole('button', {name: 'Endurance LMU', exact: true}).click();
  await expect(list.locator('.calendar-universal-card')).toHaveCount(0);
  await page.getByRole('button', {name: 'Tout', exact: true}).click();
  await expect(page.getByRole('button', {name: 'Tout', exact: true})).toHaveAttribute('aria-pressed', 'true');
  await expect(list.locator('.calendar-universal-card')).toHaveCount(2);
  await page.reload();
  await expect(page.getByRole('button', {name: 'Tout', exact: true})).toHaveAttribute('aria-pressed', 'true');
  await expect(list.locator('.calendar-universal-card')).toHaveCount(2);
  await page.getByRole('button', {name: 'Semaine suivante'}).click();
  await expect(list.locator('.calendar-universal-card')).toHaveCount(0);
  await page.getByRole('button', {name: 'Semaine précédente'}).click();
  await expect(list.locator('.calendar-universal-card')).toHaveCount(2);
  await page.getByRole('button', {name: 'Semaine', exact: true}).click();
  await expect(page.locator('.week-block').filter({hasText: 'Solo OPEN'})).toHaveCount(2);
  await expect(page.locator('[data-action="home-advanced-toggle"]')).toHaveCount(1);
  await page.getByRole('button', {name: 'Mois', exact: true}).click();
  await expect(page.locator('.cal')).toBeVisible();
  await expect(page.locator('[data-action="home-advanced-toggle"]')).toHaveCount(1);
  await page.getByRole('button', {name: 'Endurance LMU', exact: true}).click();
  await expect(page.locator('[data-action="home-advanced-toggle"]')).toHaveCount(1);
  await page.locator('[data-action="home-advanced-toggle"]').click();
  await expect(page.locator('[data-group="categories"]')).not.toHaveCount(0);
});

test('opening TDZ home resets dates, while browsing and switching views preserves the selected week', async ({page}) => {
  // This long scenario runs more than twenty interactions on the mobile WebKit runner.
  // Keep the individual assertions unchanged; allow the full scenario to finish.
  test.setTimeout(60000);
  await page.setViewportSize({width: 1440, height: 900});
  await page.clock.setFixedTime(Date.parse('2030-11-26T08:00:00Z'));
  const event = race('lmu', {
    format: 'solo',
    sim: 'lmu',
    name: 'Solo OPEN',
    access: 'open',
    official: false,
    rounds: [{circuit: 'spa', durationMinutes: 120, categories: []}],
    details: {type: 'OPEN'},
    categories: [],
    departures: [{...start(), date: '2030-11-27', startsAt: Date.parse('2030-11-27T12:00:00Z')}]
  });
  await boot(page, 'lmu', [event], false, true);
  await page.locator('#navigation .nav-week-button').click();
  const label = page.locator('.week-label');
  const prev = page.getByRole('button', {name: 'Semaine précédente'});
  const next = page.getByRole('button', {name: 'Semaine suivante'});
  const view = name => page.getByRole('button', {name, exact: true});
  await expect(label).toContainText('Cette semaine');
  await view('Tout').click();
  await prev.click();
  await expect(label).toContainText('La semaine dernière');
  await view('Liste').click();
  await expect(label).toContainText('La semaine dernière');
  await view('Mois').click();
  await expect(page.locator('.cal-month.on')).toHaveAttribute('data-month', '2030-11');
  await view('Semaine').click();
  await expect(label).toContainText('La semaine dernière');
  await page.locator('#navigation .nav-week-button').click();
  await expect(label).toContainText('Cette semaine');
  await expect(view('Tout')).toHaveAttribute('aria-pressed', 'true');
  await view('Mois').click();
  await view('Liste').click();
  await expect(label).toContainText('Cette semaine');
  await expect(page.locator('.tdz-agenda')).toContainText('Solo OPEN');
  await next.click();
  await expect(label).toContainText('La semaine prochaine');
  await page.locator('#navigation [data-action="my-entries"]').click();
  await expect(page).toHaveURL(/#inscriptions$/);
  await page.locator('#navigation .nav-week-button').click();
  await expect(view('Liste')).toHaveAttribute('aria-pressed', 'true');
  await expect(label).toContainText('Cette semaine');
  await view('Mois').click();
  await page.locator('.cal-shift').first().click();
  await expect(page.locator('.cal-month.on')).toHaveAttribute('data-month', '2030-10');
  await page.locator('#navigation .nav-week-button').click();
  await expect(page.locator('.cal-month.on')).toHaveAttribute('data-month', '2030-11');
  await page.locator('.cal-num[data-day="2030-11-12"]').click();
  await view('Semaine').click();
  await expect(label).toContainText('du 11 novembre');
  await page.locator('#navigation [data-action="my-entries"]').click();
  await expect(page).toHaveURL(/#inscriptions$/);
  await page.goBack();
  await expect(page).toHaveURL(/#accueil$/);
  await expect(label).toContainText('du 11 novembre');
  await expect(view('Tout')).toHaveAttribute('aria-pressed', 'true');
});

test('TDZ weekly list keeps full cards and natural page scrolling on all screens', async ({page}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await page.clock.setFixedTime(Date.parse('2090-10-09T08:00:00Z'));
  const date = i => '2090-10-' + String(9 + i).padStart(2, '0');
  const make = (i, j) =>
    race('lmu', {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa' + String(i * 10 + j).padStart(3, '0'),
      name: 'Event ' + i + '-' + j,
      format: 'solo',
      sim: 'lmu',
      access: 'open',
      official: false,
      details: {type: 'OPEN'},
      rounds: [{circuit: 'spa', durationMinutes: 120, categories: []}],
      categories: [],
      departures: [
        {
          ...start('d-' + i + '-' + j),
          date: date(i),
          startsAt: Date.parse(date(i) + 'T12:00:00Z') + j * 3600000,
          time: String(14 + j).padStart(2, '0') + ':00'
        }
      ]
    });
  const events = Array.from({length: 7}, (_, i) => make(i, 0));
  events.push(...Array.from({length: 5}, (_, j) => make(3, j + 1)));
  await page.addInitScript(() => localStorage.setItem('endurance_manager_locale', 'fr'));
  await boot(page, 'lmu', events, false, true);
  await page.goto('/lmu/#accueil');
  await page.getByRole('button', {name: 'Liste', exact: true}).click();
  const agenda = page.locator('.tdz-agenda'),
    days = agenda.locator('.tdz-agenda-day[data-day]'),
    busy = days.nth(3).locator('.tdz-agenda-cards');
  await expect(days).toHaveCount(7);
  await expect(busy.locator('.calendar-universal-card')).toHaveCount(6);
  for (const [width, height] of [
    [1440, 900],
    [1280, 768],
    [390, 844]
  ]) {
    await page.setViewportSize({width, height});
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(busy).not.toHaveCSS('overflow-y', 'auto');
    expect(await busy.evaluate((el: any) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    const first = await days.first().boundingBox(),
      last = await days.last().boundingBox();
    expect(first.y).toBeGreaterThan(0);
    expect(last.y + last.height).toBeGreaterThan(height);
    await days.last().scrollIntoViewIfNeeded();
    await expect(days.last()).toBeInViewport();
    expect(await agenda.evaluate((el: any) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await expect(busy.locator('.calendar-universal-card').last()).toBeVisible();
  }
});

test('community choices update the whole race view and never hide a private event', async ({page}) => {
  const event = race('lmu', {
    absences: [
      {name: 'Absent Alpha', roleColor: '#ffcc66'},
      {name: 'Absent Beta', communityId: 'beta'}
    ],
    departures: [start(), {...start('next'), date: '2090-10-16', startsAt: Date.parse('2090-10-16T12:00:00Z')}]
  });
  for (const departure of event.departures)
    departure.availability = [
      {
        id: `a-${departure.id}`,
        participantId: 'a',
        name: 'Pilot Alpha',
        mine: true,
        status: 'whole',
        category: 'GT3',
        carAny: true,
        community: alpha
      },
      {id: `b-${departure.id}`, participantId: 'b', name: 'Pilot Beta', status: 'whole', category: 'GT3', carAny: true, community: beta}
    ];
  await boot(page, 'lmu', [event]);
  await page.evaluate(async id => {
    const {state} = await import('/front/app/core.mjs');
    state.categoryEntry = true;
    state.categoryEntryPeek = id;
    state.currentEventId = id;
    const {renderEvent} = await import('/front/app/event-view.mjs');
    renderEvent();
  }, event.id);
  await expect(page.locator('.ce-board-name')).toHaveCount(1);
  await expect(page.locator('.ce-board-name')).toContainText('Pilot Alpha');
  await expect(page.locator('.event-absences')).toContainText('Absent Alpha');
  await expect(page.locator('.event-absences')).not.toContainText('Absent Beta');
  await expect(page.locator('.event-absences .pilot-avatar')).toHaveText('AA');
  await expect(page.locator('.event-absences .pilot-id-name')).toHaveCSS('color', 'rgb(255, 204, 102)');
  // One community on the page: no logo in front of the names; several: each says its own.
  const tags = page.locator('.ce-board .community-tag, .planning-start .community-tag, .departure-fold .community-tag');
  await expect(tags).toHaveCount(0);
  await page.locator('.race-community-filter [data-community=""]').click();
  await expect(page.locator('.ce-board-name')).toHaveCount(2);
  await expect(page.locator('.ce-board-name .community-tag')).toHaveCount(2);
  await expect(page.locator('.event-absences')).toContainText('Absent Beta');
  await page.locator('.race-community-filter [data-community="beta"]').click();
  await expect(page.locator('.ce-board-name')).toHaveCount(1);
  await expect(page.locator('.ce-board-name')).toContainText('Pilot Beta');
  await expect(tags).toHaveCount(0);
  await expect(page.locator('.event-absences')).not.toContainText('Absent Alpha');
  await page.evaluate(async () => {
    const {state} = await import('/front/app/core.mjs');
    state.events[0].official = false;
    const {renderEvent} = await import('/front/app/event-view.mjs');
    renderEvent();
  });
  await expect(page.locator('.race-community-filter')).toHaveCount(0);
  await expect(page.locator('.ce-board-name')).toHaveCount(2);
});

for (const game of ['lmu', 'iracing'])
  test(`${game}: endurance opens on first tap and mouse hover preserves card size`, async ({page}) => {
    await page.setViewportSize({width: 390, height: 844});
    await boot(page, game, [race(game)]);
    const card: any = page.locator('.calendar-universal-card.is-endurance'),
      body = card.locator('.week-block-body');
    await expect(card).toBeVisible();
    await page.mouse.move(0, 0);
    const background = () => card.evaluate((el: any) => getComputedStyle(el).backgroundImage);
    const panorama = game === 'lmu' ? '/images/endurance/lmu-pano/spa.webp' : '/images/endurance/iracing-pano/iracing-spa.webp';
    expect(await background()).not.toContain(panorama);
    if (await page.evaluate(() => matchMedia('(hover:hover) and (pointer:fine)').matches)) {
      const before = await card.boundingBox();
      await card.hover();
      expect(await background()).toContain(panorama);
      const after = await card.boundingBox();
      expect(after.width).toBeCloseTo(before.width, 0);
      expect(after.height).toBeCloseTo(before.height, 0);
      await page.mouse.move(0, 0);
      expect(await background()).not.toContain(panorama);
    }
    if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await card.tap();
    else await card.click();
    const detail = page.locator('.race-header.is-endurance-detail');
    await expect(detail).toBeVisible();
    await expect(detail.getByRole('heading', {name: 'Special official'})).toBeVisible();
  });

for (const enabled of [true, false])
  test('pilot space on iRacing and shared home, module ' + enabled, async ({page}) => {
    await page.setViewportSize({width: 1366, height: 900});
    await boot(page, 'iracing', [race('iracing')], enabled);
    const link = page.locator('#navigation .nav-plugin-button');
    await expect(link).toHaveCount(enabled ? 1 : 0);
    if (enabled) await expect(link).toBeVisible();
    await page.locator('#navigation .nav-week-button').click();
    await expect(link).toHaveCount(enabled ? 1 : 0);
    await page.setViewportSize({width: 390, height: 844});
    const mobile = page.locator('.tab-bar [data-tab="nav-plugin-button"]');
    await expect(mobile).toHaveCount(enabled ? 1 : 0);
    if (enabled) await expect(mobile).toBeVisible();
  });

test('iRacing circuit photos load independently in compact cards, previews and details', async ({page}, testInfo) => {
  test.setTimeout(90000);
  const circuits = ['iracing-spa', 'iracing-bathurst', 'iracing-laguna-seca', 'iracing-tbd'];
  const events = circuits.map((circuit, index) =>
    race('iracing', {id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa' + index, circuit, name: 'Artwork ' + circuit})
  );
  await boot(page, 'iracing', events);
  const canHover = await page.evaluate(() => matchMedia('(hover:hover) and (pointer:fine)').matches);
  for (const width of [1440, 390]) {
    await page.setViewportSize({width, height: 900});
    await page.mouse.move(0, 0);
    for (const [index, circuit] of circuits.entries()) {
      const card: any = page.locator('.calendar-universal-card.is-endurance[data-id="' + events[index].id + '"]');
      const art = card.locator('.endurance-card-head'),
        body = card.locator('.week-block-body');
      const cover = index === 3 ? '/images/endurance/iracing.webp' : '/images/endurance/iracing/' + circuit + '.webp';
      const pano = index === 3 ? cover : '/images/endurance/iracing-pano/' + circuit + '.webp';
      await expect(card).toBeVisible();
      expect(await art.evaluate((el: any) => getComputedStyle(el, '::before').backgroundImage)).toContain(cover);
      const before = await card.boundingBox();
      if (canHover) {
        await card.hover();
        expect(await card.evaluate((el: any) => getComputedStyle(el).backgroundImage)).toContain(pano);
        expect(await card.evaluate((el: any) => getComputedStyle(el).backgroundImage)).not.toContain('/lmu-pano/');
      }
      expect(
        await page.evaluate(
          async urls => {
            for (const url of urls) {
              const img = new Image();
              img.src = url;
              await img.decode();
              if (!img.naturalWidth) return false;
            }
            return true;
          },
          [cover, pano]
        )
      ).toBe(true);
      const after = await card.boundingBox();
      expect(after.width).toBeCloseTo(before.width, 0);
      expect(after.height).toBeCloseTo(before.height, 0);
      await testInfo.attach(circuit + '-' + width, {body: await card.screenshot(), contentType: 'image/png'});
      if (canHover) await page.mouse.move(0, 0);
    }
  }
  for (const [index, circuit] of circuits.slice(0, 3).entries()) {
    await page.goto('/iracing/#event=' + events[index].id);
    const detail = page.locator('.race-header.is-endurance-detail');
    await expect(detail).toHaveClass(new RegExp('endurance-track-' + circuit));
    const hero = detail.locator('.endurance-detail-hero');
    expect(await hero.evaluate((el: any) => getComputedStyle(el).backgroundImage)).toContain(
      '/images/endurance/iracing-pano/' + circuit + '.webp'
    );
    await expect(detail.getByRole('heading', {name: events[index].name})).toBeVisible();
  }
});

test('all named iRacing circuit images decode and stay separate from LMU', async ({page}) => {
  test.setTimeout(90000);
  await boot(page, 'iracing', [race('iracing')]);
  const failures = await page.evaluate(async () => {
    const {GAME_CATALOGS} = await import('/shared/catalog.mjs');
    const {IRACING_ARTWORK, enduranceArtworkClass, endurancePreviewClass} = await import('/front/endurance-card.mjs');
    const bad = [];
    for (const {id} of GAME_CATALOGS.iracing.circuits.filter(c => !c.random && !c.id.endsWith('-tbd'))) {
      if (
        !Object.hasOwn(IRACING_ARTWORK, id) ||
        !enduranceArtworkClass({circuit: id}, 'iracing').includes(id) ||
        !endurancePreviewClass({circuit: id}, 'iracing').includes(id) ||
        enduranceArtworkClass({circuit: id}, 'lmu')
      )
        bad.push(id + ' registry');
      for (const dir of ['iracing', 'iracing-pano']) {
        const img = new Image();
        img.src = '/images/endurance/' + dir + '/' + id + '.webp';
        try {
          await img.decode();
          if (!img.naturalWidth || !img.naturalHeight) bad.push(img.src);
        } catch {
          bad.push(img.src);
        }
      }
    }
    return bad;
  });
  expect(failures).toEqual([]);
});

for (const game of ['lmu', 'iracing'])
  test(`${game}: mixed home agenda uses each endurance's own catalog`, async ({page}) => {
    await page.clock.setFixedTime(Date.parse('2090-10-13T08:00:00Z'));
    await page.addInitScript(() => {
      localStorage.setItem('endurance_manager_locale', 'fr');
      localStorage.setItem('em_filters_v3:tdz-home:all:alpha:111111111111111111', JSON.stringify({view: 'list'}));
    });
    const events = [
      race('lmu', {id: 'mixed-lmu', name: 'LMU series', eventType: 'lmu', categories: ['Hypercar', 'GT3', 'Unknown class']}),
      race('iracing', {
        id: 'mixed-iracing',
        name: 'iRacing series',
        eventType: 'lmu',
        categories: ['GTP', 'LMP2 P217', 'GT3', 'Porsche Cup', 'Production']
      })
    ];
    await boot(page, game, events, false, true);
    await page.goto(`/${game}/#accueil`);
    await page.getByRole('button', {name: 'Tout', exact: true}).click();
    const lmu = page.locator('.tdz-agenda .calendar-universal-card[data-id="mixed-lmu"]');
    const iracing = page.locator('.tdz-agenda .calendar-universal-card[data-id="mixed-iracing"]');
    await expect(lmu).toHaveCount(1);
    await expect(iracing).toHaveCount(1);
    await expect(lmu.locator('.endurance-card-identity')).toHaveText('LMU Endurance');
    await expect(iracing.locator('.endurance-card-identity')).toHaveText('iRacing Endurance');
    await expect(lmu.locator('.week-block-circuit')).not.toHaveText('Circuit à préciser');
    await expect(iracing.locator('.week-block-circuit')).not.toHaveText('Circuit à préciser');
    for (const [card, files] of [
      [lmu, ['HC.png', 'category-small/GT3.webp']],
      [iracing, ['iracing-gtp.svg', 'iracing-lmp2.svg', 'iracing-gt3.svg', 'iracing-cup.svg', 'iracing-production.svg']]
    ] as any[]) {
      await expect(card.locator('.category-logo')).toHaveCount(files.length);
      for (const file of files) await expect(card.locator(`img.category-logo[src="/images/${file}"]`)).toHaveCount(1);
      await expect(card.locator('.category-text-logo')).toHaveCount(0);
    }
    await expect(lmu.locator('.event-category-badge').filter({hasText: 'Unknown class'})).toHaveCount(1);
  });

test('TDZ home prioritises community events and streams with Tout on desktop and mobile', async ({page}) => {
  await page.clock.setFixedTime(Date.parse('2090-10-13T06:00:00Z'));
  const slot = (id, time, availability = []) => ({
    id,
    date: '2090-10-13',
    time,
    startsAt: Date.parse('2090-10-13T' + time + ':00+02:00'),
    availability,
    crews: []
  });
  const solo = (id, name, time, sim = 'lmu') =>
    race('lmu', {
      id,
      name,
      format: 'solo',
      sim,
      access: 'open',
      official: false,
      categories: [],
      rounds: sim === 'stream' ? [] : [{circuit: 'spa', durationMinutes: 30, categories: []}],
      details: sim === 'stream' ? {streamTime: time, streamEnd: '22:00', activity: 'Discussion'} : {type: 'OPEN'},
      departures: [slot(id, time)]
    });
  const events = [
    race('lmu', {id: 'plain-first', name: 'Endurance matin', departures: [slot('early', '10:00')]}),
    solo('tdz-late', 'TDZ soir', '20:00'),
    race('lmu', {id: 'plain-second', name: 'Endurance après-midi', departures: [slot('afternoon', '14:00')]}),
    solo('tdz-stream', 'Stream indépendant', '21:00', 'stream'),
    race('lmu', {
      id: 'streamed-endu',
      name: 'Endurance streamée',
      departures: [
        slot('streamed', '16:00', [{id: 'reg', name: 'Pilote', status: 'whole', category: 'GT3', streamTime: '15:30', streamEnd: '18:30'}])
      ]
    }),
    solo('tdz-early', 'TDZ midi', '12:00')
  ];
  await page.addInitScript(() => localStorage.setItem('endurance_manager_locale', 'fr'));
  await boot(page, 'lmu', events, false, true);
  await page.goto('/lmu/#accueil');
  await page.getByRole('button', {name: 'Tout', exact: true}).click();
  const names = ['Endurance streamée', 'Stream indépendant', 'TDZ midi', 'TDZ soir', 'Endurance matin', 'Endurance après-midi'];
  for (const width of [1440, 390]) {
    await page.setViewportSize({width, height: 900});
    for (const [view, selector] of [
      ['Semaine', '.week-block'],
      ['Liste', '.tdz-agenda .calendar-universal-card'],
      ['Mois', '.cal-side .calendar-universal-card']
    ]) {
      await page.getByRole('button', {name: view, exact: true}).click();
      if (view === 'Mois') await page.locator(`${width > 760 ? '.cal-num' : '.cal-tap'}[data-day="2090-10-13"]`).click();
      const cards = page.locator(selector);
      await expect(cards).toHaveCount(names.length);
      for (const [index, name] of names.entries()) await expect(cards.nth(index)).toContainText(name);
    }
  }
});

test('unified home for endurance-only communities, seven-day list and standalone menu', async ({page}) => {
  await page.clock.setFixedTime(Date.parse('2090-10-13T08:00:00Z'));
  const lmu = race('lmu', {name: 'LMU this week'}),
    ir = race('iracing', {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      name: 'iRacing next week',
      departures: [{...start(), date: '2090-10-16', startsAt: Date.parse('2090-10-16T12:00:00Z')}]
    });
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    let data: any = {ok: true};
    if (url.pathname === '/api/session')
      data = {
        user: {id: '111111111111111111', name: 'Pilote', communityIntroSeen: true},
        access: 'member',
        permissions: ['access', 'endurance'],
        combos: true,
        community: alpha,
        communities: [alpha],
        soloRaces: false,
        eventTdz: false
      };
    else if (url.pathname === '/api/races')
      data = {events: url.searchParams.get('scope') === 'archived' ? [] : url.searchParams.get('game') === 'iracing' ? [ir] : [lmu]};
    else if (url.pathname === '/api/participants') data = {participants: []};
    else if (url.pathname.includes('notifications')) data = {notifications: [], unread: 0};
    await route.fulfill({contentType: 'application/json', body: JSON.stringify(data)});
  });
  await page.goto('/lmu/#accueil');
  await expect(page.locator('#navigation .nav-endurance-button,#navigation .nav-events-button,#navigation .nav-game-switcher')).toHaveCount(
    0
  );
  await page.getByRole('button', {name: 'Liste', exact: true}).click();
  const list = page.locator('.tdz-agenda');
  await expect(list).toContainText('LMU this week');
  await expect(list).not.toContainText('iRacing next week');
  await page.getByRole('button', {name: 'Semaine suivante'}).click();
  await expect(list).toContainText('iRacing next week');
  await expect(list).not.toContainText('LMU this week');
  await page.getByRole('button', {name: 'Semaine', exact: true}).click();
  await expect(page.locator('.week-label')).toContainText('La semaine prochaine');
  await page.getByRole('button', {name: 'Mois', exact: true}).click();
  await expect(page.locator('.cal')).toBeVisible();
  await page.goto('/simhub.html');
  await expect(page.locator('#navigation .nav-week-button')).toHaveCount(1);
  await expect(page.locator('#navigation .nav-events-button,#navigation .nav-endurance-button')).toHaveCount(0);
});

test('calendar short circuit labels, weather and the duration stay readable in both views', async ({page}, testInfo) => {
  // Two views at four widths with eight captures: 24 to 31 s on GitHub's emulated iPhone, for a default limit of 30 s.
  test.setTimeout(90_000);
  await page.clock.setFixedTime(Date.parse('2090-10-13T08:00:00Z'));
  await page.addInitScript(() => localStorage.setItem('endurance_manager_locale', 'fr'));
  const events = [
    race('lmu', {
      id: 'compact-lmu',
      name: '6h de COTA',
      circuit: 'imola',
      details: {weather: 'dry'},
      categories: ['Hypercar', 'LMP2 WEC', 'GT3'],
      durationMinutes: 360
    }),
    race('iracing', {
      id: 'compact-ir',
      name: 'Production Endurance Challenge',
      circuit: 'iracing-vir',
      details: {weatherSlots: ['clear', 'overcastRain']},
      categories: ['Production']
    })
  ];
  await boot(page, 'lmu', events, false, true);
  await page.getByRole('button', {name: 'Tout', exact: true}).click();
  for (const [view, scope] of [
    ['Semaine', '.week-grid'],
    ['Liste', '.tdz-agenda']
  ]) {
    await page.getByRole('button', {name: view, exact: true}).click();
    for (const width of [320, 390, 1440, 1920]) {
      await page.setViewportSize({width, height: 900});
      const cards = page.locator(scope + ' .calendar-universal-card.is-endurance');
      await expect(cards).toHaveCount(2);
      for (const [id, short, full, weather] of [
        ['compact-lmu', 'Imola WEC', 'Autodromo Enzo e Dino Ferrari (WEC)', 'Sec'],
        ['compact-ir', 'Virginia International', 'Virginia International Raceway', 'Dégagé → Couvert, pluie']
      ]) {
        const card = cards.filter({has: page.locator('.week-circuit-short', {hasText: short})});
        await expect(card).toHaveAttribute('data-id', id);
        await expect(card.locator('.week-block-circuit')).toHaveText(short);
        await expect(card.locator('.week-circuit-short')).toBeVisible();
        await expect(card.locator('.week-block-circuit')).toHaveAttribute('title', full);
        const icon = card.locator('.calendar-race-line .calendar-weather-icon');
        await expect(icon).toBeVisible();
        await expect(icon).toHaveAttribute('aria-label', 'Météo : ' + weather);
        await expect(card.locator('.calendar-card-detail')).not.toContainText(weather);
        const boxes = await card.evaluate((el: any) => {
          const rect = selector => el.querySelector(selector).getBoundingClientRect().toJSON();
          return {
            card: el.getBoundingClientRect().toJSON(),
            top: rect('.calendar-card-top'),
            identity: rect('.calendar-card-identity'),
            duration: rect('.endurance-card-duration'),
            weather: rect('.calendar-weather-icon'),
            body: rect('.week-block-body'),
            art: rect('.endurance-card-head')
          };
        });
        expect(boxes.duration.y).toBeCloseTo(boxes.top.y, 0);
        expect(boxes.duration.right).toBeCloseTo(boxes.top.right, 0);
        expect(boxes.identity.right).toBeLessThanOrEqual(boxes.duration.left + 1);
        expect(boxes.weather.right).toBeLessThanOrEqual(boxes.body.right + 1);
        if (width >= 761) expect(boxes.art.width / boxes.card.width).toBeLessThanOrEqual(0.34);
        if (width === 1440 || width === 390)
          await testInfo.attach(id + '-' + view + '-' + width, {body: await card.screenshot(), contentType: 'image/png'});
      }
    }
  }
});
