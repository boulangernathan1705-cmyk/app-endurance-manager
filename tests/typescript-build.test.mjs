import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readdir, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {publicImports, publishModules, toJavaScript} from '../scripts/typescript.mjs';

test('les imports .ts deviennent des adresses publiques .mjs', () => {
  assert.equal(publicImports(`import {a} from './a.ts';`), `import {a} from './a.mjs';`);
  assert.equal(publicImports(`export * from "../shared/b.ts?v=2";`), `export * from "../shared/b.mjs?v=2";`);
  assert.equal(publicImports(`import '/front/c.ts';const d=()=>import('./d.ts');`), `import '/front/c.mjs';const d=()=>import('./d.mjs');`);
  assert.equal(publicImports(`const text='./a.ts';`), `const text='./a.ts';`);
});

test('les types disparaissent du code public', () => {
  const output = toJavaScript(`import type {Car} from './car.ts';\nexport const name=(car:Car):string=>car.name;\n`);
  assert.doesNotMatch(output, /Car|string/);
  assert.match(output, /export const name=\(car\s*\)\s*=>car\.name;/);
});

test('la publication ne laisse aucun .ts et refuse deux sources pour une adresse', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'em-ts-'));
  t.after(() => rm(folder, {recursive: true, force: true}));
  await mkdir(join(folder, 'app'));
  await writeFile(join(folder, 'a.ts'), 'export const a:number=1;');
  await writeFile(join(folder, 'app/b.mjs'), `import {a} from '../a.ts';`);
  await publishModules(folder);
  assert.deepEqual((await readdir(folder)).sort(), ['a.mjs', 'app']);
  assert.equal(await readFile(join(folder, 'app/b.mjs'), 'utf8'), `import {a} from '../a.mjs';`);
  await writeFile(join(folder, 'a.ts'), 'export const a=2;');
  await assert.rejects(publishModules(folder), /Deux sources/);
});
