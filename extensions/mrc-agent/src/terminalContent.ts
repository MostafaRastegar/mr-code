import { createHash } from 'node:crypto';

export interface TerminalInfo {
  id: string;
  name: string;
  active: boolean;
}

export interface TerminalReadOptions {
  terminalId?: string;
  maxLines: number;
  includeSelection: boolean;
}

export interface TerminalContentSnapshot {
  available: boolean;
  source: string;
  id?: string;
  name?: string;
  active?: boolean;
  content: string;
  selection: string;
  truncated: boolean;
  lineCount: number;
  totalLines: number;
  cols?: number;
  rows?: number;
  terminals: TerminalInfo[];
  error?: string;
}

export interface TerminalBridgeDescriptor {
  port: number;
  token: string;
  workspaceRoot: string | null;
  pid: number;
}

export const TERMINAL_DEFAULT_MAX_LINES = 200;
export const TERMINAL_MAX_LINES = 2000;

export function clampTerminalMaxLines(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return TERMINAL_DEFAULT_MAX_LINES;
  return Math.min(TERMINAL_MAX_LINES, Math.max(1, Math.floor(numeric)));
}

export function normalizeTerminalOptions(args: Record<string, unknown> = {}): TerminalReadOptions {
  const terminalId =
    typeof args.terminalId === 'string' && args.terminalId.trim()
      ? args.terminalId.trim()
      : undefined;
  return {
    ...(terminalId ? { terminalId } : {}),
    maxLines: clampTerminalMaxLines(args.maxLines),
    includeSelection: args.includeSelection !== false,
  };
}

function normalizeTerminalInfo(value: unknown): TerminalInfo | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== 'string' || !record.id) return null;
  return {
    id: record.id,
    name: typeof record.name === 'string' && record.name ? record.name : record.id,
    active: Boolean(record.active),
  };
}

export function normalizeTerminalSnapshot(
  raw: unknown,
  fallbackError = 'Live terminal content is unavailable.'
): TerminalContentSnapshot {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      available: false,
      source: 'mrcode',
      content: '',
      selection: '',
      truncated: false,
      lineCount: 0,
      totalLines: 0,
      terminals: [],
      error: fallbackError,
    };
  }
  const record = raw as Record<string, unknown>;
  const terminals = Array.isArray(record.terminals)
    ? record.terminals
        .map(normalizeTerminalInfo)
        .filter((item): item is TerminalInfo => Boolean(item))
    : [];
  const content = typeof record.content === 'string' ? record.content : '';
  const selection = typeof record.selection === 'string' ? record.selection : '';
  const cols = typeof record.cols === 'number' ? record.cols : undefined;
  const rows = typeof record.rows === 'number' ? record.rows : undefined;
  return {
    available: Boolean(record.available),
    source: typeof record.source === 'string' ? record.source : 'mrcode',
    ...(typeof record.id === 'string' ? { id: record.id } : {}),
    ...(typeof record.name === 'string' ? { name: record.name } : {}),
    ...(typeof record.active === 'boolean' ? { active: record.active } : {}),
    content,
    selection,
    truncated: Boolean(record.truncated),
    lineCount:
      typeof record.lineCount === 'number'
        ? record.lineCount
        : content
          ? content.split('\n').length
          : 0,
    totalLines:
      typeof record.totalLines === 'number'
        ? record.totalLines
        : content
          ? content.split('\n').length
          : 0,
    ...(cols !== undefined ? { cols } : {}),
    ...(rows !== undefined ? { rows } : {}),
    terminals,
    ...(typeof record.error === 'string' && record.error ? { error: record.error } : {}),
  };
}

export function normalizeWorkspaceKey(workspaceRoot: string | null): string {
  if (!workspaceRoot) return 'global';
  const normalized = workspaceRoot.replace(/\\/g, '/').replace(/\/+$/, '');
  return createHash('sha256').update(normalized || '/').digest('hex').slice(0, 16);
}

export function terminalBridgeFileName(
  workspaceRoot: string | null,
  variant?: 'vscode'
): string {
  const suffix = variant ? `-${variant}` : '';
  return `.mrc-agent-terminal-${normalizeWorkspaceKey(workspaceRoot)}${suffix}.json`;
}

export function parseTerminalBridgeDescriptor(raw: string): TerminalBridgeDescriptor | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;
    const port = typeof parsed.port === 'number' ? parsed.port : Number(parsed.port);
    const token = typeof parsed.token === 'string' ? parsed.token : '';
    const pid = typeof parsed.pid === 'number' ? parsed.pid : Number(parsed.pid);
    if (!Number.isInteger(port) || port <= 0 || port > 65535 || !token || !Number.isInteger(pid)) {
      return null;
    }
    const workspaceRoot =
      typeof parsed.workspaceRoot === 'string' ? parsed.workspaceRoot : null;
    return { port, token, workspaceRoot, pid };
  } catch {
    return null;
  }
}
