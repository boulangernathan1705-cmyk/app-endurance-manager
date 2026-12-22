// Vérification TypeScript du code (npm run typecheck). Le code existant a des signalements connus, comptés par
// fichier et par type dans typecheck-baseline.json : ils peuvent baisser, jamais augmenter, même avec --update.
// Un fichier converti (.ts) passe en plus le contrôle strict, sans aucun signalement.
// Le navigateur (tsconfig.json) et le serveur (server/tsconfig.json) sont contrôlés à part : utiliser d'un côté ce
// qui n'existe que de l'autre est refusé.
// Après une baisse : npm run typecheck -- --update
import {spawn} from 'node:child_process';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname, join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const baselineFile = join(root, 'scripts/typecheck-baseline.json');
const sum = counts => Object.values(counts).reduce((total, count) => total + count, 0);

export function parseReports(output) {
  return [...output.matchAll(/^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/gm)]
    .map(([text, file, line, column, code, message]) => ({text, key: `${file.replaceAll('\\', '/')} ${code}`, line, column, message}));
}

export function countReports(reports) {
  const counts = {};
  for (const {key} of reports) counts[key] = (counts[key] || 0) + 1;
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => (a < b ? -1 : 1)));
}

export function compareCounts(counts, baseline) {
  const keys = [...new Set([...Object.keys(counts), ...Object.keys(baseline)])];
  return {
    worse: keys.filter(key => (counts[key] || 0) > (baseline[key] || 0)),
    better: keys.filter(key => (counts[key] || 0) < (baseline[key] || 0))
  };
}

function check(project, ...options) {
  const tsc = join(dirname(createRequire(import.meta.url).resolve('typescript/package.json')), 'bin/tsc');
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [tsc, '--pretty', 'false', '-p', join(root, project), ...options], {cwd: root});
    let output = '';
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', text => { output += text; });
    child.on('error', reject).on('close', status => {
      const reports = parseReports(output);
      // tsc a échoué sans signalement lisible (réglage invalide, installation incomplète) : ne jamais dire « OK ».
      if (status !== 0 && !reports.length) reject(new Error(output || `tsc : ${status}`));
      else resolve(reports);
    });
  });
}

async function run() {
  const [reports, browser, server] = await Promise.all([check('.'), check('.', '--strict'), check('server')]);
  const strict = [...browser.filter(report => /\.ts TS\d+$/.test(report.key)), ...server];
  if (strict.length) {
    console.error('TypeScript : un fichier converti doit passer le contrôle strict.');
    for (const report of strict) console.error(`  ${report.text}`);
    return 1;
  }
  const counts = countReports(reports);
  const baseline = existsSync(baselineFile) ? JSON.parse(readFileSync(baselineFile, 'utf8')) : {};
  const {worse, better} = compareCounts(counts, baseline);
  if (worse.length) {
    console.error('TypeScript : nouveaux signalements à corriger.');
    for (const key of worse) {
      console.error(`\n${key} : ${counts[key]} au lieu de ${baseline[key] || 0}. Le nouveau est dans cette liste :`);
      for (const report of reports.filter(report => report.key === key)) console.error(`  ${report.text}`);
    }
    return 1;
  }
  if (process.argv.includes('--update')) {
    writeFileSync(baselineFile, JSON.stringify(counts, null, 2) + '\n');
    console.log(`TypeScript : ${reports.length} signalements connus enregistrés.`);
    return 0;
  }
  console.log(`TypeScript : aucun nouveau signalement (${reports.length} connus).`);
  if (better.length) console.log(`${sum(baseline) - reports.length} de moins qu'avant : lancer « npm run typecheck -- --update » pour l'enregistrer.`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await run();
