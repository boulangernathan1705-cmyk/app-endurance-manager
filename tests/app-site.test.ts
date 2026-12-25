import test from 'node:test';
import assert from 'node:assert/strict';
import {communitySwitch} from '../front/community-switch.ts';
import {mainNavigation} from '../front/main-navigation.ts';

const FMT = {id: 'f', name: 'FMT', shortName: 'FMT', url: 'https://fmt.site.example/', slug: 'fmt', current: true},
  TDZ = {id: 't', name: 'Tondeuz', shortName: 'TDZ', url: 'https://tdz.site.example/', slug: 'tdz', current: false};

test('a module of any of his communities is in his menu on every address, and opens where it exists', () => {
  const session: any = {
    access: 'member',
    permissions: ['crews'],
    communities: [
      {...FMT, manageCrews: true},
      {...TDZ, manageCrews: true, createRaces: true, timeAttack: true, combos: true}
    ]
  };
  assert.deepEqual(
    mainNavigation(session, 'lmu').map(({label, href, action}) => [label, href, action]),
    [
      ['Calendrier', '/', 'week'],
      ['Time Attack', 'https://tdz.site.example/time-attack', undefined],
      ['Planning', 'https://tdz.site.example/lmu/#planning', undefined],
      // He has it here: this community first.
      ['Équipages', '/lmu/#equipages', 'crews-page'],
      ['Espace pilote', 'https://tdz.site.example/simhub.html', undefined]
    ]
  );
});

test('the choice of the community shows only the communities that have the page, and only when there are several', () => {
  assert.equal(communitySwitch([{...FMT, manageCrews: true}, TDZ], 'manageCrews', '/lmu/#equipages'), '');
  const markup = communitySwitch(
    [
      {...FMT, manageCrews: true},
      {...TDZ, manageCrews: true},
      {...TDZ, shortName: 'SPM'}
    ],
    'manageCrews',
    '/lmu/#equipages'
  );
  assert.match(markup, /aria-current="true"><span translate="no">FMT/);
  assert.match(markup, /href="https:\/\/tdz\.site\.example\/lmu\/#equipages"/);
  assert.doesNotMatch(markup, /SPM/);
});

test('installed app: another community opens on the same address and every request names it', async () => {
  const store = new Map<string, string>(),
    calls: any[] = [],
    moves: string[] = [];
  let onClick: any;
  const url = new URL('https://fmt.site.example/lmu/#planning');
  const location: any = {
    get href() {
      return url.href;
    },
    origin: url.origin,
    pathname: url.pathname,
    search: '',
    assign: (to: string) => moves.push('assign ' + to),
    replace: (to: string) => moves.push('replace ' + to),
    reload: () => moves.push('reload')
  };
  const before = {
    window: (globalThis as any).window,
    navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator'),
    document: (globalThis as any).document
  };
  Object.assign(globalThis, {
    location,
    sessionStorage: {getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value)},
    document: {addEventListener: (_: string, run: any) => (onClick = run)},
    window: {
      fetch: async (path: string, init: any) => calls.push([path, new Headers(init?.headers).get('X-EM-Community')])
    }
  });
  Object.defineProperty(globalThis, 'navigator', {value: {standalone: true}, configurable: true});
  try {
    const site = await import('../front/app-site.ts');
    site.rememberSites([FMT, TDZ]);
    await window.fetch('/api/events');
    assert.equal(site.siteAddress(), 'https://fmt.site.example');
    const click = (href: string) => {
      let stopped = false;
      const link = {href: new URL(href, url).href, getAttribute: () => href, hasAttribute: () => false};
      onClick({target: {closest: () => link}, button: 0, preventDefault: () => (stopped = true), stopPropagation() {}});
      return stopped;
    };
    assert.equal(click('/lmu/#equipages'), false, 'a relative link is not touched');
    assert.equal(click('https://discord.com/x'), false, 'another site neither');
    assert.equal(click('https://tdz.site.example/time-attack'), true);
    await window.fetch('/api/time-attack');
    await window.fetch('/front/version.json');
    assert.deepEqual(calls, [
      ['/api/events', null],
      ['/api/time-attack', 'tdz'],
      ['/front/version.json', null]
    ]);
    assert.equal(site.siteAddress(), 'https://tdz.site.example', 'a shared link keeps the community’s address');
    assert.equal(site.sitePicture('/api/time-attack/photo?month=1'), '/api/time-attack/photo?month=1&community=tdz');
    site.openSite('https://fmt.site.example/lmu/#planning');
    assert.deepEqual(moves, ['assign /time-attack', 'replace /lmu/#planning', 'reload']);
  } finally {
    Object.assign(globalThis, {window: before.window, document: before.document});
    if (before.navigator) Object.defineProperty(globalThis, 'navigator', before.navigator);
  }
});
