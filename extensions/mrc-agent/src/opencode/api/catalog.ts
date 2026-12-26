import { promises as fs } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { ApiClient } from './client';
import { asRecord, asString, canonicalizeDirectory, encodeParams, sleep, errorMessage } from '../util';
import { defaultConfigPath, validateJsonc } from '../jsonc';

export class CatalogApi {
  constructor(private readonly client: ApiClient) {}

  private async configFilePath(): Promise<string> {
    try {
      const config = await this.getConfig();
      if (Array.isArray(config)) {
        for (let index = config.length - 1; index >= 0; index -= 1) {
          const entry = asRecord(config[index]);
          if (entry?.type === 'document') {
            const path = asString(entry.path);
            if (path && path.trim()) return path;
          }
        }
      }
    } catch {
      // Fall back to the default path.
    }
    return defaultConfigPath();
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

  listSkills(): Promise<unknown> {
    return this.client.request('GET', this.client.withLocation('/api/skill'));
  }

  listMcp(): Promise<unknown> {
    return this.client.request('GET', this.client.withLocation('/api/mcp'));
  }

  listMcpResources(): Promise<unknown> {
    return this.client.request('GET', this.client.withLocation('/api/mcp/resource'));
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

  async getConfigSource(): Promise<{ path: string; content: string }> {
    const path = await this.configFilePath();
    let content = '';
    try {
      content = await fs.readFile(path, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw new Error(`Failed to read OpenCode config: ${errorMessage(error)}`);
      }
    }
    return { path, content };
  }

  async saveConfigSource(content: string): Promise<{ path: string; content: string }> {
    validateJsonc(content);
    const path = await this.configFilePath();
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
    return { path, content };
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
