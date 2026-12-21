import {test, expect} from '@playwright/test';
import {add, openPlanning} from './planning-mock.mjs';

const weekly = {weeks:[{weekStart:'2030-11-05', daily:{silver:{races:[{name:'Garage 56 Sprint', circuit:'spa', categories:['GT3']}]}}}], season:{}};
for (const width of [1440, 390]) test(`the planning is prepared, then published at the chosen time at ${width}px`, async ({page}) => {
  test.setTimeout(60000);
  await page.setViewportSize({width, height:1000});
  const store = await openPlanning(page, {weekly, models:[{type:'SAFE', sim:'lmu', name:'SAFE LMU', access:'safe', time:'21:00', rounds:[{circuit:'spa', durationMinutes:40, qualifying:10, categories:['GT3']}], details:{type:'SAFE', streamTime:'20:00', streamEnd:'23:30'}}]});
  // The exact month: from the 1st to the last day, nothing to add on a past day.
  await expect(page.locator('.plan-page .week-day')).toHaveCount(30);
  await expect(page.locator('[data-plan-new="2030-11-03"]')).toHaveCount(0);
  await expect(page.locator('.plan-bar')).toHaveCount(0);

  // One question, by names only, then one page filled like the last SAFE.
  await page.locator('[data-plan-new="2030-11-06"]').click();
  await expect(page.locator('.plan-type')).toHaveText(['OPEN', 'SAFE', 'BOULOULES', 'TONDEUZ TRAINING']);
  await expect(page.locator('.plan-types img')).toHaveCount(0);
  await page.locator('[data-type="SAFE"]').click();
  const form = page.locator('form.plan-event');
  await expect(form.locator('.plan-same')).toHaveText('Déjà rempli comme ton dernier SAFE LMU');
  await expect(form.locator('[data-plan-fold="round"] summary')).toContainText('Course 40 min · qualifs 10 min');
  await expect(form.locator('[data-plan-fold="stream"] summary')).toContainText('20h–23h30');
  await expect(form.locator('[data-plan-preview] .week-block')).toContainText('SAFE LMU');
  // It may wait without its circuit.
  await form.locator('[type="submit"]').click();
  const cards = page.locator('.plan-draft');
  await expect(cards).toHaveCount(1);
  await expect(cards.locator('.plan-draft-tag')).toHaveText('Circuit à choisir');
  expect(store.saved.event).toMatchObject({access:'safe', departures:[{date:'2030-11-06', time:'21:00'}], details:{type:'SAFE'}});

  // A Daily raced with the community becomes its card.
  await add(page, '2030-11-07', '[data-plan-kind="lmu-solo"]');
  const solo = page.locator('form[data-kind="plan-solo"]');
  await solo.locator('label:has([value="silver"])').click();
  await expect(solo.locator('[name="soloRace"]')).toHaveCount(2);
  await solo.locator('[type="submit"]').click();
  await expect(cards).toHaveCount(2);
  await expect(page.locator('.solo-card.is-joined')).toContainText('Garage 56 Sprint');
  expect(store.saved.event.details.join).toMatchObject({kind:'daily', rank:'silver', circuitId:'spa'});

  // Published later: the incomplete event stays behind.
  await expect(page.locator('.plan-bar')).toContainText('2 events pas publiés');
  await page.locator('[data-plan-publish]').click();
  const publish = page.locator('form[data-kind="plan-publish"]');
  await expect(publish.locator('.plan-tick')).toContainText('1 event prêt · 1 à compléter (circuit)');
  await publish.locator('label:has([value="later"])').click();
  await publish.locator('[type="submit"]').click();
  await expect(page.locator('.plan-bar')).toContainText('1 event en ligne dimanche 10 à 18h');
  await expect(cards.last().locator('.plan-draft-tag')).toHaveText('Dimanche 10 · 18h');
  expect(store.drafts.find(draft => draft.publishAt).publishAt).toBe(Date.parse('2030-11-10T17:00:00Z'));

  // Completed, then everything goes online now.
  await cards.first().locator('[data-plan-edit]').click();
  await form.locator('[name="roundCircuit"]').selectOption('monza');
  await form.locator('[type="submit"]').click();
  await expect(cards.first().locator('.plan-draft-tag')).toHaveText('Pas publié');
  await page.locator('[data-plan-publish]').click();
  await publish.locator('label:has([value="now"])').click();
  await publish.locator('[type="submit"]').click();
  await expect(page.locator('.creation-success')).toHaveText('2 events en ligne.');
  await expect(cards).toHaveCount(0);
  expect(store.published).toHaveLength(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  expect(store.errors).toEqual([]);
});
test('a championship is offered only on the days it races, and a prepared event can be taken out', async ({page}) => {
  // Thursdays at 18:00 UTC only.
  const golden = {name:'Golden Hour', requirement:'Gold', categories:['GT3'], opensMinutes:840, scheduleRules:[{days:[4], times:[{h:18, min:0}]}], rounds:[{weekNumber:2, weekStart:'2030-11-05', circuit:'monza'}]};
  const store = await openPlanning(page, {weekly:{weeks:[], season:{soloChampionships:[golden]}}});
  await add(page, '2030-11-07', '[data-plan-kind="lmu-solo"]');
  await expect(page.locator('[value^="championship"]')).toHaveCount(1);
  await expect(page.locator('form[data-kind="plan-solo"]')).toContainText('Golden Hour');
  await page.locator('[data-action="close-form"]').click();
  await add(page, '2030-11-06', '[data-plan-kind="lmu-solo"]');
  await expect(page.locator('form[data-kind="plan-solo"] [name="streamStart"]')).toHaveCount(1);
  await expect(page.locator('[value^="championship"]')).toHaveCount(0);
  // Nothing chosen: said under the title.
  await page.locator('form[data-kind="plan-solo"] [type="submit"]').click();
  await expect(page.locator('[data-plan-error]')).toHaveText('Choisis un Daily ou un championnat.');
  await page.locator('[data-action="close-form"]').click();
  await add(page, '2030-11-08', '[data-plan-kind="stream"]');
  await page.locator('[name="eventName"]').fill('Téléthon');
  await page.locator('form.plan-event [type="submit"]').click();
  await expect(page.locator('.plan-draft')).toContainText('Téléthon');
  await page.locator('[data-plan-edit]').click();
  await page.locator('[data-plan-remove]').click();
  await expect(page.locator('.plan-draft')).toHaveCount(0);
  expect(store.errors).toEqual([]);
});
test('pilots have neither the tab nor the page', async ({page}) => {
  await openPlanning(page, {session:{permissions:['access','endurance','solo_open']}});
  await expect(page.locator('#app .page-head')).toBeVisible();
  await expect(page.locator('.nav-planning-button')).toHaveCount(0);
  await expect(page.locator('.plan-page')).toHaveCount(0);
});
