import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {existsSync, readFileSync, readdirSync} from 'node:fs';
import {nextEvent, nextEventHtml, tdzHome} from '../server/tdz-home.ts';
import {previewOf} from '../server/link-preview.ts';

const production: any = {BASE_DOMAIN: 'endurance-manager.app', APP_ORIGIN: 'https://endurance-manager.app'};
const tdz: any = {id: 't', slug: 'tdz'},
  other: any = {id: 'o', slug: 'fmt'};
const ask = (path: string, community: any, {cookie = '', env = production, method = 'GET'} = {}) => {
  const answer = tdzHome(
    new Request(`https://tdz.endurance-manager.app${path}`, {method, headers: cookie ? {Cookie: cookie} : {}}),
    env,
    community
  );
  if (!answer) return null;
  return answer instanceof Response ? `${answer.status} ${answer.headers.get('Location')}` : new URL(answer.url).pathname;
};

test('« / » of TDZ: its own page for a visitor, the calendar for a member', () => {
  assert.equal(ask('/', tdz), '/tdz');
  assert.equal(ask('/?utm_source=discord', tdz), '/tdz');
  assert.equal(ask('/', tdz, {cookie: '__Secure-em_session=abc'}), null);
  // A refused sign-in is explained by the calendar's page.
  assert.equal(ask('/?auth=error', tdz), null);
  assert.equal(ask('/', tdz, {method: 'POST'}), null);
  for (const path of ['/lmu/', '/events/', '/time-attack', '/c/spa-9f1c3b', '/api/session']) assert.equal(ask(path, tdz), null, path);
});

test('the other communities and the main address keep their « Accueil »', () => {
  for (const community of [other, null]) {
    assert.equal(ask('/', community), null);
    assert.equal(ask('/tdz', community), '302 /');
  }
  // A member of TDZ opens the page at its address; dev shows it to those who test it.
  assert.equal(ask('/tdz', tdz, {cookie: '__Secure-em_session=abc'}), '/tdz');
  assert.equal(ask('/tdz', other, {env: {...production, SITE_ENV: 'development'}}), '/tdz');
});

test('the page respects the security rules of the site, and its files exist', () => {
  const html = readFileSync(new URL('../tdz.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc="\/)|\son\w+="|<iframe/);
  for (const [, path] of html.matchAll(/(?:src|href)="(\/(?:images|styles)\/[^"]+)"/g))
    assert.ok(existsSync(new URL('..' + path, import.meta.url)), path);
  for (const [link] of html.matchAll(/<a [^>]*target="_blank"[^>]*>/g)) assert.match(link, /rel="noopener noreferrer"/);
  const names = [...html.matchAll(/aria-controls="([^"]+)"/g)].map(match => match[1]);
  for (const name of names) assert.ok(html.includes(`id="${name}"`), name);
});

test('no link of the page leads a visitor to a sign-in, except « Se connecter »', () => {
  const html = readFileSync(new URL('../tdz.html', import.meta.url), 'utf8');
  const inside = [...html.matchAll(/<a [^>]*href="(\/[^"]*)"/g)].map(match => match[1]);
  assert.deepEqual([...new Set(inside)].sort(), ['/api/auth/discord?return=%2F', '/legal.html', '/privacy.html', '/tdz']);
});

test('the link of TDZ shows its page; its calendar and the other communities keep theirs', () => {
  const community: any = {id: 't', slug: 'tdz', name: 'TDZ', appearance: {tagline: 'Autre phrase'}};
  for (const path of ['/', '/tdz']) {
    const preview = previewOf(community, path, null);
    assert.equal(preview.title, 'L’univers de La Praline · TDZ');
    assert.equal(preview.text, 'Créateur de la communauté des Tondeuz Agazon.');
    assert.ok(existsSync(new URL('..' + preview.image.url, import.meta.url)));
  }
  assert.equal(previewOf(community, '/events/', null).title, 'TDZ');
  assert.equal(previewOf({...community, slug: 'fmt', name: 'FMT'}, '/', null).title, 'FMT');
});

test('the next event: the first one open to all, without a pilot, a password or a note', async () => {
  const db = new DatabaseSync(':memory:');
  for (const name of readdirSync(new URL('../migrations/', import.meta.url))
    .filter(file => file.endsWith('.sql'))
    .sort())
    db.exec(readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8'));
  db.exec('PRAGMA foreign_keys=OFF;');
  for (const [id, slug, guild] of [
    ['t', 'tdz', '1'],
    ['o', 'autre', '2']
  ])
    db.prepare('INSERT INTO communities(id,slug,name,short_name,discord_guild_id,created_at) VALUES(?,?,?,?,?,0)').run(
      id,
      slug,
      slug,
      slug,
      guild
    );
  const DB = {
    prepare: (sql: string) => {
      let values: any[] = [];
      const statement = {
        bind: (...params: any[]) => ((values = params), statement),
        first: async () => db.prepare(sql).get(...values) || null,
        all: async () => ({results: db.prepare(sql).all(...values)})
      };
      return statement;
    }
  };
  const env: any = {...production, DB},
    community: any = {id: 't', slug: 'tdz', modules: {soloRaces: true}},
    at = Date.parse('2026-12-24T19:00:00Z');
  const add = (id: string, start: string, columns: any = {}) => {
    const row: any = {
      id,
      name: 'OPEN LMU',
      sim: 'lmu',
      circuit: 'spa',
      format: 'solo',
      access: 'open',
      categories: '[]',
      rounds: JSON.stringify([{circuit: 'spa'}, {circuit: 'monza'}]),
      departures: JSON.stringify([{id: 'd', startsAt: Date.parse(start)}]),
      details: JSON.stringify({type: 'OPEN', password: 'secret', note: 'Vocal 3'}),
      community_id: 't',
      created_by: 'u',
      created_at: 0,
      ...columns
    };
    db.prepare(`INSERT INTO events(${Object.keys(row)}) VALUES(${Object.keys(row).map(() => '?')})`).run(...(Object.values(row) as any[]));
  };
  for (const id of ['p1', 'p2', 'p3'])
    db.prepare("INSERT INTO participants(id,name,guest_hash,community_id,created_at) VALUES(?,'Alice',?,'t',0)").run(id, id);
  const enter = (id: string, participant: string, status = 'whole') =>
    db
      .prepare(
        `INSERT INTO registrations(id,event_id,departure_id,guest_hash,name,name_key,category,status,created_at,participant_id,community_id)
        VALUES(?,'next','d',?,'Alice',?,'*',?,0,?,'t')`
      )
      .run(id, id, participant, status, participant);
  assert.equal(await nextEvent(env, community, at), null);
  add('past', '2026-12-24T18:00:00Z');
  add('safe', '2026-12-25T20:00:00Z', {access: 'safe'});
  add('stream', '2026-12-25T20:00:00Z', {sim: 'stream'});
  add('gridfest', '2026-12-25T20:00:00Z', {details: JSON.stringify({type: 'Gridfest'})});
  add('elsewhere', '2026-12-25T20:00:00Z', {community_id: 'o'});
  add('endurance', '2026-12-25T20:00:00Z', {format: 'endurance'});
  add('cancelled', '2026-12-25T20:00:00Z', {official_schedule_status: 'cancelled'});
  assert.equal(await nextEvent(env, community, at), null);
  add('later', '2027-01-02T20:00:00Z');
  add('next', '2027-01-01T20:00:00Z');
  assert.deepEqual(await nextEvent(env, community, at), {
    when: 'vendredi 1er janvier · 21h',
    what: 'OPEN LMU · Spa-Francorchamps WEC, Monza WEC'
  });
  enter('r1', 'p1');
  enter('r2', 'p2');
  enter('r3', 'p3', 'unavailable');
  assert.match((await nextEvent(env, community, at))!.what, / · 2 inscrits$/);
  assert.equal(await nextEvent(env, {...community, modules: {}}, at), null);
  assert.equal(
    nextEventHtml({when: 'a', what: '<img src=x>'}),
    '<h2>Prochain évent</h2><p class="next-when">a</p><p>&#60;img src=x&#62;</p>'
  );
});

test('clicking inside a hover-opened card pins it silently on desktop', async () => {
  type Handler = (event: any) => void;
  class FakeClasses {
    set = new Set<string>();
    add(name: string) {
      this.set.add(name);
    }
    remove(name: string) {
      this.set.delete(name);
    }
    toggle(name: string) {
      if (this.set.has(name)) {
        this.set.delete(name);
        return false;
      }
      this.set.add(name);
      return true;
    }
    contains(name: string) {
      return this.set.has(name);
    }
  }
  class FakeElement {
    dataset: Record<string, string> = {};
    attrs = new Map<string, string>();
    classList = new FakeClasses();
    handlers = new Map<string, Handler[]>();
    children: FakeElement[] = [];
    parent: FakeElement | null = null;
    inert = false;
    hidden = false;
    textContent = '';
    focused = false;
    classes: string[];
    id: string;
    constructor(classes: string[] = [], id = '') {
      this.classes = classes;
      this.id = id;
      for (const name of classes) this.classList.add(name);
    }
    add(child: FakeElement) {
      child.parent = this;
      this.children.push(child);
      return child;
    }
    addEventListener(type: string, handler: Handler) {
      const list = this.handlers.get(type) ?? [];
      list.push(handler);
      this.handlers.set(type, list);
    }
    dispatch(type: string, event: Record<string, unknown> = {}) {
      const payload = {target: this, pointerType: 'mouse', detail: 1, ...event};
      let current: FakeElement | null = this;
      while (current) {
        for (const handler of current.handlers.get(type) ?? []) handler(payload);
        current = current.parent;
      }
      if (type === 'click') {
        for (const handler of docHandlers.get('click') ?? []) handler(payload);
      }
    }
    setAttribute(name: string, value: string) {
      this.attrs.set(name, value);
    }
    getAttribute(name: string) {
      return this.attrs.get(name) ?? null;
    }
    contains(target: unknown): boolean {
      if (target === this) return true;
      return this.children.some(child => child.contains(target));
    }
    closest(selector: string): FakeElement | null {
      const wanted = selector.replace(/^\./, '');
      let current: FakeElement | null = this;
      while (current) {
        if (current.classList.contains(wanted)) return current;
        current = current.parent;
      }
      return null;
    }
    matches(selector: string): boolean {
      if (selector === '[data-slide]') return 'slide' in this.dataset;
      if (selector === '[data-copy]') return 'copy' in this.dataset;
      if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
      return false;
    }
    querySelectorAll(selector: string): FakeElement[] {
      const found: FakeElement[] = [];
      const walk = (el: FakeElement) => {
        for (const child of el.children) {
          if (child.matches(selector)) found.push(child);
          walk(child);
        }
      };
      walk(this);
      return found;
    }
    querySelector(selector: string): FakeElement | null {
      return this.querySelectorAll(selector)[0] ?? null;
    }
    focus() {
      this.focused = true;
      doc.activeElement = this;
    }
  }

  const makeCard = () => {
    const node = new FakeElement(['node']);
    const cover = node.add(new FakeElement(['cover']));
    const details = node.add(new FakeElement(['details']));
    const body = details.add(new FakeElement(['card-body']));
    const closeBtn = details.add(new FakeElement(['close-card']));
    details.add(new FakeElement(['slide']));
    return {node, cover, details, body, closeBtn};
  };

  const docHandlers = new Map<string, Handler[]>();
  const cloud = new FakeElement([], 'cloud');
  const card1 = makeCard();
  const card2 = makeCard();
  cloud.add(card1.node);
  cloud.add(card2.node);
  const toast = new FakeElement([], 'toast');
  const nav = new FakeElement([], 'tdz-nav');
  const menu = new FakeElement(['menu-toggle']);
  const outside = new FakeElement(['outside']);
  const byId = new Map<string, FakeElement>([
    ['cloud', cloud],
    ['toast', toast],
    ['tdz-nav', nav]
  ]);
  const doc = {
    activeElement: null as FakeElement | null,
    getElementById: (id: string) => byId.get(id) ?? null,
    querySelector: (selector: string) => (selector === '.menu-toggle' ? menu : null),
    querySelectorAll: () => [],
    addEventListener: (type: string, handler: Handler) => {
      const list = docHandlers.get(type) ?? [];
      list.push(handler);
      docHandlers.set(type, list);
    }
  };
  const saved = {
    document: Object.getOwnPropertyDescriptor(globalThis, 'document'),
    window: Object.getOwnPropertyDescriptor(globalThis, 'window'),
    matchMedia: Object.getOwnPropertyDescriptor(globalThis, 'matchMedia'),
    location: Object.getOwnPropertyDescriptor(globalThis, 'location')
  };
  const restore = (key: keyof typeof saved) => {
    const descriptor = saved[key];
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete (globalThis as Record<string, unknown>)[key];
  };

  try {
    Object.defineProperty(globalThis, 'document', {value: doc, configurable: true, writable: true});
    Object.defineProperty(globalThis, 'window', {value: {setInterval, setTimeout}, configurable: true, writable: true});
    Object.defineProperty(globalThis, 'matchMedia', {
      value: (query: string) => ({matches: query.includes('hover: hover') || query.includes('reduced-motion')}),
      configurable: true,
      writable: true
    });
    Object.defineProperty(globalThis, 'location', {
      value: {pathname: '/tdz', search: '', hash: '', replace: () => {}},
      configurable: true,
      writable: true
    });
    await import('../front/tdz-home.ts');

    // Hover opens card 1, leaving closes it while unpinned.
    card1.node.dispatch('pointerenter');
    assert.equal(card1.node.classList.contains('active'), true);
    card1.node.dispatch('pointerleave');
    assert.equal(card1.node.classList.contains('active'), false);

    // Clicking inside .details (outside .close-card) silently pins card 1.
    card1.node.dispatch('pointerenter');
    assert.equal(card1.node.classList.contains('active'), true);
    card1.body.dispatch('click');
    card1.node.dispatch('pointerleave');
    assert.equal(card1.node.classList.contains('active'), true);
    card2.node.dispatch('pointerenter');
    assert.equal(card1.node.classList.contains('active'), true);
    assert.equal(card2.node.classList.contains('active'), false);

    // Close button closes and unpins card 1 so hover works normally again.
    card1.closeBtn.dispatch('click');
    assert.equal(card1.node.classList.contains('active'), false);
    card1.node.dispatch('pointerenter');
    assert.equal(card1.node.classList.contains('active'), true);
    card1.node.dispatch('pointerleave');
    assert.equal(card1.node.classList.contains('active'), false);

    // Clicking outside closes a pinned card.
    card1.node.dispatch('pointerenter');
    card1.body.dispatch('click');
    for (const handler of docHandlers.get('click') ?? []) handler({target: outside});
    assert.equal(card1.node.classList.contains('active'), false);
  } finally {
    restore('document');
    restore('window');
    restore('matchMedia');
    restore('location');
  }
});
