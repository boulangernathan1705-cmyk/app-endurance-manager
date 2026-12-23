import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import workerWithMigrations from '../server/worker-with-migrations.ts';

const read = path => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const page = () => new Response('<html><body><main>ok</main></body></html>', {headers: {'Content-Type': 'text/html; charset=utf-8'}});

test('only the dev configuration marks the site as a test version', () => {
  const dev = read('wrangler.jsonc');
  assert.equal(dev.vars.SITE_ENV, 'development');
  // Pages go through the worker on dev, which then needs the static files binding (static files are served directly).
  assert.ok(dev.assets.run_worker_first.includes('/*'));
  assert.ok(
    dev.assets.run_worker_first.every(route => route === '/*' || /^!\/(?:front|shared|images)\/\*$|^!\/[\w-]+\.(?:js|css)$/.test(route))
  );
  assert.equal(dev.assets.binding, 'ASSETS');
  assert.equal(read('wrangler.prod.jsonc').vars.SITE_ENV, undefined);
});

// Same edge prefilter on dev and prod (same thresholds), but never the same counters: both Workers share one account.
test('dev and prod declare the same abuse prefilter with their own namespace', () => {
  const jsonc = path => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
  const [dev, prod] = ['wrangler.dev.jsonc', 'wrangler.prod.jsonc'].map(path =>
    jsonc(path).ratelimits.find(item => item.name === 'ABUSE_PREFILTER')
  );
  assert.deepEqual(prod.simple, dev.simple);
  assert.notEqual(prod.namespace_id, dev.namespace_id);
});

test('dev pages are kept out of search engines; production pages are untouched', async () => {
  const assets = {fetch: async () => page()};
  const dev = await workerWithMigrations.fetch(
    new Request('https://dev.example/lmu/'),
    {ASSETS: assets as any, SITE_ENV: 'development'} as any,
    {} as any
  );
  assert.equal(dev.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  const robots = await workerWithMigrations.fetch(
    new Request('https://dev.example/robots.txt'),
    {ASSETS: assets as any, SITE_ENV: 'development'} as any,
    {} as any
  );
  assert.match(await robots.text(), /Disallow: \//);
  const prod = await workerWithMigrations.fetch(new Request('https://prod.example/lmu/'), {ASSETS: assets as any} as any, {} as any);
  assert.equal(prod.headers.get('X-Robots-Tag'), null);
  assert.doesNotMatch(await prod.text(), /dev-site-banner/);
});

test('a development site used for real by a team (TEST_BANNER=off) has no banner but stays out of search engines', async () => {
  const assets = {fetch: async () => page()};
  const env: any = {ASSETS: assets, SITE_ENV: 'development', TEST_BANNER: 'off'};
  (globalThis as any).HTMLRewriter ??= class {
    on(selector: string) {
      assert.notEqual(selector, 'body', 'the banner must not be added');
      return this;
    }
    transform(response: Response) {
      return response;
    }
  };
  try {
    const response = await workerWithMigrations.fetch(new Request('https://commu-dev.example/lmu/'), env, {} as any);
    assert.equal(response.headers.get('X-Robots-Tag'), 'noindex, nofollow');
    assert.doesNotMatch(await response.text(), /dev-site-banner/);
  } finally {
    delete (globalThis as any).HTMLRewriter;
  }
  const dev = JSON.parse(readFileSync(new URL('../wrangler.dev.jsonc', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
  assert.equal(dev.vars.TEST_BANNER, 'off');
});

test('an unknown page shows a "page introuvable" page, not a blank one', async () => {
  const assets = {fetch: async () => new Response(null, {status: 404})};
  const html = await workerWithMigrations.fetch(
    new Request('https://site.example/page-inexistante', {headers: {Accept: 'text/html'}}),
    {ASSETS: assets as any} as any,
    {} as any
  );
  assert.equal(html.status, 404);
  assert.match(await html.text(), /Page introuvable/);
  // A missing image or script keeps its plain 404.
  const image = await workerWithMigrations.fetch(
    new Request('https://site.example/images/absente.png', {headers: {Accept: 'image/*'}}),
    {ASSETS: assets as any} as any,
    {} as any
  );
  assert.equal(image.status, 404);
  assert.equal(await image.text(), '');
});

test('the dev site takes the production session cookies off every request', async () => {
  const {withoutProductionCookies} = await import('../server/dev-environment.ts');
  const request = new Request('https://dev.endurance-manager.app/api/session', {
    headers: {Cookie: '__Secure-em_session=prod; em_sim=lmu; __Secure-em_dev_session=dev; __Secure-em_oauth=x'}
  });
  assert.equal(withoutProductionCookies(request).headers.get('Cookie'), 'em_sim=lmu; __Secure-em_dev_session=dev');
  assert.equal(
    withoutProductionCookies(new Request('https://x.example/', {headers: {Cookie: '__Secure-em_session=prod'}})).headers.get('Cookie'),
    null
  );
  const untouched = new Request('https://x.example/', {headers: {Cookie: 'em_sim=lmu'}});
  assert.equal(withoutProductionCookies(untouched), untouched);
  // The local site's own cookie (no Domain, never sent elsewhere) stays.
  const local = new Request('http://localhost:8787/', {headers: {Cookie: '__Host-em_session=local'}});
  assert.equal(withoutProductionCookies(local), local);
});

// The production and local environments are not affected by the private DEV gate.
test('private DEV accepts only its two configured identities, independent of Discord roles', async () => {
  const {privateDevelopment, devAccountAllowed, administrators} = await import('../server/core.ts');
  const {communityAccess, ALL_PERMISSIONS} = await import('../server/access.ts');
  const a = '111111111111111111',
    b = '222222222222222222',
    outsider = '333333333333333333';
  const env: any = {SITE_ENV: 'development', DEV_PRIVATE: 'on', DEV_ALLOWED_DISCORD_IDS: a + ',' + b, ADMIN_DISCORD_IDS: outsider};
  assert.equal(privateDevelopment(env), true);
  assert.deepEqual(administrators(env), [a, b]);
  for (const id of [a, b]) {
    assert.equal(devAccountAllowed(env, id), true);
    const result = await communityAccess(env, {user: {id} as any}, {} as any);
    assert.equal(result.manager, true);
    assert.deepEqual([...result.permissions], [...ALL_PERMISSIONS]);
  }
  assert.equal((await communityAccess(env, {user: {id: outsider} as any}, {} as any, {open: true})).status, 'forbidden');
  assert.equal((await communityAccess(env, {user: null}, {} as any, {open: true})).status, 'anonymous');
  assert.equal(devAccountAllowed({...env, DEV_ALLOWED_DISCORD_IDS: a} as any, a), false);
  assert.equal(devAccountAllowed({...env, DEV_ALLOWED_DISCORD_IDS: a + ',' + a} as any, a), false);
  assert.equal(devAccountAllowed({...env, DEV_ALLOWED_DISCORD_IDS: a + ',' + b + ',' + outsider} as any, a), false);
  assert.equal(devAccountAllowed({SITE_ENV: 'production', DEV_PRIVATE: 'on'} as any, outsider), true);
});
test('private DEV blocks anonymous HTML, APIs and assets on both hosts before data access', async () => {
  const env: any = {
    SITE_ENV: 'development',
    DEV_PRIVATE: 'on',
    ASSETS: {
      fetch: () => {
        throw Error('must not fetch assets');
      }
    }
  };
  for (const host of ['dev.endurance-manager.app', 'dev2.endurance-manager.app']) {
    for (const path of ['/', '/lmu/', '/api/events', '/images/a.png', '/app.js', '/api/community/banner']) {
      const response = await workerWithMigrations.fetch(
        new Request('https://' + host + path, {headers: {Accept: path === '/' ? 'text/html' : '*/*'}}),
        env,
        {} as any
      );
      assert.equal(response.status, 401, path);
      assert.match(response.headers.get('Cache-Control'), /no-store/);
    }
  }
  const config = JSON.parse(readFileSync(new URL('../wrangler.dev.jsonc', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
  assert.deepEqual(config.assets.run_worker_first, ['/*']);
});

test('private DEV testers have all non-admin permissions on both communities, without Discord membership', async () => {
  const {devAccountAllowed, administrators} = await import('../server/core.ts');
  const {communityAccess, membershipsPermissions, memberPermissions, requirePermission, PERMISSIONS, displayRole} =
    await import('../server/access.ts');
  const a = '111111111111111111',
    b = '222222222222222222',
    tester = '333333333333333333',
    outsider = '444444444444444444';
  const rows = [
    {id: 'dev', slug: 'test', name: 'Dev'},
    {id: 'dev2', slug: 'dev2', name: 'Dev 2'}
  ];
  const env: any = {
    SITE_ENV: 'development',
    DEV_PRIVATE: 'on',
    DEV_ALLOWED_DISCORD_IDS: a + ',' + b,
    DEV_TESTER_DISCORD_IDS: tester,
    ADMIN_DISCORD_IDS: tester,
    DB: {
      prepare(sql) {
        assert.match(sql, /SELECT \* FROM communities/);
        return {
          async all() {
            return {results: rows};
          }
        };
      }
    }
  };
  const allowed = PERMISSIONS.filter(p => p !== 'admin');
  assert.deepEqual(administrators(env), [a, b]);
  assert.equal(devAccountAllowed(env, tester), true);
  assert.equal(devAccountAllowed(env, outsider), false);
  for (const community of rows) {
    for (const write of [false, true]) {
      const result = await communityAccess(env, {user: {id: tester} as any}, community as any, {write});
      assert.equal(result.status, 'member');
      assert.equal(result.manager, false);
      assert.equal(displayRole(result), 'pilot');
      assert.deepEqual([...result.permissions], allowed);
      for (const permission of ['admin', 'manage_registrations', 'create_race', 'manage_races']) {
        assert.throws(() => requirePermission({user: {id: tester} as any, permissions: result.permissions}, permission as any), {
          status: 403
        });
      }
    }
    assert.deepEqual([...(await memberPermissions(env, community as any, {user_id: tester, discord_admin: 1}))], allowed);
  }
  const grants = await membershipsPermissions(env, tester);
  assert.deepEqual([...grants.keys()], ['dev', 'dev2']);
  for (const {permissions} of grants.values()) assert.deepEqual([...permissions], allowed);
  assert.equal((await membershipsPermissions(env, outsider)).size, 0);
  assert.equal(devAccountAllowed({...env, DEV_ALLOWED_DISCORD_IDS: a} as any, tester), false);
  assert.equal(devAccountAllowed({...env, DEV_TESTER_DISCORD_IDS: tester + ',invalid'} as any, tester), false);
  assert.equal(devAccountAllowed({...env, DEV_TESTER_DISCORD_IDS: ''} as any, tester), false);
  assert.deepEqual(administrators({SITE_ENV: 'production', ADMIN_DISCORD_IDS: a, DEV_TESTER_DISCORD_IDS: tester} as any), [a]);
});
