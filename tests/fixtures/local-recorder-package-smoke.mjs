// Windows artifact smoke test: no real TikTok access.
import process from 'node:process';
import console from 'node:console';
import { mkdtemp, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

const [bundle, ffmpeg, ffprobe] = process.argv.slice(2);
if (!bundle || !ffmpeg || !ffprobe) throw new Error('Arguments manquants');
const root = await mkdtemp(join(tmpdir(), 'test-paquet-é '));
const fixture = join(root, 'fixture.mkv');
const generation = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=10',
  '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100', '-t', '12', '-c:v', 'libx264', '-g', '10', '-preset', 'ultrafast',
  '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-y', fixture], { windowsHide: true });
assert.equal(generation.status, 0);
const { runShortTrial } = await import(pathToFileURL(join(bundle, 'dist', 'local-recorder', 'short-trial.js')).href);
const states = [];
const result = await runShortTrial({ root: join(root, 'data'), handle: 'example', quality: '360p', ffmpeg, ffprobe, ytdlp: process.execPath,
  resolve: async () => ({ input: fixture, realTime: true }), shouldStop: async () => false,
  update: async (item) => { states.push(item.state); }, durationMs: 2400, tickMs: 100 });
assert.equal(result.state, 'termine');
assert.equal(result.audioSampleVerified, true);
assert.deepEqual(result.actualQuality, { width: 160, height: 120 });
assert.ok((await stat(result.output)).size > 0);
assert.deepEqual(states, ['preparation', 'resolution', 'capture', 'finalisation', 'termine']);

// Exercise the packaged worker with no consent: it must fail without opening a live.
const id = randomUUID();
const job = join(root, 'Essai-Enregistreur', 'essais', id);
await mkdir(job, { recursive: true });
await writeFile(join(job, 'demande.json'), JSON.stringify({ handle: 'example', quality: '360p', accepted: false }));
const worker = spawnSync(process.execPath, [join(bundle, 'dist', 'local-recorder', 'short-trial-cli.js'), '--job', id],
  { env: { ...process.env, LOCALAPPDATA: root }, windowsHide: true, timeout: 15000 });
assert.equal(worker.status, 0);
const status = JSON.parse(await readFile(join(job, 'etat.json'), 'utf8'));
assert.equal(status.state, 'erreur');
assert.match(status.message, /Confirmation/);
console.log('Paquet isolé vérifié avec vidéo et son synthétiques ; aucun live réel.');
