import {test, expect} from '@playwright/test';

// « Administration »: the roles put in accesses, the modules, the look, the welcome page. Every API request is mocked.
const PILOT = ['access', 'endurance'],
  LEAD = ['access', 'endurance', 'crews'];
const access = (name, rights, roles) => ({id: JSON.stringify(rights), name, rights, roles, custom: false});
async function open(page, hash = '', change = (_data: any) => {}) {
  const writes = [];
  const data: any = {
    '/api/session': {
      user: {id: '100000000000000001', name: 'Max'},
      permissions: ['admin', 'access'],
      manager: false,
      community: {id: 't', name: 'Test', shortName: 'T', appearance: {}},
      communities: []
    },
    '/api/members': {
      members: [{id: '222222222222222222', name: 'Jules', nickname: '', roles: [{id: '2', name: 'GT3'}], permissions: PILOT, checkedAt: 1}]
    },
    '/api/community/settings': {
      community: {name: 'Test', shortName: 'T', accent: null, discordServer: 'Test'},
      modules: {iracingImport: false},
      permissions: ['access', 'endurance', 'crews', 'admin'],
      roles: [
        {id: '1', name: '@everyone', permissions: ['endurance']},
        {id: '2', name: 'GT3', permissions: PILOT},
        {id: '3', name: 'Nitro', permissions: []},
        {id: '4', name: 'Chef', permissions: LEAD},
        {id: '5', name: 'Fondateur', permissions: [], administrator: true}
      ],
      accesses: [access('Pilote', PILOT, ['2']), access('Responsable', LEAD, ['4']), access('Admin', ['access', 'admin'], [])],
      roleChanges: [],
      crews: {}
    },
    '/api/community/setup': {
      siteUrl: 'https://site.example',
      guild: {id: '1', name: 'Test', botPresent: true},
      rolesConfigured: true,
      recapSetupRequired: false,
      botRecap: {enabled: true, mode: 'general', missingRights: []}
    }
  };
  change(data);
  await page.route('**/api/**', route => {
    const request = route.request(),
      path = new URL(request.url()).pathname;
    if (request.method() !== 'GET') writes.push([request.method(), path, request.postDataJSON()]);
    return route.fulfill({json: request.method() === 'GET' ? (data[path] ?? {}) : {ok: true, before: ['endurance'], id: 'x'}});
  });
  await page.goto('/members.html' + hash);
  await expect(page.locator('.sp-pages')).toBeVisible();
  return writes;
}
const accessCard = (page, name) => page.locator('.sp-access').filter({has: page.locator('strong', {hasText: new RegExp(`^${name}$`)})});

test('a role is put in an access by a touch, and « Annuler » gives its rights back', async ({page}) => {
  const writes = await open(page, '#roles');
  await expect(accessCard(page, 'Pilote').locator('[data-role]')).toHaveText(['GT31']);
  await expect(accessCard(page, 'Admin')).toContainText('Fondateur');
  await page.locator('.sp-pool [data-role="3"]').click();
  await page
    .locator('.sp-sheet')
    .getByRole('button', {name: /^Responsable/})
    .click();
  await expect.poll(() => writes.at(-1)).toEqual(['PUT', '/api/community/roles/3', {rights: LEAD}]);
  await page.locator('.sp-toast').getByRole('button', {name: 'Annuler'}).click();
  await expect.poll(() => writes.at(-1)).toEqual(['PUT', '/api/community/roles/3', {permissions: ['endurance']}]);
});

test('with a mouse, a role is dragged into an access', async ({page, isMobile}) => {
  test.skip(isMobile, 'No mouse on a phone: a role is touched.');
  const writes = await open(page);
  // On a short screen, the role at the bottom keeps the edge of the card in sight.
  await page.locator('[data-role="3"]').evaluate(item => item.scrollIntoView({block: 'end', behavior: 'instant'}));
  // Read once the page has stopped scrolling; the drop is on the edge next to the role.
  const place = () =>
    page.evaluate(() => {
      const box = (item: Element) => item.getBoundingClientRect().toJSON(),
        card = [...document.querySelectorAll('.sp-access')].find(item => item.querySelector('strong')?.textContent === 'Pilote')!;
      return {from: box(document.querySelector('[data-role="3"]')!), to: box(card)};
    });
  let before = '';
  await expect
    .poll(async () => {
      const last = before;
      before = JSON.stringify(await place());
      return before === last;
    })
    .toBe(true);
  const {from, to} = JSON.parse(before);
  await page.mouse.move(from.x + 15, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(to.x + 60, to.y + to.height - 12, {steps: 6});
  await expect(accessCard(page, 'Pilote')).toHaveClass(/is-target/);
  await page.mouse.up();
  await expect.poll(() => writes.at(-1)).toEqual(['PUT', '/api/community/roles/3', {rights: PILOT}]);
  await expect(page.locator('.sp-sheet[open]')).toHaveCount(0);
});

test('a new access, and a role changed on Discord', async ({page}) => {
  const writes = await open(page, '#acces', data => {
    data['/api/community/settings'].roleChanges = [{id: '2', name: 'GT3', kind: 'renamed', from: 'GTE'}];
  });
  await expect(page.locator('[data-problems]')).toContainText('« GTE » s’appelle maintenant « GT3 »');
  await page.getByRole('button', {name: 'C’est vu'}).click();
  await expect.poll(() => writes.at(-1)?.[1]).toBe('/api/community/roles/2/seen');
  await page.getByRole('button', {name: /Nouvel accès/}).click();
  const sheet = page.locator('.sp-sheet');
  await sheet.getByLabel('Nom').fill('Organisateur');
  await sheet.locator('label', {hasText: 'Gérer les équipages'}).click();
  await sheet.getByRole('button', {name: 'Créer'}).click();
  await expect.poll(() => writes.at(-1)).toEqual(['PUT', '/api/community/accesses', {name: 'Organisateur', rights: LEAD}]);
});

test('a member: what he can do, thanks to which role, and what he lacks', async ({page}) => {
  await open(page, '#acces');
  await page.getByLabel('Chercher un membre').fill('jul');
  await page.locator('[data-member]').click();
  const rows = page.locator('.sp-sheet tbody tr');
  await expect(rows.nth(0)).toContainText('GT3');
  await expect(rows.nth(1)).toContainText('@everyone, GT3');
  await expect(rows.nth(2)).toContainText('Il faut le rôle Chef');
});

test('modules and look are changed on what the pilots see', async ({page}) => {
  const writes = await open(page, '#modules');
  await page.locator('[data-module-tile="iracingImport"] .admin-switch').click();
  await expect.poll(() => writes.at(-1)).toEqual(['PATCH', '/api/community/modules', {iracingImport: true}]);
  await page
    .locator('.sp-pages')
    .getByRole('link', {name: /^Apparence/})
    .click();
  await expect(page.getByRole('button', {name: 'Enregistrer'})).toBeDisabled();
  await page.getByLabel('Nom', {exact: true}).fill('Autre nom');
  await page.getByLabel('Nom court').fill('AUTRE');
  // The preview is the site itself, in a frame, with what is being written.
  await expect(page.frameLocator('[data-look-frame] iframe').locator('.community-badge')).toHaveText('AUTRE');
  await page.getByRole('button', {name: 'Discord', exact: true}).click();
  await expect(page.locator('.sp-discord-embed')).toContainText('Autre nom');
  await page.getByLabel('Couleur 3').check();
  // The style of the shared week is drawn as soon as it is chosen.
  await page.getByLabel('Mosaïque').check();
  await expect(page.locator('[data-look-week] canvas')).toBeVisible();
  await page.getByRole('button', {name: 'Enregistrer'}).click();
  await expect
    .poll(() => writes.at(-1))
    .toEqual([
      'PATCH',
      '/api/community/appearance',
      {
        name: 'Autre nom',
        shortName: 'AUTRE',
        tagline: '',
        accent: '#e5484d',
        bannerFocus: 31,
        links: [],
        weekStyle: 'mosaique'
      }
    ]);
});

test('a new community is welcomed with the usual answer, nothing saved before « Garder »', async ({page}) => {
  const writes = await open(page, '', data => {
    data['/api/community/setup'].rolesConfigured = false;
  });
  await expect(page.getByRole('heading', {name: 'BIENVENUE'})).toBeVisible();
  await expect(page.locator('.sp-step.is-now')).toContainText('@everyone : Pilote');
  expect(writes).toEqual([]);
  await page.getByRole('button', {name: 'Garder'}).click();
  await expect.poll(() => writes).toEqual([['PUT', '/api/community/roles/1', {rights: PILOT}]]);
});
