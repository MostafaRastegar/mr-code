import { promises as fs } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { randomUUID } from 'node:crypto';
import type { ApiClient } from './client';
import { asRecord, canonicalizeDirectory, encodeParams, sleep, errorMessage } from '../util';
import { validateJsonc } from '../jsonc';

export type ConfigScope = 'global' | 'workspace';

export interface ConfigSourceResult {
  path: string;
  content: string;
  scope: ConfigScope;
}

export interface CreateSkillInput {
  scope?: ConfigScope;
  id: string;
  name?: string;
  description?: string;
  content?: string;
  directory?: string | null;
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await fs.access(path);
    return true;
  } catch {
    return false;
  }
}

export class CatalogApi {
  constructor(private readonly client: ApiClient) {}

  private globalConfigDir(): string {
    const configHome = process.env.XDG_CONFIG_HOME;
    if (configHome) return join(configHome, 'opencode');
    const home = process.env.HOME || homedir();
    return join(home, '.config', 'opencode');
  }

  private workspaceRoot(directory?: string | null): string {
    const root = String(directory ?? this.client.workspace() ?? '').trim();
    if (!root) throw new Error('Open a workspace folder before using workspace scope');
    return root;
  }

  private async resolveConfigPath(
    scope: ConfigScope = 'global',
    directory?: string | null
  ): Promise<string> {
    if (scope === 'workspace') {
      const root = this.workspaceRoot(directory);
      const candidates = [
        join(root, 'opencode.jsonc'),
        join(root, 'opencode.json'),
        join(root, '.opencode', 'opencode.jsonc'),
        join(root, '.opencode', 'opencode.json'),
      ];
      for (const candidate of candidates) {
        if (await fileExists(candidate)) return candidate;
      }
      return candidates[0];
    }
    const dir = this.globalConfigDir();
    for (const name of ['opencode.jsonc', 'opencode.json']) {
      const candidate = join(dir, name);
      if (await fileExists(candidate)) return candidate;
    }
    return join(dir, 'opencode.jsonc');
  }

  listAgents(): Promise<unknown> {
    return this.client.request('GET', this.client.withLocation('/api/agent'));
  }

  listCommands(): Promise<unknown> {
    return this.client.request('GET', this.client.withLocation('/api/command'));
  }

  listModels(): Promise<unknown> {
    return this.client.request('GET', this.client.withLocation('/api/model'));
  }

  getDefaultModel(): Promise<unknown> {
    return this.client.request('GET', this.client.withLocation('/api/model/default'));
  }

  listProviders(): Promise<unknown> {
    return this.client.request('GET', this.client.withLocation('/api/provider'));
  }

  listSkills(directory?: string | null): Promise<unknown> {
    return this.client.request(
      'GET',
      this.client.withLocation('/api/skill', directory ?? undefined)
    );
  }

  listMcp(directory?: string | null): Promise<unknown> {
    return this.client.request(
      'GET',
      this.client.withLocation('/api/mcp', directory ?? undefined)
    );
  }

  listMcpResources(directory?: string | null): Promise<unknown> {
    return this.client.request(
      'GET',
      this.client.withLocation('/api/mcp/resource', directory ?? undefined)
    );
  }

  listPlugins(): Promise<unknown> {
    return this.client.request('GET', this.client.withLocation('/api/plugin'));
  }

  checkPluginUpdates(target?: string | null): Promise<unknown> {
    return this.client.request(
      'POST',
      this.client.withLocation('/api/plugin/check'),
      { target: target ?? null }
    );
  }

  updatePlugins(targets: string[]): Promise<unknown> {
    return this.client.request('POST', this.client.withLocation('/api/plugin/update'), { targets });
  }

  getConfig(): Promise<unknown> {
    return this.client.request('GET', this.client.withLocation('/api/config'));
  }

  async reloadConfig(): Promise<unknown> {
    const result = await this.client.request('POST', '/api/location/reload');
    await sleep(1400);
    return result;
  }

  async getConfigSource(
    scope: ConfigScope = 'global',
    directory?: string | null
  ): Promise<ConfigSourceResult> {
    const normalizedScope: ConfigScope = scope === 'workspace' ? 'workspace' : 'global';
    const path = await this.resolveConfigPath(normalizedScope, directory);
    let content = '';
    try {
      content = await fs.readFile(path, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw new Error(`Failed to read OpenCode config: ${errorMessage(error)}`);
      }
    }
    return { path, content, scope: normalizedScope };
  }

  async saveConfigSource(
    content: string,
    scope: ConfigScope = 'global',
    directory?: string | null
  ): Promise<ConfigSourceResult> {
    validateJsonc(content);
    const normalizedScope: ConfigScope = scope === 'workspace' ? 'workspace' : 'global';
    const path = await this.resolveConfigPath(normalizedScope, directory);
    await fs.mkdir(dirname(path), { recursive: true });
    const tempPath = `${path}.tmp-${randomUUID()}`;
    await fs.writeFile(tempPath, content, 'utf8');
    try {
      await fs.rename(tempPath, path);
    } catch (error) {
      await fs.unlink(tempPath).catch(() => {});
      throw new Error(`Failed to save OpenCode config: ${errorMessage(error)}`);
    }
    await this.reloadConfig();
    return { path, content, scope: normalizedScope };
  }

  async createSkill(input: CreateSkillInput): Promise<{
    path: string;
    id: string;
    scope: ConfigScope;
  }> {
    const scope: ConfigScope = input.scope === 'workspace' ? 'workspace' : 'global';
    const id = String(input.id ?? '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (!id) throw new Error('Skill ID must contain letters or numbers');
    if (id.length > 64) throw new Error('Skill ID must be 64 characters or fewer');
    const baseDir =
      scope === 'workspace'
        ? join(this.workspaceRoot(input.directory), '.opencode', 'skills')
        : join(this.globalConfigDir(), 'skills');
    const filePath = join(baseDir, id, 'SKILL.md');
    if (await fileExists(filePath)) {
      throw new Error(`Skill "${id}" already exists in ${scope} scope`);
    }
    const displayName = String(input.name ?? '').trim() || id;
    const description = String(input.description ?? '').trim();
    const content = String(input.content ?? '').replace(/\r\n/g, '\n').trim();
    const lines = ['---', `name: ${JSON.stringify(displayName)}`];
    if (description) lines.push(`description: ${JSON.stringify(description)}`);
    lines.push('---', '', content, '');
    await fs.mkdir(dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, lines.join('\n'), 'utf8');
    await this.reloadConfig();
    return { path: filePath, id, scope };
  }

  findFiles(query: string, directory?: string | null, fileType?: string | null): Promise<unknown> {
    const params: Array<[string, string]> = [['query', query]];
    if (directory && directory.trim()) {
      params.push(['location[directory]', canonicalizeDirectory(directory)]);
    }
    if (fileType) params.push(['type', fileType]);
    return this.client.request('GET', `/api/fs/find?${encodeParams(params)}`);
  }
}
