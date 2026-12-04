/** Windows updater: runs locally after the user has stopped RELAY.
 * Git advances only the current published branch, and configuration files are
 * never overwritten intentionally. No updater endpoint is exposed over HTTP.
 */
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import console from 'node:console';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const branch = 'arena/ba6dcfb3-relay-ts';
const allowedOrigins = new Set([
  'https://github.com/boitier13/relay-ts.git',
  'https://github.com/boitier13/relay-ts',
  'git@github.com:boitier13/relay-ts.git',
  'git@github.com:boitier13/relay-ts',
]);

function run(executable, args, { capture = false, env = {} } = {}) {
  const result = spawnSync(executable, args, {
    cwd: root,
    encoding: 'utf8',
    stdio: capture ? 'pipe' : 'inherit',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env },
    windowsHide: false,
  });
  if (result.error || result.status !== 0) {
    throw new Error(`${executable} a echoue${result.error ? ` : ${result.error.message}` : ` (code ${result.status ?? 'inconnu'})`}.`);
  }
  return (result.stdout ?? '').trim();
}
function git(...args) {
  return run('git', args, { capture: true });
}
function npm(...args) {
  // Windows .cmd files require cmd.exe; arguments here are fixed, not user input.
  if (process.platform === 'win32') run('cmd.exe', ['/d', '/s', '/c', `npm ${args.join(' ')}`]);
  else run('npm', args);
}

try {
  console.log('\nRELAY - Mise a jour locale\n');
  if (!existsSync(join(root, '.git'))) throw new Error('Ce dossier ne contient pas un clone Git. Une archive ZIP seule ne permet pas la mise a jour.');
  const current = git('branch', '--show-current');
  if (current !== branch) throw new Error(`Branche incorrecte : la mise a jour attend ${branch}. Aucun changement effectue.`);
  const origin = git('remote', 'get-url', 'origin').toLowerCase();
  if (!allowedOrigins.has(origin)) throw new Error('Le depot origin ne correspond pas au depot officiel configure. Aucun changement effectue.');
  if (git('status', '--porcelain', '--untracked-files=no')) {
    throw new Error('Des fichiers suivis ont ete modifies. La mise a jour est bloquee pour ne pas ecraser ces changements.');
  }

  console.log('Recuperation des modifications depuis GitHub...');
  run('git', ['pull', '--ff-only', 'origin', branch]);

  const lockPath = join(root, 'package-lock.json');
  const lockHash = createHash('sha256').update(readFileSync(lockPath)).digest('hex');
  const marker = join(root, 'node_modules', '.relay-lock-sha256');
  const installedHash = existsSync(marker) ? readFileSync(marker, 'utf8').trim() : '';
  if (!existsSync(join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'vite.cmd' : 'vite')) || installedHash !== lockHash) {
    console.log('\nInstallation des dependances necessaires...');
    npm('ci');
    mkdirSync(dirname(marker), { recursive: true });
    writeFileSync(marker, `${lockHash}\n`);
  } else {
    console.log('\nDependances inchangees : reinstallation inutile.');
  }

  console.log('\nCompilation de RELAY...');
  npm('run', 'build');
  console.log('\nMise a jour terminee. Lancez scripts\\start-windows.cmd pour demarrer RELAY.');
} catch (error) {
  console.error(`\n[ERREUR] ${error instanceof Error ? error.message : String(error)}`);
  console.error('Vos fichiers personnels ne sont pas supprimes. Corrigez le probleme et relancez la mise a jour.');
  process.exitCode = 1;
}
