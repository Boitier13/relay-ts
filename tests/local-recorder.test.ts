import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalRecorder, readSessionManifest } from '../src/local-recorder/experimental.js';
import { runCommand } from '../src/utils/process.js';

const ffmpeg = process.env.FFMPEG_TEST_BIN ?? '';
const ffprobe = process.env.FFPROBE_TEST_BIN ?? '';
const enabled = Boolean(ffmpeg && ffprobe);
let root = '';
let fixture = '';
let other = '';
let silent = '';
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function generate(path: string, videoSize: string, audio: boolean): Promise<void> {
  const args = ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `testsrc=size=${videoSize}:rate=10`,
    ...(audio ? ['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100'] : []),
    '-t', '12', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    ...(audio ? ['-c:a', 'aac'] : []), path];
  const result = await runCommand(ffmpeg, args, { timeoutMs: 30_000 });
  if (result.code !== 0) throw new Error(result.stderr);
}

beforeAll(async () => {
  if (!enabled) return;
  root = await mkdtemp(join(tmpdir(), 'local-recorder-'));
  fixture = join(root, 'fixture.mkv'); other = join(root, 'other.mkv'); silent = join(root, 'silent.mkv');
  await generate(fixture, '160x120', true);
  await generate(other, '320x240', true);
  await generate(silent, '160x120', false);
}, 120000);
afterAll(async () => { if (root) await rm(root, { recursive: true, force: true }); });

describe.skipIf(!enabled)('enregistreur local expérimental avec FFmpeg réel', () => {
  it('pause et reprise produisent une seule vidéo MKV avec image et son', async () => {
    const destination = join(root, 'one'); await mkdir(destination);
    const recorder = new LocalRecorder({ root: destination, ffmpeg, ffprobe, resolve: async () => ({ input: fixture, realTime: true }) });
    const started = await recorder.create('@example', '360p');
    await wait(1700);
    const session = recorder.get(started.id);
    expect((await session.pause()).state).toBe('paused');
    await session.resume(); await wait(1700);
    const finished = await session.stop();
    expect(finished.state).toBe('finished');
    expect(finished.parts).toBe(2);
    expect(finished.output?.endsWith('.mkv')).toBe(true);
    expect((await stat(finished.output!)).size).toBeGreaterThan(0);
    const files = await readdir(join(destination, 'videos', 'createur-example-videos'));
    expect(files.filter((name) => name.endsWith('.mkv'))).toHaveLength(1);
    const inspected = await runCommand(ffprobe, ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'json', finished.output!]);
    expect(inspected.stdout).toContain('video'); expect(inspected.stdout).toContain('audio');
    expect(await readSessionManifest(destination, started.id)).toMatchObject({ state: 'finished', parts: 2 });
  }, 30000);

  it('refuse une partie sans son et conserve le dossier de récupération', async () => {
    const destination = join(root, 'no-audio');
    const recorder = new LocalRecorder({ root: destination, ffmpeg, ffprobe, resolve: async () => ({ input: silent, realTime: true }) });
    const started = await recorder.create('example', '480p');
    await wait(1000);
    const session = recorder.get(started.id);
    expect(['interrupted', 'starting']).toContain(session.snapshot().state);
    await expect(session.stop()).rejects.toThrow();
    expect(session.snapshot().output).toBeNull();
    expect(await readdir(join(destination, '.parts', started.id))).toContain('session.json');
  }, 30000);

  it('refuse de fusionner des formats différents et préserve les deux parties', async () => {
    let call = 0;
    const destination = join(root, 'mismatch');
    const recorder = new LocalRecorder({ root: destination, ffmpeg, ffprobe, resolve: async () => ({ input: call++ === 0 ? fixture : other, realTime: true }) });
    const started = await recorder.create('example', '360p');
    await wait(1600); const session = recorder.get(started.id);
    await session.pause(); await session.resume(); await wait(1600);
    await expect(session.stop()).rejects.toThrow('compatibles');
    expect((await readdir(join(destination, '.parts', started.id))).filter((name) => /^part-.*\.mkv$/.test(name))).toHaveLength(2);
    expect(session.snapshot().output).toBeNull();
  }, 30000);

  it('limite à cinq sessions et l’arrêt d’une session ne coupe pas les autres', async () => {
    const destination = join(root, 'five');
    const recorder = new LocalRecorder({ root: destination, ffmpeg, ffprobe, resolve: async () => ({ input: fixture, realTime: true }) });
    const started = await Promise.all(Array.from({ length: 5 }, (_, index) => recorder.create(`creator${index}`, '360p')));
    await expect(recorder.create('six', '360p')).rejects.toThrow('Cinq sessions');
    await wait(1800);
    expect((await recorder.get(started[0]!.id).stop()).state).toBe('finished');
    expect(recorder.get(started[1]!.id).snapshot().state).toBe('recording');
    const replacement = await recorder.create('six', '360p');
    await wait(1600);
    expect((await recorder.get(replacement.id).stop()).state).toBe('finished');
    const rest = await Promise.all(started.slice(1).map((item) => recorder.get(item.id).stop()));
    expect(rest.every((item) => item.state === 'finished')).toBe(true);
  }, 30000);
});
