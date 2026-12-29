import {test, expect} from '@playwright/test';

const NOW = Date.parse('2026-12-17T10:00:00Z');
const mk = (iso, mins) => {
  const startsAt = Date.parse(iso);
  return {
    startsAt,
    endsAt: startsAt + mins * 60000,
    date: iso.slice(0, 10),
    time: new Date(startsAt).toLocaleTimeString('fr-FR', {timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit'})
  };
};

const EVENTS = [
  {
    id: 'past-spa',
    name: '6h de Spa',
    format: 'endurance',
    eventType: 'lmu',
    official: true,
    circuit: 'spa',
    durationMinutes: 360,
    durationHours: 6,
    categories: ['Hypercar', 'GT3'],
    version: 1,
    departures: [
      {
        id: 'd-spa',
        ...mk('2026-12-05T13:00:00Z', 360),
        availability: [{id: 'r1', name: 'Nathan', category: 'Hypercar', status: 'whole', mine: true}],
        crews: []
      }
    ]
  },
  {
    id: 'multi-fuji',
    name: '12h de Fuji',
    format: 'endurance',
    eventType: 'special',
    official: true,
    circuit: 'fuji',
    durationMinutes: 720,
    durationHours: 12,
    categories: ['GT3'],
    version: 1,
    departures: [
      {
        id: 'd-f1',
        ...mk('2026-12-19T07:00:00Z', 720),
        availability: [{id: 'rf1', name: 'Nathan', category: 'GT3', status: 'whole', mine: true}],
        crews: []
      },
      {
        id: 'd-f2',
        ...mk('2026-12-19T13:00:00Z', 720),
        availability: [{id: 'rf2', name: 'StreamerMax', category: 'GT3', status: 'whole', streamTime: '12:45', streamEnd: '18:00'}],
        crews: [{id: 'cf1', name: 'Tondeuz #42', registrationIds: ['rf2']}]
      }
    ]
  },
  {
    id: 'gridfest-1',
    name: 'Gridfest de Noël',
    format: 'solo',
    access: 'open',
    eventType: 'private',
    circuit: 'sebring',
    durationMinutes: 180,
    details: {sim: 'lmu', type: 'Gridfest', grindfest: true},
    categories: ['GT3'],
    version: 1,
    departures: [{id: 'd-gf', ...mk('2026-12-19T14:00:00Z', 180), availability: [], crews: []}]
  },
  {
    id: 'undated-empty',
    name: '24h à confirmer',
    format: 'endurance',
    eventType: 'special',
    schedulePending: true,
    circuit: 'le-mans',
    durationMinutes: 1440,
    durationHours: 24,
    categories: ['GT3'],
    version: 1,
    departures: []
  }
];

// Safari draws the new layout shortly after the window changed (front/safari-resize.ts).
async function resize(page, width, height) {
  await page.setViewportSize({width, height});
  await page.waitForTimeout(250);
}

test('month view aligns 760/761px breakpoints, shows year and Ce mois-ci, keeps partial-stream endurances and past checkmarks', async ({
  page
}) => {
  await page.clock.setFixedTime(NOW);
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    let data: any = {ok: true};
    if (url.pathname === '/api/session') {
      data = {
        user: {id: '1', name: 'Nathan', communityIntroSeen: true},
        access: 'member',
        permissions: ['access', 'endurance', 'create_race'],
        community: {id: 'tdz', slug: 'tdz', name: 'TDZ', shortName: 'TDZ', appearance: {}},
        communities: [],
        soloRaces: true,
        soloVisible: true,
        eventTdz: true,
        tdzSeason: {start: '2026-10', months: 4, version: 1},
        eventTypes: ['OPEN', 'SAFE']
      };
    } else if (['/api/races', '/api/events'].includes(url.pathname)) {
      data = {events: url.searchParams.get('game') === 'iracing' ? [] : EVENTS};
    } else if (url.pathname === '/api/participants') data = {participants: []};
    else if (url.pathname.includes('notifications')) data = {notifications: [], unread: 0};
    return route.fulfill({json: data});
  });
  await page.addInitScript(() => {
    document.cookie = 'em_sim=lmu; Path=/';
  });

  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/lmu/#accueil');
  await page.getByRole('button', {name: 'Mois', exact: true}).click();
  await page.getByRole('button', {name: 'Tout', exact: true}).click();
  await expect(page.locator('.cal-grid')).toBeVisible();

  // Desktop: year visible, past registration checkmark visible, partial-stream endurance keeps LMU color + 12H + 📺.
  await expect(page.locator('.cal-year')).toHaveText('2026');
  await expect(page.locator('.cal-today')).toHaveCount(0);
  const pastCell = page.locator('.cal-cell', {hasText: '6h de Spa'});
  await expect(pastCell.locator('.cal-me')).toBeVisible();
  const fujiCell = page.locator('.cal-cell', {hasText: '12h de Fuji'});
  await expect(fujiCell).toHaveClass(/sim-lmu/);
  await expect(fujiCell).not.toHaveClass(/t-stream/);
  await expect(fujiCell.locator('.cal-duration')).toHaveText('12H');
  await expect(fujiCell.locator('.cal-stream-mark')).toBeVisible();
  await expect(fujiCell.locator('.cal-me')).toBeVisible();
  // Sharing its day with another event, an endurance keeps the card it has alone.
  const copyLook = cell =>
    cell.locator('.cal-copy').evaluate(copy => {
      const {backgroundColor, paddingLeft} = getComputedStyle(copy);
      return {backgroundColor, paddingLeft, align: getComputedStyle(copy.querySelector('b')).textAlign};
    });
  expect(await copyLook(fujiCell)).toEqual(await copyLook(pastCell));

  // Unknown dates live outside the selected day. The detail uses complete shared cards.
  await page.locator('.cal-num[data-day="2026-12-19"]').click();
  const pending = page.locator('.cal-pending'),
    day = page.locator('.cal-side');
  await expect(pending).toBeVisible();
  await expect(pending.locator('h3')).toContainText('Dates à confirmer');
  await expect(pending.locator('.calendar-universal-card')).toContainText('24h à confirmer');
  await expect(day).not.toContainText('24h à confirmer');
  await expect(day.locator('.calendar-universal-card')).toHaveCount(2);
  await expect(day.locator('.calendar-universal-card').first()).toContainText('12h de Fuji');
  await expect(day.locator('img[src*="gridfest-stacked.png"]')).toBeVisible();
  await expect(day.locator('.calendar-stream-line').filter({hasText: '12h45 – 18h'})).toBeVisible();
  await expect(day.locator('.calendar-stream-crew')).toContainText('StreamerMax');

  // V4 is a separate development-only comparison. It retains the selected day and shared detail.
  const current = page.getByRole('button', {name: 'Mois', exact: true});
  const preview = page.getByRole('button', {name: 'Mois V4', exact: true});
  await expect(preview).toBeVisible();
  await preview.click();
  await expect(preview).toHaveAttribute('aria-pressed', 'true');
  await expect(current).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.cal-v4')).toBeVisible();
  await expect(page.locator('.cal-num[data-day="2026-12-19"]')).toHaveAttribute('aria-pressed', 'true');
  const richer = page.locator('.cal-v4-card', {hasText: '12h de Fuji'});
  await expect(richer.locator('.cal-v4-title')).toHaveText('12h de Fuji');
  await expect(richer.locator('.cal-v4-circuit')).toBeVisible();
  await expect(richer.locator('.cal-v4-categories')).toBeVisible();
  await expect(richer.locator('.cal-duration')).toHaveText('12H');
  await expect(richer).toContainText('2 départs');
  await expect(richer.locator('.cal-stream-mark')).toBeVisible();
  await expect(day.locator('.calendar-universal-card')).toHaveCount(2);
  await expect(day.locator('.calendar-stream-line').filter({hasText: '12h45 – 18h'})).toBeVisible();
  for (const width of [1024, 760, 390, 320]) {
    await resize(page, width, 844);
    const lastDate = page.locator('.cal-num[data-day="2026-12-31"]');
    expect((await day.boundingBox()).y).toBeGreaterThan((await lastDate.boundingBox()).y);
    if (width <= 760) {
      const mobile = page.locator('.cal-v4-mobile-card', {hasText: '12h de Fuji'});
      await expect(mobile.locator('.cal-v4-mobile-title')).toBeVisible();
      await expect(mobile.locator('.cal-mobile-art')).toBeVisible();
      await expect(mobile.locator('.cal-mobile-count')).toHaveText('×2');
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  }
  await current.click();
  await expect(page.locator('.cal-v4')).toHaveCount(0);
  await expect(page.locator('.cal-num[data-day="2026-12-19"]')).toHaveAttribute('aria-pressed', 'true');
  await resize(page, 1440, 900);

  // Navigate to next month (Jan 2027) and return with « Ce mois-ci ».
  await page.getByRole('button', {name: 'Mois suivant'}).click();
  await expect(page.locator('.cal-year')).toHaveText('2027');
  await expect(page.locator('.cal-today')).toBeVisible();
  await page.getByRole('button', {name: 'Revenir à ce mois-ci'}).click();
  await expect(page.locator('.cal-month.on')).toHaveAttribute('data-month', '2026-12');
  await expect(page.locator('.cal-year')).toHaveText('2026');

  // Breakpoint boundary: 761px uses desktop cells, 760px and 730px switch cleanly to mobile lines + visible legend.
  await resize(page, 761, 900);
  await expect(page.locator('.cal-cell').first()).toBeVisible();
  await expect(page.locator('.cal-line').first()).toBeHidden();

  for (const width of [760, 730, 390, 320]) {
    await resize(page, width, 844);
    await expect(page.locator('.cal-line').first()).toBeVisible();
    await expect(page.locator('.cal-cell').first()).toBeHidden();
    await expect(page.locator('.cal-legend')).toBeVisible();
    await expect(page.locator('.cal-month.on')).toContainText('2026');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  }
});
