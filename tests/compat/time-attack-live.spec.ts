import {test, expect} from '@playwright/test';
import {parisMonth} from '../../shared/season.ts';

const session = (permissions = ['access', 'time_attack']) => ({
  user: {id: '111111111111111111', name: 'Pilote test', communityIntroSeen: true},
  access: 'member',
  permissions,
  soloRaces: true,
  eventTdz: true,
  timeAttackPreview: true,
  timeAttackLive: true,
  community: {id: 'tdz', slug: 'tdz', name: 'TDZ'}
});
const common = path =>
  ['/api/events', '/api/races'].includes(path)
    ? {events: []}
    : path === '/api/participants'
      ? {participants: []}
      : path.includes('notifications')
        ? {notifications: [], unread: 0}
        : {ok: true};
const open = async page => {
  await page.addInitScript(() => {
    document.cookie = 'em_sim=lmu; Path=/';
  });
  await page.goto('/lmu/#time-attack');
};

test('live TDZ challenge never shows preview data and saves through the API', async ({page}) => {
  const month = parisMonth(),
    challenge = {month, sim: 'ams2', car: 'Vraie voiture', circuit: 'Vrai circuit', description: '', photo: '', dlc: false, version: 1};
  let current = null,
    entries = [],
    writes = [];
  await page.route('**/api/**', async route => {
    const request = route.request(),
      url = new URL(request.url());
    let data: any = common(url.pathname);
    if (url.pathname === '/api/session') data = session();
    else if (url.pathname.startsWith('/api/time-attack')) {
      if (request.method() === 'PUT') {
        writes.push(request.postDataJSON());
        current = challenge;
      }
      if (request.method() === 'POST') {
        writes.push(request.postDataJSON());
        entries = [{id: 'self', name: 'Pilote test', ms: 80500}];
      }
      data = {current, entries, archives: [], upcoming: []};
    }
    return route.fulfill({json: data});
  });
  await open(page);
  await expect(page.locator('.ta-page')).toContainText('Aucun combo publié');
  await expect(page.locator('.ta-page')).not.toContainText('Cadwell Park');
  await expect(page.locator('.ta-organizer')).toHaveCount(0);
  await page.getByRole('button', {name: 'Gestion', exact: true}).click();
  await page.getByRole('button', {name: 'Créer un Time Attack'}).click();
  const wizard = page.locator('.ta-wizard');
  // One page: a missing simulator is said at the top of the form, and nothing is sent.
  await wizard.locator('[name=month]').fill(month);
  await wizard.locator('[name=car]').fill(challenge.car);
  await wizard.locator('[name=circuit]').fill(challenge.circuit);
  await wizard.getByRole('button', {name: 'Créer le Time Attack'}).click();
  await expect(wizard.locator('[data-ta-live-note]')).toHaveText('Choisis un simulateur.');
  expect(writes).toHaveLength(0);
  await wizard.locator('label.sim-option.sim-ams2').click();
  await expect(wizard.locator('.ta-poster-over')).toContainText(challenge.circuit);
  await expect(wizard.locator('.ta-simulator-banner')).toHaveAttribute('src', '/images/time-attack/ams2-time-attack.webp');
  await expect(wizard.getByRole('button', {name: 'Catégories'})).toBeHidden();
  await wizard.getByRole('button', {name: 'Créer le Time Attack'}).click();
  await expect(page.locator('.ta-tower .ta-poster-over')).toContainText(challenge.circuit);
  await expect(page.locator('.ta-preview-note')).toHaveCount(0);
  await expect(page.locator('.ta-row:not(.ta-ghost)')).toHaveCount(0);
  await expect(page.locator('.ta-ghost')).toContainText('pas encore de chrono');
  await page.getByRole('button', {name: 'Ajouter mon premier chrono'}).click();
  await expect(page.locator('#ta-lap')).toBeFocused();
  await page.locator('#ta-lap').fill('120500');
  await expect(page.locator('#ta-lap')).toHaveValue('1:20.500');
  await page.getByRole('button', {name: 'Enregistrer', exact: true}).click();
  await expect(page.locator('.ta-tower .ta-own')).toContainText('1:20.500');
  await expect(page.locator('.ta-tower .ta-own .ta-gap')).toHaveText('Meilleur');
  await expect(page.locator('.ta-ghost')).toHaveCount(0);
  await expect(page.locator('.ta-message')).toContainText('premier chrono');
  await page.reload();
  await expect(page.locator('.ta-own')).toContainText('1:20.500');
  expect(writes[1]).toEqual({month, sim: 'ams2', version: 1, ms: 80500});
});

test('recap towers: pictograms on the poster, own strip, closest target and independent laps', async ({page}) => {
  // This end-to-end flow includes four image uploads and several form/navigation steps.
  test.setTimeout(60_000);
  const month = parisMonth(),
    writes = [];
  const rally = [
    {id: 'a', name: 'Tondeur Fou', ms: 252110},
    {id: 'b', name: 'Kiki', ms: 253480},
    {id: 'self', name: 'Pilote test', ms: 254020}
  ];
  let challenges = [
    {
      month,
      sim: 'ams2',
      car: 'Ultima',
      circuit: 'Cadwell Park',
      layout: 'Circuit complet',
      description: '',
      photos: [],
      dlc: false,
      version: 1,
      entries: [{id: 'c', name: 'Gazon Maudit', ms: 80817}]
    },
    {
      month,
      sim: 'acrally',
      car: 'Subaru',
      circuit: 'Rally de Suède/ Spécial de Vargasen',
      layout: '',
      description: '',
      photos: [],
      dlc: true,
      version: 1,
      worldRecordMs: 251840,
      worldRecordTdzDriver: 'tondeur fou',
      entries: rally
    }
  ];
  await page.setViewportSize({width: 1440, height: 900});
  await page.route('**/api/**', async route => {
    const request = route.request(),
      url = new URL(request.url());
    let data: any = common(url.pathname);
    if (url.pathname === '/api/session') data = session();
    else if (url.pathname.startsWith('/api/time-attack')) {
      if (request.method() === 'POST') {
        const input = request.postDataJSON();
        writes.push(input);
        challenges = challenges.map(c =>
          c.sim === input.sim
            ? {...c, entries: [...c.entries.filter(r => r.id !== 'self'), {id: 'self', name: 'Pilote test', ms: input.ms}]}
            : c
        );
      }
      if (request.method() === 'PUT') {
        const input = request.postDataJSON();
        writes.push(input);
        challenges = challenges.map(c => (c.sim === input.sim ? {...c, photos: input.photos, version: c.version + 1} : c));
      }
      data = {
        month,
        challenges,
        summary: {pilots: 4, laps: 4},
        archives: [{month: '2026-01', sim: 'acrally', car: 'Peugeot 205 T16', circuit: 'Rallye de Suède', layout: ''}],
        upcoming: []
      };
    }
    return route.fulfill({json: data});
  });
  await open(page);
  const towers = page.locator('.ta-tower'),
    ams2 = towers.filter({has: page.locator('[data-ta-detail=circuit]')}),
    rallyTower = towers.filter({has: page.locator('[data-ta-detail=stage]')});
  await expect(towers).toHaveCount(2);
  await expect(page.locator('.ta-head h1')).toContainText('Time Attack');
  await expect(page.locator('[data-ta-stat=pilots]')).toHaveText('4');
  await expect(page.locator('[data-ta-stat=laps]')).toHaveText('4');
  await expect(ams2.locator('.ta-poster-over h2 > span')).toHaveText('Cadwell Park');
  await expect(ams2.locator('[data-ta-detail=layout] > span')).toHaveText('Circuit complet');
  await expect(ams2.locator('[data-ta-detail=car] > span')).toHaveText('Ultima');
  await expect(ams2.locator('[data-ta-detail=nodlc] > span')).toHaveText('Sans DLC');
  await expect(rallyTower.locator('.ta-poster-over h2 > span')).toHaveText('Rally de Suède');
  await expect(rallyTower.locator('[data-ta-detail=layout] > span')).toHaveText('Vargasen');
  await expect(rallyTower.locator('[data-ta-detail=layout] svg title')).toHaveText('Spéciale');
  await expect(rallyTower.locator('[data-ta-detail=dlc] > span')).toHaveText('DLC nécessaire');
  // The World Record holder is named in gold, matched without case.
  await expect(rallyTower.locator('.ta-wr-line')).toContainText('4:11.840');
  await expect(rallyTower.locator('.ta-row-wr .ta-wr-tag')).toHaveText('WR');
  await expect(rallyTower.locator('.ta-row-wr .ta-driver')).toContainText('Tondeur Fou');
  await expect(ams2.locator('.ta-wr-line')).toHaveCount(0);
  for (const [tower, src] of [
    [ams2, '/images/time-attack/ams2-time-attack.webp'],
    [rallyTower, '/images/time-attack/acrally-time-attack.webp']
  ] as any[]) {
    await expect(tower.locator('.ta-simulator-banner')).toHaveAttribute('src', src);
    await expect
      .poll(() =>
        tower.locator('.ta-simulator-banner').evaluate((img: any) => img.complete && img.naturalWidth === 1200 && img.naturalHeight === 400)
      )
      .toBeTruthy();
  }
  const [a, b] = await Promise.all([towers.nth(0).boundingBox(), towers.nth(1).boundingBox()]);
  expect(b.x).toBeGreaterThan(a.x + a.width - 1);
  // Own strip: one cell per challenge, the gap to the driver just ahead.
  await expect(page.locator('.ta-me-cell')).toHaveCount(2);
  await expect(page.locator('.ta-me')).toContainText('à 0.540 de Kiki');
  await expect(ams2.locator('.ta-ghost')).toHaveCount(1);
  await expect(rallyTower.locator('.ta-ghost')).toHaveCount(0);
  await expect(rallyTower.locator('.ta-own .ta-me-tag')).toHaveText('Toi');
  await expect(page.locator('.ta-bar')).toHaveCount(0);
  await expect(rallyTower.locator('.ta-row').nth(1).locator('.ta-gap')).toHaveText('+1.370');
  const backgrounds = await rallyTower.locator('.ta-row').evaluateAll(rows => rows.map(row => getComputedStyle(row).backgroundColor));
  expect(backgrounds[0]).not.toBe(backgrounds[1]);
  expect(backgrounds[1]).not.toBe(backgrounds[2]);
  expect(await ams2.locator('.ta-row-first .ta-pos').evaluate((el: any) => getComputedStyle(el).clipPath)).toMatch(/^polygon\(/);
  // The form preselects the challenge where a place is closest, and the choice switches it.
  await page.getByRole('button', {name: /Saisir un chrono/}).click();
  const form = page.locator('[data-ta-live-form=lap]');
  await expect(form).toHaveAttribute('data-key', month + '|acrally');
  await expect(form).toContainText('pour passer Kiki : sous 4:13.480');
  await form.getByRole('button', {name: 'AMS2'}).click();
  await expect(form).toHaveAttribute('data-key', month + '|ams2');
  await expect(page.locator('#ta-lap')).toBeFocused();
  await page.locator('#ta-lap').fill('120500');
  await page.getByRole('button', {name: 'Enregistrer', exact: true}).click();
  await expect(ams2.locator('.ta-own .ta-time')).toHaveText('1:20.500');
  await expect(ams2.locator('.ta-own .ta-pos')).toHaveText('1');
  await expect(rallyTower.locator('.ta-own .ta-time')).toHaveText('4:14.020');
  expect(writes[0]).toMatchObject({sim: 'ams2', ms: 80500});
  // Last challenges open the archive directly.
  await expect(page.locator('.ta-last li')).toHaveCount(1);
  // Management keeps the existing wizard and its gallery.
  await page.getByRole('button', {name: 'Gestion', exact: true}).click();
  await expect(towers).toHaveCount(0);
  await page.locator('.ta-organizer-row', {hasText: 'Rally de Suède'}).locator('summary').click();
  await page.locator('[data-ta-edit="' + month + '|acrally"]').click();
  const wizard = page.locator('.ta-wizard');
  await expect(wizard.locator('[name=car]')).toHaveAttribute('readonly', '');
  await expect(wizard.locator('[data-ta-location-label]')).toHaveText('Rallye');
  await expect(wizard.locator('[data-ta-layout-label]')).toHaveText('Spéciale');
  await wizard.getByRole('button', {name: 'Photos'}).click();
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 32;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'red';
    ctx.fillRect(0, 0, 32, 32);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page
    .locator('[name=photos]')
    .setInputFiles(
      Array.from({length: 4}, (_, i) => ({name: 'capture-' + i + '.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64')}))
    );
  await expect(page.locator('[data-ta-preview=photos] img')).toHaveCount(4);
  await wizard.getByRole('button', {name: 'Enregistrer les modifications'}).click();
  expect(writes[1].photos).toHaveLength(4);
  expect(writes[1].photos.every(p => /^data:image\/(webp|jpeg);base64,/.test(p))).toBeTruthy();
  expect(writes[1].layout).toBe('');
  await page.locator('[data-ta-live-view="sim:acrally"]').first().click();
  const sheet = page.locator('.ta-sim-extras');
  await expect(sheet.locator('.ta-gallery summary')).toContainText('4');
  await sheet.locator('.ta-gallery summary').click();
  await sheet.locator('.ta-gallery-thumb').first().click();
  await expect(page.locator('.ta-image-dialog')).toBeVisible();
  await page.locator('[data-ta-close-image]').click();
  await expect(page.locator('.ta-image-dialog')).toBeHidden();
  // Organisers edit the challenge straight from its page.
  await sheet.getByRole('button', {name: 'Modifier ce défi'}).click();
  await expect(page.locator('#ta-wizard-title')).toHaveText('Modifier le Time Attack');
  await page.locator('[data-ta-wizard-close]').click();
  await expect(page.locator('.ta-wizard')).toHaveCount(0);
  // Phone: the towers stack, the tabs stay on one line and nothing overflows.
  await page.locator('[data-ta-live-view="current"]').click();
  await page.setViewportSize({width: 390, height: 844});
  const [mobileA, mobileB] = await Promise.all([towers.nth(0).boundingBox(), towers.nth(1).boundingBox()]);
  expect(mobileB.y).toBeGreaterThan(mobileA.y + mobileA.height - 1);
  const tabTops = await page
    .locator('.ta-tabs > button')
    .evaluateAll(buttons => buttons.map(b => Math.round(b.getBoundingClientRect().top)));
  expect(new Set(tabTops).size).toBe(1);
  expect(await page.locator('.ta-page').evaluate((el: any) => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
});

test('simulator pages use the loaded standings, with interval and gap, and no new read', async ({page}) => {
  const month = parisMonth();
  let reads = 0;
  const challenges = ['acrally', 'ams2'].map(sim => ({
    month,
    sim,
    car: 'Voiture',
    circuit: 'Circuit',
    layout: '',
    conditions: 'Sec',
    description: 'Freine tôt.',
    version: 1,
    worldRecordMs: 80000,
    worldRecordTdzDriver: '',
    entries: [
      {id: 'x', name: 'Leo', ms: 80100},
      {id: 'self', name: 'Pilote test', ms: 80500},
      {id: 'y', name: 'Kiki', ms: 81000}
    ]
  }));
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    let data: any = common(url.pathname);
    if (url.pathname === '/api/session') data = session(['access']);
    else if (url.pathname === '/api/time-attack') {
      reads++;
      data = {month, challenges, archives: [], summary: {pilots: 3, laps: 6}};
    }
    return route.fulfill({json: data});
  });
  await open(page);
  await expect(page.locator('.ta-tower')).toHaveCount(2);
  await expect(page.getByRole('button', {name: 'Gestion', exact: true})).toHaveCount(0);
  const before = reads;
  await page.locator('[data-ta-live-view="sim:acrally"]').first().click();
  await expect(page.locator('.ta-sim')).toHaveCount(1);
  await expect(page.locator('.ta-sheet [data-ta-detail=conditions] > span')).toHaveText('Sec');
  // The combo sheet lies on the poster, so the standings get the full width.
  const [hero, sheetBox, board] = await Promise.all([
    page.locator('.ta-poster-hero').boundingBox(),
    page.locator('.ta-sheet').boundingBox(),
    page.locator('.ta-board').boundingBox()
  ]);
  if (page.viewportSize().width > 760) expect(sheetBox.y + sheetBox.height).toBeLessThanOrEqual(hero.y + hero.height + 1);
  expect(board.width).toBeGreaterThan(hero.width - 2);
  await expect(page.locator('.ta-sim-extras .ta-note')).toContainText('Freine tôt.');
  await expect(page.locator('.ta-sheet .ta-wr-line')).toContainText('Record mondial');
  await expect(page.locator('[data-ta-edit]')).toHaveCount(0);
  await expect(page.locator('.ta-mine')).toContainText('P2');
  await expect(page.locator('.ta-own .ta-interval')).toHaveText('+0.400');
  await expect(page.locator('.ta-rows-full .ta-row').nth(2).locator('.ta-gap')).toHaveText('+0.900');
  await page.locator('[data-ta-live-view="sim:ams2"]').first().click();
  await expect(page.locator('.ta-simulator-banner')).toHaveAttribute('src', '/images/time-attack/ams2-time-attack.webp');
  await page.getByRole('button', {name: 'Améliorer mon chrono'}).click();
  await expect(page.locator('[data-ta-live-form=lap] .ta-seg')).toHaveCount(0);
  await page.getByRole('button', {name: 'Annuler'}).click();
  await expect(page.locator('[data-ta-live-form=lap]')).toHaveCount(0);
  await page.locator('[data-ta-live-view="current"]').click();
  await expect(page.locator('.ta-tower')).toHaveCount(2);
  expect(reads).toBe(before);
});

test('five simulator standings themes share the same ranked times, zebra rows and readable mobile gaps', async ({page}) => {
  const month = parisMonth(),
    sims = ['acrally', 'ams2', 'lmu', 'iracing', 'ace'];
  const entries = [
    {id: 'one', name: 'Leader', ms: 80100},
    {id: 'two', name: 'Deuxième pilote', ms: 80400},
    {id: 'three', name: 'Troisième pilote avec un nom long', ms: 81000},
    {id: 'self', name: 'Pilote test', ms: 82000}
  ];
  const challenges = sims.map(sim => ({month, sim, car: 'Voiture', circuit: 'Circuit', layout: '', version: 1, entries}));
  await page.setViewportSize({width: 1536, height: 900});
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    let data: any = common(url.pathname);
    if (url.pathname === '/api/session') data = session(['access']);
    else if (url.pathname === '/api/time-attack') data = {month, challenges, archives: [], summary: {pilots: 4, laps: 20}};
    return route.fulfill({json: data});
  });
  await open(page);
  await expect(page.locator('.ta-tower')).toHaveCount(5);
  // One tab per challenge of the month, after the recap: never a simulator without a challenge.
  await expect(page.locator('.ta-tabs .ta-tab')).toHaveCount(1 + sims.length);
  const headers = [];
  for (const sim of sims) {
    const tower = page.locator('.ta-tower.sim-' + sim);
    await expect(tower.locator('.ta-simulator-banner')).toHaveAttribute('src', '/images/time-attack/' + sim + '-time-attack.webp');
    await expect(tower.locator('.ta-row')).toHaveCount(4);
    await expect(tower.locator('.ta-row').nth(1).locator('.ta-time')).toHaveText('1:20.400');
    await expect(tower.locator('.ta-row').nth(2).locator('.ta-gap')).toHaveText('+0.900');
    await expect(tower.locator('.ta-own .ta-me-tag')).toHaveText('Toi');
    const colors = await tower.locator('.ta-row').evaluateAll(rows => rows.map(r => getComputedStyle(r).backgroundColor));
    expect(colors[1]).not.toBe(colors[2]);
    headers.push(await tower.locator('.ta-cols').evaluate((el: any) => getComputedStyle(el).backgroundColor));
  }
  expect(new Set(headers).size).toBe(5);
  await expect(page.locator('.ta-bar')).toHaveCount(0);
  await page.setViewportSize({width: 320, height: 844});
  for (const sim of sims) {
    const tower = page.locator('.ta-tower.sim-' + sim);
    await expect(tower.locator('.ta-row').nth(2).locator('.ta-gap')).toBeVisible();
    expect(await tower.evaluate((el: any) => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
  }
  expect(await page.locator('.ta-page').evaluate((el: any) => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
});

test('a challenge split into categories: creation, own category, calendar card and first ten in the recap', async ({page}) => {
  const month = parisMonth(),
    writes = [];
  const drivers = (n, from, category) =>
    Array.from({length: n}, (_, i) => ({id: category + i, name: 'Pilote ' + category + ' ' + i, ms: from + i * 1000, category}));
  let challenges: any[] = [];
  await page.route('**/api/**', route => {
    const request = route.request(),
      url = new URL(request.url());
    let data: any = common(url.pathname);
    if (url.pathname === '/api/session') data = session();
    else if (url.pathname.startsWith('/api/time-attack')) {
      const input = request.method() === 'GET' ? null : request.postDataJSON();
      if (input) writes.push(input);
      if (request.method() === 'PUT')
        challenges = [{...input, version: 1, photos: [], entries: [...drivers(12, 100000, 'Hypercar'), ...drivers(2, 120000, 'GT3')]}];
      if (request.method() === 'POST')
        challenges[0].entries.push({id: 'self', name: 'Pilote test', ms: input.ms, category: input.category});
      data = {month, challenges, archives: [], upcoming: []};
    }
    return route.fulfill({json: data});
  });
  await open(page);
  await page.getByRole('button', {name: 'Gestion', exact: true}).click();
  await page.locator('[data-ta-create="' + month + '"]').click();
  const wizard = page.locator('.ta-wizard');
  await wizard.locator('label.sim-option.sim-lmu').click();
  await wizard.locator('[name=circuit]').fill('Daytona');
  await wizard.getByRole('button', {name: 'Catégories'}).click();
  await wizard.locator('.ta-chip', {hasText: 'Hypercar'}).click();
  await expect(wizard.locator('[name=car]')).toBeHidden();
  await wizard.getByRole('button', {name: 'Créer le Time Attack'}).click();
  await expect(wizard.locator('[data-ta-live-note]')).toContainText('au moins deux catégories');
  await wizard.locator('.ta-chip', {hasText: 'GT3'}).click();
  await wizard.getByRole('button', {name: 'Créer le Time Attack'}).click();
  await expect(wizard).toHaveCount(0);
  expect(writes[0]).toMatchObject({month, sim: 'lmu', car: 'Hypercar, GT3', categories: ['Hypercar', 'GT3'], worldRecordMs: null});
  // The recap shows ten drivers; the rest is on the simulator page.
  const tower = page.locator('.ta-tower');
  await expect(tower.locator('.ta-row:not(.ta-ghost)')).toHaveCount(10);
  await expect(tower.getByRole('button', {name: 'Voir les 12 pilotes'})).toBeVisible();
  await tower.getByRole('button', {name: 'GT3'}).click();
  await expect(tower.locator('.ta-row:not(.ta-ghost)')).toHaveCount(2);
  await page.getByRole('button', {name: /Ajouter mon premier chrono/}).click();
  await page.locator('form').getByRole('button', {name: 'Hypercar'}).click();
  await page.locator('#ta-lap').fill('158000');
  await page.getByRole('button', {name: 'Enregistrer', exact: true}).click();
  expect(writes[1]).toMatchObject({sim: 'lmu', ms: 118000, category: 'Hypercar'});
  // Thirteenth: outside the first ten, still on screen.
  await expect(tower.locator('.ta-row')).toHaveCount(11);
  await expect(tower.locator('.ta-own .ta-pos')).toHaveText('13');
  await expect(page.locator('.ta-me-cell')).toContainText('LMU · Hypercar');
  // Calendar: one line with the viewer's place; its window has the best of each category and leads to the simulator page.
  await page.goto('/lmu/#accueil');
  const line = page.locator('.ta-home-box .ta-home-row');
  await expect(page.locator('.ta-home-box .side-box-link')).toHaveAttribute('href', '#time-attack');
  await expect(line).toHaveCount(1);
  await expect(line).toContainText('Hypercar P13 / 13');
  await line.click();
  const summary = page.locator('dialog.ta-window');
  await expect(summary.locator('li')).toHaveCount(3);
  await expect(summary.locator('.is-own')).toContainText('Hypercar P13');
  expect(await summary.evaluate((el: any) => el.scrollWidth <= el.clientWidth)).toBeTruthy();
  await summary.getByRole('button', {name: 'Fermer'}).click();
  await expect(summary).toHaveCount(0);
  await line.click();
  await summary.getByRole('link', {name: 'Saisir un chrono'}).click();
  await expect(summary).toHaveCount(0);
  await expect(page.locator('.ta-sim #ta-lap')).toBeFocused();
  await expect(page.locator('.ta-sim #ta-lap')).toBeInViewport();
  await page.goto('/lmu/#accueil');
  await line.click();
  await summary.getByRole('link', {name: 'Voir le classement'}).click();
  await expect(page.locator('#ta-lap')).toHaveCount(0);
  await expect(page.locator('.ta-sim .ta-rows-full .ta-row')).toHaveCount(13);
});
