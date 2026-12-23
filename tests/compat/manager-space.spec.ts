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

  await app.getByRole('link', {name: /Calendriers/}).click();
  await app.getByText('1 course annoncée, pas encore complète').click();
  await expect(app.getByText('Daytona 24')).toBeVisible();
  await app.getByRole('link', {name: /Communautés/}).click();
  await app.getByRole('button', {name: /Exemple/}).click();
  await sheet.getByText('Derniers fils fermés').click();
  await sheet.getByRole('button', {name: 'Vérifier'}).click();
  await expect(sheet.getByText('Introuvable sur Discord')).toBeVisible();
  expect(requests.find(item => item.path.endsWith('/supervision/thread'))?.search).toBe('?community=exemple&event=race-2');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
