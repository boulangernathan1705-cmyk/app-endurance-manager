import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {toJavaScript} from '../scripts/typescript.ts';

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

test('le code du projet est écrit en TypeScript, jamais directement en JavaScript', () => {
  const generated = new Set(['node_modules', 'public', '.wrangler', 'playwright-report', 'playwright-visual-report', 'test-results']);
  const handWritten = readdirSync(root, {withFileTypes: true})
    .filter(entry => !generated.has(entry.name) && !(entry.isDirectory() && entry.name.startsWith('.')))
    .flatMap(entry =>
      entry.isDirectory()
        ? readdirSync(join(root, entry.name), {recursive: true}).map(file => join(entry.name, String(file)))
        : [entry.name]
    )
    .filter(file => /\.(?:mjs|cjs|js|jsx)$/.test(file));
  assert.deepEqual(handWritten, []);
});

test('aucune boîte de dialogue native confirm/alert/prompt dans les pages du site', () => {
  const files = [...scripts('front'), 'app.ts', 'crew-builder.ts', 'help.ts'];
  const strip = (source: string) =>
    source.replace(
      /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/.*$/gm,
      (_match, literal: string | undefined) => (literal ? '""' : '')
    );
  const offenders = files.filter(file =>
    /(?:^|[^\w$])(?:window\.)?(?:confirm|alert|prompt)\s*\(/.test(strip(readFileSync(join(root, file), 'utf8')))
  );
  assert.deepEqual(offenders, [], 'Utilise front/confirm-dialog.ts (confirmDialog / alertDialog / promptDialog)');
});
