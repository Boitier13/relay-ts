import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../scripts/update-windows.mjs', import.meta.url));
const roots: string[] = [];

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'relay-update-'));
  roots.push(root);
  const bin = join(root, 'bin');
  mkdirSync(bin); mkdirSync(join(root, 'scripts')); mkdirSync(join(root, '.git'));
  copyFileSync(source, join(root, 'scripts', 'update-windows.mjs'));
  writeFileSync(join(root, 'package-lock.json'), '{"lockfileVersion":3}\n');
  writeFileSync(join(root, '.env'), 'SECRET=unchanged\n');
  const git = `#!/bin/sh
printf 'git %s\\n' "$*" >> "$FAKE_LOG"
case "$1" in
  branch) echo "\${FAKE_BRANCH:-arena/ba6dcfb3-relay-ts}";;
  remote) echo "\${FAKE_ORIGIN:-https://github.com/Boitier13/relay-ts.git}";;
  status) test -z "$FAKE_DIRTY" || echo ' M code.js';;
  pull) test -z "$FAKE_PULL_FAILURE" || exit 1;;
esac
`;
  const npm = `#!/bin/sh
printf 'npm %s\\n' "$*" >> "$FAKE_LOG"
if [ "$1" = ci ]; then mkdir -p node_modules/.bin; touch node_modules/.bin/vite; fi
`;
  for (const [name, content] of [['git', git], ['npm', npm]] as const) {
    const path = join(bin, name); writeFileSync(path, content); chmodSync(path, 0o755);
  }
  const log = join(root, 'calls.log');
  function invoke(extra: Record<string, string | undefined> = {}) {
    return spawnSync(process.execPath, [join(root, 'scripts', 'update-windows.mjs')], {
      cwd: root, encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAKE_LOG: log, ...extra },
    });
  }
  return { root, log, invoke };
}

afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

describe.skipIf(process.platform === 'win32')('local updater safety', () => {
  it('installs only when the lock changes and preserves personal files', () => {
    const f = fixture();
    expect(f.invoke().status).toBe(0);
    expect(readFileSync(join(f.root, '.env'), 'utf8')).toBe('SECRET=unchanged\n');
    expect(f.invoke().status).toBe(0);
    let calls = readFileSync(f.log, 'utf8');
    expect(calls.match(/npm ci/g)).toHaveLength(1);
    expect(calls.match(/npm run build/g)).toHaveLength(2);
    writeFileSync(join(f.root, 'package-lock.json'), '{"lockfileVersion":3,"changed":true}\n');
    expect(f.invoke().status).toBe(0);
    calls = readFileSync(f.log, 'utf8');
    expect(calls.match(/npm ci/g)).toHaveLength(2);
    expect(calls).toContain('git pull --ff-only origin arena/ba6dcfb3-relay-ts');
  });

  it.each([
    { FAKE_BRANCH: 'main' },
    { FAKE_ORIGIN: 'https://example.invalid/other.git' },
    { FAKE_DIRTY: '1' },
    { FAKE_PULL_FAILURE: '1' },
  ])('stops safely for invalid repository, conflicts or pull errors: %j', (extra) => {
    const f = fixture();
    expect(f.invoke(extra).status).toBe(1);
    expect(readFileSync(join(f.root, '.env'), 'utf8')).toBe('SECRET=unchanged\n');
    expect(readFileSync(f.log, 'utf8')).not.toContain('npm ');
    expect(existsSync(join(f.root, 'node_modules'))).toBe(false);
  });
});
