import type { JsonValue } from '../../shared/types';

export function normalizeValue(value: unknown): JsonValue {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return `\\x${value.toString('hex')}`;
  if (Array.isArray(value)) {
    return JSON.stringify(value.map((item) => normalizeValue(item)));
  }
  if (typeof value === 'object') {
    const candidate = value as { toPostgres?: () => string; toISOString?: () => string };
    if (typeof candidate.toPostgres === 'function') {
      try {
        return candidate.toPostgres();
      } catch {
        return String(value);
      }
    }
    if (typeof candidate.toISOString === 'function') {
      try {
        return candidate.toISOString();
      } catch {
        return String(value);
      }
    }
    try {
      return JSON.stringify(value, (_key, item) => (typeof item === 'bigint' ? item.toString() : item));
    } catch {
      return String(value);
    }
  }
  return String(value);
}

export function isNumericType(type: string): boolean {
  const lowered = type.toLowerCase();
  return /(int|serial|numeric|decimal|float|double|real|number|money|fixed|uint|int\d|float\d)/.test(lowered);
}

export function isBooleanType(type: string): boolean {
  const lowered = type.toLowerCase();
  return lowered === 'bool' || lowered === 'boolean' || lowered === 'bit';
}

export function isIntegerType(type: string): boolean {
  const lowered = type.toLowerCase();
  return /(int|serial|number)/.test(lowered) && !/(interval|point|string)/.test(lowered);
}

export function isJsonType(type: string): boolean {
  const lowered = type.toLowerCase();
  return lowered.includes('json') || lowered.includes('map') || lowered.includes('tuple') || lowered.includes('array');
}

export function quoteIdentifier(name: string, style: 'double' | 'backtick' = 'double'): string {
  const quote = style === 'backtick' ? '`' : '"';
  return `${quote}${name.replaceAll(quote, quote + quote)}${quote}`;
}

export function escapeSingleQuoted(value: string, backslash = false): string {
  let escaped = value.replaceAll("'", "''");
  if (backslash) escaped = escaped.replaceAll('\\', '\\\\');
  return `'${escaped}'`;
}

export function coerceValue(value: JsonValue, dataType: string, dialect: 'pg' | 'sqlite' | 'clickhouse'): unknown {
  if (value === null) return null;
  if (dialect === 'pg') {
    if (typeof value === 'string' && isBooleanType(dataType)) {
      const lowered = value.toLowerCase();
      if (lowered === 'true' || lowered === 't' || lowered === '1') return true;
      if (lowered === 'false' || lowered === 'f' || lowered === '0') return false;
      return value;
    }
    return value;
  }
  if (dialect === 'sqlite') {
    if (typeof value !== 'string') return value;
    if (isBooleanType(dataType)) {
      const lowered = value.toLowerCase();
      if (lowered === 'true' || lowered === '1') return 1;
      if (lowered === 'false' || lowered === '0') return 0;
      return value;
    }
    if (isNumericType(dataType) && value.trim() !== '' && Number.isFinite(Number(value))) {
      return Number(value);
    }
    return value;
  }
  if (typeof value !== 'string') {
    if (typeof value === 'boolean') return value ? 1 : 0;
    return value;
  }
  if (isBooleanType(dataType)) {
    const lowered = value.toLowerCase();
    if (lowered === 'true') return 1;
    if (lowered === 'false') return 0;
    return value;
  }
  if (isNumericType(dataType) && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return value;
}

export function toClickHouseLiteral(value: JsonValue, dataType: string): string {
  if (value === null) return 'NULL';
  const coerced = coerceValue(value, dataType, 'clickhouse');
  if (typeof coerced === 'number') return String(coerced);
  if (typeof coerced === 'boolean') return coerced ? '1' : '0';
  return escapeSingleQuoted(String(coerced), true);
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

export function normalizeChValue(value: unknown): JsonValue {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return JSON.stringify(value);
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

export function firstKeywordFor(sql: string): string {
  let text = sql;
  for (;;) {
    text = text.replace(/^\s+/, '');
    if (text.startsWith('--')) {
      const end = text.indexOf('\n');
      text = end < 0 ? '' : text.slice(end + 1);
      continue;
    }
    if (text.startsWith('/*')) {
      const end = text.indexOf('*/');
      text = end < 0 ? '' : text.slice(end + 2);
      continue;
    }
    break;
  }
  const match = /^\(*\s*([A-Za-z_][A-Za-z0-9_]*)/.exec(text);
  return match ? match[1].toLowerCase() : '';
}
