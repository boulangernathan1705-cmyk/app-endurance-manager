import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {tdzHome} from '../server/tdz-home.ts';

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
