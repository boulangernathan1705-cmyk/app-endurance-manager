import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

test('chaque réglage Cloudflare du site est décrit dans Env (server/types.ts)', () => {
  const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  const env = read('server/types.ts').match(/export interface Env \{([\s\S]*?)\n\}/)[1];
  const described = new Set([...env.matchAll(/^  (\w+)\??:/gm)].map(match => match[1]));
  for (const file of ['wrangler.jsonc', 'wrangler.dev.jsonc', 'wrangler.prod.jsonc']) {
    const config = JSON.parse(read(file).replace(/^\s*\/\/.*$/gm, ''));
    const names = [
      config.assets.binding,
      ...config.durable_objects.bindings.map(item => item.name),
      ...config.d1_databases.map(item => item.binding),
      ...(config.ratelimits || []).map(item => item.name),
      ...Object.keys(config.vars)
    ];
    assert.deepEqual(
      names.filter(name => !described.has(name)),
      [],
      file
    );
  }
});
