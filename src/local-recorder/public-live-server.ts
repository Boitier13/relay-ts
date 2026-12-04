/** Experimental public-live entry point. No UI, cookies, BLR data, or automatic monitoring. */
import { resolve } from 'node:path';
import { LocalRecorder } from './experimental.js';
import { createPublicTikTokResolver } from './tiktok-resolver.js';
import { startStandalone } from './standalone.js';

const root = process.env.LOCAL_RECORDER_ROOT;
const token = process.env.LOCAL_RECORDER_TOKEN;
const port = process.env.LOCAL_RECORDER_PORT ?? '43187';
if (process.env.LOCAL_RECORDER_EXPERIMENTAL_PUBLIC_LIVE !== '1') throw new Error('L’accès expérimental aux lives publics doit être activé explicitement.');
if (!root || !token || !/^\d{1,5}$/.test(port)) throw new Error('Configurer LOCAL_RECORDER_ROOT, LOCAL_RECORDER_TOKEN et un port valide.');
const recorder = new LocalRecorder({
  root: resolve(root), ffmpeg: process.env.FFMPEG_BIN ?? 'ffmpeg', ffprobe: process.env.FFPROBE_BIN ?? 'ffprobe',
  resolve: createPublicTikTokResolver({ ytdlp: process.env.YTDLP_BIN ?? 'yt-dlp' }),
});
await startStandalone(recorder, token, Number(port), 'live public non validé');
