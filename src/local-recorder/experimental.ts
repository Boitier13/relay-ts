/**
 * Experimental, isolated local recording core. Not wired to BLR.
 * The caller is responsible for resolving an explicitly authorised media source.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { link, lstat, mkdir, open, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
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
  /** Measured from the last successfully verified closed segment or final file. */
  actualQuality: { width: number; height: number } | null;
  /** Smoke check only: audio packets were observed near the beginning. */
  audioSampleVerified: boolean | null;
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
  /** Segment boundaries depend on source keyframes, not an exact timer. */
  segmentSeconds?: number;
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
  ], { timeoutMs: 30_000, windowsHide: true });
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
    '-show_entries', 'stream=codec_type,nb_read_packets', '-of', 'json', path], { timeoutMs: 30_000, windowsHide: true });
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

/** Discover generated files only; do not trust paths from persisted metadata. */
async function discoverParts(folder: string): Promise<string[]> {
  const parts: string[] = [];
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (entry.isFile() && /^part-\d{4}\.mkv$/.test(entry.name)) parts.push(entry.name);
    if (!/^run-\d{6}$/.test(entry.name)) continue;
    if (!entry.isDirectory() || entry.isSymbolicLink()) throw new Error('Dossier de parties non sécurisé.');
    for (const file of await readdir(join(folder, entry.name), { withFileTypes: true })) {
      if (!/^chunk-\d{6}\.mkv$/.test(file.name)) continue;
      if (!file.isFile() || file.isSymbolicLink()) throw new Error('Partie non sécurisée.');
      parts.push(`${entry.name}/${file.name}`);
    }
  }
  return parts.sort();
}

async function assembleParts(options: RecorderOptions, folder: string, parts: string[], finalPath: string): Promise<{ width: number; height: number } | null> {
  if (parts.length === 0) throw new Error('Aucune partie à finaliser.');
  const checked: Awaited<ReturnType<typeof inspect>>[] = [];
  for (const name of parts) checked.push(await inspect(options.ffprobe, join(folder, name)));
  if (checked.some((item) => !signaturesMatch(checked[0]!.streams, item.streams))) {
    throw new Error('Les parties ne sont pas compatibles : fichiers temporaires conservés.');
  }
  const list = join(folder, `concat-${randomUUID()}.txt`);
  await writeFile(list, parts.map((name) => `file '${name}'\n`).join(''), { flag: 'wx' });
  const merged = join(folder, `merge-${randomUUID()}.mkv`);
  // FFmpeg's concat demuxer resolves relative names against forward-slash paths on Windows.
  const concatInput = process.platform === 'win32' ? list.replace(/\\/g, '/') : list;
  const result = await runCommand(options.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-n', '-f', 'concat', '-safe', '1', '-i', concatInput, '-map', '0:v:0', '-map', '0:a:0', '-c', 'copy', '-f', 'matroska', merged], { timeoutMs: 300_000, windowsHide: true });
  if (result.code !== 0) throw new Error('Assemblage impossible : fichiers temporaires conservés.');
  const final = await inspect(options.ffprobe, merged);
  const total = checked.reduce((sum, item) => sum + item.duration, 0);
  if (final.duration < total * 0.90 || (await stat(merged)).size === 0) throw new Error('La vidéo assemblée semble incomplète : fichiers temporaires conservés.');
  await mkdir(dirname(finalPath), { recursive: true });
  // Same output filesystem: link is atomic and refuses to overwrite an existing file.
  await link(merged, finalPath);
  return measuredSize(final.streams);
}

function measuredSize(streams: MediaStream[]): { width: number; height: number } | null {
  const video = streams.find((item) => item.codec_type === 'video');
  const { width, height } = video ?? {};
  if (typeof width !== 'number' || typeof height !== 'number' || !Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) return null;
  return { width, height };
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
  private writerPid: number | null = null;
  private runNumber = 0;
  private parts: string[] = [];
  private output: string | null = null;
  private error: string | null = null;
  private actualQuality: { width: number; height: number } | null = null;
  private audioSampleVerified: boolean | null = null;
  private readonly createdAt = new Date().toISOString();

  constructor(private readonly options: RecorderOptions, private readonly handle: string, private readonly quality: Quality) {
    this.folder = join(options.root, '.parts', this.id);
  }

  occupiesSlot(): boolean {
    return this.child !== null || !['finished', 'error'].includes(this.state);
  }

  snapshot(): LocalSnapshot {
    return { id: this.id, handle: this.handle, quality: this.quality, state: this.state, parts: this.parts.length, output: this.output, error: this.error, actualQuality: this.actualQuality, audioSampleVerified: this.audioSampleVerified };
  }

  private persist(): Promise<void> {
    const contents = JSON.stringify({ ...this.snapshot(), createdAt: this.createdAt, ownerPid: process.pid, writerPid: this.writerPid, runNumber: this.runNumber, files: [...this.parts] }, null, 2);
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
      if (this.runNumber !== 0) throw new Error('Session déjà démarrée.');
      try {
        await this.openPart();
        return this.snapshot();
      } catch (error) {
        // Fail closed even when setup or persistence fails before FFmpeg starts.
        this.state = 'error';
        this.error ??= 'Démarrage impossible.';
        await this.persist().catch(() => undefined);
        throw error;
      }
    });
  }

  private async openPart(): Promise<void> {
    this.state = 'starting';
    this.error = null;
    // A resumed source may have changed: do not present the previous size as current.
    this.actualQuality = null;
    this.audioSampleVerified = null;
    await this.persist();
    let source: MediaSource;
    try { source = await this.options.resolve(this.handle, this.quality); }
    catch { this.state = 'error'; this.error = 'Source indisponible ou inaccessible.'; await this.persist(); throw new Error(this.error); }
    this.runNumber += 1;
    const run = `run-${String(this.runNumber).padStart(6, '0')}`;
    await mkdir(join(this.folder, run));
    await this.persist();
    const pattern = join(this.folder, run, 'chunk-%06d.mkv');
    const seconds = this.options.segmentSeconds ?? 300;
    if (!Number.isFinite(seconds) || seconds < 1 || seconds > 3600) throw new Error('Durée de segment invalide.');
    const args = ['-hide_banner', '-loglevel', 'error', '-n', ...(source.realTime ? ['-re'] : []), '-i', source.input,
      '-map', '0:v:0', '-map', '0:a:0', '-c', 'copy', '-progress', 'pipe:1',
      '-f', 'segment', '-segment_format', 'matroska', '-segment_time', String(seconds),
      '-reset_timestamps', '1', pattern];
    this.intendedStop = false;
    const child = spawn(this.options.ffmpeg, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    this.child = child;
    this.writerPid = child.pid ?? null;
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
    void this.closeResult.then((code) => this.lock.run(async () => {
      if (this.child !== child) return;
      if (this.intendedStop) {
        this.child = null; this.writerPid = null; this.parts = await discoverParts(this.folder);
        await this.persist(); return;
      }
      this.child = null;
      this.writerPid = null;
      this.parts = await discoverParts(this.folder);
      this.state = 'interrupted';
      this.error = code === 0 ? 'La source s’est arrêtée ou est terminée.' : 'La capture a été interrompue.';
      await this.persist();
    })).catch(() => undefined);
    await new Promise<void>((resolveSpawn, rejectSpawn) => {
      child.once('spawn', resolveSpawn);
      child.once('error', () => rejectSpawn(new Error('FFmpeg ne peut pas démarrer.')));
    }).catch(async (error: unknown) => {
      this.state = 'error'; this.writerPid = null; this.error = 'FFmpeg ne peut pas démarrer.'; await this.persist(); throw error;
    });
    await this.persist();
  }

  private async closePart(): Promise<void> {
    const child = this.child;
    const close = this.closeResult;
    if (!child || !close) return;
    this.intendedStop = true;
    child.stdin.on('error', () => {});
    try { child.stdin.write('q\n'); } catch { /* Close status below reports the failure. */ }
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<{ done: false }>((resolveTimeout) => {
      timer = setTimeout(() => { child.kill(); resolveTimeout({ done: false }); }, this.options.stopTimeoutMs ?? 15_000);
    });
    const result = await Promise.race([close.then((code) => ({ done: true as const, code })), timeout]);
    if (timer) clearTimeout(timer);
    if (!result.done) throw new Error('Arrêt en cours ou incomplet : fichiers conservés.');
    this.child = null;
    this.writerPid = null;
    this.parts = await discoverParts(this.folder);
    if (result.code !== 0) throw new Error('Finalisation de la partie incomplète : fichiers conservés.');

  }

  pause(): Promise<LocalSnapshot> {
    return this.lock.run(async () => {
      if (this.state !== 'recording' && this.state !== 'starting') throw new Error('Cette session ne peut pas être mise en pause.');
      this.state = 'pausing'; await this.persist();
      try {
        await this.closePart();
        const last = this.parts[this.parts.length - 1];
        if (last) {
          try {
            const checked = await inspect(this.options.ffprobe, join(this.folder, last));
            this.actualQuality = measuredSize(checked.streams);
            this.audioSampleVerified = true;
          } catch { this.error = 'Vérification de la partie MKV impossible.'; }
        }
        this.state = 'paused';
      }
      catch (error) { this.state = 'interrupted'; this.error = error instanceof Error ? error.message : 'Interruption.'; await this.persist(); throw error; }
      await this.persist(); return this.snapshot();
    });
  }

  resume(): Promise<LocalSnapshot> {
    return this.lock.run(async () => {
      if (this.state !== 'paused' && this.state !== 'interrupted') throw new Error('Cette session ne peut pas être reprise.');
      if (this.child) throw new Error('Le processus précédent est encore en cours d’arrêt.');
      await this.openPart(); return this.snapshot();
    });
  }

  stop(): Promise<LocalSnapshot> {
    return this.lock.run(async () => {
      if (this.state === 'finished') return this.snapshot();
      this.state = 'finalizing'; await this.persist();
      try {
        await this.closePart();
        this.parts = await discoverParts(this.folder);
        const destination = join(this.options.root, 'videos', `createur-${this.handle}-videos`);
        const finalPath = join(destination, `${this.createdAt.replace(/[:.]/g, '-')}-${this.id}.mkv`);
        this.actualQuality = await assembleParts(this.options, this.folder, this.parts, finalPath);
        this.audioSampleVerified = true;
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
    if ([...this.sessions.values()].filter((item) => item.occupiesSlot()).length >= 5) throw new Error('Cinq sessions maximum.');
    const session = new LocalSession(this.options, normalized, quality);
    this.sessions.set(session.snapshot().id, session);
    try { return await session.start(); }
    catch (error) { if (!session.occupiesSlot()) this.sessions.delete(session.snapshot().id); throw error; }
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

interface PersistedSession {
  id: string;
  handle: string;
  quality: Quality;
  state: LocalState;
  createdAt: string;
  ownerPid: number;
  writerPid: number | null;
}

export interface RecoveryResult {
  output: string;
  includedParts: string[];
  excludedParts: string[];
  /** A crash can lose data even when all remaining files pass smoke checks. */
  incomplete: true;
}

function processMayExist(pid: number): boolean {
  try { process.kill(pid, 0); return true; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false;
    // Access denied or unknown errors are not proof that the process stopped.
    return true;
  }
}

/**
 * Explicit, offline recovery of closed, independently verifiable segments.
 * Never deletes parts and never assumes an unfinished recording is complete.
 * A stale recovery.lock after a crash must be inspected manually, not removed automatically.
 */
export async function recoverInterruptedSession(
  options: RecorderOptions,
  id: string,
  consent: { acceptIncomplete: boolean },
): Promise<RecoveryResult> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) throw new Error('Identifiant invalide.');
  if (!consent.acceptIncomplete) throw new Error('La récupération partielle exige une confirmation explicite.');
  const folder = join(options.root, '.parts', id);
  const directory = await lstat(folder);
  if (!directory.isDirectory() || directory.isSymbolicLink()) throw new Error('Dossier de session non sécurisé.');
  async function validateManifest(): Promise<PersistedSession> {
    const manifestFile = await lstat(join(folder, 'session.json'));
    if (!manifestFile.isFile() || manifestFile.isSymbolicLink()) throw new Error('Manifeste non sécurisé.');
    const manifest = JSON.parse(await readFile(join(folder, 'session.json'), 'utf8')) as Partial<PersistedSession>;
    if (manifest.id !== id || typeof manifest.handle !== 'string' || !/^[a-z0-9._]{1,24}$/.test(manifest.handle)
      || manifest.handle === '.' || manifest.handle === '..' || !['360p', '480p'].includes(String(manifest.quality))
      || typeof manifest.createdAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(manifest.createdAt) || !Number.isFinite(Date.parse(manifest.createdAt))
      || typeof manifest.ownerPid !== 'number' || !Number.isInteger(manifest.ownerPid) || manifest.ownerPid <= 0
      || !['starting', 'recording', 'pausing', 'paused', 'finalizing', 'interrupted', 'error'].includes(String(manifest.state))) {
      throw new Error('Manifeste invalide ou trop ancien pour une récupération sûre.');
    }
    if (processMayExist(manifest.ownerPid)) throw new Error('La session peut encore être active : arrêter le programme avant récupération.');
    if (typeof manifest.writerPid === 'number') {
      if (!Number.isInteger(manifest.writerPid) || manifest.writerPid <= 0 || processMayExist(manifest.writerPid)) {
        throw new Error('Le processus de capture peut encore être actif.');
      }
    } else if (manifest.writerPid !== null || ['starting', 'recording', 'pausing'].includes(String(manifest.state))) {
      throw new Error('État du processus inconnu : inspection manuelle nécessaire.');
    }
    return manifest as PersistedSession;
  }
  // Do not even create a lock inside a session that may still be active.
  await validateManifest();
  const lockPath = join(folder, 'recovery.lock');
  const lock = await open(lockPath, 'wx', 0o600);
  try {
    const manifest = await validateManifest();
    const parts = await discoverParts(folder);
    const includedParts: string[] = [];
    const excludedParts: string[] = [];
    for (const part of parts) {
      // After an unclean stop, the last file may look playable but still be
      // incomplete. Keep it separately; never silently merge it as complete.
      if (manifest.state !== 'paused' && part === parts[parts.length - 1]) { excludedParts.push(part); continue; }
      try { await inspect(options.ffprobe, join(folder, part)); includedParts.push(part); }
      catch { excludedParts.push(part); }
    }
    if (!includedParts.length) throw new Error('Aucune partie vérifiable : tous les fichiers sont conservés.');
    const destination = join(options.root, 'videos', `createur-${manifest.handle}-videos`);
    const base = `${manifest.createdAt.replace(/[:.]/g, '-')}-${id}`;
    const normalPath = join(destination, `${base}.mkv`);
    try { await stat(normalPath); throw new Error('Une vidéo finale existe déjà : inspection manuelle nécessaire.'); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    const output = join(destination, `${base}-recupere-incomplet.mkv`);
    await assembleParts(options, folder, includedParts, output);
    const result: RecoveryResult = { output, includedParts, excludedParts, incomplete: true };
    // The original manifest and every segment remain intact, even on errors.
    await writeFile(join(folder, `recovery-${randomUUID()}.json`), JSON.stringify(result, null, 2), { flag: 'wx', mode: 0o600 });
    return result;
  } finally {
    await lock.close();
    await unlink(lockPath);
  }
}
