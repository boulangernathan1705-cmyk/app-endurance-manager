// Vérification TypeScript du code (npm run typecheck), sans aucun signalement : stricte pour le code du site, souple pour
// les tests, qui utilisent de fausses données. Chaque partie est contrôlée à part : utiliser d'un côté ce qui n'existe que de l'autre est refusé.
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const tsc = join(dirname(createRequire(import.meta.url).resolve('typescript/package.json')), 'bin/tsc');
// Le navigateur, le serveur avec le relais, puis les outils de construction.
const projects = ['.', 'server', 'scripts'];

const run = (project: string) =>
  new Promise<{status: number | null; output: string}>((resolve, reject) => {
    let output = '';
    const child = spawn(process.execPath, [tsc, '--pretty', 'false', '-p', join(root, project)], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'inherit']
    });
    child.stdout.on('data', data => {
      output += data;
    });
    child.on('error', reject).on('close', status => resolve({status, output}));
  });
async function check(project: string) {
  const {status, output} = await run(project);
  if (output) console.log(output.trimEnd());
  return status === 0;
}
// Les tests chargent à la fois la page et le serveur, dont les types se contredisent : seuls les signalements des
// fichiers de tests/ comptent ici, le code du site est déjà contrôlé au-dessus.
async function checkTests() {
  const {status, output} = await run('tests'),
    lines = output.split('\n').filter(line => line.includes('error TS'));
  const own = lines.filter(line => !/^(?:front|server|shared|relay)\//.test(line));
  if (own.length) console.log(own.join('\n'));
  return !own.length && (status === 0 || lines.length > 0);
}
const results = await Promise.all([...projects.map(check), checkTests()]);
if (results.every(Boolean)) console.log('TypeScript : aucun signalement.');
else process.exitCode = 1;
