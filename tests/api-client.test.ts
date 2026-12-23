import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {api} from '../front/app/api-client.ts';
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
