import {test, expect} from '@playwright/test';
import {parisMonth} from '../../shared/season.ts';

test('manager can add, edit and clear the optional world record without changing standings', async ({page}) => {
  const month = parisMonth();
  let challenge: any = {
    month,
    sim: 'ams2',
    car: 'Ultima',
    circuit: 'Cadwell Park',
    layout: 'Full',
    dlc: false,
    description: '',
    photos: [],
    version: 1,
    sportVersion: 1,
    worldRecordMs: null,
    entries: [{id: 'self', name: 'Pilote test', ms: 81000}]
  };
  const writes = [];
  await page.addInitScript(() => localStorage.setItem('endurance_manager_locale', 'fr'));
  await page.route('**/api/**', route => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    let data: any = {ok: true};
    if (path === '/api/session')
      data = {
        user: {id: '111111111111111111', name: 'Pilote test', communityIntroSeen: true},
        access: 'member',
        permissions: ['access', 'time_attack'],
        soloRaces: true,
        eventTdz: true,
        timeAttackPreview: true,
        timeAttackLive: true,
        community: {id: 'tdz', slug: 'tdz', name: 'TDZ'}
      };
    else if (['/api/events', '/api/races'].includes(path)) data = {events: []};
    else if (path === '/api/participants') data = {participants: []};
    else if (path.includes('notifications')) data = {notifications: [], unread: 0};
    else if (path.startsWith('/api/time-attack')) {
      if (req.method() === 'PUT') {
        const input = req.postDataJSON();
        writes.push(input);
        challenge = {
          ...challenge,
          worldRecordMs: input.worldRecordMs,
          worldRecordTdzDriver: input.worldRecordTdzDriver,
          version: challenge.version + 1
        };
      }
      data = {month, challenges: [challenge], archives: [], upcoming: []};
    }
    return route.fulfill({json: data});
  });
  await page.goto('/lmu/#time-attack');
  await expect(page.locator('.ta-wr-line')).toHaveCount(0);
  await expect(page.locator('.ta-own')).toContainText('1:21.000');
  for (const [raw, ms, driver] of [
    ['120500', 80500, 'Pilote TDZ test'],
    ['119900', 79900, ''],
    ['', null, 'Nom à effacer']
  ]) {
    await page.getByRole('button', {name: 'Gestion', exact: true}).click();
    await page.getByRole('button', {name: 'Modifier', exact: true}).click();
    const wizard = page.locator('.ta-wizard');
    await wizard.getByRole('button', {name: 'Continuer'}).click();
    await expect(wizard.locator('[name=car]')).toHaveAttribute('readonly', '');
    await wizard.getByRole('button', {name: 'Continuer'}).click();
    const field = wizard.locator('[name=worldRecord]');
    await expect(field).toBeEditable();
    await field.fill(raw as any);
    await wizard.locator('[name=worldRecordTdzDriver]').fill(driver as any);
    if (raw) await expect(field).toHaveValue(raw === '120500' ? '1:20.500' : '1:19.900');
    await wizard.getByRole('button', {name: 'Continuer'}).click();
    if (raw) await expect(wizard.locator('[data-ta-recap]')).toContainText('World Record');
    await wizard.getByRole('button', {name: 'Enregistrer les modifications'}).click();
    await expect(wizard).toHaveCount(0);
    // Existing edit flow may keep the management tab open; return to the current challenge.
    const current = page.locator('[data-ta-live-view="current"]');
    if ((await current.getAttribute('aria-pressed')) !== 'true') await current.click();
    if (ms === null) await expect(page.locator('.ta-wr-line')).toHaveCount(0);
    else await expect(page.locator('.ta-wr-line')).toContainText(ms === 80500 ? '1:20.500' : '1:19.900');
    await expect(page.locator('.ta-own')).toContainText('1:21.000');
    await expect(page.locator('.ta-row')).toHaveCount(1);
    expect(writes.at(-1).worldRecordMs).toBe(ms);
    expect(writes.at(-1).worldRecordTdzDriver).toBe(ms === null ? '' : driver);
    if (ms !== null && driver) await expect(page.locator('.ta-wr-driver')).toHaveText(driver + ' · Tondeuz');
    else await expect(page.locator('.ta-wr-driver')).toHaveCount(0);
  }
});
