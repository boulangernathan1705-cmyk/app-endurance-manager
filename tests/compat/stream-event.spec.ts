import {test, expect} from '@playwright/test';
import {add, openPlanning} from './planning-mock.ts';
const EVENT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
for (const width of [1440, 390])
  test(`stream creation, live card and edit preserve free content at ${width}px`, async ({page}) => {
    // The whole flow (create, show, edit again in three steps) runs past 30 s on the emulated iPhone's WebKit.
    test.setTimeout(60000);
    await page.setViewportSize({width, height: 1000});
    const store = await openPlanning(page, {
      session: {
        user: {id: '111111111111111111', name: 'Streamer', communityIntroSeen: true},
        eventTdz: false,
        community: {id: 'alpha', slug: 'alpha', name: 'Alpha', appearance: {}}
      }
    });
    await add(page, '2030-11-15', '[data-plan-kind="stream"]');
    const form = page.locator('form[data-kind="stream-event"]'),
      preview = form.locator('[data-stream-card-preview]');
    await expect(form.locator('[name="streamerName"]')).toHaveValue('Streamer');
    await expect(form.locator('select,[name="raceSim"]')).toHaveCount(0);
    // One page; a missing title is said under the window's title.
    await form.locator('[type="submit"]').click();
    await expect(form.locator('[data-plan-error]')).toHaveText('Donne un titre à ton stream.');
    await form.locator('[name="eventName"]').fill('Découverte avec le chat');
    await form.locator('[data-plan-fold="identity"] summary').click();
    await form.locator('[name="streamerName"]').fill('Ma chaîne');
    await form.locator('[name="streamUrl"]').fill('javascript:alert(1)');
    await expect(preview.locator('a')).toHaveCount(0);
    await form.locator('[name="streamUrl"]').fill('https://www.twitch.tv/ma_chaine');
    await form.locator('[data-stream-logo-file]').setInputFiles('images/endurance-manager-logo.webp');
    await expect(form.locator('[data-stream-logo-status]')).toHaveText('Logo prêt.');
    await expect(preview.locator('.stream-logo')).toHaveCount(1);
    const logo = await form.locator('[name="logoUrl"]').inputValue();
    expect(logo.length).toBeLessThanOrEqual(12000);
    await form.locator('[data-stream-logo-file]').setInputFiles({name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('broken')});
    await expect(form.locator('[data-stream-logo-status]')).toContainText('ne peut pas être lue');
    await expect(form.locator('[name="logoUrl"]')).toHaveValue(logo);
    await form.locator('[data-plan-fold="about"] summary').click();
    await form.locator('[name="activity"]').fill('Euro Truck Simulator 2');
    await form.locator('[name="description"]').fill('On découvre ensemble.\nTous les jeux sont bienvenus. <b>texte</b>');
    await expect(form.locator('[name="streamDate"]')).toHaveValue('2030-11-15');
    await expect(preview.locator('.stream-description')).toContainText('<b>texte</b>');
    await expect(preview.locator('.stream-description b')).toHaveCount(0);
    // A stream without a race: no race toggle here.
    await expect(form.locator('.stream-race-toggle')).toBeHidden();
    await expect(form.locator('[name="activity"]')).toBeEnabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    await form.locator('[data-plan-fold="stream"] > summary').click();
    await form.locator('[name="streamTime"]').fill('');
    await form.locator('[type="submit"]').click();
    await expect(form.locator('[data-plan-error]')).toHaveText('Indique l’heure du stream.');
    await form.locator('[name="streamTime"]').fill('19:45');
    await expect(preview).toBeVisible();
    await expect(preview).toContainText('Découverte avec le chat');
    await form.locator('[type="submit"]').click();
    const card = page.locator('.plan-draft .calendar-universal-card.is-stream');
    await expect(card).toContainText('Découverte avec le chat');
    const saved = store.saved.event;
    expect(saved.details.activity).toBe('Euro Truck Simulator 2');
    expect(saved.details.isRace).toBe(false);
    expect(saved.details.raceTime).toBe('');
    expect(saved.details.logoUrl).toBe(logo);
    expect(saved.details.streamTime).toBe('19:45');
    // Changed in the planning: the same page, filled.
    await page.locator('[data-plan-edit]').click();
    await expect(form.locator('[name="activity"]')).toHaveValue('Euro Truck Simulator 2');
    await expect(form.locator('[name="description"]')).toHaveValue(/On découvre ensemble\./);
    await form.locator('[data-plan-fold="about"] summary').click();
    await form.locator('[name="activity"]').fill('Discussion');
    await form.locator('[name="description"]').fill('');
    await form.locator('[data-plan-fold="identity"] summary').click();
    await form.locator('[data-stream-logo-remove]').click();
    await expect(form.locator('[name="logoUrl"]')).toHaveValue('');
    await form.locator('[type="submit"]').click();
    await expect.poll(() => store.saved.event.details.activity).toBe('Discussion');
    expect(store.saved.version).toBe(1);
    expect(store.saved.event.details).toMatchObject({logoUrl: '', description: ''});
    expect(store.errors).toEqual([]);
  });
test('a published stream shows its page and changes on the page that made it', async ({page}) => {
  const published = {
    id: EVENT,
    name: 'Découverte avec le chat',
    format: 'solo',
    sim: 'stream',
    access: 'open',
    eventType: 'private',
    version: 1,
    createdByMe: true,
    rounds: [{circuit: '', durationMinutes: 60, categories: []}],
    categories: [],
    details: {
      streamerName: 'Ma chaîne',
      activity: 'Euro Truck Simulator 2',
      description: 'On découvre ensemble.\nTous les jeux sont bienvenus.',
      streamTime: '19:45',
      isRace: false
    },
    departures: [
      {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        date: '2030-11-15',
        time: '19:45',
        startsAt: Date.parse('2030-11-15T18:45:00Z'),
        crews: [],
        availability: []
      }
    ]
  };
  const store = await openPlanning(page, {events: [published], path: `/lmu/#event=${EVENT}`});
  let saved = null;
  await page.route(`**/api/races/${EVENT}`, route => {
    saved = route.request().postDataJSON();
    return route.fulfill({json: {id: EVENT}});
  });
  await expect(page.locator('.race-header .stream-description')).toContainText('Tous les jeux sont bienvenus.');
  await page.evaluate(async () => {
    const {state} = await import('/front/app/core.mjs');
    const {renderStreamForm} = await import('/front/app/stream-form.mjs');
    renderStreamForm(state.events[0]);
  });
  const form = page.locator('form[data-kind="stream-event"]');
  await expect(form.locator('[data-stream-card-preview]')).toContainText('Découverte avec le chat');
  await form.locator('[data-plan-fold="about"] summary').click();
  await form.locator('[name="activity"]').fill('Discussion');
  await form.locator('[type="submit"]').click();
  await expect.poll(() => saved?.details.activity).toBe('Discussion');
  expect(saved.version).toBe(1);
  expect(store.errors).toEqual([]);
});
