import Redis from 'ioredis';
import type { RedisKeyData, RedisScanResponse, RedisStats } from '../../shared/types';
import type { ConnectContext, RedisSession } from './types';
import { errorMessage } from './utils';

const READ_ONLY_COMMANDS = new Set([
  'ping', 'echo', 'get', 'getrange', 'strlen', 'exists', 'type', 'ttl', 'pttl', 'expiretime', 'pexpiretime',
  'scan', 'sscan', 'hscan', 'zscan', 'dbsize', 'info', 'time', 'memory', 'lastsave', 'role', 'command',
  'hget', 'hmget', 'hgetall', 'hkeys', 'hvals', 'hlen', 'hexists', 'hstrlen', 'hrandfield',
  'lrange', 'llen', 'lindex', 'lpos', 'smembers', 'sismember', 'smismember', 'scard', 'srandmember',
  'zrange', 'zrangebyscore', 'zrangebylex', 'zrevrange', 'zrevrangebyscore', 'zrevrangebylex',
  'zcard', 'zcount', 'zscore', 'zmscore', 'zrank', 'zrevrank', 'zrandmember',
  'xrange', 'xrevrange', 'xlen', 'xinfo',
  'getbit', 'bitcount', 'bitpos', 'geodist', 'geopos', 'geohash', 'georadius_ro', 'georadiusbymember_ro',
  'object', 'dump', 'randomkey', 'touch', 'lolwut',
]);

const BLOCKED_COMMANDS = new Set([
  'flushall', 'flushdb', 'shutdown', 'debug', 'monitor', 'subscribe', 'psubscribe', 'ssubscribe',
  'sync', 'psync', 'replicaof', 'slaveof', 'failover', 'save', 'bgsave', 'bgrewriteaof', 'swapdb',
  'client', 'acl', 'module', 'migrate', 'cluster', 'config', 'select', 'quit', 'multi', 'exec',
  'discard', 'watch', 'unwatch', 'hello', 'reset', 'script', 'eval', 'evalsha', 'eval_ro', 'evalsha_ro',
  'fcall', 'fcall_ro', 'function', 'blpop', 'brpop', 'brpoplpush', 'blmove', 'bzpopmin', 'bzpopmax',
  'bzmpop', 'blmpop', 'wait', 'xread', 'xreadgroup',
]);

const TEXT_LIMIT = 1_000_000;
const COLLECTION_LIMIT = 1000;

function parseCommandLine(line: string): string[] {
  const parts: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let hasToken = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quote) {
      if (ch === '\\' && i + 1 < line.length) {
        const next = line[i + 1];
        if (next === 'n') current += '\n';
        else if (next === 't') current += '\t';
        else if (next === 'r') current += '\r';
        else current += next;
        i += 1;
        continue;
      }
      if (ch === quote) {
        quote = null;
        continue;
      }
      current += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      hasToken = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (hasToken) {
        parts.push(current);
        current = '';
        hasToken = false;
      }
      continue;
    }
    current += ch;
    hasToken = true;
  }
  if (hasToken) parts.push(current);
  return parts;
}

function normalizeConsoleResult(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (Buffer.isBuffer(value)) return value.toString('utf8');
  if (Array.isArray(value)) return value.map(normalizeConsoleResult);
  if (value instanceof Map) {
    const object: Record<string, unknown> = {};
    for (const [key, entry] of value.entries()) object[String(key)] = normalizeConsoleResult(entry);
    return object;
  }
  if (typeof value === 'object') {
    const object: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      object[key] = normalizeConsoleResult(entry);
    }
    return object;
  }
  return value;
}

class RedisSessionImpl implements RedisSession {
  readonly engine = 'redis' as const;
  readonly readOnly: boolean;
  private client: Redis;

  constructor(ctx: ConnectContext) {
    this.readOnly = Boolean(ctx.profile.readOnly);
    const host = ctx.host || ctx.profile.host || 'localhost';
    const port = ctx.port || ctx.profile.port || 6379;
    const tlsEnabled = (ctx.profile.sslMode || 'disable') !== 'disable';
    this.client = new Redis({
      host,
      port,
      username: ctx.profile.user || undefined,
      password: ctx.password || undefined,
      db: ctx.profile.redisDb ?? 0,
      tls: tlsEnabled ? {} : undefined,
      connectTimeout: 10000,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      lazyConnect: true,
      retryStrategy: () => null,
      autoResubscribe: false,
    });
    this.client.on('error', () => undefined);
  }

  async init(): Promise<void> {
    try {
      await this.client.connect();
      await this.client.ping();
    } catch (error) {
      throw new Error(`Redis connection failed: ${errorMessage(error)}`);
    }
  }

  async close(): Promise<void> {
    try {
      await this.client.quit();
    } catch {
      this.client.disconnect();
    }
  }

  private assertWritable(): void {
    if (this.readOnly) throw new Error('Read-only mode is enabled: write commands are blocked');
  }

  async ping(): Promise<string> {
    return String(await this.client.ping());
  }

  async stats(): Promise<RedisStats> {
    const dbsize = await this.client.dbsize();
    let usedMemory: number | undefined;
    let maxMemory: number | undefined;
    let version: string | undefined;
    try {
      const memoryInfo = await this.client.info('memory');
      const used = /^used_memory:(\d+)/m.exec(memoryInfo);
      const max = /^maxmemory:(\d+)/m.exec(memoryInfo);
      if (used) usedMemory = Number(used[1]);
      if (max) maxMemory = Number(max[1]);
    } catch {
      // ignore info errors
    }
    try {
      const serverInfo = await this.client.info('server');
      const versionMatch = /^redis_version:([^\r\n]+)/m.exec(serverInfo);
      if (versionMatch) version = versionMatch[1].trim();
    } catch {
      // ignore
    }
    return { dbsize, usedMemory, maxMemory, version };
  }

  async scan(cursor: string, pattern: string, type: string | undefined, count: number): Promise<RedisScanResponse> {
    const safeCount = Math.max(10, Math.min(1000, Number(count) || 200));
    const safePattern = pattern && pattern.trim() ? pattern : '*';
    const args: Array<string | number> = [cursor || '0', 'MATCH', safePattern, 'COUNT', safeCount];
    if (type) {
      args.push('TYPE', type);
      try {
        const result = (await this.client.call('SCAN', ...args)) as [string, string[]];
        return {
          cursor: String(result[0]),
          keys: (result[1] || []).map((key) => String(key)),
        };
      } catch (error) {
        const message = errorMessage(error);
        if (!/syntax|wrong number|unknown/i.test(message)) throw error;
      }
    }
    const result = (await this.client.call('SCAN', cursor || '0', 'MATCH', safePattern, 'COUNT', safeCount)) as [string, string[]];
    let keys = (result[1] || []).map((key) => String(key));
    if (type) {
      const pipeline = this.client.pipeline();
      for (const key of keys) pipeline.type(key);
      const types = await pipeline.exec();
      keys = keys.filter((_key, index) => {
        const entry = types?.[index];
        return entry && !entry[0] && String(entry[1]) === type;
      });
    }
    return { cursor: String(result[0]), keys };
  }

  async getKey(key: string): Promise<RedisKeyData> {
    const [type, ttl] = await Promise.all([this.client.type(key), this.client.ttl(key)]);
    if (type === 'none') {
      return { key, type, ttl: -2, value: null };
    }
    if (type === 'string') {
      const value = await this.client.get(key);
      const text = value ?? '';
      if (text.length > TEXT_LIMIT) {
        return { key, type, ttl, value: text.slice(0, TEXT_LIMIT), truncated: true, total: text.length };
      }
      return { key, type, ttl, value: text };
    }
    if (type === 'hash') {
      const total = await this.client.hlen(key);
      const entries = await this.client.hgetall(key);
      const pairs = Object.entries(entries).map(([field, value]) => ({ field, value }));
      return {
        key,
        type,
        ttl,
        value: pairs.slice(0, COLLECTION_LIMIT),
        truncated: pairs.length > COLLECTION_LIMIT,
        total,
      };
    }
    if (type === 'list') {
      const total = await this.client.llen(key);
      const items = await this.client.lrange(key, 0, COLLECTION_LIMIT - 1);
      return {
        key,
        type,
        ttl,
        value: items.map((value, index) => ({ index, value })),
        truncated: total > COLLECTION_LIMIT,
        total,
      };
    }
    if (type === 'set') {
      const total = await this.client.scard(key);
      const [nextCursor, members] = await this.client.sscan(key, '0', 'COUNT', COLLECTION_LIMIT);
      return {
        key,
        type,
        ttl,
        value: members,
        truncated: String(nextCursor) !== '0' || total > members.length,
        total,
      };
    }
    if (type === 'zset') {
      const total = await this.client.zcard(key);
      const flat = await this.client.zrange(key, 0, COLLECTION_LIMIT - 1, 'WITHSCORES');
      const items: Array<{ member: string; score: number }> = [];
      for (let i = 0; i + 1 < flat.length; i += 2) {
        items.push({ member: flat[i], score: Number(flat[i + 1]) });
      }
      return { key, type, ttl, value: items, truncated: total > items.length, total };
    }
    if (type === 'stream') {
      const entries = (await this.client.xrange(key, '-', '+', 'COUNT', 100)) as Array<[string, string[]]>;
      const items = entries.map(([id, fields]) => {
        const object: Record<string, string> = {};
        for (let i = 0; i + 1 < fields.length; i += 2) object[fields[i]] = fields[i + 1];
        return { id, fields: object };
      });
      const total = await this.client.xlen(key);
      return { key, type, ttl, value: items, truncated: total > items.length, total };
    }
    return { key, type, ttl, value: String(await this.client.call('DUMP', key)).slice(0, 2000) };
  }

  async deleteKey(key: string): Promise<void> {
    this.assertWritable();
    await this.client.del(key);
  }

  async expire(key: string, seconds: number | null): Promise<void> {
    this.assertWritable();
    if (seconds === null) {
      await this.client.persist(key);
      return;
    }
    const value = Math.floor(seconds);
    if (!Number.isFinite(value) || value <= 0) throw new Error('TTL must be a positive number of seconds');
    await this.client.expire(key, value);
  }

  async setString(key: string, value: string): Promise<void> {
    this.assertWritable();
    await this.client.set(key, value);
  }

  async hashSet(key: string, field: string, value: string): Promise<void> {
    this.assertWritable();
    await this.client.hset(key, field, value);
  }

  async hashDel(key: string, field: string): Promise<void> {
    this.assertWritable();
    await this.client.hdel(key, field);
  }

  async listPush(key: string, value: string, side: 'left' | 'right'): Promise<void> {
    this.assertWritable();
    if (side === 'left') await this.client.lpush(key, value);
    else await this.client.rpush(key, value);
  }

  async listSet(key: string, index: number, value: string): Promise<void> {
    this.assertWritable();
    await this.client.lset(key, index, value);
  }

  async listRemove(key: string, index: number): Promise<void> {
    this.assertWritable();
    const value = await this.client.lindex(key, index);
    if (value === null) return;
    await this.client.lrem(key, 1, value);
  }

  async setAdd(key: string, member: string): Promise<void> {
    this.assertWritable();
    await this.client.sadd(key, member);
  }

  async setRemove(key: string, member: string): Promise<void> {
    this.assertWritable();
    await this.client.srem(key, member);
  }

  async zsetSet(key: string, member: string, score: number): Promise<void> {
    this.assertWritable();
    if (!Number.isFinite(score)) throw new Error('Score must be a number');
    await this.client.zadd(key, score, member);
  }

  async zsetRemove(key: string, member: string): Promise<void> {
    this.assertWritable();
    await this.client.zrem(key, member);
  }

  async runCommand(line: string): Promise<unknown> {
    const parts = parseCommandLine(line);
    if (parts.length === 0) throw new Error('Empty command');
    const command = parts[0].toLowerCase();
    if (BLOCKED_COMMANDS.has(command)) {
      throw new Error(`Command not allowed in the console: ${parts[0].toUpperCase()}`);
    }
    if (this.readOnly && !READ_ONLY_COMMANDS.has(command)) {
      throw new Error('Read-only mode is enabled: write commands are blocked');
    }
    try {
      const result = await (this.client.call as (...args: unknown[]) => Promise<unknown>)(parts[0], ...parts.slice(1));
      return normalizeConsoleResult(result);
    } catch (error) {
      throw new Error(errorMessage(error));
    }
  }
}

export async function connect(ctx: ConnectContext): Promise<RedisSession> {
  const session = new RedisSessionImpl(ctx);
  try {
    await session.init();
    return session;
  } catch (error) {
    await session.close().catch(() => undefined);
    throw error;
  }
}
