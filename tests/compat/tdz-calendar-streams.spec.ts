import {test, expect} from '@playwright/test';
// EVENT TDZ month (Nathan 2026-11-08): the endurance starts the community streams (« Je streame ce départ ») sit in the
// calendar with their simulator, duration, and stream marker; a stream announced during one of them is shown once;
// the other endurances stay in Endurance. Filters: Tout, Events, Streams, Mes courses.
const pad = value => String(value).padStart(2, '0');
// Keep fixtures and browser on the same Paris month, even when CI crosses midnight.
const now = new Date('2026-11-25T10:00:00Z'),
  next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
const month = `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}`,
  season = `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}`;
// Paris winter or summer time does not matter here: times are given as the site stores them.
const at = (day, time) => ({date: `${month}-${pad(day)}`, time, startsAt: Date.parse(`${month}-${pad(day)}T${time}:00+01:00`)});
const reg = (id, name, more = {}) => ({id, name, status: 'whole', category: 'GT3', ...more});
const events = [
  {
    id: 'open-1',
    name: 'OPEN LMU Monza',
    format: 'solo',
    sim: 'lmu',
    access: 'open',
    details: {type: 'OPEN'},
    rounds: [{circuit: 'monza'}],
    categories: [],
    version: 1,
    absences: [],
    departures: [{id: 'o1', ...at(3, '21:00'), availability: [reg('a', 'Pilote A')], crews: []}]
  },
  {
    id: 'safe-ir',
    name: 'SAFE iRacing',
    format: 'solo',
    sim: 'iracing',
    access: 'safe',
    details: {type: 'SAFE'},
    categories: [],
    version: 1,
    absences: [],
    departures: [{id: 'ir1', ...at(4, '21:00'), availability: [], crews: []}]
  },
  {
    id: 'safe-ace',
    name: 'SAFE ACE',
    format: 'solo',
    sim: 'ace',
    access: 'safe',
    details: {type: 'SAFE'},
    categories: [],
    version: 1,
    absences: [],
    departures: [{id: 'ace1', ...at(5, '21:00'), availability: [], crews: []}]
  },
  {
    id: 'endu-1',
    name: 'Nurburgring Endurance Championship',
    format: 'endurance',
    circuit: 'spa',
    eventType: 'lmu',
    official: true,
    categories: ['GT3'],
    durationHours: 4,
    durationMinutes: 240,
    version: 1,
    absences: [],
    departures: [
      {
        id: 'n1',
        ...at(8, '14:00'),
        endsAt: at(8, '14:00').startsAt + 4 * 3600000,
        availability: [
          reg('r1', 'La Praline', {streamTime: '13:30', streamEnd: '18:30', streamUrl: 'https://www.twitch.tv/tondeuz'}),
          reg('r2', 'Paul')
        ],
        crews: [{id: 'c1', name: '01', registrationIds: ['r1', 'r2']}]
      },
      {
        id: 'n2',
        ...at(8, '18:00'),
        availability: [reg('r1', 'La Praline', {streamTime: '17:30', streamEnd: '22:30', streamUrl: 'https://www.youtube.com/@tondeuz'})],
        crews: []
      }
    ]
  },
  {
    id: 'endu-2',
    name: '6h de Spa',
    format: 'endurance',
    circuit: 'spa',
    eventType: 'special',
    official: true,
    categories: ['GT3'],
    durationHours: 6,
    durationMinutes: 360,
    version: 1,
    absences: [],
    departures: [
      {id: 's1', ...at(15, '15:00'), endsAt: at(15, '15:00').startsAt + 6 * 3600000, availability: [reg('r3', 'Pilote C')], crews: []}
    ]
  },
  {
    id: 'stream-same',
    name: 'Stream du Nurburgring',
    format: 'solo',
    sim: 'stream',
    details: {streamTime: '13:00', activity: 'LMU'},
    categories: [],
    version: 1,
    absences: [],
    departures: [{id: 'x1', ...at(8, '13:00'), availability: [], crews: []}]
  },
  {
    id: 'stream-free',
    name: 'Soirée setups',
    format: 'solo',
    sim: 'stream',
    details: {streamTime: '20:30', activity: 'Discussion'},
    categories: [],
    version: 1,
    absences: [],
    departures: [{id: 'x2', ...at(19, '20:30'), availability: [], crews: []}]
  }
];
// A crowded day with a streamed endurance and four other events.
for (let i = 0; i < 4; i++)
  events.push({
    id: 'extra-' + i,
    name: 'OPEN Essai ' + i,
    format: 'solo',
    sim: 'lmu',
    access: 'open',
    details: {type: 'OPEN'},
    categories: [],
    rounds: [],
    version: 1,
    absences: [],
    departures: [{id: 'e' + i, ...at(8, '09:00'), availability: [], crews: []}]
  });
for (const width of [1440, 1024, 430, 390, 360, 320])
  test(`EVENT TDZ month: streamed endurances, one stream, filters at ${width}px`, async ({page}, info) => {
    await page.setViewportSize({width, height: 1000});
    await page.clock.setFixedTime(now);
    const errors = [];
    page.on('pageerror', (error: any) => errors.push(error.message));
    await page.route('**/api/**', route => {
      const request = route.request(),
        url = new URL(request.url());
      let data: any = {ok: true};
      if (url.pathname === '/api/session')
        data = {
          user: {id: '111111111111111111', name: 'La Praline', communityIntroSeen: true},
          access: 'member',
          permissions: ['access', 'endurance', 'solo_open'],
          soloRaces: true,
          eventTdz: true,
          eventTypes: ['OPEN', 'SAFE', 'BOULOULES', 'TONDEUZ TRAINING'],
          tdzSeason: {start: season, months: 12, version: 1},
          community: {id: 'tdz', slug: 'tdz', name: 'TDZ', appearance: {}},
          communities: []
        };
      else if (['/api/events', '/api/races'].includes(url.pathname))
        data = {events: url.searchParams.get('game') === 'iracing' ? [] : events};
      else if (url.pathname.includes('notifications')) data = {notifications: [], unread: 0};
      return route.fulfill({contentType: 'application/json', body: JSON.stringify(data)});
    });
    await page.addInitScript(() => {
      localStorage.setItem('endurance_manager_locale', 'fr');
      localStorage.setItem('calendar-view:solo', 'month');
      document.cookie = 'em_sim=lmu; Path=/';
    });
    await page.goto('/events/');
    await page.locator('.cal-shift').last().click();
    await expect(page.locator('.cal-month.on')).toHaveAttribute('data-month', month);
    const grid = page.locator('.cal-grid');
    await expect(grid).toBeVisible();
    const logo = grid
      .locator(width > 760 ? '.cal-cell.t-open .cal-art .event-access-logo' : '.cal-line.t-open .cal-mobile-art .event-access-logo')
      .first();
    await expect(logo).toBeVisible();
    expect((await logo.boundingBox()).height).toBeGreaterThanOrEqual(width > 700 ? 40 : 15);
    expect(await grid.evaluate((el: any) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    if (width > 700) {
      const streamed = grid.locator('.cal-cell.is-endurance.sim-lmu', {hasText: 'Nurburgring'});
      await expect(streamed.locator('.cal-stream-mark')).toBeVisible();
      await expect(streamed.locator('.cal-duration')).toHaveText('4H');
      await expect(streamed).toContainText('2 départs');
      await expect(grid.locator('.cal-cell', {hasText: 'Soirée setups'})).toBeVisible();
    } else {
      const streamed = grid.locator('.cal-line.is-endurance.sim-lmu.has-stream', {hasText: 'Nurburgring'});
      await expect(streamed.locator('.cal-duration')).toHaveText('4H');
      await expect(streamed.locator('.cal-mobile-count')).toHaveText('×2');
    }
    // Type classes remain for semantics, but the colour follows the simulator on both screen sizes.
    const cellClass = width > 700 ? '.cal-cell' : '.cal-line';
    for (const [name, sim, type] of [
      ['OPEN LMU Monza', 'lmu', 'open'],
      ['SAFE iRacing', 'iracing', 'safe'],
      ['SAFE ACE', 'ace', 'safe'],
      ['Soirée setups', 'stream', 'stream']
    ]) {
      const item = grid.locator(`${cellClass}.t-${type}.sim-${sim}`, {hasText: width > 700 ? name : name.replace(/^(OPEN|SAFE) /, '')});
      await expect(item).toBeVisible();
      const [colour, palette] = await item.evaluate((el: any) => {
        const css = getComputedStyle(el);
        return [css.getPropertyValue('--c').trim(), css.getPropertyValue('--sim').trim()];
      });
      expect(palette).not.toBe('');
      expect(colour).toBe(palette);
    }
    await expect(page.locator('.cal-legend .sim-lmu')).toHaveText('LMU');
    await expect(page.locator('.cal-legend .sim-iracing')).toHaveText('iRacing');
    await expect(page.locator('.cal-legend .sim-ace')).toHaveText('ACE');
    // The stream announced during the streamed start is that start's; the endurance nobody streams stays in Endurance.
    await expect(page.locator('.cal')).not.toContainText('Stream du Nurburgring');
    await expect(page.locator('.cal')).not.toContainText('6h de Spa');
    await expect(page.getByRole('button', {name: 'Events TDZ', exact: true})).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', {name: 'Tout', exact: true}).click();
    await expect(page.locator('.cal')).toContainText('6h de Spa');
    const endu = grid.locator(width > 700 ? '.cal-cell.is-endurance' : '.cal-line.is-endurance', {hasText: '6h de Spa'});
    await expect(endu).toBeVisible();
    await expect(endu.locator('.cal-sim-mark')).toHaveText('LMU');
    await expect(endu.locator('.cal-duration')).toHaveText('6H');
    await expect(endu).not.toContainText('15h');
    await grid.locator(`${width > 700 ? '.cal-num' : '.cal-tap'}[data-day="${month}-15"]`).click();
    await expect(page.locator('.cal-side')).toContainText('15h');
    const photo = endu.locator('.endurance-card-head');
    expect(await photo.evaluate((el: any) => getComputedStyle(el, '::before').display)).not.toBe('none');
    expect(await photo.evaluate((el: any) => getComputedStyle(el, '::before').backgroundImage)).toContain('/spa.webp');
    await page.getByRole('button', {name: 'Events TDZ', exact: true}).click();
    await expect(page.locator('.cal')).not.toContainText('6h de Spa');
    // The day number selects the day; clicking an event itself opens that race.
    await grid.locator(`${width > 700 ? '.cal-num' : '.cal-tap'}[data-day="${month}-08"]`).click();
    const detail = page.locator('.cal-side');
    const dayCell = grid.locator('.cal-day').filter({has: page.locator(`.cal-num[data-day="${month}-08"]`)});
    const dayCards = detail.locator('.calendar-universal-card');
    await expect(dayCards).toHaveCount(5);
    await expect(dayCards.first()).toContainText('Nurburgring Endurance Championship');
    const race = dayCards.first();
    await expect(race.locator('.calendar-stream-line')).toHaveCount(2);
    await expect(race.locator('.calendar-stream-line').first()).toContainText('13h30');
    await expect(race.locator('.calendar-stream-line').last()).toContainText('17h30');
    await expect(race.locator('.calendar-stream-line').first()).toHaveAttribute('data-stream-url', 'https://www.twitch.tv/tondeuz');
    await expect(race.locator('.calendar-stream-line').last()).toHaveAttribute('data-stream-url', 'https://www.youtube.com/@tondeuz');
    await expect(race.locator('.calendar-time-wide')).toContainText('14h');
    await expect(race.locator('.calendar-time-wide')).toContainText('18h');
    await expect(race.locator('.calendar-card-count')).toContainText('2 pilotes');
    await expect(dayCell.locator(width > 760 ? '.cal-more' : '.cal-dots > em')).toHaveText(width > 760 ? '+3 de plus' : '+3');
    if (await detail.evaluate((el: any) => getComputedStyle(el).gridColumnStart !== '8')) {
      // Under the whole month, never between two weeks (Nathan 2026-12-22).
      // Read at once: the page is scrolling to the panel.
      const gap = await detail.evaluate((el: any) => {
        const last = [...el.closest('.cal-grid').querySelectorAll('.cal-num')].at(-1).closest('.cal-day');
        return el.getBoundingClientRect().top - last.getBoundingClientRect().bottom;
      });
      expect(gap).toBeGreaterThanOrEqual(-1);
    }
    if (info.project.name.startsWith('chromium'))
      await page.screenshot({path: test.info().outputPath(`calendrier-${width}.png`), fullPage: true});
    await page.getByRole('button', {name: 'Events TDZ', exact: true}).click();
    await page.getByRole('button', {name: 'Streams', exact: true}).click();
    await expect(page.locator('.cal')).not.toContainText('OPEN LMU Monza');
    await expect(page.locator('.cal')).toContainText('Soirée setups');
    await page.getByRole('button', {name: 'Streams', exact: true}).click();
    await page.getByRole('button', {name: 'Events TDZ', exact: true}).click();
    await expect(page.locator('.cal')).toContainText('OPEN LMU Monza');
    await expect(page.locator('.cal')).toContainText('Soirée setups');
    expect(errors).toEqual([]);
  });

// The real case (Nathan 2026-11-08 12h): La Praline streams an iRacing endurance today, seen from the events' list and
// from the home's « Events » filter, with a stream announced too. Both show the stream once, through the endurance.
for (const scenario of [
  {name: 'same week', now: '2026-11-25T11:00:00Z', start: '2026-11-25T13:00:00Z', date: '2026-11-25', nextWeek: false},
  {name: 'Sunday to Monday', now: '2026-11-29T22:00:00Z', start: '2026-11-30T13:00:00Z', date: '2026-11-30', nextWeek: true},
  {
    name: 'announced stream linked by crew without streaming registration',
    now: '2026-11-25T11:00:00Z',
    start: '2026-11-25T13:00:00Z',
    date: '2026-11-25',
    nextWeek: false,
    linked: true
  }
])
  test(`a streamed iRacing endurance shows in the events list and under the home « Events » filter (${scenario.name})`, async ({page}) => {
    await page.setViewportSize({width: 1440, height: 1000});
    const errors = [];
    page.on('pageerror', (error: any) => errors.push(error.message));
    // Fixed Paris dates, including a Sunday evening when the race is in the next week.
    // Match the date, clock and timestamp that the real API supplies.
    await page.clock.setFixedTime(new Date(scenario.now));
    const start = Date.parse(scenario.start),
      date = scenario.date,
      nextWeek = scenario.nextWeek;
    const endu = {
      id: 'endu-ir',
      name: 'Nurburgring Endurance Championship',
      format: 'endurance',
      circuit: 'iracing-spa',
      eventType: 'lmu',
      official: true,
      categories: ['GT3'],
      durationHours: 4,
      durationMinutes: 240,
      version: 1,
      absences: [],
      departures: [
        {
          id: 'n1',
          date,
          time: '14:00',
          startsAt: start,
          endsAt: start + 4 * 3600000,
          availability: [{id: 'r1', name: 'La Praline', status: 'whole', category: 'GT3', streamTime: '13:30'}],
          crews: []
        }
      ]
    };
    const live: any = {
      id: 'stream-ir',
      name: 'Stream du Nurburgring',
      format: 'solo',
      sim: 'stream',
      details: {streamTime: '13:30', activity: 'iRacing'},
      categories: [],
      version: 1,
      absences: [],
      departures: [{id: 'x1', date, time: '13:30', startsAt: start - 30 * 60000, availability: [], crews: []}]
    };
    if (scenario.linked) {
      delete endu.departures[0].availability[0].streamTime;
      live.details = {...live.details, isRace: true, raceTime: '14:00', streamEnd: '18:30', streamUrl: 'https://www.twitch.tv/tondeuz'};
      live.streamCrew = {eventId: endu.id, departureId: 'n1', eventName: endu.name, crew: '01', pilots: []};
    }
    await page.route('**/api/**', route => {
      const url = new URL(route.request().url());
      let data: any = {ok: true};
      if (url.pathname === '/api/session')
        data = {
          user: {id: '111111111111111111', name: 'Nathan', communityIntroSeen: true},
          access: 'member',
          permissions: ['access', 'endurance', 'solo_open'],
          soloRaces: true,
          eventTdz: true,
          eventTypes: ['OPEN', 'SAFE'],
          community: {id: 'tdz', slug: 'tdz', name: 'TDZ', appearance: {}},
          communities: []
        };
      else if (['/api/events', '/api/races'].includes(url.pathname))
        data = {events: url.searchParams.get('game') === 'iracing' ? [endu] : [live]};
      else if (url.pathname.includes('notifications')) data = {notifications: [], unread: 0};
      return route.fulfill({contentType: 'application/json', body: JSON.stringify(data)});
    });
    await page.addInitScript(() => {
      localStorage.setItem('endurance_manager_locale', 'fr');
      localStorage.setItem('calendar-view:solo', 'list');
      localStorage.setItem('em_week_filters', '["event"]');
      document.cookie = 'em_sim=lmu; Path=/';
    });
    await page.goto('/events/');
    await expect(page.locator('.week-label')).toContainText('Cette semaine');
    if (nextWeek) await page.getByRole('button', {name: 'Semaine suivante'}).click();
    await expect(page.locator('.week-label')).toContainText(nextWeek ? 'La semaine prochaine' : 'Cette semaine');
    const list = page.locator('.event-agenda');
    await expect(
      list.locator('.calendar-universal-card', {hasText: 'Nurburgring Endurance Championship'}).locator('.calendar-stream-line')
    ).toContainText('13h30');
    await expect(list).not.toContainText('Stream du Nurburgring');
    if (scenario.linked) {
      await expect(list.locator('.calendar-universal-card.is-endurance .calendar-stream-line')).toContainText('18h30');
      await expect(list.locator('.calendar-universal-card.is-endurance .week-stream-link')).toHaveAttribute(
        'data-stream-url',
        'https://www.twitch.tv/tondeuz'
      );
    }
    // /events/ is canonicalized by the SPA to /lmu/#accueil via replaceState.
    // Navigating to that same URL is not a guaranteed document reload (Firefox).
    // Switch the actual view in place and verify that the chosen week stays selected.
    await expect(page).toHaveURL(/\/lmu\/#accueil$/);
    await page.getByRole('button', {name: 'Semaine', exact: true}).click();
    await expect(page.locator('.week-label')).toContainText(nextWeek ? 'La semaine prochaine' : 'Cette semaine');
    const card = page.locator('.week-block').filter({hasText: 'Nurburgring Endurance Championship'});
    await expect(card).toBeVisible();
    await expect(page.locator('.week-grid')).not.toContainText('Stream du Nurburgring');
    // The actual Home action must reset the date, without losing the selected view.
    await page.getByRole('button', {name: 'Calendrier', exact: true}).click();
    await expect(page.locator('.week-label')).toContainText('Cette semaine');
    if (nextWeek) {
      await expect(card).toHaveCount(0);
      await page.getByRole('button', {name: 'Semaine suivante'}).click();
      await expect(card).toBeVisible();
    }
    // A real fresh document load must reset the date too.
    await page.reload();
    await expect(page.locator('.week-label')).toContainText('Cette semaine');
    expect(errors).toEqual([]);
  });

test('TDZ logo and endurance photo share compact geometry in the home on desktop and mobile', async ({page}, info) => {
  const mobile = (page.viewportSize()?.width || 0) <= 760;
  const errors = [];
  page.on('pageerror', (error: any) => errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-11-25T10:00:00Z'));
  const date = '2026-11-25',
    startsAt = Date.parse(date + 'T20:00:00Z');
  const departure = {id: 'start', date, time: '21:00', startsAt, endsAt: startsAt + 3600000, availability: [], crews: []};
  const tdz = {
    id: 'tdz-sample',
    name: 'Course TDZ de test avec un titre particulièrement long pour vérifier le panneau du logo lorsque les informations occupent plusieurs lignes',
    format: 'solo',
    sim: 'lmu',
    access: 'safe',
    details: {type: 'SAFE', streamTime: '21:00', streamEnd: '23:00'},
    capacity: 24,
    circuit: 'cota',
    rounds: [
      {
        circuit: 'cota',
        durationMinutes: 30,
        practice: 10,
        qualifying: 5,
        categories: ['Hypercar', 'LMP2 ELMS', 'LMP2 WEC', 'GTE', 'Innovative']
      }
    ],
    categories: [],
    version: 1,
    absences: [],
    departures: [departure]
  };
  const streamCard = {
    id: 'stream-card-sample',
    name: 'Stream test carte',
    format: 'solo',
    sim: 'stream',
    details: {streamTime: '21:00', streamUrl: 'https://www.youtube.com/watch?v=test'},
    categories: [],
    version: 1,
    absences: [],
    departures: [departure]
  };
  const endu = {
    id: 'endurance-sample',
    name: 'Course endurance de test',
    format: 'endurance',
    circuit: 'cota',
    eventType: 'lmu',
    categories: ['Hypercar', 'LMP2 WEC', 'LMP2 ELMS', 'LMP3', 'GT3', 'GTE', 'Innovative'],
    durationMinutes: 120,
    version: 1,
    details: {},
    absences: [],
    departures: [12, 14, 16, 20].map(h => ({
      ...departure,
      id: 'endurance-start-' + h,
      time: h + 1 + ':00',
      startsAt: Date.parse(date + 'T' + h + ':00:00Z'),
      endsAt: Date.parse(date + 'T' + h + ':00:00Z') + 120 * 60000
    }))
  };
  endu.departures[0].availability = [{id: 'my-first', participantId: 'me', mine: true, status: 'whole'}];
  endu.departures[1].availability = [{id: 'my-second', participantId: 'me', mine: true, status: 'whole'}];
  endu.departures[1].crews = [{id: 'crew-own', name: 'Apex Racing', registrationIds: ['my-second']}];
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    let data: any = {ok: true};
    if (url.pathname === '/api/session')
      data = {
        user: {id: '111111111111111111', name: 'Nathan', communityIntroSeen: true},
        access: 'member',
        permissions: ['access', 'endurance', 'solo_safe'],
        soloRaces: true,
        eventTdz: true,
        eventTypes: ['OPEN', 'SAFE'],
        community: {id: 'tdz', slug: 'tdz', name: 'TDZ', appearance: {}},
        communities: []
      };
    else if (['/api/events', '/api/races'].includes(url.pathname))
      data = {events: url.searchParams.get('game') === 'iracing' ? [] : [tdz, endu, streamCard]};
    else if (url.pathname === '/api/participants') data = {participants: []};
    else if (url.pathname.includes('notifications')) data = {notifications: [], unread: 0};
    return route.fulfill({json: data});
  });
  await page.addInitScript(() => {
    localStorage.setItem('endurance_manager_locale', 'fr');
    document.cookie = 'em_sim=lmu; Path=/';
  });
  await page.goto('/lmu/#accueil');
  await page.getByRole('button', {name: 'Tout', exact: true}).click();
  const track = page.locator('.week-block.is-endurance .endurance-card-head').first();
  const week = page.locator('.week-block.tdz-event-artwork', {hasText: tdz.name});
  const enduWeek = page.locator('.week-grid .calendar-universal-card.is-endurance');
  await expect(track).toBeVisible();
  await expect(week.locator('.calendar-stream-line')).toContainText('21h – 23h');
  await expect(week.locator('.calendar-race-line')).toContainText('Course');
  await expect(week.locator('.calendar-category-name')).toHaveText(['ELMS', 'WEC', 'Innovative']);
  await expect(week.locator('.event-category-badge.is-logo-only')).toHaveCount(2);
  await expect(enduWeek.locator('.calendar-race-line')).toHaveAttribute('title', /13h.*15h.*17h.*21h/);
  await expect(enduWeek.locator('.calendar-card-count')).toContainText('1 équipage');
  await expect(enduWeek.locator('.week-block-facts')).toContainText('Apex Racing');
  await expect(enduWeek.locator('.week-block-facts')).not.toContainText('sans équipage');
  const measure = async scope =>
    scope.locator('.calendar-universal-card').evaluateAll(cards =>
      cards.map(card => ({
        height: card.offsetHeight,
        overflow: card.scrollWidth - card.clientWidth,
        art: card.querySelector('.endurance-card-head,.week-block-head').offsetHeight,
        body: card.clientHeight
      }))
    );
  const verify = measurements => {
    expect(measurements.length).toBe(3);
    if (!mobile) for (const m of measurements) expect(m.height).toBeGreaterThanOrEqual(120);
    for (const item of measurements) {
      expect(item.overflow).toBeLessThanOrEqual(1);
      expect(item.art).toBeCloseTo(item.body, 0);
    }
  };
  const weekMeasures = await measure(page.locator('.week-grid'));
  verify(weekMeasures);
  expect(await enduWeek.locator('.week-block-facts').evaluate((el: any) => getComputedStyle(el).borderTopWidth)).toBe('0px');
  await expect(enduWeek.locator('.calendar-stream-line')).toBeHidden();
  const verifyCategories = async card => {
    const badges = card.locator('.calendar-card-categories .event-category-badge');
    await expect(badges).toHaveCount(endu.categories.length);
    await expect(card.locator('.calendar-card-categories .calendar-category-name')).toHaveText(['WEC', 'ELMS', 'Innovative']);
    await expect(badges.locator('.category-logo')).toHaveCount(endu.categories.length);
    await expect(card.locator('.event-category-badge.is-logo-only')).toHaveCount(4);
    expect(await badges.evaluateAll(items => items.map(b => b.title))).toEqual(endu.categories);
    for (const mark of await badges.locator('.category-logo').all()) {
      await expect(mark).toBeVisible();
      expect([18, 20]).toContain(Math.round((await mark.boundingBox()).height));
    }
    for (const category of ['LMP2 WEC', 'LMP2 ELMS']) {
      await expect(card.locator(`.event-category-badge[title="${category}"] img[alt="P2"]`)).toHaveAttribute('src', '/images/LMP2.png');
    }
    for (const badge of await badges.all()) await expect(badge).toBeVisible();
    const fits = await badges.evaluateAll(items =>
      items.every(b => {
        const r = b.getBoundingClientRect(),
          body = b.closest('.week-block-body').getBoundingClientRect();
        return (
          r.width > 0 && r.height > 0 && b.scrollWidth <= b.clientWidth + 1 && r.right <= body.right + 1 && r.bottom <= body.bottom + 1
        );
      })
    );
    expect(fits).toBe(true);
    await expect(card.locator('.calendar-card-categories')).not.toContainText(/\+\d/);
  };
  await verifyCategories(enduWeek);
  const legacyDots = await enduWeek
    .locator('.calendar-race-line .week-plan-row')
    .evaluateAll(rows => rows.map(r => getComputedStyle(r, '::after').content));
  expect(legacyDots.every(v => v === 'none' || v === 'normal')).toBe(true);
  await page.getByRole('button', {name: 'Liste', exact: true}).click();
  const list = page.locator('.tdz-agenda .calendar-universal-card', {hasText: tdz.name});
  const streamList = page.locator('.tdz-agenda .calendar-universal-card.is-stream', {hasText: streamCard.name});
  await expect(list.locator('.calendar-stream-line')).toContainText('21h – 23h');
  await expect(list.locator('.calendar-race-line')).toContainText('Course');
  await expect(list.locator('.calendar-category-name')).toHaveText(['ELMS', 'WEC', 'Innovative']);
  await expect(list.locator('.event-category-badge.is-logo-only')).toHaveCount(2);
  await expect(list.locator('.calendar-card-count')).toHaveText('0 participants');
  await expect(list.locator('.week-block-facts')).not.toContainText(/Complet|places restantes|en attente|\/\d+/);
  await expect(streamList.locator('.week-stream-link')).toHaveAttribute('aria-label', 'Ouvrir YouTube');
  for (const card of [list, streamList]) {
    const live = card.locator('.calendar-stream-line');
    await expect(live.locator('.calendar-platform-link svg')).toBeVisible();
    await expect(live).not.toContainText(/Twitch|YouTube|Stream/);
    const color = await live.locator('.week-plan-time b').evaluate((el: any) => getComputedStyle(el).color);
    expect(await live.locator('.calendar-platform-link').evaluate((el: any) => getComputedStyle(el).color)).toBe(color);
  }
  await expect(list.locator('img.event-access-logo')).toHaveAttribute('src', '/images/event-access/safe-lmu.png');
  const listMeasures = await measure(page.locator('.tdz-agenda'));
  verify(listMeasures);
  await verifyCategories(page.locator('.tdz-agenda .calendar-universal-card.is-endurance'));
  expect(
    await page
      .locator('.tdz-agenda .calendar-universal-card.is-endurance .week-block-facts')
      .evaluate((el: any) => getComputedStyle(el).borderTopWidth)
  ).toBe('0px');
  if (!mobile) {
    const logoBounds = await list.evaluate((card: any) => {
      const head = card.querySelector('.week-block-head').getBoundingClientRect(),
        img = card.querySelector('img.event-access-logo').getBoundingClientRect();
      return {
        head: {top: head.top, bottom: head.bottom, left: head.left, right: head.right},
        img: {top: img.top, bottom: img.bottom, left: img.left, right: img.right, width: img.width, height: img.height}
      };
    });
    expect(logoBounds.img.height).toBeGreaterThanOrEqual(70);
    expect(logoBounds.img.top).toBeGreaterThanOrEqual(logoBounds.head.top - 1);
    expect(logoBounds.img.bottom).toBeLessThanOrEqual(logoBounds.head.bottom + 1);
    expect(logoBounds.img.left).toBeGreaterThanOrEqual(logoBounds.head.left - 1);
    expect(logoBounds.img.right).toBeLessThanOrEqual(logoBounds.head.right + 1);
    expect(await page.locator('.tdz-agenda').evaluate((el: any) => el.style.getPropertyValue('--calendar-equal-height'))).toBe('');
    expect(await streamList.locator('.week-block-body').evaluate((el: any) => getComputedStyle(el).alignContent)).toBe('center');
    expect((await streamList.boundingBox()).height).toBeLessThan(180);
  }
  if (mobile) {
    expect(
      listMeasures.map(m => m.height),
      'List card heights'
    ).not.toContain(0);
    for (const m of listMeasures) expect(m.height, 'List card minimum height').toBeGreaterThanOrEqual(136);
    for (const m of weekMeasures) expect(m.height, 'Week card minimum height').toBeGreaterThanOrEqual(136);
    expect(await page.locator('.tdz-agenda').evaluate((el: any) => el.style.getPropertyValue('--calendar-equal-height'))).toBe('');
    const gaps = await streamList.locator('.week-block-body').evaluate((el: any) => getComputedStyle(el).alignContent);
    expect(gaps).toBe('center');
    expect((await streamList.boundingBox()).height).toBeLessThan(180);
    const viewport = page.viewportSize();
    if (viewport) {
      await page.setViewportSize({width: viewport.width, height: viewport.height - 100});
      expect(await measure(page.locator('.tdz-agenda'))).toEqual(listMeasures);
      await page.setViewportSize(viewport);
    }
  }
  if (info.project.name.startsWith('chromium') || info.project.name.startsWith('android'))
    await list.screenshot({path: info.outputPath('tdz-list.png')});
  const tap = async card => {
    if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await card.tap();
    else await card.click();
  };
  await tap(list);
  await expect(page.locator('.race-header h1')).toContainText(tdz.name);
  await page.goto('/lmu/#accueil');
  await page.getByRole('button', {name: 'Semaine', exact: true}).click();
  await tap(week);
  await expect(page.locator('.race-header h1')).toContainText(tdz.name);
  await page.goto('/lmu/#accueil');
  await tap(page.locator('.week-block.is-endurance'));
  await expect(page.locator('.race-header h1')).toContainText(endu.name);
  expect(errors).toEqual([]);
});

// Nothing is created from the calendar, whoever looks at it: its head holds the view and the period only.
for (const canCreate of [false, true])
  test(`compact calendar toolbar with creation=${canCreate}`, async ({page}) => {
    await page.clock.setFixedTime(new Date('2026-12-16T10:00:00Z'));
    await page.route('**/api/**', route => {
      const url = new URL(route.request().url());
      let data: any = {ok: true};
      if (url.pathname === '/api/session')
        data = {
          user: {id: '111111111111111111', name: 'Nathan', communityIntroSeen: true},
          access: 'member',
          permissions: ['access', 'endurance', 'solo_open', ...(canCreate ? ['create_race'] : [])],
          soloRaces: true,
          eventTdz: true,
          eventTypes: ['OPEN', 'SAFE'],
          tdzSeason: {start: '2026-11', months: 12, version: 1},
          community: {id: 'tdz', slug: 'tdz', name: 'TDZ', appearance: {}},
          communities: []
        };
      else if (['/api/events', '/api/races'].includes(url.pathname)) data = {events: []};
      else if (url.pathname.includes('notifications')) data = {notifications: [], unread: 0};
      return route.fulfill({json: data});
    });
    await page.addInitScript(() => {
      localStorage.setItem('endurance_manager_locale', 'fr');
      document.cookie = 'em_sim=lmu; Path=/';
    });
    await page.setViewportSize({width: 390, height: 900});
    await page.goto('/lmu/#accueil');
    for (const width of [390, 320]) {
      await page.setViewportSize({width, height: 900});
      for (const view of ['Semaine', 'Liste', 'Mois']) {
        await page.getByRole('button', {name: view, exact: true}).click();
        const head = page.locator('.page-head').filter({has: page.locator('[data-action="tdz-home-view"]')});
        const tabs = head.locator('.cal-view'),
          period = head.locator(view === 'Mois' ? '.cal-tabs' : '.week-nav');
        await expect(tabs).toBeVisible();
        await expect(period).toBeVisible();
        await expect(tabs.locator('button')).toHaveText(['Semaine', 'Mois', 'Liste']);
        const preview = page.getByRole('button', {name: 'Mois V4', exact: true});
        await expect(preview).toHaveCount(view === 'Mois' ? 1 : 0);
        if (view === 'Mois') await expect(preview).toBeVisible();
        expect(await tabs.locator('button').evaluateAll(buttons => buttons.every(b => b.scrollWidth <= b.clientWidth + 1))).toBe(true);
        const a = await tabs.boundingBox(),
          b = await period.boundingBox();
        expect(Math.abs(a.y + a.height / 2 - b.y - b.height / 2)).toBeLessThan(3);
        expect(a.x + a.width).toBeLessThanOrEqual(b.x + 1);
        expect(b.x + b.width).toBeLessThanOrEqual(width + 1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(
          1
        );
        if (view !== 'Mois') {
          const reset = head.getByRole('button', {name: 'Revenir à cette semaine', exact: true});
          if (await reset.count()) await reset.click();
          await head.getByRole('button', {name: 'Semaine suivante', exact: true}).click();
          await expect(head.locator('.week-label')).toContainText('La semaine prochaine');
          await head.getByRole('button', {name: 'Revenir à cette semaine', exact: true}).click();
          await expect(head.locator('.week-label')).toContainText('Cette semaine');
        } else {
          const selected = head.locator('.cal-month.on');
          await expect(selected).toBeVisible();
          const previous = await selected.getAttribute('data-month');
          await head.getByRole('button', {name: 'Mois suivant', exact: true}).click();
          await expect(selected).not.toHaveAttribute('data-month', previous);
          const month = await selected.getAttribute('data-month');
          await preview.click();
          await expect(preview).toHaveAttribute('aria-pressed', 'true');
          await expect(tabs.locator('button')).toHaveText(['Semaine', 'Mois', 'Liste']);
          const previewTabs = await tabs.boundingBox(),
            previewPeriod = await period.boundingBox();
          expect(Math.abs(previewTabs.y + previewTabs.height / 2 - previewPeriod.y - previewPeriod.height / 2)).toBeLessThan(3);
          expect(previewTabs.x + previewTabs.width).toBeLessThanOrEqual(previewPeriod.x + 1);
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
          ).toBeLessThanOrEqual(1);
          await preview.click();
          await expect(preview).toHaveAttribute('aria-pressed', 'false');
          await expect(selected).toHaveAttribute('data-month', month);
        }
      }
    }
  });
