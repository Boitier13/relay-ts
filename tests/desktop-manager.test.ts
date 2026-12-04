import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../scripts/desktop-manager.mjs', import.meta.url));
const roots: string[] = [];
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'blr-desktop-'));
  roots.push(root);
  mkdirSync(join(root, 'scripts')); mkdirSync(join(root, 'dist'));
  copyFileSync(source, join(root, 'scripts', 'desktop-manager.mjs'));
  writeFileSync(join(root, 'dist', 'main.js'), `
    require('node:fs').appendFileSync('started.txt', 'start\\n');
    process.send({type:'ready'});
    process.on('message', (msg) => { if (msg === 'blr-shutdown') process.exit(0); });
  `);
  const run = (arg: string) => spawnSync(process.execPath, [join(root, 'scripts', 'desktop-manager.mjs'), arg], { cwd: root, encoding: 'utf8', timeout: 10000 });
  return { root, run };
}
afterEach(() => {
  for (const root of roots.splice(0)) {
    spawnSync(process.execPath, [join(root, 'scripts', 'desktop-manager.mjs'), 'stop'], { timeout: 5000 });
    rmSync(root, { recursive: true, force: true });
  }
});
describe.skipIf(process.platform === 'win32')('desktop manager avec service simulé', () => {
  it('démarre une seule instance et l’arrête par une demande contrôlée', () => {
    const { root, run } = fixture();
    expect(run('start').status).toBe(0);
    expect(run('start').status).toBe(0);
    expect(readFileSync(join(root, 'started.txt'), 'utf8')).toBe('start\n');
    expect(existsSync(join(root, 'data', 'desktop', 'control-token'))).toBe(true);
    expect(run('stop').status).toBe(0);
  }, 15000);
  it('ne tue pas de processus inconnu si aucun gestionnaire ne répond', () => {
    const { run } = fixture();
    expect(run('stop').status).toBe(1);
  });
});
