import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {linkedRace, linksTo, racePath, raceSlug, readRacePath} from '../shared/race-link.ts';
import {GAME_CATALOGS} from '../shared/catalog.ts';
import {circuitBand, circuitTall, isAppAddress, previewOf, previewTags, withLinkPreview} from '../server/link-preview.ts';
import {eventHash, eventTarget, focusHash, focusTarget} from '../front/event-links.ts';

const SPA = '9f1c3b7e-52d4-4c0a-8e1b-6a7d90c2f514',
  START = '11111111-1111-4111-8111-111111111111';
const race = (changes = {}): any => ({
  id: SPA,
  name: '6 Heures de Spa',
  circuit: 'spa',
  sim: null,
  community_id: 'c1',
  schedule_pending: 0,
  categories: JSON.stringify(['Hypercar', 'LMP2 WEC', 'GT3']),
  departures: JSON.stringify(['14:00', '18:00', '20:30'].map((hour, id) => ({id, startsAt: Date.parse(`2027-01-02T${hour}:00Z`)}))),
  ...changes
});
const community: any = {
  id: 'c1',
  slug: 'ma-commu',
  name: 'Ma communauté',
  discordGuildId: '123456789012345678',
  appearance: {discordIcon: 'abc', accent: '#8a15ff', tagline: 'On roule tous les samedis.', bannerVersion: 3}
};
const page = (path: string, preview = previewOf(community, path, null)) => previewTags(preview, new URL(path, 'https://ma-commu.example'));

test('a race has a short address: its circuit and the start of its id', () => {
  assert.equal(racePath(race()), '/c/spa-9f1c3b');
  assert.equal(racePath(race({circuit: 'iracing-le-mans'})), '/c/le-mans-9f1c3b');
  assert.equal(racePath(race({circuit: 'Autódromo José Carlos Pace', sim: 'ams2'})), '/c/autodromo-jose-carlos-pace-9f1c3b');
  // Nothing about a surprise.
  for (const circuit of ['', 'random', 'iracing-random', 'iracing-tbd']) assert.equal(raceSlug(race({circuit})), 'course');
  for (const catalog of Object.values(GAME_CATALOGS))
    for (const circuit of catalog.circuits) {
      const path = racePath(race({circuit: circuit.id}));
      assert.deepEqual(readRacePath(path), {slug: raceSlug(race({circuit: circuit.id})), code: '9f1c3b'}, circuit.id);
    }
  for (const path of ['/c/', '/c/spa', '/c/spa-9f1c', '/c/spa-9f1c3b/x', '/lmu/', '/c/<b>-9f1c3b'])
    assert.equal(readRacePath(path), null, path);
  assert.deepEqual(readRacePath('/c/SPA-9F1C3B/'), {slug: 'spa', code: '9f1c3b'});
});

test('two races that look alike never open each other', () => {
  const twin = race({id: '9f1c3baa-52d4-4c0a-8e1b-6a7d90c2f514'}),
    elsewhere = race({id: '9f1c3bbb-52d4-4c0a-8e1b-6a7d90c2f514', circuit: 'monza'});
  const races = [elsewhere, twin, race()];
  assert.equal(racePath(race(), races), '/c/spa-9f1c3b7');
  for (const item of races) assert.equal(linkedRace(races, readRacePath(racePath(item, races))!)?.id, item.id);
  // The circuit changed since the link was copied: the code is enough.
  assert.equal(linkedRace([race({circuit: 'monza'})], {slug: 'spa', code: '9f1c3b'})?.id, SPA);
  assert.equal(linkedRace([elsewhere], {slug: 'spa', code: 'aaaaaa'}), undefined);
  assert.ok(linksTo({slug: '', code: '9f1c3b7e52d4'}, SPA));
});

test('what a race link opens in its page follows the #, old links still read', () => {
  const focus = {departureId: START, view: 'reviews'};
  assert.equal(focusHash({}), '');
  assert.equal(focusHash(focus), `#departure=${START}&view=reviews`);
  assert.deepEqual(focusTarget(focusHash(focus)), focus);
  assert.deepEqual(eventTarget(eventHash(SPA, focus)), {page: 'event', eventId: SPA, ...focus});
});

test('the preview of a race: name, day, starts, simulator and categories, nothing else', () => {
  const read = (changes = {}) => previewOf(community, '/c/spa-9f1c3b', race(changes));
  assert.deepEqual(read(), {
    site: 'Ma communauté',
    title: '6 Heures de Spa',
    text: 'Samedi 2 janvier · départs 15h, 19h et 21h30\nLMU · Hypercar, LMP2 WEC, GT3',
    image: {url: '/images/endurance/lmu-pano/spa.webp', width: 1280, height: 240},
    tall: '/images/endurance/lmu-share/spa.webp'
  });
  const at = (...days: string[]) => JSON.stringify(days.map(day => ({id: day, startsAt: Date.parse(day)})));
  const when = (changes: object) => read(changes).text.split('\n')[0];
  assert.equal(when({departures: at('2027-01-01T14:00Z')}), 'Vendredi 1er janvier · départ 15h');
  assert.equal(when({departures: at('2027-01-02T14:00Z', '2027-01-04T14:00Z')}), 'Du 2 au 4 janvier · 2 départs');
  assert.equal(when({departures: at('2027-01-30T14:00Z', '2027-02-01T14:00Z')}), 'Du 30 janvier au 1er février · 2 départs');
  assert.equal(when({schedule_pending: 1}), 'Samedi 2 janvier · horaire à confirmer');
  assert.equal(read({departures: '[]', categories: '[]', sim: 'ams2'}).text, 'AMS2');
  assert.equal(read({departures: 'illisible', categories: 'x', sim: 'stream', circuit: ''}).text, '');
  // A surprise circuit: the logo, never the picture of a track.
  assert.match(read({circuit: 'random'}).image.url, /cdn\.discordapp\.com/);
});

test('every circuit of the catalogue has its band, and its picture for X', () => {
  for (const catalog of Object.values(GAME_CATALOGS))
    for (const circuit of catalog.circuits) {
      const band = circuitBand(circuit.id);
      if (circuit.random || circuit.id.endsWith('-tbd')) assert.equal(band, null, circuit.id);
      else for (const file of [band, circuitTall(circuit.id)]) assert.ok(existsSync(new URL(`..${file}`, import.meta.url)), String(file));
    }
});

test('X gets a taller picture of the circuit, Discord keeps the band', () => {
  const spa = page('/c/spa-9f1c3b', previewOf(community, '/c/spa-9f1c3b', race()));
  assert.match(spa, /twitter:image" content="https:\/\/ma-commu\.example\/images\/endurance\/lmu-share\/spa\.webp"/);
  assert.match(spa, /og:image" content="[^"]+lmu-pano\/spa\.webp"/);
  assert.doesNotMatch(page('/'), /twitter:image/);
});

test('the preview of the site presents the community, its banner or else its logo', () => {
  const home = page('/');
  assert.match(home, /og:site_name" content="Endurance Manager"/);
  assert.match(home, /og:title" content="Ma communauté"/);
  assert.match(home, /og:description" content="On roule tous les samedis\."/);
  assert.match(home, /og:image" content="https:\/\/ma-commu\.example\/api\/community\/banner\?v=3"/);
  assert.match(home, /summary_large_image/);
  const plain = previewOf({...community, appearance: {discordIcon: 'abc'}}, '/', null);
  assert.equal(plain.image.small, true);
  assert.match(plain.image.url, /cdn\.discordapp\.com/);
  assert.equal(previewOf(community, '/time-attack', null).title, 'Time Attack');
  assert.equal(previewOf(community, '/solo', null).title, 'Courses Solo');
  assert.equal(previewOf(null, '/', null).title, 'Endurance Manager');
  // Names are typed by people.
  const sly = page('/c/spa-9f1c3b', previewOf(community, '/c/spa-9f1c3b', race({name: '"><script>alert(1)</script>'})));
  assert.doesNotMatch(sly, /<script>/);
});

test('« / », a race, Time Attack and Courses Solo are pages of the site', () => {
  const asks = (path: string, method = 'GET') => isAppAddress(new Request('https://site.example' + path, {method}));
  for (const path of ['/', '/c/spa-9f1c3b', '/time-attack', '/time-attack/', '/solo', '/?auth=denied']) assert.ok(asks(path), path);
  for (const path of ['/?accueil', '/c/spa', '/solo/x', '/lmu/', '/events/']) assert.ok(!asks(path), path);
  assert.ok(!asks('/', 'POST'));
  const prod = JSON.parse(readFileSync(new URL('../wrangler.prod.jsonc', import.meta.url), 'utf8'));
  for (const route of ['/', '/c/*', '/time-attack*', '/solo*']) assert.ok(prod.assets.run_worker_first.includes(route), route);
});

test('the page only shows a race of its own community or an official one', async () => {
  let row: any = race();
  const reads: any[] = [];
  const env: any = {
    DB: {
      prepare: (sql: string) => ({
        bind: (...values: any[]) => ({
          all: async () => {
            reads.push([sql, ...values]);
            return {results: row ? [row] : []};
          }
        })
      })
    }
  };
  const seen: Record<string, any> = {};
  (globalThis as any).HTMLRewriter = class {
    on(selector: string, handler: any) {
      handler.element({
        append: (tags: string) => (seen[selector] = tags),
        setAttribute: (name: string, value: string) => (seen[`${selector} ${name}`] = value)
      });
      return this;
    }
    transform(response: Response) {
      return response;
    }
  };
  const open = async (agent = 'Mozilla/5.0') => {
    for (const key of Object.keys(seen)) delete seen[key];
    const response = new Response('<html></html>', {headers: {'Content-Type': 'text/html', ETag: '"x"'}});
    const request = new Request('https://ma-commu.example/c/spa-9f1c3b', {headers: {'User-Agent': agent}});
    return withLinkPreview(request, env, response, {community, site: async () => community});
  };
  try {
    const answer = await open();
    assert.match(seen.head, /6 Heures de Spa/);
    assert.equal(seen['html data-game'], 'lmu');
    assert.equal(seen['meta[name="theme-color"] content'], undefined, 'the browser of a phone keeps its colour');
    assert.equal(answer.headers.get('ETag'), null);
    assert.deepEqual(reads[0].slice(1), ['9f1c3b', '9f1c3bg']);
    // Only what the preview shows is read: no entry, no pilot, no detail (the password is one).
    assert.doesNotMatch(reads[0][0], /details|registrations|crews|participants/);
    await open('Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)');
    assert.equal(seen['meta[name="theme-color"] content'], '#8a15ff');
    row = race({community_id: 'official', circuit: 'iracing-spa'});
    await open();
    assert.match(seen.head, /iracing-band\/iracing-spa\.webp/);
    assert.equal(seen['html data-game'], 'iracing');
    row = race({community_id: 'c2'});
    await open();
    assert.doesNotMatch(seen.head, /Heures de Spa/);
    assert.match(seen.head, /Ma communauté/);
    assert.equal(seen['html data-game'], undefined, 'a foreign race must not leak its simulator');
    row = null;
    await open();
    assert.match(seen.head, /Ma communauté/);
    assert.equal(seen['html data-game'], undefined);
  } finally {
    delete (globalThis as any).HTMLRewriter;
  }
});

test('static pages keep their ETag for browsers while preview bots still get Open Graph tags', async () => {
  const env: any = {};
  const seen: Record<string, any> = {};
  (globalThis as any).HTMLRewriter = class {
    on(selector: string, handler: any) {
      handler.element({
        append: (tags: string) => (seen[selector] = tags),
        setAttribute: (name: string, value: string) => (seen[`${selector} ${name}`] = value)
      });
      return this;
    }
    transform(response: Response) {
      return response;
    }
  };
  const open = async (path: string, agent: string) => {
    for (const key of Object.keys(seen)) delete seen[key];
    const response = new Response('<html></html>', {headers: {'Content-Type': 'text/html', ETag: '"static-etag"'}});
    const request = new Request('https://ma-commu.example' + path, {headers: {'User-Agent': agent}});
    return withLinkPreview(request, env, response, {community, site: async () => community});
  };
  try {
    const human = await open('/help.html', 'Mozilla/5.0');
    assert.equal(human.headers.get('ETag'), '"static-etag"');
    assert.equal(seen.head, undefined);
    const bot = await open('/help.html', 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)');
    assert.equal(bot.headers.get('ETag'), null);
    assert.match(seen.head, /og:title/);
  } finally {
    delete (globalThis as any).HTMLRewriter;
  }
});
