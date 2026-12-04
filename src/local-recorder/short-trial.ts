/** One bounded, manually authorised experimental recording. No automatic monitoring. */
import { mkdir, statfs } from 'node:fs/promises';
import type { MediaSource, Quality, LocalSnapshot } from './experimental.js';
import { LocalRecorder } from './experimental.js';
import { runCommand } from '../utils/process.js';

export type TrialState = 'preparation' | 'resolution' | 'capture' | 'finalisation' | 'termine' | 'incomplet' | 'annule' | 'erreur';
export interface TrialUpdate {
  state: TrialState;
  message: string;
  output: string | null;
  actualQuality: { width: number; height: number } | null;
  audioSampleVerified: boolean | null;
}
export interface TrialOptions {
  root: string;
  handle: string;
  quality: Quality;
  ffmpeg: string;
  ffprobe: string;
  ytdlp: string;
  resolve: (handle: string, quality: Quality) => Promise<MediaSource>;
  shouldStop: () => Promise<boolean>;
  update: (value: TrialUpdate) => Promise<void>;
  /** For tests only; the Windows trial always uses 30 seconds. */
  durationMs?: number;
  /** For tests only. */
  tickMs?: number;
  /** For tests only. */
  freeBytes?: (root: string) => Promise<number>;
}

const minFree = 500 * 1024 * 1024;
const duringMinFree = 100 * 1024 * 1024;
async function available(root: string): Promise<number> {
  const space = await statfs(root);
  return Number(space.bavail) * Number(space.bsize);
}
async function toolWorks(command: string, arg: string): Promise<boolean> {
  try { return (await runCommand(command, [arg], { timeoutMs: 10_000, maxOutputBytes: 32 * 1024, windowsHide: true })).code === 0; }
  catch { return false; }
}

export async function runShortTrial(options: TrialOptions): Promise<TrialUpdate> {
  const { root, handle, quality, update } = options;
  const emit = async (state: TrialState, message: string, snapshot?: LocalSnapshot): Promise<TrialUpdate> => {
    const value: TrialUpdate = { state, message, output: snapshot?.output ?? null,
      actualQuality: snapshot?.actualQuality ?? null, audioSampleVerified: snapshot?.audioSampleVerified ?? null };
    await update(value); return value;
  };
  const diskSpace = async () => {
    const bytes = await (options.freeBytes ?? available)(root);
    if (!Number.isFinite(bytes) || bytes < 0) throw new Error('Espace disque inconnu.');
    return bytes;
  };
  let resolutionError = '';
  let recorder: LocalRecorder | null = null;
  let id: string | null = null;
  try {
    if (!/^@?[a-z0-9._]{1,24}$/i.test(handle) || /^@?\.{1,2}$/.test(handle) || !['360p', '480p'].includes(quality)) {
      return await emit('erreur', 'Pseudo ou qualité invalide.');
    }
    await mkdir(root, { recursive: true });
    await emit('preparation', 'Vérification des outils et de l’espace disque.');
    for (const [bin, arg, label] of [[options.ffmpeg, '-version', 'FFmpeg'], [options.ffprobe, '-version', 'FFprobe'], [options.ytdlp, '--version', 'yt-dlp']]) {
      if (!(await toolWorks(bin!, arg!))) return await emit('erreur', `${label} est introuvable ou ne répond pas.`);
      if (await options.shouldStop()) return await emit('annule', 'Essai annulé avant la capture.');
    }
    if (await diskSpace() < minFree) return await emit('erreur', 'Espace disque insuffisant : au moins 500 Mo libres sont requis pour cet essai.');
    if (await options.shouldStop()) return await emit('annule', 'Essai annulé avant la capture.');
    await emit('resolution', 'Recherche du live public. Cela peut prendre jusqu’à une minute.');
    recorder = new LocalRecorder({ root, ffmpeg: options.ffmpeg, ffprobe: options.ffprobe, resolve: async (name, requested) => {
      try {
        const source = await options.resolve(name, requested);
        if (await options.shouldStop()) throw new Error('cancelled');
        return source;
      } catch (error) {
        const message = error instanceof Error ? error.message : '';
        if (message === 'Impossible de confirmer un live en cours.') resolutionError = 'Impossible de confirmer que le live est en cours.';
        else if (message === 'Aucun flux de résolution compatible avec audio potentiel.') resolutionError = 'Aucun flux compatible trouvé pour cette qualité avec du son possible.';
        else resolutionError = 'La source est inaccessible ou sa recherche a échoué ; cela ne prouve pas que le live est terminé.';
        throw error;
      }
    } });
    const created = await recorder.create(handle, quality);
    id = created.id;
    await emit('capture', 'Capture en cours : essai limité à environ 30 secondes.');
    const end = Date.now() + (options.durationMs ?? 30_000);
    let earlyMessage = '';
    let recordingSeen = false;
    while (Date.now() < end) {
      const state = recorder.get(id).snapshot().state;
      if (state === 'recording') recordingSeen = true;
      if (state === 'interrupted' || state === 'error') { earlyMessage = 'La capture a été interrompue avant la fin de l’essai.'; break; }
      if (await options.shouldStop()) { earlyMessage = 'Essai arrêté à votre demande.'; break; }
      if (await diskSpace() < duringMinFree) { earlyMessage = 'Capture arrêtée par manque d’espace disque.'; break; }
      await new Promise((resolve) => setTimeout(resolve, Math.min(options.tickMs ?? 1000, Math.max(1, end - Date.now()))));
    }
    if (!recordingSeen) earlyMessage ||= 'La capture n’a pas été confirmée pendant l’essai.';
    await emit('finalisation', 'Arrêt et vérification de la vidéo. Patientez.');
    const result = await recorder.get(id).stop();
    return await emit(earlyMessage ? 'incomplet' : 'termine', earlyMessage || 'Essai terminé. Ouvrez la vidéo pour vérifier vous-même l’image et le son.', result);
  } catch {
    // If status reporting or disk checks fail, request a stop before returning.
    if (id && recorder && recorder.get(id).occupiesSlot()) await recorder.get(id).stop().catch(() => undefined);
    if (id && recorder && recorder.get(id).occupiesSlot()) {
      await emit('erreur', 'Arrêt non confirmé. Les fichiers et le verrou sont conservés.');
      throw new Error('Arrêt non confirmé.');
    }
    // Never expose raw FFmpeg, yt-dlp, paths from exceptions, URLs, or tokens.
    if (await options.shouldStop().catch(() => false) && !id) return await emit('annule', 'Essai annulé avant la capture.');
    return await emit('erreur', resolutionError || 'Essai impossible ou interrompu. Les fichiers temporaires sont conservés.', id && recorder ? recorder.get(id).snapshot() : undefined);
  }
}
