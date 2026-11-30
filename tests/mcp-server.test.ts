import { describe, it, expect, vi } from 'vitest';
import { createDefaultAgentToolRegistry } from '../src/core/mcp/tool-registry.js';
import { createRelayMcpServer } from '../src/core/mcp/server.js';

describe('MCP Tool Registry & Server', () => {
  const supervisor = {
    buildStatus: vi.fn().mockReturnValue({ state: 'live', active_streamer_id: 'alice' }),
    buildQueueSnapshot: vi.fn().mockReturnValue({ entries: [], playing: false, index: null, loop: false }),
    streamersView: vi.fn().mockReturnValue([]),
    start: vi.fn().mockResolvedValue({ state: 'live' }),
    stop: vi.fn().mockResolvedValue({ state: 'idle' }),
    showScreen: vi.fn().mockResolvedValue({ state: 'paused' }),
    hideScreen: vi.fn().mockResolvedValue({ state: 'live' }),
    restartSink: vi.fn().mockResolvedValue({}),
    queuePlayNow: vi.fn().mockResolvedValue({}),
    queueEnqueue: vi.fn().mockResolvedValue({}),
    playlistsView: vi.fn().mockReturnValue([{ id: 'pl1', name: 'Abend' }]),
    earningsStatus: vi.fn().mockReturnValue({ total_coins: 100 }),
    addTestChatMessage: vi.fn().mockReturnValue([{ id: '1' }]),
  } as any;

  const automations = {
    listWorkflows: vi.fn().mockReturnValue([{ id: 'wf1', name: 'Failover', enabled: true }]),
    getExecutionLogs: vi.fn().mockReturnValue([]),
    createWorkflow: vi.fn().mockResolvedValue({ id: 'wf2', name: 'Neu', enabled: true }),
    updateWorkflow: vi.fn().mockResolvedValue({ id: 'wf1', name: 'Failover', enabled: false }),
    duplicateWorkflow: vi.fn().mockResolvedValue({ id: 'wf3', name: 'Failover (Kopie)', enabled: false }),
    deleteWorkflow: vi.fn().mockResolvedValue(undefined),
    executeWorkflow: vi.fn().mockResolvedValue({ id: 'ex1', workflowId: 'wf1', status: 'success' }),
  } as any;

  const mockCtx = {
    supervisor,
    store: {} as any,
    scenes: { list: vi.fn().mockReturnValue([{ id: 'sc1', name: 'Live' }]) } as any,
    automations,
    logger: {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      debug: vi.fn(),
      child: () => mockCtx.logger,
    } as any,
    audit: { record: vi.fn() } as any,
  };

  it('registers core tools and executes them', async () => {
    const registry = createDefaultAgentToolRegistry();
    const tools = registry.list();

    expect(tools.length).toBeGreaterThan(10);
    expect(tools.some((t) => t.name === 'relay_get_status')).toBe(true);
    expect(tools.some((t) => t.name === 'relay_start_streamer')).toBe(true);

    const status = await registry.execute('relay_get_status', {}, mockCtx, 'mcp');
    expect(status).toEqual({ state: 'live', active_streamer_id: 'alice' });
    expect(supervisor.buildStatus).toHaveBeenCalled();
    expect(mockCtx.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'mcp',
        action: 'tool.relay_get_status',
      }),
    );
  });

  it('initializes McpServer without errors', () => {
    const registry = createDefaultAgentToolRegistry();
    const mcpServer = createRelayMcpServer(registry, mockCtx);
    expect(mcpServer).toBeDefined();
  });

  it('exposes and executes automation, playlist, scene and earnings MCP tools', async () => {
    const registry = createDefaultAgentToolRegistry();

    const listRes = (await registry.execute('relay_automations_list', {}, mockCtx, 'mcp')) as any;
    expect(listRes.workflows).toHaveLength(1);

    await registry.execute('relay_automations_create', { name: 'Neu', enabled: true, nodes: [], connections: [] }, mockCtx, 'mcp');
    expect(automations.createWorkflow).toHaveBeenCalled();

    await registry.execute('relay_automations_update', { workflow_id: 'wf1', patch: { enabled: false } }, mockCtx, 'mcp');
    expect(automations.updateWorkflow).toHaveBeenCalledWith('wf1', { enabled: false });

    await registry.execute('relay_automations_duplicate', { workflow_id: 'wf1' }, mockCtx, 'mcp');
    expect(automations.duplicateWorkflow).toHaveBeenCalledWith('wf1');

    await registry.execute('relay_automations_execute', { workflow_id: 'wf1' }, mockCtx, 'mcp');
    expect(automations.executeWorkflow).toHaveBeenCalledWith('wf1', undefined, undefined);

    await registry.execute('relay_automations_delete', { workflow_id: 'wf1' }, mockCtx, 'mcp');
    expect(automations.deleteWorkflow).toHaveBeenCalledWith('wf1');

    expect(await registry.execute('relay_playlists_list', {}, mockCtx, 'mcp')).toHaveLength(1);
    expect(await registry.execute('relay_scenes_list', {}, mockCtx, 'mcp')).toHaveLength(1);
    expect(await registry.execute('relay_earnings_get', {}, mockCtx, 'mcp')).toEqual({ total_coins: 100 });
    expect(Array.isArray(await registry.execute('relay_media_list', {}, mockCtx, 'mcp'))).toBe(true);
  });
});
