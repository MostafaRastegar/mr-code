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
  clearPermissionDecision,
  dispatchWorkspaceRefresh,
  errorMessage,
  inboxItemId,
  notePermissionDecision,
  removePermission,
  sameModelRefValue,
  scheduleMessagesRefresh,
  scheduleOperationsRefresh,
  setStreamProjection,
  normalizePath,
  stopStreamingWatch,
  workspaceRootPath,
  writeCachedSession,
} from './state';
import {
  refreshActiveSessions,
  refreshChildSessions,
  refreshContextUsage,
  refreshInbox,
  refreshShells,
  refreshViewingMessages,
} from './resources';
import { refreshSessions, selectSession, createSession } from './lifecycle';
import { refreshMessages } from './messages';

function isPermissionNotFoundError(error: unknown): boolean {
  const message = errorMessage(error);
  return (
    message.includes('PermissionNotFoundError') ||
    message.includes('Permission request not found') ||
    /\b404\b/.test(message)
  );
}

export async function respondPermission(
  sessionId: string, requestId: string, decision: 'once' | 'always' | 'reject',
  message?: string
): Promise<boolean> {
  notePermissionDecision(requestId, decision);
  try {
    await agentApi.respondPermission(sessionId, requestId, decision, message);
    removePermission(requestId, decision);
    scheduleMessagesRefresh(sessionId);
    if (decision !== 'reject') {
      setTimeout(() => {
        dispatchWorkspaceRefresh();
      }, 400);
    }
    return true;
  } catch (error) {
    if (isPermissionNotFoundError(error)) {
      clearPermissionDecision(requestId);
      removePermission(requestId, decision);
      scheduleMessagesRefresh(sessionId);
      return true;
    }
    clearPermissionDecision(requestId);
    updateAgentStore((state) => {
      state.error = errorMessage(error);
    });
    return false;
  }
}

export async function setSelectedAgent(agent: string): Promise<void> {
  const previous = get(agentStore).selectedAgent;
  const sessionId = get(agentStore).activeSessionId;
  updateAgentStore((state) => {
    state.selectedAgent = agent;
    if (sessionId) {
      state.sessions = state.sessions.map((session) =>
        session.id === sessionId ? { ...session, agent } : session
      );
    }
  });
  if (!sessionId || get(agentStore).status.state !== 'ready') return;
  try {
    await agentApi.setMode(sessionId, agent);
  } catch (error) {
    updateAgentStore((state) => {
      if (state.selectedAgent === agent) state.selectedAgent = previous;
      state.sessions = state.sessions.map((session) =>
        session.id === sessionId && session.agent === agent
          ? { ...session, agent: previous }
          : session
      );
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
      state.sessions = state.sessions.map((item) =>
        item.id === sessionId ? { ...item, model } : item
      );
    }
  });
  if (!sessionId || get(agentStore).status.state !== 'ready') return;
  try {
    await agentApi.setModel(sessionId, model);
  } catch (error) {
    updateAgentStore((state) => {
      state.sessions = state.sessions.map((item) =>
        item.id === sessionId && sameModelRefValue(item.model, model)
          ? { ...item, model: previous }
          : item
      );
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

export const SIDE_QUESTION_PREFIX = [
  'The user is asking a quick side question about the conversation so far.',
  'Answer directly and concisely in markdown from what you already know.',
  'Do not call any tools and do not take any actions.',
].join(' ');

function isSessionBusySnapshot(session: { time?: { busy?: number; idle?: number } } | undefined): boolean {
  if (!session) return false;
  return (session.time?.busy ?? 0) > (session.time?.idle ?? 0);
}

export async function generateSideQuestion(
  question: string,
  sessionId?: string,
  agentOverride?: string | null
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
  const resolvedTarget = target;
  const overrideAgent = agentOverride?.trim() ?? '';
  const sessionSnapshot = get(agentStore).sessions.find((item) => item.id === resolvedTarget);
  const originalAgent = sessionSnapshot?.agent ?? get(agentStore).selectedAgent ?? '';
  const canOverride =
    Boolean(overrideAgent) &&
    Boolean(originalAgent) &&
    overrideAgent !== originalAgent &&
    !isSessionBusySnapshot(sessionSnapshot);
  let switched = false;
  try {
    if (canOverride) {
      try {
        await agentApi.setMode(resolvedTarget, overrideAgent);
        switched = true;
      } catch {
        switched = false;
      }
    }
    const response = await agentApi.generateFromSession(
      resolvedTarget,
      `${SIDE_QUESTION_PREFIX}\n\n${trimmed}`
    );
    const data = response?.data ?? {};
    const text = typeof data.text === 'string' ? data.text : '';
    if (!text.trim()) throw new Error('OpenCode returned an empty answer');
    void refreshContextUsage(resolvedTarget);
    return { text, tokens: data.tokens, cost: data.cost };
  } catch (error) {
    const message = errorMessage(error);
    updateAgentStore((state) => {
      state.error = message;
    });
    throw new Error(message);
  } finally {
    if (switched && originalAgent) {
      const currentSession = get(agentStore).sessions.find((item) => item.id === resolvedTarget);
      const currentAgent = currentSession?.agent ?? originalAgent;
      if (currentAgent === originalAgent) {
        try {
          await agentApi.setMode(resolvedTarget, originalAgent);
        } catch {
          // Best effort restore; the server keeps the last configured agent.
        }
      }
    }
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
    setStreamProjection(null);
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
    const [response, projectsResponse] = await Promise.all([
      agentApi.listSavedPermissions(),
      agentApi.listProjects().catch(() => null),
    ]);
    const permissions = response?.data ?? [];
    const projectRecord =
      projectsResponse && typeof projectsResponse === 'object' && !Array.isArray(projectsResponse)
        ? ((projectsResponse as { data?: unknown }).data ?? projectsResponse)
        : projectsResponse;
    const projects = Array.isArray(projectRecord) ? projectRecord : [];
    const rootPath = workspaceRootPath();
    if (!rootPath || projects.length === 0) return permissions;
    const normalizedRoot = normalizePath(rootPath);
    const projectIds = new Set<string>();
    for (const project of projects) {
      if (!project || typeof project !== 'object') continue;
      const record = project as Record<string, unknown>;
      const canonical =
        typeof record.canonical === 'string'
          ? record.canonical
          : typeof record.directory === 'string'
            ? record.directory
            : typeof record.path === 'string'
              ? record.path
              : '';
      const id = typeof record.id === 'string' ? record.id : '';
      if (id && canonical && normalizePath(canonical) === normalizedRoot) {
        projectIds.add(id);
      }
    }
    if (projectIds.size === 0) return permissions;
    return permissions.filter(
      (permission) => !permission.projectID || projectIds.has(permission.projectID)
    );
  } catch {
    return [];
  }
}

export async function killShell(shellId: string): Promise<boolean> {
  if (!shellId) return false;
  try {
    await agentApi.deleteShell(shellId);
    updateAgentStore((state) => {
      state.runningShells = state.runningShells.filter((shell) => shell.id !== shellId);
    });
    void refreshShells();
    return true;
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
    });
    return false;
  }
}

export async function stopChildSession(sessionId: string): Promise<boolean> {
  if (!sessionId) return false;
  try {
    await agentApi.abortSession(sessionId);
    updateAgentStore((state) => {
      if (state.activeSessions[sessionId]) {
        const next = { ...state.activeSessions };
        delete next[sessionId];
        state.activeSessions = next;
      }
      state.childSessions = state.childSessions.map((session) =>
        session.id === sessionId && session.time
          ? { ...session, time: { ...session.time, idle: Date.now(), busy: undefined } }
          : session
      );
    });
    scheduleOperationsRefresh();
    return true;
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
    });
    return false;
  }
}

export function openChildSession(sessionId: string): void {
  if (!sessionId) return;
  updateAgentStore((state) => {
    state.viewingSessionId = sessionId;
    state.viewingMessages = [];
    state.viewingLoading = true;
  });
  void refreshViewingMessages(sessionId);
}

export function closeChildSession(): void {
  updateAgentStore((state) => {
    state.viewingSessionId = null;
    state.viewingMessages = [];
    state.viewingLoading = false;
  });
}

export async function refreshOperations(): Promise<void> {
  await Promise.allSettled([
    refreshActiveSessions(),
    refreshShells(),
    refreshChildSessions(),
  ]);
}

export function clearAgentError(): void {
  updateAgentStore((state) => {
    state.error = null;
  });
}

