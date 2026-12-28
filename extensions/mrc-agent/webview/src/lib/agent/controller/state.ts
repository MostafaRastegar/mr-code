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
  type PermissionDecision,
  type PermissionResolutionDecision,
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
  refreshActiveSessions,
  refreshCatalogs,
  refreshChildSessions,
  refreshForms,
  refreshShells,
  refreshViewingMessages,
} from './resources';
import { refreshSessions } from './lifecycle';
import { refreshMessages } from './messages';

export let refreshTimer: ReturnType<typeof setTimeout> | null = null;
export let refreshSessionId: string | null = null;
export let sessionsRefreshTimer: ReturnType<typeof setTimeout> | null = null;
export let formsRefreshTimer: ReturnType<typeof setTimeout> | null = null;
export let catalogsRefreshTimer: ReturnType<typeof setTimeout> | null = null;
export let operationsRefreshTimer: ReturnType<typeof setTimeout> | null = null;
export let childMessagesTimer: ReturnType<typeof setTimeout> | null = null;
export let childMessagesTarget: string | null = null;
export let catalogRetryTimers: ReturnType<typeof setTimeout>[] = [];
export let streamingWatch: ReturnType<typeof setInterval> | null = null;
export let streamingWatchStarted = 0;
export let workspaceRefreshTimer: ReturnType<typeof setTimeout> | null = null;
export let streamProjection: StreamingProjection | null = null;
export let streamFlushTimer: ReturnType<typeof setTimeout> | null = null;
export const messagesInFlight = new Map<string, Promise<void>>();
export const messagesRefreshQueued = new Set<string>();
export const STREAM_FLUSH_MS = 50;
export const SESSION_CACHE_PREFIX = 'mrcode-agent-session:';
export let eventSequence = 0;
export const terminalEventSeqBySession = new Map<string, number>();

export function configuredBinaryPath(): string | null {
  const value = get(settingsStore).agent?.binaryPath?.trim() ?? '';
  return value || null;
}

export function workspaceRootPath(): string | null {
  const storeRoot = get(workspaceStore).rootPath;
  if (storeRoot) return storeRoot;
  const statusWorkspace = get(agentStore).status.workspace;
  return statusWorkspace || null;
}

export function modelRefFromModel(model: OpenCodeModel | null | undefined): AgentModelRef | null {
  if (!model) return null;
  const providerID =
    model.providerID ?? (model.id.includes('/') ? model.id.split('/')[0] : '');
  const id = model.modelID ?? model.id;
  if (!providerID || !id) return null;
  return { providerID, id };
}

export function preferredDefaultModelRef(): AgentModelRef | null {
  const state = get(agentStore);
  return modelRefFromModel(state.defaultModel) ?? modelRefFromModel(state.models[0]);
}

export async function ensureDefaultModelRef(): Promise<AgentModelRef | null> {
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

export function normalizePath(path: string): string {
  const normalized = path.replace(/\\/g, '/').replace(/\/+$/, '');
  return normalized || '/';
}

export function sessionCacheKey(): string {
  const rootPath = workspaceRootPath();
  return rootPath ? `${SESSION_CACHE_PREFIX}${normalizePath(rootPath)}` : '';
}

export function readCachedSession(): string | null {
  if (typeof localStorage === 'undefined') return null;
  const key = sessionCacheKey();
  if (!key) return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeCachedSession(sessionId: string | null): void {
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

export function flushStreamProjection(): void {
  if (streamFlushTimer) {
    clearTimeout(streamFlushTimer);
    streamFlushTimer = null;
  }
  const projection = streamProjection;
  updateAgentStore((state) => {
    state.streamingProjection = projection;
  });
}

export function scheduleStreamFlush(): void {
  if (streamFlushTimer) return;
  streamFlushTimer = setTimeout(() => {
    streamFlushTimer = null;
    flushStreamProjection();
  }, STREAM_FLUSH_MS);
}

export function resetStreamingProjection(): void {
  if (streamFlushTimer) {
    clearTimeout(streamFlushTimer);
    streamFlushTimer = null;
  }
  streamProjection = null;
  updateAgentStore((state) => {
    state.streamingProjection = null;
  });
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return String(error);
}

export function inboxItemId(item: AgentInboxItem): string {
  if (typeof item.id === 'string' && item.id) return item.id;
  if (typeof item.inboxID === 'string' && item.inboxID) return item.inboxID;
  return '';
}

export function stagedRevertMessageId(sessionId: string): string | null {
  const session = get(agentStore).sessions.find((item) => item.id === sessionId);
  const revert = (session as { revert?: { messageID?: unknown; messageId?: unknown } } | undefined)?.revert;
  if (typeof revert?.messageID === 'string' && revert.messageID) return revert.messageID;
  if (typeof revert?.messageId === 'string' && revert.messageId) return revert.messageId;
  return null;
}

export function applyRevertBoundary(messages: AgentMessage[], sessionId: string): AgentMessage[] {
  const boundary = stagedRevertMessageId(sessionId);
  if (!boundary) return messages;
  const index = messages.findIndex((message) => message.id === boundary);
  return index === -1 ? messages : messages.slice(0, index);
}

export function sameModelRefValue(
  left: AgentModelRef | undefined,
  right: AgentModelRef | undefined
): boolean {
  if (!left || !right) return left === right;
  return (
    left.providerID === right.providerID &&
    left.id === right.id &&
    (left.variant ?? '') === (right.variant ?? '')
  );
}

export function normalizePermission(permission: AgentPermission): AgentPermission {
  return {
    ...permission,
    sessionID: permissionSessionId(permission),
    resources: Array.isArray(permission.resources) ? permission.resources : [],
  };
}

export function dispatchWorkspaceRefresh(): void {
  dispatchWindowEvent(WindowEventName.refreshWorkspace);
  dispatchWindowEvent(WindowEventName.refreshOpenEditors);
}

export function scheduleWorkspaceRefresh(): void {
  if (workspaceRefreshTimer) {
    clearTimeout(workspaceRefreshTimer);
  }
  workspaceRefreshTimer = setTimeout(() => {
    workspaceRefreshTimer = null;
    dispatchWorkspaceRefresh();
  }, 250);
}

export function stopStreamingWatch(): void {
  if (streamingWatch) {
    clearInterval(streamingWatch);
    streamingWatch = null;
  }
}

export function startStreamingWatch(sessionId: string): void {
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

export function clearRefreshTimer(): void {
  if (refreshTimer) {
    clearTimeout(refreshTimer);
    refreshTimer = null;
  }
}

export function scheduleMessagesRefresh(sessionId?: string): void {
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

export function scheduleSessionsRefresh(): void {
  if (sessionsRefreshTimer) return;
  sessionsRefreshTimer = setTimeout(() => {
    sessionsRefreshTimer = null;
    void refreshSessions();
  }, 120);
}

export function scheduleOperationsRefresh(): void {
  if (operationsRefreshTimer) return;
  operationsRefreshTimer = setTimeout(() => {
    operationsRefreshTimer = null;
    void refreshActiveSessions();
    void refreshShells();
    void refreshChildSessions();
  }, 120);
}

export function scheduleChildMessagesRefresh(sessionId: string): void {
  childMessagesTarget = sessionId;
  if (childMessagesTimer) return;
  childMessagesTimer = setTimeout(() => {
    childMessagesTimer = null;
    const target = childMessagesTarget;
    childMessagesTarget = null;
    if (target && get(agentStore).viewingSessionId === target) {
      void refreshViewingMessages(target);
    }
  }, 180);
}

export function scheduleFormsRefresh(): void {
  if (formsRefreshTimer) return;
  formsRefreshTimer = setTimeout(() => {
    formsRefreshTimer = null;
    void refreshForms();
  }, 120);
}

export function clearCatalogRetryTimers(): void {
  for (const timer of catalogRetryTimers) {
    clearTimeout(timer);
  }
  catalogRetryTimers = [];
}

export function scheduleCatalogsRefresh(): void {
  if (catalogsRefreshTimer) return;
  catalogsRefreshTimer = setTimeout(() => {
    catalogsRefreshTimer = null;
    void refreshCatalogs();
  }, 250);
}

export function scheduleCatalogRefreshRetries(): void {
  clearCatalogRetryTimers();
  const delays = [700, 1800, 3500, 7000];
  for (const delay of delays) {
    const timer = setTimeout(() => {
      catalogRetryTimers = catalogRetryTimers.filter((item) => item !== timer);
      if (get(agentStore).status.state !== 'ready') return;
      void refreshCatalogs();
    }, delay);
    catalogRetryTimers.push(timer);
  }
}

export function upsertPermission(permission: AgentPermission): void {
  const normalized = normalizePermission(permission);
  if (!normalized.id || settledPermissionIds.has(normalized.id)) return;
  updateAgentStore((state) => {
    const index = state.permissions.findIndex((item) => item.id === normalized.id);
    if (index >= 0) {
      state.permissions[index] = normalized;
    } else {
      state.permissions.push(normalized);
    }
  });
}

const pendingPermissionDecisions = new Map<string, PermissionDecision>();
const permissionResolutionTimers = new Map<string, ReturnType<typeof setTimeout>>();
const settledPermissionIds = new Set<string>();
const PERMISSION_RESOLUTION_TTL_MS = 6000;

export function isPermissionSettled(requestId: string): boolean {
  return Boolean(requestId) && settledPermissionIds.has(requestId);
}

export function notePermissionDecision(requestId: string, decision: PermissionDecision): void {
  pendingPermissionDecisions.set(requestId, decision);
}

export function clearPermissionDecision(requestId: string): void {
  pendingPermissionDecisions.delete(requestId);
}

export function dismissPermissionResolution(requestId: string): void {
  settledPermissionIds.add(requestId);
  const timer = permissionResolutionTimers.get(requestId);
  if (timer) {
    clearTimeout(timer);
    permissionResolutionTimers.delete(requestId);
  }
  updateAgentStore((state) => {
    state.permissionResolutions = state.permissionResolutions.filter(
      (item) => item.permission.id !== requestId
    );
  });
}

export function dismissPermission(requestId: string): void {
  settledPermissionIds.add(requestId);
  clearPermissionDecision(requestId);
  const timer = permissionResolutionTimers.get(requestId);
  if (timer) {
    clearTimeout(timer);
    permissionResolutionTimers.delete(requestId);
  }
  updateAgentStore((state) => {
    state.permissions = state.permissions.filter((item) => item.id !== requestId);
    state.permissionResolutions = state.permissionResolutions.filter(
      (item) => item.permission.id !== requestId
    );
  });
}

export function removePermission(
  requestId: string,
  decision?: PermissionResolutionDecision
): void {
  const resolvedDecision =
    decision ?? pendingPermissionDecisions.get(requestId) ?? 'resolved';
  settledPermissionIds.add(requestId);
  pendingPermissionDecisions.delete(requestId);
  let recorded = false;
  updateAgentStore((state) => {
    const permission = state.permissions.find((item) => item.id === requestId);
    state.permissions = state.permissions.filter((item) => item.id !== requestId);
    if (!permission) return;
    state.permissionResolutions = [
      ...state.permissionResolutions.filter((item) => item.permission.id !== requestId),
      { permission, decision: resolvedDecision, at: Date.now() },
    ];
    recorded = true;
  });
  if (!recorded) return;
  const existing = permissionResolutionTimers.get(requestId);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => {
    permissionResolutionTimers.delete(requestId);
    dismissPermissionResolution(requestId);
  }, PERMISSION_RESOLUTION_TTL_MS);
  permissionResolutionTimers.set(requestId, timer);
}

export function applySessionInfo(
  session: AgentSession,
  info: Record<string, unknown>
): void {
  for (const key of [
    'title',
    'agent',
    'model',
    'parentID',
    'outcome',
    'cost',
    'tokens',
    'location',
    'time',
    'archived',
    'revert',
    'metadata',
    'permissions',
  ]) {
    if (info[key] !== undefined) {
      (session as Record<string, unknown>)[key] = info[key];
    }
  }
}


export function nextEventSequence(): number {
  eventSequence += 1;
  return eventSequence;
}

export function setStreamProjection(projection: StreamingProjection | null): void {
  streamProjection = projection;
}

export function resetStateRuntime(): void {
  if (refreshTimer) {
    clearTimeout(refreshTimer);
    refreshTimer = null;
  }
  refreshSessionId = null;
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
  if (operationsRefreshTimer) {
    clearTimeout(operationsRefreshTimer);
    operationsRefreshTimer = null;
  }
  if (childMessagesTimer) {
    clearTimeout(childMessagesTimer);
    childMessagesTimer = null;
  }
  childMessagesTarget = null;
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
  messagesInFlight.clear();
  messagesRefreshQueued.clear();
  stopStreamingWatch();
}
