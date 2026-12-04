/** Internal worker for the separate Windows trial UI. No credentials, no remote API. */
import { open, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createPublicTikTokResolver } from './tiktok-resolver.js';
import { runShortTrial, type TrialUpdate } from './short-trial.js';

const [flag, id] = process.argv.slice(2);
if (process.platform !== 'win32' || flag !== '--job' || !id || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)
  || !process.env.LOCALAPPDATA) throw new Error('Paramètres de l’essai invalides.');
const root = join(process.env.LOCALAPPDATA, 'Essai-Enregistreur');
const job = join(root, 'essais', id);
const statusPath = join(job, 'etat.json');
async function update(value: TrialUpdate): Promise<void> {
  const tmp = join(job, 'etat.tmp');
  await writeFile(tmp, JSON.stringify(value), 'utf8');
  await rename(tmp, statusPath);
}
const stop = async () => { try { await readFile(join(job, 'stop')); return true; } catch { return false; } };
const errorResult = async (message: string) => update({ state: 'erreur', message, output: null, actualQuality: null, audioSampleVerified: null });
let lock: Awaited<ReturnType<typeof open>> | undefined;
let safeToUnlock = false;
try {
  const request = JSON.parse((await readFile(join(job, 'demande.json'), 'utf8')).replace(/^\uFEFF/, '')) as Record<string, unknown>;
  if (request.accepted !== true || typeof request.handle !== 'string' || (request.quality !== '360p' && request.quality !== '480p')) {
    await errorResult('Confirmation, pseudo ou qualité invalide.');
  } else {
    try { lock = await open(join(root, 'essai.lock'), 'wx', 0o600); }
    catch {
      await errorResult('Un essai est peut-être déjà en cours, ou un verrou subsiste après interruption. Ne le supprimez pas sans vérification.');
    }
    if (lock) {
      await lock.writeFile(String(process.pid));
      await runShortTrial({ root: join(job, 'donnees'), handle: request.handle, quality: request.quality, ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', ytdlp: 'yt-dlp',
        resolve: createPublicTikTokResolver({ ytdlp: 'yt-dlp' }), shouldStop: stop, update });
      safeToUnlock = true;
    }
  }
} catch {
  await errorResult('L’essai a échoué ou son arrêt n’est pas confirmé. Les fichiers sont conservés ; un verrou peut nécessiter une vérification.').catch(() => undefined);
} finally {
  if (lock) { await lock.close(); if (safeToUnlock) await unlink(join(root, 'essai.lock')).catch(() => undefined); }
}
