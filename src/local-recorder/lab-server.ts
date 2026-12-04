/** Developer-only server: one local media fixture, never a user-supplied URL. */
import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { LocalRecorder } from './experimental.js';
import { createLocalRecorderApi, listenLocalRecorder } from './api.js';

const root = process.env.LOCAL_RECORDER_ROOT;
const fixture = process.env.LOCAL_RECORDER_FIXTURE;
const token = process.env.LOCAL_RECORDER_TOKEN;
const portText = process.env.LOCAL_RECORDER_PORT ?? '43187';
if (!root || !fixture || !token || !/^\d{1,5}$/.test(portText)) throw new Error('Configurer LOCAL_RECORDER_ROOT, LOCAL_RECORDER_FIXTURE, LOCAL_RECORDER_TOKEN et un port valide.');
const input = resolve(fixture);
if (!(await stat(input)).isFile()) throw new Error('Le fichier de test est introuvable.');
const recorder = new LocalRecorder({
  root: resolve(root), ffmpeg: process.env.FFMPEG_BIN ?? 'ffmpeg', ffprobe: process.env.FFPROBE_BIN ?? 'ffprobe',
  resolve: async () => ({ input, realTime: true }),
});
const app = createLocalRecorderApi(recorder, token);
const address = await listenLocalRecorder(app, Number(portText));
console.log(`API expérimentale (fichier simulé uniquement) : ${address}`);
let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  // First drain incoming requests, then independently finalise all live sessions.
  await app.close();
  const pending = recorder.list().filter((session) => recorder.get(session.id).occupiesSlot());
  const results = await Promise.allSettled(pending.map((session) => recorder.get(session.id).stop()));
  if (results.some((result) => result.status === 'rejected')) {
    console.error('Au moins une session n’a pas pu être finalisée ; fichiers temporaires conservés.');
    process.exitCode = 1;
  }
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void shutdown().catch(() => { process.exitCode = 1; }); });
