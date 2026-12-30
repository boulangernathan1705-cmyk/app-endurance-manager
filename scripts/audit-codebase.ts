import {CAR_BRAND_LOGOS} from '../shared/car-brands.ts';
import {CATEGORY_EMOJI_NAMES} from '../server/discord-weekly-format.ts';
import {MEMO_CAR_IMAGE_IDS} from '../shared/memo-links.ts';
import {access, readdir, readFile, stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {extname, relative, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const ignored = new Set(['.git', '.claude', 'node_modules', 'public']);
const textExtensions = new Set(['.js', '.mjs', '.cjs', '.ts', '.css', '.html', '.md', '.json', '.jsonc', '.sql', '.yml', '.yaml']);
const assetExtensions = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg', '.gif']);
const LARGE_FILE_BYTES = 40_000;

async function walk(dir: string): Promise<string[]> {
  const entries = await readdir(dir, {withFileTypes: true});
  const files: string[] = [];
  for (const entry of entries) {
    if (ignored.has(entry.name)) continue;
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(full)));
    else files.push(full);
  }
  return files;
}

async function readable(path: string) {
  try {
    return await readFile(path, 'utf8');
  } catch {
    return '';
  }
}

async function exists(path: string) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

const files = await walk(root);
const rows = [];
for (const file of files) {
  const info = await stat(file);
  rows.push({path: relative(root, file).replaceAll('\\', '/'), size: info.size, ext: extname(file).toLowerCase(), file});
}

const large = rows.filter(item => textExtensions.has(item.ext) && item.size >= LARGE_FILE_BYTES).sort((a, b) => b.size - a.size);
const textRows = rows.filter(item => textExtensions.has(item.ext));
const searchable = await Promise.all(textRows.map(async item => ({...item, content: await readFile(item.file, 'utf8')})));
const allText = searchable.map(item => item.content).join('\n');
const assets = rows.filter(item => assetExtensions.has(item.ext));

const warnings = [];
const catalogPath = resolve(root, 'shared/catalog.ts');
const {CATEGORIES, EVENT_TYPES, CIRCUITS, CIRCUIT_IDS, categories, CARS, GAME_CATALOGS, GAME_IDS, EVENT_SIMS, eventLogoName} = await import(
  pathToFileURL(catalogPath).href + `?audit=${Date.now()}`
);

const eventAccessLogos = [
  ...EVENT_SIMS.flatMap((sim: {id: string}) =>
    ['open', 'safe'].map(access => `images/event-access/${eventLogoName({sim: sim.id, access})}.png`)
  ),
  ...GAME_IDS.flatMap((sim: string) => [
    `images/event-access/${eventLogoName({sim, type: 'TONDEUZ TRAINING'})}.png`,
    `images/event-access/endurance-${sim}.png`
  ])
];
const dynamicAssets = new Set([
  ...CAR_BRAND_LOGOS.map(logo => `images/brands/${logo}.webp`),
  ...CATEGORY_EMOJI_NAMES.map(name => `images/discord-emojis/${name.slice(3)}.png`),
  ...MEMO_CAR_IMAGE_IDS.map(id => `images/memo-cars/${id}.webp`),
  ...eventAccessLogos,
  ...[180, 192, 512].map(size => `images/app-icon-${size}.png`)
]);
for (const asset of dynamicAssets) {
  if (!(await exists(resolve(root, asset)))) warnings.push(`Asset dynamique manquant : ${asset}`);
}
const unusedAssets = assets.filter(item => {
  if (dynamicAssets.has(item.path) || item.path.startsWith('tests/visual/__screenshots__/')) return false;
  const relativeAsset = item.path.replace(/^images\//, '');
  const basename = relativeAsset.split('/').at(-1)!;
  return !allText.includes(relativeAsset) && !allText.includes(basename);
});

if (!CATEGORIES.length || new Set(CATEGORIES).size !== CATEGORIES.length)
  warnings.push('Le catalogue contient des catégories absentes ou dupliquées.');
if (CATEGORIES.some((category: string) => !categories[category] || !Array.isArray(CARS[category])))
  warnings.push('Chaque catégorie doit avoir un style et une liste de voitures.');
if (!Object.keys(EVENT_TYPES).length) warnings.push('Aucun type d’événement n’est défini.');
if (new Set(CIRCUIT_IDS).size !== CIRCUIT_IDS.length) warnings.push('Les identifiants de circuits ne sont pas uniques.');
if (!GAME_CATALOGS?.lmu || !GAME_CATALOGS?.iracing) warnings.push('Les catalogues LMU et iRacing doivent tous les deux être définis.');

for (const [game, catalog] of Object.entries<any>(GAME_CATALOGS || {})) {
  const gameCategories = Object.keys(catalog.categories || {});
  if (!gameCategories.length) warnings.push(`Le catalogue ${game} ne contient aucune catégorie.`);
  if (gameCategories.some(category => !Array.isArray(catalog.cars?.[category])))
    warnings.push(`Chaque catégorie ${game} doit avoir une liste de voitures.`);
  const ids = (catalog.circuits || []).map((circuit: any) => circuit.id);
  if (!ids.length || new Set(ids).size !== ids.length) warnings.push(`Les circuits ${game} sont absents ou dupliqués.`);
}

for (const circuit of CIRCUITS) {
  try {
    await access(resolve(root, 'images/circuits', circuit.file));
  } catch {
    warnings.push(`Image de circuit manquante : ${circuit.id} -> ${circuit.file}`);
  }
}

const app = searchable.find(item => item.path === 'app.ts')?.content || '';
const appCore = searchable.find(item => item.path === 'front/app/core.ts')?.content || '';
const worker = searchable.find(item => item.path === 'server/worker.ts')?.content || '';
const workerCore = searchable.find(item => item.path === 'server/core.ts')?.content || '';
const gameTemplate = searchable.find(item => item.path === 'game.html')?.content || '';
const hub = searchable.find(item => item.path === 'index.html')?.content || '';
const accountMenu = searchable.find(item => item.path === 'front/account-menu.ts')?.content || '';
const trustPage = searchable.find(item => item.path === 'privacy.html')?.content || '';
if (!app.includes('./front/app/actions.ts')) warnings.push('app.ts doit rester le point d’entrée de la base front modulaire.');
if (!appCore.includes('../../shared/catalog.ts')) warnings.push('La base front commune n’utilise pas le catalogue partagé.');
if (!appCore.includes('../schedule.ts')) warnings.push('La base front commune n’utilise pas le module de calendrier partagé.');
if (!hub.includes('href="/lmu/"') || !hub.includes('href="/iracing/"'))
  warnings.push('Le portail doit proposer les espaces LMU et iRacing.');
if (!gameTemplate.includes('/front/game-context.js') || !gameTemplate.includes('/app.js'))
  warnings.push('Le gabarit de jeu doit charger le contexte puis l’application partagée.');
const rootCss = searchable.find(item => item.path === 'styles.css')?.content || '';
if (!rootCss.includes('/styles/foundation.css') || !rootCss.includes('/styles/application.css'))
  warnings.push('Les feuilles CSS modulaires ne sont pas chargées dans le bon point d’entrée.');
if (!worker.includes("from '../shared/catalog.ts'") && !workerCore.includes("from '../shared/catalog.ts'")) {
  warnings.push('Le serveur n’utilise pas le catalogue partagé.');
}

/* Réputation / sécurité : empêcher les régressions les plus susceptibles de déclencher
   des alertes navigateur ou de fragiliser l’authentification. */
const executableSources = searchable.filter(
  item => ['.js', '.mjs', '.cjs', '.ts'].includes(item.ext) && item.path !== 'scripts/audit-codebase.ts'
);
for (const item of executableSources) {
  if (/\beval\s*\(/.test(item.content)) warnings.push(`Exécution dynamique interdite (eval) : ${item.path}`);
  if (/\bnew\s+Function\s*\(/.test(item.content)) warnings.push(`Exécution dynamique interdite (Function) : ${item.path}`);
  if (/document\.write\s*\(/.test(item.content)) warnings.push(`document.write interdit : ${item.path}`);
}
for (const item of searchable.filter(item => item.ext === '.html')) {
  if (/type\s*=\s*["']password["']/i.test(item.content))
    warnings.push(`Champ mot de passe détecté alors que l’authentification doit rester Discord OAuth : ${item.path}`);
}
const insecureReferences = searchable
  .filter(item => ['.html', '.js', '.mjs', '.cjs', '.ts'].includes(item.ext))
  .flatMap(item => [...item.content.matchAll(/http:\/\/[^\s"'`<)]+/g)].map(match => ({path: item.path, url: match[0]})))
  .filter(item => !['http://www.sitemaps.org/schemas/sitemap/0.9', 'http://www.w3.org/2000/svg'].includes(item.url))
  // The local development server (wrangler dev) has no HTTPS; the Worker accepts http only for localhost too.
  .filter(item => !/^http:\/\/localhost(?::\d+)?(?:\/|$)/.test(item.url));
for (const item of insecureReferences) warnings.push(`Référence HTTP non chiffrée : ${item.path} -> ${item.url}`);
const oauth = searchable.find(item => item.path === 'server/discord-oauth.ts')?.content || '';
if (!oauth.includes("scope:'identify'") && !oauth.includes("scope: 'identify'"))
  warnings.push('Discord OAuth doit rester limité au scope identify.');
if (!workerCore.includes("const COOKIE_SESSION = '__Host-em_session'"))
  warnings.push('Le cookie de session doit conserver le préfixe __Host-.');
if (!workerCore.includes('HttpOnly; Secure; SameSite=Lax'))
  warnings.push('Les cookies sensibles doivent rester HttpOnly, Secure et SameSite=Lax.');
if (!accountMenu.includes('aucun mot de passe transmis à Endurance Manager'))
  warnings.push('La connexion Discord doit expliquer visiblement qu’aucun mot de passe n’est transmis au site.');
if (!trustPage.includes('Discord OAuth') || !trustPage.includes('ne demande, ne reçoit et ne stocke jamais ton mot de passe Discord'))
  warnings.push('La page publique de confiance doit expliquer clairement Discord OAuth et l’absence de collecte de mot de passe.');

const wrangler = await readable(resolve(root, 'wrangler.jsonc'));
const wranglerProd = await readable(resolve(root, 'wrangler.prod.jsonc'));
// Production (communities platform): the site's pages go through the Worker, which reads the community from the
// address (<slug>.endurance-manager.app, unknown one: 404 page) and serves the files through ASSETS.
const prodRoutes = (() => {
  try {
    return JSON.parse(wranglerProd.replace(/^\s*\/\/.*$/gm, '')).assets?.run_worker_first;
  } catch {
    return null;
  }
})();
// The static files (scripts, styles, images) skip it: served directly, free and outside the daily quota.
const pagesThroughWorker = (routes: string) =>
  Array.isArray(routes) &&
  routes.includes('/*') &&
  routes.every(route => route === '/*' || /^!\/(?:front|shared|images)\/\*$|^!\/[\w-]+\.(?:js|css)$/.test(route));
// Production lists its pages instead of /*: an unknown address gets public/404.html without waking the Worker.
const prodPages =
  Array.isArray(prodRoutes) &&
  !prodRoutes.includes('/*') &&
  ['/', '/api/*', '/lmu*', '/iracing*'].every(route => prodRoutes.includes(route)) &&
  /"not_found_handling"\s*:\s*"404-page"/.test(wranglerProd);
if (!prodPages)
  warnings.push('En production, les pages du site passent par le Worker et les adresses inconnues reçoivent 404.html sans lui.');
if (!/"binding"\s*:\s*"ASSETS"/.test(wranglerProd)) warnings.push('En production, la page d’accueil a besoin du binding ASSETS.');
if (!/"minify"\s*:\s*true/.test(wrangler) || !/"minify"\s*:\s*true/.test(wranglerProd))
  warnings.push('Wrangler doit minifier le Worker avant déploiement.');
// Dev: every page goes through the Worker to add the "version de test" banner and noindex.
const devSite = /"SITE_ENV"\s*:\s*"development"/.test(wrangler);
const devRoutes = (() => {
  try {
    return JSON.parse(wrangler.replace(/^\s*\/\/.*$/gm, '')).assets?.run_worker_first;
  } catch {
    return null;
  }
})();
if (devSite && !(/"binding"\s*:\s*"ASSETS"/.test(wrangler) && pagesThroughWorker(devRoutes)))
  warnings.push('Le dev (SITE_ENV=development) doit passer toutes les pages par le Worker avec le binding ASSETS.');
if (!devSite && !wrangler.includes('"/api/*"'))
  warnings.push('Cloudflare doit exécuter le Worker en priorité uniquement sur les routes /api/*.');
if (/"SITE_ENV"/.test(wranglerProd))
  warnings.push('SITE_ENV est réservé au site dev : la production ne doit pas afficher le bandeau de test.');
if (!wranglerProd.includes('"APP_ORIGIN": "https://endurance-manager.app"'))
  warnings.push('La production doit conserver endurance-manager.app comme origine canonique HTTPS.');

const publicDir = resolve(root, 'public');
const publicCss = await readable(resolve(publicDir, 'app.css'));
const cssHash = createHash('sha256').update(publicCss).digest('hex').slice(0, 24);
const versionedCssPath = 'assets/css/app-' + cssHash + '.css';
const publicHeaders = await readable(resolve(publicDir, '_headers'));
const publicRobots = await readable(resolve(publicDir, 'robots.txt'));
const publicSitemap = await readable(resolve(publicDir, 'sitemap.xml'));
const publicSecurity = await readable(resolve(publicDir, '.well-known/security.txt'));
const builtPages = [
  ['accueil', resolve(publicDir, 'index.html')],
  ['LMU', resolve(publicDir, 'lmu/index.html')],
  ['iRacing', resolve(publicDir, 'iracing/index.html')]
];
for (const [label, path] of builtPages) {
  const page = await readable(path);
  if (!page) {
    warnings.push(`Le build ${label} est absent. Lance npm run build:workers avant l’audit strict.`);
    continue;
  }
  const stylesheetLinks = page.match(/<link\b[^>]*\brel=["']stylesheet["'][^>]*>/gi) || [];
  if (
    stylesheetLinks.length !== 1 ||
    !stylesheetLinks[0].includes('href="/' + versionedCssPath + '"') ||
    !stylesheetLinks[0].includes('data-em-css-fallback="/app.css"')
  )
    warnings.push(`Le build ${label} doit charger une seule feuille commune versionnée, avec secours /app.css.`);
  if (!/<meta\s+name=["']description["']/i.test(page)) warnings.push(`Le build ${label} doit exposer une description publique claire.`);
}
if (!publicCss.trim()) warnings.push('Le bundle public/app.css est absent ou vide.');
if ((await readable(resolve(publicDir, versionedCssPath))) !== publicCss)
  warnings.push('Le CSS versionné doit correspondre octet pour octet au CSS commun.');
// One address for the common stylesheet on every page: another one would download it a second time.
// tdz.html has its own look and loads its own stylesheet only.
for (const name of await readdir(publicDir)) {
  if (!name.endsWith('.html') || ['404.html', 'offline.html', 'tdz.html'].includes(name)) continue;
  const page = await readable(resolve(publicDir, name));
  if (!page.includes(`href="/${versionedCssPath}" data-em-css-fallback="/app.css"`) || page.includes('href="/app.css"'))
    warnings.push(`Le build ${name} doit charger la feuille commune versionnée.`);
}
// Every page runs its bundled scripts (scripts/bundle.ts), and none of the browser-test addresses is published.
for (const name of ['index.html', 'lmu/index.html', 'members.html', 'mur.html', 'privacy.html']) {
  const page = await readable(resolve(publicDir, name));
  if ((page.match(/<script type="module"/g) || []).length !== 1 || !/<script type="module" src="\/assets\/js\/page-[\w-]+\.js">/.test(page))
    warnings.push(`Le build ${name} doit charger un seul script regroupé.`);
}
for (const folder of ['front', 'shared'])
  if ((await readdir(resolve(publicDir, folder), {recursive: true}).catch(() => [])).some(name => name.endsWith('.mjs')))
    warnings.push(
      `Le build publie encore des modules un par un dans ${folder}/ (tests du navigateur, LOCAL_HTTP=1 ?) : ne pas le publier.`
    );
const adminCss = await readable(resolve(publicDir, 'page-admin.css'));
if (publicCss.includes('/* styles/admin.css */') || !adminCss.includes('/* styles/admin.css */'))
  warnings.push('Les styles administration doivent rester dans page-admin.css.');
for (const name of ['members.html', 'charte.html']) {
  const page = await readable(resolve(publicDir, name));
  if (!/href="\/assets\/css\/page-admin-[a-f0-9]{24}\.css"/.test(page))
    warnings.push(`Le build ${name} doit charger les styles administration.`);
}
for (const name of ['index.html', 'lmu/index.html', 'iracing/index.html', 'events/index.html', 'help.html']) {
  const page = await readable(resolve(publicDir, name));
  if (page.includes('/page-admin')) warnings.push(`Le build ${name} ne doit pas charger les styles administration.`);
}
const residualImports = publicCss.split(/\r?\n/).filter(line => /^\s*@import\s+url\(/i.test(line));
if (residualImports.length)
  warnings.push(`public/app.css contient encore de vrais imports CSS : ${residualImports.slice(0, 5).join(' | ')}`);
if (await exists(resolve(publicDir, 'styles'))) warnings.push('Le dossier CSS source ne doit pas être publié séparément dans public/.');
if (await exists(resolve(publicDir, 'styles.css')))
  warnings.push('styles.css est une source de build et ne doit pas être publié séparément.');
if (await exists(resolve(publicDir, 'shared/relay-pass.ts'))) warnings.push('Le module de signature du relais doit rester côté serveur.');
// Only content-versioned circuit artwork, approved static image directories/banners, immutable fonts and fingerprinted assets may override the native static cache.
const circuitCacheBlock = /^\/images\/endurance\/\*\r?\n  ! Cache-Control\r?\n  Cache-Control: public, max-age=2592000\r?\n(?=\r?\n|$)/m;
const staticImageCacheBlocks = [
  /^\/images\/brands\/\*\r?\n  ! Cache-Control\r?\n  Cache-Control: public, max-age=2592000\r?\n(?=\r?\n|$)/m,
  /^\/images\/memo-cars\/\*\r?\n  ! Cache-Control\r?\n  Cache-Control: public, max-age=2592000\r?\n(?=\r?\n|$)/m,
  /^\/images\/category-small\/\*\r?\n  ! Cache-Control\r?\n  Cache-Control: public, max-age=2592000\r?\n(?=\r?\n|$)/m,
  /^\/images\/endurance-manager-banner\.webp\r?\n  ! Cache-Control\r?\n  Cache-Control: public, max-age=2592000\r?\n(?=\r?\n|$)/m,
  /^\/images\/endurance-manager-banner-mobile\.webp\r?\n  ! Cache-Control\r?\n  Cache-Control: public, max-age=2592000\r?\n(?=\r?\n|$)/m
];
const fontCacheBlock =
  /^\/images\/fonts\/\*\r?\n  ! Cache-Control\r?\n  Cache-Control: public, max-age=2592000, immutable\r?\n(?=\r?\n|$)/m;
const cssCacheBlock = /^\/assets\/css\/\*\r?\n  ! Cache-Control\r?\n  Cache-Control: public, max-age=2592000, immutable\r?\n(?=\r?\n|$)/m;
const jsCacheBlock = /^\/assets\/js\/\*\r?\n  ! Cache-Control\r?\n  Cache-Control: public, max-age=2592000, immutable\r?\n(?=\r?\n|$)/m;
if (!fontCacheBlock.test(publicHeaders)) warnings.push('Cache polices statiques manquant ou invalide.');
if (!cssCacheBlock.test(publicHeaders)) warnings.push('Cache CSS versionné manquant ou invalide.');
if (!jsCacheBlock.test(publicHeaders)) warnings.push('Cache des scripts regroupés manquant ou invalide.');
const uncheckedHeaders = [circuitCacheBlock, ...staticImageCacheBlocks, fontCacheBlock, cssCacheBlock, jsCacheBlock].reduce(
  (text, pattern) => text.replace(pattern, ''),
  publicHeaders
);
if (/^\s*!?\s*Cache-Control:/im.test(uncheckedHeaders))
  warnings.push('Le cache statique hors ressources versionnées doit rester géré par Workers Static Assets et ses ETag natifs.');
if (await exists(resolve(publicDir, 'assets/css'))) {
  const files = await readdir(resolve(publicDir, 'assets/css'));
  for (const file of files) {
    const [, name, hash] = /^(app|page-[a-z-]+)-([a-f0-9]{24})\.css$/.exec(file) || [];
    const css = await readable(resolve(publicDir, 'assets/css', file));
    if (
      !name ||
      createHash('sha256').update(css).digest('hex').slice(0, 24) !== hash ||
      css !== (await readable(resolve(publicDir, `${name}.css`)))
    )
      warnings.push(`Le dossier de cache CSS ne doit contenir que des feuilles identifiées par leur contenu : ${file}.`);
  }
}
const requiredHeaderFragments = [
  "Content-Security-Policy: default-src 'self'",
  "script-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  'Strict-Transport-Security: max-age=63072000; includeSubDomains',
  'X-Content-Type-Options: nosniff',
  'Referrer-Policy: no-referrer',
  'X-Frame-Options: DENY',
  'Permissions-Policy:',
  'Cross-Origin-Opener-Policy: same-origin',
  'Cross-Origin-Resource-Policy: same-site'
];
for (const fragment of requiredHeaderFragments)
  if (!publicHeaders.includes(fragment)) warnings.push(`En-tête de sécurité manquant dans le build : ${fragment}`);
if (!publicRobots.includes('Disallow: /api/') || !publicRobots.includes('Sitemap: https://endurance-manager.app/sitemap.xml'))
  warnings.push('robots.txt doit exclure les API et déclarer le sitemap canonique.');
if (!publicSitemap.includes('https://endurance-manager.app/privacy.html'))
  warnings.push('Le sitemap doit référencer la page publique Confidentialité.');
if (!publicSecurity.includes('Canonical: https://endurance-manager.app/.well-known/security.txt'))
  warnings.push('security.txt doit déclarer son URL canonique.');
if (!publicSecurity.includes('Policy: https://endurance-manager.app/privacy.html#security'))
  warnings.push('security.txt doit renvoyer vers la politique de sécurité publique.');
if (!(await exists(resolve(publicDir, 'privacy.html')))) warnings.push('La page publique Confidentialité doit être publiée.');

console.log('=== Audit App Endurance Manager ===');
console.log(`Fichiers analysés : ${rows.length}`);
console.log(`Fichiers texte >= ${Math.round(LARGE_FILE_BYTES / 1000)} Ko : ${large.length}`);
for (const item of large) console.log(`  - ${item.path}: ${(item.size / 1024).toFixed(1)} KiB`);
console.log(`Assets potentiellement inutilisés : ${unusedAssets.length}`);
for (const item of unusedAssets) console.log(`  - ${item.path}`);
if (warnings.length) {
  console.log('Incohérences détectées :');
  for (const warning of warnings) console.log(`  - ${warning}`);
} else {
  console.log('Catalogues, build Cloudflare, réputation publique et garde-fous sécurité : OK.');
}

if (process.argv.includes('--strict') && warnings.length) process.exitCode = 1;
