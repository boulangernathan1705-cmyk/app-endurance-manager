import {test, expect} from '@playwright/test';

const now = Date.parse('2030-11-06T09:00:00Z');
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const departure = {
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  startsAt: now + 86400000,
  date: '2030-11-07',
  time: '10:00',
  availability: [
    {
      id: 'reg1',
      participantId: 'p1',
      name: 'La Praline',
      category: 'Production',
      status: 'whole',
      cars: ['Renault Clio R.S. V'],
      community: {id: 'test', name: 'Test', shortName: 'TDZ'},
      version: 1
    }
  ],
  crews: []
};
const event = {
  id,
  name: 'Production Car Challenge',
  sim: 'iracing',
  format: 'endurance',
  circuit: 'iracing-vir',
  eventType: 'private',
  categories: ['Production'],
  durationHours: 4,
  durationMinutes: 240,
  version: 1,
  departures: [departure]
};
async function boot(page, tdz) {
  await page.clock.setFixedTime(now);
  await page.addInitScript(() => localStorage.setItem('endurance_manager_locale', 'fr'));
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url()),
      path = url.pathname;
    let data: any = {ok: true};
    if (path === '/api/session')
      data = {
        access: 'member',
        user: {id: '1', name: 'Pilote test', communityIntroSeen: true},
        permissions: ['access', 'endurance', 'crews', 'create_race'],
        community: {id: 'test', name: 'Test', slug: 'test', appearance: {}},
        crewRequests: [],
        soloRaces: tdz,
        eventTdz: tdz,
        eventTypes: tdz ? ['OPEN', 'SAFE'] : []
      };
    else if (['/api/races', '/api/events'].includes(path))
      data = {events: url.searchParams.get('scope') === 'archived' ? [] : url.searchParams.get('game') === 'iracing' ? [event] : []};
    else if (path === '/api/participants') data = {participants: []};
    else if (path.includes('notifications')) data = {notifications: [], unread: 0};
    return route.fulfill({json: data});
  });
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/lmu/#accueil');
  await expect(page.locator('.cal-view')).toBeVisible();
}

for (const tdz of [false, true])
  test('mobile calendar filters stay on one scrolling row: ' + (tdz ? 'TDZ' : 'endurance'), async ({page}) => {
    await boot(page, tdz);
    // TDZ defaults to events only: enable all kinds so the endurance-specific
    // advanced filters are actually present, as on the reported screenshots.
    await page.locator('.week-filters [data-filter="all"]').click();
    await expect(page.locator('.week-filters .race-filter-toggle')).toBeVisible();
    for (const width of [320, 375, 390, 430]) {
      await page.setViewportSize({width, height: 844});
      for (const mode of ['week', 'month', 'list']) {
        await page.locator('.cal-view [data-view="' + mode + '"]').click();
        const bar = page.locator('.week-filters');
        await expect(bar).toBeVisible();
        await expect
          .poll(
            () =>
              bar.evaluate((el: any) => {
                const r = el.getBoundingClientRect();
                const buttons = [...el.querySelectorAll('button')];
                const toggle = el.querySelector('.race-filter-toggle');
                const errors = [];
                if (!toggle) errors.push('missing filter toggle');
                else if (getComputedStyle(toggle).flexGrow !== '0') errors.push('toggle flex-grow=' + getComputedStyle(toggle).flexGrow);
                if (r.right > innerWidth + 1) errors.push('bar right ' + r.right + ' > ' + innerWidth);
                // One row that scrolls sideways (Nathan 2026-12-15): every chip on the same line, none squeezed.
                const top = buttons[0]?.getBoundingClientRect().top;
                for (const b of buttons) {
                  const box = b.getBoundingClientRect();
                  if (Math.abs(box.top - top) > 2) errors.push(b.textContent + ' on another line');
                  if (b.scrollWidth > b.clientWidth + 1) errors.push(b.textContent + ' squeezed');
                }
                return errors;
              }),
            {message: 'calendar ' + mode + ' at ' + width + 'px'}
          )
          .toEqual([]);
      }
    }
  });

for (const category of ['Production', 'Catégorie personnalisée très longue'])
  test('mobile crew category never overlaps pilot name: ' + category, async ({page}) => {
    await boot(page, true);
    await page.waitForLoadState('networkidle');
    await page.evaluate(
      async event => {
        const {state} = await import('/front/app/core.mjs');
        const {renderCrewsPage} = await import('/front/app/crews-page.mjs');
        state.events = [event];
        renderCrewsPage();
      },
      {
        ...event,
        categories: [category],
        departures: [{...departure, availability: departure.availability.map(reg => ({...reg, category}))}]
      }
    );
    const pilot = page.locator('.crews-pool .crews-card').filter({hasText: 'La Praline'}).first();
    await expect(pilot).toBeVisible();
    if (category === 'Production')
      await expect(pilot.locator('.pilot-cars-category img.category-logo')).toHaveAttribute('src', /iracing-production\.svg$/);
    else await expect(pilot.locator('.pilot-cars-category .category-text-logo')).toHaveText(category);
    for (const width of [320, 375, 390, 430]) {
      await page.setViewportSize({width, height: 844});
      await expect
        .poll(() =>
          pilot.evaluate((el: any) => {
            const name = el.querySelector('.pilot-id-name'),
              badge = el.querySelector('.pilot-cars-category .category-text-logo,.pilot-cars-category img.category-logo'),
              outer = el.getBoundingClientRect();
            if (!name || !badge) return false;
            const a = name.getBoundingClientRect(),
              b = badge.getBoundingClientRect();
            const overlap =
              Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
            return !overlap && b.left >= outer.left - 1 && b.right <= outer.right + 1 && a.right <= outer.right + 1;
          })
        )
        .toBe(true);
    }
  });
