// Le navigateur ne lit que le JavaScript : la construction retire les types des fichiers .ts et les sert en .mjs.
// Les adresses publiques ne changent donc pas quand un fichier est converti.
import {readdir, readFile, rm, writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {join} from 'node:path';

const importPattern = /(\b(?:from|import)\s*\(?\s*)(['"])((?:\.{1,2})?\/[^'"\n]+)\.ts(\?[^'"\n]*)?\2/g;

export const publicImports = source => source.replace(importPattern, '$1$2$3.mjs$4$2');
export const toJavaScript = source => publicImports(stripTypeScriptTypes(source, {mode: 'strip'}));

export async function publishModules(folder) {
  const entries = await readdir(folder, {recursive: true, withFileTypes: true});
  for (const entry of entries) {
    if (!entry.isFile() || !/\.(?:ts|mjs|js)$/.test(entry.name)) continue;
    const file = join(entry.parentPath, entry.name);
    const source = await readFile(file, 'utf8');
    if (!file.endsWith('.ts')) {
      const output = publicImports(source);
      if (output !== source) await writeFile(file, output);
      continue;
    }
    const target = file.slice(0, -3) + '.mjs';
    if (existsSync(target)) throw new Error(`Deux sources pour le même fichier public : ${file} et ${target}`);
    await writeFile(target, toJavaScript(source));
    await rm(file);
  }
}
