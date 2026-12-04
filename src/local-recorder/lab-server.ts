/** Developer-only server: one local media fixture, never a user-supplied URL. */
import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { LocalRecorder } from './experimental.js';
import { startStandalone } from './standalone.js';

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
await startStandalone(recorder, token, Number(portText), 'fichier simulé uniquement');
