import type { JsonValue, QueryColumn } from '../../../shared/types';
import { rpc } from '../rpc';

export interface TextFileTarget {
  title?: string;
  filters?: Array<{ name: string; extensions: string[] }>;
}

export async function saveTextFile(
  filename: string,
  content: string,
  options?: TextFileTarget
): Promise<boolean> {
  const saved = await rpc.request<string | null>('dialog.saveFile', {
    filename,
    content,
    title: options?.title,
    filters: options?.filters,
  });
  return Boolean(saved);
}

export async function openTextFile(
  options?: TextFileTarget
): Promise<{ name: string; path: string; content: string } | null> {
  return rpc.request<{ name: string; path: string; content: string } | null>('dialog.openTextFile', {
    title: options?.title,
    filters: options?.filters,
  });
}

export function downloadText(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to legacy path
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

function csvCell(value: JsonValue | undefined): string {
  if (value === null || value === undefined) return '';
  const text = typeof value === 'string' ? value : typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

export function toCsv(columns: string[], rows: JsonValue[][]): string {
  const lines = [columns.map((name) => csvCell(name)).join(',')];
  for (const row of rows) {
    lines.push(row.map((cell) => csvCell(cell)).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

export function toJson(columns: string[], rows: JsonValue[][]): string {
  const objects = rows.map((row) => {
    const object: Record<string, JsonValue> = {};
    columns.forEach((name, index) => {
      object[name] = row[index] ?? null;
    });
    return object;
  });
  return JSON.stringify(objects, null, 2);
}

function sqlLiteral(value: JsonValue | undefined): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  return `'${String(value).replaceAll("'", "''")}'`;
}

export function toSqlInserts(columns: string[], rows: JsonValue[][], tableExpression: string): string {
  const columnList = columns.map((name) => `"${name.replaceAll('"', '""')}"`).join(', ');
  const lines = rows.map((row) => `INSERT INTO ${tableExpression} (${columnList}) VALUES (${row.map((cell) => sqlLiteral(cell)).join(', ')});`);
  return `${lines.join('\n')}\n`;
}

function detectDelimiter(text: string): string {
  const firstLineEnd = text.search(/\r?\n/);
  const firstLine = firstLineEnd >= 0 ? text.slice(0, firstLineEnd) : text;
  let inQuotes = false;
  let commas = 0;
  let semicolons = 0;
  let tabs = 0;
  for (let i = 0; i < firstLine.length; i += 1) {
    const ch = firstLine[i];
    if (ch === '"') {
      if (inQuotes && firstLine[i + 1] === '"') i += 1;
      else inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === ',') commas += 1;
      else if (ch === ';') semicolons += 1;
      else if (ch === '\t') tabs += 1;
    }
  }
  if (tabs > commas && tabs >= semicolons) return '\t';
  if (semicolons > commas) return ';';
  return ',';
}

export function parseCsv(text: string): { columns: string[]; rows: JsonValue[][] } {
  const input = text.replace(/^\uFEFF/, '');
  const delimiter = detectDelimiter(input);
  const records: string[][] = [];
  let record: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  const pushField = () => {
    record.push(field);
    field = '';
  };
  const pushRecord = () => {
    pushField();
    if (record.length > 1 || (record[0] !== undefined && record[0] !== '')) records.push(record);
    record = [];
  };
  while (i < input.length) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }
    if (ch === '"' && field === '') {
      inQuotes = true;
      i += 1;
      continue;
    }
    if (ch === delimiter) {
      pushField();
      i += 1;
      continue;
    }
    if (ch === '\r') {
      if (input[i + 1] === '\n') i += 1;
      pushRecord();
      i += 1;
      continue;
    }
    if (ch === '\n') {
      pushRecord();
      i += 1;
      continue;
    }
    field += ch;
    i += 1;
  }
  if (field !== '' || record.length > 0) pushRecord();
  if (records.length === 0) throw new Error('CSV is empty');
  const columns = records[0].map((name) => name.trim());
  const rows: JsonValue[][] = records.slice(1).map((cells) => columns.map((_name, index) => {
    const value = cells[index];
    return value === undefined ? null : value === '' ? '' : value;
  }));
  return { columns, rows };
}

export function parseJsonRows(text: string): { columns: string[]; rows: JsonValue[][] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`Invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!Array.isArray(parsed)) throw new Error('JSON import expects an array of objects');
  const columns: string[] = [];
  const seen = new Set<string>();
  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    for (const key of Object.keys(entry as Record<string, unknown>)) {
      if (!seen.has(key)) {
        seen.add(key);
        columns.push(key);
      }
    }
  }
  if (columns.length === 0) throw new Error('No columns found in JSON rows');
  const rows: JsonValue[][] = parsed.map((entry) => {
    const object = entry && typeof entry === 'object' && !Array.isArray(entry) ? (entry as Record<string, unknown>) : {};
    return columns.map((column) => normalizeImportValue(object[column]));
  });
  return { columns, rows };
}

function normalizeImportValue(value: unknown): JsonValue {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function columnsFromQuery(columns: QueryColumn[]): string[] {
  return columns.map((column) => column.name);
}

export function fileBaseName(name: string): string {
  return name.replace(/[\\/:*?"<>|]+/g, '_');
}
