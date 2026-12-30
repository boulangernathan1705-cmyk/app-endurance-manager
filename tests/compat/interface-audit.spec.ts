import {test, expect} from '@playwright/test';

// Interface audit 2026-11-28: a finished event in rounds no longer offers to enter, and « Partager » stays on one line.
const pilot = (id, name, extra = {}) => ({id, name, status: 'whole', category: 'GT3', ...extra});
const session = {
  user: {id: '111111111111111111', name: 'Nathan', communityIntroSeen: true},
  permissions: ['access', 'endurance', 'solo_open'],
  access: 'member',
  discordReady: true,
  community: {id: 'alpha', slug: 'alpha', name: 'Alpha', modules: {soloRaces: true}},
  communities: []
};
async function open(page, race) {
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    let data: any = {ok: true};
    if (path === '/api/session') data = session;
    else if (['/api/events', '/api/races'].includes(path)) data = {events: [race]};
    else if (path.includes('notifications')) data = {notifications: [], unread: 0};
    return route.fulfill({contentType: 'application/json', body: JSON.stringify(data)});
  });
  await page.goto('/lmu/');
  await page.waitForFunction(async () => {
    const {state} = await import('/front/app/core.mjs');
    return Boolean(state.user) && state.loaded;
  });
  await page.waitForLoadState('networkidle');
}
const show = (page, race) =>
  page.evaluate(async race => {
    const {state} = await import('/front/app/core.mjs');
    state.events = [race];
    state.currentEventId = race.id;
    const {renderEvent} = await import('/front/app/event-view.mjs');
    renderEvent();
  }, race);
const rounds = [
  {circuit: 'imola', durationMinutes: 25, categories: ['GT3']},
  {circuit: 'spa', durationMinutes: 25, categories: ['GT3']}
];
const raceAt = (startsAt, availability) => ({
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  name: 'Sprint GT3',
  format: 'solo',
  sim: 'lmu',
  access: 'open',
  circuit: 'imola',
  durationHours: 1,
  durationMinutes: 50,
  categories: ['GT3'],
  capacity: 12,
  details: {type: 'OPEN'},
  rounds,
  departures: [{id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', date: '2026-01-15', time: '21:00', startsAt, crews: [], availability}],
  version: 1
});

test('a finished event in rounds no longer offers to enter, but still tells the pilot where they raced', async ({page}) => {
  const past = Date.now() - 3 * 86400000;
  await open(page, raceAt(past, [pilot('p1', 'Sara Lopes')]));
  await show(page, raceAt(past, [pilot('p1', 'Sara Lopes')]));
  await expect(page.locator('.solo-round-card')).toHaveCount(2);
  await expect(page.locator('.solo-entry-block')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText('Inscription aux 2 manches');
  await show(
    page,
    raceAt(past, [pilot('p1', 'Sara Lopes'), pilot('me', 'Nathan', {mine: true, roundChoices: [{category: 'GT3'}, {skip: true}]})])
  );
  await expect(page.locator('.solo-entry-block')).toContainText('✓ Inscrit à la manche 1');
});

for (const width of [320, 390, 1366])
  test(`« Partager » stays on one line at ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height: 900});
    const race = raceAt(Date.now() + 86400000, []);
    await open(page, race);
    await show(page, race);
    // On a narrow header it is in the « ⋯ » menu, on an event as on an endurance.
    if (width <= 1000) await page.locator('.race-actions-menu > summary').click();
    const share = page.locator('.race-controls [data-action="share-event"]:visible');
    await expect(share).toHaveCount(1);
    const lineHeight = await share.evaluate(
      (el: any) => parseFloat(getComputedStyle(el).lineHeight) || parseFloat(getComputedStyle(el).fontSize) * 1.4
    );
    const box = await share.boundingBox();
    expect(await share.evaluate((el: any) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    expect(await share.evaluate((el: any) => getComputedStyle(el).whiteSpace)).toBe('nowrap');
    expect(box.height).toBeLessThan(lineHeight * 2 + 24);
  });

test('« Partager la semaine » opens on the screen, even from the bottom of the page', async ({page}) => {
  await page.setViewportSize({width: 390, height: 664});
  // An endurance: the one kept by the filter that the page of LMU opens with.
  const {format: _format, rounds: _rounds, ...endurance} = raceAt(Date.now(), []);
  await open(page, endurance);
  await page.locator('[data-action="tdz-home-view"]', {hasText: 'Semaine'}).click();
  await page.locator('[data-action="share-week"]').click();
  await expect(page.locator('.share-window canvas.share-picture')).toHaveAttribute('aria-label', /^Image de La semaine du /);
  const box = await page.locator('.share-window').boundingBox();
  expect(box.y).toBeGreaterThanOrEqual(0);
});

test('« Partager » shows the picture of the race, saves it and closes', async ({page}) => {
  await page.setViewportSize({width: 1366, height: 900});
  const race = raceAt(Date.now() + 86400000, []);
  await open(page, race);
  await show(page, race);
  await page.locator('.race-controls-actions > [data-action="share-event"]').click();
  const share = page.locator('.share-window');
  await expect(share.locator('canvas.share-picture')).toBeVisible();
  // The whole picture and its buttons hold on the screen.
  const box = await share.boundingBox();
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(900);
  await expect(share.locator('[data-share="link"]')).toHaveText('Copier le lien');
  const save = share.locator('[data-share="save"]');
  if (await save.count()) {
    const [download] = await Promise.all([page.waitForEvent('download'), save.click()]);
    expect(download.suggestedFilename()).toMatch(/\.png$/);
  }
  await share.locator('[data-share="close"]').click();
  await expect(share).toHaveCount(0);
});

for (const width of [390, 1366])
  test(`an official race run with the streamer looks and enters like the others at ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height: 900});
    const {rounds: _rounds, ...base} = raceAt(Date.now() + 86400000, [pilot('p1', 'Sara Lopes', {roleColor: '#2ecc71'})]);
    const race = {
      ...base,
      name: 'Hebdo · WEC',
      sim: 'stream',
      circuit: '',
      categories: [],
      capacity: null,
      details: {
        streamTime: '20:00',
        streamEnd: '22:00',
        isRace: true,
        raceTime: '21:00',
        streamerName: 'Max TV',
        streamUrl: 'https://www.twitch.tv/maxtv',
        join: {kind: 'weekly', label: 'Hebdo · WEC', circuit: 'Monza', circuitId: 'monza', category: 'Hypercar', rank: 'silver'}
      }
    };
    await open(page, race);
    await show(page, race);
    const header = page.locator('.race-header');
    await expect(header).toHaveClass(/endurance-track-monza/);
    await expect(header).toContainText('Départ · 21h');
    await expect(header.locator('a.race-header-stream')).toContainText('Stream · 20h–22h');
    await expect(header.locator('.joined-race-streamer .stream-panel')).toBeVisible();
    await expect(page.locator('[data-action="my-registration"]')).toContainText('M’inscrire');
    await expect(page.locator('[data-action="event-absence"]')).toBeVisible();
    await expect(page.locator('.solo-entry .pilot-avatar')).toHaveCount(1);
    expect((await header.boundingBox()).height).toBeLessThan(width < 500 ? 340 : 230);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  });
