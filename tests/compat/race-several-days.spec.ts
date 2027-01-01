import {test, expect} from '@playwright/test';

// A race over several days (Nathan 2026-12-22): low header holding the race's link and menu, a crew's colour kept from
// one day to the next. A single view (Nathan 2026-12-23): a start never opens, its cards open a small window.
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const start = (day, crews) => {
  const startsAt = Date.parse(`2030-11-${day}T14:00:00Z`);
  return {
    id: `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb${day}`,
    date: `2030-11-${day}`,
    time: '15:00',
    startsAt,
    endsAt: startsAt + 21600000,
    availability: crews.map((name, index) => ({
      id: `${day}-${index}`,
      name: `Pilote ${index}`,
      category: 'Hypercar',
      status: 'whole',
      cars: [],
      carAny: true,
      participantId: `p${index}`,
      version: 1
    })),
    crews: crews.map((name, index) => ({
      id: `${day}-c${index}`,
      name,
      category: 'Hypercar',
      car: '',
      version: 1,
      registrationIds: [`${day}-${index}`]
    }))
  };
};
const event = {
  id,
  name: '6h de Spa',
  sim: 'lmu',
  format: 'endurance',
  eventType: 'private',
  createdByMe: true,
  categories: ['Hypercar'],
  circuit: 'spa',
  durationMinutes: 360,
  durationHours: 6,
  version: 1,
  departures: [start('08', ['Alpha', 'Bravo', 'Zoulou']), start('09', ['Zoulou'])]
};

async function open(page, width, race: any = event, askLmuName = false) {
  await page.setViewportSize({width, height: 844});
  await page.clock.setFixedTime(Date.parse('2030-11-06T09:00:00Z'));
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url()),
      path = url.pathname;
    if (path === '/api/session')
      return route.fulfill({
        json: {
          access: 'member',
          askLmuName,
          user: {id: '1', name: 'Pilote', communityIntroSeen: true},
          permissions: ['access', 'endurance', 'crews'],
          community: {id: 'test', name: 'Test', slug: 'test', appearance: {}},
          crewRequests: []
        }
      });
    if (['/api/races', '/api/events'].includes(path))
      return route.fulfill({
        json: {events: url.searchParams.get('game') === 'iracing' || url.searchParams.get('scope') === 'archived' ? [] : [race]}
      });
    if (path === '/api/notifications') return route.fulfill({json: {notifications: [], unread: 0}});
    return route.fulfill({json: {ok: true, participants: []}});
  });
  await page.goto('/lmu/#event=' + id);
  await expect(page.locator('.planning-start').first()).toBeVisible();
}

for (const width of [390, 1366])
  test(`touching a crew opens its window at ${width}px, by hand and from the keyboard`, async ({page}) => {
    const race = structuredClone(event),
      day = race.departures[0];
    Object.assign(day.availability[0], {status: 'h1,h2,h3,h4'});
    Object.assign(day.crews[0], {canManage: true, car: 'Ferrari 499P'});
    await open(page, width, race);
    const first = page.locator('.planning-start').first(),
      card = first.locator('[data-crew-line]').first(),
      sheet = page.locator('.start-window');
    // Nothing to open or close on a start to come.
    await expect(first.locator('.planning-toggle')).toHaveCount(0);
    // Anywhere on the card.
    await card.locator('.planning-pilot-names').click();
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveAttribute('aria-label', 'Équipage Alpha');
    await expect(sheet.locator('.pilot-absence')).toHaveText('Absent 19h–21h30');
    await expect(sheet.locator('.crew-missing')).toHaveText('Personne 19h–21h30');
    await expect(sheet.getByRole('button', {name: 'Gérer l’équipage Alpha'})).toBeVisible();
    const look = await sheet.evaluate((node: any) => {
      const {left, right, bottom, width: wide} = node.getBoundingClientRect();
      return {
        inside: left >= 0 && right <= innerWidth && bottom <= innerHeight + 1,
        low: Math.abs(bottom - innerHeight) <= 1,
        wide,
        // Rounded: Firefox measures 43.99998 for 44.
        touch: [...node.querySelectorAll('button, select')].every(item => Math.round(item.getBoundingClientRect().height) >= 44)
      };
    });
    expect(look).toMatchObject({inside: true, touch: true, low: width === 390});
    expect(look.wide).toBeLessThanOrEqual(width === 390 ? 390 : 400);
    await sheet.locator('.start-window-close').click();
    await expect(sheet).toHaveCount(0);
    // The name is a button: Enter opens the window, Escape closes it and gives the focus back.
    await card.locator('.crew-open').focus();
    await page.keyboard.press('Enter');
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect(card.locator('.crew-open')).toBeFocused();
    // Beside the window.
    await card.click();
    await expect(sheet).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(sheet).toHaveCount(0);
  });

test('« Rejoindre » joins from the card without opening its window; « + » opens the crew form', async ({page}) => {
  const race = structuredClone(event),
    day = race.departures[0];
  day.availability.push({...day.availability[0], id: 'me', participantId: 'me', name: 'Moi', mine: true, canEdit: true} as any);
  await open(page, 1366, race);
  const first = page.locator('.planning-start').first(),
    join = first.locator('[data-crew-line] [data-action="join-crew"]');
  await expect(join).toHaveCount(3);
  await expect(page.locator('.planning-start').nth(1).locator('[data-action="join-crew"]')).toHaveCount(0);
  const sent = page.waitForRequest(request => request.method() !== 'GET' && request.url().includes('08-c0'));
  await join.first().click();
  await sent;
  await expect(page.locator('.start-window')).toHaveCount(0);
  await first.locator('.planning-new-crew').click();
  await expect(page.locator('[data-crew-builder-panel]')).toBeVisible();
});

test('a finished start is folded: its arrow shows its cards, then hides them', async ({page}) => {
  await open(page, 1366);
  await page.clock.setFixedTime(Date.parse('2030-11-09T09:00:00Z'));
  await page.reload();
  const first = page.locator('.planning-start').first(),
    arrow = first.locator('.planning-toggle');
  await expect(arrow).toHaveAttribute('aria-expanded', 'false');
  await expect(first.locator('[data-crew-line]')).toHaveCount(0);
  await arrow.focus();
  await page.keyboard.press('Enter');
  await expect(arrow).toHaveAttribute('aria-expanded', 'true');
  await expect(arrow).toBeFocused();
  await expect(first.locator('[data-crew-line]')).toHaveCount(3);
  await page.keyboard.press('Enter');
  await expect(first.locator('[data-crew-line]')).toHaveCount(0);
});

test('a crew keeps its colour from one day to the next', async ({page}) => {
  await open(page, 1366);
  const colours = await page
    .locator('[data-crew-line]')
    .evaluateAll(lines =>
      lines.map(line => [
        line.textContent.includes('Zoulou') ? 'Zoulou' : line.textContent.includes('Bravo') ? 'Bravo' : 'Alpha',
        line.className.match(/crew-palette-\d/)[0]
      ])
    );
  const zoulou = colours.filter(([name]) => name === 'Zoulou').map(([, colour]) => colour);
  expect(zoulou).toHaveLength(2);
  expect(new Set(zoulou).size).toBe(1);
  expect(new Set(colours.map(([, colour]) => colour)).size).toBe(3);
  // Its colour is on its name and, faded, on its frame: the inside of every box is the same.
  const looks = await page.locator('.crew-box').evaluateAll(boxes =>
    boxes.map((box: any) => ({
      inside: getComputedStyle(box).backgroundColor,
      frame: getComputedStyle(box).borderTopColor,
      name: getComputedStyle(box.querySelector('.crew-name')).color
    }))
  );
  const kinds = (key: 'inside' | 'frame' | 'name') => new Set(looks.map(look => look[key])).size;
  expect([kinds('inside'), kinds('frame'), kinds('name')]).toEqual([1, 3, 3]);
});

for (const width of [390, 1366])
  test(`the race's link and menu sit in the header at ${width}px`, async ({page}) => {
    await open(page, width);
    // Both measured at the same instant: the page still settles after the starts show (Safari).
    const {hero, link} = await page.locator('.race-hero').evaluate((node: any, narrow) => {
      const box = (selector: string) => {
        const {y, height} = node.querySelector(selector).getBoundingClientRect();
        return {y, height};
      };
      return {
        hero: box('.race-header'),
        link: box(narrow ? '.race-actions-menu > summary' : '.race-controls-actions > [data-action="share-event"]')
      };
    }, width === 390);
    expect(link.y).toBeGreaterThanOrEqual(hero.y);
    expect(link.y + link.height).toBeLessThanOrEqual(hero.y + hero.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    if (width === 390) {
      // On a phone the link is in the « ⋯ » menu: nothing lies over the date and the badges.
      const share = page.locator('.race-controls [data-action="share-event"]');
      for (const item of await share.all()) await expect(item).toBeHidden();
      await page.locator('.race-actions-menu > summary').click();
      await expect(share.filter({visible: true})).toHaveCount(1);
      // Rounded: Firefox measures 43.99998 for 44.
      expect(Math.round(link.height)).toBeGreaterThanOrEqual(44);
    } else expect(hero.height).toBeLessThan(200);
  });

for (const width of [390, 1366])
  test(`a pilot takes one line at ${width}px: name, categories, clock; his cars and hours in his window`, async ({page}) => {
    const race = structuredClone(event),
      day = race.departures[0];
    const looking = (id, category, cars) => ({
      ...day.availability[0],
      id,
      name: 'Camille Roy',
      participantId: 'free',
      category,
      carAny: false,
      cars,
      status: 'h1,h2,h3,h4',
      canEdit: true
    });
    day.availability = [
      day.availability[0],
      looking('free-1', 'Hypercar', ['Ferrari 499P', 'Porsche 963']),
      looking('free-2', 'GT3', ['Porsche 911 GT3 R', 'Ford Mustang GT3'])
    ];
    race.categories = ['Hypercar', 'GT3'];
    day.crews = [day.crews[0]];
    await open(page, width, race);
    const first = page.locator('.planning-day.is-active .planning-start').first();
    const line = await first.locator('.planning-free-pilot').evaluate((node: any) => {
      const box = node.getBoundingClientRect(),
        name = node.querySelector('.pilot-id-name'),
        parts = [name, ...node.querySelectorAll('.category-logo, .pilot-clock')].map((part: any) => part.getBoundingClientRect());
      return {
        parts: parts.length,
        line: parts.every(part => Math.abs(part.top + part.bottom - (box.top + box.bottom)) < 4),
        order: parts.every((part, index) => !index || part.left >= parts[index - 1].right - 1),
        inside: parts.every(part => part.right <= box.right + 1),
        whole: name.scrollWidth <= name.clientWidth
      };
    });
    // On a phone, two categories and a clock may cut the end of a name: his window says it whole.
    expect(line).toEqual({parts: 4, line: true, order: true, inside: true, whole: width === 390 ? expect.any(Boolean) : true});
    await first.locator('.planning-free-pilot').click();
    const sheet = page.locator('.start-window');
    await expect(sheet.locator('.pilot-id-name')).toHaveText('Camille Roy');
    await expect(sheet.locator('.pilot-absence')).toHaveText('Absent 19h–21h30');
    await expect(sheet.locator('.pilot-cars')).toContainText('499P');
    await expect(sheet.locator('.pilot-cars')).toContainText('911 GT3 R');
    await sheet.getByRole('button', {name: 'Modifier l’inscription'}).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.locator('.registration-sheet')).toBeVisible();
  });

test('the model of a car shows when the mouse is on its logo, the cars a pilot would like on his category', async ({page}) => {
  const race = structuredClone(event),
    day = race.departures[0];
  day.crews[0].car = 'Ferrari 499P';
  Object.assign(day.crews[1], {registrationIds: []});
  Object.assign(day.availability[1], {carAny: false, cars: ['Porsche 963']});
  await open(page, 1366, race);
  const first = page.locator('.planning-start').first(),
    tip = page.locator('.em-tip');
  await first.locator('[data-crew-line] .crew-car').hover();
  await expect(tip).toHaveText('Ferrari 499P');
  await first.locator('.pilot-wish').hover();
  await expect(tip).toHaveText('Hypercar · Porsche 963');
});

test('the hours nobody drives are on the card, on the left', async ({page}) => {
  const race = {...structuredClone(event), departures: [structuredClone(event.departures[0])]} as any;
  race.departures[0].availability[0].status = 'h1,h2,h3,h4';
  await open(page, 1366, race);
  const card = page.locator('[data-crew-line]').first();
  await expect(card.locator('.crew-missing')).toHaveText('Personne 19h–21h30');
  const lefts = await card.evaluate((node: any) =>
    ['.crew-missing', '.crew-head'].map(part => Math.round(node.querySelector(part).getBoundingClientRect().left))
  );
  expect(lefts[0]).toBe(lefts[1]);
});

// The absence is for the whole race (Nathan 2026-12-23): one button above the starts, none on a start.
for (const width of [390, 1366])
  test(`« Absent » is said once for the whole race at ${width}px`, async ({page}) => {
    await open(page, width);
    const absent = page.locator('[data-action="event-absence"]');
    await expect(absent).toHaveCount(1);
    await expect(absent).toHaveText('Absent pour cette course');
    await expect(page.locator('.planning-start [data-action="event-absence"]')).toHaveCount(0);
    expect((await absent.boundingBox())!.y).toBeLessThan((await page.locator('.planning-start:visible').first().boundingBox())!.y);
  });

test('already absent: said once above the starts, with the button that takes it back', async ({page}) => {
  await open(page, 390, {...structuredClone(event), absences: [{name: 'Pilote', mine: true}]});
  await expect(page.locator('.absence-status')).toContainText('Tu es noté absent');
  await expect(page.locator('[data-action="event-absence-cancel"]')).toHaveCount(1);
  await expect(page.locator('[data-action="event-absence"]')).toHaveCount(0);
});

for (const width of [390, 320])
  test(`on a phone of ${width}px the entry and « ⋯ » are both there, inside the start`, async ({page}) => {
    const race = structuredClone(event);
    Object.assign(race.departures[0].availability[0], {mine: true, canEdit: true});
    await open(page, width, race);
    const first = page.locator('.planning-start').first(),
      more = first.locator('.planning-quick-menu-wrap > button');
    await expect(first.locator('[data-action="delete-registration"]')).toBeVisible();
    const [box, button] = await Promise.all([first.boundingBox(), more.boundingBox()]);
    expect(button!.x + button!.width).toBeLessThanOrEqual(box!.x + box!.width);
    expect(Math.round(button!.height)).toBeGreaterThanOrEqual(44);
    await more.click();
    await expect(
      first.getByRole('menuitem', {name: 'Modifier mon inscription'}).or(first.getByText('Modifier mon inscription'))
    ).toBeVisible();
  });

test('a day chosen on a phone stays chosen after an entry', async ({page}) => {
  await open(page, 390);
  const second = page.locator('.planning-start').nth(1);
  await page.locator('.planning-tab').nth(1).click();
  await second.locator('[data-action="my-registration"]').first().click();
  await second.locator('.registration-sheet [data-action="close-registration"]').first().click();
  await expect(page.locator('.planning-tab').nth(1)).toHaveAttribute('aria-pressed', 'true');
});

for (const width of [390, 1366])
  test(`a start at ${width}px: small cards of one width, one pilot per line, every name whole, the pilots without a crew too`, async ({
    page
  }) => {
    const race = structuredClone(event),
      day = race.departures[0];
    // Pilots 6 to 11 have no crew.
    day.availability = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(
      n => ({...day.availability[0], id: `many-pilot-${n}`, participantId: `many-pilot-${n}`, name: `Pilote ${n}`}) as any
    );
    day.crews = [0, 1, 2, 3, 4].map(
      n =>
        ({
          ...day.crews[0],
          id: `many-${n}`,
          name: `Many Crews #${n}`,
          registrationIds: n ? [`many-pilot-${n}`] : ['many-pilot-0', 'many-pilot-5']
        }) as any
    );
    await open(page, width, race);
    const planning = page.locator('.departure-planning'),
      first = planning.locator('.planning-start').first();
    await expect(first.locator('[data-crew-line]')).toHaveCount(5);
    await expect(first.locator('[data-free-pilots]')).toContainText('Sans équipage · 6');
    await expect(first.locator('.planning-free-pilot')).toHaveCount(6);
    await expect(first.locator('.planning-count')).toHaveText(/^5\s+équipages · 12\s+pilotes$/);
    const look = await first.evaluate((node: any) => {
      const right = node.getBoundingClientRect().right,
        cards = [...node.querySelectorAll('[data-crew-line]')],
        pilots = [...cards[0].querySelectorAll('.pilot-id')].map(pilot => pilot.getBoundingClientRect());
      return {
        widths: new Set(cards.map(card => Math.round(card.getBoundingClientRect().width))).size,
        widest: Math.max(...cards.map(card => card.getBoundingClientRect().width)),
        onePerLine: pilots.length === 2 && pilots[1].top >= pilots[0].bottom && pilots[1].left === pilots[0].left,
        inside: [...node.querySelectorAll('.planning-row, .pilot-id')].every(part => part.getBoundingClientRect().right <= right),
        whole: [...node.querySelectorAll('.pilot-id-name')].every(name => name.scrollWidth <= name.clientWidth)
      };
    });
    expect(look.widest).toBeLessThan(300);
    expect(look).toMatchObject({widths: 1, onePerLine: true, inside: true, whole: true});
  });

test('an empty start says so beside its hour, « Créer un équipage » in its menu', async ({page}) => {
  const race = structuredClone(event);
  race.departures[0].availability = [];
  race.departures[0].crews = [];
  await open(page, 1366, race);
  const empty = page.locator('.planning-start').first();
  await expect(empty.locator('.planning-count')).toHaveText('Personne');
  await expect(empty.locator('.planning-count')).toBeVisible();
  await expect(empty.locator('.planning-new-crew')).toHaveCount(0);
  await empty.locator('.planning-quick-menu-wrap > button').click();
  await empty.locator('[data-crew-builder-open]').click();
  await expect(page.locator('[data-crew-builder-panel]')).toBeVisible();
});

test('LMU name is optional on a joined endurance and Discord is saved only after confirmation', async ({page}) => {
  const race = structuredClone(event);
  Object.assign(race.departures[0].availability[0], {mine: true});
  await open(page, 390, race, true);
  const dialog = page.locator('[data-lmu-name-dialog]');
  await expect(dialog).toBeVisible();
  await dialog.locator('input').fill('   ');
  await expect(dialog.locator('[data-lmu-name-save]')).toBeDisabled();
  await dialog.locator('[data-lmu-cancel]').click();
  await page.goto('/lmu/#event=' + id);
  await expect(page.locator('[data-lmu-entry]')).toBeVisible();
  await expect(dialog).toBeHidden();
  await page.locator('[data-lmu-entry]').click();
  const sent: unknown[] = [];
  await page.route('**/api/me/lmu-name', route => {
    sent.push(route.request().postDataJSON());
    return sent.length === 1 ? route.fulfill({status: 503, json: {error: 'Réessaie'}}) : route.fulfill({json: {lmuName: 'Pilote'}});
  });
  await dialog.locator('[data-lmu-use-discord]').click();
  await expect(dialog.locator('input')).toHaveValue('Pilote');
  expect(sent).toHaveLength(0);
  await dialog.locator('[data-lmu-name-save]').click();
  await expect(dialog.locator('[role="alert"]')).toBeVisible();
  await dialog.locator('[data-lmu-name-save]').click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('[data-lmu-entry]')).toHaveCount(0);
  expect(sent).toEqual([{lmuName: 'Pilote'}, {lmuName: 'Pilote'}]);
});
