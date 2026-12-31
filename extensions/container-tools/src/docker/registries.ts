import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { getContainerCommand, execCommand } from './client';
import type { RegistryInfo } from './resources';
import { parseJsonOutput } from '../util';

export interface DockerHubResult {
  repoName: string;
  description: string;
  stars: number;
  pulls: number;
  official: boolean;
}

export interface RegistryTag {
  name: string;
  size?: number;
  updated?: string;
}

export interface AzureWebApp {
  name: string;
  resourceGroup: string;
  hostName?: string;
  location?: string;
}

interface HttpResponse {
  status: number;
  data: unknown;
  raw: string;
}

function httpRequest(
  method: string,
  url: string,
  body?: unknown,
  headers: Record<string, string> = {}
): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const transport = parsed.protocol === 'http:' ? require('node:http') : require('node:https');
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const request = transport.request(
      {
        method,
        hostname: parsed.hostname,
        port: parsed.port || undefined,
        path: `${parsed.pathname}${parsed.search}`,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'mrcode-container-tools',
          ...(payload
            ? {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload),
              }
            : {}),
          ...headers,
        },
        timeout: 20000,
      },
      (response: NodeJS.ReadableStream & { statusCode?: number }) => {
        let raw = '';
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => {
          raw += chunk;
        });
        response.on('end', () => {
          let data: unknown = null;
          try {
            data = raw ? JSON.parse(raw) : null;
          } catch {
            data = null;
          }
          resolve({ status: response.statusCode ?? 0, data, raw });
        });
      }
    );
    request.on('timeout', () => {
      request.destroy(new Error('Request timed out'));
    });
    request.on('error', reject);
    if (payload !== undefined) request.write(payload);
    request.end();
  });
}

function normalizeHubRepository(image: string): string {
  let value = image.trim();
  value = value.replace(/^docker\.io\//, '').replace(/^index\.docker\.com\//, '');
  value = value.replace(/^library\//, '');
  const withoutTag = value.split(':')[0];
  if (!withoutTag.includes('/')) return `library/${withoutTag}`;
  return withoutTag;
}

function splitImageReference(image: string): { repository: string; tag: string } {
  const trimmed = image.trim();
  const lastSlash = trimmed.lastIndexOf('/');
  const lastColon = trimmed.lastIndexOf(':');
  if (lastColon > lastSlash) {
    return { repository: trimmed.slice(0, lastColon), tag: trimmed.slice(lastColon + 1) };
  }
  return { repository: trimmed, tag: 'latest' };
}

function azCommand(args: string[], timeout = 30000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'az',
      args,
      { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) {
          const message = String(stderr || '').trim() || (error as Error).message;
          reject(
            new Error(
              /ENOENT/.test(message)
                ? 'Azure CLI (az) was not found. Install it from https://learn.microsoft.com/cli/azure/install-azure-cli to manage Azure Container Registry and App Service.'
                : message
            )
          );
          return;
        }
        resolve(String(stdout ?? ''));
      }
    );
  });
}

function splitLoginServer(registry: string): string {
  return registry.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
}

export async function listRegistries(): Promise<RegistryInfo[]> {
  const registries: RegistryInfo[] = [
    { id: 'dockerhub', name: 'Docker Hub', provider: 'dockerhub', url: 'https://hub.docker.com' },
  ];
  const seen = new Set<string>(['dockerhub', 'docker.io', 'registry-1.docker.io', 'index.docker.io']);
  try {
    const raw = await fs.readFile(join(homedir(), '.docker', 'config.json'), 'utf8');
    const config = JSON.parse(raw) as { auths?: Record<string, unknown> };
    for (const key of Object.keys(config.auths ?? {})) {
      const loginServer = splitLoginServer(key);
      if (!loginServer || seen.has(loginServer)) continue;
      seen.add(loginServer);
      if (loginServer.endsWith('.azurecr.io')) {
        registries.push({
          id: loginServer,
          name: `${loginServer.split('.')[0]} (ACR)`,
          provider: 'acr',
          url: `https://${loginServer}`,
        });
      } else if (loginServer === 'docker.io' || loginServer.includes('docker.io')) {
        continue;
      } else {
        registries.push({
          id: loginServer,
          name: loginServer,
          provider: 'generic',
          url: `https://${loginServer}`,
        });
      }
    }
  } catch {
    // No local docker config yet
  }
  try {
    const output = await azCommand(['acr', 'list', '-o', 'json'], 8000);
    const list = parseJsonOutput<Array<{ name?: string; loginServer?: string; location?: string }>>(output) ?? [];
    for (const item of list) {
      const loginServer = item.loginServer;
      if (!loginServer || seen.has(loginServer)) continue;
      seen.add(loginServer);
      registries.push({
        id: loginServer,
        name: `${item.name ?? loginServer.split('.')[0]} (ACR)`,
        provider: 'acr',
        url: `https://${loginServer}`,
      });
    }
  } catch {
    // Azure CLI unavailable or not logged in
  }
  return registries;
}

export async function dockerHubSearch(query: string): Promise<DockerHubResult[]> {
  const url = `https://hub.docker.com/v2/search/repositories/?query=${encodeURIComponent(
    query
  )}&page_size=25`;
  const response = await httpRequest('GET', url);
  if (response.status >= 400) {
    throw new Error(`Docker Hub search failed with status ${response.status}`);
  }
  const data = response.data as {
    results?: Array<{
      repo_name?: string;
      short_description?: string;
      star_count?: number;
      pull_count?: number;
      is_official?: boolean;
    }>;
  };
  return (data?.results ?? []).map((item) => ({
    repoName: item.repo_name ?? '',
    description: item.short_description ?? '',
    stars: item.star_count ?? 0,
    pulls: item.pull_count ?? 0,
    official: !!item.is_official,
  }));
}

export async function dockerHubTags(image: string): Promise<RegistryTag[]> {
  const repository = normalizeHubRepository(image);
  const url = `https://hub.docker.com/v2/repositories/${repository}/tags?page_size=50&ordering=last_updated`;
  const response = await httpRequest('GET', url);
  if (response.status >= 400) {
    throw new Error(`Could not load tags for ${image} (status ${response.status})`);
  }
  const data = response.data as {
    results?: Array<{ name?: string; full_size?: number; last_updated?: string }>;
  };
  return (data?.results ?? []).map((item) => ({
    name: item.name ?? '',
    size: item.full_size,
    updated: item.last_updated,
  }));
}

export async function dockerHubDelete(
  image: string,
  username: string,
  password: string
): Promise<void> {
  const repository = normalizeHubRepository(image);
  const login = await httpRequest('POST', 'https://hub.docker.com/v2/users/login', {
    username,
    password,
  });
  const token = (login.data as { token?: string } | null)?.token;
  if (login.status >= 400 || !token) {
    throw new Error('Docker Hub authentication failed. Check your username and password/access token.');
  }
  const response = await httpRequest(
    'DELETE',
    `https://hub.docker.com/v2/repositories/${repository}/`,
    undefined,
    { Authorization: `JWT ${token}` }
  );
  if (response.status >= 400) {
    throw new Error(`Docker Hub delete failed with status ${response.status}: ${response.raw}`);
  }
}

function isDockerHubRegistry(registry: string): boolean {
  const normalized = splitLoginServer(registry).toLowerCase();
  return (
    !normalized ||
    normalized === 'dockerhub' ||
    normalized === 'docker.io' ||
    normalized === 'index.docker.io' ||
    normalized === 'registry-1.docker.io' ||
    normalized === 'registry.hub.docker.com'
  );
}

export async function registryLogin(
  registry: string,
  username: string,
  password: string
): Promise<string> {
  const args = isDockerHubRegistry(registry)
    ? ['login', '--username', username, '--password-stdin']
    : ['login', registry, '--username', username, '--password-stdin'];
  return execCommand(getContainerCommand(), args, { input: password, timeout: 60000 });
}

export async function registryLogout(registry: string): Promise<string> {
  const args = isDockerHubRegistry(registry) ? ['logout'] : ['logout', registry];
  return execCommand(getContainerCommand(), args, { timeout: 30000 });
}

export async function acrLogin(loginServer: string): Promise<string> {
  const name = splitLoginServer(loginServer).split('.')[0];
  return azCommand(['acr', 'login', '--name', name], 60000);
}

export async function acrRepositories(loginServer: string): Promise<string[]> {
  const name = splitLoginServer(loginServer).split('.')[0];
  const output = await azCommand(['acr', 'repository', 'list', '--name', name, '-o', 'json']);
  const parsed = parseJsonOutput<string[]>(output);
  return Array.isArray(parsed) ? parsed : [];
}

export async function acrTags(loginServer: string, repository: string): Promise<RegistryTag[]> {
  const name = splitLoginServer(loginServer).split('.')[0];
  const output = await azCommand([
    'acr',
    'repository',
    'show-tags',
    '--name',
    name,
    '--repository',
    repository,
    '-o',
    'json',
  ]);
  const parsed = parseJsonOutput<Array<string | { name?: string }>>(output);
  if (!Array.isArray(parsed)) return [];
  return parsed.map((item) =>
    typeof item === 'string' ? { name: item } : { name: item.name ?? '' }
  );
}

export async function acrDelete(loginServer: string, repository: string): Promise<string> {
  const name = splitLoginServer(loginServer).split('.')[0];
  return azCommand([
    'acr',
    'repository',
    'delete',
    '--name',
    name,
    '--repository',
    repository,
    '--yes',
  ]);
}

export async function listAzureWebApps(): Promise<AzureWebApp[]> {
  const output = await azCommand(['webapp', 'list', '-o', 'json']);
  const parsed = parseJsonOutput<
    Array<{ name?: string; resourceGroup?: string; defaultHostName?: string; location?: string }>
  >(output);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((app) => !!app.name && !!app.resourceGroup)
    .map((app) => ({
      name: app.name as string,
      resourceGroup: app.resourceGroup as string,
      hostName: app.defaultHostName,
      location: app.location,
    }));
}

export async function deployToAzureAppService(
  image: string,
  app: AzureWebApp
): Promise<string> {
  return azCommand(
    [
      'webapp',
      'config',
      'container',
      'set',
      '--name',
      app.name,
      '--resource-group',
      app.resourceGroup,
      '--docker-custom-image-name',
      image,
    ],
    120000
  );
}

export async function pullTagFromReference(image: string): Promise<string> {
  return splitImageReference(image).tag;
}
