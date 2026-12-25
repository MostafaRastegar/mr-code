import * as vscode from 'vscode';
import type { DbProfile, Engine, ProfileInput, TestConnectionResult } from '../../shared/types';
import { openTunnel, type TunnelHandle } from '../connection/tunnel';
import type { ProfileStore } from '../connection/profiles';
import type { ConnectContext, DriverSession, DriverModule, RedisSession, SqlSession } from '../drivers/types';
import { isRedisSession } from '../drivers/types';
import { errorMessage } from '../drivers/utils';

interface SessionEntry {
  profileId: string;
  engine: Engine;
  readOnly: boolean;
  profile: DbProfile;
  session: DriverSession;
  tunnel?: TunnelHandle;
}

export interface ExtensionConfig {
  defaultPageSize: number;
  maxRows: number;
  confirmDestructive: boolean;
}

export function readConfig(): ExtensionConfig {
  const config = vscode.workspace.getConfiguration('dbExplorer');
  return {
    defaultPageSize: Math.max(10, Math.min(1000, config.get<number>('defaultPageSize', 100) || 100)),
    maxRows: Math.max(100, Math.min(50000, config.get<number>('maxRows', 5000) || 5000)),
    confirmDestructive: config.get<boolean>('confirmDestructive', true),
  };
}

function defaultPort(engine: Engine, ssl: boolean): number {
  if (engine === 'postgres') return 5432;
  if (engine === 'redis') return 6379;
  if (engine === 'clickhouse') return ssl ? 8443 : 8123;
  return 0;
}

function loadDriver(engine: Engine): DriverModule {
  const name = engine;
  const loaded = module.require(`./drivers/${name}.js`) as DriverModule;
  if (!loaded || typeof loaded.connect !== 'function') {
    throw new Error(`Database driver failed to load: ${engine}`);
  }
  return loaded;
}

export class SessionManager {
  private entries = new Map<string, SessionEntry>();
  private connecting = new Map<string, Promise<SessionEntry>>();

  constructor(
    private readonly profiles: ProfileStore,
    private readonly onEvent: (event: string, payload?: unknown) => void
  ) {}

  isConnected(profileId: string): boolean {
    return this.entries.has(profileId);
  }

  connectedIds(): string[] {
    return Array.from(this.entries.keys());
  }

  private async resolveTarget(profile: DbProfile, password: string | undefined): Promise<{ context: ConnectContext; tunnel?: TunnelHandle }> {
    if (profile.engine === 'sqlite') {
      if (!profile.filePath) throw new Error('SQLite file path is required');
      return { context: { profile, password } };
    }
    const ssl = (profile.sslMode || 'disable') !== 'disable';
    const targetHost = profile.host || 'localhost';
    const targetPort = profile.port || defaultPort(profile.engine, ssl);
    if (profile.ssh?.enabled) {
      const tunnel = await openTunnel(profile.ssh, targetHost, targetPort);
      return {
        tunnel,
        context: { profile, password, host: tunnel.host, port: tunnel.port },
      };
    }
    return { context: { profile, password, host: targetHost, port: targetPort } };
  }

  async connect(profileId: string): Promise<{ version?: string }> {
    const existing = this.entries.get(profileId);
    if (existing) return {};
    const pending = this.connecting.get(profileId);
    if (pending) {
      await pending;
      return {};
    }
    const profile = this.profiles.getStored(profileId);
    if (!profile) throw new Error('Connection profile not found');
    const promise = (async () => {
      const password = await this.profiles.passwordFor(profileId);
      const { context, tunnel } = await this.resolveTarget(profile, password);
      try {
        const driver = loadDriver(profile.engine);
        const session = await driver.connect(context);
        const entry: SessionEntry = {
          profileId,
          engine: profile.engine,
          readOnly: Boolean(profile.readOnly),
          profile,
          session,
          tunnel,
        };
        this.entries.set(profileId, entry);
        this.onEvent('connection-changed', { profileId, connected: true });
        return entry;
      } catch (error) {
        if (tunnel) await tunnel.close().catch(() => undefined);
        throw new Error(errorMessage(error));
      }
    })();
    this.connecting.set(profileId, promise);
    try {
      await promise;
      return {};
    } finally {
      this.connecting.delete(profileId);
    }
  }

  async disconnect(profileId: string): Promise<void> {
    const entry = this.entries.get(profileId);
    if (!entry) return;
    this.entries.delete(profileId);
    try {
      await entry.session.close();
    } catch {
      // ignore close errors
    }
    if (entry.tunnel) await entry.tunnel.close().catch(() => undefined);
    this.onEvent('connection-changed', { profileId, connected: false });
  }

  async testConnection(input: ProfileInput): Promise<TestConnectionResult> {
    try {
      const { profile, password } = await this.profiles.buildTransientProfile(input);
      const { context, tunnel } = await this.resolveTarget(profile, password);
      try {
        const driver = loadDriver(profile.engine);
        const session = await driver.connect(context);
        await session.close();
        return { ok: true, message: 'Connection successful' };
      } finally {
        if (tunnel) await tunnel.close().catch(() => undefined);
      }
    } catch (error) {
      return { ok: false, message: errorMessage(error) };
    }
  }

  requireEntry(profileId: string): SessionEntry {
    const entry = this.entries.get(profileId);
    if (!entry) throw new Error('Not connected. Connect to the profile first.');
    return entry;
  }

  requireSqlSession(profileId: string): { entry: SessionEntry; session: SqlSession } {
    const entry = this.requireEntry(profileId);
    if (isRedisSession(entry.session)) throw new Error('This operation is not supported for Redis connections');
    return { entry, session: entry.session as SqlSession };
  }

  requireRedisSession(profileId: string): { entry: SessionEntry; session: RedisSession } {
    const entry = this.requireEntry(profileId);
    if (!isRedisSession(entry.session)) throw new Error('This operation is only supported for Redis connections');
    return { entry, session: entry.session };
  }

  async cancel(profileId: string): Promise<void> {
    const entry = this.entries.get(profileId);
    if (!entry) return;
    if (isRedisSession(entry.session)) return;
    await entry.session.cancel().catch(() => undefined);
  }

  async closeAll(): Promise<void> {
    const ids = Array.from(this.entries.keys());
    for (const id of ids) {
      await this.disconnect(id);
    }
  }
}
