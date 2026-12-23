import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialSessionReader} from '../front/initial-session.ts';

test('startup readers share one private response and later reads are fresh', async () => {
  let reads = 0;
  let release;
  const gate = new Promise(resolve => {
    release = resolve;
  });
  const reader = createInitialSessionReader(async () => {
    const version = ++reads;
    if (version === 1) await gate;
    return {user: {name: 'Pilote'}, crewRequests: [], version};
  });
  const app = reader('app');
  const account = reader('account');
  release();
  const [a, b] = await Promise.all([app, account]);
  assert.equal(reads, 1);
  assert.deepEqual(a, b);
  a.user.name = 'Changed locally';
  assert.equal(b.user.name, 'Pilote');
  assert.equal((await reader('app')).version, 2);
  assert.equal((await reader('app')).version, 3);
});

test('a late startup consumer can reuse the completed read once', async () => {
  let reads = 0;
  const reader = createInitialSessionReader(async () => ({version: ++reads}));
  assert.equal((await reader('app')).version, 1);
  assert.equal((await reader('account')).version, 1);
  assert.equal((await reader('app')).version, 2);
});

test('a later app refresh invalidates the unconsumed startup response', async () => {
  let reads = 0;
  const reader = createInitialSessionReader(async () => ({version: ++reads}));
  assert.equal((await reader('app')).version, 1);
  assert.equal((await reader('app')).version, 2);
  assert.equal((await reader('account')).version, 3);
});

test('a rejected initial request is not retained for a late consumer', async () => {
  let reads = 0;
  const reader = createInitialSessionReader(async () => {
    if (++reads === 1) throw Error('temporary failure');
    return {version: reads};
  });
  await assert.rejects(reader('app'), /temporary failure/);
  assert.equal((await reader('account')).version, 2);
});
