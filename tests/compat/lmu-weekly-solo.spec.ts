import {test, expect} from '@playwright/test';

const now = Date.parse('2026-12-16T10:00:00Z');
const race = {
  name: 'LMGT3 Fixed',
  circuit: 'spa',
  trackRaw: 'Spa (WEC)',
  categories: ['GT3'],
  durationMinutes: 20,
  grid: 20,
  tyres: 8,
  setup: 'fixed',
  every: '12min',
  assists: 'high',
  tyreWarmers: true,
  trackLimits: 'strict',
  fuelNote: '70% VE'
};
const gold = [
  {...race, name: 'Hypercar rapide', every: '30min', categories: ['Hypercar'], assists: 'none'},
  {...race, name: 'Endurance sprint', every: '45min', categories: ['Hypercar', 'GT3', 'LMP2 WEC'], assists: 'low'}
];
const hebdo = {
  name: 'WEC Weekly',
  circuit: 'spa-endurance',
  categories: ['Hypercar', 'GT3'],
  durationMinutes: 60,
  starts: [Date.parse('2026-12-18T23:30:00Z'), Date.parse('2026-12-20T15:00:00Z')],
  requirement: 'Gold 2 SR',
  weather: 'mixed',
  weatherNote: 'Pluie possible en fin de course',
  trackLimitsRaw: 'Strict (8 pts)',
  fuelNote: '70% VE; exception réservoir limité au Mans'
};
const rounds = [
  {weekNumber: 1, weekStart: '2026-12-08', circuit: 'fuji-classic', durationMinutes: 45},
  {weekNumber: 2, weekStart: '2026-12-15', circuit: 'watkins-glen', durationMinutes: 60},
  {weekNumber: 3, weekStart: '2026-12-22', circuit: 'watkins-glen-short', durationMinutes: 90}
];
const solo = {
  name: 'Golden Hour GTs',
  requirement: 'Bronze 2 SR',
  categories: ['GT3'],
  durationMinutes: 60,
  totalRounds: 3,
  rounds,
  setup: 'open',
  tyres: 8,
  trackLimitsRaw: 'strict (5 pts)',
  attempts: 3,
  dropRounds: 0,
  splitSize: 'Max supported at layout',
  fuelRaw: '70% VE, 1x (default), exception Le Mans',
  sessionLengths: '3min Practice, 12min Private Quali, 60min Races',
  scheduleRules: [
    {
      days: [2, 6],
      times: [
        {h: 15, min: 0},
        {h: 17, min: 0}
      ]
    }
  ]
};
const team = {
  name: 'ELMS US Tour',
  requirement: 'Lineup Bronze 2 SR; player B2 SR, no Rookie or Warning badges',
  categories: ['LMP2 ELMS', 'LMP3', 'GT3'],
  setup: 'open',
  tyresRaw: '4h race: 10, 6h race: 16',
  rounds: [
    {
      weekNumber: 2,
      weekStart: '2026-12-22',
      circuit: 'road-atlanta',
      durationMinutes: 240,
      tyres: 10,
      starts: [Date.parse('2026-12-26T01:00:00Z'), Date.parse('2026-12-27T15:00:00Z')],
      eventId: '11111111-2222-4333-8444-555555555555'
    },
    {weekNumber: 4, weekStart: '2027-01-05', circuit: 'daytona', durationMinutes: 360, starts: []}
  ]
};
const season = {
  season: 14,
  startDate: '2026-12-08',
  endDate: '2027-01-12',
  soloChampionships: [solo, {...solo, name: 'Deuxième série', rounds: [rounds[2]]}],
  teamChampionships: [team]
};
const weekly = {
  weeks: [
    {weekStart: '2026-12-22', daily: {gold: {cadence: 'Toutes les 30min / 45min', races: gold}}, weekly: []},
    {
      weekStart: '2026-12-15',
      daily: {
        bronze: {cadence: 'every 12min', races: [race]},
        silver: {races: [{...race, name: 'Circuit inconnu', circuit: '', trackRaw: 'Circuit futur (Variante B)', every: '', assists: null}]}
      },
      weekly: [hebdo]
    },
    {weekStart: '2026-12-29', daily: {}, weekly: []}
  ],
  season,
  updatedAt: now
};
async function setup(page, width, data = weekly, clock = now) {
  await page.setViewportSize({width, height: 900});
  await page.clock.setFixedTime(clock);
  await page.route('https://commons.wikimedia.org/wiki/Special:Redirect/file/**', route =>
    route.fulfill({contentType: 'image/svg+xml', path: 'images/circuits/track-placeholder.svg'})
  );
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    let payload: any = {ok: true};
    if (path === '/api/session')
      payload = {
        user: {id: '111111111111111111', name: 'Nathan', communityIntroSeen: true},
        access: 'member',
        permissions: ['access', 'endurance'],
        community: {id: 'test', slug: 'test', name: 'Test', appearance: {}},
        communities: [],
        lmuWeeklySolo: true
      };
    else if (path === '/api/lmu/weekly-solo') payload = data;
    else if (['/api/races', '/api/events'].includes(path)) payload = {events: []};
    else if (path === '/api/participants') payload = {participants: []};
    else if (path.includes('/notifications')) payload = {notifications: [], unread: 0};
    return route.fulfill({json: payload});
  });
  await page.goto('/lmu/#courses-solo');
}
async function noOverflow(page, width) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
  const clipped = await page
    .locator(
      '.lmu-solo-page :is(.wall-row,.wall-row > *,.wall-figures > span,.solo-card .calendar-card-main,.solo-card .calendar-card-top,.solo-card-cadence,.solo-card-next,.solo-hero-copy,.solo-rules > span,.solo-stats > span,.solo-round-text,.solo-week,.solo-tier,.solo-champ-header .race-head,.race-info-chip,.planning-day)'
    )
    .evaluateAll(nodes =>
      nodes.filter(n => n.scrollWidth > n.clientWidth + 2).map(n => ({text: n.textContent, width: n.clientWidth, scroll: n.scrollWidth}))
    );
  expect(clipped).toEqual([]);
}
const rule = (root, label) =>
  root
    .locator('.solo-rules > span')
    .filter({has: root.page().locator('small', {hasText: new RegExp(`^${label}$`)})})
    .locator('b');
for (const width of [320, 390, 768, 1024, 1440, 3440])
  test('Solo LMU : semaine, fiches, championnats et manches à ' + width + 'px', async ({page}) => {
    // This scenario navigates all four screens, multiple weeks and every round. On
    // emulated iPhone at an ultrawide viewport the complete journey takes 40 to 66s.
    test.setTimeout(120_000);
    await setup(page, width);
    const root = page.locator('.lmu-solo-page');
    const cards = root.locator('[data-lmu-open-race]');
    // On a wide screen the chosen race stays open beside the list; below, it opens as a page.
    const wide = width >= 1240;
    const goBack = async () => (wide ? expect(root.locator('[data-lmu-back]')).toHaveCount(0) : root.locator('[data-lmu-back]').click());
    const hot = (card: any) => card.locator('.wall-figures .is-hot');
    await expect(cards).toHaveCount(3);
    await expect(root.locator('.solo-week')).toContainText('Cette semaine');
    // A row: slanted photo, name, short circuit, length and cadence. The rules wait for the open race.
    await expect(hot(cards.first())).toContainText('12 min');
    await expect(cards.first().locator('.wall-name small')).toHaveText('Spa (WEC)');
    await expect(cards.first().locator('.wall-name small')).toHaveAttribute('title', 'Circuit de Spa-Francorchamps (WEC)');
    await expect(cards.first().locator('.solo-art .endurance-card-head')).toHaveCount(1);
    await expect(cards.nth(1).locator('.wall-name small')).toHaveText('Circuit futur (Variante B)');
    await expect(cards.nth(1)).toContainText('Fréquence non renseignée');
    await expect(root.locator('.solo-list .solo-rules')).toHaveCount(0);
    await expect(root.locator('.wall-screen')).toHaveCount(wide ? 1 : 0);
    await expect(root.locator('.wall-row[aria-pressed=true]')).toHaveCount(wide ? 1 : 0);
    if (wide) {
      // The first race is already open; another one replaces it without moving the page.
      await expect(root.locator('.solo-hero h1')).toHaveText('LMGT3 Fixe');
      await cards.nth(1).click();
      await expect(root.locator('.solo-hero h1')).toHaveText('Circuit inconnu');
      await expect(cards.nth(1)).toHaveAttribute('aria-pressed', 'true');
      await expect(cards.nth(1)).toBeFocused();
      await expect(root.locator('.solo-hero .track-outline')).toHaveCount(0);
    }
    await expect(root.locator('.solo-level-head').first()).toContainText('SR Bronze');
    await expect(root.locator('[data-lmu-week]').first()).toBeDisabled();
    await expect(page.locator('header.site-hero')).toHaveCount(1);
    await noOverflow(page, width);
    await cards.first().click();
    await expect(root.locator('.solo-hero h1')).toHaveText('LMGT3 Fixe');
    await expect(root.locator('.solo-hero .solo-round-badge')).toHaveText('Daily');
    await expect(root.locator('.solo-hero .solo-sr-badge')).toHaveText('SR Bronze · Solo');
    await expect(root.locator('.solo-hero .solo-track')).toHaveText('Circuit de Spa-Francorchamps (WEC)');
    await expect(root.locator('.solo-hero .track-outline[data-outline=spa]')).toBeVisible();
    await expect(root.locator('.solo-rules.has-pictos .solo-picto')).toHaveCount(
      await root.locator('.solo-rules.has-pictos > span').count()
    );
    await expect(root.locator('.solo-stats .is-hot')).toContainText('12 min');
    await expect(rule(root, 'Pneus')).toHaveText('8');
    await expect(rule(root, 'Grille')).toHaveText('20 voitures');
    await expect(rule(root, 'Énergie')).toHaveText('70 % VE');
    await expect(root.locator('.topic-discussion')).toHaveCount(1);
    await noOverflow(page, width);
    await goBack();
    await root.locator('[data-lmu-tier=weekly]').click();
    await expect(cards).toHaveCount(1);
    await expect(cards.first().locator('.wall-figures')).toContainText('2 départs');
    await expect(cards.first()).toContainText('00h30');
    await expect(cards.first()).toContainText('16h');
    await expect(cards.first().locator('.wall-name small')).toHaveText('Spa (Endurance)');
    await cards.first().click();
    await expect(root.locator('.solo-starts')).toContainText('00h30');
    await expect(root.locator('.solo-starts')).toContainText('16h');
    await expect(root.locator('.solo-weather-line')).toContainText('Pluie possible en fin de course');
    await expect(rule(root, 'Limites de piste')).toContainText('8 pts');
    await expect(rule(root, 'Énergie')).toContainText('exception réservoir');
    await noOverflow(page, width);
    await goBack();
    await expect(root.locator('[data-lmu-tier=weekly]')).toHaveAttribute('aria-pressed', 'true');
    await root.locator('[data-lmu-tier=all]').click();
    await root.getByRole('button', {name: 'Semaine suivante'}).click();
    await expect(root.locator('.solo-week')).toContainText('Semaine prochaine');
    await expect(cards).toHaveCount(2);
    await expect(hot(cards.nth(0))).toContainText('30 min');
    await expect(hot(cards.nth(1))).toContainText('45 min');
    await expect(cards.nth(1).locator('.event-category-badge')).toHaveCount(3);
    await noOverflow(page, width);
    await root.getByRole('button', {name: 'Semaine suivante'}).click();
    await expect(root.locator('.lmu-solo-empty')).toContainText('Aucune course annoncée pour cette semaine');
    await root.locator('[data-lmu-tab=championships]').click();
    const champs = root.locator('.lmu-champ');
    await expect(root.locator('.solo-top')).toContainText('Saison 14');
    await expect(root.locator('.solo-top')).toContainText('8 déc. 2026 – 12 janv. 2027');
    await expect(champs).toHaveCount(3);
    await expect(root.locator('.solo-note').first()).toContainText('du mardi au lundi');
    // Calendar card: round in the pill, state and dates in the middle, the next round on the right.
    await expect(champs.first().locator('.endurance-card-duration')).toHaveText('Manche 2/3');
    await expect(champs.first().locator('.solo-card-cadence')).toContainText('En cours');
    await expect(champs.first().locator('.solo-card-cadence')).toContainText("Jusqu'au 21 déc.");
    await expect(champs.first().locator('.solo-card-next')).toContainText('Ensuite');
    await expect(champs.first().locator('.endurance-card-head')).toHaveCount(1);
    await expect(champs.first().locator('.solo-round')).toHaveCount(0);
    // A team round is « en cours » until its race, like a Solo round during its week.
    // Team rounds in season weeks 2 and 4 are rounds 1 and 2.
    await expect(champs.nth(2).locator('.endurance-card-duration')).toHaveText('Manche 1/2');
    await expect(champs.nth(2).locator('.solo-card-cadence')).toContainText('En cours');
    await expect(champs.nth(2).locator('.solo-card-cadence')).toContainText('26 déc.');
    await expect(champs.nth(2).locator('.solo-card-sr')).toContainText('pilote SR Bronze 2, sans badge débutant ni avertissement');
    await noOverflow(page, width);
    await root.locator('[data-lmu-champ-filter=solo]').click();
    await expect(champs).toHaveCount(2);
    await champs.first().click();
    await expect(root.locator('.solo-round[data-lmu-round="2"]')).toHaveAttribute('aria-pressed', 'true');
    await root.locator('.solo-round[data-lmu-round="3"]').click();
    // The championship page reuses the Endurance page header and day columns (Nathan 21/12), rounds on the right.
    const head = root.locator('.solo-champ-header');
    const chip = label => head.locator('.race-info-chip').filter({hasText: label});
    await expect(head.locator('h1')).toHaveText('Golden Hour GTs');
    await expect(head.locator('.solo-round-badge')).toHaveText('Manche 3/3 · prochaine');
    await expect(head.locator('.solo-sr-badge')).toContainText('Solo');
    await expect(head.locator('.race-meta')).toHaveText('Watkins Glen International (Short)');
    await expect(head.locator('.race-date')).toContainText('22–28');
    await expect(root.locator('.solo-round[data-lmu-round="2"]')).not.toContainText('(Short)');
    await expect(root.locator('.solo-round[data-lmu-round="3"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(root.locator('.solo-round[data-lmu-round="3"]')).toHaveAttribute('title', 'Watkins Glen International (Short)');
    await expect(chip('Course')).toContainText('1 h 30');
    await expect(root.locator('.solo-planning')).toContainText('16h');
    await expect(root.locator('.solo-planning .planning-day').first()).toContainText('22 décembre');
    // Several starts in a day: one row each, never drawn on top of each other.
    const tops = await root
      .locator('.solo-planning .planning-day')
      .first()
      .locator('.planning-start')
      .evaluateAll(rows => rows.map(r => r.getBoundingClientRect()).map((box, i, all) => (i ? box.top >= all[i - 1].bottom - 1 : true)));
    expect(tops.length).toBeGreaterThan(1);
    expect(tops.every(Boolean)).toBe(true);
    await expect(head.locator('.race-info-chip[aria-label="Limites de piste"]')).toContainText('5 pts');
    await expect(chip('Énergie')).toContainText('exception Le Mans');
    await expect(chip('Manches joker')).toContainText('0');
    await expect(root.locator('.solo-champ-side .solo-round')).toHaveCount(3);
    await noOverflow(page, width);
    await root.locator('.solo-round[data-lmu-round="2"]').click();
    await expect(head.locator('.solo-round-badge')).toHaveText('Manche 2/3 en cours');
    await expect(chip('Course')).toContainText('1 h');
    await root.locator('.solo-round[data-lmu-round="1"]').click();
    await expect(head.locator('.race-meta')).toHaveText('Fuji Speedway (Classic – sans chicane)');
    const past = root.locator('.solo-round.is-past');
    await expect(past).toHaveCSS('opacity', '1');
    await expect(past.locator('.solo-art')).toHaveCSS('opacity', '0.55');
    await expect(head.locator('.solo-round-badge')).toContainText('terminée');
    await expect(chip('Course')).toContainText('45 min');
    await noOverflow(page, width);
    await root.locator('[data-lmu-back]').click();
    await expect(root.locator('[data-lmu-champ-filter=solo]')).toHaveAttribute('aria-pressed', 'true');
    await root.locator('[data-lmu-champ-filter=team]').click();
    await expect(champs).toHaveCount(1);
    await expect(champs.first()).toHaveAttribute('data-lmu-round', '2');
    await champs.first().click();
    await expect(root.locator('.solo-planning')).toContainText('02h');
    await expect(root.locator('.solo-planning')).toContainText('16h');
    await expect(head.locator('.solo-sr-badge')).toContainText('Équipe');
    await expect(head.locator('.race-info-chip[aria-label="Pneus"]')).toContainText('10');
    await expect(root.getByRole('link', {name: 'Ouvrir la fiche Endurance →'})).toHaveAttribute(
      'href',
      /11111111-2222-4333-8444-555555555555/
    );
    await root.locator('.solo-round[data-lmu-round="4"]').click();
    await expect(head.locator('.race-info-chip[aria-label="Pneus"]')).toContainText('16');
    await expect(root.locator('.solo-champ-main')).toContainText('Horaires à venir');
    await expect(root.getByRole('link', {name: 'Ouvrir la fiche Endurance →'})).toHaveCount(0);
    await noOverflow(page, width);
  });

test('Hebdo et championnat : conversion heure été et état vide', async ({page}) => {
  const summerHebdo = {...hebdo, starts: [Date.parse('2027-07-02T23:30:00Z')]};
  await setup(
    page,
    390,
    {weeks: [{weekStart: '2027-06-29', daily: {}, weekly: [summerHebdo]}], season: null} as any,
    Date.parse('2027-07-01T10:00:00Z')
  );
  const root = page.locator('.lmu-solo-page');
  await expect(root.locator('[data-lmu-open-race]')).toContainText('01h30');
  await root.locator('[data-lmu-open-race]').click();
  await expect(root.locator('.solo-starts')).toContainText('01h30');
  await root.locator('[data-lmu-back]').click();
  await root.locator('[data-lmu-tab=championships]').click();
  await expect(root.locator('.lmu-solo-empty')).toContainText('Aucun championnat annoncé');
});

test('La course ouverte suit la largeur de la fenêtre et garde son adresse', async ({page}) => {
  await setup(page, 1440);
  const root = page.locator('.lmu-solo-page');
  await root.locator('[data-lmu-open-race="weekly:0"]').click();
  await expect(page).toHaveURL(/detail=/);
  await page.setViewportSize({width: 390, height: 900});
  await expect(root.locator('.solo-hero h1')).toHaveText('WEC Hebdo');
  await expect(root.locator('.wall-row')).toHaveCount(0);
  await page.setViewportSize({width: 1440, height: 900});
  await expect(root.locator('[data-lmu-open-race="weekly:0"]')).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(root.locator('.wall-screen h1')).toHaveText('WEC Hebdo');
  // The race open by default gets its address too once it is chosen.
  await root.locator('[data-lmu-tier=bronze]').click();
  await expect(page).not.toHaveURL(/detail=/);
  await root.locator('[data-lmu-open-race="bronze:0"]').click();
  await expect(page).toHaveURL(/detail=/);
});

test('Hebdo sans départs datés : la cadence seule ne devient pas un nombre de départs', async ({page}) => {
  const cadenceOnly = {
    name: 'Cadence seule',
    circuit: 'spa',
    durationMinutes: 20,
    cadence: 'Thu, Sat, Mon @ every hour',
    scheduleDays: [4, 6, 1]
  };
  await setup(page, 390, {weeks: [{weekStart: '2026-12-15', daily: {}, weekly: [cadenceOnly]}], season: null} as any);
  const card = page.locator('.lmu-solo-page [data-lmu-open-race]');
  await expect(card.locator('.wall-figures .is-hot')).toContainText('Toutes les heures');
  await expect(card).not.toContainText('1 départ');
  await card.click();
  await expect(page.locator('.solo-stats .is-hot')).toContainText('Toutes les heures');
  await expect(page.locator('.solo-starts')).toHaveCount(0);
});

test('Finitions Solo : colonnes stables, huit manches équilibrées et sélection visible', async ({page}) => {
  const eight = Array.from({length: 8}, (_, i) => ({
    ...rounds[i % rounds.length],
    weekNumber: i + 1,
    weekStart: new Date(Date.parse('2026-12-08T12:00:00Z') + i * 7 * 86400000).toISOString().slice(0, 10)
  }));
  const fixture: any = {
    ...weekly,
    weeks: [
      {
        weekStart: '2026-12-15',
        daily: {
          bronze: {
            races: [
              race,
              {...race, name: 'Multicatégorie', categories: gold[1].categories},
              {...race, name: 'Sans catégorie', categories: []}
            ]
          }
        },
        weekly: []
      }
    ],
    season: {...season, soloChampionships: [{...solo, rounds: eight, totalRounds: 8}]}
  };
  await setup(page, 1440, fixture);
  const root = page.locator('.lmu-solo-page');
  // The figures stay in one column, whatever the number of categories.
  const figures = root.locator('.wall-row .wall-figures');
  await expect(figures).toHaveCount(3);
  const lefts = await figures.evaluateAll(cells => cells.map(cell => Math.round(cell.getBoundingClientRect().left)));
  expect(new Set(lefts).size).toBe(1);
  await root.locator('[data-lmu-tab=championships]').click();
  await expect(root.locator('.lmu-champ .endurance-card-duration').first()).toHaveText('Manche 2/8');
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({width, height: 900});
    await noOverflow(page, width);
  }
  await page.setViewportSize({width: 1440, height: 900});
  await root.locator('.lmu-champ').first().click();
  const side = root.locator('.solo-champ-side .solo-round');
  await expect(side).toHaveCount(8);
  await side.and(root.locator('.is-past')).first().click();
  const selected = root.locator('.solo-round.is-selected');
  await expect(selected).toHaveAttribute('aria-pressed', 'true');
  expect(await selected.evaluate((el: any) => getComputedStyle(el).outlineColor)).toBe(
    await root.evaluate((el: any) => {
      const swatch: any = document.createElement('span');
      swatch.style.color = 'var(--em-accent)';
      el.append(swatch);
      const color = getComputedStyle(swatch).color;
      swatch.remove();
      return color;
    })
  );
});

for (const width of [320, 1440])
  test('Solo LMU : avis compact et note modifiable à ' + width + 'px', async ({page}) => {
    await setup(page, width);
    let rating = null,
      comment = '';
    await page.route('**/api/feedback-topics/**', async route => {
      const url = new URL(route.request().url()),
        method = route.request().method();
      let data: any = {ok: true};
      if (url.pathname.endsWith('/threads'))
        data = {
          reviews: comment ? [{key: 'comment', id: 'comment', author: 'Nathan', mine: true, comment, createdAt: now, replyCount: 0}] : [],
          total: comment ? 1 : 0,
          more: false
        };
      else if (method === 'POST') comment = route.request().postDataJSON().comment;
      else if (method === 'PUT') rating = route.request().postDataJSON().rating;
      else
        data = {
          available: true,
          canVote: true,
          canDelete: rating !== null,
          own: rating === null ? null : {rating, public: true},
          average: rating,
          count: rating === null ? 0 : 1,
          canReadThreads: true,
          canReply: true,
          canReact: true,
          ratingStatus: 'open'
        };
      return route.fulfill({json: data});
    });
    const root = page.locator('.lmu-solo-page');
    if (width === 320) await root.locator('[data-lmu-open-race]').first().click();
    // Open from the start.
    const panel = root.locator('[data-topic-review]');
    await expect(panel.locator('[data-own-label]')).toHaveText('Donne ta note');
    await expect(panel.locator('.review-composer-form textarea')).toBeVisible();
    await panel.locator('.review-composer-form textarea').fill('Brouillon indépendant');
    // Crossing the wide layout keeps the message being written.
    for (const other of [width === 320 ? 1440 : 320, width]) {
      await page.setViewportSize({width: other, height: 900});
      await expect(root.locator('.wall-screen')).toHaveCount(other === 1440 ? 1 : 0);
      await expect(panel.locator('.review-composer-form textarea')).toHaveValue('Brouillon indépendant');
    }
    await panel.getByRole('button', {name: '3,5 sur 5', exact: true}).click();
    await expect(panel.locator('[data-own-label]')).toHaveText('Ta note : 3,5');
    expect(rating).toBe(3.5);
    await expect(panel.locator('.review-composer-form textarea')).toHaveValue('Brouillon indépendant');
    await panel.getByRole('button', {name: 'Publier', exact: true}).click();
    await expect(panel.getByText('Brouillon indépendant', {exact: true})).toBeVisible();
    await expect(panel.locator('.review-rating-score strong')).toHaveText('3,5');
    await noOverflow(page, width);
  });
