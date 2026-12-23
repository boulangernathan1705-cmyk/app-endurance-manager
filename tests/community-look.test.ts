import test from 'node:test';
import assert from 'node:assert/strict';
import {isCommunityPage, freshPageRequest, withCommunityLook, framedForPreview} from '../server/community-look.ts';

// Records the handlers and runs them on fake elements: enough to check what the page would get.
class FakeRewriter {
  handlers: any[];
  constructor() {
    this.handlers = [];
  }
  on(selector, handler) {
    this.handlers.push([selector, handler]);
    return this;
  }
  transform(response) {
    response.handlers = this.handlers;
    return response;
  }
}
function element(attributes) {
  return {
    attributes,
    getAttribute(name) {
      return this.attributes[name] ?? null;
    },
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    removeAttribute(name) {
      delete this.attributes[name];
    }
  };
}
const html = () => new Response('<html></html>', {headers: {'Content-Type': 'text/html; charset=utf-8', ETag: '"file"'}});

test('a community page comes with its banner, logo and colour, never the site banner first', () => {
  (globalThis as any).HTMLRewriter = FakeRewriter;
  try {
    const community: any = {
      slug: 'tdz',
      appearance: {bannerVersion: 12, accent: '#ff7b00', discordIcon: 'abc'},
      discordGuildId: '123456789012345678'
    };
    const page: any = withCommunityLook(html(), community);
    assert.equal(page.headers.get('ETag'), null);
    const on = selector => page.handlers.find(([name]) => name === selector)[1];
    let removed = false;
    on('source[data-em-mobile-banner]').element({
      remove() {
        removed = true;
      }
    });
    assert.equal(removed, true);
    const banner = element({src: '/images/endurance-manager-banner.webp', srcset: 'x'});
    on('img.hero-banner').element(banner);
    assert.deepEqual(banner.attributes, {src: '/api/community/banner?v=12'});
    const preload = element({href: '/images/endurance-manager-banner.webp?v=39', type: 'image/webp'});
    on('link[rel="preload"][as="image"]').element(preload);
    assert.deepEqual(preload.attributes, {href: '/api/community/banner?v=12'});
    const root = element({lang: 'fr'});
    on('html').element(root);
    assert.equal(root.attributes['data-community'], 'tdz');
    assert.equal(
      root.attributes.style,
      '--community-accent:#ff7b00;--community-fill:#ff7b00;--community-on-fill:#071012;--community-banner:url(/api/community/banner?v=12);--banner-focus:31%'
    );
    // No banner of its own: its band, with its name, takes the place of the site's banner.
    const plain: any = withCommunityLook(html(), {slug: 'demo', name: 'Les <Rapides>', appearance: {accent: '#50d779'}} as any);
    let band = '';
    plain.handlers
      .find(([name]) => name === 'picture.hero-picture')[1]
      .element({
        replace(markup) {
          band = markup;
        }
      });
    assert.match(band, /community-band/);
    assert.doesNotMatch(band, /<Rapides>/);
    assert.equal(
      plain.handlers.some(([name]) => name === 'img.hero-banner'),
      false
    );
  } finally {
    delete (globalThis as any).HTMLRewriter;
  }
});

test('only the pages of a community site are rewritten, asked again in full', () => {
  const page = new Request('https://tdz.example/lmu/', {headers: {Accept: 'text/html', 'If-None-Match': '"file"'}});
  assert.equal(isCommunityPage(page, 'tdz'), true);
  assert.equal(isCommunityPage(page, ''), false);
  assert.equal(isCommunityPage(new Request('https://tdz.example/api/session', {headers: {Accept: 'text/html'}}), 'tdz'), false);
  assert.equal(freshPageRequest(page).headers.get('If-None-Match'), null);
  assert.equal(
    withCommunityLook(new Response('{}', {headers: {'Content-Type': 'application/json'}}), {
      slug: 'tdz',
      appearance: {bannerVersion: 1}
    } as any).headers.get('Content-Type'),
    'application/json'
  );
});

test('only the preview of the calendar may be framed, by the site itself', () => {
  const page = () =>
    new Response('', {headers: {'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'", 'X-Frame-Options': 'DENY'}});
  const at = path => framedForPreview(new Request(`https://demo.example${path}`), page()).headers;
  assert.match(at('/lmu/?apercu=membre').get('Content-Security-Policy')!, /frame-ancestors 'self'/);
  assert.equal(at('/lmu/?apercu=membre').get('X-Frame-Options'), 'SAMEORIGIN');
  for (const path of ['/lmu/', '/members.html?apercu=membre', '/?apercu=membre'])
    assert.equal(at(path).get('X-Frame-Options'), 'DENY', path);
});
