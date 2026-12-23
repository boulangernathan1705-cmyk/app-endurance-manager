import test from 'node:test';
import assert from 'node:assert/strict';
import {assertPublicPlugin} from '../scripts/plugin-edition.ts';
test('site: PUBLIC only after edition split; legacy package remains compatible', () => {
  for (const version of ['0.4.3', '0.4.6']) assert.doesNotThrow(() => assertPublicPlugin({version}));
  for (const version of ['0.4.7', '0.4.8', '0.5.0', '1.0.0']) {
    assert.doesNotThrow(() => assertPublicPlugin({version, edition: 'PUBLIC'}));
    for (const edition of [undefined, 'DEV', 'dev', '']) assert.throws(() => assertPublicPlugin({version, edition}));
  }
  assert.throws(() => assertPublicPlugin({version: '0.4.3', edition: 'DEV'}));
});
