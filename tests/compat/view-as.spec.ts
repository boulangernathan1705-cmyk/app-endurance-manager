import {test, expect} from '@playwright/test';

// « Voir comme »: every request says the community and the role, on every page, until the manager quits.
const RIGHTS: Record<string, string[]> = {
  pilote: ['access', 'endurance', 'solo_open'],
  responsable: ['access', 'endurance', 'solo_open', 'crews'],
  admin: ['access', 'endurance', 'solo_open', 'crews', 'create_race', 'manage_races', 'admin']
};
test('the manager sees a community as a pilot, an organiser and an admin, then comes back to its tab', async ({page}) => {
  const seen: {method: string; path: string; community: string; role: string}[] = [];
  await page.route('**/api/**', route => {
    const request = route.request(),
      headers = request.headers(),
      path = new URL(request.url()).pathname,
      role = headers['x-em-view'] || '';
    seen.push({method: request.method(), path, community: headers['x-em-community'] || '', role});
    const item = {id: 'beta', slug: 'beta', name: 'Beta Racing', shortName: 'BET', url: 'https://beta.test/', appearance: {}};
    if (request.method() !== 'GET') return route.fulfill({status: 403, json: {error: 'Tu regardes seulement : rien n’est enregistré.'}});
    const data: Record<string, unknown> = {
      '/api/session': {
        user: {id: '100000000000000001', name: 'Max', role: 'pilot', communityIntroSeen: true},
        permissions: role ? RIGHTS[role] : RIGHTS.admin,
        manager: !role,
        access: 'member',
        community: item,
        communities: role ? [] : [{...item, current: true, administer: true, member: true}]
      },
      '/api/events': {events: []},
      '/api/notifications': {items: [], unread: 0},
      '/api/platform/todo': {items: []},
      '/api/platform/community-requests': {requests: []},
      '/api/platform/communities': {
        communities: [{...item, modules: [], members: 3, pilots: 3, admins: [], guildId: '1', botPresent: true, main: false}]
      },
      '/api/platform/discord/supervision': {communities: []},
      '/api/members': {members: []},
      '/api/community/setup': {guild: {id: '1', name: 'Serveur', botPresent: true}, rolesConfigured: true, recapSetupRequired: false},
      '/api/community/settings': {community: item, accesses: [], roles: [], permissions: [], modules: {}}
    };
    return route.fulfill({json: data[path] ?? {}});
  });
  const bar = page.locator('.view-as'),
    menu = page.locator('nav a:visible, nav button:visible'),
    everyRequest = (role: string) => expect(seen.filter(item => item.community !== 'beta' || item.role !== role)).toEqual([]);

  await page.goto('/gestionnaire.html?commu=beta');
  await expect(page.getByRole('heading', {name: 'Beta Racing'})).toBeVisible();
  await expect(bar).toHaveCount(0);
  seen.length = 0;
  await page.getByRole('button', {name: 'Voir comme un pilote'}).click();
  await expect(bar.getByRole('button', {name: 'Pilote'})).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.account-trigger')).toBeVisible();
  await expect(menu.filter({hasText: /Équipages/i})).toHaveCount(0);
  everyRequest('pilote');

  seen.length = 0;
  await bar.getByRole('button', {name: 'Responsable'}).click();
  await expect(menu.filter({hasText: /Équipages/i}).first()).toBeVisible();
  await expect(menu.filter({hasText: /Planning/i})).toHaveCount(0);
  everyRequest('responsable');

  // The administration, on a page of its own: a change is refused, and says why.
  await bar.getByRole('button', {name: 'Admin'}).click();
  await expect(menu.filter({hasText: /Planning/i}).first()).toBeVisible();
  seen.length = 0;
  await page.goto('/members.html#modules');
  await expect(bar.getByRole('button', {name: 'Admin'})).toHaveAttribute('aria-pressed', 'true');
  const module = page.getByRole('switch', {name: 'COURSES iRACING'});
  // Away from the bar at the bottom of a small phone, as a finger would.
  await module.evaluate(item => item.scrollIntoView({block: 'center'}));
  await module.click({force: true});
  await expect(page.locator('.sp-toast')).toContainText('rien n’est enregistré');
  everyRequest('admin');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  seen.length = 0;
  await bar.getByRole('link', {name: 'Quitter'}).click();
  await expect(page.getByRole('heading', {name: 'Beta Racing'})).toBeVisible();
  await expect(bar).toHaveCount(0);
  expect(seen.some(item => item.role)).toBe(false);
});
