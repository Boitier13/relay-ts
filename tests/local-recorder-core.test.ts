import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { LocalRecorder, readSessionManifest } from '../src/local-recorder/experimental.js';

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'local-recorder-core-')); roots.push(root);
  return { root, recorder: new LocalRecorder({ root, ffmpeg: 'missing', ffprobe: 'missing', resolve: async () => { throw new Error('SECRET SOURCE URL'); } }) };
}

describe('enregistreur local : isolation et validation', () => {
  it('refuse les URLs, chemins et qualités incorrectes sans accès à une source', async () => {
    const { recorder } = await fixture();
    for (const handle of ['https://example.org', '../test', '', '..', 'test/other', 'a b']) {
      await expect(recorder.create(handle, '360p')).rejects.toThrow('Pseudo');
    }
    await expect(recorder.create('valid', 'best' as '360p')).rejects.toThrow('Qualité');
    expect(recorder.list()).toEqual([]);
  });

  it('ne divulgue pas l’URL source et conserve une trace après échec', async () => {
    const { root, recorder } = await fixture();
    for (let i = 0; i < 6; i++) await expect(recorder.create('valid', '360p')).rejects.toThrow('Source indisponible');
    expect(recorder.list()).toEqual([]);
    const ids = await readdir(join(root, '.parts'));
    expect(ids).toHaveLength(6);
    const record = JSON.stringify(await readSessionManifest(root, ids[0]!));
    expect(record).not.toContain('SECRET SOURCE URL');
    expect(record).toContain('"state":"error"');
  });
});
