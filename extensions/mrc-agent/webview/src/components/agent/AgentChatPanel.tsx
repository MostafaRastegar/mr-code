'use client';

import {
  IconAlertTriangle,
  IconCopy,
  IconListCheck,
  IconRefresh,
  IconRobot,
  IconTerminal,
  IconX,
} from '@tabler/icons-react';
import { agentStore, type AgentMessage, type AgentPermission, type AgentPermissionResolution } from '../../stores/agent';
import { useStoreSelector } from '../../lib/hooks';
import { dismissPermissionResolution } from '../../lib/agent/controller/state';
import type { AgentForm } from '../../lib/agent/api';
import { agentApi } from '../../lib/agent/api';
import VirtualMessageList from '../VirtualMessageList';
import { AgentOperationsPanel } from './AgentOperationsPanel';
import { AgentSubagentView } from './AgentSubagentView';
import { PermissionCard } from './PermissionCard';
import { FormModal } from './FormModal';
import { MessageView } from './MessageView';
import { AgentActivityGroup } from './AgentActivityGroup';
import { AgentTodoPanel } from './AgentTodoPanel';
import type { ChatItem } from './helpers';
import { messageHasRunningBackground } from './helpers';
import type { TodoItem } from './projections';

interface AgentChatPanelProps {
  hasWorkspace: boolean;
  inbox: Array<Record<string, unknown>>;
  cancelInboxItem: (id: string) => void;
  chatItems: ChatItem[];
  chatItemKey: (item: ChatItem) => string;
  activeSessionId: string | null;
  streaming: boolean;
  sessionPermissions: AgentPermission[];
  resolvedPermissions: AgentPermissionResolution[];
  loadingMessages: boolean;
  messages: AgentMessage[];
  activeSession: { agent?: string; title?: string; id?: string } | undefined;
  activeForms: AgentForm[];
  setActiveForm: (form: AgentForm | null) => void;
  onMessageFork: (message: AgentMessage) => void;
  onMessageRevert: (message: AgentMessage) => void;
  onCopyMessage: (message: AgentMessage) => void;
  onToggleMessageActions: (message: AgentMessage) => void;
  selectedMessageId: string | null;
  shellResult: {
    command: string;
    status?: string;
    output?: string;
    id?: string;
  } | null;
  setShellResult: React.Dispatch<
    React.SetStateAction<{
      command: string;
      status?: string;
      output?: string;
      id?: string;
    } | null>
  >;
  handleExplainChanges: () => void;
  handleReviewDiff: () => void;
  onPermissionResolved: (permissionId: string) => void;
  todos: TodoItem[];
  onOpenTodos: () => void;
  showRetryAction: boolean;
  onRetry: () => void;
  showPlanContinue: boolean;
  onPlanContinue: () => void;
}

export function AgentChatPanel({
  hasWorkspace,
  inbox,
  cancelInboxItem: onCancelInboxItem,
  chatItems,
  chatItemKey,
  activeSessionId,
  streaming,
  sessionPermissions,
  resolvedPermissions,
  loadingMessages,
  messages,
  activeSession,
  activeForms,
  setActiveForm,
  onMessageFork,
  onMessageRevert,
  onCopyMessage,
  onToggleMessageActions,
  selectedMessageId,
  shellResult,
  setShellResult,
  handleExplainChanges,
  handleReviewDiff,
  onPermissionResolved,
  todos,
  onOpenTodos,
  showRetryAction,
  onRetry,
  showPlanContinue,
  onPlanContinue,
}: AgentChatPanelProps) {
  const viewingSessionId = useStoreSelector(agentStore, (state) => state.viewingSessionId);
  const lastChatItem = chatItems[chatItems.length - 1];
  const showStreamingFooter =
    streaming &&
    lastChatItem?.kind !== 'activity' &&
    !(lastChatItem?.message && messageHasRunningBackground(lastChatItem.message as AgentMessage));

  return (
    <div className="forge-tab-panel forge-chat-panel">
      {!hasWorkspace && (
        <div className="agent-workspace-hint">
          Open a workspace folder to scope agent sessions to a project.
        </div>
      )}

      {inbox.length > 0 && (
        <div className="agent-inbox">
          <div className="agent-inbox-header">Queued messages · {inbox.length}</div>
          {inbox.map((item, index) => {
            const inboxId =
              (typeof item.inboxID === 'string' && item.inboxID) ||
              (typeof item.id === 'string' && item.id) ||
              '';
            const payload: Record<string, unknown> =
              item.payload && typeof item.payload === 'object'
                ? (item.payload as Record<string, unknown>)
                : item.item && typeof item.item === 'object'
                  ? (item.item as Record<string, unknown>)
                  : {};
            const itemType = typeof item.type === 'string' ? item.type : 'user';
            const text =
              typeof payload.text === 'string'
                ? payload.text
                : typeof payload.description === 'string'
                  ? payload.description
                  : typeof item.text === 'string'
                    ? item.text
                    : itemType === 'compaction'
                      ? 'Compacting session…'
                      : itemType === 'move'
                        ? 'Moving session…'
                        : itemType;
            const delivery = typeof item.delivery === 'string' ? item.delivery : 'queue';
            return (
              <div className="agent-inbox-item" key={inboxId || index}>
                <span className="agent-inbox-text">{text}</span>
                <span className="agent-inbox-meta">
                  <span className="agent-inbox-delivery">{delivery}</span>
                  {inboxId && (
                    <button
                      className="agent-mini-btn danger"
                      title="Cancel queued message"
                      aria-label="Cancel queued message"
                      onClick={() => void onCancelInboxItem(inboxId)}
                    >
                      <IconX size={11} />
                    </button>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      )}

      <AgentOperationsPanel />

      <AgentTodoPanel todos={todos} onOpenFullView={onOpenTodos} />

      {viewingSessionId ? (
        <AgentSubagentView />
      ) : (
      <VirtualMessageList
        key={activeSessionId ?? 'no-session'}
        className="agent-messages"
        ariaLabel="Agent messages"
        items={chatItems}
        getKey={chatItemKey}
        estimateHeight={140}
        overscan={4}
        followKey={`${activeSessionId ?? ''}:${chatItems.length}:${
          streaming ? 'streaming' : 'idle'
        }:${sessionPermissions.length}`}
        renderItem={(item, index) => {
          if (item.kind === 'activity') {
            return (
              <AgentActivityGroup
                messages={(item.messages ?? []) as AgentMessage[]}
                active={streaming && index === chatItems.length - 1}
              />
            );
          }
          const message = item.message;
          if (!message) return null;
          return (
            <MessageView
              message={message as AgentMessage}
              onFork={
                activeSessionId ? (target) => void onMessageFork(target) : undefined
              }
              onRevert={
                activeSessionId ? (target) => void onMessageRevert(target) : undefined
              }
              onCopy={onCopyMessage}
              actionsOpen={
                (message as AgentMessage).type === 'user' &&
                selectedMessageId === (message as AgentMessage).id
              }
              onToggleActions={
                (message as AgentMessage).type === 'user' ? onToggleMessageActions : undefined
              }
            />
          );
        }}
        emptyState={
          <>
            {loadingMessages && messages.length === 0 && (
              <div className="agent-placeholder">Loading messages…</div>
            )}
            {!loadingMessages && messages.length === 0 && (
              <div className="agent-empty">
                <IconRobot size={24} />
                <p>
                  {activeSession
                    ? 'Send a prompt to start working.'
                    : 'Create a session to start.'}
                </p>
                {activeSession?.agent && (
                  <span className="agent-session-meta">
                    Session agent: {activeSession.agent}
                  </span>
                )}
              </div>
            )}
          </>
        }
        footer={
          showStreamingFooter ? (
            <div className="agent-streaming-indicator">
              <span className="agent-dot" /> Agent is working…
            </div>
          ) : null
        }
      />
      )}

      {(showRetryAction || showPlanContinue) && (
        <div className="agent-recovery-bar">
          {showRetryAction && (
            <button
              type="button"
              className="agent-btn primary"
              onClick={onRetry}
              title="Continue the stopped agent run"
            >
              <IconRefresh size={13} /> Retry
            </button>
          )}
          {showPlanContinue && (
            <button
              type="button"
              className="agent-btn primary"
              onClick={onPlanContinue}
              title="Switch to Build mode and continue the plan"
            >
              <IconRefresh size={13} /> Switch to Build &amp; Continue
            </button>
          )}
        </div>
      )}

      {activeForms.length > 0 && (
        <div className="agent-forms-banner">
          <span>
            {activeForms.length} pending form{activeForms.length > 1 ? 's' : ''}
          </span>
          <button
            className="agent-btn primary"
            onClick={() => {
              setActiveForm(activeForms[0]);
            }}
          >
            Open form
          </button>
        </div>
      )}

      {(sessionPermissions.length > 0 || resolvedPermissions.length > 0) && (
        <div className="agent-permissions">
          {sessionPermissions.map((permission) => (
            <PermissionCard
              key={permission.id}
              permission={permission}
              activeSessionId={activeSessionId}
              onResolved={() => onPermissionResolved(permission.id)}
            />
          ))}
          {resolvedPermissions.map((entry) => (
            <PermissionCard
              key={`resolved-${entry.permission.id}`}
              permission={entry.permission}
              activeSessionId={activeSessionId}
              resolution={entry.decision}
              onDismissResolution={() => dismissPermissionResolution(entry.permission.id)}
            />
          ))}
        </div>
      )}

      {shellResult && (
        <div className="agent-shell-result">
          <div className="agent-shell-result-header">
            <span>
              <IconTerminal size={12} /> {shellResult.command} ·{' '}
              {shellResult.status ?? 'done'}
            </span>
            <div>
              {shellResult.id && (
                <button
                  className="agent-mini-btn"
                  onClick={async () => {
                    const response = await agentApi.getShellOutput(
                      shellResult.id as string
                    );
                    setShellResult((current) =>
                      current
                        ? {
                          ...current,
                          output: response?.data?.output ?? current.output,
                        }
                        : current
                    );
                  }}
                >
                  Refresh
                </button>
              )}
              <button className="agent-mini-btn" onClick={() => setShellResult(null)}>
                <IconX size={11} />
              </button>
            </div>
          </div>
          {shellResult.output && <pre>{shellResult.output}</pre>}
        </div>
      )}

      <div className="forge-message-actions">
        <button className="forge-action-btn" onClick={handleExplainChanges}>
          Explain changes
        </button>
        <button className="forge-action-btn" onClick={handleReviewDiff}>
          Review diff
        </button>
        <button
          className="forge-action-btn"
          onClick={onOpenTodos}
          title="Open full todo list"
          disabled={todos.length === 0}
        >
          <IconListCheck size={12} /> Todos
          {todos.length > 0
            ? ` ${todos.filter((item) => item.status === 'completed').length}/${todos.length}`
            : ''}
        </button>
      </div>
    </div>
  );
}
