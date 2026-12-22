import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {toJavaScript} from '../scripts/typescript.mjs';

// Most interface tests read source text; this one makes sure every browser and worker script still parses.
const root = fileURLToPath(new URL('../', import.meta.url));
function scripts(dir) {
  return readdirSync(join(root, dir), {withFileTypes: true}).flatMap(entry => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return scripts(path);
    return /\.ts$/.test(entry.name) ? [path] : [];
  });
}

test('tous les scripts du site et du serveur sont syntaxiquement valides', () => {
  const files = [...scripts('front'), ...scripts('server'), ...scripts('shared'), 'app.ts', 'crew-builder.ts', 'help.ts', 'sw.ts'];
  assert.ok(files.length > 150);
  for (const file of files) {
    assert.doesNotThrow(() => toJavaScript(readFileSync(join(root, file), 'utf8')), `${file} ne se charge pas`);
  }
});
