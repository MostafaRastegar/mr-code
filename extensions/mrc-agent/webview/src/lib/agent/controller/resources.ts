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
  type AgentShellInfo,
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
  isPermissionSettled,
  normalizePermission,
  workspaceRootPath,
} from './state';

export let catalogsInFlight: Promise<void> | null = null;
export let formsInFlight: Promise<void> | null = null;
export const formsInFlightBySession = new Map<string, Promise<void>>();
export const inboxInFlight = new Map<string, Promise<void>>();
export const inboxRefreshQueued = new Set<string>();
export let contextUsageInFlight = new Map<string, Promise<void>>();

export async function refreshActiveSessionPermissions(sessionId: string): Promise<void> {
  try {
    const response = await agentApi.listPermissions(sessionId);
    const permissions = (response?.data ?? [])
      .filter((permission) => {
        const id = (permission as AgentPermission)?.id;
        return typeof id !== 'string' || !isPermissionSettled(id);
      })
      .map((permission) =>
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
        if (isPermissionSettled(permission.id)) continue;
        byId.set(permission.id, permission);
      }
      state.permissions = Array.from(byId.values()).filter(
        (permission) => !isPermissionSettled(permission.id)
      );
    });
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

export function normalizeContextUsage(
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

export let activeSessionsInFlight: Promise<void> | null = null;
export let shellsInFlight: Promise<void> | null = null;
export const childSessionsInFlight = new Map<string, Promise<void>>();
export const viewingMessagesInFlight = new Map<string, Promise<void>>();

export async function refreshActiveSessions(): Promise<void> {
  if (get(agentStore).status.state !== 'ready') return;
  if (activeSessionsInFlight) return activeSessionsInFlight;
  const task = (async () => {
    try {
      const response = await agentApi.listActiveSessions();
      const data =
        response?.data && typeof response.data === 'object' && !Array.isArray(response.data)
          ? response.data
          : {};
      const next: Record<string, 'running'> = {};
      for (const [sessionId, info] of Object.entries(data)) {
        if (info && typeof info === 'object' && (info as { type?: string }).type === 'running') {
          next[sessionId] = 'running';
        }
      }
      updateAgentStore((state) => {
        state.activeSessions = next;
      });
    } catch {
      // Active session inventory is best-effort.
    }
  })().finally(() => {
    activeSessionsInFlight = null;
  });
  activeSessionsInFlight = task;
  return task;
}

export async function refreshShells(): Promise<void> {
  if (get(agentStore).status.state !== 'ready') return;
  if (shellsInFlight) return shellsInFlight;
  const task = (async () => {
    try {
      const response = await agentApi.listShells();
      const list = Array.isArray(response?.data) ? (response.data as AgentShellInfo[]) : [];
      updateAgentStore((state) => {
        const knownSessionByShell = new Map(
          state.runningShells.map((shell) => [shell.id, shell.sessionID])
        );
        state.runningShells = list
          .filter((shell) => shell && shell.id && (!shell.status || shell.status === 'running'))
          .map((shell) => {
            const metaSession =
              shell.metadata && typeof shell.metadata.sessionID === 'string'
                ? shell.metadata.sessionID
                : undefined;
            return {
              ...shell,
              sessionID: shell.sessionID ?? metaSession ?? knownSessionByShell.get(shell.id),
            };
          });
      });
    } catch {
      // Shell inventory is best-effort.
    }
  })().finally(() => {
    shellsInFlight = null;
  });
  shellsInFlight = task;
  return task;
}

export async function refreshChildSessions(parentId?: string): Promise<void> {
  const target = parentId ?? get(agentStore).activeSessionId;
  if (!target || get(agentStore).status.state !== 'ready') {
    updateAgentStore((state) => {
      state.childSessions = [];
    });
    return;
  }
  if (childSessionsInFlight.has(target)) return childSessionsInFlight.get(target);
  const task = (async () => {
    try {
      const response = await agentApi.listSessions({
        parentId: target,
        archived: false,
        limit: 100,
        order: 'desc',
      });
      if (get(agentStore).activeSessionId !== target) return;
      const children = ((response?.data ?? []) as AgentSession[])
        .filter((session) => session && session.id && session.parentID === target)
        .sort((a, b) => {
          const aTime = a.time?.updated ?? a.time?.created ?? 0;
          const bTime = b.time?.updated ?? b.time?.created ?? 0;
          return bTime - aTime;
        });
      updateAgentStore((state) => {
        if (state.activeSessionId === target) state.childSessions = children;
      });
    } catch {
      // Child session inventory is best-effort.
    }
  })().finally(() => {
    childSessionsInFlight.delete(target);
  });
  childSessionsInFlight.set(target, task);
  return task;
}

export async function refreshViewingMessages(sessionId?: string): Promise<void> {
  const target = sessionId ?? get(agentStore).viewingSessionId;
  if (!target || get(agentStore).status.state !== 'ready') return;
  if (viewingMessagesInFlight.has(target)) return viewingMessagesInFlight.get(target);
  updateAgentStore((state) => {
    if (state.viewingSessionId === target) state.viewingLoading = true;
  });
  const task = (async () => {
    try {
      const response = await agentApi.getMessages(target);
      if (get(agentStore).viewingSessionId !== target) return;
      const ordered = ((response?.data ?? []) as AgentMessage[])
        .map((message, index) => ({ message, index }))
        .sort((left, right) => {
          const leftTime = typeof left.message.time?.created === 'number' ? left.message.time.created : 0;
          const rightTime = typeof right.message.time?.created === 'number' ? right.message.time.created : 0;
          if (leftTime !== rightTime) return leftTime - rightTime;
          return left.index - right.index;
        })
        .map((entry) => entry.message);
      updateAgentStore((state) => {
        if (state.viewingSessionId === target) {
          state.viewingMessages = ordered;
          state.viewingLoading = false;
        }
      });
    } catch {
      updateAgentStore((state) => {
        if (state.viewingSessionId === target) state.viewingLoading = false;
      });
    }
  })().finally(() => {
    viewingMessagesInFlight.delete(target);
  });
  viewingMessagesInFlight.set(target, task);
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

export async function listSkills(directory?: string | null): Promise<OpenCodeSkill[]> {
  try {
    const response = await agentApi.listSkills(directory ?? null);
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



export function resetResourceRuntime(): void {
  catalogsInFlight = null;
  formsInFlight = null;
  formsInFlightBySession.clear();
  inboxInFlight.clear();
  inboxRefreshQueued.clear();
  contextUsageInFlight = new Map<string, Promise<void>>();
  activeSessionsInFlight = null;
  shellsInFlight = null;
  childSessionsInFlight.clear();
  viewingMessagesInFlight.clear();
}
