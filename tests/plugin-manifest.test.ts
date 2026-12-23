import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash, generateKeyPairSync, sign, verify} from 'node:crypto';
import {checkedPluginManifest} from '../scripts/plugin-manifest.ts';

const dll = Buffer.from('DLL de test');
const served = {version: '0.5.0', size: dll.length, sha256: createHash('sha256').update(dll).digest('hex')};
const {privateKey, publicKey} = generateKeyPairSync('ec', {namedCurve: 'P-256'});

// Same envelope as tools/signature/sign.ps1 in the plugin: upper-case fingerprint, raw 64-byte signature.
function manifest(changes = {}, envelope = {}) {
  const payload = Buffer.from(
    JSON.stringify({
      product: 'EnduranceManager.SimHub',
      channel: 'stable',
      ...served,
      sha256: served.sha256.toUpperCase(),
      commit: 'abc',
      changes: [{type: 'mieux', text: 'Départ plus clair'}],
      ...changes
    })
  );
  const signature = sign('sha256', payload, {key: privateKey, dsaEncoding: 'ieee-p1363'});
  return JSON.stringify({payload: payload.toString('base64'), signature: signature.toString('base64'), cle: 'em-test', ...envelope});
}

test('manifeste signé du plugin : servi sans y toucher, la signature reste valable', () => {
  const text = manifest();
  assert.equal(checkedPluginManifest(text, served), text);
  assert.equal(checkedPluginManifest('\uFEFF' + text + '\r\n', served), text + '\r\n');
  const {payload, signature} = JSON.parse(checkedPluginManifest(text, served));
  assert.ok(
    verify('sha256', Buffer.from(payload, 'base64'), {key: publicKey, dsaEncoding: 'ieee-p1363'}, Buffer.from(signature, 'base64'))
  );
});

test('manifeste signé du plugin : refusé s’il ne décrit pas la DLL servie', () => {
  for (const changes of [
    {version: '0.4.9'},
    {size: dll.length + 1},
    {sha256: '0'.repeat(64)},
    {sha256: undefined},
    {channel: 'dev'},
    {product: 'Autre'}
  ]) {
    assert.throws(() => checkedPluginManifest(manifest(changes), served), /manifeste\.json/, JSON.stringify(changes));
  }
});

test('manifeste signé du plugin : refusé si le plugin ne saurait pas le lire', () => {
  for (const envelope of [
    {cle: ''},
    {cle: undefined},
    {signature: ''},
    {signature: 'AAAA'},
    {signature: '***'},
    {payload: undefined},
    {payload: Buffer.from('pas du JSON').toString('base64')},
    {payload: Buffer.from('null').toString('base64')}
  ]) {
    assert.throws(() => checkedPluginManifest(manifest({}, envelope), served), /manifeste\.json/, JSON.stringify(envelope));
  }
  for (const text of ['', 'null', '{']) assert.throws(() => checkedPluginManifest(text, served), /illisible/);
  assert.throws(() => checkedPluginManifest(manifest({commit: 'x'.repeat(64 * 1024)}), served), /trop gros/);
});
