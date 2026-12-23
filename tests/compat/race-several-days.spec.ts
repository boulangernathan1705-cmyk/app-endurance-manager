import {test, expect} from '@playwright/test';

// A race over several days (Nathan 2026-12-22): low header holding the race's link and menu, a crew's colour kept from
// one day to the next, and a start opened from the keyboard with its arrow.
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

async function open(page, width, race: any = event) {
  await page.setViewportSize({width, height: 844});
  await page.clock.setFixedTime(Date.parse('2030-11-06T09:00:00Z'));
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url()),
      path = url.pathname;
    if (path === '/api/session')
      return route.fulfill({
        json: {
          access: 'member',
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

test('a start opens and closes from the keyboard, and says so', async ({page}) => {
  await open(page, 1366);
  const first = page.locator('.planning-start').first(),
    arrow = first.locator('.planning-toggle');
  await expect(arrow).toHaveAttribute('aria-label', 'Détail : Départ 15h, 3 équipages, 3 pilotes');
  const before = await first.getAttribute('open');
  await arrow.focus();
  await page.keyboard.press('Enter');
  await expect(arrow).toHaveAttribute('aria-expanded', before === null ? 'true' : 'false');
  await page.keyboard.press('Enter');
  await expect(arrow).toHaveAttribute('aria-expanded', before === null ? 'false' : 'true');
  // A click anywhere else on the line opens it too.
  await first.locator('.planning-start-head').click();
  await expect(arrow).toHaveAttribute('aria-expanded', before === null ? 'true' : 'false');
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
  // Closed or opened, a start shows the same colour for a crew.
  const start = page.locator('.planning-start').first();
  await start.evaluate((node: any) => {
    node.open = true;
  });
  await expect(start.locator('.crew-card-shell')).toHaveCount(3);
  const opened = await start
    .locator('.crew-card-shell')
    .evaluateAll(cards =>
      cards.map((card: any) => [
        card.querySelector('.crew-head').textContent.match(/Zoulou|Bravo|Alpha/)[0],
        card.className.match(/crew-palette-\d/)[0]
      ])
    );
  expect(Object.fromEntries(opened)).toEqual(Object.fromEntries(colours));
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
      expect(
        Math.round((await page.locator('.planning-day.is-active .planning-toggle').first().boundingBox()).height)
      ).toBeGreaterThanOrEqual(44);
    } else expect(hero.height).toBeLessThan(200);
  });

for (const width of [390, 1366])
  test(`the hours away stay beside the pilot's name at ${width}px, even a long one`, async ({page}) => {
    const race = structuredClone(event),
      day = race.departures[0];
    const away = (id, name) => ({...day.availability[0], id, name, participantId: id, status: 'h1,h2,h3,h4'});
    day.availability = [away('08-0', 'Camille Durand'), away('free', 'Pseudo_Discord_Interminable_2030')];
    day.crews = [{...day.crews[0]}];
    await open(page, width, race);
    const first = page.locator('.planning-day.is-active .planning-start').first();
    await first.evaluate((node: any) => {
      node.open = true;
    });
    await expect(first.locator('.pilot-absence')).toHaveCount(2);
    const rows = await first.locator('.crew-tile-pilot, .free-pilot-head').evaluateAll(nodes =>
      nodes.map((node: any) => {
        const name = node.querySelector('.pilot-id-name').getBoundingClientRect(),
          text = node.querySelector('.pilot-absence').getBoundingClientRect(),
          box = node.getBoundingClientRect();
        return {
          beside: text.left >= name.right && Math.abs(name.top + name.bottom - (text.top + text.bottom)) < 8,
          inside: text.right <= box.right + 1
        };
      })
    );
    expect(rows).toEqual([
      {beside: true, inside: true},
      {beside: true, inside: true}
    ]);
  });

for (const width of [390, 1366])
  test(`a pilot who looks for a crew takes one line at ${width}px: name, hours away, categories, menu`, async ({page}) => {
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
      looking('free-1', 'Hypercar', ['Ferrari 499P', 'Porsche 963']),
      looking('free-2', 'GT3', ['Porsche 911 GT3 R', 'Ford Mustang GT3'])
    ];
    day.crews = [];
    await open(page, width, race);
    const first = page.locator('.planning-day.is-active .planning-start').first();
    await first.evaluate((node: any) => {
      node.open = true;
    });
    const card = await first.locator('.free-pilot').evaluate((node: any) => {
      const box = node.getBoundingClientRect(),
        name = node.querySelector('.pilot-id-name'),
        parts = [name, ...node.querySelectorAll('.pilot-absence, .category-logo, .free-pilot-menu > summary')].map((part: any) =>
          part.getBoundingClientRect()
        );
      return {
        parts: parts.length,
        line: parts.every(part => Math.abs(part.top + part.bottom - (box.top + box.bottom)) < 4),
        order: parts.every((part, index) => !index || (part.left + part.right) / 2 > parts[index - 1].right),
        inside: parts.every(part => part.right <= box.right),
        whole: name.scrollWidth <= name.clientWidth
      };
    });
    // His name whole: short of room, the cars go first.
    expect(card).toEqual({parts: 5, line: true, order: true, inside: true, whole: true});
  });

for (const width of [390, 1366])
  test(`opening a start moves nothing on its title line, and a crew keeps its box, at ${width}px`, async ({page}) => {
    const race = {...structuredClone(event), departures: [structuredClone(event.departures[0])]} as any,
      day = race.departures[0];
    Object.assign(day.availability[0], {mine: true, canEdit: true});
    Object.assign(day.crews[0], {car: 'Ferrari 499P', gameEntered: true});
    await open(page, width, race);
    const first = page.locator('.planning-start').first();
    const measure = (opened: boolean) =>
      first.evaluate((node: any, value) => {
        node.open = value;
        const top = node.getBoundingClientRect(),
          box = (selector: string) => {
            const {left, top: y, width: w, height} = node.querySelector(selector).getBoundingClientRect();
            return [left - top.left, y - top.top, w, height].map(Math.round);
          };
        const crew = node.querySelector(value ? '.crew-card-shell' : '[data-crew-line]'),
          style = getComputedStyle(crew);
        return {
          line: ['.planning-start-head strong', '.planning-quick-button', '.planning-toggle'].map(box),
          title: node.querySelector('.planning-start-head strong').textContent,
          crew: [style.borderTopColor, style.borderTopWidth, style.borderLeftColor, style.borderRadius, style.backgroundColor],
          head: crew.querySelector('.crew-head').textContent
        };
      }, opened);
    const closed = await measure(false),
      opened = await measure(true);
    expect(opened).toEqual(closed);
    expect(closed.title).toBe('15h');
    expect(closed.head).toMatch(/Alpha.*Ton équipage.*499P.*✓ Inscrit dans LMU$/);
  });

test('every line of a crew starts on the left, the hours nobody drives included', async ({page}) => {
  const race = {...structuredClone(event), departures: [structuredClone(event.departures[0])]} as any;
  race.departures[0].availability[0].status = 'h1,h2,h3,h4';
  race.departures[0].crews = [race.departures[0].crews[0]];
  await open(page, 1366, race);
  const first = page.locator('.planning-start').first();
  await first.evaluate((node: any) => {
    node.open = true;
  });
  const missing = first.locator('.crew-tile-missing').first();
  await expect(missing).toContainText('Personne');
  const lefts = await missing.evaluate((node: any) => {
    const words = document.createRange();
    words.selectNodeContents(node);
    return [words.getBoundingClientRect().left, node.closest('.crew-tile').querySelector('.crew-head').getBoundingClientRect().left].map(
      Math.round
    );
  });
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

// Every start opens on its own (Nathan 2026-12-23): nothing else closes, and the days keep their width.
test('opening a start leaves the others open and moves nothing beside it', async ({page}) => {
  await open(page, 1366);
  const starts = page.locator('.planning-start'),
    toggles = page.locator('.planning-start .planning-toggle');
  const widths = () => page.locator('.planning-day').evaluateAll(days => days.map(day => Math.round(day.getBoundingClientRect().width)));
  const before = await widths();
  expect(before[0]).toBe(before[1]);
  await toggles.nth(0).click();
  const top = (await toggles.nth(1).boundingBox())!.y;
  await toggles.nth(1).click();
  await expect(starts.nth(1)).toHaveAttribute('open', '');
  await expect(starts.nth(0)).toHaveAttribute('open', '');
  expect(await widths()).toEqual(before);
  expect((await toggles.nth(1).boundingBox())!.y).toBe(top);
  // Drawn again (here by an entry), they stay as they were left: opened, then closed.
  await starts.nth(1).locator('[data-action="my-registration"]').first().click();
  await starts.nth(1).locator('.registration-sheet [data-action="close-registration"]').first().click();
  await expect(starts.nth(1).locator('.registration-sheet')).toHaveCount(0);
  await expect(starts.nth(0)).toHaveAttribute('open', '');
  await toggles.nth(0).click();
  await expect(starts.nth(0)).not.toHaveAttribute('open', '');
  await expect(starts.nth(1)).toHaveAttribute('open', '');
});

for (const width of [390, 1366])
  test(`a crew's card at ${width}px: buttons on the name's line, one pilot per line, never wide on a computer`, async ({page}) => {
    const race = structuredClone(event),
      day = race.departures[0];
    day.crews = [{...day.crews[0], canManage: true, registrationIds: ['08-0', '08-1', '08-2']} as any];
    await open(page, width, race);
    const first = page.locator('.planning-day.is-active .planning-start').first();
    await first.locator('.planning-toggle').click();
    const card = first.locator('.crew-card-shell');
    await expect(card.locator('.crew-event-menu > summary')).toBeVisible();
    const look = await card.evaluate((node: any) => {
      const middle = (part: any) => {
        const {top, bottom} = part.getBoundingClientRect();
        return Math.round((top + bottom) / 2);
      };
      const name = middle(node.querySelector('.crew-name')),
        line = [...node.querySelectorAll('.crew-self-actions > button, .crew-event-menu > summary')].map(middle);
      return {
        width: Math.round(node.getBoundingClientRect().width),
        buttons: line.length,
        sameLine: line.every(value => Math.abs(value - name) <= 2),
        pilotLines: new Set([...node.querySelectorAll('.crew-tile-pilot')].map(middle)).size
      };
    });
    expect(look).toMatchObject({buttons: 3, sameLine: true, pilotLines: 3});
    if (width === 1366) expect(look.width).toBeLessThanOrEqual(300);
    // Its menu opens under the pilots, inside the card.
    await card.locator('.crew-event-menu > summary').click();
    const inside = await card.evaluate((node: any) => {
      const box = node.getBoundingClientRect(),
        items = node.querySelector('.crew-event-menu-items').getBoundingClientRect(),
        last = [...node.querySelectorAll('.crew-tile-pilot')].at(-1).getBoundingClientRect();
      return items.top >= last.bottom && items.bottom <= box.bottom && items.right <= box.right;
    });
    expect(inside).toBe(true);
  });

test('on a phone the entry button sits beside the hour, and a hidden day stays as it was left', async ({page}) => {
  await open(page, 390);
  const starts = page.locator('.planning-start'),
    first = starts.nth(0);
  const [head, entry, toggle] = await Promise.all(
    ['.planning-start-head', '.planning-quick-button', '.planning-toggle'].map(part => first.locator(part).first().boundingBox())
  );
  expect(entry!.x).toBeGreaterThanOrEqual(head!.x + head!.width);
  expect(entry!.x + entry!.width).toBeLessThanOrEqual(toggle!.x);
  // Same top as the hour: the end and the number of pilots are under it.
  expect(Math.abs(entry!.y - head!.y)).toBeLessThanOrEqual(2);
  await first.locator('.planning-toggle').click();
  await page.locator('.planning-tab').nth(1).click();
  await starts.nth(1).locator('.planning-toggle').click();
  await starts.nth(1).locator('[data-action="my-registration"]').first().click();
  await starts.nth(1).locator('.registration-sheet [data-action="close-registration"]').first().click();
  await expect(page.locator('.planning-tab').nth(1)).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.planning-tab').nth(0).click();
  await expect(first).toHaveAttribute('open', '');
});

for (const width of [390, 1366])
  test(`a closed start at ${width}px: small cards of one width, one pilot per line, every name whole, the pilots without a crew too`, async ({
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
    await expect(first.locator('summary [data-crew-line]')).toHaveCount(5);
    await expect(first.locator('summary [data-free-pilots]')).toContainText('Sans équipage · 6');
    await expect(first.locator('summary .planning-free-pilot')).toHaveCount(6);
    await expect(first.locator('.planning-count')).toHaveText(/^5\s+équipages · 12\s+pilotes$/);
    const look = await first.evaluate((node: any) => {
      const right = node.getBoundingClientRect().right,
        cards = [...node.querySelectorAll('summary [data-crew-line]')],
        pilots = [...cards[0].querySelectorAll('.pilot-id')].map(pilot => pilot.getBoundingClientRect());
      return {
        widths: new Set(cards.map(card => Math.round(card.getBoundingClientRect().width))).size,
        widest: Math.max(...cards.map(card => card.getBoundingClientRect().width)),
        onePerLine: pilots.length === 2 && pilots[1].top >= pilots[0].bottom && pilots[1].left === pilots[0].left,
        inside: [...node.querySelectorAll('summary .planning-row, summary .pilot-id')].every(
          part => part.getBoundingClientRect().right <= right
        ),
        whole: [...node.querySelectorAll('summary .pilot-id-name')].every(name => name.scrollWidth <= name.clientWidth)
      };
    });
    expect(look.widest).toBeLessThan(300);
    expect(look).toMatchObject({widths: 1, onePerLine: true, inside: true, whole: true});
    // Opening it shows the crews' cards instead of the lines.
    await first.locator('.planning-toggle').click();
    await expect(first.locator('.planning-crews')).toBeHidden();
    await expect(first.locator('.crew-card-shell')).toHaveCount(5);
  });

test('an empty start says so beside its hour, and a click leaves no second frame', async ({page}) => {
  const race = structuredClone(event);
  race.departures[0].availability = [];
  race.departures[0].crews = [];
  await open(page, 1366, race);
  const empty = page.locator('.planning-start').first();
  await expect(empty.locator('.planning-count')).toHaveText('Personne');
  await expect(empty.locator('.planning-count')).toBeVisible();
  const title = page.locator('.planning-start').nth(1).locator('> summary');
  await title.click({position: {x: 5, y: 5}});
  await page.keyboard.press('Shift');
  await expect(title).toHaveCSS('outline-style', 'none');
});
