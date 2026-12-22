import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {compareCounts, countReports, parseReports} from '../scripts/typecheck.mjs';

const output = `server/a.mjs(3,5): error TS2339: Property 'x' does not exist on type '{}'.
  Détail sur une deuxième ligne.
server/a.mjs(9,1): error TS2339: Property 'y' does not exist on type '{}'.
front/b.mjs(1,2): error TS2554: Expected 0 arguments, but got 1.
`;

test('les signalements TypeScript sont comptés par fichier et par type', () => {
  assert.deepEqual(countReports(parseReports(output)), {'front/b.mjs TS2554': 1, 'server/a.mjs TS2339': 2});
});

test('une hausse bloque, une baisse est seulement signalée', () => {
  const counts = countReports(parseReports(output));
  assert.deepEqual(compareCounts(counts, counts), {worse: [], better: []});
  assert.deepEqual(compareCounts(counts, {'server/a.mjs TS2339': 3}), {worse: ['front/b.mjs TS2554'], better: ['server/a.mjs TS2339']});
});

test('chaque réglage Cloudflare du site est décrit dans Env (server/types.ts)', () => {
  const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  const env = read('server/types.ts').match(/export interface Env \{([\s\S]*?)\n\}/)[1];
  const described = new Set([...env.matchAll(/^  (\w+)\??:/gm)].map(match => match[1]));
  for (const file of ['wrangler.jsonc', 'wrangler.dev.jsonc', 'wrangler.prod.jsonc']) {
    const config = JSON.parse(read(file).replace(/^\s*\/\/.*$/gm, ''));
    const names = [config.assets.binding, ...config.durable_objects.bindings.map(item => item.name), ...config.d1_databases.map(item => item.binding),
      ...(config.ratelimits || []).map(item => item.name), ...Object.keys(config.vars)];
    assert.deepEqual(names.filter(name => !described.has(name)), [], file);
  }
});
