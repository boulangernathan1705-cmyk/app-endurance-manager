import {test, expect} from '@playwright/test';
import {add, clock, openPlanning} from './planning-mock.ts';
// EVENT TDZ (Nathan 2026-11-02): the stream is said on its folded line; streamed, its start and end are
// asked. A TONDEUZ TRAINING is a window (« de 20h à 22h »): circuit and categories only, no sessions.
const fold = (form, name) => form.locator(`[data-plan-fold="${name}"] > summary`);
for (const width of [1440, 390])
  test(`TDZ event: stream choice and training window at ${width}px`, async ({page}) => {
    test.setTimeout(60000);
    await page.setViewportSize({width, height: 1000});
    const store = await openPlanning(page);
    await add(page, '2030-11-07', '[data-type="TONDEUZ TRAINING"]');
    const form = page.locator('form[data-kind="solo-event"]');
    await fold(form, 'start').click();
    await expect(clock(form, 'eventEnd').box).toBeVisible();
    await expect(form.locator('.departure-field')).toContainText('Début (Paris)');
    await clock(form, 'eventEnd').set('22:00');
    // A training: the circuit and categories only.
    await expect(form.locator('[name="roundMinutes"]')).toBeHidden();
    await expect(form.locator('[data-add-round]')).toBeHidden();
    await form.locator('[name="roundCircuit"]').selectOption('spa');
    // Without a stream unless he says so, and the folded line says it.
    await expect(fold(form, 'stream')).toContainText('Sans stream');
    await fold(form, 'stream').click();
    await form.locator('label:has(input[name="eventStreamed"][value="yes"])').click();
    await expect(form.locator('[data-stream-times] a')).toHaveText('twitch.tv/max');
    await expect(form.locator('[name="eventStreamTime"]')).toHaveValue('20:00');
    await expect(form.locator('[name="eventStreamEnd"]')).toHaveValue('22:00');
    // An end before the start is refused (until 6h it is the next morning).
    await clock(form, 'eventStreamEnd').set('19:00');
    await form.locator('[type="submit"]').click();
    await expect(form.locator('[data-plan-error]')).toHaveText('La fin du stream doit être après son début.');
    await clock(form, 'eventStreamEnd').set('23:00');
    await expect(fold(form, 'start')).toContainText('De 20h à 22h');
    await expect(fold(form, 'stream')).toContainText('20h–23h');
    await form.locator('[type="submit"]').click();
    await expect(page.locator('.plan-draft')).toHaveCount(1);
    const saved = store.saved.event;
    expect(saved.details).toMatchObject({type: 'TONDEUZ TRAINING', streamTime: '20:00', streamEnd: '23:00'});
    expect(saved.rounds).toHaveLength(1);
    expect(saved.rounds[0]).toMatchObject({circuit: 'spa', durationMinutes: 120, practice: null, qualifying: null, capacity: null});
    expect(store.errors).toEqual([]);
  });
test('TDZ event without stream sends no stream times', async ({page}) => {
  const store = await openPlanning(page, {session: {communityStreamUrl: ''}});
  await add(page, '2030-11-07', '[data-type="OPEN"]');
  const form = page.locator('form[data-kind="solo-event"]');
  await form.locator('[name="roundCircuit"]').selectOption('spa');
  await fold(form, 'stream').click();
  await expect(form.locator('[data-stream-times]')).toContainText('Aucun lien de stream réglé');
  await form.locator('label:has(input[name="eventStreamed"][value="no"])').click();
  await expect(fold(form, 'stream')).toContainText('Sans stream');
  await form.locator('[type="submit"]').click();
  await expect(page.locator('.plan-draft')).toHaveCount(1);
  expect(store.saved.event.details).toMatchObject({streamTime: '', streamEnd: ''});
});
test('TDZ rally night asks the stream too', async ({page}) => {
  const store = await openPlanning(page);
  await add(page, '2030-11-07', '[data-type="BOULOULES"]');
  await page.locator('label:has(input[name="eventSim"][value="acrally"])').click();
  const form = page.locator('form[data-kind="rally-event"]');
  await expect(form.locator('[name="date"]')).toHaveValue('2030-11-07');
  await fold(form, 'stream').click();
  await form.locator('label:has(input[name="eventStreamed"][value="yes"])').click();
  await expect(form.locator('[data-stream-times]')).toBeVisible();
  await clock(form, 'eventStreamTime').set('21:00');
  await clock(form, 'eventStreamEnd').set('23:00');
  await expect(fold(form, 'stream')).toContainText('Stream 21h–23h');
  // The same car for all, not named yet: said on top, its line opened.
  await fold(form, 'lobby').click();
  await form.locator('label:has(input[name="rallyCarMode"][value="car"])').click();
  await fold(form, 'lobby').click();
  await form.locator('[type="submit"]').click();
  await expect(form.locator('[data-plan-error]')).toHaveText('À corriger : Voiture.');
  await form.locator('[name="rallyCar"]').fill('Lancia Stratos');
  await form.locator('[type="submit"]').click();
  await expect(page.locator('.plan-draft')).toHaveCount(1);
  expect(store.saved.event.details).toMatchObject({streamTime: '21:00', streamEnd: '23:00'});
});
