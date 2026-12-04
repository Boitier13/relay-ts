import type { StatusSnapshot } from '../events.js';

/** Fixed messages only: no URLs, keys or creator data are sent to Windows. */
export type WindowsAlert = 'started' | 'source_interrupted' | 'source_resumed' | 'output_interrupted' | 'output_resumed' | 'recording_interrupted' | 'recording_resumed' | 'recording_error' | 'stopped' | 'error';

export class WindowsAlertTracker {
  private previous: StatusSnapshot | undefined;
  private sourceInterrupted = false;
  private outputInterrupted = false;
  private recordingInterrupted = false;

  update(current: StatusSnapshot): WindowsAlert[] {
    const previous = this.previous;
    this.previous = current;
    if (!previous) return [];
    const result: WindowsAlert[] = [];
    if (previous.state === 'starting' && current.state === 'live' && !this.sourceInterrupted) result.push('started');
    const interrupted = current.state === 'reconnecting' || Boolean(current.disconnect_protection?.active);
    if (interrupted && !this.sourceInterrupted) {
      this.sourceInterrupted = true;
      result.push('source_interrupted');
    } else if (this.sourceInterrupted && current.state === 'live' && current.source.connected && !interrupted) {
      this.sourceInterrupted = false;
      result.push('source_resumed');
    } else if (current.state === 'idle' || current.state === 'stopping') {
      this.sourceInterrupted = false;
    }
    if (previous.sink.running && !current.sink.running && !['stopping', 'idle'].includes(current.state)) {
      this.outputInterrupted = true;
      result.push('output_interrupted');
    } else if (this.outputInterrupted && current.sink.running) {
      this.outputInterrupted = false;
      result.push('output_resumed');
    } else if (current.state === 'idle' || current.state === 'stopping') {
      this.outputInterrupted = false;
    }
    if (previous.recording?.active && !current.recording?.active && current.recording?.enabled && !['stopping', 'idle'].includes(current.state)) {
      this.recordingInterrupted = true;
      result.push('recording_interrupted');
    } else if (this.recordingInterrupted && current.recording?.active) {
      this.recordingInterrupted = false;
      result.push('recording_resumed');
    } else if (current.state === 'idle' || current.state === 'stopping') {
      this.recordingInterrupted = false;
    }
    if (current.recording?.last_error && current.recording.last_error !== previous.recording?.last_error) result.push('recording_error');
    if (current.state === 'error' && previous.state !== 'error') result.push('error');
    if (current.state === 'idle' && previous.state !== 'idle' && previous.state !== 'starting') result.push('stopped');
    return result;
  }
}
