// Le navigateur ne lit que le JavaScript : la construction retire les types des fichiers .ts et les sert en .mjs.
// Les adresses publiques ne changent donc pas quand un fichier est converti. Ces quelques scripts gardent leur adresse
// d'origine en .js (pages, installation de l'application, wrangler.jsonc).
import {readdir, readFile, rm, writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {join} from 'node:path';

const scripts = /(?:^|\/)(?:app|crew-builder|help|sw|compat|game-context)$/;
const publicExtension = (path: string) => (scripts.test(path) ? '.js' : '.mjs');
const importPattern = /(\b(?:from|import)\s*\(?\s*)(['"])((?:\.{1,2})?\/[^'"\n]+)\.ts(\?[^'"\n]*)?\2/g;

export const publicImports = (source: string) =>
  source.replace(
    importPattern,
    (_, keyword, quote: string, path: string, query = '') => `${keyword}${quote}${path}${publicExtension(path)}${query}${quote}`
  );
export const toJavaScript = (source: string) => publicImports(stripTypeScriptTypes(source, {mode: 'strip'}));

export async function publishModules(folder: string) {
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
    const path = file.slice(0, -3),
      target = path + publicExtension(path.replaceAll('\\', '/'));
    if (existsSync(target)) throw new Error(`Deux sources pour le même fichier public : ${file} et ${target}`);
    await writeFile(target, toJavaScript(source));
    await rm(file);
  }
}
