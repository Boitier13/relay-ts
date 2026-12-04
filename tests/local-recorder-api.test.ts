import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { createLocalRecorderApi, listenLocalRecorder } from '../src/local-recorder/api.js';
import { LocalRecorder } from '../src/local-recorder/experimental.js';
import { createPublicTikTokResolver } from '../src/local-recorder/tiktok-resolver.js';
import { runCommand } from '../src/utils/process.js';

const roots: string[] = [];
const token = randomBytes(32).toString('hex');
const headers = { authorization: `Bearer ${token}` };
async function root() { const dir = await mkdtemp(join(tmpdir(), 'api-enregistreur é-')); roots.push(dir); return dir; }
afterEach(async () => { await Promise.all(roots.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))); });

function failedRecorder(rootDir: string) {
  return new LocalRecorder({ root: rootDir, ffmpeg: 'missing', ffprobe: 'missing', resolve: async () => { throw new Error('URL-SECRETE'); } });
}

describe('API isolée : sécurité et validation', () => {
  it('refuse les requêtes non authentifiées, les origines et les hôtes non locaux', async () => {
    const app = createLocalRecorderApi(failedRecorder(await root()), token);
    try {
      for (const bad of [{}, { authorization: 'Bearer incorrect' }]) {
        expect((await app.inject({ method: 'GET', url: '/api/v1/sessions', headers: bad })).statusCode).toBe(401);
      }
      for (const bad of [{ ...headers, origin: 'https://attacker.example' }, { ...headers, host: 'attacker.example' }]) {
        expect((await app.inject({ method: 'GET', url: '/api/v1/sessions', headers: bad })).statusCode).toBe(403);
      }
      expect((await app.inject({ method: 'GET', url: '/api/v1/sessions', headers, remoteAddress: '10.1.2.3' })).statusCode).toBe(403);
      const result = await app.inject({ method: 'GET', url: '/api/v1/sessions', headers });
      expect(result.statusCode).toBe(200); expect(result.json()).toEqual({ sessions: [] });
      expect(result.headers['cache-control']).toBe('no-store');
      expect(result.headers['access-control-allow-origin']).toBeUndefined();
    } finally { await app.close(); }
  });

  it('refuse les sources arbitraires, les mauvais champs et masque les erreurs internes', async () => {
    const app = createLocalRecorderApi(failedRecorder(await root()), token);
    try {
      for (const body of [{ handle: 'https://site/live', quality: '360p' }, { handle: '../x', quality: '360p' },
        { handle: 'ok', quality: 'best' }, { handle: 'ok', quality: '360p', input: 'https://secret' }, {}]) {
        const result = await app.inject({ method: 'POST', url: '/api/v1/sessions', headers, payload: body });
        expect(result.statusCode).toBe(400);
      }
      const malformed = await app.inject({ method: 'POST', url: '/api/v1/sessions', headers: { ...headers, 'content-type': 'application/json' }, payload: '{' });
      expect(malformed.statusCode).toBe(400);
      const result = await app.inject({ method: 'POST', url: '/api/v1/sessions', headers, payload: { handle: 'example', quality: '360p' } });
      expect(result.statusCode).toBe(503); expect(result.body).not.toContain('URL-SECRETE');
      expect((await app.inject({ method: 'GET', url: '/api/v1/sessions/nope', headers })).statusCode).toBe(404);
      expect((await app.inject({ method: 'POST', url: '/api/v1/sessions/nope/stop', headers })).statusCode).toBe(404);
      expect((await app.inject({ method: 'GET', url: '/missing', headers })).statusCode).toBe(404);
    } finally { await app.close(); }
  });

  it('écoute uniquement sur la boucle locale et impose le jeton', async () => {
    const app = createLocalRecorderApi(failedRecorder(await root()), token);
    try {
      const address = await listenLocalRecorder(app, 0);
      expect(address).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      expect((await fetch(`${address}/api/v1/sessions`)).status).toBe(401);
      const response = await fetch(`${address}/api/v1/sessions`, { headers });
      expect(response.status).toBe(200); expect(await response.json()).toEqual({ sessions: [] });
    } finally { await app.close(); }
  });

  it('compte les démarrages simultanés dans la limite de cinq', async () => {
    let unblock!: () => void;
    const gate = new Promise<void>((resolve) => { unblock = resolve; });
    const recorder = new LocalRecorder({ root: await root(), ffmpeg: 'missing', ffprobe: 'missing', resolve: async () => { await gate; throw new Error('secret'); } });
    const app = createLocalRecorderApi(recorder, token);
    try {
      const requests = Array.from({ length: 5 }, (_, i) => Promise.resolve(app.inject({ method: 'POST', url: '/api/v1/sessions', headers, payload: { handle: `user${i}`, quality: '360p' } })));
      // Await visibility of reservations rather than relying on process timing.
      for (let i = 0; i < 100 && recorder.list().length < 5; i++) await new Promise((resolve) => setTimeout(resolve, 10));
      expect(recorder.list()).toHaveLength(5);
      const overflow = await app.inject({ method: 'POST', url: '/api/v1/sessions', headers, payload: { handle: 'six', quality: '480p' } });
      expect(overflow.statusCode).toBe(409);
      unblock(); expect((await Promise.all(requests)).every((res) => res.statusCode === 503)).toBe(true);
    } finally { unblock(); await app.close(); }
  });
});

const ffmpeg = process.env.FFMPEG_TEST_BIN ?? '';
const ffprobe = process.env.FFPROBE_TEST_BIN ?? '';
describe.skipIf(!ffmpeg || !ffprobe)('API avec FFmpeg réel et source synthétique', () => {
  it('commande deux sessions indépendantes et conserve une sortie MKV après pause', async () => {
    const dir = await root(); const fixture = join(dir, 'fixture.mkv');
    const made = await runCommand(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=10',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100', '-t', '12', '-c:v', 'libx264', '-g', '10', '-preset', 'ultrafast',
      '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-y', fixture], { timeoutMs: 30000 });
    expect(made.code).toBe(0);
    const sourceResolver = createPublicTikTokResolver({ ytdlp: 'yt-dlp', runner: async (_command, args) => {
      if (args.at(-1)?.includes('@error/')) return { code: 1, stdout: '', stderr: 'URL-SECRETE' };
      return { code: 0, stderr: '', stdout: JSON.stringify({ is_live: true, formats: [
        { url: 'https://cdn.example/360?secret=URL-SECRETE', width: 360, height: 640, vcodec: 'h264', acodec: 'aac' },
        { url: 'https://cdn.example/480?secret=URL-SECRETE', width: 480, height: 854, vcodec: 'h264', acodec: 'aac' },
      ] }) };
    } });
    const recorder = new LocalRecorder({ root: join(dir, 'data'), ffmpeg, ffprobe, resolve: async (handle, quality) => {
      const selected = await sourceResolver(handle, quality);
      expect(selected.input).toContain('/360?');
      // Substitute local media ONLY in the test: no TikTok or CDN request occurs.
      return { input: fixture, realTime: true };
    } });
    const app = createLocalRecorderApi(recorder, token);
    const post = (url: string, payload?: object) => app.inject({ method: 'POST', url, headers, ...(payload === undefined ? {} : { payload }) });
    try {
      const [one, two] = await Promise.all(['one', 'two'].map((handle) => post('/api/v1/sessions', { handle, quality: '360p' })));
      expect(one!.statusCode).toBe(201); expect(two!.statusCode).toBe(201);
      expect(one!.body).not.toContain('URL-SECRETE');
      const a = one!.json().session.id as string; const b = two!.json().session.id as string;
      expect(one!.json().session).toMatchObject({ requestedQuality: '360p', actualQuality: null });
      await new Promise((resolve) => setTimeout(resolve, 1600));
      expect((await post(`/api/v1/sessions/${a}/pause`, { input: 'https://secret' })).statusCode).toBe(400);
      const paused = await post(`/api/v1/sessions/${a}/pause`);
      expect(paused.json().session).toMatchObject({ state: 'paused', actualQuality: { width: 160, height: 120 }, audioSampleVerified: true });
      await new Promise((resolve) => setTimeout(resolve, 2100));
      expect((await post(`/api/v1/sessions/${a}/pause`)).statusCode).toBe(409);
      const fail = await post('/api/v1/sessions', { handle: 'error', quality: '480p' });
      expect(fail.statusCode).toBe(503); expect(fail.body).not.toContain('URL-SECRETE');
      expect((await app.inject({ method: 'GET', url: `/api/v1/sessions/${b}`, headers })).json().session.state).toBe('recording');
      const resumed = await post(`/api/v1/sessions/${a}/resume`);
      expect(resumed.statusCode).toBe(200);
      expect(resumed.json().session).toMatchObject({ actualQuality: null, audioSampleVerified: null });
      await new Promise((resolve) => setTimeout(resolve, 1600));
      const stopped = await post(`/api/v1/sessions/${a}/stop`);
      expect(stopped.statusCode).toBe(200);
      expect(stopped.json().session).toMatchObject({ state: 'finished', parts: 2, actualQuality: { width: 160, height: 120 }, audioSampleVerified: true });
      expect(stopped.json().session.output).toMatch(/\.mkv$/);
      const probe = await runCommand(ffprobe, ['-v', 'error', '-show_entries', 'stream=codec_type:format=duration', '-of', 'json', stopped.json().session.output]);
      const media = JSON.parse(probe.stdout) as { streams: { codec_type: string }[]; format: { duration: string } };
      expect(media.streams.map((stream) => stream.codec_type)).toEqual(expect.arrayContaining(['video', 'audio']));
      expect(Number(media.format.duration)).toBeLessThan(5); // The 2.1 second pause is not recorded.
      expect((await post(`/api/v1/sessions/${b}/stop`)).json().session.state).toBe('finished');
    } finally {
      await app.close();
      await Promise.allSettled(recorder.list().filter((item) => recorder.get(item.id).occupiesSlot()).map((item) => recorder.get(item.id).stop()));
    }
  }, 30000);
  it.skipIf(process.platform === 'win32')('démarre le service autonome et finalise à l’arrêt normal', async () => {
    const dir = await root(); const fixture = join(dir, 'fixture.mkv');
    const generated = await runCommand(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=10',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100', '-t', '12', '-c:v', 'libx264', '-g', '10', '-preset', 'ultrafast',
      '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-y', fixture], { timeoutMs: 30000 });
    expect(generated.code).toBe(0);
    const data = join(dir, 'data');
    const server = spawn(process.execPath, ['--import', 'tsx', fileURLToPath(new URL('../src/local-recorder/lab-server.ts', import.meta.url))], {
      env: { ...process.env, LOCAL_RECORDER_ROOT: data, LOCAL_RECORDER_FIXTURE: fixture, LOCAL_RECORDER_TOKEN: token,
        LOCAL_RECORDER_PORT: '0', FFMPEG_BIN: ffmpeg, FFPROBE_BIN: ffprobe }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = ''; let stderr = '';
    server.stdout!.on('data', (chunk: Buffer) => { stdout += chunk.toString(); });
    server.stderr!.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
    try {
      for (let i = 0; i < 100 && !stdout.includes('http://'); i++) await new Promise((resolve) => setTimeout(resolve, 50));
      const address = stdout.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      expect(address, stderr).toBeDefined();
      expect(stdout).not.toContain(token);
      const response = await fetch(`${address}/api/v1/sessions`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({ handle: 'example', quality: '360p' }) });
      expect(response.status).toBe(201);
      await new Promise((resolve) => setTimeout(resolve, 1600));
      const exit = new Promise<number | null>((resolve) => server.once('exit', resolve));
      server.kill('SIGTERM');
      expect(await exit).toBe(0);
      const ids = await readdir(join(data, '.parts'));
      const manifest = JSON.parse(await readFile(join(data, '.parts', ids[0]!, 'session.json'), 'utf8')) as { state: string; output: string };
      expect(manifest.state).toBe('finished'); expect(manifest.output).toMatch(/\.mkv$/);
    } finally {
      if (server.exitCode === null && server.signalCode === null) server.kill('SIGKILL');
    }
  }, 30000);

});
