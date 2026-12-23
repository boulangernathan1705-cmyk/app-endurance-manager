import {test, expect} from '@playwright/test';

const apiFailures = [];

async function expectApiHealthy(page, path) {
  const response = await page.request.get(path, {headers: {Accept: 'application/json'}});
  expect(response.ok(), `${path} returned ${response.status()}`).toBeTruthy();
  const type = response.headers()['content-type'] || '';
  expect(type).toContain('application/json');
}

async function openAndCheck(page, path) {
  const failures = [];
  const onRequestFailed = request => {
    const url = request.url();
    if (url.includes('/api/')) failures.push(`${request.method()} ${url}: ${request.failure()?.errorText || 'request failed'}`);
  };
  page.on('requestfailed', onRequestFailed);
  const response = await page.goto(path, {waitUntil: 'networkidle'});
  expect(response, `No navigation response for ${path}`).not.toBeNull();
  const navigationStatus = response.status();
  expect(response.ok() || navigationStatus === 304, `${path} returned ${navigationStatus}`).toBeTruthy();
  await expect(page.locator('body')).toBeVisible();
  await expect(page.locator('[data-ux-error-modal]')).toHaveCount(0);
  expect(failures, `API request failures while opening ${path}`).toEqual([]);
  page.off('requestfailed', onRequestFailed);
}

test.beforeEach(async ({page}) => {
  apiFailures.length = 0;
  page.on('requestfailed', request => {
    if (request.url().includes('/api/'))
      apiFailures.push(`${request.method()} ${request.url()}: ${request.failure()?.errorText || 'request failed'}`);
  });
});

test('public API responds', async ({page}) => {
  await expectApiHealthy(page, '/api/session');
  // The races are for the members of the community: a visitor is asked to sign in with Discord.
  const races = await page.request.get('/api/races', {headers: {Accept: 'application/json'}});
  expect(races.status()).toBe(401);
  expect(races.headers()['content-type'] || '').toContain('application/json');
});

test('home loads without network error', async ({page}) => {
  await openAndCheck(page, '/');
  expect(apiFailures).toEqual([]);
});

test('language switch shows the current language, translates event counters and persists', async ({page}) => {
  // The former simulator choice ("/" now opens the « Accueil »).
  await openAndCheck(page, '/?accueil');
  const toggle = page.locator('[data-language-toggle]');
  await expect(toggle).toBeVisible();
  await expect(toggle).toContainText('🇫🇷');
  await expect(toggle).toHaveAttribute('data-current-language', 'fr');
  await expect(toggle).toHaveAttribute('data-language-placement', 'game-space');
  await toggle.click();
  await page.waitForLoadState('networkidle');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByText('Choose your simulator', {exact: true})).toBeVisible();
  await expect(page.locator('[data-language-toggle]')).toContainText('🇬🇧');
  await expect(page.locator('[data-language-toggle]')).toHaveAttribute('data-current-language', 'en');

  await openAndCheck(page, '/iracing/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', {name: 'ENDURANCE', exact: true}).or(page.locator('.community-gate h1'))).toBeVisible();
  await expect(page.locator('[data-language-toggle]')).toContainText('🇬🇧');
  await expect(page.locator('[data-language-toggle]')).toHaveAttribute('data-language-placement', 'game-space');
  const cards = page.locator('.event-card');
  if (await cards.count()) {
    const categoryCopy = (await cards.first().locator('.event-category-badges').allTextContents()).join(' ');
    expect(categoryCopy).not.toMatch(/\binscrit(?:s)?\b/i);
    expect(categoryCopy).not.toMatch(/\bpilote(?:s)?\b/i);
    const cardText = await cards.first().innerText();
    expect(cardText).not.toMatch(/\béquipage(?:s)?\s+engagé(?:s)?\b/i);
  }

  await openAndCheck(page, '/lmu/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', {name: 'ENDURANCE', exact: true}).or(page.locator('.community-gate h1'))).toBeVisible();
  await expect(page.locator('[data-language-toggle]')).toContainText('🇬🇧');
  await expect(page.locator('[data-language-toggle]')).toHaveAttribute('data-language-placement', 'game-space');
  expect(apiFailures).toEqual([]);
});

test('mobile interface stays compact without horizontal overflow across main pages', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  for (const path of ['/', '/lmu/', '/iracing/', '/members.html', '/help.html']) {
    await openAndCheck(page, path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${path} overflows horizontally`).toBeLessThanOrEqual(1);
  }

  await openAndCheck(page, '/lmu/');
  // A visitor sees the welcome screen without the navigation bar; a member sees a compact bar.
  if (!(await page.locator('.community-gate.is-visitor').count())) {
    const shell = await page.locator('.site-nav-shell').boundingBox();
    expect(shell).not.toBeNull();
    expect(shell.height).toBeLessThan(190);
  }
  await expect(page.locator('.page-title').or(page.locator('.community-gate'))).toBeVisible();
});

test('LMU space opens from home', async ({page}) => {
  await openAndCheck(page, '/?accueil');
  const link = page.locator('.game-hub-enter[href="/lmu/"]');
  await expect(link).toBeVisible();
  await Promise.all([page.waitForURL('**/lmu/'), link.click()]);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('[data-ux-error-modal]')).toHaveCount(0);
  expect(apiFailures).toEqual([]);
});

test('iRacing space opens from home', async ({page}) => {
  await openAndCheck(page, '/?accueil');
  const link = page.locator('.game-hub-enter[href="/iracing/"]');
  await expect(link).toBeVisible();
  await Promise.all([page.waitForURL('**/iracing/'), link.click()]);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('[data-ux-error-modal]')).toHaveCount(0);
  expect(apiFailures).toEqual([]);
});
test('the public information menu fits and its destinations can be opened', async ({page}) => {
  const session = {access: 'anonymous', discordReady: true, community: {slug: 'tdz', shortName: 'TDZ', name: 'Tondeuz Agazon'}};
  await page.route(
    url => url.pathname === '/api/session',
    route => route.fulfill({json: session})
  );
  for (const width of [340, 454, 1366]) {
    await page.setViewportSize({width, height: 900});
    await page.goto('/privacy.html');
    for (const selector of ['.nav-game-switcher-lmu', '.nav-game-switcher-iracing', '.account-discord-login']) {
      const control = page.locator(selector);
      await expect(control).toBeInViewport({ratio: 0.99});
    }
    const menu = page.locator('.nav-information');
    await menu.locator('summary').click();
    await expect(menu.getByRole('link', {name: 'Crédits des circuits'})).toBeInViewport({ratio: 0.99});
  }
});

test('the standalone help offers a retry when its module cannot load', async ({page}) => {
  await page.route('**/assets/js/help-*.js', route => route.abort());
  await page.goto('/help.html');
  await expect(page.getByRole('alert')).toHaveText('L’aide n’a pas pu se charger.');
  await page.unroute('**/assets/js/help-*.js');
  await page.getByRole('button', {name: 'Réessayer', exact: true}).click();
  await expect(page.getByRole('heading', {name: /^aide$/i})).toBeVisible();
});

test('weekly multi-start cards show only one schedule at mobile and desktop widths', async ({page}) => {
  await page.goto('/');
  // Use the real bundled stylesheet with a deterministic multi-start card, without a Discord session.
  // Endurances use a single schedule on both sides of the breakpoint.
  await page.evaluate(() => {
    const fixture: any = document.createElement('div');
    fixture.id = 'week-schedule-regression';
    fixture.innerHTML =
      '<button class="week-block is-endurance is-lmu"><span class="week-block-band is-many"><span><b>3h</b><small> → 7h30</small></span><span><b>8h</b><small> → 12h30</small></span></span><span class="week-block-body"><span class="week-block-title"><span class="week-block-name">Endurance</span></span><span class="week-block-plan"><span class="week-plan-row">Départ 1 · 3h → 7h30</span><span class="week-plan-row">Départ 2 · 8h → 12h30</span></span></span></button>';
    document.body.append(fixture);
  });
  const card = page.locator('#week-schedule-regression .week-block');
  for (const width of [320, 390, 760, 761, 1366]) {
    await page.setViewportSize({width, height: 900});
    await expect(card.locator('.week-block-band')).toHaveCSS('display', 'none');
    await expect(card.locator('.week-block-plan')).toHaveCSS('display', 'grid');
    await expect(card.locator('.week-plan-row:visible')).toHaveCount(2);
  }
});

test('unified member navigation has no legacy Endurance or Events tabs on desktop and phone', async ({page}) => {
  const session = {
    user: {id: '111111111111111111', name: 'Pilote test', communityIntroSeen: true},
    access: 'member',
    discordReady: true,
    permissions: ['access', 'endurance', 'crews'],
    combos: true,
    soloRaces: true,
    eventTdz: true,
    timeAttackPreview: true,
    community: {id: 'tdz', slug: 'tdz', name: 'TDZ', appearance: {}},
    communities: []
  };
  await page.addInitScript(() => {
    localStorage.setItem('endurance_manager_locale', 'fr');
    document.cookie = 'em_sim=lmu; Path=/';
  });
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({
      json:
        path === '/api/session'
          ? session
          : ['/api/events', '/api/races'].includes(path)
            ? {events: []}
            : path.includes('notifications')
              ? {notifications: [], unread: 0}
              : {ok: true, participants: [], requests: []}
    });
  });
  for (const path of ['/lmu/#accueil', '/iracing/#accueil', '/simhub.html', '/help.html']) {
    await page.goto(path);
    const nav = page.locator('#navigation');
    await expect(nav.getByText('Calendrier', {exact: true})).toHaveCount(1);
    await expect(nav.locator('.nav-endurance-button,.nav-events-button')).toHaveCount(0);
    await expect(nav.getByText(/^Endurances?$/i)).toHaveCount(0);
    await expect(nav.getByText('Espace pilote', {exact: true})).toHaveCount(1);
    const bar = page.locator('.tab-bar');
    await expect(bar.locator('[data-tab="nav-week-button"]')).toHaveCount(1);
    await expect(bar.locator('[data-tab="nav-endurance-button"],[data-tab="nav-events-button"]')).toHaveCount(0);
    await expect(bar.getByText(/^Endurances?$/i)).toHaveCount(0);
  }
});

test('desktop navigation hover stays on the individual tab at wide resolutions', async ({page}) => {
  const session = {
    user: {id: '111111111111111111', name: 'Pilote test', communityIntroSeen: true},
    access: 'member',
    discordReady: true,
    permissions: ['access', 'endurance', 'crews'],
    combos: true,
    soloRaces: true,
    eventTdz: true,
    timeAttackPreview: true,
    community: {id: 'tdz', slug: 'tdz', name: 'TDZ', appearance: {}},
    communities: []
  };
  await page.addInitScript(() => {
    localStorage.setItem('endurance_manager_locale', 'fr');
    document.cookie = 'em_sim=lmu; Path=/';
  });
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({
      json:
        path === '/api/session'
          ? session
          : ['/api/events', '/api/races'].includes(path)
            ? {events: []}
            : path.includes('notifications')
              ? {notifications: [], unread: 0}
              : {ok: true, participants: [], requests: []}
    });
  });
  for (const width of [1440, 2560, 3440]) {
    await page.setViewportSize({width, height: 900});
    await page.goto('/lmu/#accueil');
    const sections = page.locator('#navigation > .nav-sections');
    const current = sections.locator('.nav-week-button');
    const crew = sections.locator('.nav-crews-button');
    const entries = sections.locator('.nav-time-attack-button');
    await expect(current).toHaveAttribute('aria-current', 'page');
    await expect(crew).toBeVisible();
    // Simulate real mouse events even in touch-emulated projects, where
    // CSS :hover is not necessarily supported. No shared moving box may exist.
    await crew.dispatchEvent('pointerover', {pointerType: 'mouse', bubbles: true});
    await expect(sections.locator('.em-glide')).toHaveCount(0);
    await entries.dispatchEvent('pointerover', {pointerType: 'mouse', bubbles: true});
    await expect(sections.locator('.em-glide')).toHaveCount(0);
    await expect(current).toHaveAttribute('aria-current', 'page');
    if (await page.evaluate(() => matchMedia('(hover:hover) and (pointer:fine)').matches)) {
      // The pointer may still be there from the previous width.
      await page.mouse.move(0, 0);
      const before = await crew.evaluate((el: any) => getComputedStyle(el).backgroundColor);
      await crew.hover();
      await expect.poll(() => crew.evaluate((el: any) => getComputedStyle(el).backgroundColor)).not.toBe(before);
      const other = await entries.evaluate((el: any) => getComputedStyle(el).backgroundColor);
      expect(other).not.toBe(await crew.evaluate((el: any) => getComputedStyle(el).backgroundColor));
    }
  }
});

test('account menu hover never creates a floating highlight at desktop scale', async ({page}) => {
  // Three full page loads at desktop widths: on the emulated iPhone (WebKit) this passes 30 s on a busy runner.
  test.setTimeout(60000);
  const session = {
    user: {id: '111111111111111111', name: 'Pilote test', role: 'admin', communityIntroSeen: true},
    access: 'member',
    discordReady: true,
    permissions: ['access', 'admin', 'crews'],
    combos: true,
    community: {id: 'test', slug: 'test', name: 'Test', appearance: {}},
    communities: []
  };
  await page.addInitScript(() => {
    localStorage.setItem('endurance_manager_locale', 'fr');
    document.cookie = 'em_sim=lmu; Path=/';
  });
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({
      json:
        path === '/api/session'
          ? session
          : ['/api/events', '/api/races'].includes(path)
            ? {events: []}
            : path.includes('notifications')
              ? {notifications: [], unread: 0}
              : {ok: true, participants: [], requests: []}
    });
  });
  for (const width of [1440, 2560, 3440]) {
    await page.setViewportSize({width, height: 900});
    await page.goto('/lmu/#accueil');
    const trigger = page.locator('.account-trigger');
    await expect(trigger).toBeVisible();
    await trigger.click();
    const menu = page.locator('.account-popover');
    await expect(menu).toBeVisible();
    const logout = menu.locator('.account-menu-logout');
    await expect(logout).toBeVisible();
    await logout.dispatchEvent('pointerover', {pointerType: 'mouse', bubbles: true});
    await expect(page.locator('.em-glide')).toHaveCount(0);
    if (await page.evaluate(() => matchMedia('(hover:hover) and (pointer:fine)').matches)) {
      const before = await logout.evaluate((el: any) => getComputedStyle(el).backgroundColor);
      await logout.hover();
      await expect.poll(() => logout.evaluate((el: any) => getComputedStyle(el).backgroundColor)).not.toBe(before);
    }
    await trigger.click();
    await expect(menu).toBeHidden();
    await expect(page.locator('.em-glide:visible')).toHaveCount(0);
    // Exercise the real quick-menu styles in a deterministic left-side
    // fixture, including an old client that still imports the glide module.
    await page.evaluate(async () => {
      const {installGlide} = await import('/front/glide.mjs');
      installGlide();
      const host: any = document.createElement('div');
      host.id = 'left-menu-regression';
      host.className = 'planning-quick-menu-wrap';
      host.style.cssText = 'position:fixed;left:8px;top:200px;width:280px;z-index:2000';
      host.innerHTML =
        '<div class="planning-quick-menu"><button class="planning-quick-item" type="button">Action A</button><button class="planning-quick-item" type="button">Action B</button></div>';
      document.body.append(host);
    });
    const quick = page.locator('#left-menu-regression .planning-quick-menu');
    const item = quick.locator('.planning-quick-item').first();
    await expect(quick).toBeVisible();
    await item.dispatchEvent('pointerover', {pointerType: 'mouse', bubbles: true});
    await expect(quick.locator('.em-glide')).toHaveCount(0);
    if (await page.evaluate(() => matchMedia('(hover:hover) and (pointer:fine)').matches)) {
      const before = await item.evaluate((el: any) => getComputedStyle(el).backgroundColor);
      await item.hover();
      await expect.poll(() => item.evaluate((el: any) => getComputedStyle(el).backgroundColor)).not.toBe(before);
    }
    await quick.evaluate((el: any) => {
      const stale: any = document.createElement('span');
      stale.className = 'em-glide is-on';
      stale.style.cssText = 'width:500px;height:80px;transform:translate(300px,200px)';
      el.append(stale);
    });
    await expect(quick.locator('.em-glide')).toBeHidden();
    await page.locator('#left-menu-regression').evaluate((el: any) => el.remove());
  }
});
