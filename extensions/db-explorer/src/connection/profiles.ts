import * as vscode from 'vscode';
import type { DbProfile, ProfileInput } from '../../shared/types';

const PROFILES_KEY = 'dbExplorer.profiles';
const SECRET_PREFIX = 'dbExplorer.conn';

function secretKey(id: string): string {
  return `${SECRET_PREFIX}.${id}.password`;
}

function cleanString(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function cleanNumber(value: number | undefined): number | undefined {
  if (value === undefined || value === null) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export class ProfileStore {
  constructor(private readonly context: vscode.ExtensionContext) {}

  private stored(): DbProfile[] {
    const profiles = this.context.globalState.get<DbProfile[]>(PROFILES_KEY, []);
    return Array.isArray(profiles) ? profiles : [];
  }

  getStored(id: string): DbProfile | undefined {
    return this.stored().find((profile) => profile.id === id);
  }

  private async readPassword(id: string): Promise<string | undefined> {
    try {
      const value = await this.context.secrets.get(secretKey(id));
      return value === undefined || value === null ? undefined : value;
    } catch {
      return undefined;
    }
  }

  async list(): Promise<DbProfile[]> {
    const stored = this.stored();
    return Promise.all(
      stored.map(async (profile) => {
        const password = await this.readPassword(profile.id);
        return {
          ...profile,
          password: undefined,
          hasPassword: password !== undefined && password !== '',
        };
      })
    );
  }

  async passwordFor(id: string, override?: string): Promise<string | undefined> {
    if (override !== undefined) return override === '' ? undefined : override;
    return this.readPassword(id);
  }

  async save(input: ProfileInput): Promise<DbProfile> {
    const profiles = [...this.stored()];
    const id = input.id || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const existing = profiles.find((profile) => profile.id === id);
    const sshInput = input.ssh;
    const sshEnabled = Boolean(sshInput?.enabled && cleanString(sshInput.host) && cleanString(sshInput.user));
    const profile: DbProfile = {
      id,
      name: cleanString(input.name) || `${input.engine} connection`,
      engine: input.engine,
      host: cleanString(input.host),
      port: cleanNumber(input.port),
      database: cleanString(input.database),
      user: cleanString(input.user),
      sslMode: input.sslMode || 'disable',
      filePath: cleanString(input.filePath),
      redisDb: cleanNumber(input.redisDb),
      ssh: sshEnabled && sshInput
        ? {
            enabled: true,
            host: String(sshInput.host).trim(),
            port: cleanNumber(sshInput.port),
            user: String(sshInput.user).trim(),
            keyPath: cleanString(sshInput.keyPath),
          }
        : undefined,
      readOnly: Boolean(input.readOnly),
    };

    if (input.password !== undefined) {
      try {
        if (input.password === '') {
          await this.context.secrets.delete(secretKey(id));
        } else {
          await this.context.secrets.store(secretKey(id), input.password);
        }
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(`Could not store password securely: ${reason}`);
      }
    }

    const index = profiles.findIndex((entry) => entry.id === id);
    if (index >= 0) profiles[index] = { ...existing, ...profile };
    else profiles.push(profile);
    await this.context.globalState.update(PROFILES_KEY, profiles);
    const password = await this.readPassword(id);
    return {
      ...profile,
      password: undefined,
      hasPassword: password !== undefined && password !== '',
    };
  }

  async delete(id: string): Promise<void> {
    const profiles = this.stored().filter((profile) => profile.id !== id);
    await this.context.globalState.update(PROFILES_KEY, profiles);
    try {
      await this.context.secrets.delete(secretKey(id));
    } catch {
      // ignore missing secrets
    }
  }

  async buildTransientProfile(input: ProfileInput): Promise<{ profile: DbProfile; password?: string }> {
    const id = input.id || `test-${Date.now()}`;
    const password = input.password !== undefined
      ? (input.password === '' ? undefined : input.password)
      : input.id
        ? await this.readPassword(input.id)
        : undefined;
    const sshInput = input.ssh;
    const sshEnabled = Boolean(sshInput?.enabled && cleanString(sshInput.host) && cleanString(sshInput.user));
    const profile: DbProfile = {
      id,
      name: cleanString(input.name) || `${input.engine} test`,
      engine: input.engine,
      host: cleanString(input.host),
      port: cleanNumber(input.port),
      database: cleanString(input.database),
      user: cleanString(input.user),
      sslMode: input.sslMode || 'disable',
      filePath: cleanString(input.filePath),
      redisDb: cleanNumber(input.redisDb),
      ssh: sshEnabled && sshInput
        ? {
            enabled: true,
            host: String(sshInput.host).trim(),
            port: cleanNumber(sshInput.port),
            user: String(sshInput.user).trim(),
            keyPath: cleanString(sshInput.keyPath),
          }
        : undefined,
      readOnly: Boolean(input.readOnly),
    };
    return { profile, password };
  }
}
