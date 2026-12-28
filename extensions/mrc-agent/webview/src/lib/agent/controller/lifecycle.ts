import { invoke, listen, type UnlistenFn } from '../../tauri';
import { get } from '../../store';
import { dispatchWindowEvent, WindowEventName } from '../../contracts/events';
import { workspaceStore } from '../../../stores/workspace';
import { permissionSessionId } from '../permissions';
import {
  applyStreamingEvent,
  type StreamingProjection,
} from '../streaming';
import {
  agentStore,
  updateAgentStore,
  type AgentDetection,
  type AgentMessage,
  type AgentPermission,
  type AgentSession,
  type AgentStatus,
} from '../../../stores/agent';
import { settingsStore } from '../../settings-store';
import {
  appendOutputChannel,
  registerOutputChannel,
} from '../../../stores/outputChannels';
import {
  agentApi,
  type AgentContextUsage,
  type AgentForm,
  type AgentInboxItem,
  type AgentModelRef,
  type OpenCodeAgent,
  type OpenCodeCommand,
  type OpenCodeModel,
  type OpenCodeProvider,
  type OpenCodeSkill,
  type PromptExtra,
  type SavedPermission,
} from '../api';
import {
  configuredBinaryPath,
  ensureDefaultModelRef,
  errorMessage,
  normalizePath,
  readCachedSession,
  resetStateRuntime,
  resetStreamingProjection,
  scheduleCatalogRefreshRetries,
  removePermission,
  stopStreamingWatch,
  upsertPermission,
  workspaceRootPath,
  writeCachedSession,
} from './state';
import {
  refreshActiveSessionPermissions,
  refreshActiveSessions,
  refreshCatalogs,
  refreshChildSessions,
  refreshContextUsage,
  refreshForms,
  refreshInbox,
  refreshShells,
  refreshViewingMessages,
  resetResourceRuntime,
} from './resources';
import { handleAgentEvent } from './events';
import { refreshMessages } from './messages';
export let initialized = false;
export let initializing: Promise<void> | null = null;
export const unlisteners: UnlistenFn[] = [];
export let sessionsInFlight: Promise<void> | null = null;
export let sessionsInFlightKey = '';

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

    await Promise.all([
      register<AgentStatus>('agent://status', (status) => {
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
          void refreshCatalogs();
          void refreshForms();
          void refreshActiveSessions();
          void refreshShells();
          scheduleCatalogRefreshRetries();
        }
      }),
      register<unknown>('agent://event', handleAgentEvent),
      register<{ stream?: string; line?: string }>('agent://log', (payload) => {
        if (typeof payload?.line !== 'string') return;
        registerOutputChannel('OpenCode');
        appendOutputChannel(
          'OpenCode',
          payload.stream === 'stderr' ? `[stderr] ${payload.line}` : payload.line
        );
      }),
      register<AgentPermission>('agent://permission', (permission) => {
        upsertPermission(permission);
      }),
      register<{ requestId?: string }>('agent://permission-resolved', (event) => {
        if (event?.requestId) removePermission(event.requestId);
      }),
      register<{ permissionId?: string }>('agent://permission-auto-approved', (event) => {
        if (event?.permissionId) removePermission(event.permissionId, 'once');
      }),
      register<unknown>('agent://resync', () => {
        updateAgentStore((state) => {
          state.resyncing = true;
        });
        const resyncSessionId = get(agentStore).activeSessionId;
        const resyncViewingId = get(agentStore).viewingSessionId;
        void Promise.all([
          refreshSessions(),
          refreshCatalogs(),
          refreshForms(),
          refreshActiveSessions(),
          refreshShells(),
          refreshChildSessions(),
          resyncViewingId
            ? refreshViewingMessages(resyncViewingId)
            : Promise.resolve(),
          resyncSessionId
            ? refreshMessages(resyncSessionId)
            : Promise.resolve(),
          resyncSessionId
            ? refreshContextUsage(resyncSessionId)
            : Promise.resolve(),
          resyncSessionId
            ? refreshActiveSessionPermissions(resyncSessionId)
            : Promise.resolve(),
          refreshInbox(),
        ]).finally(() => {
          updateAgentStore((state) => {
            state.resyncing = false;
          });
        });
      }),
    ]);

    try {
      const status = await invoke<AgentStatus>('agent_get_status');
      updateAgentStore((state) => {
        state.status = status;
        state.starting = status.state === 'starting';
      });
      if (status.state === 'ready') {
        await refreshSessions();
        void refreshCatalogs();
        scheduleCatalogRefreshRetries();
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
  const rootPath = workspaceRootPath();
  const configuredPath = configuredBinaryPath();
  if (
    current.status.state === 'ready' &&
    configuredPath !== null &&
    current.status.binary !== configuredPath
  ) {
    await stopAgent();
    await startAgent();
    return;
  }
  if (current.status.state === 'ready') {
    const currentWorkspace = current.status.workspace ?? null;
    const sameWorkspace =
      (currentWorkspace ? normalizePath(currentWorkspace) : '') ===
      (rootPath ? normalizePath(rootPath) : '');
    if (!sameWorkspace) {
      try {
        const status = await invoke<AgentStatus>('agent_start_server', {
          workspace: rootPath,
          binaryPath: configuredPath,
        });
        updateAgentStore((state) => {
          state.status = status;
        });
      } catch (error) {
        updateAgentStore((state) => {
          state.error = errorMessage(error);
        });
      }
    }
    await Promise.all([
      refreshSessions(),
      refreshCatalogs(),
      refreshForms(),
      refreshActiveSessions(),
      refreshShells(),
      current.activeSessionId ? refreshChildSessions(current.activeSessionId) : Promise.resolve(),
      current.activeSessionId ? refreshMessages(current.activeSessionId) : Promise.resolve(),
      refreshInbox(),
    ]);
    scheduleCatalogRefreshRetries();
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
    const workspace = workspaceRootPath();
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
      await Promise.all([
        refreshSessions(),
        refreshCatalogs(),
        refreshForms(),
        refreshActiveSessions(),
        refreshShells(),
      ]);
      scheduleCatalogRefreshRetries();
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
      state.contextUsage = null;
      state.permissions = [];
      state.forms = [];
      state.inbox = [];
      state.activeSessions = {};
      state.runningShells = [];
      state.childSessions = [];
      state.viewingSessionId = null;
      state.viewingMessages = [];
      state.viewingLoading = false;
      state.streaming = false;
      state.error = null;
      state.sessionCursor = null;
      state.hasMoreSessions = false;
    });
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
    });
  }
}

export async function performSessionsRefresh(reset: boolean, append: boolean): Promise<void> {
  if (get(agentStore).status.state !== 'ready') return;
  if (reset) {
    updateAgentStore((state) => {
      state.loadingSessions = true;
    });
  }
  try {
    const rootPath = workspaceRootPath() || undefined;
    const cursor = append ? get(agentStore).sessionCursor ?? undefined : undefined;
    const response = await agentApi.listSessions({
      directory: rootPath,
      parentId: 'root',
      archived: false,
      limit: 100,
      order: 'desc',
      cursor,
    });
    const normalizedRoot = rootPath ? normalizePath(rootPath) : null;
    const currentRoot = workspaceRootPath();
    const normalizedCurrent = currentRoot ? normalizePath(currentRoot) : null;
    if (normalizedCurrent !== normalizedRoot) {
      updateAgentStore((state) => {
        state.loadingSessions = false;
      });
      return;
    }
    const incoming = ((response?.data ?? []) as AgentSession[])
      .filter((session) => !session.parentID)
      .filter((session) => {
        if (!normalizedRoot) return true;
        const directory = session.location?.directory;
        if (!directory) return false;
        return normalizePath(directory) === normalizedRoot;
      })
      .sort((a, b) => {
        const aTime = a.time?.updated ?? a.time?.created ?? 0;
        const bTime = b.time?.updated ?? b.time?.created ?? 0;
        return bTime - aTime;
      });

    const existing = get(agentStore).sessions;
    const merged = append
      ? [
          ...existing,
          ...incoming.filter((session) => !existing.some((item) => item.id === session.id)),
        ]
      : incoming;
    const nextCursor = response?.cursor?.next ?? null;

    let activeId = get(agentStore).activeSessionId;
    const cachedId = readCachedSession();
    let activeChanged = false;
    if (activeId && !merged.some((session) => session.id === activeId)) {
      activeId = null;
      activeChanged = true;
    }
    if (!activeId && cachedId && merged.some((session) => session.id === cachedId)) {
      activeId = cachedId;
      activeChanged = true;
    }
    if (!activeId && merged.length > 0) {
      activeId = merged[0].id;
      activeChanged = true;
    }

    const activeSession = merged.find((session) => session.id === activeId);
    updateAgentStore((state) => {
      state.sessions = merged;
      state.loadingSessions = false;
      state.sessionCursor = nextCursor;
      state.hasMoreSessions = Boolean(nextCursor);
      if (activeId !== state.activeSessionId || activeChanged) {
        state.activeSessionId = activeId;
        if (activeChanged) {
          state.messages = [];
          state.contextUsage = null;
          state.permissions = [];
          state.inbox = [];
          state.viewingSessionId = null;
          state.viewingMessages = [];
          state.viewingLoading = false;
          state.streaming = false;
          state.streamingProjection = null;
        }
      }
      if (activeSession?.agent) {
        state.selectedAgent = activeSession.agent;
      }
      if (!activeId) {
        state.childSessions = [];
        state.viewingSessionId = null;
        state.viewingMessages = [];
        state.viewingLoading = false;
      }
    });
    if (activeChanged) writeCachedSession(activeId);

    void refreshActiveSessions();
    void refreshShells();
    if (activeId) {
      await Promise.all([
        refreshMessages(activeId),
        refreshActiveSessionPermissions(activeId),
        refreshContextUsage(activeId),
        refreshInbox(activeId),
        refreshChildSessions(activeId),
      ]);
    }
  } catch (error) {
    updateAgentStore((state) => {
      state.loadingSessions = false;
      state.error = errorMessage(error);
    });
  }
}

export function refreshSessions(): Promise<void> {
  const key = workspaceRootPath() || '';
  if (sessionsInFlight && sessionsInFlightKey === key) return sessionsInFlight;
  sessionsInFlightKey = key;
  const task = performSessionsRefresh(true, false).finally(() => {
    if (sessionsInFlight === task) {
      sessionsInFlight = null;
    }
  });
  sessionsInFlight = task;
  return task;
}

export async function loadMoreSessions(): Promise<void> {
  if (get(agentStore).loadingSessions) return;
  if (!get(agentStore).hasMoreSessions) return;
  const key = workspaceRootPath() || '';
  if (sessionsInFlight && sessionsInFlightKey === key) return sessionsInFlight;
  sessionsInFlightKey = key;
  const task = performSessionsRefresh(false, true).finally(() => {
    if (sessionsInFlight === task) sessionsInFlight = null;
  });
  sessionsInFlight = task;
  return task;
}

export async function searchSessions(query: string): Promise<AgentSession[]> {
  if (get(agentStore).status.state !== 'ready') return [];
  try {
    const rootPath = workspaceRootPath() || undefined;
    const response = await agentApi.listSessions({
      directory: rootPath,
      parentId: 'root',
      archived: false,
      search: query,
      limit: 50,
      order: 'desc',
    });
    const normalizedRoot = rootPath ? normalizePath(rootPath) : null;
    return ((response?.data ?? []) as AgentSession[])
      .filter((session) => !session.parentID)
      .filter((session) => {
        if (!normalizedRoot) return true;
        const directory = session.location?.directory;
        if (!directory) return false;
        return normalizePath(directory) === normalizedRoot;
      });
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
    });
    return [];
  }
}

export async function createSession(
  agent?: string,
  options: { title?: string; model?: AgentModelRef; parentId?: string } = {},
): Promise<AgentSession | null> {
  if (get(agentStore).status.state !== 'ready') return null;
  const selected = agent ?? get(agentStore).selectedAgent;
  try {
    const model = options.model ?? (await ensureDefaultModelRef()) ?? undefined;
    const response = await agentApi.createSession({
      title: options.title,
      agent: selected,
      model,
      parentId: options.parentId,
    });
    const created = (response?.data ?? null) as AgentSession | null;
    if (created?.id) {
      resetStreamingProjection();
      writeCachedSession(created.id);
      updateAgentStore((state) => {
        state.activeSessionId = created.id;
        state.messages = [];
        state.childSessions = [];
        state.contextUsage = null;
        state.permissions = [];
        state.inbox = [];
        state.viewingSessionId = null;
        state.viewingMessages = [];
        state.viewingLoading = false;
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
  writeCachedSession(sessionId);
  updateAgentStore((state) => {
    state.activeSessionId = sessionId;
    state.messages = [];
    state.childSessions = [];
    state.contextUsage = null;
    state.permissions = [];
    state.inbox = [];
    state.viewingSessionId = null;
    state.viewingMessages = [];
    state.viewingLoading = false;
    state.streaming = false;
    state.error = null;
    if (session?.agent) state.selectedAgent = session.agent;
  });
  await Promise.all([
    refreshMessages(sessionId),
    refreshActiveSessionPermissions(sessionId),
    refreshContextUsage(sessionId),
    refreshInbox(sessionId),
    refreshChildSessions(sessionId),
    refreshActiveSessions(),
    refreshShells(),
  ]);
}



export function disposeAgentController(): void {
  resetStateRuntime();
  resetResourceRuntime();
  if (initialized) initialized = false;
  initializing = null;
  for (const unlisten of unlisteners.splice(0)) unlisten();
}