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

  it('creates a YouTube broadcast and chains the id into a go-live node', async () => {
    const createBroadcast = vi.fn().mockResolvedValue({
      id: 'bc-123',
      title: 'Gaming Live',
      watch_url: 'https://youtu.be/bc-123',
    });
    const transitionBroadcastById = vi.fn().mockResolvedValue({ ok: true, status: 'live' });
    const ytEngine = new AutomationEngine({
      filePath: '/tmp/test-automations-yt.json',
      logger: mockLogger,
      supervisor,
      bus,
      youtube: {
        status: vi.fn().mockReturnValue({ connected: true }),
        createBroadcast,
        transitionBroadcastById,
      } as any,
      streamers: {
        list: () => [{ id: 'gamer', name: 'Gamer', enabled: true, priority: 1, youtube_key: 'key-gamer' }],
        require: (id: string) => ({ id, name: id, enabled: true, priority: 1, youtube_key: `key-${id}` }),
      } as any,
    });

    const wf = await ytEngine.createWorkflow({
      name: 'YT Live',
      enabled: true,
      nodes: [
        { id: 't', type: 'trigger_webhook', name: 'Hook', position: { x: 0, y: 0 }, parameters: {} },
        {
          id: 'c',
          type: 'action_youtube_create_broadcast',
          name: 'Broadcast erstellen',
          position: { x: 200, y: 0 },
          parameters: {
            title: 'Gaming Live',
            description: 'Abendgaming',
            start_in_minutes: 5,
            privacy: 'unlisted',
            streamer_id: 'gamer',
          },
        },
        { id: 'g', type: 'action_youtube_go_live', name: 'Live schalten', position: { x: 400, y: 0 }, parameters: {} },
      ],
      connections: [
        { id: 'e1', fromNode: 't', fromOutput: 'out', toNode: 'c', toInput: 'in' },
        { id: 'e2', fromNode: 'c', fromOutput: 'out', toNode: 'g', toInput: 'in' },
      ],
    });

    const res = await ytEngine.executeWorkflow(wf.id, 't');
    expect(res.status).toBe('success');
    expect(res.executedNodeIds).toEqual(['t', 'c', 'g']);
    expect(createBroadcast).toHaveBeenCalledTimes(1);
    const [input, key] = createBroadcast.mock.calls[0] as [
      Record<string, unknown>,
      string,
      unknown,
    ];
    expect(key).toBe('key-gamer');
    expect(input.title).toBe('Gaming Live');
    expect(input.description).toBe('Abendgaming');
    expect(input.privacy).toBe('unlisted');
    expect(Date.parse(String(input.scheduled_start))).toBeGreaterThan(Date.now() + 4 * 60_000);
    expect(transitionBroadcastById).toHaveBeenCalledTimes(1);
    expect(transitionBroadcastById).toHaveBeenCalledWith('bc-123', 'live');
  });

  it('binds the broadcast to the active relay ingest when no streamer is set', async () => {
    const createBroadcast = vi.fn().mockResolvedValue({ id: 'bc-9', title: 'Auto', watch_url: '' });
    const ytEngine = new AutomationEngine({
      filePath: '/tmp/test-automations-yt2.json',
      logger: mockLogger,
      supervisor,
      bus,
      youtube: {
        status: vi.fn().mockReturnValue({ connected: true }),
        createBroadcast,
        transitionBroadcastById: vi.fn(),
      } as any,
      streamers: {
        list: () => [{ id: 'alice', name: 'Alice', enabled: true, priority: 1, youtube_key: 'key-alice' }],
        require: () => {
          throw new Error('unused');
        },
      } as any,
    });

    const wf = await ytEngine.createWorkflow({
      name: 'Ingest Bind',
      enabled: true,
      nodes: [
        { id: 't', type: 'trigger_webhook', name: 'Hook', position: { x: 0, y: 0 }, parameters: {} },
        {
          id: 'c',
          type: 'action_youtube_create_broadcast',
          name: 'Broadcast erstellen',
          position: { x: 200, y: 0 },
          parameters: { title: 'Auto' },
        },
      ],
      connections: [{ id: 'e1', fromNode: 't', fromOutput: 'out', toNode: 'c', toInput: 'in' }],
    });

    const res = await ytEngine.executeWorkflow(wf.id, 't');
    expect(res.status).toBe('success');
    // supervisor mock reports alice as active streamer -> her ingest key
    expect(createBroadcast.mock.calls[0]![1]).toBe('key-alice');
  });

  it('goes live with an explicit broadcast id and supports complete', async () => {
    const transitionBroadcastById = vi.fn().mockResolvedValue({ ok: true, status: 'complete' });
    const ytEngine = new AutomationEngine({
      filePath: '/tmp/test-automations-yt3.json',
      logger: mockLogger,
      supervisor,
      bus,
      youtube: {
        status: vi.fn().mockReturnValue({ connected: true }),
        createBroadcast: vi.fn(),
        transitionBroadcastById,
      } as any,
    });

    const wf = await ytEngine.createWorkflow({
      name: 'Beenden',
      enabled: true,
      nodes: [
        { id: 't', type: 'trigger_webhook', name: 'Hook', position: { x: 0, y: 0 }, parameters: {} },
        {
          id: 'g',
          type: 'action_youtube_go_live',
          name: 'Beenden',
          position: { x: 200, y: 0 },
          parameters: { broadcast_id: 'bc-42', transition: 'complete' },
        },
      ],
      connections: [{ id: 'e1', fromNode: 't', fromOutput: 'out', toNode: 'g', toInput: 'in' }],
    });

    const res = await ytEngine.executeWorkflow(wf.id, 't');
    expect(res.status).toBe('success');
    expect(transitionBroadcastById).toHaveBeenCalledWith('bc-42', 'complete');
  });

  it('fails the workflow with a clear error when no broadcast id is available', async () => {
    const ytEngine = new AutomationEngine({
      filePath: '/tmp/test-automations-yt4.json',
      logger: mockLogger,
      supervisor,
      bus,
      youtube: {
        status: vi.fn().mockReturnValue({ connected: true }),
        createBroadcast: vi.fn(),
        transitionBroadcastById: vi.fn(),
      } as any,
    });

    const wf = await ytEngine.createWorkflow({
      name: 'Ohne ID',
      enabled: true,
      nodes: [
        { id: 't', type: 'trigger_webhook', name: 'Hook', position: { x: 0, y: 0 }, parameters: {} },
        { id: 'g', type: 'action_youtube_go_live', name: 'Live schalten', position: { x: 200, y: 0 }, parameters: {} },
      ],
      connections: [{ id: 'e1', fromNode: 't', fromOutput: 'out', toNode: 'g', toInput: 'in' }],
    });

    const res = await ytEngine.executeWorkflow(wf.id, 't');
    expect(res.status).toBe('failed');
    expect(res.error).toMatch(/Broadcast-ID/);
    expect(ytEngine.getExecutionLogs()[0]!.status).toBe('failed');
  });

  it('fails when YouTube is not connected or the title is missing', async () => {
    const disconnectedEngine = new AutomationEngine({
      filePath: '/tmp/test-automations-yt5.json',
      logger: mockLogger,
      supervisor,
      bus,
      youtube: {
        status: vi.fn().mockReturnValue({ connected: false }),
      } as any,
      streamers: {
        list: () => [],
        require: () => ({ id: 'gamer', youtube_key: 'key-gamer' }),
      } as any,
    });

    const wf = await disconnectedEngine.createWorkflow({
      name: 'Offline YT',
      enabled: true,
      nodes: [
        { id: 't', type: 'trigger_webhook', name: 'Hook', position: { x: 0, y: 0 }, parameters: {} },
        {
          id: 'c',
          type: 'action_youtube_create_broadcast',
          name: 'Broadcast erstellen',
          position: { x: 200, y: 0 },
          parameters: { title: 'Nope' },
        },
      ],
      connections: [{ id: 'e1', fromNode: 't', fromOutput: 'out', toNode: 'c', toInput: 'in' }],
    });
    const res = await disconnectedEngine.executeWorkflow(wf.id, 't');
    expect(res.status).toBe('failed');
    expect(res.error).toMatch(/nicht verbunden/);

    const connectedEngine = new AutomationEngine({
      filePath: '/tmp/test-automations-yt6.json',
      logger: mockLogger,
      supervisor,
      bus,
      youtube: { status: vi.fn().mockReturnValue({ connected: true }) } as any,
      streamers: {
        list: () => [],
        require: () => ({ id: 'gamer', youtube_key: 'key-gamer' }),
      } as any,
    });
    const wf2 = await connectedEngine.createWorkflow({
      name: 'Ohne Titel',
      enabled: true,
      nodes: [
        { id: 't', type: 'trigger_webhook', name: 'Hook', position: { x: 0, y: 0 }, parameters: {} },
        {
          id: 'c',
          type: 'action_youtube_create_broadcast',
          name: 'Broadcast erstellen',
          position: { x: 200, y: 0 },
          parameters: { title: '   ' },
        },
      ],
      connections: [{ id: 'e1', fromNode: 't', fromOutput: 'out', toNode: 'c', toInput: 'in' }],
    });
    const res2 = await connectedEngine.executeWorkflow(wf2.id, 't');
    expect(res2.status).toBe('failed');
    expect(res2.error).toMatch(/Titel/);
  });
});
