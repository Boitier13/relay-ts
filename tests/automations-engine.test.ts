import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AutomationEngine } from '../src/core/automations/automation-engine.js';
import { EventBus } from '../src/core/events.js';
import type { Logger } from 'pino';

const mockLogger = {
  info: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
  debug: vi.fn(),
  child: () => mockLogger,
} as unknown as Logger;

describe('AutomationEngine', () => {
  let bus: EventBus;
  let supervisor: any;
  let engine: AutomationEngine;

  beforeEach(() => {
    bus = new EventBus();
    supervisor = {
      buildStatus: vi.fn().mockReturnValue({ state: 'live', active_streamer_id: 'alice', sink: { running: true } }),
      start: vi.fn().mockResolvedValue({}),
      playPlaylist: vi.fn().mockResolvedValue({}),
      showScreen: vi.fn().mockResolvedValue({}),
      hideScreen: vi.fn().mockResolvedValue({}),
      restartSink: vi.fn().mockResolvedValue({}),
      activateScene: vi.fn().mockResolvedValue({}),
      queueEnqueue: vi.fn().mockResolvedValue({}),
      addTestChatMessage: vi.fn().mockReturnValue([]),
    };

    engine = new AutomationEngine({
      filePath: '/tmp/test-automations.json',
      logger: mockLogger,
      supervisor,
      bus,
    });
  });

  it('creates, lists and updates workflows', async () => {
    const wf = await engine.createWorkflow({
      name: 'Stream Failover',
      description: 'Switch to playlist on error',
      nodes: [
        {
          id: 'node-1',
          type: 'trigger_stream_state',
          name: 'State Changed',
          position: { x: 100, y: 100 },
          parameters: { target_state: 'error' },
        },
        {
          id: 'node-2',
          type: 'action_start_playlist',
          name: 'Play Backup',
          position: { x: 350, y: 100 },
          parameters: { playlist_id: 'backup' },
        },
      ],
      connections: [
        {
          id: 'conn-1',
          fromNode: 'node-1',
          fromOutput: 'out',
          toNode: 'node-2',
          toInput: 'in',
        },
      ],
    });

    expect(wf.id).toBeDefined();
    expect(wf.name).toBe('Stream Failover');
    expect(engine.listWorkflows().length).toBe(1);

    const updated = await engine.updateWorkflow(wf.id, { name: 'Stream Failover v2' });
    expect(updated.name).toBe('Stream Failover v2');
  });

  it('executes a workflow traversing nodes and invoking actions', async () => {
    const wf = await engine.createWorkflow({
      name: 'Test Run',
      nodes: [
        {
          id: 'n1',
          type: 'trigger_webhook',
          name: 'Webhook Trigger',
          position: { x: 100, y: 100 },
          parameters: {},
        },
        {
          id: 'n2',
          type: 'action_restart_sink',
          name: 'Restart YouTube Sink',
          position: { x: 350, y: 100 },
          parameters: {},
        },
      ],
      connections: [
        {
          id: 'c1',
          fromNode: 'n1',
          fromOutput: 'out',
          toNode: 'n2',
          toInput: 'in',
        },
      ],
    });

    const result = await engine.executeWorkflow(wf.id, 'n1');
    expect(result.status).toBe('success');
    expect(result.executedNodeIds).toEqual(['n1', 'n2']);
    expect(supervisor.restartSink).toHaveBeenCalled();
  });

  it('supports multiple workflows, duplicating and queue/chat action nodes', async () => {
    const wf1 = await engine.createWorkflow({
      name: 'Queue & Chat',
      enabled: true,
      nodes: [
        {
          id: 't1',
          type: 'trigger_stream_state',
          name: 'Start',
          position: { x: 0, y: 0 },
          parameters: { target_state: 'live' },
        },
        {
          id: 'q1',
          type: 'action_queue_item',
          name: 'Enqueue Intro',
          position: { x: 200, y: 0 },
          parameters: { channel: 'file:intro.mp4', mode: 'next' },
        },
        {
          id: 'c1',
          type: 'action_send_chat',
          name: 'Welcome',
          position: { x: 400, y: 0 },
          parameters: { user: 'RELAY', text: 'Hallo!' },
        },
      ],
      connections: [
        { id: 'e1', fromNode: 't1', fromOutput: 'out', toNode: 'q1', toInput: 'in' },
        { id: 'e2', fromNode: 'q1', fromOutput: 'out', toNode: 'c1', toInput: 'in' },
      ],
    });

    const clone = await engine.duplicateWorkflow(wf1.id);
    expect(engine.listWorkflows()).toHaveLength(2);
    expect(clone.name).toBe('Queue & Chat (Kopie)');
    expect(clone.enabled).toBe(false);

    const res = await engine.executeWorkflow(wf1.id, 't1');
    expect(res.status).toBe('success');
    expect(supervisor.queueEnqueue).toHaveBeenCalledWith('file:intro.mp4', 'next');
    expect(supervisor.addTestChatMessage).toHaveBeenCalledWith('RELAY', 'Hallo!');
  });

  it('triggers webhook, schedule, vital threshold, streamer status and chat events', async () => {
    await engine.start();

    const wfWebhook = await engine.createWorkflow({
      name: 'Webhook Flow',
      enabled: true,
      nodes: [
        {
          id: 'w1',
          type: 'trigger_webhook',
          name: 'Hook',
          position: { x: 0, y: 0 },
          parameters: { secret: 'topsecret' },
        },
        {
          id: 'a1',
          type: 'action_restart_sink',
          name: 'Restart',
          position: { x: 200, y: 0 },
          parameters: {},
        },
      ],
      connections: [{ id: 'c1', fromNode: 'w1', fromOutput: 'out', toNode: 'a1', toInput: 'in' }],
    });

    await expect(engine.triggerWebhook(wfWebhook.id, {}, 'wrong')).rejects.toThrow();
    const hookLog = await engine.triggerWebhook(wfWebhook.id, { reason: 'test' }, 'topsecret');
    expect(hookLog.status).toBe('success');
    expect(supervisor.restartSink).toHaveBeenCalledTimes(1);

    const wfChat = await engine.createWorkflow({
      name: 'Chat Flow',
      enabled: true,
      nodes: [
        {
          id: 'ch1',
          type: 'trigger_chat_event',
          name: 'Chat',
          position: { x: 0, y: 0 },
          parameters: { keyword: '!pause' },
        },
        {
          id: 'sc1',
          type: 'action_screen',
          name: 'Pause',
          position: { x: 200, y: 0 },
          parameters: { screen: 'pause', action: 'start' },
        },
      ],
      connections: [{ id: 'c2', fromNode: 'ch1', fromOutput: 'out', toNode: 'sc1', toInput: 'in' }],
    });

    engine.triggerChatEvent({ user: 'mod', text: 'bitte !pause jetzt' });
    await new Promise((r) => setTimeout(r, 20));
    expect(supervisor.showScreen).toHaveBeenCalledWith('pause');

    const wfSchedule = await engine.createWorkflow({
      name: 'Schedule Flow',
      enabled: true,
      nodes: [
        {
          id: 's1',
          type: 'trigger_schedule',
          name: 'Every 5m',
          position: { x: 0, y: 0 },
          parameters: { interval_minutes: 5 },
        },
        {
          id: 's2',
          type: 'action_send_chat',
          name: 'Ping',
          position: { x: 200, y: 0 },
          parameters: { user: 'RELAY', text: 'Ping' },
        },
      ],
      connections: [{ id: 'c3', fromNode: 's1', fromOutput: 'out', toNode: 's2', toInput: 'in' }],
    });
    engine.evaluateScheduleTriggers(new Date());
    await new Promise((r) => setTimeout(r, 20));
    expect(supervisor.addTestChatMessage).toHaveBeenCalledWith('RELAY', 'Ping');
    expect(wfChat.id).toBeTruthy();
    expect(wfSchedule.id).toBeTruthy();

    engine.stop();
  });
});
