import {test, expect} from '@playwright/test';

// « Équipages » (organisers): the pilots' cards are dragged into the crews. The server is a small copy kept in the test.
const DAY = 86400000;
async function board(page, {twice = false, partial = false, slow = false, splitFails = false, review = false, poolEmpty = false} = {}) {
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
  if (review) departure.crews[0].gameReview = true;
  if (slow) departure.crews[0].gameEntered = true;
  if (poolEmpty) departure.availability = departure.availability.filter(reg => reg.id !== 'jules');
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
      registrationIds: partial ? ['ines', 'sara'] : ['ines']
    }
  ];
  const calls: string[] = [];
  const find = id => departure.crews.find(item => item.id === id);
  const entryStates = (...rows) =>
    rows.filter(Boolean).map(row => ({id: row.id, version: row.version, gameEntered: !!row.gameEntered, gameReview: !!row.gameReview}));
  const markReview = row => {
    if (row.gameEntered) {
      row.gameEntered = false;
      row.gameReview = true;
    }
  };
  const receipts = new Map();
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
        let members = body.registrationIds || [],
          source = null;
        if (body.transferFrom) {
          source = find(body.transferFrom.crewId);
          if (
            splitFails ||
            source?.version !== body.transferFrom.version ||
            !source.registrationIds.includes(body.transferFrom.registrationId)
          )
            return route.fulfill({status: 409, json: {error: 'L’équipage d’origine a changé. Aucun équipage créé.'}});
          members = [body.transferFrom.registrationId];
          source.registrationIds = source.registrationIds.filter(r => !members.includes(r));
          source.version++;
          markReview(source);
        }
        departure.crews.push(crew(id, body.name, body.category, members));
        requests = requests.filter(item => !members.includes(item.registrationIds[0]));
        data = {id, entryStates: entryStates(source, find(id))};
      } else {
        const current = find(path[1]);
        if (current?.version !== body.version) return route.fulfill({status: 409, json: {error: 'Version dépassée'}});
        if (slow && path[2] === 'members') await new Promise(resolve => setTimeout(resolve, 1000));
        current.version++;
        if (path[2] === 'members') {
          markReview(current);
          let target = null;
          if (method === 'POST') current.registrationIds.push(body.registrationId);
          else {
            current.registrationIds = current.registrationIds.filter(id => id !== path[3]);
            if (method === 'PATCH') {
              target = find(body.targetCrewId);
              target.registrationIds.push(path[3]);
              target.version++;
              markReview(target);
            }
          }
          data = {ok: true, entryStates: entryStates(current, target)};
        } else if (method === 'DELETE') departure.crews = departure.crews.filter(item => item !== current);
        else if (typeof body.gameEntered === 'boolean') {
          const previous = {gameEntered: !!current.gameEntered, gameReview: !!current.gameReview};
          const receipt = body.undoToken ? receipts.get(body.undoToken) : null;
          current.gameEntered = body.gameEntered;
          current.gameReview = !!receipt?.gameReview;
          const undoToken = 'undo-' + current.id + '-' + current.version;
          receipts.set(undoToken, previous);
          data = {
            ok: true,
            gameEntered: current.gameEntered,
            gameReview: current.gameReview,
            version: current.version,
            undoToken: body.undoToken ? null : undoToken
          };
        } else {
          if (body.car !== undefined && body.car !== current.car) markReview(current);
          Object.assign(current, body, {version: current.version});
          data = {ok: true, entryStates: entryStates(current)};
        }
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
  await expect(page.locator('.crews-pool h2 span')).toHaveText(poolEmpty ? '0' : '1');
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

test('« Inscrire dans LMU » sits beside the name, says what is left to do and can be taken back', async ({page}) => {
  const mock = await board(page);
  const dune = crewBox(page, 'dune');
  const entry = dune.locator('.crews-title > [data-crews-do="entered"]');
  await expect(dune.locator('[data-crews-do="entered"]')).toHaveCount(1);
  await expect(entry).toHaveText('Inscrire dans LMU');
  await entry.click();
  await expect(entry).toHaveText('✓ Inscrit');
  await saved(page);
  await entry.click();
  await expect(entry).toHaveText('Inscrire dans LMU');
  await saved(page);
  // Changed by someone else meanwhile: nothing is confirmed.
  mock.crews()[0].version++;
  await entry.click();
  await expect(page.locator('[data-ux-error-modal]')).toBeVisible();
  await page.locator('[data-ux-error-modal] button').last().click();
  await expect(page.locator('[data-ux-error-modal]')).toHaveCount(0);
  await expect(entry).toHaveText('Inscrire dans LMU');
  const solo = crewBox(page, 'apex').locator('[data-crews-do="entered"]');
  await solo.click();
  await expect(page.locator('.confirm-dialog')).toContainText('Un seul pilote');
  await page.locator('[data-confirm="no"]').click();
  await expect(solo).toHaveText('Inscrire dans LMU');
  expect(mock.crews()[0].gameEntered).toBe(false);
});

test('D1 D2 D3 D4 D6 D7: actual board shows contextual states and disables confirmation during a mutation', async ({page}) => {
  const mock = await board(page, {slow: true, partial: true, poolEmpty: false});
  const dune = crewBox(page, 'dune');
  await expect(page.locator('.crews-race small')).toContainText(/\d+h/);
  await expect(page.locator('.crews-request')).toContainText('Sara Lopes');
  await expect(page.locator('.crews-request')).toContainText('plus disponible');
  await page.locator('.crews-request').getByRole('button', {name: 'Créer'}).click();
  await expect(page.locator('.confirm-dialog')).toContainText('avec 1 pilote');
  await page.locator('[data-confirm="no"]').click();
  await card(page, 'Jules Martin').click();
  await page
    .locator('.crews-place')
    .getByRole('button', {name: /Team Dune/})
    .click();
  const pending = dune.locator('.crew-entry-button');
  await expect(pending).toBeDisabled();
  await expect(pending).toHaveText('Enregistrement…');
  await saved(page);
  await expect(pending).toHaveText('Vérifier dans LMU');
  await expect(dune.locator('[data-crews-state]')).toHaveText('Horaires couverts');
  await pending.click();
  await saved(page);
  await expect(pending).toHaveText('✓ Inscrit');
  await page.locator('[data-crews-undo]').click();
  await saved(page);
  await expect(pending).toHaveText('Vérifier dans LMU');
  expect(mock.crews()[0].gameReview).toBe(true);
});

test('D5: failed atomic split leaves the source untouched and no empty crew', async ({page}) => {
  const mock = await board(page, {splitFails: true});
  await card(page, 'Sara Lopes').click();
  await page.locator('.crews-place [data-crews-to="new"]').click();
  await expect(page.locator('[data-ux-error-modal]')).toBeVisible();
  expect(mock.calls).toEqual(['POST events/race/departures/start/crews']);
  expect(mock.crews()).toHaveLength(2);
  expect(mock.members('dune')).toEqual(['sara', 'nico']);
  await page.locator('[data-ux-error-modal] button').last().click();
  await saved(page);
  await expect(crewBox(page, 'dune').locator('.crews-card')).toHaveCount(2);
});

test('D2: a nonempty pending request is not a completed crew', async ({page}) => {
  await board(page, {poolEmpty: true});
  await expect(page.locator('.crews-pool')).toContainText('Aucun pilote à placer. Une demande à traiter.');
  await expect(page.locator('.crews-pool')).not.toContainText('Tout le monde a un équipage');
});

test('D5: undo a successful transfer into a new crew without losing its pilot', async ({page}) => {
  const mock = await board(page);
  await card(page, 'Sara Lopes').click();
  await page.locator('.crews-place [data-crews-to="new"]').click();
  await expect(page.locator('input.crews-name:focus')).toHaveValue('Équipage 1');
  await page.locator('input.crews-name:focus').press('Enter');
  await saved(page);
  expect(mock.crews()).toHaveLength(3);
  expect(mock.members('dune')).toEqual(['nico']);
  await page.locator('[data-crews-undo]').click();
  await expect.poll(() => mock.crews().length).toBe(2);
  await saved(page);
  expect(mock.members('dune')).toEqual(['nico', 'sara']);
});

test('D4: race window has the same undo and restores the review status when reopened', async ({page}) => {
  const mock = await board(page, {review: true});
  await page.goto('/lmu/#event=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  const line = page.locator('[data-crew-line]').filter({hasText: 'Team Dune'});
  await line.click();
  await page.locator('.start-window .crew-entry-button').click();
  await expect(page.locator('.crews-toast')).toContainText('Inscription confirmée dans EM.');
  await page.locator('[data-crews-undo]').click();
  await expect(page.locator('.crews-toast')).toContainText('Inscription à vérifier.');
  await line.click();
  await expect(page.locator('.start-window .crew-entry-button')).toHaveText('Vérifier dans LMU');
  expect(mock.crews()[0].gameReview).toBe(true);
});
