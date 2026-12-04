import { describe, expect, it } from 'vitest';
import { createPublicTikTokResolver, selectPublicLiveInput } from '../src/local-recorder/tiktok-resolver.js';
import { type TikTokInfo } from '../src/core/source/tiktok.js';
import { runCommand } from '../src/utils/process.js';
import { fileURLToPath } from 'node:url';

const live = (...formats: NonNullable<TikTokInfo['formats']>): TikTokInfo => ({ is_live: true, formats });
const format = (id: string, width: number, height: number, acodec = 'aac') => ({
  url: `https://cdn.example/${id}?token=SECRET`, width, height, vcodec: 'h264', acodec,
});

describe('adaptateur expérimental de live public', () => {
  it('choisit la meilleure résolution demandée, y compris en portrait', () => {
    const info = live(format('240', 240, 426), format('360', 360, 640), format('480', 480, 854), format('720', 720, 1280));
    expect(selectPublicLiveInput(info, '360p').input).toContain('/360?');
    expect(selectPublicLiveInput(info, '480p').input).toContain('/480?');
  });

  it('ne sélectionne pas un flux connu sans audio ou une piste uniquement audio', () => {
    const info = live(format('silent', 360, 640, 'none'), { ...format('audio-only', 360, 640), vcodec: 'none' },
      { ...format('possible-audio', 240, 426), acodec: undefined });
    expect(selectPublicLiveInput(info, '360p').input).toContain('/possible-audio?');
    expect(() => selectPublicLiveInput(live(format('silent', 360, 640, 'none')), '360p')).toThrow('audio');
  });

  it('ne dépasse pas la limite et refuse une résolution inconnue ou une vidéo terminée', () => {
    expect(() => selectPublicLiveInput(live(format('large', 480, 854)), '360p')).toThrow();
    expect(() => selectPublicLiveInput(live({ ...format('unknown', 360, 640), width: undefined, height: undefined }), '360p')).toThrow();
    expect(selectPublicLiveInput(live({ ...format('res', 360, 640), width: undefined, height: undefined, resolution: '360x640' }), '360p').input).toContain('/res?');
    expect(() => selectPublicLiveInput({ is_live: false, formats: [format('x', 360, 640)] }, '360p')).toThrow();
    expect(() => selectPublicLiveInput({ formats: [format('x', 360, 640)] }, '360p')).toThrow();
    expect(() => selectPublicLiveInput({ is_live: true, live_status: 'was_live', formats: [format('x', 360, 640)] }, '360p')).toThrow();
  });

  it('refuse les protocoles ou adresses locales directement indiqués par les métadonnées', () => {
    for (const url of ['file:///etc/passwd', 'http://cdn.example/a', 'https://127.0.0.1/a', 'https://localhost/a', 'https://[::1]/a',
      'https://name:pass@cdn.example/a', 'https://cdn.example:8443/a']) {
      expect(() => selectPublicLiveInput(live({ ...format('x', 360, 640), url }), '360p')).toThrow();
    }
  });

  it('construit seulement l’adresse TikTok issue du pseudo et ignore les fichiers de configuration', async () => {
    let command = ''; let args: string[] = []; let timeout = 0;
    const runner: typeof runCommand = async (cmd, argv, opts) => {
      command = cmd; args = argv; timeout = opts?.timeoutMs ?? 0;
      return { code: 0, stdout: JSON.stringify(live(format('ok', 360, 640))), stderr: 'SECRET' };
    };
    const resolve = createPublicTikTokResolver({ ytdlp: 'yt-dlp', runner });
    expect((await resolve('example', '360p')).input).toContain('/ok?');
    expect(command).toBe('yt-dlp');
    expect(args).toContain('--ignore-config'); expect(args).toContain('--no-cache-dir');
    expect(args).not.toContain('--cookies'); expect(args[args.length - 1]).toBe('https://www.tiktok.com/@example/live');
    expect(timeout).toBe(45000);
    await expect(resolve('https://example.com', '360p')).rejects.toThrow('Pseudo');
  });

  it('ne lance pas le service live sans activation explicite', async () => {
    const entry = fileURLToPath(new URL('../src/local-recorder/public-live-server.ts', import.meta.url));
    const result = await runCommand(process.execPath, ['--import', 'tsx', entry], {
      env: { ...process.env, LOCAL_RECORDER_EXPERIMENTAL_PUBLIC_LIVE: '' }, timeoutMs: 10000, windowsHide: true,
    });
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('activé explicitement');
  }, 15000);

  it('masque les secrets dans toutes les erreurs externes et ne tente aucun repli', async () => {
    let calls = 0;
    const bad: typeof runCommand = async () => { calls++; throw new Error('SECRET URL'); };
    await expect(createPublicTikTokResolver({ ytdlp: 'yt-dlp', runner: bad })('ok', '360p')).rejects.toThrow('Résolution du live impossible');
    expect(calls).toBe(1);
    const failed: typeof runCommand = async () => ({ code: 1, stderr: 'SECRET URL', stdout: 'SECRET URL' });
    const malformed: typeof runCommand = async () => ({ code: 0, stderr: '', stdout: 'SECRET URL' });
    for (const runner of [failed, malformed]) {
      try { await createPublicTikTokResolver({ ytdlp: 'yt-dlp', runner })('ok', '360p'); throw new Error('Échec attendu'); }
      catch (error) { expect(String(error)).not.toContain('SECRET URL'); }
    }
  });
});
