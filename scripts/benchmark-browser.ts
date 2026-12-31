// Local, repeatable browser benchmark; never contacts an EM environment or real D1.
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import {readFile, stat} from 'node:fs/promises';
import {resolve, extname, sep} from 'node:path';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium, devices, type Browser} from '@playwright/test';

const [main, dev] = process.argv.slice(2);
if (!main || !dev) throw Error('Usage: node scripts/benchmark-browser.ts <main/public> <dev/public>');
// The pilot's box: « .my-races » since 2026-12-23, « .home-next-box » on the older version it is compared with.
const BOX = '.my-races, .home-next-box';
const NOW = Date.parse('2030-11-06T09:00:00Z'),
  H = 3600000,
  START = Date.parse('2030-11-09T14:00:00Z');
const SESSION = {
  user: {id: '111111111111111111', name: 'Pilote test', communityIntroSeen: true},
  access: 'member',
  discordReady: true,
  permissions: ['access', 'endurance', 'crews', 'manage_registrations', 'manage_races'],
  community: {id: 'test', slug: 'test', name: 'Test', appearance: {}},
  communities: [],
  crewRequests: [],
  timeAttackPreview: true,
  timeAttackLive: true
};
const categories = ['Hypercar', 'GT3', 'LMP3', 'GTE'];
const events = Array.from({length: 12}, (_, i) => {
  const id = 'aaaaaaaa-aaaa-4aaa-8aaa-' + String(i + 1).padStart(12, '0'),
    startsAt = START + i * H * 24;
  const availability = Array.from({length: 24}, (_, j) => ({
    id: id + '-r' + j,
    name: 'Pilote ' + j,
    category: categories[j % 4],
    status: 'whole',
    cars: [],
    carAny: true,
    participantId: 'p' + j,
    version: 1,
    canEdit: true,
    mine: j === 0
  }));
  return {
    id,
    name: i === 0 ? '6h de Spa' : 'Endurance ' + i,
    sim: 'lmu',
    format: 'endurance',
    eventType: 'private',
    createdByMe: true,
    categories,
    circuit: 'spa',
    durationMinutes: 360,
    durationHours: 6,
    version: 1,
    departures: [
      {
        id: id + '-d',
        date: new Date(startsAt).toISOString().slice(0, 10),
        time: '15:00',
        startsAt,
        endsAt: startsAt + 6 * H,
        availability,
        crews: []
      }
    ]
  };
});
const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json'
};
async function fixtureServer(directory: string) {
  const root = resolve(directory),
    hits: any[] = [];
  let changed = false;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://localhost'),
      path = url.pathname;
    const send = (status: number, body: unknown, headers = {}) => {
      const bytes = Buffer.isBuffer(body) ? body : Buffer.from(body as string);
      hits.push({path, status, bytes: status === 304 ? 0 : bytes.length});
      res.writeHead(status, headers);
      res.end(req.method === 'HEAD' ? undefined : bytes);
    };
    if (path.startsWith('/api/')) {
      // Fixed service latency; no external traffic and no writes to real databases.
      await delay(80);
      let data: unknown = {ok: true};
      if (path === '/api/session') data = SESSION;
      else if (['/api/races', '/api/events'].includes(path)) {
        const tag =
          '"benchmark-events-' +
          (url.searchParams.get('game') || 'all') +
          '-' +
          (url.searchParams.get('scope') || 'all') +
          '-' +
          Number(changed) +
          '"';
        if (req.headers['if-none-match'] === tag) return send(304, '', {ETag: tag, 'Cache-Control': 'no-store'});
        data = {
          events:
            url.searchParams.get('game') === 'iracing' || url.searchParams.get('scope') === 'archived'
              ? []
              : changed
                ? events.map((event, i) => (i === 0 ? {...event, name: event.name + ' — mise à jour', version: 2} : event))
                : events
        };
        return send(200, JSON.stringify(data), {'Content-Type': 'application/json', ETag: tag, 'Cache-Control': 'no-store'});
      } else if (path === '/api/participants') data = {participants: []};
      else if (path === '/api/time-attack') data = {challenges: [], archives: [], upcoming: []};
      else if (path.includes('notifications')) data = {notifications: [], unread: 0};
      else if (path === '/api/crew-requests') data = {requests: []};
      return send(200, JSON.stringify(data), {'Content-Type': 'application/json', 'Cache-Control': 'no-store'});
    }
    if (path === '/telemetry/client-error') return send(204, '');
    try {
      // Signed-in calendars use / after the router normalizes /lmu/#accueil. Serve the game shell there, as the Worker does.
      let file = resolve(root, '.' + (path === '/' ? '/lmu/' : decodeURIComponent(path)));
      if (file !== root && !file.startsWith(root + sep)) return send(403, '');
      if ((await stat(file)).isDirectory()) file = resolve(file, 'index.html');
      const body = await readFile(file),
        tag = '"' + createHash('sha256').update(body).digest('hex') + '"';
      // Model the production asset policy, not the private dev gate. Uncompressed body bytes.
      const cache = /^\/assets\/(?:css|js)\//.test(path)
        ? 'public, max-age=2592000, immutable'
        : path.startsWith('/images/endurance/')
          ? 'public, max-age=2592000'
          : extname(file) === '.html'
            ? 'no-store'
            : 'public, max-age=0, must-revalidate';
      const headers = {'Content-Type': mime[extname(file)] || 'application/octet-stream', 'Cache-Control': cache, ETag: tag};
      return req.headers['if-none-match'] === tag ? send(304, '', headers) : send(200, body, headers);
    } catch {
      return send(404, 'Not found');
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const origin = new URL('http://localhost');
  origin.port = String((server.address() as AddressInfo).port);
  return {
    url: origin.origin,
    hits,
    setChanged: (value: any) => {
      changed = value;
    },
    close: () => new Promise(resolve => server.close(resolve))
  };
}

const summarize = (hits: any[]) => ({
  httpRequests: hits.length,
  apiRequests: hits.filter((h: any) => h.path.startsWith('/api/')).length,
  sessionRequests: hits.filter((h: any) => h.path === '/api/session').length,
  bodyBytes: hits.reduce((n: number, h: any) => n + h.bytes, 0),
  cssBytes: hits.filter((h: any) => h.path.endsWith('.css')).reduce((n: number, h: any) => n + h.bytes, 0),
  jsBytes: hits.filter((h: any) => /\.(?:mjs|js)$/.test(h.path)).reduce((n: number, h: any) => n + h.bytes, 0),
  imageBytes: hits.filter((h: any) => h.path.startsWith('/images/')).reduce((n: number, h: any) => n + h.bytes, 0),
  missing: hits.filter((h: any) => h.status === 404).map((h: any) => h.path)
});
async function sample(browser: Browser, server: any, profile: any) {
  server.setChanged(false);
  const context = await browser.newContext({...profile, locale: 'fr-FR', timezoneId: 'Europe/Paris', serviceWorkers: 'block'});
  try {
    const page = await context.newPage(),
      errors: any[] = [];
    page.on('pageerror', (e: Error) => errors.push(String(e)));
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setBlockedURLs', {urls: ['https://*']});
    await page.addInitScript(() => {
      document.cookie = 'em_sim=lmu; Path=/';
      const metrics = ((window as any).__emPerf = {lcp: 0, cls: 0, longTaskMs: 0});
      for (const type of ['largest-contentful-paint', 'layout-shift', 'longtask']) {
        if (!PerformanceObserver.supportedEntryTypes.includes(type)) continue;
        new PerformanceObserver(list => {
          for (const e of list.getEntries() as any[]) {
            if (type === 'largest-contentful-paint') metrics.lcp = e.startTime;
            if (type === 'layout-shift' && !e.hadRecentInput) metrics.cls += e.value;
            if (type === 'longtask') metrics.longTaskMs += e.duration;
          }
        }).observe({type, buffered: true});
      }
    });
    await page.clock.setFixedTime(NOW);
    async function load(warm: boolean) {
      server.hits.length = 0;
      if (warm) await page.reload({waitUntil: 'domcontentloaded'});
      else await page.goto(server.url + '/lmu/#accueil', {waitUntil: 'domcontentloaded'});
      await page.locator(BOX).filter({hasText: '6h de Spa'}).waitFor({state: 'visible', timeout: 20000});
      await page.locator('.account-trigger').waitFor({state: 'visible', timeout: 10000});
      const readyMs = await page.evaluate(() => performance.now());
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      });
      await page.waitForTimeout(500);
      const metrics = await page.evaluate(() => ({...(window as any).__emPerf}));
      if (errors.length) throw Error(errors.join('\n'));
      return {readyMs, ...metrics, ...summarize(server.hits)};
    }
    const cold = await load(false),
      warm = await load(true);
    async function measureRefresh() {
      server.hits.length = 0;
      const refresh = await page.evaluate(async () => {
        const app = document.querySelector('#app'),
          nav = document.querySelector('#navigation'),
          first = app.firstElementChild,
          navFirst = nav.firstElementChild;
        const days = [...app.querySelectorAll('.week-day')],
          side = app.querySelector('.my-races, .home-next-box');
        const counts: Record<string, number> = {app: 0, nav: 0, added: 0, removed: 0};
        const observe = (node: any, key: string) => {
          const observer = new MutationObserver(records => {
            for (const record of records) {
              counts[key]++;
              counts.added += record.addedNodes.length;
              counts.removed += record.removedNodes.length;
            }
          });
          observer.observe(node, {subtree: true, childList: true});
          return observer;
        };
        const a = observe(app, 'app'),
          b = observe(nav, 'nav');
        const {refresh} = await import('/front/app/refresh.mjs' as string);
        const start = performance.now();
        await refresh({background: true});
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        a.disconnect();
        b.disconnect();
        return {
          durationMs: performance.now() - start,
          firstNodePreserved: first === app.firstElementChild,
          navPreserved: navFirst === nav.firstElementChild,
          daysTotal: days.length,
          daysPreserved: days.filter(day => app.contains(day)).length,
          nextBoxPreserved: side === app.querySelector('.my-races, .home-next-box'),
          ...counts
        };
      });
      if (errors.length) throw Error(errors.join('\n'));
      return {...refresh, ...summarize(server.hits)};
    }
    const refresh = await measureRefresh();
    server.setChanged(true);
    const changedRefresh = await measureRefresh();
    await page.locator(BOX).filter({hasText: '6h de Spa — mise à jour'}).waitFor({state: 'visible', timeout: 10000});
    return {cold, warm, refresh, changedRefresh};
  } finally {
    await context.close();
  }
}
const servers: Record<string, Awaited<ReturnType<typeof fixtureServer>>> = {main: await fixtureServer(main), dev: await fixtureServer(dev)};
const browser = await chromium.launch();
const result = {
  method:
    'Local production-like static serving; fixed 80ms API delay; 12 identical synthetic races; uncompressed HTTP body bytes; external HTTPS blocked; warm reload; LCP and cumulative non-input layout shifts during initial observation (not field INP/CLS).',
  samples: [] as unknown[]
};
try {
  for (const [name, profile] of [
    ['desktop', {...devices['Desktop Chrome'], viewport: {width: 1366, height: 900}}],
    ['mobile', devices['Pixel 7']]
  ]) {
    for (let i = 0; i < 3; i++)
      for (const version of i % 2 === 0 ? ['main', 'dev'] : ['dev', 'main']) {
        const data = await sample(browser, servers[version], profile);
        result.samples.push({profile: name, version, iteration: i + 1, ...data});
        console.error(name, version, i + 1, JSON.stringify(data));
      }
  }
  console.log(JSON.stringify(result, null, 2));
} finally {
  await browser.close();
  await Promise.all(Object.values(servers).map(s => s.close()));
}
