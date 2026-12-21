'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  IconAlertTriangle,
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconPlayerPlay,
  IconPlayerStop,
  IconPlus,
  IconRefresh,
  IconRobot,
  IconSend,
  IconTool,
  IconX,
} from '@tabler/icons-react';
import { useStoreSelector, useStoreValue } from '../lib/hooks';
import { workspaceStore } from '../stores/workspace';
import { editorStore, isDocumentDirty } from '../stores/editor';
import { settingsStore } from '../lib/settings-store';
import { dispatchWindowEvent, WindowEventName } from '../lib/contracts/events';
import {
  agentStore,
  type AgentMessage,
  type AgentMessagePart,
  type AgentPermission,
} from '../stores/agent';
import {
  abortCurrentSession,
  clearAgentError,
  createSession,
  ensureAgent,
  refreshSessions,
  respondPermission,
  selectSession,
  sendPrompt,
  setSelectedAgent,
  startAgent,
  stopAgent,
} from '../lib/agent/controller';
import {
  getPermissionFiles,
  getPermissionTargetPaths,
  languageForPath,
  parsePatchToSides,
  permissionSessionId,
} from '../lib/agent/permissions';
import { mergeMessagesWithStreaming } from '../lib/agent/streaming';
import { getTextDirection, textLang } from '../lib/agent/text-direction';
import DiffViewer from './DiffViewer';
import VirtualMessageList from './VirtualMessageList';
import './AgentView.css';

function statusLabel(state: string): string {
  switch (state) {
    case 'ready':
      return 'Ready';
    case 'starting':
      return 'Starting…';
    case 'error':
      return 'Error';
    default:
      return 'Stopped';
  }
}

function extractText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object') {
          const record = item as Record<string, unknown>;
          if (typeof record.text === 'string') return record.text;
          if (typeof record.content === 'string') return record.content;
        }
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  if (value && typeof value === 'object' && typeof (value as { text?: unknown }).text === 'string') {
    return String((value as { text: string }).text);
  }
  return '';
}

function messageRole(message: AgentMessage): 'user' | 'assistant' {
  if (message.type === 'user' || message.role === 'user') return 'user';
  if (message.role === 'assistant' || message.type === 'assistant') return 'assistant';
  return 'assistant';
}

function toolSummary(part: AgentMessagePart): string {
  const input = part.state?.input;
  if (!input) return '';
  const command = input.command ?? input.cmd;
  if (typeof command === 'string') return command;
  const path = input.filePath ?? input.file_path ?? input.path;
  if (typeof path === 'string') return path;
  const pattern = input.pattern;
  if (typeof pattern === 'string') return pattern;
  try {
    return JSON.stringify(input);
  } catch {
    return '';
  }
}

function toolStatus(part: AgentMessagePart): string {
  const status = part.state?.status;
  return typeof status === 'string' && status ? status : 'pending';
}

function renderToolOutput(output: unknown): string {
  if (typeof output === 'string') return output;
  if (output === undefined || output === null) return '';
  try {
    return JSON.stringify(output, null, 2);
  } catch {
    return String(output);
  }
}

function permissionHeading(action: string): string {
  switch (action.toLowerCase()) {
    case 'edit':
      return 'Review file changes';
    case 'shell':
    case 'execute':
    case 'bash':
      return 'Run command';
    case 'read':
      return 'Read files';
    default:
      return 'Permission required';
  }
}

function comparablePath(path: string): string {
  return path.replace(/\\/g, '/');
}

function PermissionCard({
  permission, activeSessionId,
}: {
  permission: AgentPermission;
  activeSessionId: string | null;
}) {
  const [busy, setBusy] = useState(false);
  const [activeFileIndex, setActiveFileIndex] = useState(0);
  const editorState = useStoreValue(editorStore);
  const sessionId = permissionSessionId(permission) || activeSessionId || '';
  const readPermissionPolicy = useStoreSelector(
    settingsStore,
    (state) => state.agent?.readPermissionPolicy ?? 'ask'
  );
  const action = permission.action.toLowerCase();
  const isEdit = action === 'edit';
  const isShell = action === 'shell' || action === 'execute' || action === 'bash';
  const isRead = action === 'read';
  const files = useMemo(() => getPermissionFiles(permission), [permission]);
  const targetPaths = useMemo(
    () => (isEdit ? getPermissionTargetPaths(permission) : []),
    [isEdit, permission]
  );
  const dirtyConflicts = useMemo(() => {
    if (targetPaths.length === 0) return [];
    const dirtyPaths = new Set<string>();
    for (const [path, file] of editorState.openFiles.entries()) {
      if (isDocumentDirty(file.state)) {
        dirtyPaths.add(comparablePath(path));
      }
    }
    return targetPaths.filter((path) => dirtyPaths.has(comparablePath(path)));
  }, [targetPaths, editorState]);
  const selectedFile = files.length > 0
    ? files[Math.min(activeFileIndex, files.length - 1)]
    : null;
  const sides = useMemo(
    () =>
      selectedFile
        ? parsePatchToSides(selectedFile.patch)
        : { original: '', modified: '' },
    [selectedFile]
  );
  const metadataEntries = useMemo(
    () =>
      Object.entries(permission.metadata ?? {}).filter(
        ([, value]) => value !== undefined && value !== null
      ),
    [permission.metadata]
  );
  const resources = permission.resources ?? [];

  useEffect(() => {
    setActiveFileIndex(0);
  }, [permission.id]);

  async function decide(decision: 'once' | 'always' | 'reject') {
    if (!sessionId || busy) return;
    setBusy(true);
    await respondPermission(sessionId, permission.id, decision);
    setBusy(false);
  }

  return (
    <div className={`agent-permission-card action-${action || 'unknown'}`}>
      <div className="agent-permission-header">
        <IconAlertTriangle size={15} />
        <span className="agent-permission-title">{permissionHeading(permission.action)}</span>
        <span className="agent-permission-action">{permission.action}</span>
      </div>
      {permission.message && (
        <p className="agent-permission-message" dir="auto">
          {permission.message}
        </p>
      )}

      {isRead && (
        <p className="agent-permission-read-note">
          {readPermissionPolicy === 'allow'
            ? 'Read access is allowed automatically by your Agent settings.'
            : 'Allow the agent to read these files?'}
        </p>
      )}

      {isShell && resources.length > 0 && (
        <div className="agent-permission-command">
          {resources.map((command) => (
            <code key={command}>{command}</code>
          ))}
        </div>
      )}

      {!isShell && (!isEdit || files.length === 0) && resources.length > 0 && (
        <ul className="agent-permission-resources">
          {resources.map((resource) => (
            <li key={resource}>{resource}</li>
          ))}
        </ul>
      )}

      {dirtyConflicts.length > 0 && (
        <div className="agent-permission-warning" role="alert">
          <IconAlertTriangle size={13} />
          <span>
            Unsaved local changes in {dirtyConflicts.join(', ')} will not be overwritten.
            Save or discard them before approving.
          </span>
        </div>
      )}

      {isEdit && files.length > 0 && selectedFile && (
        <div className="agent-permission-diff">
          {files.length > 1 && (
            <div className="agent-permission-file-tabs" role="tablist" aria-label="Changed files">
              {files.map((file, index) => (
                <button
                  key={`${file.file}-${index}`}
                  type="button"
                  role="tab"
                  aria-selected={index === Math.min(activeFileIndex, files.length - 1)}
                  className={`agent-permission-file-tab${
                    index === Math.min(activeFileIndex, files.length - 1) ? ' active' : ''
                  }`}
                  onClick={() => setActiveFileIndex(index)}
                  title={file.file}
                >
                  {file.file.split(/[\\/]/).pop() || file.file}
                </button>
              ))}
            </div>
          )}
          {(selectedFile.status || selectedFile.additions !== undefined) && (
            <div className="agent-permission-diff-meta">
              <span>{selectedFile.file}</span>
              {selectedFile.additions !== undefined && (
                <span className="diff-added">+{selectedFile.additions}</span>
              )}
              {selectedFile.deletions !== undefined && (
                <span className="diff-deleted">-{selectedFile.deletions}</span>
              )}
            </div>
          )}
          <DiffViewer
            originalContent={sides.original}
            modifiedContent={sides.modified}
            filePath={selectedFile.file}
            language={languageForPath(selectedFile.file)}
          />
        </div>
      )}

      {metadataEntries.length > 0 && files.length === 0 && (
        <details className="agent-permission-details">
          <summary>Details</summary>
          <pre>{JSON.stringify(permission.metadata ?? {}, null, 2)}</pre>
        </details>
      )}
      <div className="agent-permission-actions">
        <button className="agent-btn primary" disabled={busy} onClick={() => void decide('once')}>
          <IconCheck size={14} /> Allow once
        </button>
        <button
          className="agent-btn secondary"
          disabled={busy}
          onClick={() => void decide('always')}
          title="Always allow this action for this workspace"
        >
          Always allow
        </button>
        <button className="agent-btn danger" disabled={busy} onClick={() => void decide('reject')}>
          Reject
        </button>
      </div>
    </div>
  );
}

function MessageView({ message }: { message: AgentMessage }) {
  const role = messageRole(message);
  const content = message.content;

  if (role === 'user') {
    const text = extractText(content) || extractText(message.text);
    const direction = getTextDirection(text);
    return (
      <div className="agent-message user">
        <div className="agent-message-role">You</div>
        <div className="agent-message-body" dir={direction} lang={textLang(text)}>
          {text || '(empty message)'}
        </div>
      </div>
    );
  }

  const parts: AgentMessagePart[] = Array.isArray(content)
    ? (content as AgentMessagePart[])
    : typeof content === 'string'
      ? [{ type: 'text', text: content }]
      : [];
  const assistantText = parts
    .filter((part) => part.type === 'text' || part.type === 'reasoning')
    .map((part) => part.text ?? '')
    .filter(Boolean)
    .join('\n');
  const direction = getTextDirection(assistantText);

  return (
    <div className="agent-message assistant">
      <div className="agent-message-role">
        Assistant{message.agent ? ` · ${message.agent}` : ''}
      </div>
      <div className="agent-message-body" dir={direction} lang={textLang(assistantText)}>
        {parts.length === 0 && <span className="agent-muted">Working…</span>}
        {parts.map((part, index) => {
          if (part.type === 'text') {
            return (
              <div key={part.id ?? index} className="agent-part-text" dir="auto">
                {part.text ?? ''}
              </div>
            );
          }
          if (part.type === 'reasoning') {
            return (
              <details key={part.id ?? index} className="agent-part-reasoning">
                <summary>
                  <IconChevronRight size={13} /> Thinking
                </summary>
                <div className="agent-reasoning-text" dir="auto">
                  {part.text ?? ''}
                </div>
              </details>
            );
          }
          if (part.type === 'tool') {
            const status = toolStatus(part);
            const summary = toolSummary(part);
            const output = renderToolOutput(part.state?.output);
            return (
              <div
                key={part.id ?? index}
                className={`agent-tool-card status-${status}`}
                dir="ltr"
              >
                <div className="agent-tool-header">
                  <IconTool size={14} />
                  <span className="agent-tool-name">{part.name ?? 'tool'}</span>
                  <span className="agent-tool-status">{status}</span>
                </div>
                {summary && <pre className="agent-tool-summary">{summary}</pre>}
                {output && (
                  <details className="agent-tool-output">
                    <summary>
                      <IconChevronDown size={12} /> Output
                    </summary>
                    <pre>{output}</pre>
                  </details>
                )}
              </div>
            );
          }
          return null;
        })}
      </div>
    </div>
  );
}

export default function AgentView() {
  const status = useStoreSelector(agentStore, (s) => s.status);
  const detection = useStoreSelector(agentStore, (s) => s.detection);
  const sessions = useStoreSelector(agentStore, (s) => s.sessions);
  const activeSessionId = useStoreSelector(agentStore, (s) => s.activeSessionId);
  const messages = useStoreSelector(agentStore, (s) => s.messages);
  const permissions = useStoreSelector(agentStore, (s) => s.permissions);
  const streaming = useStoreSelector(agentStore, (s) => s.streaming);
  const streamingProjection = useStoreSelector(agentStore, (s) => s.streamingProjection);
  const loadingSessions = useStoreSelector(agentStore, (s) => s.loadingSessions);
  const loadingMessages = useStoreSelector(agentStore, (s) => s.loadingMessages);
  const starting = useStoreSelector(agentStore, (s) => s.starting);
  const error = useStoreSelector(agentStore, (s) => s.error);
  const selectedAgent = useStoreSelector(agentStore, (s) => s.selectedAgent);
  const rootPath = useStoreSelector(workspaceStore, (s) => s.rootPath);
  const binaryPath = useStoreSelector(settingsStore, (s) => s.agent?.binaryPath ?? '');

  const [composer, setComposer] = useState('');
  const [sending, setSending] = useState(false);
  const activeSession = useMemo(
    () => sessions.find((session) => session.id === activeSessionId),
    [sessions, activeSessionId]
  );
  const displayMessages = useMemo(
    () => mergeMessagesWithStreaming(messages, streamingProjection),
    [messages, streamingProjection]
  );
  const messageKey = useCallback((message: AgentMessage) => message.id, []);

  useEffect(() => {
    void ensureAgent();
  }, [rootPath, binaryPath]);

  async function handleSend() {
    const text = composer;
    if (!text.trim() || sending) return;
    setSending(true);
    const ok = await sendPrompt(text);
    if (ok) setComposer('');
    setSending(false);
  }

  async function handleNewSession() {
    await createSession(selectedAgent);
  }

  function handleComposerKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void handleSend();
    }
  }

  const isReady = status.state === 'ready';
  const hasWorkspace = Boolean(rootPath);
  const sessionPermissions = permissions.filter((permission) => {
    const id = permissionSessionId(permission);
    return !id || !activeSessionId || id === activeSessionId;
  });

  return (
    <div className="agent-view">
      <div className="agent-header">
        <div className="agent-title">
          <IconRobot size={17} />
          <span>AGENT</span>
          <span className={`agent-status-dot state-${status.state}`} title={statusLabel(status.state)} />
        </div>
        <div className="agent-header-actions">
          {isReady && (
            <button
              className="agent-icon-btn"
              title="Refresh sessions"
              onClick={() => void refreshSessions()}
              disabled={loadingSessions}
            >
              <IconRefresh size={15} />
            </button>
          )}
          {isReady ? (
            <button
              className="agent-icon-btn"
              title="Stop OpenCode server"
              onClick={() => void stopAgent()}
            >
              <IconX size={15} />
            </button>
          ) : (
            <button
              className="agent-icon-btn"
              title="Retry"
              onClick={() => void ensureAgent()}
              disabled={starting}
            >
              <IconRefresh size={15} />
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="agent-error-banner">
          <IconAlertTriangle size={14} />
          <span>{error}</span>
          <button className="agent-error-close" onClick={clearAgentError} title="Dismiss">
            <IconX size={13} />
          </button>
        </div>
      )}

      {!isReady && (
        <div className="agent-setup">
          {starting || status.state === 'starting' ? (
            <p className="agent-setup-info">Starting OpenCode server…</p>
          ) : (
            <>
              <div className="agent-setup-icon">
                <IconRobot size={30} />
              </div>
              <h4>Connect OpenCode</h4>
              <p className="agent-setup-info">
                MRCode uses a locally installed <code>opencode</code> server as its coding agent
                and requires version 2.6 or newer.
              </p>
              {detection && (
                <p className="agent-setup-meta">
                  {detection.available
                    ? `Found ${detection.version ?? 'OpenCode'} at ${detection.binary ?? 'PATH'}`
                    : detection.error ?? 'OpenCode binary was not found'}
                </p>
              )}
              {status.binary && status.state === 'error' && (
                <p className="agent-setup-meta">
                  {status.version ? `Version ${status.version} · ` : ''}
                  {status.binary}
                </p>
              )}
              <p className="agent-setup-hint">
                Install OpenCode and make sure <code>opencode</code> is on your PATH, or set
                <code> OPENCODE_BINARY</code> or the binary path in Settings → Agent, then retry.
              </p>
              <div className="agent-setup-guide">
                <h5>Provider &amp; model setup</h5>
                <p>
                  Sign in to a model provider and pick a model in OpenCode before sending prompts:
                  run <code>opencode auth login</code> (or configure provider API keys in your
                  OpenCode config), then start the server.
                </p>
                <button
                  className="agent-link-btn"
                  type="button"
                  onClick={() => dispatchWindowEvent(WindowEventName.openSettings)}
                >
                  Open Agent settings
                </button>
              </div>
              <div className="agent-setup-actions">
                <button className="agent-btn primary" onClick={() => void ensureAgent()}>
                  <IconRefresh size={14} /> Retry detection
                </button>
                {detection?.available && (
                  <button className="agent-btn secondary" onClick={() => void startAgent()}>
                    <IconPlayerPlay size={14} /> Start server
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {isReady && (
        <>
          <div className="agent-toolbar">
            <select
              className="agent-select"
              value={activeSessionId ?? ''}
              onChange={(event) => {
                if (event.target.value) void selectSession(event.target.value);
              }}
              aria-label="Session"
            >
              {sessions.length === 0 && <option value="">No sessions</option>}
              {sessions.map((session) => (
                <option key={session.id} value={session.id}>
                  {session.title || session.id}
                </option>
              ))}
            </select>
            <button
              className="agent-icon-btn"
              title="New session"
              onClick={() => void handleNewSession()}
            >
              <IconPlus size={15} />
            </button>
            <select
              className="agent-select agent-mode-select"
              value={selectedAgent}
              onChange={(event) =>
                void setSelectedAgent(event.target.value as 'build' | 'plan')
              }
              aria-label="Agent mode"
              title="Agent mode for this session"
            >
              <option value="build">Build</option>
              <option value="plan">Plan</option>
            </select>
          </div>

          {!hasWorkspace && (
            <div className="agent-workspace-hint">
              Open a workspace folder to scope agent sessions to a project.
            </div>
          )}

          <VirtualMessageList
            key={activeSessionId ?? 'no-session'}
            className="agent-messages"
            ariaLabel="Agent messages"
            items={displayMessages}
            getKey={messageKey}
            estimateHeight={140}
            overscan={4}
            followKey={`${activeSessionId ?? ''}:${displayMessages.length}:${
              streaming ? 'streaming' : 'idle'
            }:${sessionPermissions.length}`}
            renderItem={(message) => <MessageView message={message} />}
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
              streaming ? (
                <div className="agent-streaming-indicator">
                  <span className="agent-dot" /> Agent is working…
                </div>
              ) : null
            }
          />

          {sessionPermissions.length > 0 && (
            <div className="agent-permissions">
              {sessionPermissions.map((permission) => (
                <PermissionCard
                  key={permission.id}
                  permission={permission}
                  activeSessionId={activeSessionId}
                />
              ))}
            </div>
          )}

          <div className="agent-composer">
            <textarea
              value={composer}
              onChange={(event) => setComposer(event.target.value)}
              onKeyDown={handleComposerKeyDown}
              placeholder="Ask the agent to build, explain, or refactor…"
              rows={3}
              disabled={sending}
              aria-label="Agent prompt"
              dir={getTextDirection(composer)}
              lang={textLang(composer)}
            />
            <div className="agent-composer-footer">
              <span className="agent-composer-hint">Enter to send · Shift+Enter for newline</span>
              {streaming ? (
                <button
                  className="agent-btn danger"
                  onClick={() => void abortCurrentSession()}
                  title="Stop agent"
                >
                  <IconPlayerStop size={14} /> Stop
                </button>
              ) : (
                <button
                  className="agent-btn primary"
                  onClick={() => void handleSend()}
                  disabled={sending || !composer.trim()}
                  title="Send prompt"
                >
                  <IconSend size={14} /> Send
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
