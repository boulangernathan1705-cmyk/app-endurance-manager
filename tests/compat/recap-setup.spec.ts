import {test, expect} from '@playwright/test';

const LMU = '555555555555555555',
  IRACING = '555555555555555556',
  NEWS = '555555555555555557',
  CATEGORY = '666666666666666666',
  PIT = '777777777777777777';
const FMT = {slug: 'fmt', name: 'FMT', shortName: 'FMT'};
const SAVED = {mode: 'events', sims: 'all', split: false, showEvents: true, under: 'top', voices: false, reminders: false};
const on = (layout: any = SAVED, more = {}) => ({enabled: true, mode: layout.mode, layout, lastError: null, missingRights: [], ...more});
const PLAN = {summary: 'Le bot va créer 1 salon. Rien n’est supprimé.', details: ['# recap est créé.'], warning: '', changes: []};
// This suite mocks every API request, so it never writes to a community or to a real Discord server.
async function mockAdmin(
  page,
  {botRecap = null, ready = true, solo = true, community = FMT, plan = null, diagnostic = {}, channels = true, hash = '#discord'}: any = {}
) {
  const calls = [];
  const channel = (id, name, more = {}) => ({
    id,
    type: 0,
    name,
    parentId: CATEGORY,
    parentName: 'Endurances',
    ready: true,
    insideReady: true,
    announceReady: true,
    ...more
  });
  await page.route('**/api/**', async route => {
    const request = route.request(),
      path = new URL(request.url()).pathname,
      method = request.method();
    calls.push({path, method, input: request.postDataJSON()});
    let data: any = {ok: true},
      status = 200;
    if (path === '/api/session')
      data = {
        user: {id: '100000000000000001', name: 'Max'},
        permissions: ['admin', 'access'],
        manager: false,
        community: {...community, appearance: {}},
        communities: []
      };
    if (path === '/api/members') data = {members: [], permissions: ['access', 'admin']};
    if (path === '/api/community/settings')
      data = {
        community,
        modules: {soloRaces: solo, eventTdzAvailable: community.slug === 'tdz'},
        permissions: ['access', 'admin'],
        accesses: [],
        roles: [],
        crews: {botReady: true}
      };
    if (path === '/api/community/setup')
      data = {
        community,
        siteUrl: 'https://site.example',
        guild: {id: '900000000000000001', name: community.name, botPresent: true},
        rolesConfigured: true,
        recapSetupRequired: !botRecap,
        botRecap,
        recapBotInviteUrl: 'https://discord.com/oauth2/authorize?client_id=123&scope=bot&permissions=85008',
        recapBotAdminInviteUrl: 'https://discord.com/oauth2/authorize?client_id=123&scope=bot&permissions=8&guild_id=1'
      };
    if (path === '/api/community/recap/destinations')
      data = {
        server: {ready: true, missing: []},
        destinations: [
          {
            id: CATEGORY,
            type: 4,
            name: 'Endurances',
            private: !channels,
            ready,
            missing: ready ? [] : ['Intégrer des liens', 'Gérer les salons']
          },
          ...(channels
            ? [channel(LMU, 'courses-lmu'), channel(IRACING, 'iracing', {position: 1}), channel(NEWS, 'annonces', {position: 2, type: 5})]
            : []),
          {id: PIT, type: 4, name: 'PIT WALK', position: 1, ready: true, missing: []}
        ]
      };
    if (path === '/api/community/discord/diagnostic') data = {threads: [], crews: [], announcement: {}, ...diagnostic};
    if (path === '/api/community/discord/plan') {
      const answer = plan?.(request.postDataJSON()) || PLAN;
      if (answer.error) status = 400;
      data = answer;
    }
    if (path === '/api/community/recap/preview')
      data = {
        previews: [
          {
            eventId: 'spa',
            payload: {
              embeds: [
                {
                  title: '🏎️ 6h de Spa',
                  description: '📅 dimanche 11 octobre',
                  fields: [{name: 'Équipages', value: '🟪 **Équipage A** · GT3'}]
                }
              ]
            }
          }
        ]
      };
    if (path === '/api/community/discord' && method === 'DELETE') {
      botRecap = {...botRecap, enabled: false};
      data = {ok: true, done: true};
    }
    if (path === '/api/community/discord' && method === 'PUT') {
      botRecap = on(request.postDataJSON().layout);
      data = {ok: true, published: true};
    }
    if (path === '/api/community/recap/repair') botRecap = {...botRecap, lastError: null};
    await route.fulfill({status, contentType: 'application/json', body: JSON.stringify(data)});
  });
  await page.goto('/members.html' + hash);
  return calls;
}
const panel = page => page.locator('[data-discord-panel]'),
  server = page => page.locator('[data-discord-server]'),
  bar = page => page.locator('[data-discord-save]'),
  isPhone = page => page.viewportSize().width <= 760;
// On a phone the settings come from the bottom, over the server.
async function open(page, task) {
  await server(page).locator(`[data-task="${task}"]`).first().click();
  await expect(panel(page).locator('h2')).toBeVisible();
}
async function close(page) {
  if (isPhone(page)) await panel(page).locator('[data-discord-close]').click();
}
const pick = (page, name, value) => panel(page).locator(`input[name="${name}"][value="${value}"]`).check();
const sent = calls => calls.filter(call => call.path === '/api/community/discord' && call.method === 'PUT').at(-1)?.input.layout;

test('a new community: the bot’s own category, moved, then « Activer » after what it will do', async ({page}) => {
  const calls = await mockAdmin(page);
  await expect(server(page)).toContainText('Endurance Manager');
  await open(page, 'fils');
  await pick(page, 'split', 'apart');
  await expect(server(page)).toContainText('🔵 iRacing');
  await pick(page, 'split', 'together');
  await panel(page).locator('select[name="under"]').selectOption(CATEGORY);
  await expect(panel(page)).toContainText('6h de Spa');
  await close(page);
  await expect(bar(page)).toContainText('Prêt à activer');
  await expect(bar(page)).toContainText(PLAN.summary);
  expect(calls.filter(call => call.path === '/api/community/discord')).toHaveLength(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await bar(page).getByRole('button', {name: 'Activer'}).click();
  await expect(bar(page)).toBeHidden();
  expect(sent(calls)).toMatchObject({mode: 'events', sims: 'all', split: false, under: CATEGORY, showEvents: true});
});

test('« Dans tes salons »: the channels with the right name come first, voices in « Pit talk » below a category', async ({page}) => {
  const calls = await mockAdmin(page, {botRecap: on()});
  await open(page, 'fils');
  await pick(page, 'mode', 'general');
  await expect(panel(page).locator('select[name="week-lmu"]')).toHaveValue(`in:${LMU}`);
  await expect(panel(page).locator('select[name="week-iracing"]')).toHaveValue(`in:${IRACING}`);
  await close(page);
  await open(page, 'voc');
  await panel(page).locator('input[name="voices"]').check({force: true});
  await panel(page).locator('select[name="pitAt"]').selectOption(PIT);
  await close(page);
  await open(page, 'aff');
  await panel(page).locator('select[name="announce"]').selectOption(NEWS);
  await panel(page).locator('input[name="stream"]').fill('https://twitch.tv/exemple');
  await close(page);
  const titles = await server(page).locator('h3').allInnerTexts();
  expect(titles.findIndex(title => /Pit talk/i.test(title))).toBe(titles.findIndex(title => /PIT WALK/i.test(title)) + 1);
  await bar(page).getByRole('button', {name: 'Enregistrer'}).click();
  await expect(bar(page)).toBeHidden();
  expect(sent(calls)).toMatchObject({
    mode: 'general',
    split: true,
    week: {lmu: `in:${LMU}`, iracing: `in:${IRACING}`},
    events: 'same',
    voices: true,
    pit: 'bot',
    pitAt: PIT,
    announce: NEWS,
    stream: 'https://twitch.tv/exemple'
  });
});

test('« Annuler » puts back what was saved, nothing sent', async ({page}) => {
  const calls = await mockAdmin(page, {botRecap: on()});
  await expect(server(page)).toContainText('3 salons');
  await expect(bar(page)).toBeHidden();
  await open(page, 'dem');
  await panel(page).locator('select[name="requests"]').selectOption(LMU);
  await close(page);
  await expect(server(page).locator('[data-task="dem"]')).toContainText('Modifié');
  await bar(page).getByRole('button', {name: 'Annuler'}).click();
  await expect(bar(page)).toBeHidden();
  await expect(server(page).locator('[data-task="dem"]')).toContainText('Éteint');
  expect(sent(calls)).toBeUndefined();
});

test('a missing right is named on the channel and in the bar, and nothing can be saved', async ({page}) => {
  const message = 'Dans les permissions de la catégorie « Endurances », autorise le bot : Gérer les salons.';
  const calls = await mockAdmin(page, {
    botRecap: on(),
    ready: false,
    plan: input => (input.layout.week.all === CATEGORY ? {error: message} : null)
  });
  await open(page, 'fils');
  await pick(page, 'mode', 'general');
  await pick(page, 'split', 'together');
  await panel(page).locator('select[name="week-all"]').selectOption(CATEGORY);
  await expect(panel(page).locator('.sp-status')).toContainText('Gérer les salons');
  await close(page);
  await expect(bar(page)).toContainText(message);
  await expect(bar(page).getByRole('button', {name: 'Réessayer'})).toBeVisible();
  expect(sent(calls)).toBeUndefined();
  await page.getByText('Le bot ne voit pas un salon privé ?').click();
  await expect(page.getByRole('link', {name: 'Lui redonner ses droits'})).toHaveAttribute('href', /permissions=85008/);
});

test('« Tout retirer » says what goes and what is lost, then asks', async ({page}) => {
  const calls = await mockAdmin(page, {
    botRecap: on(),
    plan: input =>
      input.enabled === false
        ? {...PLAN, summary: 'Le bot va supprimer 2 salons.', warning: 'Ce que les pilotes ont écrit sera perdu.'}
        : null
  });
  await page.getByRole('button', {name: 'Tout retirer de Discord'}).click();
  const sheet = page.locator('.sp-sheet');
  await expect(sheet).toContainText('Le bot va supprimer 2 salons.');
  await expect(sheet).toContainText('sera perdu');
  expect(calls.filter(call => call.method === 'DELETE')).toHaveLength(0);
  await sheet.getByRole('button', {name: 'Tout retirer', exact: true}).click();
  await expect(page.locator('.sp-toast')).toContainText('Tout est retiré');
});

test('no calendar without the events module; TDZ keeps the name of its own', async ({page}) => {
  await mockAdmin(page, {solo: false, community: {slug: 'spm', name: 'SPM', shortName: 'SPM'}});
  await expect(server(page)).toContainText('Endurance Manager');
  await expect(server(page).locator('[data-task="cal"]')).toHaveCount(0);
  await page.unroute('**/api/**');
  await mockAdmin(page, {community: {slug: 'tdz', name: 'Les Tondeuz à Gazon', shortName: 'TDZ'}});
  await page.reload();
  await expect(server(page).locator('[data-task="cal"]')).toContainText('🗓️・calendrier');
});

test('a publication in error, or a thread deleted on Discord, is made again from where it is seen', async ({page}) => {
  const calls = await mockAdmin(page, {
    botRecap: on(SAVED, {lastError: 'Le salon de publication du récap est introuvable.'}),
    diagnostic: {threads: [{name: '6h de Spa', sim: 'lmu', state: 'missing'}]}
  });
  await expect(server(page).locator('[data-task="fils"]').first()).toContainText('1 introuvable');
  await open(page, 'fils');
  await expect(panel(page)).toContainText('Supprimé sur Discord : 6h de Spa.');
  await close(page);
  await page.locator('[data-problems] [data-discord-repair]').click();
  await expect(page.locator('[data-problems]')).toHaveCount(0);
  expect(calls.filter(call => call.path === '/api/community/recap/repair')).toHaveLength(1);
  expect(sent(calls)).toBeUndefined();
});

test('below a private category, the bot’s own one is private too unless said otherwise', async ({page}) => {
  const calls = await mockAdmin(page, {botRecap: on(), channels: false});
  await expect(server(page)).toContainText('PIT WALK');
  await open(page, 'fils');
  await panel(page).locator('select[name="under"]').selectOption(CATEGORY);
  await expect(panel(page).locator('input[name="copy"][value="private"]')).toBeChecked();
  await expect(panel(page)).toContainText('Seuls ceux qui voient « Endurances » verront');
  await expect(server(page)).toContainText('Endurance Manager 🔒');
  await close(page);
  await bar(page).getByRole('button', {name: 'Enregistrer'}).click();
  await expect.poll(() => sent(calls)?.copy).toBe(true);
});

test('« Bienvenue » proposes the channels found, « Garder » saves them', async ({page}) => {
  const calls = await mockAdmin(page, {hash: '#bienvenue'});
  const step = page.locator('.sp-step').filter({hasText: 'Tes salons'});
  await expect(step).toContainText('# courses-lmu : courses LMU');
  await expect(step).toContainText('# annonces : affiche du jour');
  await expect(step).toContainText(PLAN.summary);
  await step.getByRole('button', {name: 'Garder'}).click();
  await expect.poll(() => sent(calls)).toMatchObject({mode: 'general', week: {lmu: `in:${LMU}`}, announce: NEWS});
});
