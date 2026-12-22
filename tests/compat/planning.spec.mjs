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
  const golden = {name:'Golden Hour', durationMinutes:50, requirement:'Gold', categories:['GT3'], opensMinutes:840, scheduleRules:[{days:[4], times:[{h:18, min:0}]}], rounds:[{weekNumber:2, weekStart:'2030-11-05', circuit:'monza'}]};
  const store = await openPlanning(page, {weekly:{weeks:[], season:{soloChampionships:[golden]}}});
  await add(page, '2030-11-07', '[data-plan-kind="lmu-solo"]');
  await expect(page.locator('[value^="championship"]')).toHaveCount(1);
  await expect(page.locator('form[data-kind="plan-solo"]')).toContainText('Golden Hour');
  // Its only start that day is taken: the stream follows it.
  const solo = page.locator('form[data-kind="plan-solo"]');
  await solo.locator('label:has([value^="championship"])').click();
  await expect(solo.locator('[name="soloStart"]')).toBeChecked();
  await expect(solo.locator('[name="streamStart"]')).toHaveValue('18:30');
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
test('a championship asks which start; the card is red as every LMU race and says the SR', async ({page}) => {
  const golden = {name:'Golden Hour', durationMinutes:50, requirement:'Gold', categories:['GT3'], opensMinutes:840, scheduleRules:[{days:[4], times:[{h:16, min:0},{h:19, min:0}]}], rounds:[{weekNumber:2, weekStart:'2030-11-05', circuit:'monza'}]};
  const store = await openPlanning(page, {weekly:{weeks:[], season:{soloChampionships:[golden]}}});
  await add(page, '2030-11-07', '[data-plan-kind="lmu-solo"]');
  const solo = page.locator('form[data-kind="plan-solo"]');
  await solo.locator('label:has([value^="championship"])').click();
  await expect(solo.locator('[name="soloStart"]')).toHaveCount(2);
  await solo.locator('[type="submit"]').click();
  await expect(solo.locator('[data-plan-error]')).toHaveText('Choisis ton départ.');
  await solo.locator('label:has([value="20:00"])').click();
  await expect(solo.locator('[data-plan-error]')).toBeHidden();
  await expect(solo.locator('[data-plan-preview]')).toContainText('20h');
  await solo.locator('[type="submit"]').click();
  const card = page.locator('.plan-draft .solo-card.is-joined');
  await expect(card.locator('.solo-card-sr')).toHaveText('SR Or');
  expect(store.saved.event).toMatchObject({details:{isRace:true, raceTime:'20:00', streamTime:'19:30', streamEnd:'21:00', join:{kind:'championship'}}, departures:[{time:'19:30'}]});
  const [border, lmu] = await card.evaluate(node => { const probe = document.createElement('i'); probe.style.color = 'var(--em-kind-lmu)'; node.append(probe); const colors = [getComputedStyle(node).borderLeftColor, getComputedStyle(probe).color]; probe.remove(); return colors; });
  expect(border).toBe(lmu);
  // Changed later: the start is still there.
  await page.locator('[data-plan-edit]').click();
  await expect(solo.locator('[name="soloStart"][value="20:00"]')).toBeChecked();
  expect(store.errors).toEqual([]);
});
test('an endurance of the day is offered to stream, and opens the entry with the stream ticked', async ({page}) => {
  const id = '11111111-1111-4111-8111-111111111111', start = '22222222-2222-4222-8222-222222222222';
  const race = {id, name:'6h de Spa', format:'endurance', eventType:'special', official:true, circuit:'spa', durationHours:6, durationMinutes:360, categories:['GT3'], version:1, rounds:[], details:{}, departures:[{id:start, date:'2030-11-09', time:'15:00', startsAt:Date.parse('2030-11-09T14:00:00Z'), availability:[], crews:[]}]};
  const store = await openPlanning(page, {events:[race]});
  // Another day: only a new one can be created.
  await add(page, '2030-11-08', '[data-plan-kind="endurance"]');
  await expect(page.locator('[data-plan-stream]')).toHaveCount(0);
  await page.locator('[data-action="close-form"]').click();
  await page.locator('[data-plan-new="2030-11-09"]').click();
  await expect(page.locator('[data-plan-kind="endurance"]')).toContainText('Streamer 6h de Spa');
  await page.locator('[data-plan-kind="endurance"]').click();
  await expect(page.locator('[data-plan-stream]')).toContainText('départ 15h');
  await expect(page.locator('.plan-sheet [data-plan-kind]')).toHaveCount(2);
  await page.locator('[data-plan-stream]').click();
  await expect(page.locator('.fold-registration:not([hidden])')).toBeVisible();
  await expect(page.locator('[name="registrationStream"]')).toBeChecked();
  await expect(page.locator('[name="registrationStreamStart"]')).toHaveValue('15:00');
  expect(store.errors).toEqual([]);
});
test('the endurance and AC Rally forms show their card as they are filled', async ({page}) => {
  const store = await openPlanning(page), card = page.locator('[data-plan-preview] .week-block');
  await add(page, '2030-11-09', '[data-plan-kind="endurance"]');
  await page.locator('[data-plan-kind="lmu"]').click();
  await page.locator('[name="eventName"]').fill('6h de Monza');
  await page.locator('[name="eventCircuit"]').selectOption('monza');
  await expect(card).toContainText('6h de Monza');
  await expect(card.locator('.week-block-circuit')).toContainText('Monza');
  await page.locator('[data-action="event-step"][data-step="next"]').click();
  await page.locator('label:has([name="eventCategory"][value="GT3"])').click();
  await expect(card.locator('.calendar-card-categories')).toHaveAttribute('title', 'GT3');
  await page.locator('[data-action="close-form"]').click();
  await add(page, '2030-11-09', '[data-type="OPEN"]');
  await page.locator('label:has([value="acrally"])').click();
  await expect(page.locator('[data-kind="rally-event"]')).toBeVisible();
  await page.locator('[name="eventName"]').fill('Soirée Monte-Carlo');
  await page.locator('[name="timeHour"]').selectOption('20');
  await expect(card).toContainText('Soirée Monte-Carlo');
  await expect(card).toContainText('20h');
  expect(store.errors).toEqual([]);
});
test('a Gridfest asks for its streamers; a stream starts like one\'s own only; the page follows the others', async ({page}) => {
  const store = await openPlanning(page, {session:{eventTypes:['OPEN','Gridfest'], grindfest:true}});
  await add(page, '2030-11-07', '[data-type="Gridfest"]');
  const form = page.locator('form.plan-event');
  await form.locator('[data-plan-fold="more"] summary').click();
  await expect(form.locator('[name="streamerName"]')).toHaveCount(2);
  await expect(form.locator('[name="streamerName"]').first()).toBeEditable();
  await form.locator('[data-plan-fold="more"] summary').click();
  await form.locator('[type="submit"]').click();
  await expect(form.locator('[data-plan-error]')).toHaveText('À corriger : Streamer.');
  for (const [index, name] of ['Max', 'Leo'].entries()) await form.locator('[name="streamerName"]').nth(index).fill(name);
  await form.locator('[type="submit"]').click();
  await expect(page.locator('.plan-draft')).toHaveCount(1);
  expect(store.saved.event.details.streamers.map(streamer => streamer.name)).toEqual(['Max', 'Leo']);

  // Another admin's stream shows by itself, and is not the model of the next one.
  const other = {name:'Stream de Leo', format:'solo', sim:'stream', categories:[], rounds:[{circuit:'Discussion', durationMinutes:120}], details:{type:'', streamTime:'20:00', streamEnd:'22:00', streamerName:'Leo'}, departures:[{id:'leo', date:'2030-11-08', time:'20:00', startsAt:Date.parse('2030-11-08T19:00:00Z')}]};
  store.drafts.push({id:'draft-leo', version:1, publishAt:null, official:false, mine:false, missing:'', event:other});
  expect(await page.evaluate(async () => (await import('/front/app/auto-refresh.mjs')).pilotIsBusy())).toBe(false);
  await page.evaluate(async () => (await import('/front/app/refresh.mjs')).refresh({background:true}));
  await expect(page.locator('.plan-draft')).toHaveCount(2);
  await add(page, '2030-11-09', '[data-plan-kind="stream"]');
  await expect(page.locator('form.plan-event [name="eventName"]')).not.toHaveValue('Stream de Leo');
  expect(await page.evaluate(async () => (await import('/front/app/auto-refresh.mjs')).pilotIsBusy())).toBe(true);
  expect(store.errors).toEqual([]);
});
test('pilots have neither the tab nor the page', async ({page}) => {
  await openPlanning(page, {session:{permissions:['access','endurance','solo_open']}});
  await expect(page.locator('#app .page-head')).toBeVisible();
  await expect(page.locator('.nav-planning-button')).toHaveCount(0);
  await expect(page.locator('.plan-page')).toHaveCount(0);
});
