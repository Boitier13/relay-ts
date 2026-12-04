/**
 * Experimental, isolated local recording core. Not wired to BLR or an HTTP API.
 * The caller is responsible for resolving an explicitly authorised media source.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { link, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AsyncLock, runCommand } from '../utils/process.js';

export type LocalState = 'starting' | 'recording' | 'pausing' | 'paused' | 'finalizing' | 'finished' | 'interrupted' | 'error';
export type Quality = '360p' | '480p';
export interface LocalSnapshot {
  id: string;
  handle: string;
  quality: Quality;
  state: LocalState;
  parts: number;
  output: string | null;
  error: string | null;
}
export interface MediaSource {
  /** A trusted resolver supplies this internally; never expose it in status or logs. */
  input: string;
  /** Useful for simulated local fixtures, not for normal live URLs. */
  realTime?: boolean;
}
export interface RecorderOptions {
  root: string;
  ffmpeg: string;
  ffprobe: string;
  resolve: (handle: string, quality: Quality) => Promise<MediaSource>;
  stopTimeoutMs?: number;
}

type MediaStream = {
  codec_type?: string; codec_name?: string; profile?: string; width?: number; height?: number;
  pix_fmt?: string; sample_rate?: string; channels?: number; channel_layout?: string;
  extradata_hash?: string; time_base?: string;
};
type MediaDescription = { streams?: MediaStream[]; format?: { duration?: string } };

async function inspect(ffprobe: string, path: string): Promise<{ streams: MediaStream[]; duration: number }> {
  const result = await runCommand(ffprobe, [
    '-v', 'error', '-show_data_hash', 'sha256', '-show_entries',
    'stream=codec_type,codec_name,profile,width,height,pix_fmt,sample_rate,channels,channel_layout,extradata_hash,time_base:format=duration',
    '-of', 'json', path,
  ], { timeoutMs: 30_000 });
  if (result.code !== 0) throw new Error('Impossible de vérifier la partie MKV.');
  let media: MediaDescription;
  try { media = JSON.parse(result.stdout) as MediaDescription; } catch { throw new Error('Vérification de la partie MKV impossible.'); }
  const streams = (media.streams ?? []).filter((s) => s.codec_type === 'video' || s.codec_type === 'audio');
  if (streams.filter((s) => s.codec_type === 'video').length !== 1 || streams.filter((s) => s.codec_type === 'audio').length !== 1) {
    throw new Error('La vidéo ou le son est absent : les fichiers temporaires sont conservés.');
  }
  // A declared audio/video track is not enough: sample packets near the start.
  // This is a smoke check, not a guarantee that the entire recording is audible.
  const packetResult = await runCommand(ffprobe, ['-v', 'error', '-read_intervals', '%+5', '-count_packets',
    '-show_entries', 'stream=codec_type,nb_read_packets', '-of', 'json', path], { timeoutMs: 30_000 });
  if (packetResult.code !== 0) throw new Error('Impossible de vérifier les données audio et vidéo.');
  let packets: { streams?: { codec_type?: string; nb_read_packets?: string }[] };
  try { packets = JSON.parse(packetResult.stdout) as typeof packets; }
  catch { throw new Error('Impossible de vérifier les données audio et vidéo.'); }
  for (const type of ['video', 'audio']) {
    const stream = packets.streams?.find((item) => item.codec_type === type);
    if (!stream || !(Number(stream.nb_read_packets) > 0)) throw new Error('Données audio ou vidéo manquantes : fichiers temporaires conservés.');
  }
  const duration = Number(media.format?.duration);
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('Durée invalide : les fichiers temporaires sont conservés.');
  return { streams, duration };
}

function signaturesMatch(first: MediaStream[], second: MediaStream[]): boolean {
  // Strict rather than silently joining mismatched codecs. Missing metadata is
  // allowed only if identically missing, not a guarantee of future compatibility.
  return JSON.stringify(first) === JSON.stringify(second);
}

export class LocalSession {
  private state: LocalState = 'starting';
  private readonly id = randomUUID();
  private readonly folder: string;
  private readonly lock = new AsyncLock();
  private readonly persistence = new AsyncLock();
  private child: ChildProcessWithoutNullStreams | null = null;
  private closeResult: Promise<number | null> | null = null;
  private intendedStop = false;
  private parts: string[] = [];
  private output: string | null = null;
  private error: string | null = null;
  private readonly createdAt = new Date().toISOString();

  constructor(private readonly options: RecorderOptions, private readonly handle: string, private readonly quality: Quality) {
    this.folder = join(options.root, '.parts', this.id);
  }

  snapshot(): LocalSnapshot {
    return { id: this.id, handle: this.handle, quality: this.quality, state: this.state, parts: this.parts.length, output: this.output, error: this.error };
  }

  private persist(): Promise<void> {
    const contents = JSON.stringify({ ...this.snapshot(), createdAt: this.createdAt, files: [...this.parts] }, null, 2);
    return this.persistence.run(async () => {
      await mkdir(this.folder, { recursive: true });
      const target = join(this.folder, 'session.json');
      const temp = join(this.folder, `session-${randomUUID()}.tmp`);
      await writeFile(temp, contents, { mode: 0o600 });
      await rename(temp, target);
    });
  }

  start(): Promise<LocalSnapshot> {
    return this.lock.run(async () => {
      if (this.parts.length !== 0) throw new Error('Session déjà démarrée.');
      await this.openPart();
      return this.snapshot();
    });
  }

  private async openPart(): Promise<void> {
    this.state = 'starting';
    this.error = null;
    await this.persist();
    let source: MediaSource;
    try { source = await this.options.resolve(this.handle, this.quality); }
    catch { this.state = 'error'; this.error = 'Source indisponible ou inaccessible.'; await this.persist(); throw new Error(this.error); }
    const name = `part-${String(this.parts.length + 1).padStart(4, '0')}.mkv`;
    const path = join(this.folder, name);
    this.parts.push(name);
    await this.persist();
    const args = ['-hide_banner', '-loglevel', 'error', '-y', ...(source.realTime ? ['-re'] : []), '-i', source.input,
      '-map', '0:v:0', '-map', '0:a:0', '-c', 'copy', '-progress', 'pipe:1', '-f', 'matroska', path];
    this.intendedStop = false;
    const child = spawn(this.options.ffmpeg, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    this.child = child;
    child.stderr.resume(); // Never log source URLs or tokens from FFmpeg.
    let progress = '';
    child.stdout.on('data', (chunk: Buffer) => {
      progress = (progress + chunk.toString()).slice(-4096);
      if (this.child === child && this.state === 'starting' && /(?:^|\n)frame=[ ]*[1-9]/.test(progress)) {
        this.state = 'recording';
        void this.persist().catch(() => { this.error = 'État de session non sauvegardé.'; });
      }
    });
    this.closeResult = new Promise((resolveClose) => {
      child.once('error', () => resolveClose(null));
      child.once('close', (code) => resolveClose(code));
    });
    void this.closeResult.then(async (code) => {
      if (this.child !== child || this.intendedStop) return;
      this.child = null;
      this.state = 'interrupted';
      this.error = code === 0 ? 'La source s’est arrêtée ou est terminée.' : 'La capture a été interrompue.';
      await this.persist().catch(() => undefined);
    });
    await new Promise<void>((resolveSpawn, rejectSpawn) => {
      child.once('spawn', resolveSpawn);
      child.once('error', () => rejectSpawn(new Error('FFmpeg ne peut pas démarrer.')));
    }).catch(async (error: unknown) => {
      this.state = 'error'; this.error = 'FFmpeg ne peut pas démarrer.'; await this.persist(); throw error;
    });
  }

  private async closePart(): Promise<void> {
    const child = this.child;
    const close = this.closeResult;
    if (!child || !close) return;
    this.intendedStop = true;
    child.stdin.on('error', () => {});
    try { child.stdin.write('q\n'); } catch { /* Close status below reports the failure. */ }
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<null>((resolveTimeout) => {
      timer = setTimeout(() => { child.kill(); resolveTimeout(null); }, this.options.stopTimeoutMs ?? 15_000);
    });
    const code = await Promise.race([close, timeout]);
    if (timer) clearTimeout(timer);
    this.child = null;
    if (code !== 0) throw new Error('Finalisation de la partie incomplète : fichiers conservés.');
  }

  pause(): Promise<LocalSnapshot> {
    return this.lock.run(async () => {
      if (this.state !== 'recording' && this.state !== 'starting') throw new Error('Cette session ne peut pas être mise en pause.');
      this.state = 'pausing'; await this.persist();
      try { await this.closePart(); this.state = 'paused'; }
      catch (error) { this.state = 'interrupted'; this.error = error instanceof Error ? error.message : 'Interruption.'; await this.persist(); throw error; }
      await this.persist(); return this.snapshot();
    });
  }

  resume(): Promise<LocalSnapshot> {
    return this.lock.run(async () => {
      if (this.state !== 'paused' && this.state !== 'interrupted') throw new Error('Cette session ne peut pas être reprise.');
      await this.openPart(); return this.snapshot();
    });
  }

  stop(): Promise<LocalSnapshot> {
    return this.lock.run(async () => {
      if (this.state === 'finished') return this.snapshot();
      this.state = 'finalizing'; await this.persist();
      try {
        await this.closePart();
        if (this.parts.length === 0) throw new Error('Aucune partie à finaliser.');
        const checked: Awaited<ReturnType<typeof inspect>>[] = [];
        for (const name of this.parts) checked.push(await inspect(this.options.ffprobe, join(this.folder, name)));
        if (checked.some((item) => !signaturesMatch(checked[0]!.streams, item.streams))) {
          throw new Error('Les parties ne sont pas compatibles : fichiers temporaires conservés.');
        }
        const list = join(this.folder, `concat-${randomUUID()}.txt`);
        await writeFile(list, this.parts.map((name) => `file '${name}'\n`).join(''), { flag: 'wx' });
        const merged = join(this.folder, `merge-${randomUUID()}.mkv`);
        // FFmpeg's concat demuxer resolves relative names against forward-slash
        // paths on Windows, including older builds shipped for Windows 10.
        const concatInput = process.platform === 'win32' ? list.replace(/\\/g, '/') : list;
        const result = await runCommand(this.options.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-n', '-f', 'concat', '-safe', '1', '-i', concatInput, '-map', '0:v:0', '-map', '0:a:0', '-c', 'copy', '-f', 'matroska', merged], { timeoutMs: 300_000 });
        if (result.code !== 0) throw new Error('Assemblage impossible : fichiers temporaires conservés.');
        const final = await inspect(this.options.ffprobe, merged);
        const total = checked.reduce((sum, item) => sum + item.duration, 0);
        if (final.duration < total * 0.90 || (await stat(merged)).size === 0) throw new Error('La vidéo assemblée semble incomplète : fichiers temporaires conservés.');
        const destination = join(this.options.root, 'videos', `createur-${this.handle}-videos`);
        await mkdir(destination, { recursive: true });
        const finalPath = join(destination, `${this.createdAt.replace(/[:.]/g, '-')}-${this.id}.mkv`);
        // Same output filesystem: link is atomic and refuses to overwrite an existing file.
        await link(merged, finalPath);
        this.output = finalPath; this.state = 'finished'; this.error = null;
        await this.persist();
        return this.snapshot();
      } catch (error) {
        this.state = 'error'; this.error = error instanceof Error ? error.message : 'Finalisation impossible.';
        await this.persist().catch(() => undefined); throw error;
      }
    });
  }
}

export class LocalRecorder {
  private readonly sessions = new Map<string, LocalSession>();
  constructor(private readonly options: RecorderOptions) {}

  async create(handle: string, quality: Quality): Promise<LocalSnapshot> {
    const normalized = handle.trim().replace(/^@/, '').toLowerCase();
    if (!/^[a-z0-9._]{1,24}$/.test(normalized) || normalized === '.' || normalized === '..') throw new Error('Pseudo TikTok invalide.');
    if (quality !== '360p' && quality !== '480p') throw new Error('Qualité non prise en charge.');
    if ([...this.sessions.values()].filter((item) => !['finished', 'error'].includes(item.snapshot().state)).length >= 5) throw new Error('Cinq sessions maximum.');
    const session = new LocalSession(this.options, normalized, quality);
    this.sessions.set(session.snapshot().id, session);
    try { return await session.start(); }
    catch (error) { this.sessions.delete(session.snapshot().id); throw error; }
  }

  get(id: string): LocalSession {
    const session = this.sessions.get(id);
    if (!session) throw new Error('Session introuvable.');
    return session;
  }

  list(): LocalSnapshot[] { return [...this.sessions.values()].map((item) => item.snapshot()); }
}

/** Read the persisted manifest without starting or modifying any recording. */
export async function readSessionManifest(root: string, id: string): Promise<unknown> {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('Identifiant invalide.');
  return JSON.parse(await readFile(join(root, '.parts', id, 'session.json'), 'utf8')) as unknown;
}
