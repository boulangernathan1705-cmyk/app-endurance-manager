import {test, expect} from '@playwright/test';

// « Espace gestionnaire »: the old tab « Plateforme » leads to it; a line opens its window; reading writes nothing.
const START = Date.parse('2026-12-27T18:00:00Z');
test('the manager compares a race, settles an error and checks a closed thread', async ({page}) => {
  const requests: {method: string; path: string; search: string; body: any}[] = [];
  let todo: any[] = [
    {
      type: 'conflict',
      game: 'iracing',
      key: 'k1',
      eventId: 'race-1',
      name: '6h de Watkins Glen',
      registrations: 0,
      reason: {fields: ['starts']}
    },
    {
      type: 'error',
      message: 'Le site n’a pas répondu',
      page: '/lmu/',
      count: 3,
      last: 1795500000,
      times: [1795500000],
      communities: ['Exemple'],
      sample: {kind: 'network', online: 1}
    }
  ];
  let conflicts: any[] = [
    {
      source_key: 'k1',
      event_id: 'race-1',
      name: '6h de Watkins Glen',
      updated_at: 7,
      registrations: 2,
      crews: 1,
      canApply: true,
      details: {fields: [{field: 'starts', reason: 'manual', local: [START], incoming: [START + 3600000]}]}
    }
  ];
  await page.route('**/api/**', route => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname;
    requests.push({method: request.method(), path, search: url.search, body: request.postDataJSON()});
    if (request.method() === 'PATCH') {
      todo = todo.filter(item => item.type !== 'conflict');
      conflicts = [];
    }
    if (request.method() === 'DELETE') todo = todo.filter(item => item.type !== 'error');
    const data: Record<string, unknown> = {
      '/api/session': {
        user: {id: '100000000000000001', name: 'Max', role: 'admin'},
        permissions: ['admin', 'access'],
        manager: true,
        access: 'member',
        community: {id: 'exemple', name: 'Exemple', shortName: 'E', appearance: {}},
        communities: []
      },
      '/api/platform/todo': {items: todo},
      '/api/platform/community-requests': {requests: []},
      '/api/platform/communities': {
        communities: [
          {
            slug: 'exemple',
            name: 'Exemple',
            url: 'https://exemple.test',
            members: 12,
            pilots: 9,
            admins: ['Max'],
            modules: [],
            botPresent: true,
            guildId: '1'
          }
        ]
      },
      '/api/platform/lmu': {history: [], sources: [], conflicts: [], upcomingTeamEvents: []},
      '/api/platform/iracing': {
        history: [],
        sources: [],
        conflicts,
        upcoming: [],
        announced: [{name: 'Daytona 24', dateStart: '2027-01-22'}]
      },
      '/api/platform/discord/supervision': {
        communities: [
          {
            slug: 'exemple',
            name: 'Exemple',
            issues: [],
            errors: [],
            closedThreads: [{name: '8h de Bahreïn', eventId: 'race-2', closedAt: 1795500000000}]
          }
        ]
      },
      '/api/platform/discord/supervision/thread': {state: 'missing'}
    };
    return route.fulfill({json: data[path] ?? {ok: true}});
  });
  await page.goto('/members.html#platform');
  await expect(page).toHaveURL(/\/gestionnaire/);
  const app = page.locator('#manager-app'),
    tabs = page.locator('#manager-tabs'),
    sheet = page.locator('.sp-sheet');
  await app.getByRole('button', {name: /6h de Watkins Glen : le départ officiel a changé/}).click();
  await expect(sheet.getByRole('button', {name: 'Garder 19h'})).toBeVisible();
  await expect(sheet).toContainText('Les inscrits et les équipages passent sur le départ officiel le plus proche.');
  await expect(sheet).not.toContainText('toi-même');
  expect(requests.every(item => item.method === 'GET')).toBe(true);
  await sheet.getByRole('button', {name: 'Passer à 20h'}).click();
  await expect(sheet).toBeHidden();
  expect(requests.find(item => item.method === 'PATCH')).toMatchObject({
    path: '/api/platform/iracing',
    body: {key: 'k1', revision: 7, action: 'apply'}
  });
  await app.getByRole('button', {name: /Le site n’a pas répondu/}).click();
  await sheet.getByRole('button', {name: 'C’est réglé'}).click();
  await expect(app.getByText('Rien à vérifier.')).toBeVisible();

  await tabs.getByRole('link', {name: /Calendriers/}).click();
  await app.getByText('1 course annoncée, pas encore complète').click();
  await expect(app.getByText('Daytona 24')).toBeVisible();
  await tabs.getByRole('link', {name: /Communautés/}).click();
  await app.getByRole('button', {name: /Exemple/}).click();
  await sheet.getByText('Derniers fils fermés').click();
  await sheet.getByRole('button', {name: 'Vérifier'}).click();
  await expect(sheet.getByText('Introuvable sur Discord')).toBeVisible();
  expect(requests.find(item => item.path.endsWith('/supervision/thread'))?.search).toBe('?community=exemple&event=race-2');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

// A tab per community: its administration as its administrators see it, every request naming it; the table of the modules.
test('the manager opens the administration of a community, and turns modules on from the table', async ({page}) => {
  const list = [
    {slug: 'alpha', name: 'Alpha Team', shortName: 'ALP', accent: '#d23b3b', modules: ['iracingImport'], main: false, gridfest: false},
    {slug: 'beta', name: 'Beta Racing', shortName: 'BET', accent: '#4aa3ff', modules: ['soloRaces'], main: false, gridfest: true},
    {slug: 'principal', name: 'Principal', shortName: 'PRI', accent: null, modules: [], main: true, gridfest: false}
  ].map(item => ({...item, url: `https://${item.slug}.test`, members: 3, pilots: 3, admins: [], guildId: '1', botPresent: true}));
  const writes: {path: string; community: string; body: any}[] = [],
    reads: {path: string; community: string}[] = [];
  await page.route('**/api/**', async route => {
    const request = route.request(),
      path = new URL(request.url()).pathname,
      community = request.headers()['x-em-community'] || '';
    if (request.method() === 'GET') reads.push({path, community});
    else writes.push({path, community, body: request.postDataJSON()});
    const item = list.find(row => row.slug === community) || list[0];
    if (request.method() === 'PATCH') {
      for (const [key, on] of Object.entries(request.postDataJSON()))
        item.modules = [...item.modules.filter(module => module !== key), ...(on ? [key] : [])];
      return route.fulfill({json: {ok: true, modules: Object.fromEntries(item.modules.map(key => [key, true]))}});
    }
    const data: Record<string, unknown> = {
      '/api/session': {
        user: {id: '100000000000000001', name: 'Max', role: 'admin'},
        permissions: ['admin', 'access'],
        manager: true,
        access: 'member',
        community: {id: item.slug, slug: item.slug, name: item.name, shortName: item.shortName, appearance: {accent: item.accent}},
        communities: list.map(row => ({...row, id: row.slug, administer: true, member: true, current: row === item}))
      },
      '/api/platform/todo': {items: []},
      '/api/platform/community-requests': {requests: []},
      '/api/platform/communities': {communities: list},
      '/api/platform/discord/supervision': {communities: []},
      '/api/members': {members: []},
      '/api/community/setup': {guild: {id: '1', name: 'Serveur', botPresent: true}, rolesConfigured: true, recapSetupRequired: false},
      '/api/community/settings': {
        community: {name: item.name, shortName: item.shortName, accent: item.accent},
        accesses: [],
        roles: [],
        permissions: [],
        modules: Object.fromEntries(item.modules.map(key => [key, true]))
      }
    };
    return route.fulfill({json: data[path] ?? {}});
  });
  await page.goto('/gestionnaire.html#modules');
  const tabs = page.locator('#manager-tabs'),
    box = (name: string) => page.getByRole('switch', {name, exact: true});
  await expect(tabs.getByRole('link')).toHaveText(['À vérifier', 'Communautés', 'Calendriers', 'Modules', 'ALP', 'BET', 'PRI']);
  // Two boxes of one column, one right after the other: the second waits for the first.
  await box('Par catégorie, Beta Racing').click();
  await box('Avis des pilotes, Beta Racing').click();
  await expect(page.locator('.sp-toast')).toContainText('Avis des pilotes : allumé chez BET');
  await expect(box('Par catégorie, Beta Racing')).toBeChecked();
  await expect(box('Par catégorie, Alpha Team')).not.toBeChecked();
  await expect(box('Gridfest, Alpha Team')).toHaveCount(0);
  await page.locator('.sp-toast').getByRole('button', {name: 'Annuler'}).click();
  await expect(box('Avis des pilotes, Beta Racing')).not.toBeChecked();
  expect(writes).toEqual([
    {path: '/api/community/modules', community: 'beta', body: {categoryEntry: true}},
    {path: '/api/community/modules', community: 'beta', body: {eventReviews: true}},
    {path: '/api/community/modules', community: 'beta', body: {eventReviews: false}}
  ]);

  reads.length = writes.length = 0;
  await tabs.getByRole('link', {name: 'BET'}).click();
  await expect(page.getByRole('heading', {name: 'Beta Racing'})).toBeVisible();
  await expect(tabs.locator('[aria-current]')).toHaveText('BET');
  const administration = page.locator('#members-app');
  await expect(administration.locator('.sp-pages a strong')).toHaveText(['Rôles et membres', 'Discord', 'Modules', 'Apparence']);
  await administration.getByRole('link', {name: /^Modules/}).click();
  await administration.getByRole('switch', {name: 'COURSES iRACING'}).click({force: true});
  await expect(page.locator('.sp-toast')).toContainText('allumé');
  expect(writes).toEqual([{path: '/api/community/modules', community: 'beta', body: {iracingImport: true}}]);
  expect(reads.filter(({path, community}) => /^\/api\/(?:community\/|members)/.test(path) && community !== 'beta')).toEqual([]);
  // The next community opens on the same page. No « Administration » in the account menu of a manager.
  await tabs.getByRole('link', {name: 'ALP'}).click();
  await expect(page.getByRole('heading', {name: 'Alpha Team'})).toBeVisible();
  await expect(administration.locator('.sp-pages [aria-current] strong')).toHaveText('Modules');
  await page.locator('.account-trigger').click();
  await expect(page.locator('.account-popover')).toContainText('Espace gestionnaire');
  await expect(page.locator('.account-popover')).not.toContainText('Administration');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
