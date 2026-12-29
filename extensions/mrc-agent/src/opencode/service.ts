import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import { extname, join } from 'node:path';
import { validateVersion } from './discovery';

const SERVICE_USER = 'opencode';
const PROBE_TIMEOUT_MS = 1500;

export interface ServiceRegistration {
  id: string;
  version: string;
  url: string;
  pid: number;
  password: string;
}

export interface ServiceEndpoint {
  id: string;
  url: string;
  password: string;
  pid: number | null;
  version: string | null;
  owned: boolean;
}

export function serviceAuthHeader(password: string): string {
  return `Basic ${Buffer.from(`${SERVICE_USER}:${password}`).toString('base64')}`;
}

function stateDirs(env: NodeJS.ProcessEnv = process.env): string[] {
  const home = env.HOME || env.USERPROFILE || homedir();
  const dirs: string[] = [];
  if (env.XDG_STATE_HOME) dirs.push(join(env.XDG_STATE_HOME, 'opencode'));
  dirs.push(join(home, '.local', 'state', 'opencode'));
  if (process.platform === 'win32') {
    const localAppData = env.LOCALAPPDATA || join(home, 'AppData', 'Local');
    dirs.push(join(localAppData, 'opencode'));
  }
  if (env.XDG_CONFIG_HOME) dirs.push(join(env.XDG_CONFIG_HOME, 'opencode'));
  dirs.push(join(home, '.config', 'opencode'));
  return Array.from(new Set(dirs));
}

function serviceFiles(env: NodeJS.ProcessEnv = process.env): string[] {
  const files: string[] = [];
  for (const dir of stateDirs(env)) {
    files.push(join(dir, 'service.json'));
  }
  return files;
}

function normalizeServiceUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.hostname === '0.0.0.0' || url.hostname === '[::]' || url.hostname === '::') {
      url.hostname = '127.0.0.1';
    }
    return url.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

function parseRegistration(value: unknown): ServiceRegistration | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const url = typeof record.url === 'string' ? normalizeServiceUrl(record.url) : null;
  const password = typeof record.password === 'string' ? record.password : '';
  if (!url || !password) return null;
  return {
    id: typeof record.id === 'string' ? record.id : '',
    version: typeof record.version === 'string' ? record.version : '',
    url,
    pid: typeof record.pid === 'number' && Number.isFinite(record.pid) ? record.pid : 0,
    password,
  };
}

async function probeService(
  registration: ServiceRegistration
): Promise<{ version: string; url: string } | null> {
  try {
    const response = await fetch(`${registration.url}/api/info`, {
      headers: { Authorization: serviceAuthHeader(registration.password) },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const info = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    const version =
      (typeof info?.version === 'string' && info.version) || registration.version;
    if (!version || validateVersion(version) !== null) return null;
    return { version, url: registration.url };
  } catch {
    return null;
  }
}

export async function discoverService(
  env: NodeJS.ProcessEnv = process.env
): Promise<ServiceEndpoint | null> {
  for (const file of serviceFiles(env)) {
    let raw: string;
    try {
      raw = await fs.readFile(file, 'utf8');
    } catch {
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      continue;
    }
    const registration = parseRegistration(parsed);
    if (!registration) continue;
    const probe = await probeService(registration);
    if (!probe) continue;
    return {
      id: registration.id,
      url: probe.url,
      password: registration.password,
      pid: registration.pid || null,
      version: probe.version,
      owned: false,
    };
  }
  return null;
}

function spawnServiceProcess(
  binary: string,
  env: NodeJS.ProcessEnv
): ReturnType<typeof spawn> {
  const isWindowsScript =
    process.platform === 'win32' && ['.cmd', '.bat'].includes(extname(binary).toLowerCase());
  const command = isWindowsScript ? 'cmd' : binary;
  const args = isWindowsScript
    ? ['/C', `"${binary}"`, 'serve', '--service']
    : ['serve', '--service'];
  const child = spawn(command, args, {
    env,
    stdio: ['ignore', 'ignore', 'ignore'],
    detached: process.platform !== 'win32',
    windowsHide: true,
  });
  child.on('error', () => {});
  child.unref();
  return child;
}

export async function startSharedService(
  binary: string,
  timeoutMs: number,
  env: NodeJS.ProcessEnv = process.env
): Promise<ServiceEndpoint> {
  const existing = await discoverService(env);
  if (existing) return existing;

  const child = spawnServiceProcess(binary, env);
  let exitCode: number | null = null;
  let exitSignal: NodeJS.Signals | null = null;
  child.on('exit', (code, signal) => {
    exitCode = code;
    exitSignal = signal;
  });

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const endpoint = await discoverService(env);
    if (endpoint) return endpoint;
    if (exitCode !== null || exitSignal !== null) {
      throw new Error(
        `OpenCode service exited before becoming ready (${
          exitCode ?? exitSignal ?? 'unknown'
        })`
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('Timed out waiting for OpenCode service');
}
