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
  applySessionInfo,
  applyRevertBoundary,
  dispatchWorkspaceRefresh,
  errorMessage,
  flushStreamProjection,
  inboxItemId,
  nextEventSequence,
  normalizePermission,
  removePermission,
  resetStreamingProjection,
  scheduleCatalogsRefresh,
  scheduleChildMessagesRefresh,
  scheduleFormsRefresh,
  scheduleMessagesRefresh,
  scheduleOperationsRefresh,
  scheduleSessionsRefresh,
  scheduleStreamFlush,
  scheduleWorkspaceRefresh,
  setStreamProjection,
  startStreamingWatch,
  stopStreamingWatch,
  streamProjection,
  terminalEventSeqBySession,
  upsertPermission,
  writeCachedSession,
} from './state';
import {
  refreshActiveSessionPermissions,
  refreshContextUsage,
  refreshInbox,
} from './resources';

function shellFromRecord(record: Record<string, unknown>): AgentShellInfo | null {
  if (typeof record.id !== 'string' || !record.id) return null;
  if (typeof record.command !== 'string') return null;
  return { ...(record as unknown as AgentShellInfo), id: record.id, command: record.command };
}

function sessionIdFromMetadata(metadata: unknown): string | undefined {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return undefined;
  const value = (metadata as Record<string, unknown>).sessionID;
  return typeof value === 'string' && value ? value : undefined;
}

function removeRunningShell(shellId: string): void {
  updateAgentStore((state) => {
    state.runningShells = state.runningShells.filter((shell) => shell.id !== shellId);
  });
}

function upsertRunningShell(shell: AgentShellInfo, sessionId?: string): void {
  const status = typeof shell.status === 'string' ? shell.status : 'running';
  if (status !== 'running') {
    removeRunningShell(shell.id);
    return;
  }
  const resolvedSessionId =
    shell.sessionID ?? sessionId ?? sessionIdFromMetadata(shell.metadata);
  const next: AgentShellInfo = {
    ...shell,
    status,
    sessionID: resolvedSessionId,
  };
  updateAgentStore((state) => {
    const existing = state.runningShells.find((item) => item.id === next.id);
    const merged: AgentShellInfo = {
      ...existing,
      ...next,
      sessionID: next.sessionID ?? existing?.sessionID,
    };
    state.runningShells = existing
      ? state.runningShells.map((item) => (item.id === next.id ? merged : item))
      : [...state.runningShells, merged];
  });
}

export function handleSessionListEvent(eventType: string, data: Record<string, unknown>): void {
  const infoRecord =
    data.info && typeof data.info === 'object' && !Array.isArray(data.info)
      ? (data.info as Record<string, unknown>)
      : null;
  const sessionId =
    (typeof data.sessionID === 'string' && data.sessionID) ||
    (typeof data.sessionId === 'string' && data.sessionId) ||
    (typeof infoRecord?.id === 'string' && infoRecord.id) ||
    '';
  if (eventType === 'session.deleted' && sessionId) {
    updateAgentStore((state) => {
      state.sessions = state.sessions.filter((session) => session.id !== sessionId);
      state.childSessions = state.childSessions.filter((session) => session.id !== sessionId);
      if (state.activeSessions[sessionId]) {
        const next = { ...state.activeSessions };
        delete next[sessionId];
        state.activeSessions = next;
      }
      if (state.viewingSessionId === sessionId) {
        state.viewingSessionId = null;
        state.viewingMessages = [];
        state.viewingLoading = false;
      }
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
    scheduleOperationsRefresh();
    return;
  }
  if (eventType === 'session.renamed' && sessionId && typeof data.title === 'string') {
    const title = data.title;
    updateAgentStore((state) => {
      state.sessions = state.sessions.map((session) =>
        session.id === sessionId ? { ...session, title } : session
      );
    });
  }
  if (eventType === 'session.created' && sessionId) {
    const source = infoRecord ?? data;
    updateAgentStore((state) => {
      const existing = state.sessions.find((item) => item.id === sessionId);
      if (existing) {
        state.sessions = state.sessions.map((session) => {
          if (session.id !== sessionId) return session;
          const next = { ...session };
          applySessionInfo(next, source);
          return next;
        });
        return;
      }
      const created = { ...(source as unknown as AgentSession), id: sessionId };
      if (created.parentID) {
        if (created.parentID === state.activeSessionId) {
          state.childSessions = [
            created,
            ...state.childSessions.filter((session) => session.id !== sessionId),
          ];
        }
        return;
      }
      state.sessions = [created, ...state.sessions];
    });
  }
  if (eventType === 'session.updated' && sessionId) {
    const source = infoRecord ?? data;
    updateAgentStore((state) => {
      state.sessions = state.sessions.map((session) => {
        if (session.id !== sessionId) return session;
        const next = { ...session };
        applySessionInfo(next, source);
        return next;
      });
      state.childSessions = state.childSessions.map((session) => {
        if (session.id !== sessionId) return session;
        const next = { ...session };
        applySessionInfo(next, source);
        return next;
      });
    });
  }
  if ((eventType === 'session.agent.selected' || eventType === 'session.agent') && sessionId) {
    const agent = typeof data.agent === 'string' ? data.agent : null;
    if (agent) {
      updateAgentStore((state) => {
        state.sessions = state.sessions.map((session) =>
          session.id === sessionId ? { ...session, agent } : session
        );
        if (state.activeSessionId === sessionId) state.selectedAgent = agent;
      });
    }
  }
  if (eventType === 'session.model.selected' && sessionId) {
    const model = data.model as AgentModelRef | undefined;
    if (
      model &&
      typeof model.id === 'string' &&
      typeof model.providerID === 'string'
    ) {
      const nextModel: AgentModelRef = model.variant
        ? { id: model.id, providerID: model.providerID, variant: model.variant }
        : { id: model.id, providerID: model.providerID };
      updateAgentStore((state) => {
        state.sessions = state.sessions.map((session) =>
          session.id === sessionId ? { ...session, model: nextModel } : session
        );
      });
    }
  }
  if (eventType === 'session.metadata.updated' && sessionId) {
    if (data.metadata && typeof data.metadata === 'object' && !Array.isArray(data.metadata)) {
      const metadata = data.metadata;
      updateAgentStore((state) => {
        state.sessions = state.sessions.map((session) =>
          session.id === sessionId
            ? ({ ...session, metadata } as AgentSession)
            : session
        );
      });
    }
  }
  if (eventType === 'session.archived' && sessionId) {
    updateAgentStore((state) => {
      state.sessions = state.sessions.map((session) =>
        session.id === sessionId
          ? {
              ...session,
              archived: true,
              time: { ...(session.time ?? {}), archived: Date.now() },
            }
          : session
      );
    });
  }
  if (eventType === 'session.unarchived' && sessionId) {
    updateAgentStore((state) => {
      state.sessions = state.sessions.map((session) =>
        session.id === sessionId
          ? {
              ...session,
              archived: false,
              time: session.time ? { ...session.time, archived: undefined } : session.time,
            }
          : session
      );
    });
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
  if (
    eventType === 'session.created' ||
    eventType === 'session.updated' ||
    eventType === 'session.deleted'
  ) {
    scheduleOperationsRefresh();
  }
}

export function handleAgentEvent(payload: unknown): void {
  if (!payload || typeof payload !== 'object') return;
  const event = payload as Record<string, unknown>;
  const eventType = typeof event.type === 'string' ? event.type : '';
  const eventSeq = nextEventSequence();
  const data = (event.data ?? event) as Record<string, unknown>;
  const state = get(agentStore);
  const eventSessionId =
    (typeof data.sessionID === 'string' && data.sessionID) ||
    (typeof data.sessionId === 'string' && data.sessionId) ||
    (typeof event.sessionID === 'string' && event.sessionID) ||
    '';

  if (eventType === 'session.shell.started') {
    const shellRecord =
      data.shell && typeof data.shell === 'object' && !Array.isArray(data.shell)
        ? (data.shell as Record<string, unknown>)
        : null;
    const shell = shellRecord ? shellFromRecord(shellRecord) : null;
    if (shell) upsertRunningShell(shell, eventSessionId);
  }
  if (eventType === 'session.shell.ended') {
    const shellRecord =
      data.shell && typeof data.shell === 'object' && !Array.isArray(data.shell)
        ? (data.shell as Record<string, unknown>)
        : null;
    const shellId = typeof shellRecord?.id === 'string' ? shellRecord.id : '';
    if (shellId) removeRunningShell(shellId);
  }
  if (eventType === 'shell.created') {
    const info =
      data.info && typeof data.info === 'object' && !Array.isArray(data.info)
        ? (data.info as Record<string, unknown>)
        : null;
    const shell = info ? shellFromRecord(info) : null;
    if (shell) upsertRunningShell(shell, sessionIdFromMetadata(info?.metadata));
  }
  if (eventType === 'shell.exited' || eventType === 'shell.deleted') {
    const shellId = typeof data.id === 'string' ? data.id : '';
    if (shellId) removeRunningShell(shellId);
  }

  if (eventType === 'permission.asked') {
    upsertPermission(data as unknown as AgentPermission);
  }

  if (eventType === 'permission.replied' || eventType === 'permission.rejected') {
    const requestId =
      (typeof data.requestID === 'string' && data.requestID) ||
      (typeof data.requestId === 'string' && data.requestId) ||
      '';
    const rawDecision =
      (typeof data.reply === 'string' && data.reply) ||
      (typeof data.decision === 'string' && data.decision) ||
      (typeof data.response === 'string' && data.response) ||
      (eventType === 'permission.rejected' ? 'reject' : '');
    const decision =
      rawDecision === 'once' || rawDecision === 'always' || rawDecision === 'reject'
        ? rawDecision
        : undefined;
    if (requestId) removePermission(requestId, decision);
    if (eventSessionId) void refreshActiveSessionPermissions(eventSessionId);
  }

  if (eventType === 'session.permissions' && eventSessionId) {
    void refreshActiveSessionPermissions(eventSessionId);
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
    eventType.startsWith('agent.') ||
    eventType.startsWith('plugin.') ||
    eventType.startsWith('mcp.') ||
    eventType === 'config.updated' ||
    eventType === 'command.updated' ||
    eventType === 'skill.updated'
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
    'session.metadata.updated',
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

  if (eventType === 'session.execution.started' && eventSessionId) {
    updateAgentStore((draft) => {
      const session = draft.sessions.find((item) => item.id === eventSessionId);
      if (session) {
        session.time = { ...(session.time ?? {}), busy: Date.now() };
      }
      if (draft.sessionRecovery[eventSessionId]) {
        const next = { ...draft.sessionRecovery };
        delete next[eventSessionId];
        draft.sessionRecovery = next;
      }
    });
    scheduleSessionsRefresh();
  }

  if (eventSessionId && eventType === 'session.execution.succeeded') {
    updateAgentStore((draft) => {
      if (!draft.sessionRecovery[eventSessionId]) return;
      const next = { ...draft.sessionRecovery };
      delete next[eventSessionId];
      draft.sessionRecovery = next;
    });
  }

  if (
    eventSessionId &&
    (eventType === 'session.execution.failed' ||
      eventType === 'session.execution.interrupted' ||
      eventType === 'session.execution.aborted')
  ) {
    const reason =
      eventType === 'session.execution.failed'
        ? 'failed'
        : eventType === 'session.execution.interrupted'
          ? 'interrupted'
          : 'aborted';
    updateAgentStore((draft) => {
      draft.sessionRecovery = { ...draft.sessionRecovery, [eventSessionId]: reason };
    });
  }

  if (
    eventSessionId &&
    (eventType === 'session.idle' ||
      eventType === 'session.execution.succeeded' ||
      eventType === 'session.execution.failed' ||
      eventType === 'session.execution.interrupted')
  ) {
    updateAgentStore((draft) => {
      const session = draft.sessions.find((item) => item.id === eventSessionId);
      if (session) {
        session.time = { ...(session.time ?? {}), idle: Date.now(), busy: undefined };
      }
    });
    scheduleSessionsRefresh();
  }

  if (
    eventSessionId &&
    (eventType === 'session.execution.started' ||
      eventType === 'session.execution.succeeded' ||
      eventType === 'session.execution.failed' ||
      eventType === 'session.execution.interrupted' ||
      eventType === 'session.idle')
  ) {
    updateAgentStore((draft) => {
      if (eventType === 'session.execution.started') {
        draft.activeSessions = { ...draft.activeSessions, [eventSessionId]: 'running' };
      } else if (draft.activeSessions[eventSessionId]) {
        const next = { ...draft.activeSessions };
        delete next[eventSessionId];
        draft.activeSessions = next;
      }
      if (eventSessionId !== draft.activeSessionId) {
        draft.childSessions = draft.childSessions.map((session) => {
          if (session.id !== eventSessionId) return session;
          const time = { ...(session.time ?? {}) };
          if (eventType === 'session.execution.started') {
            time.busy = Date.now();
          } else {
            time.idle = Date.now();
            time.busy = undefined;
          }
          return { ...session, time };
        });
      }
    });
    scheduleOperationsRefresh();
  }

  if (eventSessionId && get(agentStore).viewingSessionId === eventSessionId) {
    scheduleChildMessagesRefresh(eventSessionId);
  }

  if (eventType.startsWith('session.usage.') && eventSessionId) {
    const target = eventSessionId || state.activeSessionId || '';
    if (target && (!state.activeSessionId || target === state.activeSessionId)) {
      void refreshContextUsage(target);
    }
    scheduleSessionsRefresh();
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
      setStreamProjection(result.projection);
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
      const targetSessionId = eventSessionId || state.activeSessionId;
      if (targetSessionId) {
        state.sessionRecovery = {
          ...state.sessionRecovery,
          [targetSessionId]: 'error',
        };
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
      if (session) {
        session.time = { ...(session.time ?? {}), busy: Date.now() };
      }
    });
    if (eventSessionId) startStreamingWatch(eventSessionId);
  }

  if (finished) {
    flushStreamProjection();
    const finishedSessionId = eventSessionId || get(agentStore).activeSessionId || '';
    if (finishedSessionId) {
      terminalEventSeqBySession.set(finishedSessionId, eventSeq);
    }
    updateAgentStore((draft) => {
      draft.streaming = false;
      const session = draft.sessions.find((item) => item.id === eventSessionId);
      if (session) {
        session.time = {
          ...(session.time ?? {}),
          idle: Date.now(),
          busy: undefined,
        };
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
      eventType.startsWith('session.permissions') ||
      eventType.startsWith('session.step.') ||
      eventType.startsWith('session.shell.') ||
      eventType.startsWith('session.usage.') ||
      eventType.startsWith('session.status') ||
      eventType === 'session.synthetic' ||
      eventType === 'session.retry.scheduled' ||
      eventType === 'session.skill.activated' ||
      eventType === 'session.instructions.updated')
  ) {
    scheduleMessagesRefresh(eventSessionId || state.activeSessionId || undefined);
  }
}

