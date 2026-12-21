import { invoke, listen, type UnlistenFn } from '../tauri';
import { get } from '../store';
import { dispatchWindowEvent, WindowEventName } from '../contracts/events';
import { workspaceStore } from '../../stores/workspace';
import { permissionSessionId } from './permissions';
import {
  applyStreamingEvent,
  type StreamingProjection,
} from './streaming';
import {
  agentStore,
  updateAgentStore,
  type AgentDetection,
  type AgentMessage,
  type AgentPermission,
  type AgentSession,
  type AgentStatus,
} from '../../stores/agent';
import { settingsStore } from '../settings-store';
import {
  appendOutputChannel,
  registerOutputChannel,
} from '../../stores/outputChannels';

let initialized = false;
let initializing: Promise<void> | null = null;
const unlisteners: UnlistenFn[] = [];
let refreshTimer: ReturnType<typeof setTimeout> | null = null;
let refreshSessionId: string | null = null;
let streamingWatch: ReturnType<typeof setInterval> | null = null;
let streamingWatchStarted = 0;
let workspaceRefreshTimer: ReturnType<typeof setTimeout> | null = null;
let streamProjection: StreamingProjection | null = null;
let streamFlushTimer: ReturnType<typeof setTimeout> | null = null;
const STREAM_FLUSH_MS = 50;
const autoApprovedPermissions = new Set<string>();

function configuredBinaryPath(): string | null {
  const value = get(settingsStore).agent?.binaryPath?.trim() ?? '';
  return value || null;
}

function flushStreamProjection(): void {
  if (streamFlushTimer) {
    clearTimeout(streamFlushTimer);
    streamFlushTimer = null;
  }
  const projection = streamProjection;
  updateAgentStore((state) => {
    state.streamingProjection = projection;
  });
}

function scheduleStreamFlush(): void {
  if (streamFlushTimer) return;
  streamFlushTimer = setTimeout(() => {
    streamFlushTimer = null;
    flushStreamProjection();
  }, STREAM_FLUSH_MS);
}

function resetStreamingProjection(): void {
  if (streamFlushTimer) {
    clearTimeout(streamFlushTimer);
    streamFlushTimer = null;
  }
  streamProjection = null;
  updateAgentStore((state) => {
    state.streamingProjection = null;
  });
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return String(error);
}

function normalizePermission(permission: AgentPermission): AgentPermission {
  return {
    ...permission,
    sessionID: permissionSessionId(permission),
    resources: Array.isArray(permission.resources) ? permission.resources : [],
  };
}

function dispatchWorkspaceRefresh(): void {
  dispatchWindowEvent(WindowEventName.refreshWorkspace);
  dispatchWindowEvent(WindowEventName.refreshOpenEditors);
}

function scheduleWorkspaceRefresh(): void {
  if (workspaceRefreshTimer) {
    clearTimeout(workspaceRefreshTimer);
  }
  workspaceRefreshTimer = setTimeout(() => {
    workspaceRefreshTimer = null;
    dispatchWorkspaceRefresh();
  }, 250);
}

function stopStreamingWatch(): void {
  if (streamingWatch) {
    clearInterval(streamingWatch);
    streamingWatch = null;
  }
}

function startStreamingWatch(sessionId: string): void {
  stopStreamingWatch();
  streamingWatchStarted = Date.now();
  streamingWatch = setInterval(() => {
    if (!get(agentStore).streaming || get(agentStore).activeSessionId !== sessionId) {
      stopStreamingWatch();
      return;
    }
    if (Date.now() - streamingWatchStarted > 300_000) {
      updateAgentStore((state) => {
        state.streaming = false;
      });
      stopStreamingWatch();
      return;
    }
    void refreshMessages(sessionId);
  }, 2500);
}

function clearRefreshTimer(): void {
  if (refreshTimer) {
    clearTimeout(refreshTimer);
    refreshTimer = null;
  }
}

function scheduleMessagesRefresh(sessionId?: string): void {
  const activeId = sessionId ?? get(agentStore).activeSessionId;
  if (!activeId) return;
  if (refreshSessionId && refreshSessionId !== activeId) {
    clearRefreshTimer();
  }
  refreshSessionId = activeId;
  if (refreshTimer) return;
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    const target = refreshSessionId;
    refreshSessionId = null;
    if (target && get(agentStore).activeSessionId === target) {
      void refreshMessages(target);
    }
  }, 180);
}

function maybeAutoApproveRead(permission: AgentPermission): void {
  const action = (permission.action ?? '').toLowerCase();
  if (action !== 'read') return;
  if (get(settingsStore).agent?.readPermissionPolicy !== 'allow') return;
  if (autoApprovedPermissions.has(permission.id)) return;
  const sessionId = permissionSessionId(permission) || get(agentStore).activeSessionId;
  if (!sessionId) return;
  autoApprovedPermissions.add(permission.id);
  void respondPermission(sessionId, permission.id, 'once').finally(() => {
    autoApprovedPermissions.delete(permission.id);
  });
}

function upsertPermission(permission: AgentPermission): void {
  const normalized = normalizePermission(permission);
  if (!normalized.id) return;
  updateAgentStore((state) => {
    const index = state.permissions.findIndex((item) => item.id === normalized.id);
    if (index >= 0) {
      state.permissions[index] = normalized;
    } else {
      state.permissions.push(normalized);
    }
  });
  maybeAutoApproveRead(normalized);
}

function removePermission(requestId: string): void {
  updateAgentStore((state) => {
    state.permissions = state.permissions.filter((item) => item.id !== requestId);
  });
}

function handleAgentEvent(payload: unknown): void {
  if (!payload || typeof payload !== 'object') return;
  const event = payload as Record<string, unknown>;
  const eventType = typeof event.type === 'string' ? event.type : '';
  const data = (event.data ?? event) as Record<string, unknown>;
  const state = get(agentStore);
  const eventSessionId =
    (typeof data.sessionID === 'string' && data.sessionID) ||
    (typeof data.sessionId === 'string' && data.sessionId) ||
    (typeof event.sessionID === 'string' && event.sessionID) ||
    '';

  if (eventType === 'permission.asked') {
    upsertPermission(data as unknown as AgentPermission);
  }

  if (eventSessionId && state.activeSessionId && eventSessionId !== state.activeSessionId) {
    return;
  }

  const isStreamingDelta =
    eventType.endsWith('.delta') &&
    (eventType.startsWith('session.text.') ||
      eventType.startsWith('session.reasoning.') ||
      eventType.startsWith('session.tool.'));

  if (
    state.activeSessionId &&
    (eventSessionId === state.activeSessionId || !eventSessionId) &&
    (eventType.startsWith('session.text.') ||
      eventType.startsWith('session.reasoning.') ||
      eventType.startsWith('session.tool.'))
  ) {
    const result = applyStreamingEvent(
      streamProjection,
      eventType,
      data,
      state.activeSessionId
    );
    if (result.changed) {
      streamProjection = result.projection;
      scheduleStreamFlush();
    }
  }

  const finished =
    eventType.includes('idle') ||
    eventType.includes('execution.succeeded') ||
    eventType.includes('execution.failed') ||
    eventType.includes('execution.aborted') ||
    eventType.includes('execution.interrupted') ||
    eventType.includes('session.error');

  if (eventType === 'filesystem.changed') {
    scheduleWorkspaceRefresh();
  }

  if (eventType === 'session.execution.started') {
    resetStreamingProjection();
    updateAgentStore((draft) => {
      draft.streaming = true;
    });
    if (eventSessionId) startStreamingWatch(eventSessionId);
  }

  if (finished) {
    flushStreamProjection();
    updateAgentStore((draft) => {
      draft.streaming = false;
    });
    stopStreamingWatch();
    dispatchWorkspaceRefresh();
  }

  if (
    !isStreamingDelta &&
    (eventType.startsWith('message') ||
      eventType.startsWith('session.execution') ||
      eventType.startsWith('session.idle') ||
      eventType.startsWith('session.error') ||
      eventType.startsWith('session.created') ||
      eventType.startsWith('session.updated') ||
      eventType.startsWith('session.text.') ||
      eventType.startsWith('session.reasoning.') ||
      eventType.startsWith('session.tool.') ||
      eventType.startsWith('session.message.') ||
      eventType.startsWith('session.permissions'))
  ) {
    scheduleMessagesRefresh(eventSessionId || state.activeSessionId || undefined);
  }
}

async function refreshActiveSessionPermissions(sessionId: string): Promise<void> {
  try {
    const response = await invoke<{ data?: AgentPermission[] }>('agent_list_permissions', {
      sessionId,
    });
    const permissions = (response?.data ?? []).map((permission) =>
      normalizePermission({ ...permission, sessionID: permissionSessionId(permission) || sessionId })
    );
    if (get(agentStore).activeSessionId !== sessionId) return;
    updateAgentStore((state) => {
      const byId = new Map<string, AgentPermission>();
      for (const permission of state.permissions) {
        byId.set(permission.id, permission);
      }
      for (const permission of permissions) {
        byId.set(permission.id, permission);
      }
      state.permissions = Array.from(byId.values());
    });
    for (const permission of permissions) {
      maybeAutoApproveRead(permission);
    }
  } catch {
    // Server may not expose permissions until a request occurs.
  }
}

export async function initializeAgent(): Promise<void> {
  if (initialized) return;
  if (initializing) return initializing;

  initializing = (async () => {
    updateAgentStore((state) => {
      state.initialized = true;
    });

    const register = async <T>(event: string, handler: (payload: T) => void) => {
      try {
        unlisteners.push(await listen<T>(event, (listenerEvent) => handler(listenerEvent.payload)));
      } catch {
        // Browser preview or non-Tauri environment.
      }
    };

    await register<AgentStatus>('agent://status', (status) => {
      updateAgentStore((state) => {
        state.status = status;
        state.starting = status.state === 'starting';
        if (status.state === 'ready') {
          state.error = null;
        } else if (status.state === 'error') {
          state.error = status.error ?? 'OpenCode server failed';
        }
      });
      if (status.state === 'ready') {
        void refreshSessions();
      }
    });

    await register<unknown>('agent://event', handleAgentEvent);

    await register<{ stream?: string; line?: string }>('agent://log', (payload) => {
      if (typeof payload?.line !== 'string') return;
      registerOutputChannel('OpenCode');
      appendOutputChannel(
        'OpenCode',
        payload.stream === 'stderr' ? `[stderr] ${payload.line}` : payload.line
      );
    });

    await register<AgentPermission>('agent://permission', (permission) => {
      upsertPermission(permission);
    });

    await register<{ requestId?: string }>('agent://permission-resolved', (event) => {
      if (event?.requestId) removePermission(event.requestId);
    });

    try {
      const status = await invoke<AgentStatus>('agent_get_status');
      updateAgentStore((state) => {
        state.status = status;
        state.starting = status.state === 'starting';
      });
      if (status.state === 'ready') {
        await refreshSessions();
      }
    } catch (error) {
      updateAgentStore((state) => {
        state.error = errorMessage(error);
      });
    }

    initialized = true;
    initializing = null;
  })();

  return initializing;
}

export async function ensureAgent(): Promise<void> {
  await initializeAgent();
  const current = get(agentStore);
  const rootPath = get(workspaceStore).rootPath || null;
  const configuredPath = configuredBinaryPath();
  if (
    current.status.state === 'ready' &&
    ((current.status.workspace ?? null) !== rootPath ||
      (configuredPath !== null && current.status.binary !== configuredPath))
  ) {
    await stopAgent();
    await startAgent();
    return;
  }
  if (current.status.state === 'ready') {
    await Promise.all([
      refreshSessions(),
      current.activeSessionId ? refreshMessages(current.activeSessionId) : Promise.resolve(),
    ]);
    return;
  }

  if (current.status.state === 'starting' || current.starting) return;

  try {
    const detection = await invoke<AgentDetection>('agent_detect', {
      binaryPath: configuredBinaryPath(),
    });
    updateAgentStore((state) => {
      state.detection = detection;
    });
    if (detection.available) {
      await startAgent();
    } else {
      updateAgentStore((state) => {
        state.error = detection.error ?? 'OpenCode binary was not found';
      });
    }
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
    });
  }
}

export async function startAgent(): Promise<void> {
  updateAgentStore((state) => {
    state.starting = true;
    state.error = null;
  });
  try {
    const workspace = get(workspaceStore).rootPath || null;
    const status = await invoke<AgentStatus>('agent_start_server', {
      workspace,
      binaryPath: configuredBinaryPath(),
    });
    updateAgentStore((state) => {
      state.status = status;
      state.starting = false;
      state.error = status.state === 'error' ? status.error ?? 'Failed to start OpenCode' : null;
    });
    if (status.state === 'ready') {
      await refreshSessions();
    }
  } catch (error) {
    updateAgentStore((state) => {
      state.starting = false;
      state.status = { state: 'error', error: errorMessage(error) };
      state.error = errorMessage(error);
    });
  }
}

export async function stopAgent(): Promise<void> {
  try {
    const status = await invoke<AgentStatus>('agent_stop_server');
    stopStreamingWatch();
    resetStreamingProjection();
    updateAgentStore((state) => {
      state.status = status;
      state.starting = false;
      state.sessions = [];
      state.activeSessionId = null;
      state.messages = [];
      state.permissions = [];
      state.streaming = false;
      state.error = null;
    });
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
    });
  }
}

export async function refreshSessions(): Promise<void> {
  if (get(agentStore).status.state !== 'ready') return;
  updateAgentStore((state) => {
    state.loadingSessions = true;
  });
  try {
    const response = await invoke<{ data?: AgentSession[] }>('agent_list_sessions');
    const rootPath = get(workspaceStore).rootPath;
    const sessions = (response?.data ?? [])
      .filter((session) => !session.parentID)
      .filter((session) => {
        if (!rootPath) return true;
        const directory = session.location?.directory;
        return !directory || directory === rootPath;
      })
      .sort((a, b) => {
        const aTime = a.time?.updated ?? a.time?.created ?? 0;
        const bTime = b.time?.updated ?? b.time?.created ?? 0;
        return bTime - aTime;
      });

    updateAgentStore((state) => {
      state.sessions = sessions;
      state.loadingSessions = false;
      if (state.activeSessionId && !sessions.some((session) => session.id === state.activeSessionId)) {
        state.activeSessionId = null;
        state.messages = [];
        state.streaming = false;
      }
      if (!state.activeSessionId && sessions.length > 0) {
        state.activeSessionId = sessions[0].id;
      }
    });

    const activeId = get(agentStore).activeSessionId;
    const activeSession = get(agentStore).sessions.find((session) => session.id === activeId);
    if (activeSession?.agent === 'build' || activeSession?.agent === 'plan') {
      const sessionAgent = activeSession.agent;
      updateAgentStore((state) => {
        state.selectedAgent = sessionAgent;
      });
    }
    if (activeId) {
      await refreshMessages(activeId);
      await refreshActiveSessionPermissions(activeId);
    }
  } catch (error) {
    updateAgentStore((state) => {
      state.loadingSessions = false;
      state.error = errorMessage(error);
    });
  }
}

export async function createSession(agent?: 'build' | 'plan'): Promise<AgentSession | null> {
  if (get(agentStore).status.state !== 'ready') return null;
  const selected = agent ?? get(agentStore).selectedAgent;
  try {
    const response = await invoke<{ data?: AgentSession }>('agent_create_session', {
      title: selected === 'plan' ? 'Plan session' : 'Build session',
      agent: selected,
    });
    const created = response?.data ?? null;
    if (created?.id) {
      resetStreamingProjection();
      updateAgentStore((state) => {
        state.activeSessionId = created.id;
        state.messages = [];
        state.permissions = [];
        state.streaming = false;
        state.error = null;
      });
    }
    await refreshSessions();
    return created;
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
    });
    return null;
  }
}

export async function selectSession(sessionId: string): Promise<void> {
  if (get(agentStore).activeSessionId === sessionId) return;
  stopStreamingWatch();
  resetStreamingProjection();
  const session = get(agentStore).sessions.find((item) => item.id === sessionId);
  updateAgentStore((state) => {
    state.activeSessionId = sessionId;
    state.messages = [];
    state.permissions = [];
    state.streaming = false;
    state.error = null;
    if (session?.agent === 'build' || session?.agent === 'plan') {
      state.selectedAgent = session.agent;
    }
  });
  await refreshMessages(sessionId);
  await refreshActiveSessionPermissions(sessionId);
}

export async function refreshMessages(sessionId?: string): Promise<void> {
  const target = sessionId ?? get(agentStore).activeSessionId;
  if (!target || get(agentStore).status.state !== 'ready') return;
  updateAgentStore((state) => {
    state.loadingMessages = true;
  });
  try {
    const response = await invoke<{ data?: AgentMessage[] }>('agent_get_messages', {
      sessionId: target,
    });
    if (get(agentStore).activeSessionId !== target) return;
    if (!get(agentStore).streaming) {
      streamProjection = null;
    }
    updateAgentStore((state) => {
      state.messages = response?.data ?? [];
      state.loadingMessages = false;
      if (!state.streaming) {
        state.streamingProjection = null;
      }
    });
  } catch (error) {
    updateAgentStore((state) => {
      state.loadingMessages = false;
      state.error = errorMessage(error);
    });
  }
}

export async function sendPrompt(text: string): Promise<boolean> {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (get(agentStore).status.state !== 'ready') {
    updateAgentStore((state) => {
      state.error = 'OpenCode server is not ready';
    });
    return false;
  }

  let sessionId = get(agentStore).activeSessionId;
  if (!sessionId) {
    const session = await createSession();
    sessionId = session?.id ?? get(agentStore).activeSessionId;
  }
  if (!sessionId) return false;

  try {
    resetStreamingProjection();
    await invoke('agent_send_prompt', { sessionId, text: trimmed });
    updateAgentStore((state) => {
      state.streaming = true;
      state.error = null;
    });
    startStreamingWatch(sessionId);
    scheduleMessagesRefresh(sessionId);
    return true;
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
      state.streaming = false;
    });
    return false;
  }
}

export async function abortCurrentSession(): Promise<void> {
  const sessionId = get(agentStore).activeSessionId;
  if (!sessionId) return;
  try {
    await invoke('agent_abort_session', { sessionId });
    stopStreamingWatch();
    updateAgentStore((state) => {
      state.streaming = false;
    });
    await refreshMessages(sessionId);
    resetStreamingProjection();
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
    });
  }
}

export async function respondPermission(
  sessionId: string, requestId: string, decision: 'once' | 'always' | 'reject',
  message?: string
): Promise<void> {
  try {
    await invoke('agent_respond_permission', {
      sessionId,
      requestId,
      decision,
      message: message ?? null,
    });
    removePermission(requestId);
    scheduleMessagesRefresh(sessionId);
    if (decision !== 'reject') {
      setTimeout(() => {
        dispatchWorkspaceRefresh();
      }, 400);
    }
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
    });
  }
}

export async function setSelectedAgent(agent: 'build' | 'plan'): Promise<void> {
  updateAgentStore((state) => {
    state.selectedAgent = agent;
  });
  const sessionId = get(agentStore).activeSessionId;
  if (!sessionId || get(agentStore).status.state !== 'ready') return;
  try {
    await invoke('agent_set_mode', { sessionId, agent });
    updateAgentStore((state) => {
      const session = state.sessions.find((item) => item.id === sessionId);
      if (session) session.agent = agent;
    });
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
    });
  }
}

export function clearAgentError(): void {
  updateAgentStore((state) => {
    state.error = null;
  });
}

export function disposeAgentController(): void {
  clearRefreshTimer();
  if (workspaceRefreshTimer) {
    clearTimeout(workspaceRefreshTimer);
    workspaceRefreshTimer = null;
  }
  if (streamFlushTimer) {
    clearTimeout(streamFlushTimer);
    streamFlushTimer = null;
  }
  streamProjection = null;
  autoApprovedPermissions.clear();
  stopStreamingWatch();
  for (const unlisten of unlisteners.splice(0)) {
    unlisten();
  }
  initialized = false;
  initializing = null;
}
