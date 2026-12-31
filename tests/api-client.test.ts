import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {api} from '../front/app/api-client.ts';
import {dropLaunchReads} from '../front/app/launch-reads.ts';
import {hasCode} from './source.ts';

test('the site never sends a creation or a change twice by itself after a network error', () => {
  const core = readFileSync(new URL('../front/app/api-client.ts', import.meta.url), 'utf8');
  hasCode(core, /const tries=method==='GET'\?2:1;/);
  hasCode(
    core,
    /if \(method!=='GET'\) \{\s*const error=Error\('Connexion au service impossible : ta demande n’a peut-être pas été enregistrée/,
    'no XHR fallback for writes'
  );
});

test('valid JSON does not allocate a UTF-8 copy just for diagnostics', async t => {
  const calls = t.mock.method(TextEncoder.prototype, 'encode', function () {
    throw Error('unexpected encoding');
  });
  t.mock.method(globalThis, 'fetch', async () => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({name: 'Équipage', events: []})
  }));
  assert.deepEqual(await api('/api/races'), {name: 'Équipage', events: []});
  assert.equal(calls.mock.callCount(), 0);
});

test('malformed JSON still reports its exact UTF-8 byte length', async t => {
  const body = 'é漢';
  t.mock.method(globalThis, 'fetch', async () => ({ok: true, status: 200, text: async () => body, headers: new Map()}));
  await assert.rejects(api('/api/races'), /statut 200, 5 octets/);
});

test('valid server error retains its message without diagnostic encoding', async t => {
  const calls = t.mock.method(TextEncoder.prototype, 'encode', function () {
    throw Error('unexpected encoding');
  });
  t.mock.method(globalThis, 'fetch', async () => ({ok: false, status: 403, text: async () => JSON.stringify({error: 'Accès refusé'})}));
  await assert.rejects(api('/api/races'), /Accès refusé/);
  assert.equal(calls.mock.callCount(), 0);
});

test('a read started before the scripts serves once, then the server is asked again', async t => {
  const answer = (name: string) => new Response(JSON.stringify({name}), {headers: {ETag: `"${name}"`}});
  const fetched = t.mock.method(globalThis, 'fetch', async (path: string, options: any) =>
    answer(options.headers['If-None-Match'] || 'serveur')
  );
  const kept = {};
  globalThis.__EM_LAUNCH_READS__ = {
    '/api/races': Promise.resolve(answer('lancement')),
    '/api/participants': Promise.resolve(answer('ancien'))
  };
  assert.deepEqual(await api('/api/races', 'GET', undefined, kept), {name: 'lancement'});
  assert.equal(fetched.mock.callCount(), 0);
  // Its tag is kept like any other.
  assert.deepEqual(await api('/api/races', 'GET', undefined, kept), {name: '"lancement"'});
  dropLaunchReads();
  assert.deepEqual(await api('/api/participants'), {name: 'serveur'});
});

test('a read started too early and lost is asked again', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('{"name":"serveur"}'));
  const lost = Promise.reject(new TypeError('Load failed'));
  lost.catch(() => {});
  globalThis.__EM_LAUNCH_READS__ = {'/api/races': lost};
  assert.deepEqual(await api('/api/races'), {name: 'serveur'});
});

test('a timed-out write is never retried and warns that it may have been saved', async t => {
  const fetched = t.mock.method(globalThis, 'fetch', async () => {
    throw new DOMException('The operation timed out.', 'TimeoutError');
  });
  await assert.rejects(api('/api/races', 'POST', {name: 'Test'}), /n’a peut-être pas été enregistrée/);
  assert.equal(fetched.mock.callCount(), 1);
});

test('a timed-out read retries once and then falls back to XHR', async t => {
  const fetched = t.mock.method(globalThis, 'fetch', async () => {
    throw new DOMException('The operation timed out.', 'TimeoutError');
  });
  const originalXhr = globalThis.XMLHttpRequest;
  let xhrCalls = 0;
  class FakeXHR {
    status = 200;
    responseText = '{"ok":true}';
    timeout = 0;
    withCredentials = false;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    ontimeout: (() => void) | null = null;
    open() {}
    setRequestHeader() {}
    send() {
      xhrCalls++;
      this.onload?.();
    }
  }
  globalThis.XMLHttpRequest = FakeXHR as unknown as typeof XMLHttpRequest;
  t.after(() => {
    globalThis.XMLHttpRequest = originalXhr;
  });
  assert.deepEqual(await api('/api/races', 'GET'), {ok: true});
  assert.equal(fetched.mock.callCount(), 2);
  assert.equal(xhrCalls, 1);
});
