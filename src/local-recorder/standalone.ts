/** Common lifecycle for standalone experimental services, independent of BLR. */
import { LocalRecorder } from './experimental.js';
import { createLocalRecorderApi, listenLocalRecorder } from './api.js';

export async function startStandalone(recorder: LocalRecorder, token: string, port: number, label: string): Promise<void> {
  const app = createLocalRecorderApi(recorder, token);
  const address = await listenLocalRecorder(app, port);
  console.log(`API expérimentale (${label}) : ${address}`);
  let closing = false;
  async function shutdown() {
    if (closing) return;
    closing = true;
    await app.close();
    const pending = recorder.list().filter((session) => recorder.get(session.id).occupiesSlot());
    const results = await Promise.allSettled(pending.map((session) => recorder.get(session.id).stop()));
    if (results.some((result) => result.status === 'rejected')) {
      console.error('Au moins une session n’a pas pu être finalisée ; fichiers temporaires conservés.');
      process.exitCode = 1;
    }
  }
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void shutdown().catch(() => { process.exitCode = 1; }); });
}
