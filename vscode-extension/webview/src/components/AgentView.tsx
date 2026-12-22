'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  IconAlertTriangle,
  IconArchive,
  IconAt,
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconCommand,
  IconCopy,
  IconDots,
  IconFile,
  IconHistory,
  IconGitFork,
  IconMaximize,
  IconMinimize,
  IconPaperclip,
  IconPlayerPlay,
  IconPlayerStop,
  IconPlus,
  IconRefresh,
  IconRobot,
  IconSearch,
  IconSend,
  IconSettings,
  IconTerminal,
  IconTool,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import { open as openFileDialog } from '../lib/tauri';
import { useStoreSelector, useStoreValue } from '../lib/hooks';
import { workspaceStore } from '../stores/workspace';
import { editorStore, isDocumentDirty } from '../stores/editor';
import { settingsStore } from '../lib/settings-store';
import {
  dispatchWindowDetailEvent,
  dispatchWindowEvent,
  WindowEventName,
} from '../lib/contracts/events';
import {
  agentStore,
  type AgentMessage,
  type AgentMessagePart,
  type AgentPermission,
  type AgentSession,
} from '../stores/agent';
import {
  abortCurrentSession,
  archiveSession,
  cancelAgentForm,
  cancelInboxItem,
  clearAgentError,
  compactSession,
  createSession,
  deleteSession,
  ensureAgent,
  forkSession,
  listSkills,
  loadMoreSessions,
  refreshCatalogs,
  refreshSessions,
  renameSession,
  replyAgentForm,
  respondPermission,
  revertClear,
  revertCommit,
  revertStage,
  runCommandOnSession,
  runShellCommand,
  searchAgentFiles,
  searchSessions,
  selectSession,
  sendPrompt,
  setSelectedAgent,
  setSelectedModel,
  startAgent,
  stopAgent,
} from '../lib/agent/controller';
import {
  agentApi,
  type AgentForm,
  type AgentFormField,
  type OpenCodeModel,
  type OpenCodeSkill,
} from '../lib/agent/api';
import {
  getPermissionFiles,
  getPermissionTargetPaths,
  languageForPath,
  parsePatchToSides,
  permissionSessionId,
} from '../lib/agent/permissions';
import { mergeMessagesWithStreaming } from '../lib/agent/streaming';
import { getTextDirection, textLang } from '../lib/agent/text-direction';
import { showConfirmPrompt, showLocalInputBox } from '../stores/windowPrompt';
import { toastStore } from '../lib/error-handler';
import AgentMarkdown from './AgentMarkdown';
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

function messageCopyText(message: AgentMessage): string {
  const content = message.content;
  if (Array.isArray(content)) {
    const textParts = content
      .filter(
        (part): part is AgentMessagePart =>
          Boolean(part) && typeof part === 'object' && (part as AgentMessagePart).type === 'text'
      )
      .map((part) => part.text ?? '')
      .filter(Boolean);
    if (textParts.length > 0) return textParts.join('\n\n');
  }
  return extractText(content) || extractText(message.text) || '';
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


function toolContentText(part: AgentMessagePart): string {
  const state = part.state;
  if (!state) return '';
  const content = state.content;
  if (Array.isArray(content)) {
    const text = content
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object') {
          const record = item as Record<string, unknown>;
          if (typeof record.text === 'string') return record.text;
          if (typeof record.content === 'string') return record.content;
          if (record.type === 'text' && typeof record.text === 'string') return record.text;
        }
        try {
          return JSON.stringify(item);
        } catch {
          return '';
        }
      })
      .filter(Boolean)
      .join('\n');
    if (text) return text;
  }
  if (content && typeof content === 'object' && typeof (content as { text?: unknown }).text === 'string') {
    return String((content as { text: string }).text);
  }
  const output = renderToolOutput(state.output);
  if (output) return output;
  return renderToolOutput(state.error);
}

function relativeTime(timestamp?: number): string {
  if (!timestamp) return '';
  const diff = Date.now() - timestamp;
  if (diff < 60_000) return 'now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h`;
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)}d`;
  return new Date(timestamp).toLocaleDateString();
}

function pathToFileUri(path: string): string {
  const normalized = path.replace(/\\/g, '/');
  const encoded = normalized
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
  return normalized.startsWith('/') ? `file://${encoded}` : `file:///${encoded}`;
}

function fileNameFromPath(path: string): string {
  const normalized = path.replace(/\\/g, '/');
  const parts = normalized.split('/');
  return parts[parts.length - 1] || normalized;
}

function extractSearchPath(item: unknown): string {
  if (typeof item === 'string') return item;
  const record = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
  const path = record.path ?? record.file ?? record.uri ?? record.absolute ?? record.relative;
  return typeof path === 'string' ? path : '';
}

function isSessionBusy(session: AgentSession): boolean {
  const busy = session.time?.busy ?? 0;
  const idle = session.time?.idle ?? 0;
  return busy > idle;
}

function messageLabel(type: string): string {
  switch (type) {
    case 'system':
      return 'System';
    case 'synthetic':
      return 'Context';
    case 'skill':
      return 'Skill';
    case 'compaction':
      return 'Compaction';
    case 'agent-switched':
      return 'Agent switched';
    case 'model-switched':
      return 'Model switched';
    case 'location-switched':
      return 'Location switched';
    default:
      return type;
  }
}

function FormModal({
  form,
  onClose,
}: {
  form: AgentForm;
  onClose: () => void;
}) {
  const fields = form.fields ?? [];
  const visibleFields = fields.filter((field) => !field.hidden);
  const initialValues = useMemo(() => {
    const values: Record<string, unknown> = {};
    for (const field of fields) {
      if (field.default !== undefined) {
        values[field.key] = field.default;
      } else if (field.type === 'boolean') {
        values[field.key] = false;
      } else if (field.type === 'multiselect') {
        values[field.key] = [];
      } else {
        values[field.key] = '';
      }
    }
    return values;
  }, [fields]);
  const [values, setValues] = useState<Record<string, unknown>>(initialValues);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setValues(initialValues);
  }, [initialValues]);

  function setValue(key: string, value: unknown) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  function optionsFor(field: AgentFormField): Array<{ value: string; label: string }> {
    return (field.options ?? []).map((option, index) => {
      const record = option as Record<string, unknown>;
      const value =
        typeof record.value === 'string'
          ? record.value
          : typeof record.id === 'string'
            ? record.id
            : String(index);
      const label =
        typeof record.label === 'string'
          ? record.label
          : typeof record.title === 'string'
            ? record.title
            : value;
      return { value, label };
    });
  }

  async function submit() {
    setError(null);
    const answer: Record<string, unknown> = {};
    for (const field of visibleFields) {
      const raw = values[field.key];
      if (field.required) {
        const missing =
          raw === undefined ||
          raw === '' ||
          (Array.isArray(raw) && raw.length === 0);
        if (missing) {
          setError(`${field.title ?? field.key} is required`);
          return;
        }
      }
      if (field.type === 'number' || field.type === 'integer') {
        if (raw === '' || raw === undefined || raw === null) continue;
        const parsed = Number(raw);
        answer[field.key] = field.type === 'integer' ? Math.trunc(parsed) : parsed;
      } else if (field.type === 'boolean') {
        answer[field.key] = Boolean(raw);
      } else if (field.type === 'multiselect') {
        answer[field.key] = Array.isArray(raw) ? raw : [];
      } else {
        answer[field.key] = typeof raw === 'string' ? raw : String(raw ?? '');
      }
    }
    setBusy(true);
    await replyAgentForm(form, answer);
    setBusy(false);
    onClose();
  }

  async function cancel() {
    setBusy(true);
    await cancelAgentForm(form, 'Cancelled by user');
    setBusy(false);
    onClose();
  }

  return (
    <div className="agent-form-overlay">
      <div className="agent-form-modal" role="dialog" aria-modal="true" aria-label={form.title ?? 'Form'}>
        <div className="agent-form-header">
          <h3>{form.title ?? 'OpenCode needs input'}</h3>
        </div>
        <div className="agent-form-body">
          {error && (
            <div className="agent-error-banner">
              <IconAlertTriangle size={14} />
              <span>{error}</span>
            </div>
          )}
          {visibleFields.length === 0 && (
            <p className="agent-muted">This form has no fields.</p>
          )}
          {visibleFields.map((field) => {
            const value = values[field.key];
            const options = optionsFor(field);
            return (
              <div className="agent-form-field" key={field.key}>
                <label>
                  <span className="agent-form-label">
                    {field.title ?? field.key}
                    {field.required ? ' *' : ''}
                  </span>
                  {field.description && (
                    <span className="agent-form-description">{field.description}</span>
                  )}
                  {field.type === 'boolean' ? (
                    <label className="agent-checkbox-label">
                      <input
                        type="checkbox"
                        checked={Boolean(value)}
                        onChange={(event) => setValue(field.key, event.target.checked)}
                      />
                      <span>{field.title ?? field.key}</span>
                    </label>
                  ) : field.type === 'multiselect' ? (
                    <div className="agent-form-options">
                      {options.map((option) => {
                        const selected = Array.isArray(value) ? (value as string[]) : [];
                        return (
                          <label className="agent-checkbox-label" key={option.value}>
                            <input
                              type="checkbox"
                              checked={selected.includes(option.value)}
                              onChange={(event) =>
                                setValue(
                                  field.key,
                                  event.target.checked
                                    ? [...selected, option.value]
                                    : selected.filter((item) => item !== option.value)
                                )
                              }
                            />
                            <span>{option.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  ) : field.type === 'external' ? (
                    <div className="agent-form-external">
                      {field.url && (
                        <a href={field.url} target="_blank" rel="noreferrer">
                          {field.url}
                        </a>
                      )}
                      <input
                        type="text"
                        value={typeof value === 'string' ? value : ''}
                        placeholder={field.placeholder}
                        onChange={(event) => setValue(field.key, event.target.value)}
                      />
                    </div>
                  ) : options.length > 0 ? (
                    <select
                      value={typeof value === 'string' ? value : ''}
                      onChange={(event) => setValue(field.key, event.target.value)}
                    >
                      <option value="">Select…</option>
                      {options.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={field.type === 'number' || field.type === 'integer' ? 'number' : 'text'}
                      value={typeof value === 'string' || typeof value === 'number' ? String(value) : ''}
                      placeholder={field.placeholder}
                      onChange={(event) => setValue(field.key, event.target.value)}
                    />
                  )}
                </label>
              </div>
            );
          })}
        </div>
        <div className="agent-form-footer">
          <button className="agent-btn secondary" disabled={busy} onClick={() => void cancel()}>
            Cancel
          </button>
          <button className="agent-btn primary" disabled={busy} onClick={() => void submit()}>
            Submit
          </button>
        </div>
      </div>
    </div>
  );
}

function MessageView({
  message,
  onFork,
  onRevert,
  onCopy,
  actionsOpen,
  onToggleActions,
}: {
  message: AgentMessage;
  onFork?: (message: AgentMessage) => void;
  onRevert?: (message: AgentMessage) => void;
  onCopy?: (message: AgentMessage) => void;
  actionsOpen?: boolean;
  onToggleActions?: (message: AgentMessage) => void;
}) {
  const type = message.type ?? message.role ?? 'assistant';
  const role = messageRole(message);
  const content = message.content;

  if (type === 'user' || role === 'user') {
    const text = extractText(content) || extractText(message.text);
    const direction = getTextDirection(text);
    const files = Array.isArray(message.files) ? (message.files as unknown[]) : [];
    const agents = Array.isArray(message.agents) ? (message.agents as unknown[]) : [];
    const skills = Array.isArray(message.skills) ? (message.skills as unknown[]) : [];
    return (
      <div className={`agent-message user${actionsOpen ? ' actions-open' : ''}`}>
        <div className="agent-message-role">
          You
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
                const record = file && typeof file === 'object' ? (file as Record<string, unknown>) : {};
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
                const record = agent && typeof agent === 'object' ? (agent as Record<string, unknown>) : {};
                return (
                  <span className="agent-attachment-chip" key={`agent-${index}`}>
                    <IconRobot size={12} /> {String(record.name ?? 'agent')}
                  </span>
                );
              })}
              {skills.map((skill, index) => {
                const record = skill && typeof skill === 'object' ? (skill as Record<string, unknown>) : {};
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
      (message.model && typeof message.model === 'object'
        ? JSON.stringify(message.model)
        : '') ||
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
      : [];
  const textParts = parts
    .filter((part) => part.type === 'text')
    .map((part) => part.text ?? '')
    .filter(Boolean);
  const assistantText = (textParts.length > 0
    ? textParts
    : parts
        .filter((part) => part.type === 'reasoning')
        .map((part) => part.text ?? '')
        .filter(Boolean)
  ).join('\n');
  const direction = getTextDirection(assistantText);
  const modelLabel = message.model
    ? `${message.model.providerID ?? ''}/${message.model.id ?? ''}`.replace(/^\/|\/$/g, '')
    : '';
  const tokenTotal =
    (typeof message.tokens === 'object' && message.tokens
      ? Number((message.tokens as { input?: number }).input ?? 0) +
        Number((message.tokens as { output?: number }).output ?? 0)
      : 0) || 0;

  return (
    <div className="agent-message assistant">
      <div className="agent-message-role">
        Assistant{message.agent ? ` · ${message.agent}` : ''}
        {modelLabel ? ` · ${modelLabel}` : ''}
      </div>
      <div className="agent-message-body" dir={direction} lang={textLang(assistantText)}>
        {parts.length === 0 && <span className="agent-muted">Working…</span>}
        {parts.map((part, index) => {
          if (part.type === 'text') {
            return (
              <div key={part.id ?? index} className="agent-part-text">
                <AgentMarkdown text={part.text ?? ''} />
              </div>
            );
          }
          if (part.type === 'reasoning') {
            const reasoningText = part.text ?? '';
            const reasoningDirection = getTextDirection(reasoningText);
            return (
              <details key={part.id ?? index} className="agent-part-reasoning">
                <summary>
                  <IconChevronRight size={13} /> Thinking
                </summary>
                <div
                  className="agent-reasoning-text"
                  dir={reasoningDirection}
                  lang={textLang(reasoningText)}
                >
                  {reasoningText}
                </div>
              </details>
            );
          }
          if (part.type === 'tool') {
            const status = toolStatus(part);
            const summary = toolSummary(part);
            const output = toolContentText(part);
            const errorText = renderToolOutput(part.state?.error);
            const input = part.state?.input;
            const inputText = input ? renderToolOutput(input) : '';
            return (
              <details
                key={part.id ?? index}
                className={`agent-tool-card status-${status}`}
                dir="ltr"
              >
                <summary className="agent-tool-header">
                  <IconChevronRight className="agent-disclosure-chevron" size={12} />
                  <IconTool size={14} />
                  <span className="agent-tool-name">{part.name ?? 'tool'}</span>
                  <span className="agent-tool-status">{status}</span>
                </summary>
                <div className="agent-tool-body">
                  {summary && <pre className="agent-tool-summary">{summary}</pre>}
                  {inputText && inputText !== summary && (
                    <details className="agent-tool-output">
                      <summary>
                        <IconChevronDown size={12} /> Input
                      </summary>
                      <pre>{inputText}</pre>
                    </details>
                  )}
                  {errorText && (
                    <pre className="agent-tool-error">{errorText}</pre>
                  )}
                  {output && output !== errorText && (
                    <details className="agent-tool-output">
                      <summary>
                        <IconChevronDown size={12} /> Output
                      </summary>
                      <pre>{output}</pre>
                    </details>
                  )}
                </div>
              </details>
            );
          }
          return null;
        })}
      </div>
      {(typeof message.cost === 'number' && message.cost > 0) || tokenTotal > 0 ? (
        <div className="agent-message-usage">
          {tokenTotal > 0 ? `${tokenTotal} tokens` : ''}
          {typeof message.cost === 'number' && message.cost > 0
            ? ` · $${message.cost.toFixed(4)}`
            : ''}
        </div>
      ) : null}
      {(onFork || onRevert || onCopy) && (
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
  );
}

const BUILTIN_COMMANDS = [
  { name: 'new', label: 'New session', description: 'Start a new agent session' },
  { name: 'compact', label: 'Compact session', description: 'Compact the current session context' },
  { name: 'fork', label: 'Fork session', description: 'Create a copy of the current session' },
  { name: 'abort', label: 'Stop run', description: 'Stop the current agent run' },
  { name: 'center', label: 'OpenCode Center', description: 'Open settings and management center' },
] as const;

export default function AgentView() {
  const status = useStoreSelector(agentStore, (s) => s.status);
  const detection = useStoreSelector(agentStore, (s) => s.detection);
  const sessions = useStoreSelector(agentStore, (s) => s.sessions);
  const activeSessionId = useStoreSelector(agentStore, (s) => s.activeSessionId);
  const messages = useStoreSelector(agentStore, (s) => s.messages);
  const permissions = useStoreSelector(agentStore, (s) => s.permissions);
  const forms = useStoreSelector(agentStore, (s) => s.forms);
  const inbox = useStoreSelector(agentStore, (s) => s.inbox);
  const agents = useStoreSelector(agentStore, (s) => s.agents);
  const commands = useStoreSelector(agentStore, (s) => s.commands);
  const models = useStoreSelector(agentStore, (s) => s.models);
  const defaultModel = useStoreSelector(agentStore, (s) => s.defaultModel);
  const streaming = useStoreSelector(agentStore, (s) => s.streaming);
  const streamingProjection = useStoreSelector(agentStore, (s) => s.streamingProjection);
  const loadingSessions = useStoreSelector(agentStore, (s) => s.loadingSessions);
  const loadingMessages = useStoreSelector(agentStore, (s) => s.loadingMessages);
  const starting = useStoreSelector(agentStore, (s) => s.starting);
  const error = useStoreSelector(agentStore, (s) => s.error);
  const selectedAgent = useStoreSelector(agentStore, (s) => s.selectedAgent);
  const hasMoreSessions = useStoreSelector(agentStore, (s) => s.hasMoreSessions);
  const resyncing = useStoreSelector(agentStore, (s) => s.resyncing);
  const rootPath = useStoreSelector(workspaceStore, (s) => s.rootPath);
  const binaryPath = useStoreSelector(settingsStore, (s) => s.agent?.binaryPath ?? '');

  const [composer, setComposer] = useState('');
  const [sending, setSending] = useState(false);
  const [sessionMenuOpen, setSessionMenuOpen] = useState(false);
  const [sessionSearch, setSessionSearch] = useState('');
  const [searchResults, setSearchResults] = useState<AgentSession[] | null>(null);
  const [agentMenuOpen, setAgentMenuOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [modelSearch, setModelSearch] = useState('');
  const [commandMenuOpen, setCommandMenuOpen] = useState(false);
  const [commandSearch, setCommandSearch] = useState('');
  const [pendingCommand, setPendingCommand] = useState<string | null>(null);
  const [commandArgs, setCommandArgs] = useState('');
  const [attachmentMenuOpen, setAttachmentMenuOpen] = useState(false);
  const [attachFiles, setAttachFiles] = useState<Array<{ uri: string; name: string }>>([]);
  const [attachAgents, setAttachAgents] = useState<string[]>([]);
  const [attachSkills, setAttachSkills] = useState<OpenCodeSkill[]>([]);
  const [skills, setSkills] = useState<OpenCodeSkill[]>([]);
  const [fileQuery, setFileQuery] = useState('');
  const [fileResults, setFileResults] = useState<string[]>([]);
  const [shellMode, setShellMode] = useState(false);
  const [shellResult, setShellResult] = useState<{
    command: string;
    status?: string;
    output?: string;
    id?: string;
  } | null>(null);
  const [activeForm, setActiveForm] = useState<AgentForm | null>(null);
  const [sessionBusyId, setSessionBusyId] = useState<string | null>(null);
  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);

  const activeSession = useMemo(
    () => sessions.find((session) => session.id === activeSessionId),
    [sessions, activeSessionId]
  );

  useEffect(() => {
    setSelectedMessageId(null);
  }, [activeSessionId]);

  useEffect(() => {
    if (!fullscreen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setFullscreen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [fullscreen]);
  const displayMessages = useMemo(
    () => mergeMessagesWithStreaming(messages, streamingProjection),
    [messages, streamingProjection]
  );
  const messageKey = useCallback((message: AgentMessage) => message.id, []);
  const activeForms = useMemo(
    () =>
      forms.filter(
        (form) => !form.sessionID || !activeSessionId || form.sessionID === activeSessionId
      ),
    [forms, activeSessionId]
  );
  const visibleSessions = sessionSearch.trim() && searchResults ? searchResults : sessions;
  const activeModel = activeSession?.model;
  const modelOptions = useMemo(() => {
    if (
      defaultModel &&
      !models.some(
        (model) =>
          model.providerID === defaultModel.providerID &&
          (model.modelID ?? model.id) === (defaultModel.modelID ?? defaultModel.id)
      )
    ) {
      return [defaultModel, ...models];
    }
    return models;
  }, [models, defaultModel]);
  const currentModel = modelOptions.find(
    (model) =>
      model.providerID === activeModel?.providerID &&
      (model.modelID === activeModel?.id || model.id === activeModel?.id)
  );
  const filteredModelOptions = useMemo(() => {
    const query = modelSearch.trim().toLowerCase();
    if (!query) return modelOptions;
    return modelOptions.filter((model) => {
      const providerId =
        model.providerID ?? (model.id.includes('/') ? model.id.split('/')[0] : '');
      const label = `${model.name ?? ''} ${model.modelID ?? model.id} ${model.id} ${providerId}`;
      return label.toLowerCase().includes(query);
    });
  }, [modelOptions, modelSearch]);

  useEffect(() => {
    void ensureAgent();
  }, [rootPath, binaryPath]);

  useEffect(() => {
    if (status.state !== 'ready') return;
    let cancelled = false;
    void listSkills().then((items) => {
      if (!cancelled) setSkills(items);
    });
    return () => {
      cancelled = true;
    };
  }, [status.state]);

  useEffect(() => {
    if (!activeForm && activeForms.length > 0) {
      setActiveForm(activeForms[0]);
    }
  }, [activeForms, activeForm]);

  useEffect(() => {
    if (activeForm && !forms.some((form) => form.id === activeForm.id)) {
      setActiveForm(null);
    }
  }, [forms, activeForm]);

  useEffect(() => {
    if (!sessionMenuOpen || !sessionSearch.trim()) {
      setSearchResults(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void searchSessions(sessionSearch.trim()).then(setSearchResults);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [sessionMenuOpen, sessionSearch]);

  useEffect(() => {
    if (!attachmentMenuOpen || !fileQuery.trim()) {
      setFileResults([]);
      return;
    }
    const timer = window.setTimeout(() => {
      void searchAgentFiles(fileQuery.trim(), 'file').then((items) =>
        setFileResults(
          items
            .map(extractSearchPath)
            .filter(Boolean)
            .slice(0, 30)
        )
      );
    }, 200);
    return () => window.clearTimeout(timer);
  }, [attachmentMenuOpen, fileQuery]);

  async function handleSend() {
    const text = composer;
    if (!text.trim() || sending) return;
    if (shellMode) {
      setSending(true);
      const result = await runShellCommand(text);
      setSending(false);
      if (result) {
        const shellId = typeof result.id === 'string' ? result.id : undefined;
        setShellResult({
          command: text,
          status: typeof result.status === 'string' ? result.status : undefined,
          id: shellId,
        });
        if (shellId) {
          const outputResponse = await agentApi.getShellOutput(shellId);
          setShellResult({
            command: text,
            status: typeof result.status === 'string' ? result.status : undefined,
            id: shellId,
            output: outputResponse?.data?.output ?? '',
          });
        }
        setComposer('');
      }
      return;
    }
    setSending(true);
    const extra = {
      files: attachFiles.map((file) => ({ uri: file.uri, name: file.name })),
      agents: attachAgents.map((name) => ({ name })),
      skills: attachSkills.map((skill) => ({
        id: skill.id ?? skill.name,
        name: skill.name,
      })),
    };
    const hasExtra =
      attachFiles.length > 0 || attachAgents.length > 0 || attachSkills.length > 0;
    const ok = await sendPrompt(text, hasExtra ? extra : undefined);
    if (ok) {
      setComposer('');
      setAttachFiles([]);
      setAttachAgents([]);
      setAttachSkills([]);
    }
    setSending(false);
  }

  async function handleNewSession() {
    setSessionBusyId('new');
    await createSession(selectedAgent, activeModel ? { model: activeModel } : {});
    setSessionBusyId(null);
    setSessionMenuOpen(false);
  }

  function handleToggleMessageActions(message: AgentMessage) {
    setSelectedMessageId((current) => (current === message.id ? null : message.id));
  }

  function handleCopyMessage(message: AgentMessage) {
    const text = messageCopyText(message);
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(text).then(() => {
        toastStore.show({
          type: 'success',
          message: 'Copied to clipboard',
          duration: 1500,
        });
      });
    }
    setSelectedMessageId(null);
  }

  async function handleMessageFork(message: AgentMessage) {
    setSelectedMessageId(null);
    if (!activeSessionId) return;
    await forkSession(activeSessionId, message.id);
  }

  async function handleMessageRevert(message: AgentMessage) {
    setSelectedMessageId(null);
    await revertStage(message.id);
  }

  async function handleSelectModel(model: OpenCodeModel) {
    const providerId =
      model.providerID ?? (model.id.includes('/') ? model.id.split('/')[0] : '');
    const modelId = model.modelID ?? model.id;
    if (!providerId || !modelId) return;
    const ref = { providerID: providerId, id: modelId };
    setModelMenuOpen(false);
    setModelSearch('');
    if (activeSessionId) {
      await setSelectedModel(ref);
    } else {
      await createSession(selectedAgent, { model: ref });
    }
  }

  function handleComposerKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void handleSend();
    }
  }

  async function handleRename(session: AgentSession) {
    const title = await showLocalInputBox('Rename session', {
      value: session.title ?? '',
      placeholder: 'Session title',
    });
    if (title?.trim()) {
      await renameSession(session.id, title.trim());
      setSessionMenuOpen(false);
    }
  }

  async function handleDelete(session: AgentSession) {
    const confirmed = await showConfirmPrompt(
      `Delete session "${session.title ?? session.id}" and its child sessions?`,
      { level: 'warning', confirmLabel: 'Delete', cancelLabel: 'Cancel' }
    );
    if (!confirmed) return;
    await deleteSession(session.id);
    setSessionMenuOpen(false);
    toastStore.show({ type: 'success', message: 'Session deleted', duration: 2000 });
  }

  async function handleArchive(session: AgentSession) {
    await archiveSession(session.id, true);
    setSessionMenuOpen(false);
  }

  async function attachFromDialog() {
    try {
      const selected = await openFileDialog({
        multiple: true,
        title: 'Attach files to prompt',
      });
      const paths =
        typeof selected === 'string'
          ? [selected]
          : Array.isArray(selected)
            ? selected.filter((item): item is string => typeof item === 'string')
            : [];
      const next = paths.map((path) => ({
        uri: path.startsWith('file://') ? path : pathToFileUri(path),
        name: fileNameFromPath(path),
      }));
      setAttachFiles((current) => [
        ...current,
        ...next.filter((item) => !current.some((existing) => existing.uri === item.uri)),
      ]);
      setAttachmentMenuOpen(false);
    } catch (attachError) {
      toastStore.show({
        type: 'error',
        message: `Failed to attach file: ${
          attachError instanceof Error ? attachError.message : String(attachError)
        }`,
        duration: 3500,
      });
    }
  }

  function attachSearchPath(path: string) {
    const absolute =
      path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path)
        ? path
        : rootPath
          ? `${rootPath.replace(/[\\/]+$/, '')}/${path.replace(/^[\\/]+/, '')}`
          : path;
    const name = fileNameFromPath(path);
    const uri = pathToFileUri(absolute);
    setAttachFiles((current) =>
      current.some((item) => item.uri === uri) ? current : [...current, { uri, name }]
    );
    setFileQuery('');
    setFileResults([]);
  }

  async function handleCustomCommand(name: string) {
    const args = commandArgs;
    setPendingCommand(null);
    setCommandArgs('');
    setCommandMenuOpen(false);
    setSending(true);
    let sessionId = activeSessionId;
    if (!sessionId) {
      const created = await createSession(selectedAgent);
      sessionId = created?.id ?? null;
    }
    if (!sessionId) {
      setSending(false);
      return;
    }
    await runCommandOnSession(sessionId, name, args);
    setSending(false);
  }

  async function executeBuiltin(name: (typeof BUILTIN_COMMANDS)[number]['name']) {
    setCommandMenuOpen(false);
    if (name === 'new') return handleNewSession();
    if (name === 'compact') return compactSession();
    if (name === 'fork') return void (await forkSession());
    if (name === 'abort') return abortCurrentSession();
    dispatchWindowDetailEvent(WindowEventName.openOpenCodeCenter, { tab: 'overview' });
  }

  const isReady = status.state === 'ready';
  const hasWorkspace = Boolean(rootPath);
  const sessionPermissions = permissions.filter((permission) => {
    const id = permissionSessionId(permission);
    return !id || !activeSessionId || id === activeSessionId;
  });
  const query = commandSearch.trim().toLowerCase();
  const matchingCommands = commands.filter((command) => {
    if (!query) return true;
    return (
      command.name.toLowerCase().includes(query) ||
      (command.description ?? '').toLowerCase().includes(query)
    );
  });
  const matchingBuiltins = BUILTIN_COMMANDS.filter((command) => {
    if (!query) return true;
    return (
      command.name.includes(query) ||
      command.label.toLowerCase().includes(query) ||
      command.description.toLowerCase().includes(query)
    );
  });
  const hasRevert = Boolean(
    activeSession && (activeSession as { revert?: unknown }).revert
  );

  return (
    <div className={`agent-view${fullscreen ? ' agent-view-fullscreen' : ''}`}>
      <div className="agent-header">
        <div className="agent-title">
          <IconRobot size={17} />
          <span>AGENT</span>
          <span className={`agent-status-dot state-${status.state}`} title={statusLabel(status.state)} />
          {resyncing && <span className="agent-resync-label">syncing</span>}
        </div>
        <div className="agent-header-actions">
          <button
            className="agent-icon-btn"
            title="OpenCode Center"
            aria-label="OpenCode Center"
            onClick={() =>
              dispatchWindowDetailEvent(WindowEventName.openOpenCodeCenter, { tab: 'overview' })
            }
          >
            <IconSettings size={15} />
          </button>
          <button
            className="agent-icon-btn"
            title={fullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen agent'}
            aria-label={fullscreen ? 'Exit fullscreen agent' : 'Fullscreen agent'}
            aria-pressed={fullscreen}
            onClick={() => setFullscreen((value) => !value)}
          >
            {fullscreen ? <IconMinimize size={15} /> : <IconMaximize size={15} />}
          </button>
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
                  use OpenCode Center → Integrations/Models, or run <code>opencode auth login</code>,
                  then start the server.
                </p>
                <button
                  className="agent-link-btn"
                  type="button"
                  onClick={() =>
                    dispatchWindowDetailEvent(WindowEventName.openOpenCodeCenter, {
                      tab: 'integrations',
                    })
                  }
                >
                  Open Integrations
                </button>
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
            <div className="agent-picker agent-session-picker">
              <button
                className="agent-picker-btn"
                onClick={() => {
                  setSessionMenuOpen((open) => !open);
                  setAgentMenuOpen(false);
                  setModelMenuOpen(false);
                }}
                aria-expanded={sessionMenuOpen}
              >
                <span className="agent-picker-value">
                  {activeSession?.title || activeSessionId || 'No session'}
                </span>
                <IconChevronDown size={13} />
              </button>
              {sessionMenuOpen && (
                <div className="agent-popover agent-session-popover">
                  <div className="agent-popover-row">
                    <input
                      className="agent-popover-input"
                      autoFocus
                      value={sessionSearch}
                      onChange={(event) => setSessionSearch(event.target.value)}
                      placeholder="Search sessions…"
                    />
                    <button
                      className="agent-icon-btn"
                      title="New session"
                      onClick={() => void handleNewSession()}
                      disabled={sessionBusyId === 'new'}
                    >
                      <IconPlus size={15} />
                    </button>
                  </div>
                  <div className="agent-session-list">
                    {visibleSessions.length === 0 && (
                      <div className="agent-popover-empty">
                        {loadingSessions ? 'Loading sessions…' : 'No sessions found'}
                      </div>
                    )}
                    {visibleSessions.map((session) => {
                      const busy = isSessionBusy(session);
                      return (
                        <div
                          className={`agent-session-row${
                            session.id === activeSessionId ? ' active' : ''
                          }`}
                          key={session.id}
                        >
                          <button
                            className="agent-session-main"
                            onClick={() => {
                              void selectSession(session.id);
                              setSessionMenuOpen(false);
                              setSessionSearch('');
                            }}
                          >
                            <span className="agent-session-title">
                              {session.title || session.id}
                            </span>
                            <span className="agent-session-sub">
                              {session.agent ?? 'agent'}
                              {session.time?.updated ? ` · ${relativeTime(session.time.updated)}` : ''}
                              {busy ? ' · running' : ''}
                            </span>
                          </button>
                          <div className="agent-session-actions">
                            <button
                              className="agent-mini-btn"
                              title="Rename session"
                              onClick={() => void handleRename(session)}
                            >
                              <IconCommand size={12} />
                            </button>
                            <button
                              className="agent-mini-btn"
                              title="Archive session"
                              onClick={() => void handleArchive(session)}
                            >
                              <IconArchive size={12} />
                            </button>
                            <button
                              className="agent-mini-btn danger"
                              title="Delete session"
                              onClick={() => void handleDelete(session)}
                            >
                              <IconTrash size={12} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {hasMoreSessions && !sessionSearch.trim() && (
                    <button
                      className="agent-popover-footer-btn"
                      onClick={() => void loadMoreSessions()}
                      disabled={loadingSessions}
                    >
                      Load more sessions
                    </button>
                  )}
                </div>
              )}
            </div>
            <button
              className="agent-icon-btn"
              title="New session"
              onClick={() => void handleNewSession()}
            >
              <IconPlus size={15} />
            </button>
          </div>

          <div className="agent-subtoolbar">
            <div className="agent-picker agent-agent-picker">
              <button
                className="agent-picker-btn compact"
                onClick={() => {
                  setAgentMenuOpen((open) => !open);
                  setSessionMenuOpen(false);
                  setModelMenuOpen(false);
                }}
                aria-expanded={agentMenuOpen}
                title="Agent for this session"
              >
                <span className="agent-picker-value">{selectedAgent}</span>
                <IconChevronDown size={12} />
              </button>
              {agentMenuOpen && (
                <div className="agent-popover agent-small-popover">
                  {(agents.length > 0
                    ? agents.filter((agent) => !agent.hidden)
                    : [{ id: 'build', name: 'Build' }, { id: 'plan', name: 'Plan' }]
                  ).map((agent) => (
                    <button
                      key={agent.id}
                      className={`agent-menu-item${agent.id === selectedAgent ? ' active' : ''}`}
                      onClick={() => {
                        void setSelectedAgent(agent.id);
                        setAgentMenuOpen(false);
                      }}
                    >
                      <span>{agent.name ?? agent.id}</span>
                      {agent.mode && <small>{agent.mode}</small>}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="agent-picker agent-model-picker">
              <button
                className="agent-picker-btn compact"
                onClick={() => {
                  setModelMenuOpen((open) => !open);
                  setSessionMenuOpen(false);
                  setAgentMenuOpen(false);
                  setModelSearch('');
                  void refreshCatalogs();
                }}
                aria-expanded={modelMenuOpen}
                title="Model for this session"
              >
                <span className="agent-picker-value">
                  {currentModel?.name ?? (activeModel ? activeModel.id : defaultModel?.name ?? 'Model')}
                </span>
                <IconChevronDown size={12} />
              </button>
              {modelMenuOpen && (
                <div className="agent-popover agent-small-popover agent-model-popover">
                  <input
                    className="agent-popover-input"
                    autoFocus
                    value={modelSearch}
                    onChange={(event) => setModelSearch(event.target.value)}
                    placeholder="Search models or providers…"
                    aria-label="Search models"
                  />
                  {filteredModelOptions.length === 0 && (
                    <div className="agent-popover-empty">
                      {modelSearch.trim()
                        ? 'No matching models'
                        : 'No models loaded yet. Models appear once OpenCode finishes loading providers.'}
                    </div>
                  )}
                  {filteredModelOptions.map((model) => {
                    const providerId =
                      model.providerID ??
                      (model.id.includes('/') ? model.id.split('/')[0] : '');
                    const modelId = model.modelID ?? model.id;
                    const selected =
                      activeModel?.providerID === providerId && activeModel?.id === modelId;
                    return (
                      <button
                        key={`${providerId}:${modelId}`}
                        className={`agent-menu-item${selected ? ' active' : ''}`}
                        onClick={() => void handleSelectModel(model)}
                      >
                        <span>{model.name ?? modelId}</span>
                        <small>{providerId}</small>
                      </button>
                    );
                  })}
                  <button
                    className="agent-menu-item center-link"
                    onClick={() => {
                      setModelMenuOpen(false);
                      dispatchWindowDetailEvent(WindowEventName.openOpenCodeCenter, {
                        tab: 'models',
                      });
                    }}
                  >
                    <span>Manage models…</span>
                  </button>
                </div>
              )}
            </div>

            <div className="agent-subtoolbar-actions">
              <button className="agent-mini-btn" title="Compact session" onClick={() => void compactSession()}>
                Compact
              </button>
              <button
                className="agent-mini-btn"
                title="Fork session"
                onClick={() => void forkSession()}
              >
                <IconGitFork size={12} />
              </button>
              {hasRevert && (
                <>
                  <button className="agent-mini-btn" onClick={() => void revertCommit()}>
                    Commit revert
                  </button>
                  <button className="agent-mini-btn" onClick={() => void revertClear()}>
                    Clear
                  </button>
                </>
              )}
            </div>
          </div>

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
                const payload =
                  (item.payload && typeof item.payload === 'object'
                    ? item.payload
                    : item.item && typeof item.item === 'object'
                      ? item.item
                      : {}) as Record<string, unknown>;
                const text =
                  typeof payload.text === 'string'
                    ? payload.text
                    : typeof item.text === 'string'
                      ? item.text
                      : JSON.stringify(item);
                return (
                  <div className="agent-inbox-item" key={inboxId || index}>
                    <span>{text}</span>
                    {inboxId && (
                      <button
                        className="agent-mini-btn danger"
                        title="Cancel queued message"
                        onClick={() => void cancelInboxItem(inboxId)}
                      >
                        <IconX size={11} />
                      </button>
                    )}
                  </div>
                );
              })}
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
            renderItem={(message) => (
              <MessageView
                message={message}
                onFork={
                  activeSessionId
                    ? (target) =>
                        messageRole(target) === 'user'
                          ? void handleMessageFork(target)
                          : void forkSession(activeSessionId, target.id)
                    : undefined
                }
                onRevert={
                  activeSessionId
                    ? (target) =>
                        messageRole(target) === 'user'
                          ? void handleMessageRevert(target)
                          : void revertStage(target.id)
                    : undefined
                }
                onCopy={handleCopyMessage}
                actionsOpen={messageRole(message) === 'user' && selectedMessageId === message.id}
                onToggleActions={
                  messageRole(message) === 'user' ? handleToggleMessageActions : undefined
                }
              />
            )}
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

          {shellResult && (
            <div className="agent-shell-result">
              <div className="agent-shell-result-header">
                <span>
                  <IconTerminal size={12} /> {shellResult.command} · {shellResult.status ?? 'done'}
                </span>
                <div>
                  {shellResult.id && (
                    <button
                      className="agent-mini-btn"
                      onClick={async () => {
                        const response = await agentApi.getShellOutput(shellResult.id as string);
                        setShellResult((current) =>
                          current
                            ? { ...current, output: response?.data?.output ?? current.output }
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

          <div className="agent-composer">
            {commandMenuOpen && (
              <div className="agent-popover agent-composer-popover">
                <div className="agent-popover-row">
                  <input
                    className="agent-popover-input"
                    autoFocus
                    value={commandSearch}
                    onChange={(event) => setCommandSearch(event.target.value)}
                    placeholder="Search commands…"
                  />
                </div>
                <div className="agent-command-list">
                  {matchingBuiltins.length > 0 && (
                    <div className="agent-command-section">Actions</div>
                  )}
                  {matchingBuiltins.map((command) => (
                    <button
                      key={command.name}
                      className="agent-command-item"
                      onClick={() => void executeBuiltin(command.name)}
                    >
                      <span>
                        <strong>{command.label}</strong>
                        <small>{command.description}</small>
                      </span>
                    </button>
                  ))}
                  {matchingCommands.length > 0 && (
                    <div className="agent-command-section">OpenCode commands</div>
                  )}
                  {matchingCommands.map((command) => (
                    <button
                      key={command.name}
                      className="agent-command-item"
                      onClick={() => {
                        setPendingCommand(command.name);
                        setCommandArgs('');
                        setCommandMenuOpen(false);
                      }}
                    >
                      <span>
                        <strong>/{command.name}</strong>
                        {command.description && <small>{command.description}</small>}
                      </span>
                    </button>
                  ))}
                  {matchingBuiltins.length === 0 && matchingCommands.length === 0 && (
                    <div className="agent-popover-empty">No commands found</div>
                  )}
                </div>
              </div>
            )}

            {attachmentMenuOpen && (
              <div className="agent-popover agent-composer-popover">
                <div className="agent-attach-section">
                  <button className="agent-btn secondary" onClick={() => void attachFromDialog()}>
                    <IconPaperclip size={13} /> Attach files from disk
                  </button>
                </div>
                <div className="agent-attach-section">
                  <div className="agent-command-section">Mention a file</div>
                  <input
                    className="agent-popover-input"
                    value={fileQuery}
                    onChange={(event) => setFileQuery(event.target.value)}
                    placeholder="Search workspace files…"
                  />
                  {fileResults.length > 0 && (
                    <div className="agent-file-results">
                      {fileResults.map((path) => (
                        <button
                          key={path}
                          className="agent-command-item"
                          onClick={() => attachSearchPath(path)}
                        >
                          <span>
                            <strong>{fileNameFromPath(path)}</strong>
                            <small>{path}</small>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {skills.length > 0 && (
                  <div className="agent-attach-section">
                    <div className="agent-command-section">Skills</div>
                    <div className="agent-chip-wrap">
                      {skills.map((skill) => (
                        <button
                          key={skill.id ?? skill.name}
                          className="agent-chip-btn"
                          onClick={() =>
                            setAttachSkills((current) =>
                              current.some((item) => item.name === skill.name)
                                ? current
                                : [...current, skill]
                            )
                          }
                        >
                          {skill.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {agents.length > 0 && (
                  <div className="agent-attach-section">
                    <div className="agent-command-section">Mention agent</div>
                    <div className="agent-chip-wrap">
                      {agents
                        .filter((agent) => !agent.hidden)
                        .map((agent) => (
                          <button
                            key={agent.id}
                            className="agent-chip-btn"
                            onClick={() => {
                              setAttachAgents((current) =>
                                current.includes(agent.id) ? current : [...current, agent.id]
                              );
                              setComposer((current) =>
                                current.includes(`@${agent.id}`)
                                  ? current
                                  : `${current}${current && !current.endsWith(' ') ? ' ' : ''}@${agent.id} `
                              );
                            }}
                          >
                            @{agent.id}
                          </button>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {pendingCommand && (
              <div className="agent-pending-command">
                <span>/{pendingCommand}</span>
                <input
                  value={commandArgs}
                  onChange={(event) => setCommandArgs(event.target.value)}
                  placeholder="Command arguments"
                  autoFocus
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') void handleCustomCommand(pendingCommand);
                    if (event.key === 'Escape') setPendingCommand(null);
                  }}
                />
                <button
                  className="agent-mini-btn primary"
                  onClick={() => void handleCustomCommand(pendingCommand)}
                >
                  Run
                </button>
                <button className="agent-mini-btn" onClick={() => setPendingCommand(null)}>
                  <IconX size={11} />
                </button>
              </div>
            )}

            {(attachFiles.length > 0 || attachAgents.length > 0 || attachSkills.length > 0) && (
              <div className="agent-attachment-list composer">
                {attachFiles.map((file) => (
                  <span className="agent-attachment-chip" key={file.uri}>
                    <IconFile size={12} /> {file.name}
                    <button
                      onClick={() =>
                        setAttachFiles((current) => current.filter((item) => item.uri !== file.uri))
                      }
                    >
                      <IconX size={10} />
                    </button>
                  </span>
                ))}
                {attachAgents.map((name) => (
                  <span className="agent-attachment-chip" key={`agent-${name}`}>
                    <IconRobot size={12} /> @{name}
                    <button
                      onClick={() =>
                        setAttachAgents((current) => current.filter((item) => item !== name))
                      }
                    >
                      <IconX size={10} />
                    </button>
                  </span>
                ))}
                {attachSkills.map((skill) => (
                  <span className="agent-attachment-chip" key={`skill-${skill.name}`}>
                    {skill.name}
                    <button
                      onClick={() =>
                        setAttachSkills((current) =>
                          current.filter((item) => item.name !== skill.name)
                        )
                      }
                    >
                      <IconX size={10} />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="agent-composer-toolbar">
              <button
                className="agent-tool-btn"
                title="Commands"
                onClick={() => {
                  setCommandMenuOpen((open) => !open);
                  setAttachmentMenuOpen(false);
                }}
                disabled={shellMode}
              >
                <IconCommand size={13} /> /
              </button>
              <button
                className="agent-tool-btn"
                title="Attach files, mentions, skills"
                onClick={() => {
                  setAttachmentMenuOpen((open) => !open);
                  setCommandMenuOpen(false);
                }}
                disabled={shellMode}
              >
                <IconPaperclip size={13} />
              </button>
              <button
                className="agent-tool-btn"
                title="Search workspace files"
                onClick={() => {
                  setAttachmentMenuOpen((open) => !open);
                  setCommandMenuOpen(false);
                }}
                disabled={shellMode}
              >
                <IconAt size={13} />
              </button>
              <button
                className={`agent-tool-btn${shellMode ? ' active' : ''}`}
                title="Shell mode"
                onClick={() => {
                  setShellMode((active) => !active);
                  setCommandMenuOpen(false);
                  setAttachmentMenuOpen(false);
                }}
              >
                <IconTerminal size={13} /> Shell
              </button>
              <button
                className="agent-tool-btn"
                title="OpenCode Center"
                onClick={() =>
                  dispatchWindowDetailEvent(WindowEventName.openOpenCodeCenter, {
                    tab: 'commands',
                  })
                }
              >
                <IconSettings size={13} />
              </button>
            </div>

            <textarea
              value={composer}
              onChange={(event) => setComposer(event.target.value)}
              onKeyDown={handleComposerKeyDown}
              placeholder={
                shellMode
                  ? 'Run a shell command in the workspace…'
                  : 'Ask the agent to build, explain, or refactor…'
              }
              rows={3}
              disabled={sending}
              aria-label="Agent prompt"
              dir={shellMode ? 'ltr' : getTextDirection(composer)}
              lang={shellMode ? 'en' : textLang(composer)}
            />
            <div className="agent-composer-footer">
              <span className="agent-composer-hint">
                {shellMode
                  ? 'Enter to run · Shell mode'
                  : 'Enter to send · Shift+Enter for newline'}
              </span>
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
                  title={shellMode ? 'Run shell command' : 'Send prompt'}
                >
                  {shellMode ? <IconTerminal size={14} /> : <IconSend size={14} />}
                  {shellMode ? 'Run' : 'Send'}
                </button>
              )}
            </div>
          </div>
        </>
      )}

      {activeForm && (
        <FormModal
          key={activeForm.id}
          form={activeForm}
          onClose={() => setActiveForm(null)}
        />
      )}
    </div>
  );
}
