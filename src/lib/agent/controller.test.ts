import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const listeners = new Map<string, Set<(event: { payload: unknown }) => void>>();
  const invoke = vi.fn();
  return { listeners, invoke };
});

vi.mock('../tauri', () => ({
  invoke: (...args: unknown[]) => mocks.invoke(...args),
  listen: async (event: string, handler: (payload: { payload: unknown }) => void) => {
    let handlers = mocks.listeners.get(event);
    if (!handlers) {
      handlers = new Set();
      mocks.listeners.set(event, handlers);
    }
    handlers.add(handler);
    return () => {
      handlers?.delete(handler);
    };
  },
}));

import { get } from '../store';
import { WindowEventName } from '../contracts/events';
import { workspaceStore } from '../../stores/workspace';
import { agentStore, resetAgentStore } from '../../stores/agent';
import { outputChannels } from '../../stores/outputChannels';
import { settingsStore } from '../settings-store';
import {
  disposeAgentController,
  initializeAgent,
  respondPermission,
  setSelectedAgent,
} from './controller';

function emit(event: string, payload: unknown): void {
  for (const handler of mocks.listeners.get(event) ?? []) {
    handler({ payload });
  }
}

function createReadyInvoke() {
  return async (command: string, args?: Record<string, any>) => {
    switch (command) {
      case 'agent_get_status':
        return {
          state: 'ready',
          binary: '/usr/bin/opencode',
          version: '2.6.4',
          workspace: '/workspace',
          port: 12345,
          error: null,
        };
      case 'agent_list_sessions':
        return {
          data: [
            {
              id: 'ses_1',
              title: 'Workspace session',
              location: { directory: '/workspace' },
              time: { updated: 10 },
            },
            {
              id: 'ses_other',
              title: 'Other session',
              location: { directory: '/elsewhere' },
              time: { updated: 20 },
            },
          ],
        };
      case 'agent_get_messages':
        return {
          data: [{ id: `msg_${args?.sessionId}`, type: 'assistant', content: [] }],
        };
      case 'agent_list_permissions':
        return { data: [] };
      case 'agent_respond_permission':
        return {};
      default:
        return {};
    }
  };
}

describe('agent controller', () => {
  beforeEach(() => {
    disposeAgentController();
    mocks.listeners.clear();
    mocks.invoke.mockReset();
    workspaceStore.setRootPath('/workspace');
    resetAgentStore();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    disposeAgentController();
    vi.useRealTimers();
    workspaceStore.setRootPath(null);
  });

  it('initializes listeners and loads sessions/messages for the active workspace', async () => {
    mocks.invoke.mockImplementation(createReadyInvoke());
    await initializeAgent();

    expect(mocks.listeners.has('agent://status')).toBe(true);
    expect(mocks.listeners.has('agent://event')).toBe(true);
    expect(mocks.listeners.has('agent://permission')).toBe(true);
    expect(mocks.listeners.has('agent://permission-resolved')).toBe(true);

    const state = get(agentStore);
    expect(state.status.state).toBe('ready');
    expect(state.sessions.map((session) => session.id)).toEqual(['ses_1']);
    expect(state.activeSessionId).toBe('ses_1');
    expect(state.messages).toHaveLength(1);
    expect(mocks.invoke).toHaveBeenCalledWith('agent_get_messages', { sessionId: 'ses_1' });
  });

  it('upserts and resolves permission cards from events', async () => {
    mocks.invoke.mockImplementation(createReadyInvoke());
    await initializeAgent();

    emit('agent://event', {
      type: 'permission.asked',
      data: {
        id: 'per_1',
        sessionID: 'ses_1',
        action: 'edit',
        resources: ['file:///workspace/src/main.ts'],
        metadata: { diff: '@@ -1 +1 @@\n-a\n+b\n' },
      },
    });

    let permissions = get(agentStore).permissions;
    expect(permissions).toHaveLength(1);
    expect(permissions[0].id).toBe('per_1');
    expect(permissions[0].action).toBe('edit');

    emit('agent://event', {
      type: 'permission.asked',
      data: {
        id: 'per_1',
        sessionID: 'ses_1',
        action: 'edit',
        resources: ['file:///workspace/src/main.ts'],
        message: 'Updated permission',
      },
    });
    permissions = get(agentStore).permissions;
    expect(permissions).toHaveLength(1);
    expect(permissions[0].message).toBe('Updated permission');

    emit('agent://permission-resolved', { requestId: 'per_1' });
    expect(get(agentStore).permissions).toHaveLength(0);
  });

  it('ignores timeline events for inactive sessions but keeps other permissions', async () => {
    vi.useFakeTimers();
    mocks.invoke.mockImplementation(createReadyInvoke());
    await initializeAgent();
    mocks.invoke.mockClear();

    emit('agent://event', {
      type: 'session.text.delta',
      data: { sessionID: 'ses_other', assistantMessageID: 'msg_x', ordinal: 0, delta: 'hi' },
    });
    await vi.advanceTimersByTimeAsync(300);
    expect(mocks.invoke).not.toHaveBeenCalledWith('agent_get_messages', {
      sessionId: 'ses_other',
    });

    emit('agent://event', {
      type: 'permission.asked',
      data: {
        id: 'per_other',
        sessionID: 'ses_other',
        action: 'shell',
        resources: ['ls'],
      },
    });
    expect(get(agentStore).permissions.some((permission) => permission.id === 'per_other')).toBe(
      true
    );

    emit('agent://event', {
      type: 'session.text.delta',
      data: { sessionID: 'ses_1', assistantMessageID: 'msg_y', ordinal: 0, delta: 'hel' },
    });
    emit('agent://event', {
      type: 'session.text.delta',
      data: { sessionID: 'ses_1', assistantMessageID: 'msg_y', ordinal: 0, delta: 'lo' },
    });
    await vi.advanceTimersByTimeAsync(60);
    expect(mocks.invoke).not.toHaveBeenCalledWith('agent_get_messages', { sessionId: 'ses_1' });
    expect(get(agentStore).streamingProjection?.messageId).toBe('msg_y');
    expect(get(agentStore).streamingProjection?.parts[0].text).toBe('hello');

    emit('agent://event', {
      type: 'session.execution.succeeded',
      data: { sessionID: 'ses_1' },
    });
    await vi.advanceTimersByTimeAsync(300);
    expect(mocks.invoke).toHaveBeenCalledWith('agent_get_messages', { sessionId: 'ses_1' });
    expect(get(agentStore).streamingProjection).toBeNull();
  });

  it('stops streaming and refreshes workspace and editors when execution finishes', async () => {
    mocks.invoke.mockImplementation(createReadyInvoke());
    await initializeAgent();
    const refreshWorkspace = vi.fn();
    const refreshOpenEditors = vi.fn();
    window.addEventListener(WindowEventName.refreshWorkspace, refreshWorkspace);
    window.addEventListener(WindowEventName.refreshOpenEditors, refreshOpenEditors);

    emit('agent://event', {
      type: 'session.execution.started',
      data: { sessionID: 'ses_1' },
    });
    expect(get(agentStore).streaming).toBe(true);

    emit('agent://event', {
      type: 'session.execution.succeeded',
      data: { sessionID: 'ses_1' },
    });
    expect(get(agentStore).streaming).toBe(false);
    expect(refreshWorkspace).toHaveBeenCalledTimes(1);
    expect(refreshOpenEditors).toHaveBeenCalledTimes(1);

    window.removeEventListener(WindowEventName.refreshWorkspace, refreshWorkspace);
    window.removeEventListener(WindowEventName.refreshOpenEditors, refreshOpenEditors);
  });

  it('debounces workspace refreshes for filesystem change events', async () => {
    vi.useFakeTimers();
    mocks.invoke.mockImplementation(createReadyInvoke());
    await initializeAgent();
    const refreshWorkspace = vi.fn();
    const refreshOpenEditors = vi.fn();
    window.addEventListener(WindowEventName.refreshWorkspace, refreshWorkspace);
    window.addEventListener(WindowEventName.refreshOpenEditors, refreshOpenEditors);

    emit('agent://event', {
      type: 'filesystem.changed',
      data: { file: '/workspace/src/main.ts', event: 'change' },
    });
    emit('agent://event', {
      type: 'filesystem.changed',
      data: { file: '/workspace/src/other.ts', event: 'change' },
    });
    await vi.advanceTimersByTimeAsync(200);
    expect(refreshWorkspace).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(refreshWorkspace).toHaveBeenCalledTimes(1);
    expect(refreshOpenEditors).toHaveBeenCalledTimes(1);

    window.removeEventListener(WindowEventName.refreshWorkspace, refreshWorkspace);
    window.removeEventListener(WindowEventName.refreshOpenEditors, refreshOpenEditors);
  });

  it('sends permission decisions and removes approved requests', async () => {
    vi.useFakeTimers();
    mocks.invoke.mockImplementation(createReadyInvoke());
    await initializeAgent();
    emit('agent://event', {
      type: 'permission.asked',
      data: { id: 'per_1', sessionID: 'ses_1', action: 'edit', resources: ['a.ts'] },
    });
    const refreshWorkspace = vi.fn();
    window.addEventListener(WindowEventName.refreshWorkspace, refreshWorkspace);

    await respondPermission('ses_1', 'per_1', 'once');
    expect(mocks.invoke).toHaveBeenCalledWith('agent_respond_permission', {
      sessionId: 'ses_1',
      requestId: 'per_1',
      decision: 'once',
      message: null,
    });
    expect(get(agentStore).permissions).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(450);
    expect(refreshWorkspace).toHaveBeenCalled();

    window.removeEventListener(WindowEventName.refreshWorkspace, refreshWorkspace);
  });

  it('switches the active session agent when mode changes', async () => {
    mocks.invoke.mockImplementation(createReadyInvoke());
    await initializeAgent();
    mocks.invoke.mockClear();

    await setSelectedAgent('plan');
    expect(mocks.invoke).toHaveBeenCalledWith('agent_set_mode', {
      sessionId: 'ses_1',
      agent: 'plan',
    });
    expect(get(agentStore).selectedAgent).toBe('plan');
    expect(get(agentStore).sessions.find((session) => session.id === 'ses_1')?.agent).toBe(
      'plan'
    );
  });

  it('auto-approves read permissions when the read policy is allow', async () => {
    settingsStore.update((settings) => ({
      ...settings,
      agent: { ...settings.agent, readPermissionPolicy: 'allow' },
    }));
    mocks.invoke.mockImplementation(createReadyInvoke());
    await initializeAgent();

    emit('agent://event', {
      type: 'permission.asked',
      data: {
        id: 'per_read',
        sessionID: 'ses_1',
        action: 'read',
        resources: ['src/main.ts'],
      },
    });

    await vi.waitFor(() => {
      expect(mocks.invoke).toHaveBeenCalledWith('agent_respond_permission', {
        sessionId: 'ses_1',
        requestId: 'per_read',
        decision: 'once',
        message: null,
      });
    });

    settingsStore.update((settings) => ({
      ...settings,
      agent: { ...settings.agent, readPermissionPolicy: 'ask' },
    }));
  });

  it('appends OpenCode log events to the OpenCode output channel', async () => {
    mocks.invoke.mockImplementation(createReadyInvoke());
    await initializeAgent();

    emit('agent://log', { stream: 'stdout', line: 'server ready' });
    emit('agent://log', { stream: 'stderr', line: 'provider warning' });

    const channel = get(outputChannels)['OpenCode'];
    expect(channel).toBeTruthy();
    expect(channel.lines).toContain('server ready');
    expect(channel.lines).toContain('[stderr] provider warning');
  });
});
