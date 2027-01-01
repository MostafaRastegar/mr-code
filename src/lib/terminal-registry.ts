export interface TerminalBufferLines {
  lines: string[];
  totalLines: number;
  truncated: boolean;
}

export interface TerminalRegistryEntry {
  id: string;
  name?: string;
  getBufferLines(maxLines: number): TerminalBufferLines;
  getSelection(): string;
  getSize(): { cols: number; rows: number };
}

export interface TerminalInfo {
  id: string;
  name: string;
  active: boolean;
}

export interface TerminalContentRequest {
  terminalId?: string | null;
  maxLines?: number | null;
  includeSelection?: boolean | null;
}

export interface TerminalContentResult {
  available: boolean;
  source: 'mrcode';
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

const entries = new Map<string, TerminalRegistryEntry>();
let activeTerminalId: string | null = null;

export const TERMINAL_CONTENT_DEFAULT_LINES = 200;
export const TERMINAL_CONTENT_MAX_LINES = 2000;

export function clampTerminalMaxLines(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return TERMINAL_CONTENT_DEFAULT_LINES;
  return Math.min(TERMINAL_CONTENT_MAX_LINES, Math.max(1, Math.floor(numeric)));
}

function terminalName(entry: TerminalRegistryEntry): string {
  return entry.name?.trim() || entry.id;
}

export function listTerminals(): TerminalInfo[] {
  return Array.from(entries.values()).map((entry) => ({
    id: entry.id,
    name: terminalName(entry),
    active: entry.id === activeTerminalId,
  }));
}

export function registerTerminal(entry: TerminalRegistryEntry): () => void {
  entries.set(entry.id, entry);
  if (!activeTerminalId) activeTerminalId = entry.id;
  return () => {
    if (entries.get(entry.id) !== entry) return;
    entries.delete(entry.id);
    if (activeTerminalId === entry.id) {
      activeTerminalId = entries.size > 0 ? Array.from(entries.keys())[0] : null;
    }
  };
}

export function updateTerminalName(id: string, name: string): void {
  const entry = entries.get(id);
  if (!entry) return;
  entry.name = name;
}

export function setActiveTerminalId(id: string | null): void {
  if (id && entries.has(id)) {
    activeTerminalId = id;
    return;
  }
  if (!id) {
    activeTerminalId = null;
    return;
  }
  activeTerminalId = entries.has(id) ? id : activeTerminalId;
}

export function getActiveTerminalId(): string | null {
  return activeTerminalId;
}

export function getTerminalContent(
  request: TerminalContentRequest = {}
): TerminalContentResult {
  const terminals = listTerminals();
  const requestedId =
    typeof request.terminalId === 'string' && request.terminalId.trim()
      ? request.terminalId.trim()
      : null;
  const entry =
    (requestedId ? entries.get(requestedId) : undefined) ??
    (requestedId ? undefined : activeTerminalId ? entries.get(activeTerminalId) : undefined) ??
    (requestedId ? undefined : entries.values().next().value as TerminalRegistryEntry | undefined);

  if (!entry) {
    return {
      available: false,
      source: 'mrcode',
      content: '',
      selection: '',
      truncated: false,
      lineCount: 0,
      totalLines: 0,
      terminals,
      error: requestedId
        ? `Terminal not found: ${requestedId}`
        : 'No terminal is open in MRCode.',
    };
  }

  const maxLines = clampTerminalMaxLines(request.maxLines);
  const buffer = entry.getBufferLines(maxLines);
  const selection =
    request.includeSelection === false ? '' : (entry.getSelection?.() ?? '').replace(/\s+$/, '');
  const size = entry.getSize?.();

  return {
    available: true,
    source: 'mrcode',
    id: entry.id,
    name: terminalName(entry),
    active: entry.id === activeTerminalId,
    content: buffer.lines.join('\n'),
    selection,
    truncated: buffer.truncated,
    lineCount: buffer.lines.length,
    totalLines: buffer.totalLines,
    ...(size ? { cols: size.cols, rows: size.rows } : {}),
    terminals,
  };
}

export function clearTerminalRegistry(): void {
  entries.clear();
  activeTerminalId = null;
}
