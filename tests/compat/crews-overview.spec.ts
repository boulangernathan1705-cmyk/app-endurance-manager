import {test, expect} from '@playwright/test';

// « Équipages » (organisers): the pilots' cards are dragged into the crews. The server is a small copy kept in the test.
const DAY = 86400000;
async function board(page, {twice = false} = {}) {
  const start = Date.now() + 2 * DAY;
  const reg = (id, name, category, status = 'whole') => ({id, participantId: 'p-' + id, name, category, status, version: 1, carAny: true});
  const crew = (id, name, category, registrationIds) => ({
    id,
    name,
    category,
    car: '',
    version: 1,
    canManage: true,
    canConfirmEntry: true,
    registrationIds
  });
  const departure: any = {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    startsAt: start,
    time: '15:00',
    availability: [
      reg('jules', 'Jules Martin', 'GT3', 'h3,h4'),
      {...reg('sara', 'Sara Lopes', 'GT3', 'h1,h2'), carAny: false, cars: ['BMW M4 LMGT3', 'Ferrari 296 LMGT3']},
      {...reg('nico', 'Nico Varga', 'GT3'), carAny: false, cars: ['Ferrari 296 LMGT3']},
      reg('alex', 'Alex Moreau avec un très long pseudo de serveur', 'Hypercar'),
      reg('ines', 'Inès Roche', 'GT3')
    ],
    crews: [crew('dune', 'Team Dune', 'GT3', ['sara', 'nico']), crew('apex', 'Apex Racing', 'Hypercar', ['alex'])]
  };
  // The same pilot, entered in a second category.
  if (twice) departure.availability.push({...reg('jules-2', 'Jules Martin', 'Hypercar'), participantId: 'p-jules'});
  const event = {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    name: '4h de Portimão',
    format: 'endurance',
    circuit: 'portimao',
    categories: ['GT3', 'Hypercar'],
    durationHours: 4,
    durationMinutes: 240,
    version: 1,
    departures: [departure]
  };
  let requests = [
    {
      id: 'ask',
      eventId: event.id,
      departureId: departure.id,
      name: 'Les Tortues',
      category: 'GT3',
      car: '',
      requester: 'Inès Roche',
      registrationIds: ['ines']
    }
  ];
  const calls: string[] = [];
  const find = id => departure.crews.find(item => item.id === id);
  await page.route('**/api/**', async route => {
    const request = route.request(),
      url = new URL(request.url()),
      method = request.method(),
      path = url.pathname.split('/').slice(2);
    let data: any = {ok: true};
    if (method !== 'GET') {
      const body = request.postDataJSON() || {};
      calls.push(`${method} ${path.join('/').replace(event.id, 'race').replace(departure.id, 'start')}`);
      if (path[0] === 'crew-requests') requests = [];
      else if (path[0] === 'events') {
        const id = 'new' + calls.length;
        departure.crews.push(crew(id, body.name, body.category, body.registrationIds));
        requests = requests.filter(item => !body.registrationIds.includes(item.registrationIds[0]));
        data = {id};
      } else {
        const current = find(path[1]);
        if (current?.version !== body.version) return route.fulfill({status: 409, json: {error: 'Version dépassée'}});
        current.version++;
        if (path[2] === 'members') {
          if (method === 'POST') current.registrationIds.push(body.registrationId);
          else {
            current.registrationIds = current.registrationIds.filter(id => id !== path[3]);
            if (method === 'PATCH') {
              find(body.targetCrewId).registrationIds.push(path[3]);
              find(body.targetCrewId).version++;
            }
          }
        } else if (method === 'DELETE') departure.crews = departure.crews.filter(item => item !== current);
        else Object.assign(current, body, {version: current.version});
      }
    } else if (path[0] === 'session')
      data = {
        user: {id: 'manager', name: 'Manager', communityIntroSeen: true},
        access: 'member',
        discordReady: true,
        permissions: ['access', 'endurance', 'crews', 'manage_registrations'],
        community: {id: 'test', slug: 'test', name: 'Test', appearance: {}},
        communities: [],
        crewRequests: requests
      };
    else if (['events', 'races'].includes(path[0])) data = {events: url.searchParams.get('game') === 'iracing' ? [] : [event]};
    else if (path[0] === 'crew-requests') data = {requests};
    else if (path[0] === 'participants') data = {participants: []};
    else if (path[0] === 'notifications') data = {notifications: [], unread: 0};
    await route.fulfill({json: data});
  });
  await page.addInitScript(() => {
    document.cookie = 'em_sim=lmu; Path=/';
  });
  await page.goto('/lmu/#equipages');
  await expect(page.locator('[data-crews-page]')).toBeVisible();
  await expect(page.locator('.crews-pool h2 span')).toHaveText('1');
  return {calls, members: id => find(id)?.registrationIds, crews: () => departure.crews};
}
const card = (page, name) => page.locator('button.crews-card').filter({hasText: name});
const crewBox = (page, id) => page.locator(`[data-crews-drop="${id}"]`);
const saved = page => expect(page.locator('html')).not.toHaveClass(/crews-saving/);
async function take(page, name, target) {
  await card(page, name).scrollIntoViewIfNeeded();
  const from = await card(page, name).boundingBox();
  await page.mouse.move(from.x + 24, from.y + 16);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + 24, {steps: 3});
  const to = await target.boundingBox();
  await page.mouse.move(to.x + to.width / 2, to.y + 60, {steps: 6});
}

test('a pilot’s card is dragged into a crew, back, and to a new crew, each change with « Annuler »', async ({page}) => {
  // One height for both: every card is on screen, as the mouse of the test cannot follow a page that scrolls.
  await page.setViewportSize({width: 1366, height: 1000});
  const mock = await board(page);
  const dune = crewBox(page, 'dune'),
    apex = crewBox(page, 'apex');
  await take(page, 'Jules Martin', dune);
  await expect(dune).toHaveClass(/is-over/);
  await expect(dune.locator('[data-crews-state]')).toHaveText('Pilote en plus');
  await expect(apex).toHaveClass(/no-drop/);
  await expect(apex.locator('[data-crews-state]')).toHaveText('Pas inscrit en Hypercar');
  await page.mouse.up();
  await expect(dune.locator('.crews-card')).toHaveCount(3);
  await expect(page.locator('.crews-toast')).toContainText('Jules Martin rejoint Team Dune');
  await saved(page);
  expect(mock.members('dune')).toEqual(['sara', 'nico', 'jules']);
  await page.locator('[data-crews-undo]').click();
  await expect(page.locator('.crews-pool h2 span')).toHaveText('1');
  await saved(page);
  expect(mock.members('dune')).toEqual(['sara', 'nico']);

  // The wrong category changes nothing.
  await take(page, 'Jules Martin', apex);
  await page.mouse.up();
  await expect(page.locator('.crews-toast')).toContainText('n’est pas inscrit en Hypercar');
  expect(mock.members('apex')).toEqual(['alex']);

  // Back in the list, then Escape while holding a card.
  await take(page, 'Nico Varga', page.locator('.crews-pool'));
  await page.mouse.up();
  await expect(page.locator('.crews-pool h2 span')).toHaveText('2');
  await saved(page);
  expect(mock.members('dune')).toEqual(['sara']);
  const count = mock.calls.length;
  await take(page, 'Nico Varga', dune);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.locator('.is-ghost')).toHaveCount(0);
  expect(mock.calls.length).toBe(count);

  // A new crew: named at once.
  await take(page, 'Sara Lopes', page.locator('.crews-new'));
  await page.mouse.up();
  const name = page.locator('input.crews-name:focus');
  await expect(name).toHaveValue('Équipage 1');
  await name.fill('Les Rapides');
  await name.press('Enter');
  await saved(page);
  expect(mock.crews().map(item => [item.name, item.registrationIds])).toEqual([
    ['Team Dune', []],
    ['Apex Racing', ['alex']],
    ['Les Rapides', ['sara']]
  ]);
});

test('without dragging: the pilot is touched or chosen with the keyboard, then his crew', async ({page}) => {
  const mock = await board(page);
  await card(page, 'Jules Martin').focus();
  await page.keyboard.press('Enter');
  const bar = page.locator('.crews-place');
  await expect(bar).toContainText('Placer Jules Martin');
  await expect(bar.locator('[data-crews-to]').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(bar).toBeHidden();
  await expect(card(page, 'Jules Martin')).toBeFocused();
  await card(page, 'Jules Martin').click();
  await bar.getByRole('button', {name: /Team Dune/}).click();
  await expect(bar).toBeHidden();
  await saved(page);
  expect(mock.members('dune')).toContain('jules');
  await card(page, 'Jules Martin').click();
  await bar.getByRole('button', {name: 'Retirer'}).click();
  await saved(page);
  expect(mock.members('dune')).not.toContain('jules');
  // Two changes in a row go one after the other, each with the version left by the one before.
  await card(page, 'Jules Martin').click();
  await bar.getByRole('button', {name: /Team Dune/}).click();
  await card(page, 'Sara Lopes').click();
  await bar.getByRole('button', {name: 'Retirer'}).click();
  await saved(page);
  expect(mock.members('dune')).toEqual(['nico', 'jules']);
  await expect(page.locator('[data-ux-error-modal]')).toHaveCount(0);
});

test('a request becomes a crew, a crew is created and deleted, and nothing overflows', async ({page}) => {
  const mock = await board(page);
  const request = page.locator('.crews-request');
  await expect(request).toContainText('Les Tortues');
  await request.getByRole('button', {name: 'Créer'}).click();
  await expect(request).toHaveCount(0);
  await saved(page);
  expect(mock.crews().at(-1)).toMatchObject({name: 'Les Tortues', registrationIds: ['ines']});
  await page.locator('.crews-new').click();
  await page.locator('[data-category="Hypercar"]').click();
  await expect(page.locator('input.crews-name:focus')).toHaveValue('Équipage 1');
  await saved(page);
  await page.locator('input.crews-name:focus').press('Enter');
  const created = page.locator('.crews-crew').filter({has: page.locator('input[value="Équipage 1"]')});
  await created.locator('summary').click();
  await created.getByRole('button', {name: 'Supprimer'}).click();
  await page.locator('dialog[open] [data-confirm="yes"]').click();
  await expect(created).toHaveCount(0);
  await saved(page);
  expect(mock.crews()).toHaveLength(3);
  // The cars its pilots want: on their cards, and first in the list, the most wanted on top.
  await expect(card(page, 'Nico Varga').locator('.crews-wish .crew-car')).toHaveCount(1);
  await expect(crewBox(page, 'dune').locator('optgroup').first().locator('option')).toHaveText([
    'Ferrari 296 LMGT3 · voulue par 2',
    'BMW M4 LMGT3 · voulue par 1'
  ]);
  await crewBox(page, 'dune').locator('select').selectOption({index: 1});
  await saved(page);
  expect(mock.crews()[0].car).not.toBe('');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});

test('a pilot entered twice: his other entry is lost, so the page asks before, and offers no « Annuler »', async ({page}) => {
  const mock = await board(page, {twice: true});
  await card(page, 'Jules Martin').click();
  await page
    .locator('.crews-place')
    .getByRole('button', {name: /Team Dune/})
    .click();
  const dialog = page.locator('dialog[open]');
  await expect(dialog).toContainText('Placer Jules Martin en GT3 ?');
  await expect(dialog).toContainText('Son autre inscription sera retirée : Hypercar.');
  await dialog.locator('[data-confirm="no"]').click();
  await expect(dialog).toHaveCount(0);
  expect(mock.calls).toEqual([]);
  await card(page, 'Jules Martin').click();
  // Two categories: the new crew asks which one.
  await page.locator('.crews-place [data-crews-to="new"]').click();
  await page.locator('[data-category="GT3"]').click();
  await dialog.locator('[data-confirm="yes"]').click();
  await expect(page.locator('.crews-toast')).toContainText('Jules Martin rejoint Équipage 1');
  await saved(page);
  expect(mock.crews().at(-1).registrationIds).toEqual(['jules']);
  await expect(page.locator('[data-crews-undo]')).toHaveCount(0);
});

test('phone: a card held with the finger is dragged, a quick move scrolls the page', async ({page, browserName, isMobile}) => {
  test.skip(browserName !== 'chromium' || !isMobile, 'touch events are sent through Chromium');
  const mock = await board(page);
  const client = await page.context().newCDPSession(page);
  const touch = (type, x = 0, y = 0) =>
    client.send('Input.dispatchTouchEvent', {type, touchPoints: type === 'touchEnd' ? [] : [{x: Math.round(x), y: Math.round(y)}]});
  await card(page, 'Jules Martin').evaluate(node => scrollBy(0, node.getBoundingClientRect().top - 120));
  const from = await card(page, 'Jules Martin').boundingBox(),
    x = from.x + 60;
  await touch('touchStart', x, from.y + 20);
  await page.waitForTimeout(400);
  await expect(page.locator('html')).toHaveClass(/crews-dragging/);
  const top = await page.evaluate(() => scrollY);
  const to = await crewBox(page, 'dune').boundingBox();
  for (let step = 1; step <= 6; step++) await touch('touchMove', x, from.y + 20 + ((to.y + 40 - from.y - 20) * step) / 6);
  await expect(crewBox(page, 'dune')).toHaveClass(/is-over/);
  expect(await page.evaluate(() => scrollY)).toBe(top);
  await touch('touchEnd');
  await saved(page);
  expect(mock.members('dune')).toContain('jules');
  const again = await card(page, 'Jules Martin').boundingBox();
  await touch('touchStart', x, again.y + 20);
  for (let step = 1; step <= 5; step++) await touch('touchMove', x, again.y + 20 - step * 20);
  await expect(page.locator('html')).not.toHaveClass(/crews-dragging/);
  await touch('touchEnd');
  expect(mock.calls).toHaveLength(1);
});

test('entry help waits for the server and retries the same crew after a version conflict', async ({page}) => {
  const mock = await board(page);
  await page.locator('[data-crews-do="register-drawer"]').click();
  const dialog = page.locator('[data-crews-register-drawer]');
  await expect(dialog.locator('h2')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toContainText('Team Dune');
  expect(mock.calls).toHaveLength(0);
  mock.crews()[0].version++;
  await dialog.locator('[data-drawer-done]').click();
  await expect(dialog.locator('[data-drawer-error]')).toBeVisible();
  await expect(dialog).toContainText('Team Dune');
  await dialog.locator('[data-drawer-done]').click();
  await expect(dialog).toBeHidden();
  expect(mock.calls).toEqual(['PATCH crews/dune', 'PATCH crews/dune']);
  expect(mock.crews()[0].gameEntered).toBe(true);
});

test('one entry checkbox per crew stays below its name when checked or cleared', async ({page}) => {
  const mock = await board(page);
  const dune = crewBox(page, 'dune');
  const box = dune.getByRole('checkbox', {name: /Inscrit dans LMU.*Team Dune/});
  await expect(dune.locator('[data-crews-do="entered"]')).toHaveCount(1);
  await expect(dune.locator('.crews-crew-head + .crew-entry-toggle')).toBeVisible();
  await expect(box).not.toBeChecked();
  await box.click();
  await expect(box).toBeChecked();
  await saved(page);
  await expect(dune.locator('.crews-crew-head + .crew-entry-toggle')).toBeChecked();
  await box.click();
  await expect(box).not.toBeChecked();
  await saved(page);
  const solo = crewBox(page, 'apex').getByRole('checkbox', {name: /Inscrit dans LMU/});
  await solo.click();
  await expect(page.locator('.confirm-dialog')).toContainText('Un seul pilote');
  await page.locator('[data-confirm="no"]').click();
  await expect(solo).not.toBeChecked();
  expect(mock.calls).toEqual(['PATCH crews/dune', 'PATCH crews/dune']);
});
