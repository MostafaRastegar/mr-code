'use client';

import {
  type AgentMessage,
  type AgentMessagePart,
  type AgentPermission,
  type AgentSession,
} from '../../stores/agent';
import type { AgentModelRef, OpenCodeModel, OpenCodeSkill } from '../../lib/agent/api';
import { getPermissionFiles, getPermissionTargetPaths, languageForPath } from '../../lib/agent/permissions';
import { parsePatchToSides } from '../../lib/agent/permissions';
import { getTextDirection, textLang } from '../../lib/agent/text-direction';
import type { ChangeItem, AgentTabId } from './projections';

export interface AgentProfile {
  agent: string;
  model: AgentModelRef | null;
}

export interface BtwEntry {
  id: string;
  question: string;
  answer?: string;
  error?: string;
  loading: boolean;
  createdAt: number;
}

export interface ComposerTrigger {
  kind: 'command' | 'mention';
  query: string;
  start: number;
  end: number;
}

export interface ComposerSuggestion {
  key: string;
  group: string;
  kind: 'builtin' | 'command' | 'agent' | 'skill' | 'file' | 'directory' | 'terminal';
  name: string;
  label: string;
  description?: string;
  path?: string;
  skill?: OpenCodeSkill;
}

export interface ComposerMentionEntry {
  path: string;
  directory: boolean;
}

export interface ComposerAttachment {
  uri: string;
  name: string;
  directory?: boolean;
}

export interface ChatItem {
  key: string;
  kind: 'message' | 'activity';
  message?: AgentMessage;
  messages?: AgentMessage[];
}

export interface ActivitySummary {
  label: string;
  meta?: string;
  running: boolean;
  toolCount: number;
  reasoningCount: number;
}

export const COMPOSER_HEIGHT_DEFAULT = 64;
export const COMPOSER_HEIGHT_MIN = 48;
export const COMPOSER_HEIGHT_MAX = 320;
export const DRAFT_SESSION_KEY = '__draft__';

export const BUILTIN_COMMANDS = [
  { name: 'new', label: 'New session', description: 'Start a new agent session' },
  { name: 'btw', label: 'Ask (/btw)', description: 'Ask a quick side question without changing the conversation' },
  { name: 'terminal', label: 'Add terminal output', description: 'Insert the live output of the active integrated terminal into the prompt' },
  { name: 'compact', label: 'Compact session', description: 'Compact the current session context' },
  { name: 'fork', label: 'Fork session', description: 'Create a copy of the current session' },
  { name: 'abort', label: 'Stop run', description: 'Stop the current agent run' },
  { name: 'center', label: 'OpenCode Center', description: 'Open settings and management center' },
] as const;

export type InstallPlatform = 'linux' | 'macos' | 'windows';

export interface InstallCommandOption {
  id: string;
  label: string;
  command: string;
  platforms: InstallPlatform[];
  tool: string;
}

export const OPENCODE_HOME_URL = 'https://opencode.ai/';

export const OPENCODE_INSTALL_COMMANDS: InstallCommandOption[] = [
  {
    id: 'script',
    label: 'Install script',
    command: 'curl -fsSL https://opencode.ai/v2/install | bash',
    platforms: ['linux', 'macos'],
    tool: 'curl',
  },
  {
    id: 'npm',
    label: 'npm',
    command: 'npm install -g @opencode/cli',
    platforms: ['linux', 'macos', 'windows'],
    tool: 'npm',
  },
  {
    id: 'bun',
    label: 'Bun',
    command: 'bun install -g --trust @opencode/cli',
    platforms: ['linux', 'macos', 'windows'],
    tool: 'bun',
  },
  {
    id: 'brew',
    label: 'Homebrew',
    command: 'brew install anomalyco/tap/opencode-v2',
    platforms: ['linux', 'macos'],
    tool: 'brew',
  },
  {
    id: 'paru',
    label: 'Arch (paru)',
    command: 'paru -S opencode-beta',
    platforms: ['linux'],
    tool: 'paru',
  },
];

export function detectInstallPlatform(
  source: string = typeof navigator !== 'undefined'
    ? `${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`
    : ''
): InstallPlatform {
  const value = source.toLowerCase();
  if (value.includes('win')) return 'windows';
  if (value.includes('mac') || value.includes('darwin')) return 'macos';
  return 'linux';
}

export function installCommandsForPlatform(platform: InstallPlatform): InstallCommandOption[] {
  return OPENCODE_INSTALL_COMMANDS.filter((option) => option.platforms.includes(platform));
}

export interface QuickGuideItem {
  label: string;
  description: string;
}

export interface QuickGuideSection {
  title: string;
  items: QuickGuideItem[];
}

export interface MrcWorkflowCommand {
  name: string;
  description: string;
  agent: 'build' | 'plan';
}

export const MRC_WORKFLOW_COMMANDS: MrcWorkflowCommand[] = [
  {
    name: 'mrc-debug',
    description:
      'Investigate a bug in the selected code or file, find the root cause, fix it, and verify the fix',
    agent: 'build',
  },
  {
    name: 'mrc-deep-plan',
    description:
      'Produce a detailed ordered implementation plan with risks and validation steps without editing files',
    agent: 'plan',
  },
  {
    name: 'mrc-explain',
    description:
      'Explain the selected code or file clearly — behavior, data flow, interfaces, and edge cases — without editing',
    agent: 'plan',
  },
  {
    name: 'mrc-fix',
    description:
      'Fix type, lint, or runtime errors in the selected code or file with the smallest correct change and verify it',
    agent: 'build',
  },
  {
    name: 'mrc-refactor',
    description:
      'Refactor the selected code or file while preserving behavior, then verify with checks or tests',
    agent: 'build',
  },
  {
    name: 'mrc-review',
    description:
      'Review the selected code or file for correctness, regressions, security, performance, and missing tests without modifying files',
    agent: 'plan',
  },
];

export const QUICK_GUIDE_SECTIONS: QuickGuideSection[] = [
  {
    title: 'Tabs',
    items: [
      { label: 'Chat', description: 'Main conversation with the selected agent.' },
      {
        label: 'Ask',
        description: 'Isolated side question (/btw). Does not change chat history.',
      },
      {
        label: 'Changes',
        description: 'Review and accept or reject file edits and permission requests.',
      },
      {
        label: 'Context',
        description: 'Token usage, attached files, skills, and auto-context.',
      },
      {
        label: 'Todos',
        description: 'Latest todo list with progress, statuses, priorities, and details.',
      },
      {
        label: 'Help',
        description: 'This guide plus the OpenCode connection setup steps.',
      },
    ],
  },
  {
    title: 'MRC slash commands',
    items: [
      ...BUILTIN_COMMANDS.map((command) => ({
        label: `/${command.name}`,
        description: `${command.label} — ${command.description}`,
      })),
    ],
  },
  {
    title: 'MRC workflow commands (mrc-*)',
    items: MRC_WORKFLOW_COMMANDS.map((command) => ({
      label: `/${command.name}`,
      description: `${command.description} — ${command.agent} agent`,
    })),
  },
  {
    title: 'Mentions & shortcuts',
    items: [
      {
        label: '@agent / @skill / @file / @terminal',
        description:
          'Attach an agent, skill, workspace file, or the live output of the active terminal to the prompt.',
      },
      {
        label: 'Tab / Shift+Tab',
        description: 'Cycle the agent mode (in the Ask tab, cycles the Ask agent).',
      },
      { label: '↑', description: 'At an empty prompt, recall the previous prompt.' },
      { label: 'Esc', description: 'Stop the current run.' },
    ],
  },
];

export function cloneModelRef(model: AgentModelRef | null | undefined): AgentModelRef | null {
  if (!model || typeof model.id !== 'string' || !model.id) return null;
  if (typeof model.providerID !== 'string' || !model.providerID) return null;
  return model.variant
    ? { id: model.id, providerID: model.providerID, variant: model.variant }
    : { id: model.id, providerID: model.providerID };
}

export function sameModelRef(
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

export function modelRefFromOpenCodeModel(model: OpenCodeModel | null | undefined): AgentModelRef | null {
  if (!model) return null;
  const providerID =
    model.providerID ?? (model.id.includes('/') ? model.id.split('/')[0] : '');
  const id = model.modelID ?? model.id;
  return cloneModelRef({ id, providerID });
}

export function normalizeStoredModel(value: unknown): AgentModelRef | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  return cloneModelRef({
    id: typeof record.id === 'string' ? record.id : '',
    providerID: typeof record.providerID === 'string' ? record.providerID : '',
    variant: typeof record.variant === 'string' ? record.variant : undefined,
  });
}

export function normalizeStoredProfile(value: unknown, fallbackAgent: string): AgentProfile {
  const record =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const storedAgent =
    typeof record.agent === 'string' && record.agent ? record.agent : fallbackAgent;
  return {
    agent: storedAgent,
    model: normalizeStoredModel(record.model),
  };
}

export function cloneAgentProfile(profile: AgentProfile): AgentProfile {
  return { agent: profile.agent, model: cloneModelRef(profile.model) };
}

export function readStoredTabProfiles(): Record<string, AgentProfile> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem('forge-agent-tab-profiles');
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

export function clampComposerHeight(value: number): number {
  const viewportMax =
    typeof window === 'undefined'
      ? COMPOSER_HEIGHT_MAX
      : Math.max(
          COMPOSER_HEIGHT_MIN,
          Math.min(COMPOSER_HEIGHT_MAX, Math.round(window.innerHeight * 0.45))
        );
  return Math.round(Math.min(viewportMax, Math.max(COMPOSER_HEIGHT_MIN, value)));
}

export function resolveChangeFilePath(path: string, rootPath: string | null): string | null {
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

export function statusLabel(state: string): string {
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

export function extractText(value: unknown): string {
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

export function messageCopyText(message: AgentMessage): string {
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

export function messageRole(message: AgentMessage): 'user' | 'assistant' {
  if (message.type === 'user' || message.role === 'user') return 'user';
  if (message.role === 'assistant' || message.type === 'assistant') return 'assistant';
  return 'assistant';
}

export function messageRetryError(message: AgentMessage): string | null {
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

export function shouldShowRetryAction(options: {
  activeSessionId: string | null;
  streaming: boolean;
  sending: boolean;
  sessionBusy: boolean;
  recoveryReason?: string | null;
  hasRetryError: boolean;
  lastConversationRole?: 'user' | 'assistant' | null;
}): boolean {
  if (
    !options.activeSessionId ||
    options.streaming ||
    options.sending ||
    options.sessionBusy
  ) {
    return false;
  }
  if (options.recoveryReason) return true;
  if (options.hasRetryError) return true;
  return options.lastConversationRole === 'user';
}

export function isPlanAgentId(agentId?: string | null): boolean {
  return (agentId ?? '').trim().toLowerCase() === 'plan';
}

export function shouldOfferPlanContinue(options: {
  hasActiveSession: boolean;
  agentId?: string | null;
  streaming: boolean;
  sending: boolean;
  sessionBusy: boolean;
  hasAssistantText: boolean;
}): boolean {
  return (
    options.hasActiveSession &&
    isPlanAgentId(options.agentId) &&
    options.hasAssistantText &&
    !options.streaming &&
    !options.sending &&
    !options.sessionBusy
  );
}

export function toolSummary(part: AgentMessagePart): string {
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

export function toolStatus(part: AgentMessagePart): string {
  const status = part.state?.status;
  return typeof status === 'string' && status ? status : 'pending';
}

export function renderToolOutput(output: unknown): string {
  if (typeof output === 'string') return output;
  if (output === undefined || output === null) return '';
  try {
    return JSON.stringify(output, null, 2);
  } catch {
    return String(output);
  }
}

export function permissionHeading(action: string): string {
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

export function comparablePath(path: string): string {
  return path.replace(/\\/g, '/');
}

export function deriveSessionAttachmentInfo(messages: AgentMessage[]): {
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

export function toolContentText(part: AgentMessagePart): string {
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

export function relativeTime(timestamp?: number): string {
  if (!timestamp) return '';
  const diff = Date.now() - timestamp;
  if (diff < 60_000) return 'now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h`;
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)}d`;
  return new Date(timestamp).toLocaleDateString();
}

export function pathToFileUri(path: string): string {
  const normalized = path.replace(/\\/g, '/');
  const encoded = normalized
    .split('/')
    .map((part, index) =>
      index === 0 && /^[A-Za-z]:$/.test(part) ? part : encodeURIComponent(part)
    )
    .join('/');
  return normalized.startsWith('/') ? `file://${encoded}` : `file:///${encoded}`;
}

export function fileNameFromPath(path: string): string {
  const normalized = path.replace(/\\/g, '/').replace(/\/+$/, '');
  const parts = normalized.split('/');
  return parts[parts.length - 1] || normalized;
}

export function buildFileAttachment(
  path: string,
  rootPath: string | null,
  options?: { directory?: boolean }
): ComposerAttachment | null {
  const trimmed = path.trim();
  if (!trimmed) return null;
  const normalizedInput = trimmed.replace(/\\/g, '/');
  const isAbsolute =
    normalizedInput.startsWith('/') || /^[A-Za-z]:\//.test(normalizedInput);
  const directory = options?.directory ?? normalizedInput.endsWith('/');
  const normalizedRoot = rootPath ? rootPath.replace(/\\/g, '/').replace(/\/+$/, '') : '';
  let absolute = isAbsolute
    ? normalizedInput
    : normalizedRoot
      ? `${normalizedRoot}/${normalizedInput.replace(/^\/+/, '')}`
      : normalizedInput;
  if (directory) {
    if (!absolute.endsWith('/')) absolute = `${absolute}/`;
  } else {
    absolute = absolute.replace(/\/+$/, '') || '/';
  }
  const name = fileNameFromPath(absolute);
  return {
    uri: pathToFileUri(absolute),
    name,
    ...(directory ? { directory: true } : {}),
  };
}

export interface AgentActionDiagnostic {
  line?: number;
  column?: number;
  endLine?: number;
  endColumn?: number;
  severity?: number;
  message?: string;
  source?: string;
  code?: string | number;
}

export interface AgentActionPayload {
  action?: string;
  command?: string;
  skill?: string;
  path?: string;
  text?: string;
  languageId?: string;
  startLine?: number;
  endLine?: number;
  scope?: 'selection' | 'file';
  diagnostics?: AgentActionDiagnostic[];
  terminal?: TerminalComposerSnapshot;
}

export interface TerminalComposerSnapshot {
  available?: boolean;
  source?: string;
  id?: string;
  name?: string;
  active?: boolean;
  content?: string;
  selection?: string;
  truncated?: boolean;
  lineCount?: number;
  totalLines?: number;
  terminals?: Array<{ id: string; name: string; active?: boolean }>;
  error?: string;
}

const DIAGNOSTIC_SEVERITY_LABELS: Record<number, string> = {
  0: 'error',
  1: 'warning',
  2: 'info',
  3: 'hint',
};

export const AGENT_ACTION_FALLBACK_COMMANDS: Record<string, string> = {
  'mrc-fix':
    'Fix the reported type, lint, or runtime errors in the target below. Find the root cause, make the smallest correct change, and verify it with the nearest relevant check or test.',
  'mrc-explain':
    'Explain the target below clearly, covering behavior, data flow, interfaces, and edge cases. Do not edit files.',
  'mrc-review':
    'Review the target below for correctness, security, performance, and missing tests. Report findings ordered by severity with file:line references. Do not edit files.',
  'mrc-refactor':
    'Refactor the target below to improve clarity and structure while preserving behavior. Validate with relevant checks or tests.',
  'mrc-debug':
    'Investigate the bug in the target below, identify its root cause, fix it, and verify the fix.',
  'mrc-deep-plan':
    'Produce a detailed, ordered implementation plan for the target below with affected files, risks, and validation steps. Do not edit files.',
};

export function formatDiagnosticLine(diagnostic: AgentActionDiagnostic): string {
  const line = typeof diagnostic.line === 'number' ? diagnostic.line : 0;
  const column = typeof diagnostic.column === 'number' ? diagnostic.column : 0;
  const severity =
    typeof diagnostic.severity === 'number'
      ? (DIAGNOSTIC_SEVERITY_LABELS[diagnostic.severity] ?? 'diagnostic')
      : 'diagnostic';
  const source = diagnostic.source ? ` [${diagnostic.source}]` : '';
  const code =
    diagnostic.code !== undefined && diagnostic.code !== null && diagnostic.code !== ''
      ? ` (${String(diagnostic.code)})`
      : '';
  const message = (diagnostic.message ?? '').replace(/\s+/g, ' ').trim();
  return `- ${line}:${column} ${severity}${source}${code}: ${message}`;
}

export function insertWorkflowCommandText(
  composer: string,
  command: string,
  start?: number | null,
  end?: number | null
): { text: string; cursor: number } {
  const safeStart = Math.max(0, Math.min(start ?? composer.length, composer.length));
  const safeEnd = Math.max(safeStart, Math.min(end ?? safeStart, composer.length));
  const before = composer.slice(0, safeStart);
  const after = composer.slice(safeEnd);
  const prefix = before.length > 0 && !/\s$/.test(before) ? ' ' : '';
  const suffix = after.length > 0 && /^\s/.test(after) ? '' : ' ';
  const insertion = `${prefix}/${command}${suffix}`;
  return {
    text: before + insertion + after,
    cursor: safeStart + insertion.length,
  };
}

export function formatAgentActionComposerPrompt(payload: AgentActionPayload): string {
  const action = typeof payload.action === 'string' ? payload.action : 'fix';
  const command =
    typeof payload.command === 'string' && payload.command
      ? payload.command
      : `mrc-${action}`;
  const path = typeof payload.path === 'string' ? payload.path : '';
  const scope =
    payload.scope === 'selection' || (payload.text && payload.text.length > 0)
      ? 'selection'
      : 'file';
  const lines: string[] = [`/${command}`];
  if (path) {
    const lineRange =
      scope === 'selection' &&
      typeof payload.startLine === 'number' &&
      typeof payload.endLine === 'number'
        ? ` (lines ${payload.startLine}-${payload.endLine})`
        : '';
    lines.push(`Target: \`${path}\`${lineRange}`);
  }
  if (scope === 'file') {
    lines.push('Scope: the entire target file is attached to this request.');
  }
  const diagnostics = Array.isArray(payload.diagnostics) ? payload.diagnostics : [];
  if (diagnostics.length > 0) {
    lines.push(`Diagnostics (${diagnostics.length}):`);
    for (const diagnostic of diagnostics) {
      lines.push(formatDiagnosticLine(diagnostic));
    }
  } else {
    lines.push('Diagnostics: none reported by the editor for this target.');
  }
  if (scope === 'selection' && typeof payload.text === 'string' && payload.text.length > 0) {
    lines.push(formatSelectionForComposer(undefined, payload.text, payload.languageId));
  }
  return lines.join('\n');
}

export function formatFencedBlock(text: string, language = 'text'): string {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\n+$/, '');
  const longestBacktickRun = Math.max(
    0,
    ...(normalized.match(/`+/g) ?? []).map((run) => run.length)
  );
  const fence = '`'.repeat(Math.max(3, longestBacktickRun + 1));
  return `${fence}${language}\n${normalized}\n${fence}`;
}

export function formatSelectionForComposer(
  path: string | undefined,
  text: string,
  languageId?: string
): string {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\n+$/, '');
  const language = (languageId ?? '').trim();
  const header = path ? `From \`${path}\`:\n` : '';
  return `${header}${formatFencedBlock(normalized, language)}`;
}

export function formatTerminalReference(snapshot: TerminalComposerSnapshot): string {
  if (!snapshot.available) return '';
  const name = snapshot.name?.trim();
  const label = name ? `Active terminal \`${name}\`` : 'The active terminal';
  return `${label} is available live. Use the \`read_terminal\` tool to inspect its output (pass \`waitSeconds\` to wait for new output).`;
}

export function formatTerminalComposerBlock(snapshot: TerminalComposerSnapshot): string {
  const content = (snapshot.content ?? '').replace(/\r\n/g, '\n').replace(/\n+$/, '');
  const selection = (snapshot.selection ?? '').replace(/\r\n/g, '\n').replace(/\n+$/, '');
  if (!content.trim() && !selection.trim()) return '';
  const name = snapshot.name?.trim();
  const label = name ? `Terminal \`${name}\`` : 'Terminal';
  const active = snapshot.active ? ' · active' : '';
  const truncated = snapshot.truncated ? ' (truncated)' : '';
  const lines = [`Current terminal output from ${label}${active}${truncated}:`];
  if (content.trim()) lines.push(formatFencedBlock(content, 'text'));
  if (selection.trim()) {
    lines.push('Selected terminal text:');
    lines.push(formatFencedBlock(selection, 'text'));
  }
  return lines.join('\n');
}

const TERMINAL_MENTION_PATTERN = /(^|\s)@terminal(?=\s|$)/g;

export function hasTerminalMention(text: string): boolean {
  return /(^|\s)@terminal(?=\s|$)/.test(text);
}

export function replaceTerminalMentions(text: string, block: string): string {
  return text.replace(TERMINAL_MENTION_PATTERN, (_match, prefix: string) => `${prefix}${block}`);
}

export function extractSearchPath(item: unknown): string {
  return extractSearchEntry(item)?.path ?? '';
}

export function extractSearchEntry(
  item: unknown,
  fallbackDirectory = false
): ComposerMentionEntry | null {
  if (typeof item === 'string') {
    if (!item) return null;
    const directory = fallbackDirectory || item.endsWith('/');
    return { path: directory && !item.endsWith('/') ? `${item}/` : item, directory };
  }
  const record = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
  const raw = record.path ?? record.file ?? record.uri ?? record.absolute ?? record.relative;
  if (typeof raw !== 'string' || !raw) return null;
  const directory =
    fallbackDirectory || record.type === 'directory' || raw.endsWith('/');
  return { path: directory && !raw.endsWith('/') ? `${raw}/` : raw, directory };
}

export function isSessionBusy(session: AgentSession): boolean {
  const busy = session.time?.busy ?? 0;
  const idle = session.time?.idle ?? 0;
  return busy > idle;
}

export function messageLabel(type: string): string {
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

export function summarizeActivityParts(parts: AgentMessagePart[]): ActivitySummary {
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

export function activityPartsFromMessages(messages: AgentMessage[]): AgentMessagePart[] {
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

export function messageHasRunningBackground(message: AgentMessage): boolean {
  const parts = Array.isArray(message.content) ? (message.content as AgentMessagePart[]) : [];
  return summarizeActivityParts(parts).running;
}

export function hasVisibleText(message: AgentMessage): boolean {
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

export function isActivityMessage(message: AgentMessage): boolean {
  const type = String(message.type ?? message.role ?? '').toLowerCase();
  if (type === 'user' || message.role === 'user') return false;
  if (type === 'assistant' || message.role === 'assistant') {
    return !hasVisibleText(message);
  }
  return true;
}

export function buildChatItems(messages: AgentMessage[]): ChatItem[] {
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
