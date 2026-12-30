'use client';

import {
  IconAlertTriangle,
  IconChevronDown,
  IconChevronRight,
  IconCopy,
  IconDots,
  IconFile,
  IconGitFork,
  IconHistory,
  IconListCheck,
  IconLoader2,
  IconRobot,
  IconTerminal,
  IconUser,
} from '@tabler/icons-react';
import AgentMarkdown from '../AgentMarkdown';
import type { AgentMessage, AgentMessagePart } from '../../stores/agent';
import { agentStore } from '../../stores/agent';
import { useStoreSelector } from '../../lib/hooks';
import {
  formatCost,
  formatTokenCount,
  getMessageCost,
  getMessageTokenUsage,
} from './projections';
import { MessagePartView } from './MessagePartView';
import { getTextDirection, textLang } from '../../lib/agent/text-direction';
import {
  extractText,
  fileNameFromPath,
  messageCopyText,
  messageLabel,
  messageRetryError,
  messageRole,
  relativeTime,
  renderToolOutput,
  summarizeActivityParts,
  toolContentText,
} from './helpers';

interface MessageViewProps {
  message: AgentMessage;
  onFork?: (message: AgentMessage) => void;
  onRevert?: (message: AgentMessage) => void;
  onCopy?: (message: AgentMessage) => void;
  actionsOpen?: boolean;
  onToggleActions?: (message: AgentMessage) => void;
}

export function MessageView({
  message,
  onFork,
  onRevert,
  onCopy,
  actionsOpen,
  onToggleActions,
}: MessageViewProps) {
  const type = message.type ?? message.role ?? 'assistant';
  const role = messageRole(message);
  const content = message.content;
  const models = useStoreSelector(agentStore, (state) => state.models);

  if (type === 'user' || role === 'user') {
    const text = extractText(content) || extractText(message.text);
    const direction = getTextDirection(text);
    const files = Array.isArray(message.files) ? (message.files as unknown[]) : [];
    const agents = Array.isArray(message.agents) ? (message.agents as unknown[]) : [];
    const skills = Array.isArray(message.skills) ? (message.skills as unknown[]) : [];
    return (
      <div className={`agent-message user forge-msg-row${actionsOpen ? ' actions-open' : ''}`}>
        <div className="forge-msg-avatar user">
          <IconUser size={15} />
        </div>
        <div className="forge-msg-main">
          <div className="agent-message-role">
            <span>You</span>
            <span className="agent-message-time">{relativeTime(message.time?.created)}</span>
          </div>
          <div
            className="agent-user-message"
            role="button"
            tabIndex={0}
            aria-expanded={Boolean(actionsOpen)}
            aria-label="User message actions"
            onClick={() => onToggleActions?.(message)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onToggleActions?.(message);
              }
            }}
          >
            <div className="agent-message-body" dir={direction} lang={textLang(text)}>
              {text || '(empty message)'}
            </div>
            {(files.length > 0 || agents.length > 0 || skills.length > 0) && (
              <div className="agent-attachment-list">
                {files.map((file, index) => {
                  const record =
                    file && typeof file === 'object' ? (file as Record<string, unknown>) : {};
                  const name =
                    typeof record.name === 'string'
                      ? record.name
                      : fileNameFromPath(String(record.uri ?? ''));
                  return (
                    <span className="agent-attachment-chip" key={`file-${index}`}>
                      <IconFile size={12} /> {name || 'file'}
                    </span>
                  );
                })}
                {agents.map((agent, index) => {
                  const record =
                    agent && typeof agent === 'object' ? (agent as Record<string, unknown>) : {};
                  return (
                    <span className="agent-attachment-chip" key={`agent-${index}`}>
                      <IconRobot size={12} /> {String(record.name ?? 'agent')}
                    </span>
                  );
                })}
                {skills.map((skill, index) => {
                  const record =
                    skill && typeof skill === 'object' ? (skill as Record<string, unknown>) : {};
                  return (
                    <span className="agent-attachment-chip" key={`skill-${index}`}>
                      {String(record.name ?? record.id ?? 'skill')}
                    </span>
                  );
                })}
              </div>
            )}
            <span className="agent-user-message-menu-hint" aria-hidden="true">
              <IconDots size={14} />
            </span>
          </div>
          {actionsOpen && (
            <div className="agent-message-actions-menu" role="menu">
              {onCopy && (
                <button
                  type="button"
                  className="agent-message-action"
                  role="menuitem"
                  onClick={() => onCopy(message)}
                >
                  <IconCopy size={13} /> Copy
                </button>
              )}
              {onFork && (
                <button
                  type="button"
                  className="agent-message-action"
                  role="menuitem"
                  onClick={() => onFork(message)}
                >
                  <IconGitFork size={13} /> Fork from here
                </button>
              )}
              {onRevert && (
                <button
                  type="button"
                  className="agent-message-action"
                  role="menuitem"
                  onClick={() => onRevert(message)}
                >
                  <IconHistory size={13} /> Revert to here
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (type === 'shell') {
    const output = renderToolOutput(
      message.output && typeof message.output === 'object'
        ? (message.output as Record<string, unknown>).output
        : message.output
    );
    return (
      <details className="agent-message assistant agent-shell-message">
        <summary className="agent-message-role">
          <IconChevronRight className="agent-disclosure-chevron" size={12} />
          <IconTerminal size={12} /> Shell · {String(message.status ?? '')}
          {message.exit !== undefined ? ` · exit ${String(message.exit)}` : ''}
        </summary>
        <pre className="agent-shell-command">$ {String(message.command ?? '')}</pre>
        {output && <pre className="agent-shell-output">{output}</pre>}
      </details>
    );
  }

  if (type === 'idle') {
    return (
      <div className="agent-message-meta agent-idle-marker">
        <span>Idle · {String(message.outcome ?? '')}</span>
      </div>
    );
  }

  if (type === 'compaction') {
    return (
      <div className="agent-message-meta">
        <span>
          Compaction · {String(message.status ?? 'updated')}
          {typeof message.error === 'object' && message.error
            ? ` · ${JSON.stringify(message.error)}`
            : ''}
        </span>
      </div>
    );
  }

  if (
    type === 'system' ||
    type === 'synthetic' ||
    type === 'skill' ||
    type === 'agent-switched' ||
    type === 'model-switched' ||
    type === 'location-switched' ||
    (role !== 'assistant' && type !== 'assistant')
  ) {
    const detailText =
      extractText(message.text) ||
      (typeof message.description === 'string' ? message.description : '') ||
      (typeof message.agent === 'string' ? message.agent : '') ||
      (message.model && typeof message.model === 'object' ? JSON.stringify(message.model) : '') ||
      '';
    return (
      <div className="agent-message-meta">
        <strong>{messageLabel(type)}</strong>
        {detailText && <span dir="auto">{detailText}</span>}
      </div>
    );
  }

  const parts: AgentMessagePart[] = Array.isArray(content)
    ? (content as AgentMessagePart[])
    : typeof content === 'string'
      ? [{ type: 'text', text: content }]
      : typeof message.text === 'string' && message.text.trim()
        ? [{ type: 'text', text: message.text }]
        : [];
  const textParts = parts.filter(
    (part) => part?.type === 'text' && typeof part.text === 'string' && part.text.trim().length > 0
  );
  const backgroundParts = parts.filter((part) => part && part.type !== 'text');
  const assistantText = textParts.map((part) => part.text ?? '').join('\n');
  const direction = getTextDirection(
    assistantText ||
      backgroundParts
        .filter((part) => part.type === 'reasoning')
        .map((part) => part.text ?? '')
        .join('\n')
  );
  const modelLabel = message.model
    ? `${message.model.providerID ?? ''}/${message.model.id ?? ''}`.replace(/^\/|\/$/g, '')
    : '';
  const tokenUsage = getMessageTokenUsage(message);
  const tokenTotal = tokenUsage?.total ?? 0;
  const messageCost = getMessageCost(message, models);
  const costTitle = tokenUsage
    ? `Input ${tokenUsage.input} · Output ${tokenUsage.output} · Reasoning ${tokenUsage.reasoning} · Cache read ${tokenUsage.cacheRead} · Cache write ${tokenUsage.cacheWrite} · Cost ${formatCost(messageCost)}`
    : undefined;
  const backgroundSummary = summarizeActivityParts(backgroundParts);
  const backgroundRunning = backgroundSummary.running;
  const backgroundLabel = backgroundRunning ? 'Agent is working…' : backgroundSummary.label;
  const backgroundMeta =
    backgroundRunning && backgroundSummary.toolCount > 0
      ? `${backgroundSummary.toolCount} action${backgroundSummary.toolCount === 1 ? '' : 's'}`
      : backgroundSummary.meta;
  const retryError = messageRetryError(message);

  return (
    <div className="agent-message assistant forge-msg-row">
      <div className="forge-msg-avatar assistant">
        <IconRobot size={15} />
      </div>
      <div className="forge-msg-main">
        <div className="agent-message-role">
          <span>MRC Agent</span>
          {message.agent && <span className="forge-msg-meta">{message.agent}</span>}
          {modelLabel && <span className="forge-msg-meta">{modelLabel}</span>}
        </div>
        <div className="agent-message-body" dir={direction} lang={textLang(assistantText)}>
          {backgroundParts.length > 0 && (
            <details className="agent-activity-group inline">
              <summary className="agent-activity-summary">
                <IconChevronRight className="agent-disclosure-chevron" size={12} />
                {backgroundRunning ? (
                  <IconLoader2 size={14} className="forge-spin" />
                ) : (
                  <IconListCheck size={14} />
                )}
                <span className="agent-activity-label">{backgroundLabel}</span>
                {backgroundMeta && <span className="agent-activity-meta">{backgroundMeta}</span>}
              </summary>
              <div className="agent-activity-body">
                {backgroundParts.map((part, index) => (
                  <MessagePartView key={part.id ?? index} part={part} />
                ))}
              </div>
            </details>
          )}
          {parts.length === 0 &&
            (retryError ? (
              <span className="agent-message-error">
                <IconAlertTriangle size={13} /> {retryError}
              </span>
            ) : (
              <span className="agent-muted">Working…</span>
            ))}
          {retryError && parts.length > 0 && (
            <div className="agent-message-error">
              <IconAlertTriangle size={13} /> {retryError}
            </div>
          )}
          {textParts.map((part, index) => (
            <MessagePartView
              key={part.id ?? index}
              part={part}
            />
          ))}
        </div>
        {tokenTotal > 0 || messageCost !== null ? (
          <div className="agent-message-usage" title={costTitle}>
            {tokenTotal > 0 ? `${formatTokenCount(tokenTotal)} tokens` : ''}
            {messageCost !== null
              ? `${tokenTotal > 0 ? ' · ' : ''}${formatCost(messageCost)}`
              : ''}
          </div>
        ) : null}
        {textParts.length > 0 && (onFork || onRevert || onCopy) && (
          <div className="agent-message-actions">
            {onCopy && (
              <button className="agent-link-btn" onClick={() => onCopy(message)}>
                <IconCopy size={12} /> Copy
              </button>
            )}
            {onFork && (
              <button className="agent-link-btn" onClick={() => onFork(message)}>
                <IconGitFork size={12} /> Fork here
              </button>
            )}
            {onRevert && (
              <button className="agent-link-btn" onClick={() => onRevert(message)}>
                Stage revert
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
