import {test, expect} from '@playwright/test';

for (const manager of [true, false]) {
  test(
    'mobile calendar view, period and filters stay in the same order ' + (manager ? 'with creation' : 'without creation'),
    async ({page}) => {
      await page.clock.setFixedTime(Date.parse('2030-11-06T09:00:00Z'));
      await page.route('**/api/**', route => {
        const path = new URL(route.request().url()).pathname;
        let data: any = {ok: true};
        if (path === '/api/session')
          data = {
            access: 'member',
            user: {id: '1', name: 'Pilote test', communityIntroSeen: true},
            permissions: ['access', 'endurance', ...(manager ? ['create_race'] : [])],
            community: {id: 'test', name: 'Test', slug: 'test', appearance: {}},
            crewRequests: [],
            soloRaces: true,
            eventTdz: true,
            eventTypes: ['OPEN', 'SAFE']
          };
        else if (['/api/races', '/api/events'].includes(path)) data = {events: []};
        else if (path === '/api/participants') data = {participants: []};
        else if (path.includes('notifications')) data = {notifications: [], unread: 0};
        return route.fulfill({json: data});
      });
      await page.setViewportSize({width: 390, height: 844});
      await page.goto('/lmu/#accueil');
      const head = page.locator('#app .page-head');
      const switcher = head.locator('.cal-view');
      await expect(switcher).toBeVisible();
      for (const width of [320, 390, 430, 760]) {
        await page.setViewportSize({width, height: 844});
        let firstY;
        for (const mode of ['week', 'month', 'list']) {
          const selected = switcher.locator('[data-view="' + mode + '"]');
          await selected.click();
          await expect(selected).toHaveAttribute('aria-pressed', 'true');
          await expect
            .poll(async () =>
              page.evaluate(() => {
                const head = document.querySelector('#app .page-head');
                const rect = el => {
                  const r = el?.getBoundingClientRect();
                  return r ? {top: r.top, bottom: r.bottom, left: r.left, right: r.right} : null;
                };
                const view = rect(head?.querySelector('.cal-view'));
                const period = rect(head?.querySelector('.week-nav,.cal-tabs'));
                const filters = rect(document.querySelector('#app .week-filters'));
                return Boolean(
                  view &&
                  period &&
                  filters &&
                  Math.abs((view.top + view.bottom) / 2 - (period.top + period.bottom) / 2) < 3 &&
                  view.right <= period.left + 1 &&
                  Math.max(view.bottom, period.bottom) <= filters.top + 1 &&
                  period.right <= innerWidth + 1
                );
              })
            )
            .toBe(true);
          const y = await switcher.evaluate(
            (el: any) => el.getBoundingClientRect().top - el.closest('.page-head').getBoundingClientRect().top
          );
          if (firstY === undefined) firstY = y;
          else expect(Math.abs(y - firstY)).toBeLessThan(10);
        }
      }
    }
  );
}
