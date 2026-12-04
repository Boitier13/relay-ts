// Test helper only: a real FFmpeg process is abruptly terminated, then this
// owner exits before the normal close handler can persist a clean state.
import { LocalRecorder } from '../../src/local-recorder/experimental.js';
import type { ChildProcess } from 'node:child_process';

const [root, ffmpeg, ffprobe, source] = process.argv.slice(2);
if (!root || !ffmpeg || !ffprobe || !source) throw new Error('Paramètres manquants.');
const manager = new LocalRecorder({ root, ffmpeg, ffprobe, segmentSeconds: 2, resolve: async () => ({ input: source, realTime: true }) });
const started = await manager.create('crash_test', '360p');
process.stdout.write(`${started.id}\n`);
process.on('message', (message) => {
  if (message !== 'simulate-crash') return;
  const session = manager.get(started.id) as unknown as { child: ChildProcess | null };
  const child = session.child;
  if (!child) process.exit(1);
  child.once('close', () => process.exit(77));
  child.kill('SIGKILL');
});
