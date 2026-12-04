import { describe, expect, it } from 'vitest';
import type { StatusSnapshot } from '../src/core/events.js';
import { WindowsAlertTracker } from '../src/core/notifications/windows-alerts.js';

function snapshot(overrides: Partial<StatusSnapshot> = {}): StatusSnapshot {
  return {
    state: 'live', source: { connected: true }, sink: { running: true },
    recording: { active: false, enabled: false, last_error: null },
    disconnect_protection: { active: false }, ...overrides,
  } as unknown as StatusSnapshot;
}

describe('notifications de bureau', () => {
  it('signale le démarrage sans affirmer que YouTube reçoit le flux', () => {
    const tracker = new WindowsAlertTracker();
    tracker.update(snapshot({ state: 'starting' }));
    expect(tracker.update(snapshot())).toEqual(['started']);
  });
  it('ne confond pas une interruption avec une fin confirmée et évite les doublons', () => {
    const tracker = new WindowsAlertTracker();
    expect(tracker.update(snapshot())).toEqual([]);
    const interrupted = snapshot({ state: 'reconnecting' });
    expect(tracker.update(interrupted)).toEqual(['source_interrupted']);
    expect(tracker.update(interrupted)).toEqual([]);
    expect(tracker.update(snapshot())).toEqual(['source_resumed']);
  });
  it('signale la sortie et le retour sans prétendre que YouTube reçoit le flux', () => {
    const tracker = new WindowsAlertTracker();
    tracker.update(snapshot());
    const lost = snapshot({ sink: { running: false } as StatusSnapshot['sink'] });
    expect(tracker.update(lost)).toEqual(['output_interrupted']);
    expect(tracker.update(lost)).toEqual([]);
    expect(tracker.update(snapshot())).toEqual(['output_resumed']);
  });
  it('signale une interruption locale et les erreurs une seule fois', () => {
    const tracker = new WindowsAlertTracker();
    const recording = { enabled: true, active: true, last_error: null } as NonNullable<StatusSnapshot['recording']>;
    tracker.update(snapshot({ recording }));
    const failed = snapshot({ recording: { ...recording, active: false, last_error: 'disk' } });
    expect(tracker.update(failed)).toEqual(['recording_interrupted', 'recording_error']);
    expect(tracker.update(failed)).toEqual([]);
    expect(tracker.update(snapshot({ recording }))).toEqual(['recording_resumed']);
  });
  it('ne signale pas comme panne une sortie arrêtée volontairement', () => {
    const tracker = new WindowsAlertTracker();
    tracker.update(snapshot());
    expect(tracker.update(snapshot({ state: 'stopping', sink: { running: false } as StatusSnapshot['sink'] }))).toEqual([]);
    expect(tracker.update(snapshot({ state: 'idle', sink: { running: false } as StatusSnapshot['sink'] }))).toEqual(['stopped']);
  });
});
