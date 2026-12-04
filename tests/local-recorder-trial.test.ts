import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCommand } from '../src/utils/process.js';
import { runShortTrial, type TrialOptions, type TrialUpdate } from '../src/local-recorder/short-trial.js';

const roots: string[] = [];
const ffmpeg = process.env.FFMPEG_TEST_BIN ?? '';
const ffprobe = process.env.FFPROBE_TEST_BIN ?? '';
async function makeRoot() { const root = await mkdtemp(join(tmpdir(), 'essai-local é-')); roots.push(root); return root; }
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });

describe('essai court : sécurité', () => {
  it('refuse les pseudos incorrects et les prérequis manquants sans appeler la source', async () => {
    const root = await makeRoot(); let resolved = false;
    const options: TrialOptions = { root, handle: '../mauvais', quality: '360p', ffmpeg: 'missing', ffprobe: 'missing', ytdlp: 'missing',
      resolve: async () => { resolved = true; return { input: 'URL-SECRETE' }; }, shouldStop: async () => false, update: async () => {} };
    expect((await runShortTrial(options)).message).toContain('invalide');
    options.handle = 'ok'; expect((await runShortTrial(options)).message).toContain('FFmpeg');
    expect(resolved).toBe(false);
  });
});

describe.skipIf(!ffmpeg || !ffprobe)('essai court sur vidéo synthétique', () => {
  async function setup(audio = true) {
    const root = await makeRoot(); const fixture = join(root, 'fixture.mkv');
    const generated = await runCommand(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=10',
      ...(audio ? ['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100'] : []), '-t', '12', '-c:v', 'libx264', '-g', '10', '-preset', 'ultrafast',
      '-pix_fmt', 'yuv420p', ...(audio ? ['-c:a', 'aac'] : []), '-y', fixture], { timeoutMs: 30000 });
    expect(generated.code).toBe(0);
    const updates: TrialUpdate[] = [];
    const options: TrialOptions = { root: join(root, 'data'), handle: '@example', quality: '360p', ffmpeg, ffprobe, ytdlp: process.execPath,
      resolve: async () => ({ input: fixture, realTime: true }), shouldStop: async () => false, update: async (item) => { updates.push(item); }, durationMs: 2700, tickMs: 100 };
    return { root, options, updates };
  }

  it('finalise un seul MKV et affiche la résolution mesurée et un échantillon audio', async () => {
    const { options, updates } = await setup();
    const result = await runShortTrial(options);
    expect(result).toMatchObject({ state: 'termine', actualQuality: { width: 160, height: 120 }, audioSampleVerified: true });
    expect((await stat(result.output!)).size).toBeGreaterThan(0);
    expect(updates.map((item) => item.state)).toEqual(['preparation', 'resolution', 'capture', 'finalisation', 'termine']);
    expect(await readdir(join(options.root, 'videos', 'createur-example-videos'))).toHaveLength(1);
  }, 30000);

  it('conserve une vidéo partielle si l’utilisateur arrête le test', async () => {
    const { options } = await setup(); let started = false; let stopAt = 0;
    options.update = async (item) => { if (item.state === 'capture') { started = true; stopAt = Date.now() + 1700; } };
    options.shouldStop = async () => started && Date.now() >= stopAt;
    const result = await runShortTrial(options);
    expect(result.state).toBe('incomplet'); expect(result.output).toMatch(/\.mkv$/);
    expect(result.audioSampleVerified).toBe(true);
  }, 30000);

  it('ne publie pas une vidéo sans piste audio', async () => {
    const { options } = await setup(false);
    const result = await runShortTrial(options);
    expect(result.state).toBe('erreur'); expect(result.output).toBeNull();
    expect(await readdir(join(options.root, '.parts'))).toHaveLength(1);
  }, 30000);

  it('refuse le manque d’espace avant capture puis arrête prudemment si le disque se remplit', async () => {
    const low = await setup();
    low.options.freeBytes = async () => 10;
    expect((await runShortTrial(low.options)).message).toContain('Espace disque insuffisant');
    const active = await setup(); let startTime = 0;
    active.options.update = async (item) => { if (item.state === 'capture') startTime = Date.now(); };
    active.options.freeBytes = async () => startTime && Date.now() - startTime > 1700 ? 10 : 1024 * 1024 * 1024;
    const result = await runShortTrial(active.options);
    expect(result.state).toBe('incomplet'); expect(result.message).toContain('espace disque');
    expect(result.output).toMatch(/\.mkv$/);
  }, 30000);

  it('n’ouvre pas de capture si l’utilisateur annule pendant la résolution', async () => {
    const { options } = await setup(); let cancelled = false;
    const resolve = options.resolve;
    options.resolve = async (handle, quality) => { const result = await resolve(handle, quality); cancelled = true; return result; };
    options.shouldStop = async () => cancelled;
    const result = await runShortTrial(options);
    expect(result.state).toBe('annule'); expect(result.output).toBeNull();
    const ids = await readdir(join(options.root, '.parts'));
    const files = await readdir(join(options.root, '.parts', ids[0]!));
    expect(files.filter((f) => f.startsWith('run-'))).toHaveLength(0);
  }, 30000);

  it('tente d’arrêter FFmpeg si le suivi d’état échoue', async () => {
    const { options } = await setup(); let failed = false;
    options.update = async (item) => { if (item.state === 'capture' && !failed) { failed = true; throw new Error('secret'); } };
    const result = await runShortTrial(options);
    expect(result.state).toBe('erreur'); expect(JSON.stringify(result)).not.toContain('secret');
    const ids = await readdir(join(options.root, '.parts'));
    const manifest = JSON.parse(await readFile(join(options.root, '.parts', ids[0]!, 'session.json'), 'utf8')) as { writerPid: number | null };
    expect(manifest.writerPid).toBeNull();
  }, 30000);
});
