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
} from './api';

let initialized = false;
let initializing: Promise<void> | null = null;
const unlisteners: UnlistenFn[] = [];
let refreshTimer: ReturnType<typeof setTimeout> | null = null;
let refreshSessionId: string | null = null;
let sessionsRefreshTimer: ReturnType<typeof setTimeout> | null = null;
let formsRefreshTimer: ReturnType<typeof setTimeout> | null = null;
let catalogsRefreshTimer: ReturnType<typeof setTimeout> | null = null;
let catalogRetryTimers: ReturnType<typeof setTimeout>[] = [];
let streamingWatch: ReturnType<typeof setInterval> | null = null;
let streamingWatchStarted = 0;
let workspaceRefreshTimer: ReturnType<typeof setTimeout> | null = null;
let streamProjection: StreamingProjection | null = null;
let streamFlushTimer: ReturnType<typeof setTimeout> | null = null;
let sessionsInFlight: Promise<void> | null = null;
let sessionsInFlightKey = '';
let catalogsInFlight: Promise<void> | null = null;
let formsInFlight: Promise<void> | null = null;
const messagesInFlight = new Map<string, Promise<void>>();
const messagesRefreshQueued = new Set<string>();
const formsInFlightBySession = new Map<string, Promise<void>>();
const inboxInFlight = new Map<string, Promise<void>>();
const inboxRefreshQueued = new Set<string>();
const STREAM_FLUSH_MS = 50;
const autoApprovedPermissions = new Set<string>();
const SESSION_CACHE_PREFIX = 'mrcode-agent-session:';
let abortEpoch = 0;
let contextUsageInFlight = new Map<string, Promise<void>>();

function configuredBinaryPath(): string | null {
  const value = get(settingsStore).agent?.binaryPath?.trim() ?? '';
  return value || null;
}

function workspaceRootPath(): string | null {
  const storeRoot = get(workspaceStore).rootPath;
  if (storeRoot) return storeRoot;
  const statusWorkspace = get(agentStore).status.workspace;
  return statusWorkspace || null;
}

function modelRefFromModel(model: OpenCodeModel | null | undefined): AgentModelRef | null {
  if (!model) return null;
  const providerID =
    model.providerID ?? (model.id.includes('/') ? model.id.split('/')[0] : '');
  const id = model.modelID ?? model.id;
  if (!providerID || !id) return null;
  return { providerID, id };
}

function preferredDefaultModelRef(): AgentModelRef | null {
  const state = get(agentStore);
  return modelRefFromModel(state.defaultModel) ?? modelRefFromModel(state.models[0]);
}

async function ensureDefaultModelRef(): Promise<AgentModelRef | null> {
  const existing = preferredDefaultModelRef();
  if (existing) return existing;
  for (const delay of [0, 400, 900, 1500]) {
    if (delay > 0) {
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
    await refreshCatalogs();
    const ref = preferredDefaultModelRef();
    if (ref) return ref;
  }
  return null;
}

function normalizePath(path: string): string {
  const normalized = path.replace(/\\/g, '/').replace(/\/+$/, '');
  return normalized || '/';
}

function sessionCacheKey(): string {
  const rootPath = workspaceRootPath();
  return rootPath ? `${SESSION_CACHE_PREFIX}${normalizePath(rootPath)}` : '';
}

function readCachedSession(): string | null {
  if (typeof localStorage === 'undefined') return null;
  const key = sessionCacheKey();
  if (!key) return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeCachedSession(sessionId: string | null): void {
  if (typeof localStorage === 'undefined') return;
  const key = sessionCacheKey();
  if (!key) return;
  try {
    if (sessionId) {
      localStorage.setItem(key, sessionId);
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // Storage unavailable
  }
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

function inboxItemId(item: AgentInboxItem): string {
  if (typeof item.id === 'string' && item.id) return item.id;
  if (typeof item.inboxID === 'string' && item.inboxID) return item.inboxID;
  return '';
}

function stagedRevertMessageId(sessionId: string): string | null {
  const session = get(agentStore).sessions.find((item) => item.id === sessionId);
  const revert = (session as { revert?: { messageID?: unknown; messageId?: unknown } } | undefined)?.revert;
  if (typeof revert?.messageID === 'string' && revert.messageID) return revert.messageID;
  if (typeof revert?.messageId === 'string' && revert.messageId) return revert.messageId;
  return null;
}

function applyRevertBoundary(messages: AgentMessage[], sessionId: string): AgentMessage[] {
  const boundary = stagedRevertMessageId(sessionId);
  if (!boundary) return messages;
  const index = messages.findIndex((message) => message.id === boundary);
  return index === -1 ? messages : messages.slice(0, index);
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

function scheduleSessionsRefresh(): void {
  if (sessionsRefreshTimer) return;
  sessionsRefreshTimer = setTimeout(() => {
    sessionsRefreshTimer = null;
    void refreshSessions();
  }, 120);
}

function scheduleFormsRefresh(): void {
  if (formsRefreshTimer) return;
  formsRefreshTimer = setTimeout(() => {
    formsRefreshTimer = null;
    void refreshForms();
  }, 120);
}

function clearCatalogRetryTimers(): void {
  for (const timer of catalogRetryTimers) {
    clearTimeout(timer);
  }
  catalogRetryTimers = [];
}

function scheduleCatalogsRefresh(): void {
  if (catalogsRefreshTimer) return;
  catalogsRefreshTimer = setTimeout(() => {
    catalogsRefreshTimer = null;
    void refreshCatalogs();
  }, 250);
}

function scheduleCatalogRefreshRetries(): void {
  clearCatalogRetryTimers();
  const delays = [700, 1800, 3500, 7000];
  for (const delay of delays) {
    const timer = setTimeout(() => {
      catalogRetryTimers = catalogRetryTimers.filter((item) => item !== timer);
      if (get(agentStore).status.state !== 'ready') return;
      void refreshCatalogs().then(() => {
        if (get(agentStore).models.length > 0) {
          clearCatalogRetryTimers();
        }
      });
    }, delay);
    catalogRetryTimers.push(timer);
  }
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

function handleSessionListEvent(eventType: string, data: Record<string, unknown>): void {
  const sessionId =
    (typeof data.sessionID === 'string' && data.sessionID) ||
    (typeof data.sessionId === 'string' && data.sessionId) ||
    '';
  if (eventType === 'session.deleted' && sessionId) {
    updateAgentStore((state) => {
      state.sessions = state.sessions.filter((session) => session.id !== sessionId);
      if (state.activeSessionId === sessionId) {
        state.activeSessionId = null;
        state.messages = [];
        state.permissions = [];
        state.inbox = [];
        state.streaming = false;
        state.streamingProjection = null;
        writeCachedSession(null);
      }
    });
    scheduleSessionsRefresh();
    return;
  }
  if (eventType === 'session.renamed' && sessionId && typeof data.title === 'string') {
    updateAgentStore((state) => {
      const session = state.sessions.find((item) => item.id === sessionId);
      if (session) session.title = data.title as string;
    });
  }
  if ((eventType === 'session.agent.selected' || eventType === 'session.agent') && sessionId) {
    const agent = typeof data.agent === 'string' ? data.agent : null;
    if (agent) {
      updateAgentStore((state) => {
        const session = state.sessions.find((item) => item.id === sessionId);
        if (session) session.agent = agent;
        if (state.activeSessionId === sessionId) state.selectedAgent = agent;
      });
    }
  }
  if (eventType === 'session.model.selected' && sessionId) {
    const model = data.model as AgentModelRef | undefined;
    if (model && typeof model.id === 'string') {
      updateAgentStore((state) => {
        const session = state.sessions.find((item) => item.id === sessionId);
        if (session) session.model = model;
      });
    }
  }
  if (eventType === 'session.revert.staged' && sessionId) {
    const revert = data.revert as { messageID?: unknown } | undefined;
    const messageID = typeof revert?.messageID === 'string' ? revert.messageID : null;
    if (messageID) {
      updateAgentStore((state) => {
        const session = state.sessions.find((item) => item.id === sessionId);
        if (session) {
          (session as { revert?: { messageID: string } }).revert = { messageID };
        }
        if (state.activeSessionId === sessionId) {
          const boundary = state.messages.findIndex((message) => message.id === messageID);
          if (boundary >= 0) state.messages = state.messages.slice(0, boundary);
          state.streamingProjection = null;
        }
      });
    }
  }
  if (eventType === 'session.revert.cleared' && sessionId) {
    updateAgentStore((state) => {
      const session = state.sessions.find((item) => item.id === sessionId);
      if (session) delete (session as { revert?: unknown }).revert;
    });
  }
  if (eventType === 'session.revert.committed' && sessionId) {
    updateAgentStore((state) => {
      const session = state.sessions.find((item) => item.id === sessionId);
      if (session) delete (session as { revert?: unknown }).revert;
    });
  }
  if (
    (eventType === 'session.revert.staged' ||
      eventType === 'session.revert.cleared' ||
      eventType === 'session.revert.committed') &&
    sessionId
  ) {
    scheduleMessagesRefresh(sessionId);
  }
  scheduleSessionsRefresh();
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

  if (eventType.startsWith('form.')) {
    scheduleFormsRefresh();
  }

  const isCompactionEvent = eventType.startsWith('session.compaction.');
  if (isCompactionEvent) {
    const compactionSessionId = eventSessionId || state.activeSessionId || '';
    if (
      compactionSessionId &&
      (!state.activeSessionId || compactionSessionId === state.activeSessionId)
    ) {
      scheduleMessagesRefresh(compactionSessionId);
      if (eventType === 'session.compaction.ended' || eventType === 'session.compaction.failed') {
        void refreshContextUsage(compactionSessionId);
        void refreshInbox(compactionSessionId);
        dispatchWorkspaceRefresh();
        scheduleSessionsRefresh();
      }
    }
  }

  if (
    eventType.startsWith('model.') ||
    eventType.startsWith('provider.') ||
    eventType.startsWith('credential.') ||
    eventType.startsWith('integration.') ||
    eventType.startsWith('agent.')
  ) {
    scheduleCatalogsRefresh();
  }

  const sessionListEvents = [
    'session.created',
    'session.updated',
    'session.renamed',
    'session.deleted',
    'session.archived',
    'session.unarchived',
    'session.moved',
    'session.forked',
    'session.agent.selected',
    'session.model.selected',
    'session.revert.staged',
    'session.revert.cleared',
    'session.revert.committed',
  ];
  if (sessionListEvents.includes(eventType)) {
    handleSessionListEvent(eventType, data);
  }

  if (eventType.startsWith('session.inbox.')) {
    const targetSessionId = eventSessionId || state.activeSessionId || '';
    const inboxID = typeof data.inboxID === 'string' ? data.inboxID : '';
    const isActive =
      Boolean(targetSessionId) &&
      (!state.activeSessionId || targetSessionId === state.activeSessionId);
    if (isActive && targetSessionId) {
      if (eventType === 'session.inbox.enqueued' && inboxID) {
        const item = data.item as Record<string, unknown> | undefined;
        if (item) {
          updateAgentStore((draft) => {
            if (draft.activeSessionId !== targetSessionId) return;
            if (draft.inbox.some((entry) => inboxItemId(entry) === inboxID)) return;
            draft.inbox = [
              ...draft.inbox,
              {
                id: inboxID,
                sessionID: targetSessionId,
                type: typeof item.type === 'string' ? item.type : undefined,
                payload:
                  item.payload && typeof item.payload === 'object'
                    ? (item.payload as Record<string, unknown>)
                    : undefined,
                delivery: item.delivery,
                time: { created: Date.now() },
              } as AgentInboxItem,
            ];
          });
        }
      }
      if (eventType === 'session.inbox.cancelled' && inboxID) {
        updateAgentStore((draft) => {
          if (draft.activeSessionId !== targetSessionId) return;
          draft.inbox = draft.inbox.filter((entry) => inboxItemId(entry) !== inboxID);
        });
      }
      if (eventType === 'session.inbox.delivered' && inboxID) {
        updateAgentStore((draft) => {
          if (draft.activeSessionId !== targetSessionId) return;
          draft.inbox = draft.inbox.filter((entry) => inboxItemId(entry) !== inboxID);
        });
        scheduleMessagesRefresh(targetSessionId);
      }
      if (eventType === 'session.inbox.delivery.changed' && inboxID) {
        const delivery = data.delivery;
        updateAgentStore((draft) => {
          if (draft.activeSessionId !== targetSessionId) return;
          draft.inbox = draft.inbox.map((entry) =>
            inboxItemId(entry) === inboxID ? { ...entry, delivery } : entry
          );
        });
      }
      void refreshInbox(targetSessionId);
    }
    return;
  }

  const isTimelineEvent =
    eventType.startsWith('session.text.') ||
    eventType.startsWith('session.reasoning.') ||
    eventType.startsWith('session.tool.') ||
    eventType === 'session.execution.started' ||
    eventType === 'session.execution.succeeded' ||
    eventType === 'session.execution.failed' ||
    eventType === 'session.execution.interrupted' ||
    eventType === 'session.error' ||
    eventType === 'session.idle' ||
    eventType.startsWith('session.message.') ||
    eventType.startsWith('session.compaction.') ||
    eventType.startsWith('message');

  if (eventSessionId && state.activeSessionId && eventSessionId !== state.activeSessionId) {
    if (!isTimelineEvent) {
      scheduleMessagesRefresh(state.activeSessionId);
    }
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

  if (eventType === 'session.error') {
    const rawError = data.error;
    let message = '';
    if (typeof rawError === 'string') {
      message = rawError;
    } else if (rawError && typeof rawError === 'object') {
      const record = rawError as Record<string, unknown>;
      message = typeof record.message === 'string' ? record.message : '';
      if (!message && record.data && typeof record.data === 'object') {
        const inner = record.data as Record<string, unknown>;
        if (typeof inner.message === 'string') message = inner.message;
      }
    }
    updateAgentStore((state) => {
      if (!eventSessionId || !state.activeSessionId || eventSessionId === state.activeSessionId) {
        state.error = message || 'Agent request failed';
        state.streaming = false;
      }
    });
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
      const session = draft.sessions.find((item) => item.id === eventSessionId);
      if (session?.time) session.time.busy = Date.now();
    });
    if (eventSessionId) startStreamingWatch(eventSessionId);
  }

  if (finished) {
    flushStreamProjection();
    updateAgentStore((draft) => {
      draft.streaming = false;
      const session = draft.sessions.find((item) => item.id === eventSessionId);
      if (session?.time) {
        session.time.idle = Date.now();
        session.time.busy = undefined;
      }
    });
    stopStreamingWatch();
    dispatchWorkspaceRefresh();
    const inboxSessionId = eventSessionId || state.activeSessionId || '';
    if (inboxSessionId) {
      void refreshInbox(inboxSessionId);
      void refreshContextUsage(inboxSessionId);
    }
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
      eventType.startsWith('session.compaction.') ||
      eventType.startsWith('session.permissions'))
  ) {
    scheduleMessagesRefresh(eventSessionId || state.activeSessionId || undefined);
  }
}

async function refreshActiveSessionPermissions(sessionId: string): Promise<void> {
  try {
    const response = await agentApi.listPermissions(sessionId);
    const permissions = (response?.data ?? []).map((permission) =>
      normalizePermission({
        ...(permission as AgentPermission),
        sessionID: permissionSessionId(permission as AgentPermission) || sessionId,
      })
    );
    if (get(agentStore).activeSessionId !== sessionId) return;
    updateAgentStore((state) => {
      const byId = new Map<string, AgentPermission>();
      for (const permission of state.permissions) {
        if (permissionSessionId(permission) === sessionId) {
          byId.set(permission.id, permission);
        }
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

export async function refreshInbox(sessionId?: string): Promise<void> {
  const target = sessionId ?? get(agentStore).activeSessionId;
  if (!target || get(agentStore).status.state !== 'ready') return;
  const existing = inboxInFlight.get(target);
  if (existing) {
    inboxRefreshQueued.add(target);
    return existing;
  }
  const task = (async () => {
    try {
      const response = await agentApi.listInbox(target);
      if (get(agentStore).activeSessionId !== target) return;
      updateAgentStore((state) => {
        state.inbox = response?.data ?? [];
      });
    } catch {
      updateAgentStore((state) => {
        state.inbox = [];
      });
    }
  })().finally(() => {
    inboxInFlight.delete(target);
    if (inboxRefreshQueued.delete(target)) {
      void refreshInbox(target);
    }
  });
  inboxInFlight.set(target, task);
  return task;
}

function normalizeContextUsage(
  sessionId: string,
  response: { data?: unknown } | null | undefined
): AgentContextUsage | null {
  const data = response?.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const record = data as Record<string, unknown>;
  const windowRecord =
    record.window && typeof record.window === 'object' && !Array.isArray(record.window)
      ? (record.window as Record<string, unknown>)
      : {};
  const asNumber = (value: unknown): number | null => {
    const parsed = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  };
  const estimatedRaw = asNumber(record.estimatedTotal);
  const estimatedTotal = estimatedRaw ?? 0;
  const measured = asNumber(windowRecord.measured) ?? 0;
  const limit = asNumber(windowRecord.limit);
  const cache =
    record.cache && typeof record.cache === 'object' && !Array.isArray(record.cache)
      ? (record.cache as Record<string, unknown>)
      : {};
  const lastCache =
    cache.last && typeof cache.last === 'object' && !Array.isArray(cache.last)
      ? (cache.last as Record<string, unknown>)
      : {};
  return {
    sessionID: typeof record.sessionID === 'string' ? record.sessionID : sessionId,
    usedTokens: estimatedRaw !== null ? estimatedTotal : measured,
    limit: limit !== null && limit > 0 ? limit : null,
    estimatedTotal,
    measured,
    compacted: Boolean(record.compacted),
    compactionCount: asNumber(record.compactionCount) ?? 0,
    cacheRead: asNumber(lastCache.cacheRead) ?? undefined,
    cacheWrite: asNumber(lastCache.cacheWrite) ?? undefined,
  };
}

export async function refreshContextUsage(sessionId?: string): Promise<void> {
  const target = sessionId ?? get(agentStore).activeSessionId;
  if (!target || get(agentStore).status.state !== 'ready') return;
  const existing = contextUsageInFlight.get(target);
  if (existing) return existing;
  const task = (async () => {
    try {
      const response = await agentApi.getContextUsage(target);
      if (get(agentStore).activeSessionId !== target) return;
      const usage = normalizeContextUsage(target, response);
      if (!usage) return;
      updateAgentStore((state) => {
        if (state.activeSessionId === target) state.contextUsage = usage;
      });
    } catch {
      // Context usage is best-effort; older servers may not expose the endpoint.
    }
  })().finally(() => {
    contextUsageInFlight.delete(target);
  });
  contextUsageInFlight.set(target, task);
  return task;
}

export async function refreshForms(): Promise<void> {
  if (get(agentStore).status.state !== 'ready') return;
  if (formsInFlight) return formsInFlight;
  const task = (async () => {
    try {
      const response = await agentApi.listForms();
      updateAgentStore((state) => {
        state.forms = (response?.data ?? []) as AgentForm[];
      });
    } catch {
      // Forms endpoint may be unavailable on older servers.
    }
  })().finally(() => {
    formsInFlight = null;
  });
  formsInFlight = task;
  return task;
}

export async function refreshSessionForms(sessionId: string): Promise<AgentForm[]> {
  if (get(agentStore).status.state !== 'ready') return [];
  const existing = formsInFlightBySession.get(sessionId);
  if (existing) return [];
  const task = (async () => {
    try {
      const response = await agentApi.listSessionForms(sessionId);
      return response?.data ?? [];
    } catch {
      return [];
    }
  })().finally(() => {
    formsInFlightBySession.delete(sessionId);
  });
  formsInFlightBySession.set(sessionId, task.then(() => {}));
  return task;
}

export async function refreshCatalogs(): Promise<void> {
  if (get(agentStore).status.state !== 'ready') return;
  if (catalogsInFlight) return catalogsInFlight;
  const task = (async () => {
    const [agents, commands, models, defaultModel, providers] = await Promise.allSettled([
      agentApi.listAgents(),
      agentApi.listCommands(),
      agentApi.listModels(),
      agentApi.getDefaultModel(),
      agentApi.listProviders(),
    ]);
    updateAgentStore((state) => {
      if (agents.status === 'fulfilled') state.agents = (agents.value?.data ?? []) as OpenCodeAgent[];
      if (commands.status === 'fulfilled') {
        state.commands = (commands.value?.data ?? []) as OpenCodeCommand[];
      }
      if (models.status === 'fulfilled') {
        state.models = (models.value?.data ?? []) as OpenCodeModel[];
      }
      if (defaultModel.status === 'fulfilled') {
        state.defaultModel = (defaultModel.value?.data ?? null) as OpenCodeModel | null;
      }
    });
    void providers;
  })().finally(() => {
    catalogsInFlight = null;
  });
  catalogsInFlight = task;
  return task;
}

export async function listSkills(): Promise<OpenCodeSkill[]> {
  try {
    const response = await agentApi.listSkills();
    return (response?.data ?? []) as OpenCodeSkill[];
  } catch {
    return [];
  }
}

export async function listProviders(): Promise<OpenCodeProvider[]> {
  try {
    const response = await agentApi.listProviders();
    return (response?.data ?? []) as OpenCodeProvider[];
  } catch {
    return [];
  }
}

export async function searchAgentFiles(query: string, type?: 'file' | 'directory') {
  const rootPath = workspaceRootPath() || undefined;
  const response = await agentApi.searchFiles(query, rootPath, type);
  const data = response?.data as unknown;
  if (Array.isArray(data)) return data;
  if (data && typeof data === 'object' && Array.isArray((data as { files?: unknown[] }).files)) {
    return (data as { files: unknown[] }).files;
  }
  return [];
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
      register<unknown>('agent://resync', () => {
        updateAgentStore((state) => {
          state.resyncing = true;
        });
        void Promise.all([
          refreshSessions(),
          refreshCatalogs(),
          refreshForms(),
          get(agentStore).activeSessionId
            ? refreshMessages(get(agentStore).activeSessionId as string)
            : Promise.resolve(),
          get(agentStore).activeSessionId
            ? refreshContextUsage(get(agentStore).activeSessionId as string)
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
      refreshCatalogs(),
      refreshForms(),
      current.activeSessionId ? refreshMessages(current.activeSessionId) : Promise.resolve(),
      refreshInbox(),
    ]);
    if (get(agentStore).models.length === 0) {
      scheduleCatalogRefreshRetries();
    }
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
      await Promise.all([refreshSessions(), refreshCatalogs(), refreshForms()]);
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

async function performSessionsRefresh(reset: boolean, append: boolean): Promise<void> {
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
          state.streaming = false;
          state.streamingProjection = null;
        }
      }
      if (activeSession?.agent) {
        state.selectedAgent = activeSession.agent;
      }
    });
    if (activeChanged) writeCachedSession(activeId);

    if (activeId) {
      await Promise.all([
        refreshMessages(activeId),
        refreshActiveSessionPermissions(activeId),
        refreshContextUsage(activeId),
        refreshInbox(activeId),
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
        state.contextUsage = null;
        state.permissions = [];
        state.inbox = [];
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
    state.contextUsage = null;
    state.permissions = [];
    state.inbox = [];
    state.streaming = false;
    state.error = null;
    if (session?.agent && session.agent !== 'plan') state.selectedAgent = session.agent;
  });
  await Promise.all([
    refreshMessages(sessionId),
    refreshActiveSessionPermissions(sessionId),
    refreshContextUsage(sessionId),
    refreshInbox(sessionId),
  ]);
}

export async function refreshMessages(sessionId?: string): Promise<void> {
  const target = sessionId ?? get(agentStore).activeSessionId;
  if (!target || get(agentStore).status.state !== 'ready') return;
  const existing = messagesInFlight.get(target);
  if (existing) {
    messagesRefreshQueued.add(target);
    return existing;
  }
  updateAgentStore((state) => {
    state.loadingMessages = true;
  });
  const task = (async () => {
    try {
      const response = await agentApi.getMessages(target);
      if (get(agentStore).activeSessionId !== target) return;
      if (!get(agentStore).streaming) {
        streamProjection = null;
      }
      updateAgentStore((state) => {
        const list = (response?.data ?? []) as AgentMessage[];
        const ordered = list
          .map((message, index) => ({ message, index }))
          .sort((left, right) => {
            const leftTime =
              typeof left.message.time?.created === 'number'
                ? left.message.time.created
                : 0;
            const rightTime =
              typeof right.message.time?.created === 'number'
                ? right.message.time.created
                : 0;
            if (leftTime !== rightTime) return leftTime - rightTime;
            return left.index - right.index;
          })
          .map((entry) => entry.message);
        state.messages = applyRevertBoundary(ordered, target);
        state.loadingMessages = false;
        if (!state.streaming) {
          state.streamingProjection = null;
        }
      });
      if (!get(agentStore).streaming) void refreshContextUsage(target);
    } catch (error) {
      updateAgentStore((state) => {
        state.loadingMessages = false;
        state.error = errorMessage(error);
      });
    }
  })().finally(() => {
    messagesInFlight.delete(target);
    if (messagesRefreshQueued.delete(target)) {
      void refreshMessages(target);
    }
  });
  messagesInFlight.set(target, task);
  return task;
}

function promptExtraWithDelivery(
  extra: PromptExtra | undefined,
  delivery: 'steer' | 'queue' | undefined,
): PromptExtra | undefined {
  if (!delivery || extra?.delivery !== undefined) return extra;
  return { ...(extra ?? {}), delivery };
}

export async function sendPrompt(
  text: string,
  extra?: PromptExtra,
  options: {
    sessionId?: string;
    createIfMissing?: boolean;
    delivery?: 'steer' | 'queue';
  } = {},
): Promise<boolean> {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (get(agentStore).status.state !== 'ready') {
    updateAgentStore((state) => {
      state.error = 'OpenCode server is not ready';
    });
    return false;
  }

  let sessionId = options.sessionId ?? get(agentStore).activeSessionId;
  if (!sessionId && options.createIfMissing !== false) {
    const session = await createSession();
    sessionId = session?.id ?? get(agentStore).activeSessionId;
  }
  if (!sessionId) return false;

  const activeSession = get(agentStore).sessions.find((session) => session.id === sessionId);
  if (activeSession && !activeSession.model) {
    const ref = await ensureDefaultModelRef();
    if (ref) {
      try {
        await agentApi.setModel(sessionId, ref);
        updateAgentStore((state) => {
          const session = state.sessions.find((item) => item.id === sessionId);
          if (session) session.model = ref;
        });
      } catch {
        // Let the prompt request surface any model error.
      }
    }
  }

  const stateBeforeSend = get(agentStore);
  const wasStreaming = stateBeforeSend.streaming;
  const requestedDelivery = options.delivery ?? (extra?.delivery as 'steer' | 'queue' | undefined);
  const delivery = requestedDelivery ?? (wasStreaming ? 'queue' : undefined);
  const payloadExtra = promptExtraWithDelivery(extra, delivery);
  const shouldStartStreaming = !wasStreaming && delivery !== 'queue';
  const startedEpoch = abortEpoch;

  try {
    if (shouldStartStreaming) {
      resetStreamingProjection();
    }
    await agentApi.sendPrompt(sessionId, trimmed, payloadExtra);
    if (startedEpoch !== abortEpoch) {
      scheduleMessagesRefresh(sessionId);
      return false;
    }
    updateAgentStore((state) => {
      state.error = null;
      if (shouldStartStreaming) {
        state.streaming = true;
      }
    });
    if (shouldStartStreaming) {
      startStreamingWatch(sessionId);
      scheduleMessagesRefresh(sessionId);
    }
    void refreshInbox(sessionId);
    return true;
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
      if (!wasStreaming) state.streaming = false;
    });
    return false;
  }
}

export async function runCommandOnSession(
  sessionId: string,
  name: string,
  text: string,
  extra?: PromptExtra,
): Promise<boolean> {
  if (get(agentStore).status.state !== 'ready') return false;
  const activeSession = get(agentStore).sessions.find((session) => session.id === sessionId);
  if (activeSession && !activeSession.model) {
    const ref = await ensureDefaultModelRef();
    if (ref) {
      try {
        await agentApi.setModel(sessionId, ref);
        updateAgentStore((state) => {
          const session = state.sessions.find((item) => item.id === sessionId);
          if (session) session.model = ref;
        });
      } catch {
        // Let the command request surface any model error.
      }
    }
  }
  const wasStreaming = get(agentStore).streaming;
  const requestedDelivery = extra?.delivery as 'steer' | 'queue' | undefined;
  const delivery = requestedDelivery ?? (wasStreaming ? 'queue' : undefined);
  const payloadExtra = promptExtraWithDelivery(extra, delivery);
  const shouldStartStreaming = !wasStreaming && delivery !== 'queue';
  const startedEpoch = abortEpoch;
  try {
    if (shouldStartStreaming) {
      resetStreamingProjection();
    }
    await agentApi.runCommand(sessionId, name, text, payloadExtra);
    if (startedEpoch !== abortEpoch) {
      scheduleMessagesRefresh(sessionId);
      return false;
    }
    updateAgentStore((state) => {
      state.error = null;
      if (shouldStartStreaming) {
        state.streaming = true;
      }
    });
    if (shouldStartStreaming) {
      startStreamingWatch(sessionId);
      scheduleMessagesRefresh(sessionId);
    }
    void refreshInbox(sessionId);
    return true;
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
      if (!wasStreaming) state.streaming = false;
    });
    return false;
  }
}

export async function runVisualCommand(
  name: string,
  args: string,
  options: { sessionId?: string } = {},
): Promise<boolean> {
  await initializeAgent();
  if (get(agentStore).status.state !== 'ready') {
    await ensureAgent();
  }
  let sessionId = options.sessionId ?? get(agentStore).activeSessionId;
  if (!sessionId) {
    const session = await createSession();
    sessionId = session?.id ?? get(agentStore).activeSessionId;
  }
  if (!sessionId) {
    updateAgentStore((state) => {
      state.error = 'OpenCode server is not ready';
    });
    return false;
  }
  return runCommandOnSession(sessionId, name, args);
}

export async function runShellCommand(command: string): Promise<Record<string, unknown> | null> {
  const trimmed = command.trim();
  if (!trimmed || get(agentStore).status.state !== 'ready') return null;
  try {
    const sessionId = get(agentStore).activeSessionId;
    if (sessionId) {
      const response = await agentApi.runSessionShell(sessionId, trimmed);
      scheduleMessagesRefresh(sessionId);
      return (response?.data ?? {}) as Record<string, unknown>;
    }
    const response = await agentApi.runShell(trimmed);
    return (response?.data ?? {}) as Record<string, unknown>;
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
    });
    return null;
  }
}

export async function abortCurrentSession(): Promise<void> {
  const sessionId = get(agentStore).activeSessionId;
  if (!sessionId) return;
  abortEpoch += 1;
  stopStreamingWatch();
  resetStreamingProjection();
  updateAgentStore((state) => {
    state.streaming = false;
    const session = state.sessions.find((item) => item.id === sessionId);
    if (session?.time) {
      session.time.idle = Date.now();
      delete session.time.busy;
    }
  });
  try {
    await agentApi.abortSession(sessionId);
    await refreshMessages(sessionId);
    void refreshContextUsage(sessionId);
    void refreshInbox(sessionId);
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
    });
  }
}

export async function respondPermission(
  sessionId: string, requestId: string, decision: 'once' | 'always' | 'reject',
  message?: string
): Promise<boolean> {
  try {
    await agentApi.respondPermission(sessionId, requestId, decision, message);
    removePermission(requestId);
    scheduleMessagesRefresh(sessionId);
    if (decision !== 'reject') {
      setTimeout(() => {
        dispatchWorkspaceRefresh();
      }, 400);
    }
    return true;
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
    });
    return false;
  }
}

export async function setSelectedAgent(agent: string): Promise<void> {
  const previous = get(agentStore).selectedAgent;
  updateAgentStore((state) => {
    state.selectedAgent = agent;
  });
  const sessionId = get(agentStore).activeSessionId;
  if (!sessionId || get(agentStore).status.state !== 'ready') return;
  try {
    await agentApi.setMode(sessionId, agent);
    updateAgentStore((state) => {
      const session = state.sessions.find((item) => item.id === sessionId);
      if (session) session.agent = agent;
    });
  } catch (error) {
    updateAgentStore((state) => {
      if (state.selectedAgent === agent) state.selectedAgent = previous;
      state.error = errorMessage(error);
    });
  }
}

export async function setSelectedModel(model: AgentModelRef): Promise<void> {
  const sessionId = get(agentStore).activeSessionId;
  let previous: AgentModelRef | undefined;
  updateAgentStore((state) => {
    const session = state.sessions.find((item) => item.id === sessionId);
    if (session) {
      previous = session.model;
      session.model = model;
    }
  });
  if (!sessionId || get(agentStore).status.state !== 'ready') return;
  try {
    await agentApi.setModel(sessionId, model);
  } catch (error) {
    updateAgentStore((state) => {
      const session = state.sessions.find((item) => item.id === sessionId);
      if (session && session.model === model) session.model = previous;
      state.error = errorMessage(error);
    });
  }
}

export async function renameSession(sessionId: string, title: string): Promise<void> {
  try {
    await agentApi.updateSession(sessionId, { title });
    updateAgentStore((state) => {
      const session = state.sessions.find((item) => item.id === sessionId);
      if (session) session.title = title;
    });
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
    });
  }
}

export async function deleteSession(sessionId: string): Promise<void> {
  try {
    await agentApi.deleteSession(sessionId);
    if (get(agentStore).activeSessionId === sessionId) {
      writeCachedSession(null);
    }
    await refreshSessions();
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
    });
  }
}

export async function archiveSession(sessionId: string, archived: boolean): Promise<void> {
  try {
    await agentApi.updateSession(sessionId, { archived });
    if (get(agentStore).activeSessionId === sessionId && archived) {
      writeCachedSession(null);
    }
    await refreshSessions();
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
    });
  }
}

export async function forkSession(sessionId?: string, before?: string): Promise<AgentSession | null> {
  const target = sessionId ?? get(agentStore).activeSessionId;
  if (!target) return null;
  try {
    const response = await agentApi.forkSession(target, before);
    const created = (response?.data ?? null) as AgentSession | null;
    await refreshSessions();
    if (created?.id) {
      writeCachedSession(created.id);
      await selectSession(created.id);
    }
    return created;
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
    });
    return null;
  }
}

export async function compactSession(sessionId?: string): Promise<void> {
  const target = sessionId ?? get(agentStore).activeSessionId;
  if (!target) return;
  try {
    await agentApi.compactSession(target);
    scheduleMessagesRefresh(target);
    void refreshInbox(target);
    void refreshContextUsage(target);
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
    });
  }
}

const SIDE_QUESTION_PREFIX = [
  'The user is asking a quick side question about the conversation so far.',
  'Answer directly and concisely in markdown from what you already know.',
  'Do not call any tools and do not take any actions.',
].join(' ');

export async function generateSideQuestion(
  question: string,
  sessionId?: string
): Promise<{ text: string; tokens?: unknown; cost?: unknown }> {
  const trimmed = question.trim();
  if (!trimmed) throw new Error('Question is empty');
  if (get(agentStore).status.state !== 'ready') {
    throw new Error('OpenCode server is not ready');
  }
  let target = sessionId ?? get(agentStore).activeSessionId;
  if (!target) {
    const created = await createSession();
    target = created?.id ?? get(agentStore).activeSessionId;
  }
  if (!target) throw new Error('No active session');
  try {
    const response = await agentApi.generateFromSession(
      target,
      `${SIDE_QUESTION_PREFIX}\n\n${trimmed}`
    );
    const data = response?.data ?? {};
    const text = typeof data.text === 'string' ? data.text : '';
    if (!text.trim()) throw new Error('OpenCode returned an empty answer');
    void refreshContextUsage(target);
    return { text, tokens: data.tokens, cost: data.cost };
  } catch (error) {
    const message = errorMessage(error);
    updateAgentStore((state) => {
      state.error = message;
    });
    throw new Error(message);
  }
}

export async function revertStage(messageId: string): Promise<boolean> {
  const sessionId = get(agentStore).activeSessionId;
  if (!sessionId) return false;
  const wasStreaming = get(agentStore).streaming;
  const pendingInbox = get(agentStore).inbox;
  try {
    if (wasStreaming) {
      try {
        await agentApi.abortSession(sessionId);
      } catch {
        // The run may already have finished.
      }
    }
    await agentApi.revertStage(sessionId, messageId);
    if (pendingInbox.length > 0) {
      await Promise.allSettled(
        pendingInbox.map((item) => {
          const id = inboxItemId(item);
          return id ? agentApi.cancelInbox(sessionId, id) : Promise.resolve();
        })
      );
    }
    stopStreamingWatch();
    updateAgentStore((state) => {
      if (state.activeSessionId !== sessionId) return;
      const boundary = state.messages.findIndex((message) => message.id === messageId);
      if (boundary >= 0) state.messages = state.messages.slice(0, boundary);
      state.streaming = false;
      state.streamingProjection = null;
      state.inbox = [];
      state.error = null;
      const session = state.sessions.find((item) => item.id === sessionId);
      if (session) {
        (session as { revert?: { messageID: string } }).revert = { messageID: messageId };
      }
    });
    streamProjection = null;
    await refreshSessions();
    await refreshMessages(sessionId);
    dispatchWorkspaceRefresh();
    return true;
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
    });
    return false;
  }
}

export async function revertCommit(): Promise<void> {
  const sessionId = get(agentStore).activeSessionId;
  if (!sessionId) return;
  try {
    await agentApi.revertCommit(sessionId);
    await refreshSessions();
    await refreshMessages(sessionId);
    dispatchWorkspaceRefresh();
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
    });
  }
}

export async function revertClear(): Promise<void> {
  const sessionId = get(agentStore).activeSessionId;
  if (!sessionId) return;
  try {
    await agentApi.revertClear(sessionId);
    await refreshSessions();
    await refreshMessages(sessionId);
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
    });
  }
}

export async function cancelInboxItem(inboxId: string): Promise<void> {
  const sessionId = get(agentStore).activeSessionId;
  if (!sessionId) return;
  const previous = get(agentStore).inbox;
  updateAgentStore((state) => {
    if (state.activeSessionId !== sessionId) return;
    state.inbox = state.inbox.filter((item) => inboxItemId(item) !== inboxId);
  });
  try {
    await agentApi.cancelInbox(sessionId, inboxId);
    await refreshInbox(sessionId);
  } catch (error) {
    updateAgentStore((state) => {
      if (state.activeSessionId === sessionId) state.inbox = previous;
      state.error = errorMessage(error);
    });
  }
}

export async function replyAgentForm(form: AgentForm, answer: Record<string, unknown>): Promise<void> {
  const sessionId = form.sessionID || get(agentStore).activeSessionId;
  if (!sessionId) return;
  try {
    await agentApi.replyForm(sessionId, form.id, answer);
    updateAgentStore((state) => {
      state.forms = state.forms.filter((item) => item.id !== form.id);
    });
    scheduleMessagesRefresh(sessionId);
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
    });
  }
}

export async function cancelAgentForm(form: AgentForm, message?: string): Promise<void> {
  const sessionId = form.sessionID || get(agentStore).activeSessionId;
  if (!sessionId) return;
  try {
    await agentApi.cancelForm(sessionId, form.id, message);
    updateAgentStore((state) => {
      state.forms = state.forms.filter((item) => item.id !== form.id);
    });
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
    });
  }
}

export async function refreshSavedPermissions(): Promise<SavedPermission[]> {
  try {
    const response = await agentApi.listSavedPermissions();
    return response?.data ?? [];
  } catch {
    return [];
  }
}

export function clearAgentError(): void {
  updateAgentStore((state) => {
    state.error = null;
  });
}

export function disposeAgentController(): void {
  clearRefreshTimer();
  if (sessionsRefreshTimer) {
    clearTimeout(sessionsRefreshTimer);
    sessionsRefreshTimer = null;
  }
  if (formsRefreshTimer) {
    clearTimeout(formsRefreshTimer);
    formsRefreshTimer = null;
  }
  if (catalogsRefreshTimer) {
    clearTimeout(catalogsRefreshTimer);
    catalogsRefreshTimer = null;
  }
  clearCatalogRetryTimers();
  if (workspaceRefreshTimer) {
    clearTimeout(workspaceRefreshTimer);
    workspaceRefreshTimer = null;
  }
  if (streamFlushTimer) {
    clearTimeout(streamFlushTimer);
    streamFlushTimer = null;
  }
  streamProjection = null;
  sessionsInFlight = null;
  catalogsInFlight = null;
  formsInFlight = null;
  messagesInFlight.clear();
  contextUsageInFlight.clear();
  messagesRefreshQueued.clear();
  formsInFlightBySession.clear();
  inboxInFlight.clear();
  inboxRefreshQueued.clear();
  autoApprovedPermissions.clear();
  stopStreamingWatch();
  for (const unlisten of unlisteners.splice(0)) {
    unlisten();
  }
  initialized = false;
  initializing = null;
}
