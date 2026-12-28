import {test, expect} from '@playwright/test';

const EVENT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  START = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
// Mock all API requests: these flows never change real crews or registrations.
for (const identity of ['member', 'external'])
  test(`crew registration: category cards and ${identity} pilot wishes survive adding, removing and saving`, async ({page}) => {
    let saved = null;
    const start = Date.now() + 86400000;
    const departure = {
      id: START,
      date: '2090-10-15',
      time: '09:00',
      startsAt: start,
      endsAt: start + 14400000,
      availability: [],
      crews: []
    };
    const event = {
      id: EVENT,
      name: 'Crew regression',
      format: 'endurance',
      circuit: 'portimao',
      // An official race: the crew's community is told apart from the site's one.
      eventType: identity === 'member' ? 'official' : 'private',
      official: identity === 'member',
      createdByMe: true,
      categories: ['LMP3', 'LMP2 ELMS', 'GT3'],
      durationHours: 4,
      durationMinutes: 240,
      version: 1,
      departures: [departure]
    };
    await page.route('**/api/**', async route => {
      const request = route.request(),
        path = new URL(request.url()).pathname;
      let data: any = {ok: true};
      if (path === '/api/session')
        data = {
          user: {id: '111111111111111111', name: 'Nathan', communityIntroSeen: true},
          access: 'member',
          discordReady: true,
          permissions: ['access', 'endurance', 'crews', 'manage_registrations', 'manage_races'],
          community: {id: 'test', slug: 'test', name: 'Test', appearance: {}},
          communities: [{id: 'test', slug: 'test', name: 'Test', games: ['lmu', 'iracing'], manageCrews: true}]
        };
      else if (['/api/events', '/api/races'].includes(path)) data = {events: [event]};
      else if (path === '/api/participants')
        data = {
          participants: [
            {id: '222222222222222222', name: 'Alex'},
            {id: '333333333333333333', name: 'Bob'}
          ]
        };
      else if (path.endsWith('/registrations') && request.method() === 'POST') {
        saved = request.postDataJSON();
        departure.availability.push({
          ...saved,
          id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          participantId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
          mine: false,
          canEdit: true,
          version: 1
        });
        data = {id: departure.availability.at(-1).id};
      } else if (path.includes('/notifications')) data = {notifications: [], unread: 0};
      await route.fulfill({contentType: 'application/json', body: JSON.stringify(data)});
    });
    await page.addInitScript(() => {
      document.cookie = 'em_sim=lmu; Path=/';
    });
    await page.goto(`/lmu/#event=${EVENT}`);
    // Use the real creation action in the event, not an injected test button.
    const fold = page.locator('#departure-' + START);
    await expect(fold).toBeVisible();
    await expect(fold.locator('[data-crew-builder-open]')).toHaveCount(1);
    // Nobody yet: it is in the start's menu.
    const more = fold.locator('.planning-quick-menu-wrap > button');
    if (await more.count()) await more.click();
    await fold.locator('[data-crew-builder-open]').click();
    const crew = page.locator('[data-crew-builder-panel]');
    await crew.getByRole('textbox', {name: 'Nom de l’équipage'}).fill('Team test');
    await crew.locator('[data-crew-builder-category="LMP2 ELMS"]').click();
    // LMP2: a single car, nothing to choose, for the crew as for the pilot.
    await expect(crew.locator('[name="builderCar"]')).toHaveCount(0);
    // One page: name, category, car and pilots together, no step to go through.
    await expect(crew.getByRole('button', {name: 'Continuer', exact: true})).toHaveCount(0);
    await crew.getByRole('button', {name: 'Inscrire un autre pilote', exact: true}).click();
    const modal = page.locator('[data-registration-modal]');
    // The keyboard enters this window, over the crew's one, and stays in it.
    await expect(modal.getByRole('button', {name: 'Fermer l’inscription'})).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(modal.locator(':focus')).toHaveCount(1);
    await modal
      .getByRole('combobox', {name: 'Pilote', exact: true})
      .selectOption(identity === 'member' ? '222222222222222222' : '__manual__');
    if (identity === 'external') await modal.getByRole('textbox', {name: 'Pseudo de l’autre pilote'}).fill('External driver');
    await modal.locator('[name="preferredPilotEntry"]').fill('Bob');
    await modal.getByRole('button', {name: 'Ajouter', exact: true}).click();
    await expect(modal.getByRole('button', {name: 'Retirer Bob', exact: true})).toBeVisible();
    await modal.locator('[name="preferredPilotEntry"]').fill('Max');
    await modal.locator('[name="preferredPilotEntry"]').press('Enter');
    await modal.getByRole('button', {name: 'Retirer Max', exact: true}).click();
    await expect(modal.getByRole('button', {name: 'Retirer Max', exact: true})).toHaveCount(0);
    await modal.getByRole('button', {name: 'TOUTE LA COURSE', exact: true}).click();
    await expect(modal.getByRole('button', {name: 'Retirer Bob', exact: true})).toBeVisible();
    await expect(modal.locator('[name="carPreference"]')).toHaveCount(0);
    await modal.getByRole('textbox', {name: 'Commentaire (facultatif)'}).fill('With Bob');
    await modal.getByRole('button', {name: 'INSCRIRE LE PILOTE', exact: true}).click();
    await expect
      .poll(() => saved)
      .toMatchObject({
        name: identity === 'member' ? 'Alex' : 'External driver',
        preferredPilot: 'Bob',
        comment: 'With Bob',
        category: 'LMP2 ELMS',
        cars: ['Oreca 07 Gibson ELMS'],
        forOther: true
      });
    expect(saved.participantUserId).toBe(identity === 'member' ? '222222222222222222' : null);
    await expect(modal).toHaveCount(0);
    await expect(crew.locator('[name="builderPilot"]')).toBeChecked();
    await expect(crew).toContainText('Bob');
    await expect(crew.locator('[data-crew-builder-submit]')).toHaveText('Créer l’équipage · 1 pilote');
    await expect(crew.getByRole('textbox', {name: 'Nom de l’équipage'})).toHaveValue('Team test');
    // Then a second pilot, without closing the crew.
    await expect(crew.getByRole('button', {name: 'Inscrire un autre pilote', exact: true})).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  });
