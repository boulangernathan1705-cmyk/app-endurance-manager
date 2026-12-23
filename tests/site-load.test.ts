import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {bundlePages} from '../scripts/bundle.ts';
import {toJavaScript} from '../scripts/typescript.ts';
import {hasCode} from './source.ts';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('a page left open without a gesture stops refreshing, and catches up at the first gesture', () => {
  hasCode(read('front/idle.ts'), /IDLE_AFTER_MS=15\*60000/);
  const refresh = read('front/app/auto-refresh.ts');
  hasCode(refresh, /document\.hidden\|\|isIdle\(\)/);
  hasCode(refresh, /onWake\(catchUp\)/);
  const bell = read('front/notifications.ts');
  hasCode(bell, /document\.hidden \|\| isIdle\(\)/);
  hasCode(bell, /onWake\(catchUp\)/);
  hasCode(bell, /const RETURN_STALE_MS = 20000/);
  hasCode(bell, /if \(age < 0 \|\| age >= RETURN_STALE_MS\) void load\(\)/);
  hasCode(bell, /setInterval\(load, REFRESH_MS\)/);
});

test('a page gets one bundled script, its shared parts as preloads and the rest on demand', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'em-bundle-'));
  t.after(() => rm(folder, {recursive: true, force: true}));
  await mkdir(join(folder, 'front'));
  const tag = name => `<script type="module" src="/front/${name}.mjs?v=1"></script>`;
  const files = {
    'one.html': `<html><head></head><body>${tag('a')}${tag('b')}</body></html>`,
    'two.html': `<html><head></head><body>${tag('a')}</body></html>`,
    'plain.html': '<html><head></head></html>',
    'front/a.mjs': `import {state} from './state.mjs';state.order.push('a');`,
    'front/b.mjs': `import {state} from './state.mjs';state.order.push('b');export const later=()=>import('./late.mjs');globalThis.later=later;`,
    'front/state.mjs': 'export const state={order:[]};',
    'front/late.mjs': `import {state} from './state.mjs';export const text='only on demand';state.order.push(text);`,
    'front/lazy-load.mjs': toJavaScript(read('front/lazy-load.ts'))
  };
  for (const [name, content] of Object.entries(files)) await writeFile(join(folder, name), content);
  await bundlePages(folder, ['/front/state.mjs']);
  const page = await readFile(join(folder, 'one.html'), 'utf8');
  assert.equal(page.match(/<script type="module"/g).length, 1);
  assert.doesNotMatch(page, /\/front\//);
  const loaded = [...page.matchAll(/(?:href|src)="(\/assets\/js\/[^"]+)"/g)].map(match => match[1]);
  const code = (await Promise.all(loaded.map(file => readFile(join(folder, file), 'utf8')))).join('\n');
  assert.doesNotMatch(code, /only on demand/);
  assert.equal(await readFile(join(folder, 'plain.html'), 'utf8'), files['plain.html']);
  assert.match(await readFile(join(folder, 'front/state.mjs'), 'utf8'), /^export \* from "\/assets\/js\//);
  await writeFile(join(folder, 'package.json'), '{"type":"module"}');
  const script = loaded.find(file => file.includes('/page-one-'));
  await import(pathToFileURL(join(folder, script)).href);
  const late = await (globalThis as any).later();
  assert.equal(late.text, 'only on demand');
});

test('a missing on-demand script reloads the page once, only when a newer version is online', async t => {
  const {lazyLoad, setBusyCheck} = await import('../front/lazy-load.ts');
  const kept = new Map(),
    saved = {
      document: globalThis.document,
      location: globalThis.location,
      sessionStorage: globalThis.sessionStorage,
      fetch: globalThis.fetch
    };
  let reloads = 0,
    online = 'new';
  const set = (name, value) => Object.defineProperty(globalThis, name, {value, configurable: true, writable: true});
  t.after(() => {
    for (const [name, value] of Object.entries(saved)) set(name, value);
  });
  set('document', {querySelector: () => ({content: 'old'})});
  set('location', {
    reload: () => {
      reloads++;
    }
  });
  set('sessionStorage', {getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value)});
  set('fetch', async () => ({ok: true, json: async () => ({build: online})}));
  const missing = () => Promise.reject(new Error('missing'));
  assert.equal(await lazyLoad(async () => 7), 7);
  online = 'old';
  await assert.rejects(lazyLoad(missing), /missing/);
  assert.equal(reloads, 0);
  online = 'new';
  setBusyCheck(() => true);
  await assert.rejects(lazyLoad(missing), /Termine ta saisie/);
  assert.equal(reloads, 0, 'nothing being typed is lost');
  setBusyCheck(() => false);
  void lazyLoad(missing);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(reloads, 1);
  await assert.rejects(lazyLoad(missing), /missing/);
  assert.equal(reloads, 1);
});
