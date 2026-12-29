import type { AgentMessage, AgentMessagePart, AgentPermission } from '../../stores/agent';
import {
  getFilesFromMetadata,
  getPermissionFiles,
  normalizeResourcePath,
  permissionSessionId,
} from '../../lib/agent/permissions';

export type AgentTabId = 'chat' | 'btw' | 'changes' | 'context' | 'help';

export interface ChangeItem {
  id: string;
  path: string;
  additions?: number;
  deletions?: number;
  status?: string;
  kind: 'permission' | 'edit';
  permissionId?: string;
  sessionId?: string;
  patch?: string;
  sourceKeys: string[];
}

export interface TokenUsage {
  input: number;
  output: number;
  reasoning: number;
  cacheRead: number;
  cacheWrite: number;
  total: number;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function numberValue(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

function lineCount(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined;
  if (!value) return 0;
  const normalized = value.replace(/\r\n/g, '\n');
  return normalized.endsWith('\n')
    ? normalized.split('\n').length - 1
    : normalized.split('\n').length;
}

function contentText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === 'string') return item;
        const record = asRecord(item);
        return typeof record?.text === 'string' ? record.text : '';
      })
      .filter(Boolean)
      .join('\n');
  }
  const record = asRecord(value);
  return typeof record?.text === 'string' ? record.text : '';
}

function inputPath(input: Record<string, unknown> | null): string | null {
  if (!input) return null;
  for (const key of ['filePath', 'file_path', 'path', 'file']) {
    const value = input[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

function shortenPath(path: string, rootPath?: string | null): string {
  const value = path.trim();
  if (!rootPath) return value;
  const root = rootPath.replace(/[\\/]+$/, '');
  if (root && (value.startsWith(`${root}/`) || value.startsWith(`${root}\\`))) {
    return value.slice(root.length + 1);
  }
  return value;
}

function mergePatch(existing: string | undefined, next: string | undefined): string | undefined {
  if (!existing) return next;
  if (!next) return existing;
  if (existing === next) return existing;
  return `${existing}\n${next}`;
}

function synthesizeEditPatch(input: Record<string, unknown>): string | undefined {
  const entries = Array.isArray(input.edits) ? input.edits : [input];
  const lines: string[] = [];
  for (const entry of entries) {
    const record = asRecord(entry);
    if (!record) continue;
    const oldValue = record.oldString ?? record.old_string;
    const newValue = record.newString ?? record.new_string;
    if (typeof oldValue !== 'string' && typeof newValue !== 'string') continue;
    lines.push('@@ @@');
    if (typeof oldValue === 'string' && oldValue) {
      for (const line of oldValue.replace(/\r\n/g, '\n').split('\n')) {
        lines.push(`-${line}`);
      }
    }
    if (typeof newValue === 'string' && newValue) {
      for (const line of newValue.replace(/\r\n/g, '\n').split('\n')) {
        lines.push(`+${line}`);
      }
    }
  }
  return lines.length > 1 ? lines.join('\n') : undefined;
}

function mergeSourceKeys(existing: string[], next: string[]): string[] {
  return Array.from(new Set([...existing, ...next]));
}

export function deriveChanges(
  messages: AgentMessage[],
  permissions: AgentPermission[],
  activeSessionId: string | null,
  rootPath?: string | null
): ChangeItem[] {
  const order: string[] = [];
  const grouped = new Map<string, ChangeItem>();

  function addChange(item: ChangeItem, fallbackKey?: string) {
    const path = shortenPath(item.path, rootPath).replace(/\\/g, '/').replace(/^\.\//, '');
    const normalized: ChangeItem = { ...item, path };
    const key =
      /^Change \d+$/.test(path) && fallbackKey ? `${path}::${fallbackKey}` : path;
    const existing = grouped.get(key);
    if (!existing) {
      grouped.set(key, normalized);
      order.push(key);
      return;
    }
    const sourceKeys = mergeSourceKeys(existing.sourceKeys, normalized.sourceKeys);
    if (existing.kind === 'permission' && normalized.kind === 'edit') {
      const permissionId = existing.permissionId;
      const sessionId = existing.sessionId;
      grouped.set(key, {
        ...normalized,
        id: existing.id,
        permissionId: permissionId ?? normalized.permissionId,
        sessionId: sessionId ?? normalized.sessionId,
        patch: mergePatch(existing.patch, normalized.patch),
        sourceKeys,
      });
      return;
    }
    if (existing.kind === 'edit' && normalized.kind === 'permission') {
      existing.sourceKeys = sourceKeys;
      if (!existing.permissionId) existing.permissionId = normalized.permissionId;
      if (!existing.sessionId) existing.sessionId = normalized.sessionId;
      existing.patch = mergePatch(existing.patch, normalized.patch);
      return;
    }
    if (existing.kind === 'edit' && normalized.kind === 'edit') {
      existing.sourceKeys = sourceKeys;
      if (normalized.additions !== undefined) {
        existing.additions = (existing.additions ?? 0) + normalized.additions;
      }
      if (normalized.deletions !== undefined) {
        existing.deletions = (existing.deletions ?? 0) + normalized.deletions;
      }
      existing.status = normalized.status ?? existing.status;
      existing.patch = mergePatch(existing.patch, normalized.patch);
      return;
    }
    existing.sourceKeys = sourceKeys;
    if (normalized.additions !== undefined) existing.additions = normalized.additions;
    if (normalized.deletions !== undefined) existing.deletions = normalized.deletions;
    existing.status = normalized.status ?? existing.status;
    if (!existing.permissionId) existing.permissionId = normalized.permissionId;
    if (!existing.sessionId) existing.sessionId = normalized.sessionId;
    existing.patch = mergePatch(existing.patch, normalized.patch);
  }

  for (const permission of permissions) {
    const sessionId = permissionSessionId(permission) || activeSessionId || undefined;
    if (activeSessionId && sessionId && sessionId !== activeSessionId) continue;
    const permissionSourceKey = `perm:${permission.id}`;
    const files = getPermissionFiles(permission);
    if (files.length > 0) {
      for (const file of files) {
        addChange(
          {
            id: `perm:${permission.id}:${file.file}`,
            path: file.file,
            additions: file.additions,
            deletions: file.deletions,
            status: file.status ?? 'pending',
            kind: 'permission',
            permissionId: permission.id,
            sessionId,
            patch: file.patch,
            sourceKeys: [permissionSourceKey],
          },
          permission.id
        );
      }
      continue;
    }
    for (const resource of permission.resources ?? []) {
      addChange(
        {
          id: `perm:${permission.id}:${resource}`,
          path: normalizeResourcePath(resource),
          status: permission.action,
          kind: 'permission',
          permissionId: permission.id,
          sessionId,
          sourceKeys: [permissionSourceKey],
        },
        permission.id
      );
    }
  }

  for (const message of messages) {
    const parts = Array.isArray(message.content) ? message.content : [];
    for (const part of parts) {
      if (!part || typeof part !== 'object' || part.type !== 'tool') continue;
      const name = String(part.name ?? '').toLowerCase();
      if (!['edit', 'write', 'patch', 'multiedit', 'apply_patch'].includes(name)) continue;
      const state = asRecord(part.state) ?? {};
      const input = asRecord(state.input) ?? {};
      const path = inputPath(input);
      const metadata = asRecord(state.metadata) ?? {};
      const inputPatch =
        typeof input.patch === 'string'
          ? input.patch
          : typeof input.diff === 'string'
            ? input.diff
            : undefined;
      const metadataWithPatch =
        inputPatch && typeof metadata.diff !== 'string'
          ? { ...metadata, diff: inputPatch }
          : metadata;
      const files = getFilesFromMetadata(metadataWithPatch, path ? [path] : []);
      const fallbackStatus = typeof state.status === 'string' ? state.status : 'changed';

      if (files.length > 0) {
        for (const file of files) {
          const sourceId = `tool:${part.id ?? message.id}:${file.file}`;
          addChange({
            id: sourceId,
            path: file.file,
            additions: file.additions,
            deletions: file.deletions,
            status: file.status ?? fallbackStatus,
            kind: 'edit',
            patch: file.patch,
            sourceKeys: [sourceId],
          });
        }
        continue;
      }

      if (!path) continue;
      let additions: number | undefined;
      let deletions: number | undefined;
      let status = fallbackStatus;
      let patch: string | undefined;

      if (name === 'write') {
        additions = lineCount(input.content);
        deletions = 0;
        status = /created file/i.test(contentText(state.content)) ? 'added' : 'modified';
      } else if (name === 'edit' || name === 'multiedit') {
        patch = synthesizeEditPatch(input);
        if (Array.isArray(input.edits)) {
          let totalAdditions = 0;
          let totalDeletions = 0;
          let found = false;
          for (const entry of input.edits) {
            const record = asRecord(entry);
            if (!record) continue;
            const add = lineCount(record.newString ?? record.new_string);
            const del = lineCount(record.oldString ?? record.old_string);
            if (add === undefined && del === undefined) continue;
            found = true;
            totalAdditions += add ?? 0;
            totalDeletions += del ?? 0;
          }
          if (found) {
            additions = totalAdditions;
            deletions = totalDeletions;
            status = 'modified';
          }
        } else {
          additions = lineCount(input.newString ?? input.new_string);
          deletions = lineCount(input.oldString ?? input.old_string);
          if (additions !== undefined || deletions !== undefined) status = 'modified';
        }
      }

      const sourceId = `tool:${part.id ?? message.id}:${path}`;
      addChange({
        id: sourceId,
        path,
        additions,
        deletions,
        status,
        kind: 'edit',
        patch,
        sourceKeys: [sourceId],
      });
    }
  }

  return order
    .map((key) => grouped.get(key))
    .filter((item): item is ChangeItem => Boolean(item));
}

export type TodoStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled';

export interface TodoItem {
  content: string;
  status: TodoStatus;
  priority?: string;
}

const TODO_STATUSES: TodoStatus[] = ['pending', 'in_progress', 'completed', 'cancelled'];

function parseMaybeJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    return undefined;
  }
}

function normalizeTodoList(value: unknown): TodoItem[] | null {
  const record = asRecord(value);
  const rawList = Array.isArray(record?.todos)
    ? record.todos
    : Array.isArray(record?.items)
      ? record.items
      : Array.isArray(value)
        ? value
        : null;
  if (!rawList) return null;
  const items: TodoItem[] = [];
  for (const entry of rawList) {
    const item = asRecord(entry);
    if (!item) continue;
    const content =
      typeof item.content === 'string'
        ? item.content
        : typeof item.title === 'string'
          ? item.title
          : typeof item.text === 'string'
            ? item.text
            : '';
    if (!content.trim()) continue;
    const rawStatus = typeof item.status === 'string' ? item.status.toLowerCase() : 'pending';
    const status = TODO_STATUSES.includes(rawStatus as TodoStatus)
      ? (rawStatus as TodoStatus)
      : 'pending';
    items.push({
      content,
      status,
      priority: typeof item.priority === 'string' ? item.priority : undefined,
    });
  }
  return items;
}

export function todosFromToolPart(part: AgentMessagePart): TodoItem[] | null {
  if (!part || typeof part !== 'object' || part.type !== 'tool') return null;
  const name = String(part.name ?? '').toLowerCase();
  if (name !== 'todowrite' && name !== 'todo' && name !== 'todos') return null;
  const state = asRecord(part.state) ?? {};
  for (const candidate of [state.input, state.metadata, state.output]) {
    const todos = normalizeTodoList(parseMaybeJson(candidate));
    if (todos) return todos;
  }
  return null;
}

export function deriveTodos(messages: AgentMessage[]): TodoItem[] {
  let latest: TodoItem[] | null = null;
  for (const message of messages) {
    const parts = Array.isArray(message.content) ? message.content : [];
    for (const part of parts) {
      const todos = todosFromToolPart(part as AgentMessagePart);
      if (todos) latest = todos;
    }
  }
  return latest ?? [];
}

export function getMessageTokenUsage(message: AgentMessage): TokenUsage | null {
  const rawTokens =
    asRecord(message.tokens) ?? asRecord(asRecord(message.info)?.tokens);
  if (!rawTokens) return null;
  const cache = asRecord(rawTokens.cache) ?? {};
  const input = numberValue(rawTokens.input);
  const output = numberValue(rawTokens.output);
  const reasoning = numberValue(rawTokens.reasoning);
  const cacheRead = numberValue(cache.read);
  const cacheWrite = numberValue(cache.write);
  const total = input + output + reasoning + cacheRead + cacheWrite;
  if (total <= 0) return null;
  return { input, output, reasoning, cacheRead, cacheWrite, total };
}

export function deriveContextUsage(messages: AgentMessage[]): TokenUsage | null {
  let latest: TokenUsage | null = null;
  for (const message of messages) {
    const role = String(message.type ?? message.role ?? '').toLowerCase();
    if (role && role !== 'assistant' && role !== 'model') continue;
    const usage = getMessageTokenUsage(message);
    if (usage) latest = usage;
  }
  return latest;
}

export function formatTokenCount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (value >= 100_000) return `${Math.round(value / 1000)}k`;
  if (value >= 1000) return `${(value / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(Math.round(value));
}
