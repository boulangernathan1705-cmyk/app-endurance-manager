import './validate-image-assets.ts';
import {mkdir, copyFile, cp, writeFile, rm, readFile, access} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {buildPitCatalogue} from './pit-catalog.ts';
import {assertPublicPlugin} from './plugin-edition.ts';
import {checkedPluginManifest} from './plugin-manifest.ts';
import {posix} from 'node:path';
import {fileURLToPath} from 'node:url';
import {changelogHtml} from './changelog.ts';
import {createCircuitPhotoVersioner, staticAssetInventory, checkStaticAssetBudget} from './static-asset-budget.ts';
import {relaySocketOrigins} from '../shared/relay-pass.ts';
import {publishModules, toJavaScript} from './typescript.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = new URL('../public/', import.meta.url);
const workers = process.argv.includes('--workers');
const versionCircuitPhoto = createCircuitPhotoVersioner(root);
const stylesheetTagPattern = /<link\b[^>]*\brel=["']stylesheet["'][^>]*>/gi;
const cssImportPattern = /@import\s+url\(\s*(["']?)([^"')]+)\1\s*\)\s*;/gi;
const cssUrlPattern = /url\(\s*(["']?)([^"')]+)\1\s*\)/gi;
const i18nScriptTag =
  '<script type="module" src="/front/i18n.mjs"></script>\n<script type="module" src="/front/language-toggle-layout.mjs"></script>';

function localAssetPath(href: string | undefined, fromPath = '') {
  const clean = String(href || '').trim();
  if (!clean || /^(?:[a-z]+:|\/\/|#)/i.test(clean)) return null;
  const pathname = clean.split(/[?#]/, 1)[0];
  const resolved = pathname.startsWith('/') ? pathname.slice(1) : posix.normalize(posix.join(posix.dirname(fromPath), pathname));
  if (!resolved || resolved === '..' || resolved.startsWith('../')) throw new Error(`Chemin asset invalide : ${href}`);
  return resolved;
}

function rewriteCssUrls(source: string, fromPath: string) {
  return source.replace(cssUrlPattern, (full: string, quote: string, href: string) => {
    if (!localAssetPath(href, fromPath)) return full;
    const match = href.match(/^([^?#]*)(.*)$/)!;
    const assetPath = localAssetPath(match[1], fromPath)!;
    return `url(${quote}/${assetPath}${versionCircuitPhoto(assetPath, match[2])}${quote})`;
  });
}

// Safe CSS minifier: strips comments and redundant whitespace while keeping strings, url(), calc() and selectors intact.
function minifyCss(source: string) {
  let out = '',
    i = 0,
    quote = '';
  while (i < source.length) {
    const ch = source[i];
    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < source.length) out += source[++i];
      else if (ch === quote) quote = '';
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      i++;
      continue;
    }
    if (ch === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      i = end === -1 ? source.length : end + 2;
      continue;
    }
    if (/\s/.test(ch)) {
      while (i + 1 < source.length && /\s/.test(source[i + 1])) i++;
      const prev = out[out.length - 1] || '',
        next = source[i + 1] || '';
      if (prev && next && !/[{}:;,]/.test(prev) && !/[{};,]/.test(next)) out += ' ';
      i++;
      continue;
    }
    if (ch === '}' && out[out.length - 1] === ';') out = out.slice(0, -1);
    out += ch;
    i++;
  }
  return out.trim();
}

async function inlineCss(path: string, stack: string[] = []) {
  if (stack.includes(path)) throw new Error(`Import CSS circulaire : ${[...stack, path].join(' -> ')}`);
  const source = await readFile(root + path, 'utf8');
  const pattern = new RegExp(cssImportPattern.source, cssImportPattern.flags);
  let output = '';
  let cursor = 0;
  for (const match of source.matchAll(pattern)) {
    output += minifyCss(rewriteCssUrls(source.slice(cursor, match.index), path));
    const importedPath = localAssetPath(match[2], path);
    if (!importedPath) throw new Error(`Import CSS externe non pris en charge dans ${path} : ${match[2]}`);
    output += `\n/* ${importedPath} */\n${await inlineCss(importedPath, [...stack, path])}\n`;
    cursor = match.index + match[0].length;
  }
  output += minifyCss(rewriteCssUrls(source.slice(cursor), path));
  return output;
}

function stylesheetPaths(source: string, sourceName: string) {
  const tags = [...source.matchAll(new RegExp(stylesheetTagPattern.source, stylesheetTagPattern.flags))];
  if (!tags.length) throw new Error(`Aucune feuille de style trouvée dans ${sourceName}.`);
  return tags.map(({0: tag}) => {
    const href = tag.match(/\bhref=["']([^"']+)["']/i)?.[1];
    const path = localAssetPath(href);
    if (!path) throw new Error(`Feuille de style non locale non prise en charge : ${href || tag}`);
    return path;
  });
}

// Classic script, so it runs before every module of the page.
const compatScriptTag = '<script src="/front/compat.js"></script>';
function injectI18n(source: string) {
  if (!source.includes('/front/compat.js')) source = source.replace(/<head>/i, `<head>\n${compatScriptTag}`);
  if (source.includes('/front/i18n.mjs') && source.includes('/front/language-toggle-layout.mjs')) return source;
  if (!source.includes('</head>')) throw new Error('Document HTML sans balise </head> pour le sélecteur de langue.');
  return source.replace('</head>', `${i18nScriptTag}\n</head>`);
}

// Each deployment gets its own id: an open page compares it with /front/version.json and reloads itself once
// a newer version is online (front/app/auto-refresh.ts).
const BUILD_ID = (process.env.WORKERS_CI_COMMIT_SHA || '').slice(0, 12) || Date.now().toString(36);
function productionHtml(source: string, stylesheets = ['/app.css']) {
  let firstStylesheet = true;
  const bundled = source.replace(new RegExp(stylesheetTagPattern.source, stylesheetTagPattern.flags), () => {
    if (!firstStylesheet) return '';
    firstStylesheet = false;
    return stylesheets
      .map(href => `<link rel="stylesheet" href="${href}"${href.startsWith('/assets/css/app-') ? ' data-em-css-fallback="/app.css"' : ''}>`)
      .join('\n');
  });
  const versioned = injectI18n(bundled).replace(
    /(src=["'])(\/front\/account-menu\.mjs|\/app\.js)(?:\?[^"']*)?(["'])/g,
    `$1$2?v=${BUILD_ID}$3`
  );
  return versioned.replace('</head>', `<meta name="em-build" content="${BUILD_ID}">\n</head>`);
}

await rm(out, {recursive: true, force: true});
await mkdir(out, {recursive: true});
await mkdir(new URL('lmu/', out), {recursive: true});
await mkdir(new URL('iracing/', out), {recursive: true});
await mkdir(new URL('events/', out), {recursive: true});
await mkdir(new URL('.well-known/', out), {recursive: true});

const sourceIndex = await readFile(root + 'index.html', 'utf8');
const sourceGame = await readFile(root + 'game.html', 'utf8');
const sourceMembers = await readFile(root + 'members.html', 'utf8');
const sourceDiagnostics = await readFile(root + 'diagnostics.html', 'utf8');
const sourceHelp = await readFile(root + 'help.html', 'utf8');
const sourceRequest = await readFile(root + 'demande-communaute.html', 'utf8');
const sourceCombos = await readFile(root + 'fiches-combo.html', 'utf8');
const sourceSimhub = await readFile(root + 'simhub.html', 'utf8');
const sourceLive = await readFile(root + 'mur-des-stands.html', 'utf8');
const sourceWall = await readFile(root + 'mur.html', 'utf8');
const sourceCharte = await readFile(root + 'charte.html', 'utf8');
// One stylesheet shared by every page (/app.css, in the browser's cache once), plus a small one for the few pages
// whose styles nothing else uses (/page-<name>.css, loaded after it). Order inside: first appearance across the
// pages, styles/ux-refresh.css (the final layer) last.
const PAGES = [
  ['index.html', sourceIndex],
  ['game.html', sourceGame],
  ['members.html', sourceMembers],
  ['diagnostics.html', sourceDiagnostics],
  ['help.html', sourceHelp],
  ['demande-communaute.html', sourceRequest],
  ['fiches-combo.html', sourceCombos],
  ['simhub.html', sourceSimhub],
  ['mur-des-stands.html', sourceLive],
  ['mur.html', sourceWall],
  ['charte.html', sourceCharte]
];
const PAGE_ONLY: Record<string, string> = {
  'styles/combos.css': 'combos',
  'styles/simhub.css': 'combos',
  'styles/live.css': 'live',
  'styles/pit-wall.css': 'wall',
  'styles/charte.css': 'charte',
  'styles/diagnostics.css': 'diagnostics',
  'help.css': 'help',
  'styles/admin.css': 'admin',
  'styles/community-request.css': 'community-request'
};
const FINAL_LAYER = 'styles/ux-refresh.css';
const pagePaths = PAGES.map(([name, source]) => stylesheetPaths(source, name));
const order = [...new Set(pagePaths.flat())].sort((a, b) => Number(a === FINAL_LAYER) - Number(b === FINAL_LAYER));
async function writeBundle(name: string, list: string[]) {
  const parts = [];
  for (const path of list) parts.push(`/* ${path} */\n${await inlineCss(path)}`);
  const css = parts.join('\n') + '\n';
  if (/^\s*@import\s+url\(/im.test(css)) throw new Error('Le bundle CSS contient encore un @import après compilation.');
  await writeFile(new URL(name, out), css);
}
await writeBundle(
  'app.css',
  order.filter(path => !PAGE_ONLY[path])
);
// Fingerprint the actual compiled bytes, not the deployment id. Keep the
// unversioned alias for older pages and a one-shot recovery on version skew.
const appCssBytes = await readFile(new URL('app.css', out));
const appCssHash = createHash('sha256').update(appCssBytes).digest('hex').slice(0, 24);
const appCssPath = `assets/css/app-${appCssHash}.css`;
await mkdir(new URL('assets/css/', out), {recursive: true});
await writeFile(new URL(appCssPath, out), appCssBytes);
for (const name of new Set(Object.values(PAGE_ONLY)))
  await writeBundle(
    `page-${name}.css`,
    order.filter(path => PAGE_ONLY[path] === name)
  );
const pageHtml = (name: string) => {
  const index = PAGES.findIndex(([page]) => page === name);
  const extra = [...new Set(pagePaths[index].map(path => PAGE_ONLY[path]).filter(Boolean))];
  const common = ['mur.html', 'mur-des-stands.html'].includes(name) ? '/app.css' : '/' + appCssPath;
  return productionHtml(PAGES[index][1], [common, ...extra.map(item => `/page-${item}.css`)]);
};
const uniqueStylesheetPaths = order;

await writeFile(new URL('index.html', out), pageHtml('index.html'));
for (const name of [
  'members.html',
  'diagnostics.html',
  'help.html',
  'demande-communaute.html',
  'fiches-combo.html',
  'simhub.html',
  'mur-des-stands.html',
  'mur.html',
  'charte.html'
])
  await writeFile(new URL(name, out), pageHtml(name));
const gameHtml = pageHtml('game.html');
await writeFile(new URL('lmu/index.html', out), gameHtml);
await writeFile(new URL('iracing/index.html', out), gameHtml);
await writeFile(new URL('events/index.html', out), gameHtml);

for (const file of ['privacy.html', 'legal.html', 'about.html', 'circuit-credits.html']) {
  const source = await readFile(root + file, 'utf8');
  await writeFile(new URL(file, out), injectI18n(source));
}
// "Nouveautés" page: its content is generated from CHANGELOG.md, the single source of the changelog.
const changelogPlaceholder = '<!-- CHANGELOG: generated from CHANGELOG.md by scripts/build.ts -->';
const changelogTemplate = await readFile(root + 'changelog.html', 'utf8');
if (!changelogTemplate.includes(changelogPlaceholder)) throw new Error('changelog.html doit contenir l’emplacement du changelog.');
await writeFile(
  new URL('changelog.html', out),
  injectI18n(changelogTemplate.replace(changelogPlaceholder, changelogHtml(await readFile(root + 'CHANGELOG.md', 'utf8'))))
);
for (const name of ['app', 'crew-builder', 'help', 'sw'])
  await writeFile(new URL(`${name}.js`, out), toJavaScript(await readFile(`${root}${name}.ts`, 'utf8')));
for (const file of ['privacy.css', 'offline.html', '404.html']) await copyFile(root + file, new URL(file, out));
await copyFile(root + 'help.css', new URL('help.css', out));
await cp(root + 'images', new URL('images/', out), {recursive: true});
const publicModuleAsset = (path: string) => !path.endsWith('.map');
await cp(root + 'front', new URL('front/', out), {recursive: true, filter: publicModuleAsset});
await writeFile(new URL('front/version.json', out), JSON.stringify({build: BUILD_ID}) + '\n');
await cp(root + 'shared', new URL('shared/', out), {
  recursive: true,
  filter: path => !/shared[\\/](?:relay-pass|types)\.(?:mjs|ts)$/.test(path) && publicModuleAsset(path)
});

for (const folder of ['front/', 'shared/']) await publishModules(fileURLToPath(new URL(folder, out)));

// The SimHub plugin (its code lives in the endurance-manager-plugin repo; each of its Releases opens a PR here that
// replaces connectors/simhub-plugin/v0/: the DLL, its plugin.json as published, the installer). Served twice:
// - /downloads/simhub/v0/: what the 0.x plugins and the Plugin SimHub page read (plugin.json kept whole, with its
//   « Ce qui change »; checked here against the DLL so a wrong pair never ships: the plugins would loop on it);
// - /downloads/simhub/: the same DLL announced as 2.99.0, so the old 2.x plugins update themselves to the 0.x once
//   (a 0.x reads only v0/ afterwards: no loop). The installer is the 0.x one in both places.
// A release signed by the plugin CI also brings manifeste.json, served as is in v0/ only (scripts/plugin-manifest.ts).
const pluginDir = root + 'connectors/simhub-plugin/v0/';
if (
  await access(pluginDir + 'EnduranceManager.SimHub.dll').then(
    () => true,
    () => false
  )
) {
  const dll = await readFile(pluginDir + 'EnduranceManager.SimHub.dll');
  const info = JSON.parse((await readFile(pluginDir + 'plugin.json', 'utf8')).replace(/^\uFEFF/, ''));
  assertPublicPlugin(info);
  const sha256 = createHash('sha256').update(dll).digest('hex');
  if (!/^\d+\.\d+\.\d+$/.test(info.version || ''))
    throw new Error('connectors/simhub-plugin/v0/plugin.json : version attendue au format 1.2.3.');
  if (info.size !== dll.length || String(info.sha256).toLowerCase() !== sha256)
    throw new Error('connectors/simhub-plugin/v0 : plugin.json ne correspond pas à la DLL (taille ou empreinte).');
  const installer = await readFile(pluginDir + 'installer.cmd', 'utf8');
  if (!installer.includes('@@SITE@@') || !installer.includes('/downloads/simhub/v0/'))
    throw new Error('L’installeur du plugin doit garder @@SITE@@ et lire /downloads/simhub/v0/.');
  for (const [folder, json] of [
    ['downloads/simhub/v0/', {...info, sha256}],
    ['downloads/simhub/', {version: '2.99.0', size: dll.length, sha256}]
  ]) {
    await mkdir(new URL(folder, out), {recursive: true});
    await writeFile(new URL(folder + 'EnduranceManager.SimHub.dll', out), dll);
    await writeFile(new URL(folder + 'installer.cmd', out), installer);
    await writeFile(new URL(folder + 'plugin.json', out), JSON.stringify(json) + '\n');
  }
  if (
    await access(pluginDir + 'manifeste.json').then(
      () => true,
      () => false
    )
  ) {
    const manifest = checkedPluginManifest(await readFile(pluginDir + 'manifeste.json', 'utf8'), {
      version: info.version,
      size: dll.length,
      sha256
    });
    await writeFile(new URL('downloads/simhub/v0/manifeste.json', out), manifest);
  }
}

// Independent static catalogue: no D1, no accounts or runtime server writes.
const pits = buildPitCatalogue(JSON.parse(await readFile(root + 'connectors/simhub-plugin/pit-catalogue.json', 'utf8')));
const pitFolder = new URL('downloads/simhub/pits/v1/', out);
await mkdir(pitFolder, {recursive: true});
await writeFile(new URL('catalogue-' + pits.manifest.sha256 + '.json', pitFolder), pits.body);
await writeFile(new URL('revision.json', pitFolder), JSON.stringify(pits.manifest) + '\n');

// Module preloads: each page lists every module its scripts import (and their own imports), so the browser
// fetches them all at once instead of discovering them one level at a time.
const staticImportPattern = /(?:^|[;\n])\s*(?:import|export)\s*(?:[\w*{}\s,$]+\s*from\s*)?['"]([^'"]+)['"]/g;
async function moduleGraph(entries: any[]) {
  const seen = new Set(),
    queue = [...entries];
  while (queue.length) {
    const url = queue.shift();
    if (seen.has(url)) continue;
    seen.add(url);
    let source;
    try {
      source = await readFile(new URL('.' + new URL(url, 'https://site.invalid').pathname, out), 'utf8');
    } catch {
      continue;
    }
    for (const [, specifier] of source.matchAll(staticImportPattern)) {
      if (!/^\.{0,2}\//.test(specifier)) continue;
      const resolved = new URL(specifier, new URL(url, 'https://site.invalid'));
      queue.push(resolved.pathname + resolved.search);
    }
  }
  for (const entry of entries) seen.delete(entry);
  return [...seen];
}
async function addModulePreloads(file: string) {
  const target = new URL(file, out);
  const html = await readFile(target, 'utf8');
  const entries = [...html.matchAll(/<script\b[^>]*\btype=["']module["'][^>]*\bsrc=["'](\/[^"']+)["'][^>]*><\/script>/g)].map(
    match => match[1]
  );
  const modules = await moduleGraph(entries);
  if (!modules.length) return;
  const links = modules.map(url => `<link rel="modulepreload" href="${url}">`).join('\n');
  await writeFile(target, html.replace('</head>', `${links}\n</head>`));
}
for (const file of [
  'index.html',
  'members.html',
  'diagnostics.html',
  'help.html',
  'demande-communaute.html',
  'fiches-combo.html',
  'simhub.html',
  'mur-des-stands.html',
  'mur.html',
  'lmu/index.html',
  'iracing/index.html',
  'events/index.html',
  'privacy.html',
  'legal.html',
  'about.html',
  'circuit-credits.html',
  'changelog.html'
])
  await addModulePreloads(file);

if (!workers) {
  await copyFile(root + 'server/worker.ts', new URL('_worker.js', out));
  await writeFile(
    new URL('_routes.json', out),
    JSON.stringify({version: 1, include: ['/api/*', '/telemetry/*'], exclude: []}, null, 2) + '\n'
  );
}

// LOCAL_HTTP=1: the browser tests run the site over http on the test machine (Safari would upgrade to https).
await writeFile(
  new URL('_headers', out),
  `/*
  Content-Security-Policy: default-src 'self'; script-src 'self'; script-src-attr 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://commons.wikimedia.org https://upload.wikimedia.org https://cdn.discordapp.com https://static-cdn.jtvnw.net https://static.twitchcdn.net; connect-src 'self'${relaySocketOrigins()
    .map(origin => ' ' + origin)
    .join(
      ''
    )}; font-src 'self' data:; media-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; frame-src 'none'; form-action 'self'; worker-src 'self'; manifest-src 'self'${process.env.LOCAL_HTTP === '1' ? '' : '; upgrade-insecure-requests'}
  Strict-Transport-Security: max-age=63072000; includeSubDomains
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Frame-Options: DENY
  Permissions-Policy: accelerometer=(), camera=(), display-capture=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()
  X-Permitted-Cross-Domain-Policies: none
  Cross-Origin-Opener-Policy: same-origin
  Cross-Origin-Resource-Policy: same-site
  X-DNS-Prefetch-Control: off

/images/endurance/*
  ! Cache-Control
  Cache-Control: public, max-age=2592000

/images/fonts/*
  ! Cache-Control
  Cache-Control: public, max-age=2592000, immutable

/assets/css/*
  ! Cache-Control
  Cache-Control: public, max-age=2592000, immutable

/members.html
  X-Robots-Tag: noindex, nofollow

/diagnostics.html
  X-Robots-Tag: noindex, nofollow

/fiches-combo.html
  X-Robots-Tag: noindex, nofollow

/simhub.html
  X-Robots-Tag: noindex, nofollow

/mur-des-stands.html
  X-Robots-Tag: noindex, nofollow

/mur.html
  X-Robots-Tag: noindex, nofollow

/mur
  X-Robots-Tag: noindex, nofollow

/charte.html
  X-Robots-Tag: noindex, nofollow

/charte
  X-Robots-Tag: noindex, nofollow

/downloads/*
  X-Robots-Tag: noindex, nofollow

https://app.endurance-manager.workers.dev/*
  X-Robots-Tag: noindex, nofollow
`
);

await writeFile(
  new URL('robots.txt', out),
  `User-agent: *
Allow: /
Disallow: /api/
Disallow: /telemetry/
Disallow: /members.html
Disallow: /diagnostics.html
Disallow: /fiches-combo.html
Disallow: /simhub.html
Disallow: /mur-des-stands.html
Disallow: /mur.html
Disallow: /mur
Disallow: /charte
Disallow: /downloads/
Sitemap: https://endurance-manager.app/sitemap.xml
`
);

await writeFile(
  new URL('sitemap.xml', out),
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="https://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://endurance-manager.app/</loc></url>
  <url><loc>https://endurance-manager.app/lmu/</loc></url>
  <url><loc>https://endurance-manager.app/iracing/</loc></url>
  <url><loc>https://endurance-manager.app/help.html</loc></url>
  <url><loc>https://endurance-manager.app/demande-communaute.html</loc></url>
  <url><loc>https://endurance-manager.app/changelog.html</loc></url>
  <url><loc>https://endurance-manager.app/about.html</loc></url>
  <url><loc>https://endurance-manager.app/legal.html</loc></url>
  <url><loc>https://endurance-manager.app/privacy.html</loc></url>
  <url><loc>https://endurance-manager.app/circuit-credits.html</loc></url>
</urlset>
`
);

await writeFile(
  new URL('.well-known/security.txt', out),
  `Contact: https://github.com/boulangernathan1705-cmyk/app-endurance-manager/issues
Expires: 2027-09-01T00:00:00.000Z
Preferred-Languages: fr, en
Canonical: https://endurance-manager.app/.well-known/security.txt
Policy: https://endurance-manager.app/about.html#security
`
);

const assetBudget = checkStaticAssetBudget(await staticAssetInventory(fileURLToPath(out)));
console.log(`Static assets: ${assetBudget.count}/20000 files; images ${(assetBudget.imageBytes / 1024 / 1024).toFixed(2)} MiB`);
for (const warning of assetBudget.warnings) console.warn(warning);
if (assetBudget.errors.length) throw new Error(assetBudget.errors.join('\n'));

console.log(
  `Build ready: public/ (${workers ? 'Workers' : 'Pages'}, accueil + LMU + iRacing + membres + diagnostics + aide + confiance, ${uniqueStylesheetPaths.length} feuilles CSS -> app.css)`
);
