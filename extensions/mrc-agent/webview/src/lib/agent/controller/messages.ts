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
  applyRevertBoundary,
  ensureDefaultModelRef,
  errorMessage,
  eventSequence,
  inboxItemId,
  messagesInFlight,
  messagesRefreshQueued,
  resetStreamingProjection,
  scheduleMessagesRefresh,
  scheduleSessionsRefresh,
  setStreamProjection,
  startStreamingWatch,
  stopStreamingWatch,
  terminalEventSeqBySession,
} from './state';
import { refreshContextUsage, refreshInbox } from './resources';
import {
  createSession,
  ensureAgent,
  initializeAgent,
  refreshSessions,
} from './lifecycle';
export let abortEpoch = 0;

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
        setStreamProjection(null);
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

export function promptExtraWithDelivery(
  extra: PromptExtra | undefined,
  delivery: 'steer' | 'queue' | undefined,
): PromptExtra | undefined {
  if (!delivery || extra?.delivery !== undefined) return extra;
  return { ...(extra ?? {}), delivery };
}

export function hasTerminalEventSince(sessionId: string, seq: number): boolean {
  const direct = terminalEventSeqBySession.get(sessionId) ?? 0;
  const activeFallback =
    get(agentStore).activeSessionId === sessionId
      ? terminalEventSeqBySession.get('') ?? 0
      : 0;
  return Math.max(direct, activeFallback) > seq;
}

export function isSessionStreaming(sessionId: string): boolean {
  const state = get(agentStore);
  if (state.streaming && state.activeSessionId === sessionId) return true;
  const session = state.sessions.find((item) => item.id === sessionId);
  if (!session) return false;
  return (session.time?.busy ?? 0) > (session.time?.idle ?? 0);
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

  const wasStreaming = isSessionStreaming(sessionId);
  const requestedDelivery = options.delivery ?? (extra?.delivery as 'steer' | 'queue' | undefined);
  const delivery = requestedDelivery ?? (wasStreaming ? 'queue' : undefined);
  const payloadExtra = promptExtraWithDelivery(extra, delivery);
  const shouldStartStreaming = !wasStreaming && delivery !== 'queue';
  const startedEpoch = abortEpoch;
  const eventSeqAtSend = eventSequence;

  try {
    if (shouldStartStreaming) {
      resetStreamingProjection();
    }
    await agentApi.sendPrompt(sessionId, trimmed, payloadExtra);
    if (startedEpoch !== abortEpoch) {
      scheduleMessagesRefresh(sessionId);
      return false;
    }
    const finishedDuringSend = hasTerminalEventSince(sessionId, eventSeqAtSend);
    updateAgentStore((state) => {
      state.error = null;
      if (state.sessionRecovery[sessionId]) {
        const next = { ...state.sessionRecovery };
        delete next[sessionId];
        state.sessionRecovery = next;
      }
      if (shouldStartStreaming) {
        if (finishedDuringSend) {
          state.streaming = false;
          state.streamingProjection = null;
        } else {
          state.streaming = true;
        }
      }
    });
    if (shouldStartStreaming && !finishedDuringSend) {
      startStreamingWatch(sessionId);
    }
    scheduleMessagesRefresh(sessionId);
    scheduleSessionsRefresh();
    void refreshInbox(sessionId);
    return true;
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
      if (shouldStartStreaming) state.streaming = false;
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
  const wasStreaming = isSessionStreaming(sessionId);
  const requestedDelivery = extra?.delivery as 'steer' | 'queue' | undefined;
  const delivery = requestedDelivery ?? (wasStreaming ? 'queue' : undefined);
  const payloadExtra = promptExtraWithDelivery(extra, delivery);
  const shouldStartStreaming = !wasStreaming && delivery !== 'queue';
  const startedEpoch = abortEpoch;
  const eventSeqAtSend = eventSequence;
  try {
    if (shouldStartStreaming) {
      resetStreamingProjection();
    }
    await agentApi.runCommand(sessionId, name, text, payloadExtra);
    if (startedEpoch !== abortEpoch) {
      scheduleMessagesRefresh(sessionId);
      return false;
    }
    const finishedDuringSend = hasTerminalEventSince(sessionId, eventSeqAtSend);
    updateAgentStore((state) => {
      state.error = null;
      if (state.sessionRecovery[sessionId]) {
        const next = { ...state.sessionRecovery };
        delete next[sessionId];
        state.sessionRecovery = next;
      }
      if (shouldStartStreaming) {
        if (finishedDuringSend) {
          state.streaming = false;
          state.streamingProjection = null;
        } else {
          state.streaming = true;
        }
      }
    });
    if (shouldStartStreaming && !finishedDuringSend) {
      startStreamingWatch(sessionId);
    }
    scheduleMessagesRefresh(sessionId);
    scheduleSessionsRefresh();
    void refreshInbox(sessionId);
    return true;
  } catch (error) {
    updateAgentStore((state) => {
      state.error = errorMessage(error);
      if (shouldStartStreaming) state.streaming = false;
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
  const wasActive = isSessionStreaming(sessionId) || get(agentStore).inbox.length > 0;
  abortEpoch += 1;
  stopStreamingWatch();
  resetStreamingProjection();
  const localInboxIds = get(agentStore).inbox
    .map((item) => inboxItemId(item))
    .filter((id): id is string => Boolean(id));
  updateAgentStore((state) => {
    state.streaming = false;
    state.streamingProjection = null;
    if (wasActive) {
      state.sessionRecovery = { ...state.sessionRecovery, [sessionId]: 'aborted' };
    }
    if (state.activeSessionId === sessionId) state.inbox = [];
    state.sessions = state.sessions.map((session) =>
      session.id === sessionId && session.time
        ? { ...session, time: { ...session.time, idle: Date.now(), busy: undefined } }
        : session
    );
  });
  const inboxIds = new Set(localInboxIds);
  try {
    const response = await agentApi.listInbox(sessionId);
    for (const item of response?.data ?? []) {
      const id = inboxItemId(item);
      if (id) inboxIds.add(id);
    }
  } catch {
    // Interrupt still stops any active execution.
  }
  const results = await Promise.allSettled([
    agentApi.abortSession(sessionId),
    ...Array.from(inboxIds, (id) => agentApi.cancelInbox(sessionId, id)),
  ]);
  const failure = results.find(
    (result): result is PromiseRejectedResult => result.status === 'rejected'
  );
  if (failure) {
    updateAgentStore((state) => {
      state.error = errorMessage(failure.reason);
    });
  }
  await Promise.allSettled([
    refreshMessages(sessionId),
    refreshInbox(sessionId),
    refreshContextUsage(sessionId),
    refreshSessions(),
  ]);
}
