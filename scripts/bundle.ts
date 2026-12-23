// Le JavaScript de chaque page, regroupé et réduit par esbuild : quelques fichiers /assets/js/<nom>-<empreinte>.js au
// lieu d'un fichier par module. Le nom change avec le contenu, le navigateur peut donc les garder longtemps.
// Un script à part n'est chargé que si la page en a besoin (import()), comme avant.
// Les modules un par un (/front/*.mjs, /shared/*.mjs) restent publiés : une page ouverte avant la mise en ligne les demande encore.
import {build, type Metafile, type Plugin} from 'esbuild';
import {readFile, readdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const moduleTag = /<script type="module" src="(\/[^"?]+)[^"]*"><\/script>\n?/g;
const lazyImport = /(?<![\w.$])import\(\s*((['"])[^'"\n]+\2)\s*\)/g;

export const pageModules = (html: string) => [...html.matchAll(moduleTag)].map(match => match[1]);

function pagePlugin(folder: string, groups: Map<string, string[]>): Plugin {
  return {
    name: 'pages',
    setup(api) {
      api.onResolve({filter: /^page:/}, ({path}) => ({path: path.slice(5), namespace: 'page'}));
      api.onLoad({filter: /.*/, namespace: 'page'}, ({path}) => ({
        contents: groups
          .get(path)!
          .map(url => `import ${JSON.stringify(join(folder, url))};`)
          .join('\n'),
        resolveDir: folder
      }));
      api.onResolve({filter: /^\//}, ({path}) => (path.startsWith(folder) ? undefined : {path: join(folder, path)}));
      // Un script absent (nouvelle version mise en ligne entre-temps) recharge la page : front/lazy-load.ts.
      api.onLoad({filter: /\.m?js$/, namespace: 'file'}, async ({path}) => ({
        contents: (await readFile(path, 'utf8')).replace(lazyImport, (_, url) => `lazyLoad(()=>import(${url}))`),
        loader: 'js'
      }));
    }
  };
}

function staticFiles(outputs: Metafile['outputs'], entry: string) {
  const seen = new Set([entry]);
  for (const file of seen) for (const item of outputs[file].imports) if (item.kind === 'import-statement') seen.add(item.path);
  return [...seen];
}

// `exposed` : modules que les tests du navigateur importent par leur adresse. Ils doivent recevoir le module de la page,
// pas une seconde copie : leur adresse renvoie alors au fichier regroupé. Jamais dans une vraie mise en ligne.
export async function bundlePages(folder: string, exposed: string[] = []) {
  const pages = (await readdir(folder, {recursive: true})).filter(name => name.endsWith('.html'));
  const groups = new Map<string, string[]>(),
    sources = new Map<string, {html: string; group: string}>();
  for (const page of pages) {
    const html = await readFile(join(folder, page), 'utf8'),
      modules = pageModules(html);
    if (!modules.length) continue;
    const known = [...groups].find(([, list]) => list.join() === modules.join())?.[0];
    const group =
      known ||
      page
        .replace(/\.html$/, '')
        .replace(/[\\/]index$/, '')
        .replace(/\W+/g, '-');
    groups.set(group, modules);
    sources.set(page, {html, group});
  }
  const {metafile} = await build({
    absWorkingDir: folder,
    outdir: folder,
    entryPoints: [
      ...[...groups.keys()].map(group => ({in: `page:${group}`, out: `page-${group}`})),
      ...exposed.map(url => ({in: join(folder, url), out: `module${url.replace(/\W+/g, '-')}`}))
    ],
    entryNames: 'assets/js/[name]-[hash]',
    chunkNames: 'assets/js/[name]-[hash]',
    bundle: true,
    splitting: true,
    format: 'esm',
    target: 'es2020',
    charset: 'utf8',
    minify: true,
    metafile: true,
    inject: [join(folder, 'front/lazy-load.mjs')],
    plugins: [pagePlugin(folder, groups)],
    logLevel: 'warning'
  });
  const outputOf = (entry: string) => {
    const found = Object.entries(metafile.outputs).find(([, output]) => output.entryPoint === entry);
    if (!found) throw new Error(`Script de page absent après regroupement : ${entry}`);
    return found[0];
  };
  for (const [page, {html, group}] of sources) {
    const [entry, ...others] = staticFiles(metafile.outputs, outputOf(`page:${group}`));
    const tags = [...others.map(file => `<link rel="modulepreload" href="/${file}">`), `<script type="module" src="/${entry}"></script>`];
    await writeFile(join(folder, page), html.replace(moduleTag, '').replace('</head>', `${tags.join('\n')}\n</head>`));
  }
  for (const url of exposed) await writeFile(join(folder, url), `export * from ${JSON.stringify('/' + outputOf(url.slice(1)))};\n`);
  return {pages: sources.size, files: Object.keys(metafile.outputs).length};
}

export async function testedModules(root: string) {
  const files = ['scripts/benchmark-browser.ts'];
  for (const folder of ['tests/compat', 'tests/visual'])
    files.push(...(await readdir(join(root, folder))).filter(name => name.endsWith('.ts')).map(name => join(folder, name)));
  const sources = await Promise.all(files.map(file => readFile(join(root, file), 'utf8')));
  return [
    ...new Set(sources.flatMap(source => [...source.matchAll(/import\(\s*'(\/(?:front|shared)\/[^']+\.mjs)'/g)].map(match => match[1])))
  ].sort();
}
