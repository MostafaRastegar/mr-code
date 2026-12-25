'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { resolveLanguageForFile } from '../lib/language-resolver';
import {
  IconAdjustmentsHorizontal,
  IconAlertTriangle,
  IconArchive,
  IconArrowUp,
  IconAt,
  IconBolt,
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconCommand,
  IconCopy,
  IconDots,
  IconFile,
  IconHistory,
  IconGitFork,
  IconListCheck,
  IconLoader2,
  IconMaximize,
  IconMinimize,
  IconPaperclip,
  IconPlayerPlay,
  IconPlayerStop,
  IconPlus,
  IconRefresh,
  IconRobot,
  IconSearch,
  IconSettings,
  IconStack2,
  IconTerminal,
  IconTool,
  IconTrash,
  IconUser,
  IconX,
} from '@tabler/icons-react';
import { invoke, open as openFileDialog } from '../lib/tauri';
import { listenHost, request } from '../vscode';
import { useStoreSelector, useStoreValue } from '../lib/hooks';
import { workspaceStore } from '../stores/workspace';
import { editorStore, isDocumentDirty } from '../stores/editor';
import { showDiff } from '../stores/diffViewer';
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
  generateSideQuestion,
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
  type AgentModelRef,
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
import {
  deriveChanges,
  deriveContextUsage,
  formatTokenCount,
  type AgentTabId,
  type ChangeItem,
} from './agent/projections';
import './AgentView.css';

const COMPOSER_HEIGHT_DEFAULT = 64;
const COMPOSER_HEIGHT_MIN = 48;
const COMPOSER_HEIGHT_MAX = 320;
const RESOLVED_CHANGES_STORAGE_KEY = 'forge-agent-resolved-changes';
const TAB_PROFILES_STORAGE_KEY = 'forge-agent-tab-profiles';
const DRAFT_SESSION_KEY = '__draft__';

interface AgentProfile {
  agent: string;
  model: AgentModelRef | null;
}

interface BtwEntry {
  id: string;
  question: string;
  answer?: string;
  error?: string;
  loading: boolean;
  createdAt: number;
}

function cloneModelRef(model: AgentModelRef | null | undefined): AgentModelRef | null {
  if (!model || typeof model.id !== 'string' || !model.id) return null;
  if (typeof model.providerID !== 'string' || !model.providerID) return null;
  return model.variant
    ? { id: model.id, providerID: model.providerID, variant: model.variant }
    : { id: model.id, providerID: model.providerID };
}

function sameModelRef(
  left: AgentModelRef | null | undefined,
  right: AgentModelRef | null | undefined
): boolean {
  if (!left && !right) return true;
  if (!left || !right) return false;
  return (
    left.providerID === right.providerID &&
    left.id === right.id &&
    (left.variant ?? '') === (right.variant ?? '')
  );
}

function modelRefFromOpenCodeModel(model: OpenCodeModel | null | undefined): AgentModelRef | null {
  if (!model) return null;
  const providerID =
    model.providerID ?? (model.id.includes('/') ? model.id.split('/')[0] : '');
  const id = model.modelID ?? model.id;
  return cloneModelRef({ id, providerID });
}

function normalizeStoredModel(value: unknown): AgentModelRef | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  return cloneModelRef({
    id: typeof record.id === 'string' ? record.id : '',
    providerID: typeof record.providerID === 'string' ? record.providerID : '',
    variant: typeof record.variant === 'string' ? record.variant : undefined,
  });
}

function normalizeStoredProfile(value: unknown, fallbackAgent: string): AgentProfile {
  const record =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const storedAgent =
    typeof record.agent === 'string' && record.agent && record.agent !== 'plan'
      ? record.agent
      : fallbackAgent;
  return {
    agent: storedAgent,
    model: normalizeStoredModel(record.model),
  };
}

function cloneAgentProfile(profile: AgentProfile): AgentProfile {
  return { agent: profile.agent, model: cloneModelRef(profile.model) };
}

function readStoredTabProfiles(): Record<string, AgentProfile> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(TAB_PROFILES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, AgentProfile> = {};
    for (const [sessionId, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!sessionId || !value || typeof value !== 'object' || Array.isArray(value)) continue;
      const entry = value as Record<string, unknown>;
      const legacy =
        entry.chat && typeof entry.chat === 'object' && !Array.isArray(entry.chat)
          ? entry.chat
          : entry;
      result[sessionId] = normalizeStoredProfile(legacy, 'build');
    }
    return result;
  } catch {
    return {};
  }
}

function clampComposerHeight(value: number): number {
  const viewportMax =
    typeof window === 'undefined'
      ? COMPOSER_HEIGHT_MAX
      : Math.max(
          COMPOSER_HEIGHT_MIN,
          Math.min(COMPOSER_HEIGHT_MAX, Math.round(window.innerHeight * 0.45))
        );
  return Math.round(Math.min(viewportMax, Math.max(COMPOSER_HEIGHT_MIN, value)));
}

function resolveChangeFilePath(path: string, rootPath: string | null): string | null {
  const trimmed = path.trim();
  if (!trimmed || /^Change \d+$/.test(trimmed)) return null;
  if (trimmed.startsWith('/') || /^[A-Za-z]:[\\/]/.test(trimmed) || trimmed.startsWith('\\\\')) {
    return trimmed;
  }
  if (!rootPath) return trimmed;
  const root = rootPath.replace(/[\\/]+$/, '');
  const separator = root.includes('\\') ? '\\' : '/';
  return `${root}${separator}${trimmed.replace(/[\\/]/g, separator)}`;
}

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
  if (
    value &&
    typeof value === 'object' &&
    typeof (value as { text?: unknown }).text === 'string'
  ) {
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

function messageRetryError(message: AgentMessage): string | null {
  const retry = message.retry;
  if (!retry) return null;
  const rawError = retry.error;
  const text =
    typeof rawError === 'string'
      ? rawError
      : rawError && typeof rawError === 'object' && typeof rawError.message === 'string'
        ? rawError.message
        : '';
  if (!text) return null;
  const attempt = typeof retry.attempt === 'number' ? retry.attempt : 0;
  return attempt > 0 ? `Attempt ${attempt}: ${text}` : text;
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
  permission,
  activeSessionId,
  onResolved,
}: {
  permission: AgentPermission;
  activeSessionId: string | null;
  onResolved?: () => void;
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
  const selectedFile = files.length > 0 ? files[Math.min(activeFileIndex, files.length - 1)] : null;
  const sides = useMemo(
    () => (selectedFile ? parsePatchToSides(selectedFile.patch) : { original: '', modified: '' }),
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
    const ok = await respondPermission(sessionId, permission.id, decision);
    if (ok) onResolved?.();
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
            Unsaved local changes in {dirtyConflicts.join(', ')} will not be overwritten. Save or
            discard them before approving.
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

function deriveSessionAttachmentInfo(messages: AgentMessage[]): {
  files: string[];
  skills: string[];
} {
  const files = new Set<string>();
  const skills = new Set<string>();
  for (const message of messages) {
    if (messageRole(message) !== 'user') continue;
    const record = message as Record<string, unknown>;
    const rawFiles = Array.isArray(record.files) ? record.files : [];
    for (const entry of rawFiles) {
      if (typeof entry === 'string') {
        if (entry) files.add(entry);
        continue;
      }
      const file = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {};
      const uri = typeof file.uri === 'string' ? file.uri.replace(/^file:\/\//, '') : '';
      const name =
        typeof file.name === 'string' && file.name
          ? file.name
          : uri
            ? fileNameFromPath(uri)
            : '';
      if (name) files.add(name);
    }
    const rawSkills = Array.isArray(record.skills) ? record.skills : [];
    for (const entry of rawSkills) {
      if (typeof entry === 'string') {
        if (entry) skills.add(entry);
        continue;
      }
      const skill = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {};
      const name =
        typeof skill.name === 'string' && skill.name
          ? skill.name
          : typeof skill.id === 'string'
            ? skill.id
            : '';
      if (name) skills.add(name);
    }
  }
  return { files: Array.from(files), skills: Array.from(skills) };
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
  if (
    content &&
    typeof content === 'object' &&
    typeof (content as { text?: unknown }).text === 'string'
  ) {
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

function formatSelectionForComposer(
  path: string | undefined,
  text: string,
  languageId?: string
): string {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\n+$/, '');
  const longestBacktickRun = Math.max(
    0,
    ...(normalized.match(/`+/g) ?? []).map((run) => run.length)
  );
  const fence = '`'.repeat(Math.max(3, longestBacktickRun + 1));
  const language = (languageId ?? '').trim();
  const header = path ? `From \`${path}\`:\n` : '';
  return `${header}${fence}${language}\n${normalized}\n${fence}`;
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

function FormModal({ form, onClose }: { form: AgentForm; onClose: () => void }) {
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
  const [customValues, setCustomValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setValues(initialValues);
    setCustomValues({});
  }, [initialValues]);

  function setValue(key: string, value: unknown) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  function setCustomValue(key: string, value: string) {
    setCustomValues((current) => ({ ...current, [key]: value }));
  }

  function addCustomMultiValue(field: AgentFormField) {
    const text = (customValues[field.key] ?? '').trim();
    if (!text) return;
    const selected = Array.isArray(values[field.key]) ? (values[field.key] as string[]) : [];
    if (!selected.includes(text)) setValue(field.key, [...selected, text]);
    setCustomValue(field.key, '');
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
      const options = optionsFor(field);
      const customText = (customValues[field.key] ?? '').trim();
      let resolved: unknown;
      if (field.type === 'number' || field.type === 'integer') {
        if (raw === '' || raw === undefined || raw === null) {
          resolved = undefined;
        } else {
          const parsed = Number(raw);
          resolved = field.type === 'integer' ? Math.trunc(parsed) : parsed;
        }
      } else if (field.type === 'boolean') {
        resolved = Boolean(raw);
      } else if (field.type === 'multiselect') {
        const selected = Array.isArray(raw) ? raw.map((item) => String(item)) : [];
        resolved =
          customText && !selected.includes(customText)
            ? [...selected, customText]
            : selected;
      } else if (field.type === 'external') {
        resolved = typeof raw === 'string' ? raw : String(raw ?? '');
      } else if (options.length > 0 && field.custom) {
        resolved = customText || (typeof raw === 'string' ? raw : String(raw ?? ''));
      } else {
        resolved = typeof raw === 'string' ? raw : String(raw ?? '');
      }
      if (field.required) {
        const missing =
          resolved === undefined ||
          resolved === '' ||
          (Array.isArray(resolved) && resolved.length === 0);
        if (missing) {
          setError(`${field.title ?? field.key} is required`);
          return;
        }
      }
      if (resolved === undefined) continue;
      answer[field.key] = resolved;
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
      <div
        className="agent-form-modal"
        role="dialog"
        aria-modal="true"
        aria-label={form.title ?? 'Form'}
      >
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
          {visibleFields.length === 0 && <p className="agent-muted">This form has no fields.</p>}
          {visibleFields.map((field) => {
            const value = values[field.key];
            const options = optionsFor(field);
            const customValue = customValues[field.key] ?? '';
            const selectedValues = Array.isArray(value) ? (value as string[]) : [];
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
                    <>
                      <div className="agent-form-options">
                        {options.map((option) => (
                          <label className="agent-checkbox-label" key={option.value}>
                            <input
                              type="checkbox"
                              checked={selectedValues.includes(option.value)}
                              onChange={(event) =>
                                setValue(
                                  field.key,
                                  event.target.checked
                                    ? [...selectedValues, option.value]
                                    : selectedValues.filter((item) => item !== option.value)
                                )
                              }
                            />
                            <span>{option.label}</span>
                          </label>
                        ))}
                        {field.custom &&
                          selectedValues
                            .filter((item) => !options.some((option) => option.value === item))
                            .map((item) => (
                              <label className="agent-checkbox-label" key={`custom-${item}`}>
                                <input
                                  type="checkbox"
                                  checked
                                  onChange={() =>
                                    setValue(
                                      field.key,
                                      selectedValues.filter((entry) => entry !== item)
                                    )
                                  }
                                />
                                <span>{item}</span>
                              </label>
                            ))}
                      </div>
                      {field.custom && (
                        <div className="agent-form-custom-row">
                          <input
                            type="text"
                            value={customValue}
                            placeholder="Add a custom answer…"
                            onChange={(event) => setCustomValue(field.key, event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') {
                                event.preventDefault();
                                addCustomMultiValue(field);
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="agent-btn secondary small"
                            disabled={!customValue.trim()}
                            onClick={() => addCustomMultiValue(field)}
                          >
                            Add
                          </button>
                        </div>
                      )}
                    </>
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
                    <>
                      <select
                        value={typeof value === 'string' ? value : ''}
                        onChange={(event) => {
                          setValue(field.key, event.target.value);
                          if (field.custom) setCustomValue(field.key, '');
                        }}
                      >
                        <option value="">Select…</option>
                        {options.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                      {field.custom && (
                        <div className="agent-form-custom-row">
                          <input
                            type="text"
                            value={customValue}
                            placeholder="Or type a custom answer…"
                            onChange={(event) => setCustomValue(field.key, event.target.value)}
                          />
                          {customValue.trim() && (
                            <button
                              type="button"
                              className="agent-btn secondary small"
                              onClick={() => {
                                setCustomValue(field.key, '');
                                setValue(field.key, '');
                              }}
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      )}
                    </>
                  ) : (
                    <input
                      type={field.type === 'number' || field.type === 'integer' ? 'number' : 'text'}
                      value={
                        typeof value === 'string' || typeof value === 'number' ? String(value) : ''
                      }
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

interface ActivitySummary {
  label: string;
  meta?: string;
  running: boolean;
  toolCount: number;
  reasoningCount: number;
}

function summarizeActivityParts(parts: AgentMessagePart[]): ActivitySummary {
  let toolCount = 0;
  let shellCount = 0;
  let reasoningCount = 0;
  let running = false;
  for (const part of parts) {
    if (!part || typeof part !== 'object') continue;
    if (part.type === 'reasoning') {
      reasoningCount += 1;
      continue;
    }
    if (part.type !== 'tool') continue;
    toolCount += 1;
    const name = String(part.name ?? '').toLowerCase();
    if (['shell', 'bash', 'execute', 'run'].includes(name)) shellCount += 1;
    const status = toolStatus(part).toLowerCase();
    if (
      [
        'running',
        'streaming',
        'pending',
        'pending_running',
        'in_progress',
        'in-progress',
        'working',
      ].includes(status)
    ) {
      running = true;
    }
  }
  let label = 'Background activity';
  if (running) {
    label = 'Agent is working…';
  } else if (toolCount > 0) {
    label =
      shellCount === toolCount
        ? `Ran ${toolCount} command${toolCount === 1 ? '' : 's'}`
        : `Ran ${toolCount} action${toolCount === 1 ? '' : 's'}`;
  } else if (reasoningCount > 0) {
    label = 'Thinking';
  }
  const metaParts: string[] = [];
  if (running && toolCount > 0) {
    metaParts.push(`${toolCount} action${toolCount === 1 ? '' : 's'}`);
  }
  if (!running && reasoningCount > 0 && toolCount > 0) {
    metaParts.push(`${reasoningCount} thought${reasoningCount === 1 ? '' : 's'}`);
  }
  return {
    label,
    meta: metaParts.length > 0 ? metaParts.join(' · ') : undefined,
    running,
    toolCount,
    reasoningCount,
  };
}

function activityPartsFromMessages(messages: AgentMessage[]): AgentMessagePart[] {
  const parts: AgentMessagePart[] = [];
  for (const message of messages) {
    const content: unknown = message.content;
    if (Array.isArray(content)) {
      for (const part of content) {
        if (part && typeof part === 'object') parts.push(part as AgentMessagePart);
      }
    } else if (typeof content === 'string' && content.trim()) {
      parts.push({ type: 'text', text: content });
    }
  }
  return parts;
}

function messageHasRunningBackground(message: AgentMessage): boolean {
  const parts = Array.isArray(message.content) ? (message.content as AgentMessagePart[]) : [];
  return summarizeActivityParts(parts).running;
}

function hasVisibleText(message: AgentMessage): boolean {
  const content: unknown = message.content;
  if (typeof content === 'string') return content.trim().length > 0;
  if (Array.isArray(content)) {
    return content.some(
      (part) =>
        Boolean(part) &&
        typeof part === 'object' &&
        (part as AgentMessagePart).type === 'text' &&
        String((part as AgentMessagePart).text ?? '').trim().length > 0
    );
  }
  return typeof message.text === 'string' && message.text.trim().length > 0;
}

function isActivityMessage(message: AgentMessage): boolean {
  const type = String(message.type ?? message.role ?? '').toLowerCase();
  if (type === 'user' || message.role === 'user') return false;
  if (type === 'assistant' || message.role === 'assistant') {
    return !hasVisibleText(message);
  }
  return true;
}

interface ChatItem {
  key: string;
  kind: 'message' | 'activity';
  message?: AgentMessage;
  messages?: AgentMessage[];
}

function buildChatItems(messages: AgentMessage[]): ChatItem[] {
  const items: ChatItem[] = [];
  let activity: AgentMessage[] = [];
  const flushActivity = () => {
    if (activity.length === 0) return;
    const first = activity[0];
    items.push({
      key: `activity:${first.id || items.length}`,
      kind: 'activity',
      messages: activity,
    });
    activity = [];
  };
  messages.forEach((message, index) => {
    if (isActivityMessage(message)) {
      activity.push(message);
      return;
    }
    flushActivity();
    items.push({
      key: message.id || `message:${index}`,
      kind: 'message',
      message,
    });
  });
  flushActivity();
  return items;
}

function MessagePartView({ part }: { part: AgentMessagePart }) {
  if (!part || typeof part !== 'object') return null;
  if (part.type === 'text') {
    return (
      <div className="agent-part-text">
        <AgentMarkdown text={part.text ?? ''} />
      </div>
    );
  }
  if (part.type === 'reasoning') {
    const reasoningText = part.text ?? '';
    const reasoningDirection = getTextDirection(reasoningText);
    return (
      <details className="agent-part-reasoning">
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
      <details className={`agent-tool-card status-${status}`} dir="ltr">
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
          {errorText && <pre className="agent-tool-error">{errorText}</pre>}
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
}

function ActivityMessagesBody({ messages }: { messages: AgentMessage[] }) {
  return (
    <>
      {messages.map((message, messageIndex) => {
        const type = String(message.type ?? message.role ?? '').toLowerCase();
        if (type === 'assistant' || type === 'model') {
          const content: unknown = message.content;
          const parts: AgentMessagePart[] = Array.isArray(content)
            ? (content as AgentMessagePart[])
            : typeof content === 'string' && content.trim()
              ? [{ type: 'text', text: content }]
              : typeof message.text === 'string' && message.text.trim()
                ? [{ type: 'text', text: message.text }]
                : [];
          if (parts.length === 0) return null;
          return (
            <div className="agent-activity-message" key={message.id || `activity-${messageIndex}`}>
              {parts.map((part, index) => (
                <MessagePartView
                  key={`${message.id ?? messageIndex}:${part.id ?? index}`}
                  part={part}
                />
              ))}
            </div>
          );
        }
        return <MessageView key={message.id || `activity-${messageIndex}`} message={message} />;
      })}
    </>
  );
}

function AgentActivityGroup({
  messages,
  active = false,
}: {
  messages: AgentMessage[];
  active?: boolean;
}) {
  const base = summarizeActivityParts(activityPartsFromMessages(messages));
  const running = active || base.running;
  const label = running ? 'Agent is working…' : base.label;
  const meta = running
    ? base.toolCount > 0
      ? `${base.toolCount} action${base.toolCount === 1 ? '' : 's'}`
      : undefined
    : base.meta;
  return (
    <details className={`agent-activity-group${running ? ' active' : ''}`}>
      <summary className="agent-activity-summary">
        <IconChevronRight className="agent-disclosure-chevron" size={12} />
        {running ? <IconLoader2 size={14} className="forge-spin" /> : <IconListCheck size={14} />}
        <span className="agent-activity-label">{label}</span>
        {meta && <span className="agent-activity-meta">{meta}</span>}
      </summary>
      <div className="agent-activity-body">
        <ActivityMessagesBody messages={messages} />
      </div>
    </details>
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
  const tokenTotal =
    (typeof message.tokens === 'object' && message.tokens
      ? Number((message.tokens as { input?: number }).input ?? 0) +
        Number((message.tokens as { output?: number }).output ?? 0)
      : 0) || 0;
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
            <MessagePartView key={part.id ?? index} part={part} />
          ))}
        </div>
        {(typeof message.cost === 'number' && message.cost > 0) || tokenTotal > 0 ? (
          <div className="agent-message-usage">
            {tokenTotal > 0 ? `${tokenTotal} tokens` : ''}
            {typeof message.cost === 'number' && message.cost > 0
              ? ` · $${message.cost.toFixed(4)}`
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

const BUILTIN_COMMANDS = [
  { name: 'new', label: 'New session', description: 'Start a new agent session' },
  { name: 'btw', label: 'Ask (/btw)', description: 'Ask a quick side question without changing the conversation' },
  { name: 'compact', label: 'Compact session', description: 'Compact the current session context' },
  { name: 'fork', label: 'Fork session', description: 'Create a copy of the current session' },
  { name: 'abort', label: 'Stop run', description: 'Stop the current agent run' },
  { name: 'center', label: 'OpenCode Center', description: 'Open settings and management center' },
] as const;

interface ComposerTrigger {
  kind: 'command' | 'mention';
  query: string;
  start: number;
  end: number;
}

interface ComposerSuggestion {
  key: string;
  group: string;
  kind: 'builtin' | 'command' | 'agent' | 'skill' | 'file';
  name: string;
  label: string;
  description?: string;
  path?: string;
  skill?: OpenCodeSkill;
}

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
  const storeRootPath = useStoreSelector(workspaceStore, (s) => s.rootPath);
  const rootPath = storeRootPath ?? status.workspace ?? null;
  const contextUsage = useStoreSelector(agentStore, (s) => s.contextUsage);
  const editorState = useStoreValue(editorStore);
  const binaryPath = useStoreSelector(settingsStore, (s) => s.agent?.binaryPath ?? '');

  const [composer, setComposer] = useState('');
  const [composerHeight, setComposerHeight] = useState(() => {
    if (typeof window === 'undefined') return COMPOSER_HEIGHT_DEFAULT;
    try {
      const stored = Number(window.localStorage.getItem('forge-agent-composer-height'));
      return Number.isFinite(stored) && stored > 0
        ? clampComposerHeight(stored)
        : COMPOSER_HEIGHT_DEFAULT;
    } catch {
      return COMPOSER_HEIGHT_DEFAULT;
    }
  });
  const [sending, setSending] = useState(false);
  const [btwAsking, setBtwAsking] = useState(false);
  const [sessionMenuOpen, setSessionMenuOpen] = useState(false);
  const [sessionSearch, setSessionSearch] = useState('');
  const [searchResults, setSearchResults] = useState<AgentSession[] | null>(null);
  const [agentMenuOpen, setAgentMenuOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [variantMenuOpen, setVariantMenuOpen] = useState(false);
  const [modelSearch, setModelSearch] = useState('');
  const [composerTrigger, setComposerTrigger] = useState<ComposerTrigger | null>(null);
  const [suggestionIndex, setSuggestionIndex] = useState(0);
  const [mentionFiles, setMentionFiles] = useState<string[]>([]);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const composerResizeRef = useRef<{
    pointerId: number;
    startY: number;
    startHeight: number;
  } | null>(null);
  const lastPromptRef = useRef<{ sessionId: string | null; text: string }>({
    sessionId: null,
    text: '',
  });
  const suggestionPopupRef = useRef<HTMLDivElement | null>(null);
  const sessionPickerRef = useRef<HTMLDivElement | null>(null);
  const modelPickerRef = useRef<HTMLDivElement | null>(null);
  const effortPickerRef = useRef<HTMLDivElement | null>(null);
  const agentPickerRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const composerRootRef = useRef<HTMLDivElement | null>(null);
  const [attachFiles, setAttachFiles] = useState<Array<{ uri: string; name: string }>>([]);
  const [attachAgents, setAttachAgents] = useState<string[]>([]);
  const [attachSkills, setAttachSkills] = useState<OpenCodeSkill[]>([]);
  const [skills, setSkills] = useState<OpenCodeSkill[]>([]);
  const [shellMode, setShellMode] = useState(false);
  const [shellResult, setShellResult] = useState<{
    command: string;
    status?: string;
    output?: string;
    id?: string;
  } | null>(null);
  const [activeForm, setActiveForm] = useState<AgentForm | null>(null);
  const [btwEntries, setBtwEntries] = useState<Record<string, BtwEntry[]>>({});
  const btwListRef = useRef<HTMLDivElement | null>(null);
  const [sessionBusyId, setSessionBusyId] = useState<string | null>(null);
  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<AgentTabId>('chat');
  const [autoContext, setAutoContext] = useState(() => {
    if (typeof window === 'undefined') return { openTabs: true, gitChanges: true };
    try {
      const raw = window.localStorage.getItem('forge-agent-auto-context');
      if (!raw) return { openTabs: true, gitChanges: true };
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      return {
        openTabs: parsed.openTabs !== false,
        gitChanges: parsed.gitChanges !== false,
      };
    } catch {
      return { openTabs: true, gitChanges: true };
    }
  });
  const [resolvedChangeKeys, setResolvedChangeKeys] = useState<Record<string, string[]>>(() => {
    if (typeof window === 'undefined') return {};
    try {
      const raw = window.localStorage.getItem(RESOLVED_CHANGES_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      const result: Record<string, string[]> = {};
      for (const [sessionId, keys] of Object.entries(parsed as Record<string, unknown>)) {
        if (!Array.isArray(keys)) continue;
        const clean = keys.filter((key): key is string => typeof key === 'string' && key.length > 0);
        if (clean.length > 0) result[sessionId] = Array.from(new Set(clean));
      }
      return result;
    } catch {
      return {};
    }
  });
  const [resolvingChangeIds, setResolvingChangeIds] = useState<string[]>([]);
  const [bulkResolving, setBulkResolving] = useState(false);
  const [gitChangePaths, setGitChangePaths] = useState<string[]>([]);
  const [sessionProfiles, setSessionProfiles] = useState<Record<string, AgentProfile>>(
    readStoredTabProfiles
  );
  const lastAppliedProfileSessionRef = useRef<string | null>(null);
  const profileApplyChainRef = useRef<Promise<void>>(Promise.resolve());
  const pendingNewSessionProfileRef = useRef<AgentProfile | null>(null);

  const activeSession = useMemo(
    () => sessions.find((session) => session.id === activeSessionId),
    [sessions, activeSessionId]
  );
  const activeProfileKey = activeSessionId ?? DRAFT_SESSION_KEY;

  function defaultProfile(): AgentProfile {
    const baseModel =
      cloneModelRef(activeSession?.model) ?? modelRefFromOpenCodeModel(defaultModel);
    const sessionAgent =
      activeSession?.agent && activeSession.agent !== 'plan' ? activeSession.agent : '';
    const storeAgent = selectedAgent && selectedAgent !== 'plan' ? selectedAgent : '';
    return {
      agent: sessionAgent || storeAgent || 'build',
      model: baseModel ? cloneModelRef(baseModel) : null,
    };
  }

  const activeProfile = sessionProfiles[activeProfileKey] ?? defaultProfile();
  const activeModel =
    cloneModelRef(activeProfile.model) ??
    cloneModelRef(activeSession?.model) ??
    modelRefFromOpenCodeModel(defaultModel);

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
  const chatItems = useMemo(() => buildChatItems(displayMessages), [displayMessages]);
  const chatItemKey = useCallback((item: ChatItem) => item.key, []);
  const activeForms = useMemo(
    () =>
      forms.filter(
        (form) => !form.sessionID || !activeSessionId || form.sessionID === activeSessionId
      ),
    [forms, activeSessionId]
  );
  const activeBtwEntries = activeSessionId ? btwEntries[activeSessionId] ?? [] : [];
  const visibleSessions = sessionSearch.trim() && searchResults ? searchResults : sessions;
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
  const currentModel = useMemo(() => {
    const matches = (model: OpenCodeModel, ref?: { id?: string; providerID?: string }) =>
      Boolean(ref && ref.id) &&
      (!ref?.providerID || model.providerID === ref?.providerID) &&
      (model.modelID === ref?.id || model.id === ref?.id);
    if (activeModel) return modelOptions.find((model) => matches(model, activeModel));
    if (defaultModel) {
      return modelOptions.find((model) => matches(model, defaultModel)) ?? defaultModel;
    }
    return modelOptions[0];
  }, [activeModel, modelOptions, defaultModel]);
  const filteredModelOptions = useMemo(() => {
    const query = modelSearch.trim().toLowerCase();
    if (!query) return modelOptions;
    return modelOptions.filter((model) => {
      const providerId = model.providerID ?? (model.id.includes('/') ? model.id.split('/')[0] : '');
      const label = `${model.name ?? ''} ${model.modelID ?? model.id} ${model.id} ${providerId}`;
      return label.toLowerCase().includes(query);
    });
  }, [modelOptions, modelSearch]);
  const modelVariants = useMemo(() => {
    const variants = (currentModel?.variants ?? []).filter((variant) => variant.id || variant.name);
    if (variants.length > 0) return variants;
    if (activeModel?.variant) return [{ id: activeModel.variant, name: activeModel.variant }];
    return [];
  }, [currentModel, activeModel]);
  const activeVariant =
    activeModel?.variant ?? modelVariants[0]?.id ?? modelVariants[0]?.name ?? '';

  const composerSuggestions = useMemo<ComposerSuggestion[]>(() => {
    const btwActive = activeTab === 'btw';
    if (!composerTrigger || (shellMode && !btwActive)) return [];
    const query = composerTrigger.query.trim().toLowerCase();
    const matches = (value: string | undefined) =>
      !query || (value ?? '').toLowerCase().includes(query);
    if (composerTrigger.kind === 'command') {
      const availableBuiltins = btwActive
        ? BUILTIN_COMMANDS.filter((command) => command.name === 'btw')
        : BUILTIN_COMMANDS;
      const builtins: ComposerSuggestion[] = availableBuiltins
        .filter(
          (command) =>
            matches(command.name) || matches(command.label) || matches(command.description)
        )
        .map((command) => ({
          key: `builtin:${command.name}`,
          group: 'Actions',
          kind: 'builtin',
          name: command.name,
          label: `/${command.name}`,
          description: command.description,
        }));
      const builtinNames = new Set<string>(availableBuiltins.map((command) => command.name));
      const opencode: ComposerSuggestion[] = (btwActive ? [] : commands)
        .filter(
          (command) =>
            !builtinNames.has(command.name) &&
            (matches(command.name) || matches(command.description))
        )
        .map((command) => ({
          key: `command:${command.name}`,
          group: 'OpenCode commands',
          kind: 'command',
          name: command.name,
          label: `/${command.name}`,
          description: command.description,
        }));
      return [...builtins, ...opencode];
    }
    if (btwActive) return [];
    const mentionAgents = (
      agents.length > 0
        ? agents.filter((agent) => !agent.hidden && agent.id !== 'plan')
        : [{ id: 'build', name: 'Build' }]
    )
      .filter((agent) => matches(agent.id) || matches(agent.name) || matches(agent.description))
      .map<ComposerSuggestion>((agent) => ({
        key: `agent:${agent.id}`,
        group: 'Agents',
        kind: 'agent',
        name: agent.id,
        label: `@${agent.id}`,
        description: agent.name && agent.name !== agent.id ? agent.name : 'Agent mode',
      }));
    const mentionSkills = skills
      .filter((skill) => matches(skill.name) || matches(skill.description))
      .map<ComposerSuggestion>((skill) => ({
        key: `skill:${skill.name}`,
        group: 'Skills',
        kind: 'skill',
        name: skill.name,
        label: `@${skill.name}`,
        description: skill.description ?? 'Skill',
        skill,
      }));
    const mentionFileItems = mentionFiles.map<ComposerSuggestion>((path) => ({
      key: `file:${path}`,
      group: 'Files',
      kind: 'file',
      name: fileNameFromPath(path),
      label: fileNameFromPath(path),
      description: path,
      path,
    }));
    return [...mentionAgents, ...mentionSkills, ...mentionFileItems];
  }, [composerTrigger, shellMode, activeTab, commands, agents, skills, mentionFiles]);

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
    if (activeTab !== 'context' || !autoContext.gitChanges) return;
    let cancelled = false;
    void fetchGitChangePaths().then((paths) => {
      if (!cancelled) setGitChangePaths(paths);
    });
    return () => {
      cancelled = true;
    };
  }, [activeTab, autoContext.gitChanges, rootPath]);

  useEffect(() => {
    const key = activeSessionId ?? DRAFT_SESSION_KEY;
    setSessionProfiles((current) => {
      if (current[key]) return current;
      if (activeSessionId && pendingNewSessionProfileRef.current) {
        return { ...current, [key]: cloneAgentProfile(pendingNewSessionProfileRef.current) };
      }
      return { ...current, [key]: defaultProfile() };
    });
  }, [activeSessionId, activeSession?.agent, activeSession?.model, defaultModel, selectedAgent]);

  useEffect(() => {
    const key = activeSessionId ?? DRAFT_SESSION_KEY;
    const fallback =
      cloneModelRef(activeSession?.model) ?? modelRefFromOpenCodeModel(defaultModel);
    if (!fallback) return;
    setSessionProfiles((current) => {
      const existing = current[key];
      if (!existing || existing.model) return current;
      return { ...current, [key]: { ...existing, model: cloneModelRef(fallback) } };
    });
  }, [activeSessionId, activeSession?.model, defaultModel]);

  useEffect(() => {
    if (!activeSessionId || status.state !== 'ready') return;
    if (lastAppliedProfileSessionRef.current === activeSessionId) return;
    const profile = sessionProfiles[activeSessionId];
    if (!profile) return;
    lastAppliedProfileSessionRef.current = activeSessionId;
    void applyProfileToSession(profile);
  }, [activeSessionId, status.state, sessionProfiles]);

  useEffect(() => {
    if (!activeForm && activeForms.length > 0) {
      setActiveForm(activeForms[0]);
    }
  }, [activeForms, activeForm]);

  useEffect(() => {
    const node = btwListRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [activeSessionId, activeBtwEntries.length]);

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

  const mentionQuery =
    composerTrigger?.kind === 'mention' && !shellMode ? composerTrigger.query.trim() : null;

  useEffect(() => {
    if (mentionQuery === null) {
      setMentionFiles([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(
      () => {
        void searchAgentFiles(mentionQuery, 'file')
          .then((items) => {
            if (!cancelled) {
              setMentionFiles(items.map(extractSearchPath).filter(Boolean).slice(0, 20));
            }
          })
          .catch(() => {
            if (!cancelled) setMentionFiles([]);
          });
      },
      mentionQuery ? 160 : 0
    );
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [mentionQuery]);

  useEffect(() => {
    setSuggestionIndex(0);
  }, [composerTrigger?.kind, composerTrigger?.query]);

  function placeComposerText(text: string) {
    setComposer(text);
    setComposerTrigger(null);
    setSuggestionIndex(0);
    window.requestAnimationFrame(() => {
      const node = composerInputRef.current;
      if (!node) return;
      node.focus();
      const position = text.length;
      node.setSelectionRange(position, position);
    });
  }

  function latestUserPromptText(): string {
    const recent = lastPromptRef.current;
    if (recent.text && recent.sessionId === activeSessionId) return recent.text;
    for (let index = displayMessages.length - 1; index >= 0; index -= 1) {
      const message = displayMessages[index];
      if (messageRole(message) !== 'user') continue;
      const text = messageCopyText(message);
      if (text.trim()) return text;
    }
    return '';
  }

  function promptMessageForRevert(target: AgentMessage): AgentMessage | null {
    if (messageRole(target) === 'user') return target;
    const targetIndex = displayMessages.findIndex((message) => message.id === target.id);
    const startIndex = targetIndex >= 0 ? targetIndex : displayMessages.length - 1;
    for (let index = startIndex; index >= 0; index -= 1) {
      const message = displayMessages[index];
      if (messageRole(message) !== 'user') continue;
      if (messageCopyText(message).trim()) return message;
    }
    return null;
  }

  async function fetchGitChangePaths(): Promise<string[]> {
    if (!rootPath) return [];
    try {
      const response = await invoke<{ changes?: Array<{ path?: string; status?: string }> }>(
        'host_git_changes',
        {}
      );
      const unique = new Set<string>();
      for (const change of response?.changes ?? []) {
        const path = typeof change?.path === 'string' ? change.path.trim() : '';
        if (!path || change.status === 'deleted') continue;
        unique.add(path);
      }
      return Array.from(unique);
    } catch {
      return [];
    }
  }

  function resolveWorkspaceFilePath(path: string): string {
    if (!path) return path;
    if (path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path)) return path;
    return rootPath ? `${rootPath.replace(/[\\/]+$/, '')}/${path.replace(/^[\\/]+/, '')}` : path;
  }

  async function collectAutoContextFiles(): Promise<Array<{ uri: string; name: string }>> {
    const files: Array<{ uri: string; name: string }> = [];
    const seen = new Set<string>();
    const add = (absolutePath: string, displayPath = absolutePath) => {
      if (!absolutePath) return;
      const uri = pathToFileUri(absolutePath);
      if (seen.has(uri)) return;
      seen.add(uri);
      files.push({ uri, name: fileNameFromPath(displayPath) });
    };
    if (autoContext.openTabs) {
      for (const file of editorState.openFiles.values()) {
        if (file.path && file.state !== 'Closed') add(resolveWorkspaceFilePath(file.path));
      }
    }
    if (autoContext.gitChanges) {
      const changed = await fetchGitChangePaths();
      setGitChangePaths(changed);
      for (const path of changed) add(resolveWorkspaceFilePath(path), path);
    }
    return files;
  }

  function seedProfileForCreatedSession(sessionId: string, profile: AgentProfile) {
    setSessionProfiles((current) => ({
      ...current,
      [sessionId]: cloneAgentProfile(profile),
    }));
  }

  async function applyProfileNow(profile: AgentProfile, expectedSessionId: string | null) {
    let state = agentStore.getState();
    if (expectedSessionId && state.activeSessionId !== expectedSessionId) return;
    const targetAgent = profile.agent || 'build';
    if (!expectedSessionId) {
      if (state.selectedAgent !== targetAgent) await setSelectedAgent(targetAgent);
      return;
    }
    const session = state.sessions.find((item) => item.id === expectedSessionId);
    if (state.status.state === 'ready') {
      if (session?.agent !== targetAgent || state.selectedAgent !== targetAgent) {
        await setSelectedAgent(targetAgent);
        if (agentStore.getState().selectedAgent !== targetAgent) return;
      }
    } else if (state.selectedAgent !== targetAgent) {
      await setSelectedAgent(targetAgent);
    }
    const model = cloneModelRef(profile.model);
    if (!model) return;
    state = agentStore.getState();
    if (state.activeSessionId !== expectedSessionId || state.status.state !== 'ready') return;
    const latestSession = state.sessions.find((item) => item.id === expectedSessionId);
    if (!sameModelRef(latestSession?.model, model)) {
      await setSelectedModel(model);
    }
  }

  function applyProfileToSession(profile: AgentProfile): Promise<void> {
    const expectedSessionId = agentStore.getState().activeSessionId;
    const run = profileApplyChainRef.current.then(() =>
      applyProfileNow(profile, expectedSessionId)
    );
    profileApplyChainRef.current = run.catch(() => {});
    return run;
  }

  async function updateActiveProfile(update: Partial<AgentProfile>) {
    const key = activeProfileKey;
    const nextProfile: AgentProfile = {
      agent: update.agent !== undefined ? update.agent : activeProfile.agent,
      model:
        update.model !== undefined
          ? cloneModelRef(update.model)
          : cloneModelRef(activeProfile.model),
    };
    setSessionProfiles((current) => ({
      ...current,
      [key]: nextProfile,
    }));
    await applyProfileToSession(nextProfile);
  }

  async function createSessionForProfile(profile: AgentProfile): Promise<AgentSession | null> {
    const model = cloneModelRef(profile.model);
    pendingNewSessionProfileRef.current = cloneAgentProfile(profile);
    const created = await createSession(profile.agent, model ? { model } : {});
    if (created?.id) {
      pendingNewSessionProfileRef.current = null;
      seedProfileForCreatedSession(created.id, profile);
      lastAppliedProfileSessionRef.current = created.id;
    } else {
      pendingNewSessionProfileRef.current = null;
    }
    return created;
  }

  async function handleSend() {
    const text = composer;
    if (!text.trim() || sending) return;
    if (activeTab === 'btw') {
      if (btwAsking) return;
      const trimmed = text.trim();
      const btwMatch = trimmed.match(/^\/btw(?:\s+([\s\S]*))?$/);
      const question = btwMatch ? (btwMatch[1] ?? '').trim() : trimmed;
      setComposer('');
      setComposerTrigger(null);
      if (!question) {
        focusComposer();
        return;
      }
      setBtwAsking(true);
      try {
        await askBtw(question);
      } finally {
        setBtwAsking(false);
        focusComposer();
      }
      return;
    }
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
    const autoFiles = await collectAutoContextFiles();
    const mergedFiles = [...attachFiles];
    for (const file of autoFiles) {
      if (!mergedFiles.some((existing) => existing.uri === file.uri)) mergedFiles.push(file);
    }
    const extra = {
      files: mergedFiles.map((file) => ({ uri: file.uri, name: file.name })),
      agents: attachAgents.map((name) => ({ name })),
      skills: attachSkills.map((skill) => ({
        id: skill.id ?? skill.name,
        name: skill.name,
      })),
    };
    const hasExtra = mergedFiles.length > 0 || attachAgents.length > 0 || attachSkills.length > 0;
    const clearComposer = () => {
      setComposer('');
      setComposerTrigger(null);
      setAttachFiles([]);
      setAttachAgents([]);
      setAttachSkills([]);
    };
    const slash = text.trim().match(/^\/([^\s]+)(?:\s+([\s\S]*))?$/);
    if (slash) {
      const name = slash[1];
      const args = slash[2]?.trim() ?? '';
      const builtin = BUILTIN_COMMANDS.find((command) => command.name === name);
      if (builtin) {
        clearComposer();
        setSending(false);
        await executeBuiltin(builtin.name, args);
        return;
      }
      if (commands.some((command) => command.name === name)) {
        let sessionId = activeSessionId;
        if (!sessionId) {
          const created = await createSessionForProfile(activeProfile);
          sessionId = created?.id ?? null;
        }
        if (!sessionId) {
          setSending(false);
          return;
        }
        const ok = await runCommandOnSession(sessionId, name, args, hasExtra ? extra : undefined);
        if (ok) {
          lastPromptRef.current = { sessionId, text };
          clearComposer();
        }
        setSending(false);
        return;
      }
    }
    if (!agentStore.getState().activeSessionId) {
      const created = await createSessionForProfile(activeProfile);
      if (!created) {
        setSending(false);
        return;
      }
    } else {
      await applyProfileToSession(activeProfile);
    }
    const ok = await sendPrompt(text, hasExtra ? extra : undefined);
    if (ok) {
      lastPromptRef.current = {
        sessionId: agentStore.getState().activeSessionId,
        text,
      };
      clearComposer();
    }
    setSending(false);
  }

  async function handleNewSession() {
    setSessionBusyId('new');
    await createSessionForProfile(activeProfile);
    setSessionBusyId(null);
    setSessionMenuOpen(false);
  }

  function focusComposer() {
    window.requestAnimationFrame(() => composerInputRef.current?.focus());
  }

  async function askBtw(questionArg: string) {
    const question = questionArg.trim();
    if (!question) return;
    setActiveTab('btw');
    let target = activeSessionId ?? agentStore.getState().activeSessionId;
    if (!target) {
      const created = await createSession();
      target = created?.id ?? agentStore.getState().activeSessionId;
    }
    if (!target) return;
    const resolvedTarget = target;
    const id = `btw-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    setBtwEntries((current) => ({
      ...current,
      [resolvedTarget]: [
        ...(current[resolvedTarget] ?? []),
        { id, question, loading: true, createdAt: Date.now() },
      ],
    }));
    try {
      const result = await generateSideQuestion(question, resolvedTarget);
      setBtwEntries((current) => ({
        ...current,
        [resolvedTarget]: (current[resolvedTarget] ?? []).map((entry) =>
          entry.id === id ? { ...entry, loading: false, answer: result.text } : entry
        ),
      }));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setBtwEntries((current) => ({
        ...current,
        [resolvedTarget]: (current[resolvedTarget] ?? []).map((entry) =>
          entry.id === id ? { ...entry, loading: false, error: message } : entry
        ),
      }));
    }
  }

  function clearBtwChat() {
    if (!activeSessionId) return;
    setBtwEntries((current) => ({ ...current, [activeSessionId]: [] }));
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
    const promptMessage = promptMessageForRevert(message);
    const boundaryId =
      messageRole(message) === 'user' ? message.id : (promptMessage?.id ?? message.id);
    const promptText = promptMessage ? messageCopyText(promptMessage) : '';
    const ok = await revertStage(boundaryId);
    if (!ok) return;
    if (promptText.trim()) {
      lastPromptRef.current = { sessionId: activeSessionId, text: promptText };
    }
    setAttachFiles([]);
    setAttachAgents([]);
    setAttachSkills([]);
    setShellMode(false);
    setActiveTab('chat');
    placeComposerText(promptText);
  }

  async function handleSelectModel(model: OpenCodeModel, variantOverride?: string) {
    const providerId = model.providerID ?? (model.id.includes('/') ? model.id.split('/')[0] : '');
    const modelId = model.modelID ?? model.id;
    if (!providerId || !modelId) return;
    const variantIds = (model.variants ?? [])
      .map((variant) => variant.id ?? variant.name)
      .filter((value): value is string => Boolean(value));
    const variant =
      variantOverride ??
      (activeModel?.variant && variantIds.includes(activeModel.variant)
        ? activeModel.variant
        : variantIds[0]);
    const ref: AgentModelRef = {
      providerID: providerId,
      id: modelId,
      ...(variant ? { variant } : {}),
    };
    setModelMenuOpen(false);
    setVariantMenuOpen(false);
    setModelSearch('');
    if (agentStore.getState().activeSessionId) {
      await updateActiveProfile({ model: ref });
      return;
    }
    const nextProfile: AgentProfile = { ...activeProfile, model: ref };
    setSessionProfiles((current) => ({ ...current, [activeProfileKey]: nextProfile }));
    await createSessionForProfile(nextProfile);
  }

  async function handleSelectVariant(variant: string) {
    const providerId =
      activeModel?.providerID ??
      currentModel?.providerID ??
      (currentModel?.id.includes('/') ? currentModel.id.split('/')[0] : '');
    const modelId = activeModel?.id ?? currentModel?.modelID ?? currentModel?.id;
    if (!providerId || !modelId) return;
    const ref: AgentModelRef = { providerID: providerId, id: modelId, variant };
    setVariantMenuOpen(false);
    setModelMenuOpen(false);
    if (agentStore.getState().activeSessionId) {
      await updateActiveProfile({ model: ref });
      return;
    }
    const nextProfile: AgentProfile = { ...activeProfile, model: ref };
    setSessionProfiles((current) => ({ ...current, [activeProfileKey]: nextProfile }));
    await createSessionForProfile(nextProfile);
  }

  function handleComposerKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return;
    if (composerTrigger && (activeTab === 'btw' || !shellMode)) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setComposerTrigger(null);
        return;
      }
      if (composerSuggestions.length > 0) {
        const active =
          composerSuggestions[Math.min(suggestionIndex, composerSuggestions.length - 1)];
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          setSuggestionIndex((index) => (index + 1) % composerSuggestions.length);
          return;
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault();
          setSuggestionIndex(
            (index) => (index - 1 + composerSuggestions.length) % composerSuggestions.length
          );
          return;
        }
        if ((event.key === 'Enter' || event.key === 'Tab') && active) {
          event.preventDefault();
          selectComposerSuggestion(active);
          return;
        }
      }
    }
    if (
      event.key === 'ArrowUp' &&
      !shellMode &&
      activeTab !== 'btw' &&
      !event.shiftKey &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey
    ) {
      const input = event.currentTarget;
      const start = input.selectionStart ?? composer.length;
      const end = input.selectionEnd ?? composer.length;
      const atStart = start === 0 && end === 0;
      if (start === end && (composer.trim().length === 0 || atStart)) {
        const text = latestUserPromptText();
        if (text) {
          event.preventDefault();
          placeComposerText(text);
          return;
        }
      }
    }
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

  function addFileAttachment(path: string) {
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
  }

  function detectComposerTrigger(value: string, cursor: number): ComposerTrigger | null {
    const btwActive = activeTab === 'btw';
    if (shellMode && !btwActive) return null;
    const before = value.slice(0, cursor);
    const match = /(^|\s)([/@][^\s]*)$/.exec(before);
    if (!match) return null;
    const token = match[2];
    if (btwActive && token[0] === '@') return null;
    return {
      kind: token[0] === '/' ? 'command' : 'mention',
      query: token.slice(1),
      start: cursor - token.length,
      end: cursor,
    };
  }

  function updateComposerTrigger(value: string, cursor: number) {
    setComposerTrigger(detectComposerTrigger(value, cursor));
  }

  function insertComposerTrigger(symbol: '/' | '@') {
    if (activeTab !== 'btw' && shellMode) return;
    if (activeTab === 'btw' && symbol === '@') return;
    const input = composerInputRef.current;
    const start = input?.selectionStart ?? composer.length;
    const end = input?.selectionEnd ?? composer.length;
    const before = composer.slice(0, start);
    const prefix = before.length > 0 && !/\s$/.test(before) ? ' ' : '';
    const tokenStart = start + prefix.length;
    const insertion = `${prefix}${symbol}`;
    const next = composer.slice(0, start) + insertion + composer.slice(end);
    setComposer(next);
    setComposerTrigger({
      kind: symbol === '/' ? 'command' : 'mention',
      query: '',
      start: tokenStart,
      end: tokenStart + 1,
    });
    setSuggestionIndex(0);
    window.requestAnimationFrame(() => {
      const node = composerInputRef.current;
      if (!node) return;
      node.focus();
      const position = tokenStart + 1;
      node.setSelectionRange(position, position);
    });
  }

  function replaceComposerRange(start: number, end: number, replacement: string) {
    const next = composer.slice(0, start) + replacement + composer.slice(end);
    setComposer(next);
    setComposerTrigger(null);
    setSuggestionIndex(0);
    window.requestAnimationFrame(() => {
      const node = composerInputRef.current;
      if (!node) return;
      node.focus();
      const position = start + replacement.length;
      node.setSelectionRange(position, position);
    });
  }

  function selectComposerSuggestion(item: ComposerSuggestion) {
    const trigger = composerTrigger;
    if (!trigger) return;
    if (item.kind === 'builtin') {
      replaceComposerRange(trigger.start, trigger.end, '');
      void executeBuiltin(item.name as (typeof BUILTIN_COMMANDS)[number]['name']);
      return;
    }
    if (item.kind === 'command') {
      replaceComposerRange(trigger.start, trigger.end, `/${item.name} `);
      return;
    }
    if (item.kind === 'agent') {
      setAttachAgents((current) =>
        current.includes(item.name) ? current : [...current, item.name]
      );
      replaceComposerRange(trigger.start, trigger.end, `@${item.name} `);
      return;
    }
    if (item.kind === 'skill') {
      const skill = item.skill;
      if (skill) {
        setAttachSkills((current) =>
          current.some((existing) => existing.name === skill.name) ? current : [...current, skill]
        );
      }
      replaceComposerRange(trigger.start, trigger.end, `@${item.name} `);
      return;
    }
    if (item.kind === 'file' && item.path) {
      addFileAttachment(item.path);
      replaceComposerRange(trigger.start, trigger.end, `@${item.path} `);
    }
  }

  async function executeBuiltin(
    name: (typeof BUILTIN_COMMANDS)[number]['name'],
    args = ''
  ) {
    if (name === 'new') return handleNewSession();
    if (name === 'btw') {
      setActiveTab('btw');
      setComposerTrigger(null);
      if (args.trim()) {
        await askBtw(args.trim());
      }
      focusComposer();
      return;
    }
    if (name === 'compact') return compactSession();
    if (name === 'fork') return void (await forkSession());
    if (name === 'abort') return abortCurrentSession();
    dispatchWindowDetailEvent(WindowEventName.openOpenCodeCenter, { tab: 'overview' });
  }

  const isReady = status.state === 'ready';
  const hasWorkspace = Boolean(rootPath);
  const btwActive = activeTab === 'btw';
  const activeSessionBusy = Boolean(activeSession && isSessionBusy(activeSession));
  const showStopButton = !btwActive && !shellMode && (streaming || sending || activeSessionBusy);
  const modeLabel = agents.find((agent) => agent.id === activeProfile.agent)?.name ?? activeProfile.agent;
  const sessionPermissions = permissions.filter((permission) => {
    const id = permissionSessionId(permission);
    return !id || !activeSessionId || id === activeSessionId;
  });
  const hasRevert = Boolean(activeSession && (activeSession as { revert?: unknown }).revert);
  const resolvedKeys = new Set(
    activeSessionId ? resolvedChangeKeys[activeSessionId] ?? [] : []
  );
  const changeItems = deriveChanges(
    displayMessages,
    sessionPermissions,
    activeSessionId,
    rootPath
  ).filter((item) => !item.sourceKeys.some((key) => resolvedKeys.has(key)));
  const changeTotals = changeItems.reduce(
    (acc, item) => {
      acc.additions += item.additions ?? 0;
      acc.deletions += item.deletions ?? 0;
      return acc;
    },
    { additions: 0, deletions: 0 }
  );
  const hasChangeStats = changeItems.some(
    (item) => item.additions !== undefined || item.deletions !== undefined
  );
  const fallbackContextUsage = deriveContextUsage(displayMessages);
  const activeContextUsage =
    contextUsage && (!activeSessionId || contextUsage.sessionID === activeSessionId)
      ? contextUsage
      : null;
  const usedTokens =
    activeContextUsage?.usedTokens ?? fallbackContextUsage?.total ?? 0;
  const contextLimit =
    activeContextUsage?.limit ?? currentModel?.limit?.context ?? null;
  const contextPercent =
    contextLimit && contextLimit > 0 ? Math.min(100, (usedTokens / contextLimit) * 100) : null;
  const contextPercentLabel =
    contextPercent === null ? 'Limit unavailable' : `${contextPercent.toFixed(1)}% used`;
  const contextHealth =
    contextPercent === null
      ? { label: 'Unknown', tone: 'unknown' }
      : contextPercent >= 90
        ? { label: 'Critical', tone: 'danger' }
        : contextPercent >= 75
          ? { label: 'High', tone: 'warn' }
          : { label: 'Healthy', tone: 'ok' };
  const contextBreakdown = activeContextUsage
    ? `Estimated ${activeContextUsage.estimatedTotal} · Measured ${activeContextUsage.measured} · Compacted ${activeContextUsage.compacted ? 'yes' : 'no'} (${activeContextUsage.compactionCount})`
    : fallbackContextUsage
      ? `Input ${fallbackContextUsage.input} · Output ${fallbackContextUsage.output} · Reasoning ${fallbackContextUsage.reasoning} · Cache read ${fallbackContextUsage.cacheRead} · Cache write ${fallbackContextUsage.cacheWrite}`
      : 'No context usage recorded yet.';
  const visibleChangeItems = changeItems.slice(0, 30);
  const sessionAttachmentInfo = deriveSessionAttachmentInfo(displayMessages);
  const contextFileNames = Array.from(
    new Set([...sessionAttachmentInfo.files, ...attachFiles.map((file) => file.name)])
  );
  const contextSkillNames = Array.from(
    new Set([...sessionAttachmentInfo.skills, ...attachSkills.map((skill) => skill.name)])
  );
  const pendingRequestCount = sessionPermissions.length + activeForms.length;
  const conversationMessageCount = displayMessages.filter((message) => {
    const type = String(message.type ?? message.role ?? '').toLowerCase();
    return type === 'user' || type === 'assistant' || type === 'model';
  }).length;
  const activeSuggestionIndex =
    composerSuggestions.length > 0 ? Math.min(suggestionIndex, composerSuggestions.length - 1) : 0;

  useEffect(() => {
    const popup = suggestionPopupRef.current;
    if (!popup) return;
    const active = popup.querySelector<HTMLElement>('.agent-command-item.active');
    active?.scrollIntoView({ block: 'nearest' });
  }, [
    activeSuggestionIndex,
    composerSuggestions.length,
    composerTrigger?.kind,
    composerTrigger?.query,
  ]);

  const lastChatItem = chatItems[chatItems.length - 1];
  const showStreamingFooter =
    streaming &&
    lastChatItem?.kind !== 'activity' &&
    !(lastChatItem?.message && messageHasRunningBackground(lastChatItem.message));

  function openOpenCodeCenter(tab: string) {
    dispatchWindowDetailEvent(WindowEventName.openOpenCodeCenter, { tab });
  }
  function handleSelectTab(tab: AgentTabId) {
    setActiveTab(tab);
    setComposerTrigger(null);
    if (tab === 'btw') {
      setModelMenuOpen(false);
      setVariantMenuOpen(false);
      setAgentMenuOpen(false);
      setMoreMenuOpen(false);
      focusComposer();
    }
    if (tab === 'context' && autoContext.gitChanges) {
      void fetchGitChangePaths().then(setGitChangePaths);
    }
  }
  function markChangeKeysResolved(keys: string[]) {
    if (!activeSessionId || keys.length === 0) return;
    setResolvedChangeKeys((current) => {
      const existing = current[activeSessionId] ?? [];
      const next = Array.from(new Set([...existing, ...keys]));
      return { ...current, [activeSessionId]: next };
    });
  }
  function markPermissionChangesResolved(permissionId: string) {
    const keys = changeItems
      .filter(
        (item) =>
          item.permissionId === permissionId || item.sourceKeys.includes(`perm:${permissionId}`)
      )
      .flatMap((item) => item.sourceKeys);
    markChangeKeysResolved(keys);
  }
  async function handleAcceptChange(item: ChangeItem) {
    if (resolvingChangeIds.includes(item.id)) return;
    setResolvingChangeIds((current) => [...current, item.id]);
    try {
      if (item.permissionId && item.sessionId) {
        const ok = await respondPermission(item.sessionId, item.permissionId, 'once');
        if (!ok) return;
      }
      markChangeKeysResolved(item.sourceKeys);
    } finally {
      setResolvingChangeIds((current) => current.filter((id) => id !== item.id));
    }
  }
  async function handleRejectChange(item: ChangeItem) {
    if (!item.permissionId || !item.sessionId || resolvingChangeIds.includes(item.id)) return;
    setResolvingChangeIds((current) => [...current, item.id]);
    try {
      const ok = await respondPermission(item.sessionId, item.permissionId, 'reject');
      if (ok) markChangeKeysResolved(item.sourceKeys);
    } finally {
      setResolvingChangeIds((current) => current.filter((id) => id !== item.id));
    }
  }
  async function handleAcceptAllChanges() {
    if (bulkResolving) return;
    const items = changeItems;
    if (items.length === 0 && sessionPermissions.length === 0) return;
    setBulkResolving(true);
    try {
      const succeeded = new Set<string>();
      for (const permission of sessionPermissions) {
        const sessionId = permissionSessionId(permission) || activeSessionId;
        if (!sessionId) continue;
        if (await respondPermission(sessionId, permission.id, 'once')) {
          succeeded.add(permission.id);
        }
      }
      const keys: string[] = [];
      for (const item of items) {
        if (item.permissionId && !succeeded.has(item.permissionId)) continue;
        keys.push(...item.sourceKeys);
      }
      markChangeKeysResolved(keys);
    } finally {
      setBulkResolving(false);
    }
  }
  async function handleRejectAllChanges() {
    if (bulkResolving) return;
    const items = changeItems;
    if (sessionPermissions.length === 0) return;
    setBulkResolving(true);
    try {
      const succeeded = new Set<string>();
      for (const permission of sessionPermissions) {
        const sessionId = permissionSessionId(permission) || activeSessionId;
        if (!sessionId) continue;
        if (await respondPermission(sessionId, permission.id, 'reject')) {
          succeeded.add(permission.id);
        }
      }
      const keys = items
        .filter((item) => item.permissionId && succeeded.has(item.permissionId))
        .flatMap((item) => item.sourceKeys);
      markChangeKeysResolved(keys);
    } finally {
      setBulkResolving(false);
    }
  }
  function handleExplainChanges() {
    const summary =
      visibleChangeItems.length > 0
        ? `Explain these changes:\n${visibleChangeItems.map((item) => `- ${item.path}`).join('\n')}`
        : 'Explain the recent changes in this session.';
    setComposer(summary);
    setActiveTab('chat');
  }
  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem('forge-agent-auto-context', JSON.stringify(autoContext));
  }, [autoContext]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        RESOLVED_CHANGES_STORAGE_KEY,
        JSON.stringify(resolvedChangeKeys)
      );
    } catch {
      return;
    }
  }, [resolvedChangeKeys]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const persistable: Record<string, AgentProfile> = {};
      for (const [sessionId, profile] of Object.entries(sessionProfiles)) {
        if (sessionId === DRAFT_SESSION_KEY) continue;
        persistable[sessionId] = cloneAgentProfile(profile);
      }
      window.localStorage.setItem(TAB_PROFILES_STORAGE_KEY, JSON.stringify(persistable));
    } catch {
      return;
    }
  }, [sessionProfiles]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem('forge-agent-composer-height', String(composerHeight));
    } catch {
      // Ignore storage failures (private mode, quota).
    }
  }, [composerHeight]);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ tab?: AgentTabId }>).detail;
      const tab = detail?.tab;
      if (tab === 'chat' || tab === 'btw' || tab === 'changes' || tab === 'context') {
        setActiveTab(tab);
      }
    };
    window.addEventListener('mrcode://agent-tab', handler);
    return () => {
      window.removeEventListener('mrcode://agent-tab', handler);
    };
  }, []);

  useEffect(() => {
    return listenHost<{
      action?: string;
      path?: string;
      text?: string;
      languageId?: string;
    }>('host/action', (payload) => {
      const action = payload?.action;
      if (action !== 'add-selection-to-chat' && action !== 'add-file-to-chat') return;
      const path = typeof payload.path === 'string' && payload.path ? payload.path : '';
      setActiveTab('chat');
      setComposerTrigger(null);
      setSuggestionIndex(0);
      if (path) addFileAttachment(path);
      if (
        action === 'add-selection-to-chat' &&
        typeof payload.text === 'string' &&
        payload.text.length > 0
      ) {
        const block = formatSelectionForComposer(path || undefined, payload.text, payload.languageId);
        setComposer((current) => {
          const existing = current.replace(/\s+$/, '');
          return existing ? `${existing}\n\n${block}` : block;
        });
      }
      window.requestAnimationFrame(() => {
        const node = composerInputRef.current;
        if (!node) return;
        node.focus();
        const position = node.value.length;
        node.setSelectionRange(position, position);
      });
    });
  }, [rootPath]);

  useEffect(() => {
    if (!sessionMenuOpen && !modelMenuOpen && !variantMenuOpen && !agentMenuOpen && !moreMenuOpen) {
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (sessionMenuOpen && !sessionPickerRef.current?.contains(target)) {
        setSessionMenuOpen(false);
      }
      if (modelMenuOpen && !modelPickerRef.current?.contains(target)) {
        setModelMenuOpen(false);
      }
      if (variantMenuOpen && !effortPickerRef.current?.contains(target)) {
        setVariantMenuOpen(false);
      }
      if (agentMenuOpen && !agentPickerRef.current?.contains(target)) {
        setAgentMenuOpen(false);
      }
      if (moreMenuOpen && !moreMenuRef.current?.contains(target)) {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    return () => document.removeEventListener('pointerdown', handlePointerDown, true);
  }, [sessionMenuOpen, modelMenuOpen, variantMenuOpen, agentMenuOpen, moreMenuOpen]);

  useEffect(() => {
    if (!composerTrigger) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (!composerRootRef.current?.contains(target)) {
        setComposerTrigger(null);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    return () => document.removeEventListener('pointerdown', handlePointerDown, true);
  }, [composerTrigger]);

  function handleComposerResizePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    composerResizeRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startHeight: composerHeight,
    };
  }

  function handleComposerResizePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const drag = composerResizeRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const next = drag.startHeight + (drag.startY - event.clientY);
    setComposerHeight(clampComposerHeight(next));
  }

  function handleComposerResizePointerEnd(event: React.PointerEvent<HTMLDivElement>) {
    const drag = composerResizeRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    composerResizeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function handleComposerResizeKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setComposerHeight((height) => clampComposerHeight(height + 24));
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setComposerHeight((height) => clampComposerHeight(height - 24));
    } else if (event.key === 'Home') {
      event.preventDefault();
      setComposerHeight(COMPOSER_HEIGHT_DEFAULT);
    }
  }

  async function openChangeDiff(item: ChangeItem) {
    const absolutePath = resolveChangeFilePath(item.path, rootPath);
    const language = languageForPath(item.path);
    let diskContent: string | null = null;
    if (absolutePath) {
      try {
        diskContent = await invoke<string>('host_read_file', { path: absolutePath });
      } catch {
        diskContent = null;
      }
    }
    const hasPatch = Boolean(item.patch && item.patch.trim());
    const sides = hasPatch ? parsePatchToSides(item.patch!) : { original: '', modified: '' };
    let originalContent = sides.original;
    let modifiedContent = sides.modified;
    if (!hasPatch || (!originalContent && !modifiedContent)) {
      if (diskContent !== null) {
        originalContent = '';
        modifiedContent = diskContent;
      }
    }
    if (!originalContent && !modifiedContent) {
      toastStore.show({
        type: 'info',
        message: 'No file diff available to review yet.',
        duration: 2000,
      });
      return;
    }
    if (absolutePath && diskContent !== null) {
      const openFile = editorState.openFiles.get(absolutePath);
      if (!openFile || !isDocumentDirty(openFile.state)) {
        editorStore.openFile(
          absolutePath,
          diskContent,
          resolveLanguageForFile(absolutePath, language),
          undefined,
          { languageAuto: true }
        );
      }
    }
    showDiff({
      filePath: item.path,
      originalContent,
      modifiedContent,
      language,
    });
  }

  function handleReviewDiff() {
    if (visibleChangeItems.length === 0 && sessionPermissions.length === 0) {
      toastStore.show({
        type: 'info',
        message: 'No file diff available to review yet.',
        duration: 2000,
      });
      return;
    }
    setActiveTab('changes');
    const first = visibleChangeItems[0];
    if (first) void openChangeDiff(first);
  }

  return (
    <div
      className={`agent-view forge-agent${fullscreen ? ' agent-view-fullscreen' : ''}`}
    >
      <nav className="forge-tabs" aria-label="Agent workspace tabs">
        <div className="forge-tabs-list">
          {(
            [
              { id: 'chat', label: 'Chat' },
              { id: 'btw', label: 'Ask' },
              {
                id: 'changes',
                label: 'Changes',
                count: changeItems.length,
                tone: changeItems.length > 0 ? 'warn' : undefined,
              },
              { id: 'context', label: 'Context' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`forge-tab${activeTab === tab.id ? ' active' : ''}`}
              onClick={() => handleSelectTab(tab.id as AgentTabId)}
            >
              <span>{tab.label}</span>
              {'count' in tab && tab.count > 0 && (
                <span
                  className={`forge-tab-count${'tone' in tab && tab.tone === 'warn' ? ' warn' : ''}`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          ))}
        </div>
        <div ref={moreMenuRef} className="forge-header-actions">
          <button
            className="agent-icon-btn"
            title="New task"
            aria-label="New task"
            onClick={() => void handleNewSession()}
          >
            <IconPlus size={16} />
          </button>
          <button
            className="agent-icon-btn"
            title="Sessions"
            aria-label="Sessions"
            onClick={() => {
              setSessionMenuOpen((o) => !o);
              setMoreMenuOpen(false);
              setAgentMenuOpen(false);
              setModelMenuOpen(false);
              setVariantMenuOpen(false);
            }}
          >
            <IconHistory size={16} />
          </button>
          <button
            className="agent-icon-btn"
            title="More options"
            aria-label="More options"
            aria-expanded={moreMenuOpen}
            onClick={() => {
              setMoreMenuOpen((o) => !o);
              setSessionMenuOpen(false);
              setAgentMenuOpen(false);
              setModelMenuOpen(false);
              setVariantMenuOpen(false);
            }}
          >
            <IconDots size={16} />
          </button>
          {moreMenuOpen && (
            <div className="agent-popover forge-header-popover">
              <button
                className="agent-menu-item forge-menu-row"
                onClick={() => {
                  setMoreMenuOpen(false);
                  void refreshSessions();
                }}
                disabled={loadingSessions}
              >
                <IconRefresh size={14} />
                <span>Refresh sessions</span>
              </button>
              <button
                className="agent-menu-item forge-menu-row"
                onClick={() => {
                  setMoreMenuOpen(false);
                  void request('host_reload_window').catch((error) => {
                    toastStore.show({
                      type: 'error',
                      message: `Could not reload window: ${
                        error instanceof Error ? error.message : String(error)
                      }`,
                      duration: 4000,
                    });
                  });
                }}
              >
                <IconRefresh size={14} />
                <span>Reload window</span>
              </button>
              <button
                className="agent-menu-item forge-menu-row"
                onClick={() => {
                  setFullscreen((value) => !value);
                  setMoreMenuOpen(false);
                }}
              >
                {fullscreen ? <IconMinimize size={14} /> : <IconMaximize size={14} />}
                <span>{fullscreen ? 'Exit fullscreen' : 'Fullscreen'}</span>
              </button>
              <button
                className="agent-menu-item forge-menu-row"
                onClick={() => {
                  setMoreMenuOpen(false);
                  openOpenCodeCenter('overview');
                }}
              >
                <IconSettings size={14} />
                <span>OpenCode Center</span>
              </button>
              {isReady ? (
                <button
                  className="agent-menu-item forge-menu-row"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    void stopAgent();
                  }}
                >
                  <IconX size={14} />
                  <span>Stop server</span>
                </button>
              ) : (
                <button
                  className="agent-menu-item forge-menu-row"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    void ensureAgent();
                  }}
                  disabled={starting}
                >
                  <IconRefresh size={14} />
                  <span>Retry server</span>
                </button>
              )}
            </div>
          )}
        </div>
      </nav>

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
              <h4>Connect MRC Agent</h4>
              <p className="agent-setup-info">
                MRC Agent uses a locally installed <code>opencode</code> server (v2.6+).
              </p>
              {detection && (
                <p className="agent-setup-meta">
                  {detection.available
                    ? `Found ${detection.version ?? 'OpenCode'} at ${detection.binary ?? 'PATH'}`
                    : (detection.error ?? 'OpenCode binary was not found')}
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
                  use OpenCode Center → Integrations/Models, or run <code>opencode auth login</code>
                  , then start the server.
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
          <div className="forge-session-bar">
            <div ref={sessionPickerRef} className="agent-picker agent-session-picker">
              <button
                className="agent-picker-btn"
                onClick={() => {
                  setSessionMenuOpen((open) => !open);
                  setAgentMenuOpen(false);
                  setModelMenuOpen(false);
                  setVariantMenuOpen(false);
                  setMoreMenuOpen(false);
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
                          className={`agent-session-row${session.id === activeSessionId ? ' active' : ''}`}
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
                              {session.time?.updated
                                ? ` · ${relativeTime(session.time.updated)}`
                                : ''}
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

            <div className="agent-subtoolbar-actions">
              <span
                className={`forge-ready-light state-${status.state}`}
                title={`Agent status: ${statusLabel(status.state)}`}
                role="status"
                aria-label={`Agent status: ${statusLabel(status.state)}`}
              />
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

          {activeTab === 'chat' && (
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
                    const payload = (
                      item.payload && typeof item.payload === 'object'
                        ? item.payload
                        : item.item && typeof item.item === 'object'
                          ? item.item
                          : {}
                    ) as Record<string, unknown>;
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
                              onClick={() => void cancelInboxItem(inboxId)}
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
                        messages={item.messages ?? []}
                        active={streaming && index === chatItems.length - 1}
                      />
                    );
                  }
                  const message = item.message;
                  if (!message) return null;
                  return (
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
                        activeSessionId ? (target) => void handleMessageRevert(target) : undefined
                      }
                      onCopy={handleCopyMessage}
                      actionsOpen={
                        messageRole(message) === 'user' && selectedMessageId === message.id
                      }
                      onToggleActions={
                        messageRole(message) === 'user' ? handleToggleMessageActions : undefined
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
                      onResolved={() => markPermissionChangesResolved(permission.id)}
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

              <div className="forge-message-actions">
                <button className="forge-action-btn" onClick={handleExplainChanges}>
                  Explain changes
                </button>
                <button className="forge-action-btn" onClick={handleReviewDiff}>
                  Review diff
                </button>
              </div>
            </div>
          )}

          {activeTab === 'btw' && (
            <div className="forge-tab-panel forge-btw-panel">
              <div className="forge-panel-head">
                <div>
                  <h2 className="forge-panel-title">Ask</h2>
                  <p className="forge-panel-sub">
                    Ask a quick question from this session's context without changing the
                    conversation. Use the composer below — it is isolated until you return to
                    Chat.
                  </p>
                </div>
                <div className="forge-btw-head-actions">
                  <button
                    className="agent-btn secondary"
                    onClick={clearBtwChat}
                    disabled={activeBtwEntries.length === 0}
                    title="Clear side-question chat"
                  >
                    <IconTrash size={12} /> Clear chat
                  </button>
                </div>
              </div>
              <div className="forge-btw-hint">
                <IconCommand size={13} />
                <span>
                  Type your question below or start with <code>/btw</code>. Press Enter to ask.
                </span>
              </div>
              <div className="forge-btw-list" ref={btwListRef}>
                {activeBtwEntries.length === 0 && (
                  <div className="agent-placeholder">
                    Type a quick question in the composer below and press Enter. The answer is
                    generated from this session's context only and is not added to the main chat.
                    Switch back to the Chat tab to resume normally.
                  </div>
                )}
                {activeBtwEntries.map((entry) => (
                  <article className="forge-btw-entry" key={entry.id}>
                    <div className="forge-btw-question">
                      <span className="forge-btw-role">You</span>
                      <div>{entry.question}</div>
                    </div>
                    <div className="forge-btw-answer">
                      <span className="forge-btw-role">Ask</span>
                      {entry.loading ? (
                        <div className="forge-btw-loading">
                          <span className="db-spinner" /> Thinking…
                        </div>
                      ) : entry.error ? (
                        <div className="db-error-banner">
                          <IconAlertTriangle size={14} />
                          <span>{entry.error}</span>
                        </div>
                      ) : (
                        <AgentMarkdown text={entry.answer ?? ''} />
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'changes' && (
            <div className="forge-tab-panel">
              <div className="forge-panel-head">
                <div>
                  <h2 className="forge-panel-title">Change review</h2>
                  <p className="forge-panel-sub">
                    {changeItems.length} file{changeItems.length === 1 ? '' : 's'} changed in this
                    task
                  </p>
                </div>
                <span
                  className={`forge-review-pill${sessionPermissions.length > 0 ? ' pending' : ''}`}
                >
                  {sessionPermissions.length > 0 ? 'Review required' : 'Tracked'}
                </span>
              </div>
              <div className="forge-change-stats">
                <div className="forge-stat">
                  <span className="forge-stat-label">Agent changes</span>
                  <span className="forge-stat-value">
                    {hasChangeStats ? (
                      <>
                        <span className="diff-added">+{changeTotals.additions}</span>{' '}
                        <span className="diff-deleted">-{changeTotals.deletions}</span>
                      </>
                    ) : (
                      '—'
                    )}
                  </span>
                </div>
                <div className="forge-stat-divider" />
                <div className="forge-stat">
                  <span className="forge-stat-label">Files affected</span>
                  <span className="forge-stat-value">{changeItems.length}</span>
                </div>
              </div>
              <div className="forge-change-list">
                {visibleChangeItems.length === 0 && (
                  <div className="agent-placeholder">No file changes detected yet.</div>
                )}
                {visibleChangeItems.map((item) => (
                  <article
                    key={item.id}
                    className="forge-change-item clickable"
                    role="button"
                    tabIndex={0}
                    aria-label={`Open diff for ${item.path}`}
                    onClick={() => void openChangeDiff(item)}
                    onKeyDown={(event) => {
                      if (event.target !== event.currentTarget) return;
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        void openChangeDiff(item);
                      }
                    }}
                  >
                    <div className="forge-change-row">
                      <IconFile size={15} className="forge-file-icon" />
                      <span className="forge-change-path" title={item.path}>
                        {item.path.split(/[\\/]/).pop() || item.path}
                      </span>
                      {item.additions !== undefined && (
                        <span className="diff-added">+{item.additions}</span>
                      )}
                      {item.deletions !== undefined && (
                        <span className="diff-deleted">-{item.deletions}</span>
                      )}
                      <button
                        className="forge-change-chevron"
                        title="Open diff"
                        aria-label={`Open diff for ${item.path}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          void openChangeDiff(item);
                        }}
                      >
                        <IconChevronRight size={14} />
                      </button>
                    </div>
                    <div className="forge-change-sub">{item.path}</div>
                    <div className="forge-change-actions">
                      <button
                        className="agent-link-btn"
                        onClick={(event) => {
                          event.stopPropagation();
                          void openChangeDiff(item);
                        }}
                      >
                        Open diff
                      </button>
                      <button
                        className="agent-link-btn"
                        disabled={resolvingChangeIds.includes(item.id)}
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleAcceptChange(item);
                        }}
                      >
                        {item.permissionId ? 'Accept file' : 'Accept'}
                      </button>
                      {item.permissionId && item.sessionId && (
                        <button
                          className="agent-link-btn danger"
                          disabled={resolvingChangeIds.includes(item.id)}
                          onClick={(event) => {
                            event.stopPropagation();
                            void handleRejectChange(item);
                          }}
                        >
                          Revert
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
              <div className="forge-change-footer">
                <button
                  className="agent-btn secondary"
                  onClick={() => void handleRejectAllChanges()}
                  disabled={sessionPermissions.length === 0 || bulkResolving}
                >
                  Revert all
                </button>
                <button
                  className="agent-btn primary"
                  onClick={() => void handleAcceptAllChanges()}
                  disabled={
                    (changeItems.length === 0 && sessionPermissions.length === 0) || bulkResolving
                  }
                >
                  Accept all changes
                </button>
              </div>
            </div>
          )}

          {activeTab === 'context' && (
            <div className="forge-tab-panel">
              <div className="forge-panel-head">
                <div>
                  <h2 className="forge-panel-title">Context inspector</h2>
                  <p className="forge-panel-sub">Review what the agent can use for this task.</p>
                </div>
              </div>
              <div className="forge-context-card">
                <div className="forge-context-top">
                  <span>Context window</span>
                  <span>{contextPercentLabel}</span>
                </div>
                <div className="forge-context-big">
                  <span>
                    {formatTokenCount(usedTokens)}{' '}
                    <small>
                      /{' '}
                      {contextLimit
                        ? `${formatTokenCount(contextLimit)} tokens`
                        : 'limit unavailable'}
                    </small>
                  </span>
                  <em className={contextHealth.tone} title={contextBreakdown}>
                    {contextHealth.label}
                  </em>
                </div>
                <div className="forge-progress" title={contextBreakdown}>
                  <div
                    className="forge-progress-bar"
                    style={{ width: `${contextPercent ?? 0}%` }}
                  />
                </div>
              </div>
              <div className="forge-context-section">
                <div className="forge-context-section-head">
                  <span>Included sources</span>
                  <button
                    className="agent-link-btn"
                    onClick={() => {
                      setActiveTab('chat');
                      void attachFromDialog();
                    }}
                  >
                    + Add source
                  </button>
                </div>
                <div className="forge-source-list">
                  <div className="forge-source-item">
                    <IconFile size={15} />
                    <div className="forge-source-main">
                      <span>Active session</span>
                      <small>{activeSession?.title || activeSessionId || 'No session'}</small>
                    </div>
                    <span className="forge-source-meta">{conversationMessageCount} msgs</span>
                  </div>
                  <div className="forge-source-item">
                    <IconFile size={15} />
                    <div className="forge-source-main">
                      <span>Open editor tabs</span>
                      <small>
                        {editorState.openFiles.size > 0
                          ? `${editorState.openFiles.size} file(s) open`
                          : 'No open files'}
                      </small>
                    </div>
                    <span className="forge-source-meta">{editorState.openFiles.size}</span>
                  </div>
                  <div className="forge-source-item">
                    <IconAt size={15} />
                    <div className="forge-source-main">
                      <span>Attached files</span>
                      <small>
                        {contextFileNames.length > 0
                          ? contextFileNames.join(', ')
                          : 'No files attached'}
                      </small>
                    </div>
                    <span className="forge-source-meta">{contextFileNames.length}</span>
                  </div>
                  <div className="forge-source-item">
                    <IconTool size={15} />
                    <div className="forge-source-main">
                      <span>Skills</span>
                      <small>
                        {contextSkillNames.length > 0
                          ? contextSkillNames.join(', ')
                          : skills.length > 0
                            ? `${skills.length} available · type @ in prompt to attach`
                            : 'No skills available'}
                      </small>
                    </div>
                    <span className="forge-source-meta">{contextSkillNames.length}</span>
                  </div>
                  <div className="forge-source-item">
                    <IconHistory size={15} />
                    <div className="forge-source-main">
                      <span>Permissions / forms</span>
                      <small>
                        {pendingRequestCount > 0
                          ? `${sessionPermissions.length} permission${
                              sessionPermissions.length === 1 ? '' : 's'
                            } · ${activeForms.length} form${activeForms.length === 1 ? '' : 's'} pending`
                          : 'No pending requests in this session'}
                      </small>
                    </div>
                    {pendingRequestCount > 0 ? (
                      <button
                        className="forge-source-action"
                        onClick={() => setActiveTab('chat')}
                      >
                        Review
                      </button>
                    ) : (
                      <span className="forge-source-meta">0</span>
                    )}
                  </div>
                </div>
              </div>
              <div className="forge-context-section forge-auto-context-card">
                <div className="forge-context-section-head">
                  <span>Automatic context</span>
                </div>
                <label className="forge-toggle-row">
                  <span>Open editor tabs ({editorState.openFiles.size})</span>
                  <input
                    type="checkbox"
                    checked={autoContext.openTabs}
                    onChange={(e) => setAutoContext((c) => ({ ...c, openTabs: e.target.checked }))}
                  />
                </label>
                <label className="forge-toggle-row">
                  <span>Git changes ({gitChangePaths.length})</span>
                  <input
                    type="checkbox"
                    checked={autoContext.gitChanges}
                    onChange={(e) =>
                      setAutoContext((c) => ({ ...c, gitChanges: e.target.checked }))
                    }
                  />
                </label>
                <p className="forge-context-note">
                  Enabled sources are attached to each prompt automatically as files.
                </p>
              </div>
            </div>
          )}

          <div ref={composerRootRef} className="agent-composer forge-composer">
            <div
              className="forge-composer-resize-handle"
              role="separator"
              aria-orientation="horizontal"
              aria-label="Resize prompt box"
              aria-valuemin={COMPOSER_HEIGHT_MIN}
              aria-valuemax={COMPOSER_HEIGHT_MAX}
              aria-valuenow={composerHeight}
              tabIndex={0}
              title="Drag to resize"
              onPointerDown={handleComposerResizePointerDown}
              onPointerMove={handleComposerResizePointerMove}
              onPointerUp={handleComposerResizePointerEnd}
              onPointerCancel={handleComposerResizePointerEnd}
              onDoubleClick={() => setComposerHeight(COMPOSER_HEIGHT_DEFAULT)}
              onKeyDown={handleComposerResizeKeyDown}
            />
            {composerTrigger && !shellMode && (
              <div
                ref={suggestionPopupRef}
                className="agent-popover agent-composer-popover forge-composer-suggestions"
              >
                <div className="agent-command-list">
                  {composerSuggestions.length === 0 && (
                    <div className="agent-popover-empty">
                      {composerTrigger.kind === 'command'
                        ? 'No commands found'
                        : 'No matches yet. Keep typing to search files, skills and agents.'}
                    </div>
                  )}
                  {composerSuggestions.map((item, index) => (
                    <div key={item.key} className="forge-suggestion-row">
                      {(index === 0 || composerSuggestions[index - 1]?.group !== item.group) && (
                        <div className="agent-command-section">{item.group}</div>
                      )}
                      <button
                        type="button"
                        className={`agent-command-item${index === activeSuggestionIndex ? ' active' : ''}`}
                        onMouseDown={(event) => event.preventDefault()}
                        onMouseEnter={() => setSuggestionIndex(index)}
                        onClick={() => selectComposerSuggestion(item)}
                      >
                        <span>
                          <strong>{item.label}</strong>
                          {item.description && <small>{item.description}</small>}
                        </span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="forge-composer-top">
              <div className="forge-composer-top-right">
                <button
                  className="forge-compact-btn"
                  title={btwActive ? 'Compacting is disabled in Ask mode' : 'Compact session'}
                  onClick={() => void compactSession()}
                  disabled={btwActive}
                >
                  Compact
                </button>
                <button
                  type="button"
                  className="forge-context-counter"
                  onClick={() => setActiveTab('context')}
                  title={contextBreakdown}
                >
                  <IconStack2 size={13} />
                  <span>
                    {formatTokenCount(usedTokens)} /{' '}
                    {contextLimit ? formatTokenCount(contextLimit) : '—'}
                  </span>
                </button>
              </div>
            </div>

            <div className={`forge-composer-box${btwActive ? ' btw-isolated' : ''}`}>
              {(attachFiles.length > 0 || attachAgents.length > 0 || attachSkills.length > 0) && (
                <div className="agent-attachment-list composer">
                  {attachFiles.map((file) => (
                    <span className="agent-attachment-chip" key={file.uri}>
                      <IconFile size={12} /> {file.name}
                      <button
                        type="button"
                        title="Remove attachment"
                        onClick={() =>
                          setAttachFiles((current) =>
                            current.filter((item) => item.uri !== file.uri)
                          )
                        }
                      >
                        <IconX size={10} />
                      </button>
                    </span>
                  ))}
                  {attachAgents.map((name) => (
                    <span className="agent-attachment-chip" key={`agent-${name}`}>
                      <IconRobot size={12} /> {name}
                      <button
                        type="button"
                        title="Remove agent"
                        onClick={() =>
                          setAttachAgents((current) => current.filter((item) => item !== name))
                        }
                      >
                        <IconX size={10} />
                      </button>
                    </span>
                  ))}
                  {attachSkills.map((skill) => (
                    <span
                      className="agent-attachment-chip"
                      key={`skill-${skill.id ?? skill.name}`}
                    >
                      {skill.name}
                      <button
                        type="button"
                        title="Remove skill"
                        onClick={() =>
                          setAttachSkills((current) =>
                            current.filter(
                              (item) => (item.id ?? item.name) !== (skill.id ?? skill.name)
                            )
                          )
                        }
                      >
                        <IconX size={10} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <textarea
                ref={composerInputRef}
                value={composer}
                onChange={(event) => {
                  const value = event.target.value;
                  setComposer(value);
                  updateComposerTrigger(value, event.target.selectionStart ?? value.length);
                }}
                onSelect={(event) =>
                  updateComposerTrigger(
                    event.currentTarget.value,
                    event.currentTarget.selectionStart ?? event.currentTarget.value.length
                  )
                }
                onKeyDown={handleComposerKeyDown}
                placeholder={
                  btwActive
                    ? 'Ask a quick side question from this session… (Ask isolated mode)'
                    : shellMode
                      ? 'Run a shell command in the workspace…'
                      : 'Ask MRC to build, debug, refactor... (type / for commands, @ to mention)'
                }
                rows={2}
                style={{ height: `${composerHeight}px` }}
                disabled={sending || btwAsking}
                aria-label={btwActive ? 'Ask side question' : 'Agent prompt'}
                dir={shellMode && !btwActive ? 'ltr' : getTextDirection(composer)}
                lang={shellMode && !btwActive ? 'en' : textLang(composer)}
              />
              <div className="forge-composer-row">
                <div className="forge-composer-tools">
                  <button
                    className="forge-tool-btn"
                    title="Commands (/)"
                    onClick={() => insertComposerTrigger('/')}
                    disabled={shellMode && !btwActive}
                  >
                    <IconCommand size={15} />
                  </button>
                  <button
                    className="forge-tool-btn"
                    title={btwActive ? 'Attachments are disabled in Ask mode' : 'Attach files from disk'}
                    onClick={() => void attachFromDialog()}
                    disabled={shellMode || btwActive}
                  >
                    <IconPaperclip size={15} />
                  </button>
                  <button
                    className="forge-tool-btn"
                    title={btwActive ? 'Mentions are disabled in Ask mode' : 'Mention file, skill or agent (@)'}
                    onClick={() => insertComposerTrigger('@')}
                    disabled={shellMode || btwActive}
                  >
                    <IconAt size={15} />
                  </button>
                  <button
                    className={`forge-tool-btn${shellMode && !btwActive ? ' active' : ''}`}
                    title={btwActive ? 'Shell mode is disabled in Ask mode' : 'Shell mode'}
                    onClick={() => {
                      setShellMode((active) => !active);
                      setComposerTrigger(null);
                    }}
                    disabled={btwActive}
                  >
                    <IconTerminal size={15} />
                  </button>
                  <button
                    className="forge-tool-btn"
                    title="OpenCode Center"
                    onClick={() =>
                      dispatchWindowDetailEvent(WindowEventName.openOpenCodeCenter, {
                        tab: 'commands',
                      })
                    }
                  >
                    <IconSettings size={15} />
                  </button>
                  <span className="forge-composer-hint">
                    {btwActive
                      ? 'Enter to ask · Isolated Ask chat'
                      : shellMode
                        ? 'Enter to run · Shell mode'
                        : 'Enter to send · Shift + Enter for newline'}
                  </span>
                </div>
                <div className="forge-composer-submit">
                  {showStopButton && (
                    <button
                      className="forge-send-btn stop"
                      onClick={() => void abortCurrentSession()}
                      title="Stop agent"
                      aria-label="Stop agent"
                    >
                      <IconPlayerStop size={15} />
                    </button>
                  )}
                  {(!showStopButton || composer.trim().length > 0 || shellMode) && (
                    <button
                      className={`forge-send-btn${showStopButton ? ' queue' : ''}`}
                      onClick={() => void handleSend()}
                      disabled={sending || (btwActive && btwAsking) || !composer.trim()}
                      title={
                        btwActive
                          ? 'Ask side question'
                          : shellMode
                            ? 'Run shell command'
                            : showStopButton
                              ? 'Queue message'
                              : 'Send message'
                      }
                      aria-label={
                        btwActive
                          ? 'Ask side question'
                          : shellMode
                            ? 'Run shell command'
                            : showStopButton
                              ? 'Queue message'
                              : 'Send message'
                      }
                    >
                      {shellMode && !btwActive ? (
                        <IconTerminal size={15} />
                      ) : (
                        <IconArrowUp size={15} />
                      )}
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="forge-composer-footer">
              <div className="forge-composer-footer-left">
                <div ref={modelPickerRef} className="forge-model-picker agent-picker">
                  <button
                    className="forge-model-btn"
                    onClick={() => {
                      if (btwActive) return;
                      setModelMenuOpen((open) => !open);
                      setVariantMenuOpen(false);
                      setAgentMenuOpen(false);
                      setMoreMenuOpen(false);
                      setModelSearch('');
                      void refreshCatalogs();
                    }}
                    disabled={btwActive}
                    aria-expanded={modelMenuOpen}
                    title={btwActive ? 'Model changes are disabled in Ask mode' : 'Model for this session'}
                  >
                    <span className="agent-picker-value">
                      {currentModel?.name ??
                        (activeModel ? activeModel.id : (defaultModel?.name ?? 'Model'))}
                    </span>
                    <IconChevronDown size={13} />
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
                          openOpenCodeCenter('models');
                        }}
                      >
                        <span>Manage models…</span>
                      </button>
                    </div>
                  )}
                </div>
                {modelVariants.length > 0 && (
                  <div ref={effortPickerRef} className="agent-picker forge-effort-picker">
                    <button
                      className="forge-effort-btn"
                      onClick={() => {
                        if (btwActive) return;
                        setVariantMenuOpen((open) => !open);
                        setModelMenuOpen(false);
                        setAgentMenuOpen(false);
                        setMoreMenuOpen(false);
                      }}
                      disabled={btwActive}
                      aria-expanded={variantMenuOpen}
                      title={btwActive ? 'Effort changes are disabled in Ask mode' : 'Reasoning effort'}
                    >
                      <IconBolt size={12} />
                      <span>{activeVariant || 'default'}</span>
                      <IconChevronDown size={11} />
                    </button>
                    {variantMenuOpen && (
                      <div className="agent-popover agent-small-popover forge-effort-popover">
                        {modelVariants.map((variant) => {
                          const value = variant.id ?? variant.name ?? '';
                          if (!value) return null;
                          return (
                            <button
                              key={value}
                              className={`agent-menu-item${value === activeVariant ? ' active' : ''}`}
                              onClick={() => void handleSelectVariant(value)}
                            >
                              <span>{variant.name ?? variant.id ?? value}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
              <div className="forge-composer-footer-right">
                <div
                  ref={agentPickerRef}
                  className="agent-picker agent-agent-picker forge-mode-picker"
                >
                  <button
                    className="forge-mode-btn"
                    onClick={() => {
                      if (btwActive) return;
                      setAgentMenuOpen((open) => !open);
                      setSessionMenuOpen(false);
                      setModelMenuOpen(false);
                      setVariantMenuOpen(false);
                      setMoreMenuOpen(false);
                    }}
                    disabled={btwActive}
                    aria-expanded={agentMenuOpen}
                    title={btwActive ? 'Agent mode changes are disabled in Ask mode' : 'Agent mode for this session'}
                  >
                    <IconAdjustmentsHorizontal size={13} />
                    <span className="forge-mode-label">{modeLabel}</span>
                    <IconChevronDown size={12} />
                  </button>
                  {agentMenuOpen && (
                    <div className="agent-popover agent-small-popover forge-mode-popover">
                      {(agents.length > 0
                        ? agents.filter((agent) => !agent.hidden && agent.id !== 'plan')
                        : [{ id: 'build', name: 'Build' }]
                      ).map((agent) => (
                        <button
                          key={agent.id}
                          className={`agent-menu-item${agent.id === activeProfile.agent ? ' active' : ''}`}
                          onClick={() => {
                            void updateActiveProfile({ agent: agent.id });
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
              </div>
            </div>
          </div>
        </>
      )}

      {activeForm && (
        <FormModal key={activeForm.id} form={activeForm} onClose={() => setActiveForm(null)} />
      )}
    </div>
  );
}
