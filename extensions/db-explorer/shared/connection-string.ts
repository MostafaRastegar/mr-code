import type { Engine, SslMode } from './types';

export interface ParsedConnectionString {
  engine: Engine;
  host?: string;
  port?: number;
  database?: string;
  user?: string;
  password?: string;
  sslMode?: SslMode;
  filePath?: string;
  redisDb?: number;
}

const DEFAULT_PORTS: Record<Engine, number> = {
  postgres: 5432,
  redis: 6379,
  clickhouse: 8123,
  sqlite: 0,
};

export function defaultPort(engine: Engine): number {
  return DEFAULT_PORTS[engine];
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function parseQuery(query: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const part of query.split('&')) {
    if (!part) continue;
    const index = part.indexOf('=');
    const key = safeDecode(index >= 0 ? part.slice(0, index) : part);
    const value = index >= 0 ? safeDecode(part.slice(index + 1)) : '';
    result[key.toLowerCase()] = value;
  }
  return result;
}

function normalizeSsl(value: string | undefined, secureScheme: boolean): SslMode | undefined {
  if (value) {
    const lowered = value.toLowerCase();
    if (lowered === 'disable' || lowered === 'false' || lowered === '0') return 'disable';
    if (lowered === 'prefer' || lowered === 'allow') return 'prefer';
    if (lowered === 'require' || lowered === 'true' || lowered === '1') return 'require';
    if (lowered === 'verify-full' || lowered === 'verify-ca') return 'verify-full';
  }
  if (secureScheme) return 'require';
  return undefined;
}

function parseSqlite(input: string): ParsedConnectionString | null {
  const trimmed = input.trim();
  let path = trimmed;
  if (/^sqlite:\/\//i.test(trimmed)) {
    path = trimmed.replace(/^sqlite:\/\//i, '');
  } else if (/^sqlite:/i.test(trimmed)) {
    path = trimmed.replace(/^sqlite:/i, '');
  } else if (/^file:/i.test(trimmed)) {
    path = trimmed.replace(/^file:/i, '');
  } else if (/\.(db|sqlite|sqlite3)$/i.test(trimmed) || trimmed.startsWith('/') || trimmed.startsWith('.') || trimmed.startsWith('~') || trimmed === ':memory:') {
    path = trimmed;
  } else {
    return null;
  }
  path = path.replace(/^\/\/(?=\/)/, '');
  const queryIndex = path.indexOf('?');
  if (queryIndex >= 0) path = path.slice(0, queryIndex);
  if (path.startsWith('/') && /^sqlite:\/\/\//i.test(trimmed)) {
    path = path;
  }
  if (!path) return null;
  return { engine: 'sqlite', filePath: safeDecode(path) };
}

export function parseConnectionString(input: string): ParsedConnectionString {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Connection string is empty');
  }

  const sqlite = parseSqlite(trimmed);
  if (sqlite) return sqlite;

  const match = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)(\/[^?#]*)?(\?[^#]*)?$/i.exec(trimmed);
  if (!match) {
    throw new Error('Unsupported connection string format');
  }
  const scheme = match[1].toLowerCase();
  const authority = match[2];
  const pathPart = match[3] ? match[3].replace(/^\//, '') : '';
  const query = parseQuery(match[4] ? match[4].slice(1) : '');

  let engine: Engine;
  let secureScheme = false;
  if (scheme === 'postgres' || scheme === 'postgresql') {
    engine = 'postgres';
  } else if (scheme === 'redis' || scheme === 'rediss') {
    engine = 'redis';
    secureScheme = scheme === 'rediss';
  } else if (scheme === 'clickhouse' || scheme === 'clickhouses') {
    engine = 'clickhouse';
    secureScheme = scheme === 'clickhouses';
  } else if (scheme === 'sqlite' || scheme === 'file') {
    return { engine: 'sqlite', filePath: safeDecode(pathPart) };
  } else {
    throw new Error(`Unsupported scheme: ${scheme}`);
  }

  let user: string | undefined;
  let password: string | undefined;
  let host = '';
  let port: number | undefined;
  const atIndex = authority.lastIndexOf('@');
  let hostPart = authority;
  if (atIndex >= 0) {
    const credentials = authority.slice(0, atIndex);
    hostPart = authority.slice(atIndex + 1);
    const colonIndex = credentials.indexOf(':');
    if (colonIndex >= 0) {
      user = safeDecode(credentials.slice(0, colonIndex));
      password = safeDecode(credentials.slice(colonIndex + 1));
    } else {
      user = safeDecode(credentials);
    }
  }

  if (hostPart.startsWith('[')) {
    const closing = hostPart.indexOf(']');
    if (closing < 0) throw new Error('Invalid IPv6 host');
    host = hostPart.slice(1, closing);
    const rest = hostPart.slice(closing + 1);
    if (rest.startsWith(':')) {
      const parsed = Number(rest.slice(1));
      if (Number.isFinite(parsed) && parsed > 0) port = parsed;
    }
  } else {
    const colonIndex = hostPart.lastIndexOf(':');
    if (colonIndex >= 0) {
      host = safeDecode(hostPart.slice(0, colonIndex));
      const parsed = Number(hostPart.slice(colonIndex + 1));
      if (Number.isFinite(parsed) && parsed > 0) port = parsed;
    } else {
      host = safeDecode(hostPart);
    }
  }

  if (!host) {
    throw new Error('Host is missing from connection string');
  }

  const result: ParsedConnectionString = { engine, host };
  if (port) result.port = port;
  if (user !== undefined) result.user = user;
  if (password !== undefined) result.password = password;
  const sslMode = normalizeSsl(query['sslmode'] ?? query['ssl'] ?? query['tls'] ?? query['secure'], secureScheme);
  if (sslMode) result.sslMode = sslMode;

  const database = pathPart ? safeDecode(pathPart) : undefined;
  if (engine === 'redis') {
    if (database !== undefined && database !== '') {
      const dbIndex = Number(database);
      if (Number.isInteger(dbIndex) && dbIndex >= 0) result.redisDb = dbIndex;
    }
  } else if (database) {
    result.database = database;
  }

  return result;
}
