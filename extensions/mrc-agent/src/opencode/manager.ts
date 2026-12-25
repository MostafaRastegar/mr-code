import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, promises as fs, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import {
  parseVersion,
  resolveBinary,
  runVersionCommand,
  validateVersion,
} from './discovery';

const APP_SERVER_USER = 'opencode';
const START_TIMEOUT_MS = 12_000;
const HEALTH_INTERVAL_MS = 1_000;
const HEALTHY_RESET_AFTER_MS = 30_000;
const MAX_AUTO_RESTARTS = 3;
const SSE_MAX_BACKOFF_MS = 30_000;
const SSE_MAX_BUFFER_BYTES = 4 * 1024 * 1024;

export interface AgentStatus {
  state: string;
  binary?: string | null;
  version?: string | null;
  workspace?: string | null;
  port?: number | null;
  error?: string | null;
}

export interface AgentDetection {
  available: boolean;
  binary?: string | null;
  version?: string | null;
  error?: string | null;
}

export interface AgentPermission {
  id: string;
  sessionID: string;
  action: string;
  resources: string[];
  message?: string | null;
  metadata?: Record<string, unknown> | null;
  save?: string[] | null;
}

export type AgentEventEmitter = (event: string, payload: unknown) => void;

interface RunningProcess {
  child: ChildProcess;
  port: number;
  password: string;
  workspace: string | null;
  binary: string;
}

function stoppedStatus(): AgentStatus {
  return {
    state: 'stopped',
    binary: null,
    version: null,
    workspace: null,
    port: null,
    error: null,
  };
}

function errorStatus(
  workspace: string | null,
  binary: string | null,
  version: string | null,
  error: string
): AgentStatus {
  return {
    state: 'error',
    binary,
    version,
    workspace,
    port: null,
    error,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function encodeComponent(value: string): string {
  let out = '';
  for (const byte of Buffer.from(value, 'utf8')) {
    if (
      (byte >= 0x30 && byte <= 0x39) ||
      (byte >= 0x41 && byte <= 0x5a) ||
      (byte >= 0x61 && byte <= 0x7a) ||
      byte === 0x2d ||
      byte === 0x5f ||
      byte === 0x2e ||
      byte === 0x7e
    ) {
      out += String.fromCharCode(byte);
    } else {
      out += `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
    }
  }
  return out;
}

function encodeParams(params: Array<[string, string]>): string {
  return params
    .map(([key, value]) => `${encodeComponent(key)}=${encodeComponent(value)}`)
    .join('&');
}

function canonicalizeDirectory(directory: string): string {
  const trimmed = directory.trim();
  try {
    return join(trimmed);
  } catch {
    return trimmed.replace(/[\\/]+$/, '') || '/';
  }
}

function reservePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', (error) => reject(error));
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => {
        if (port > 0) resolve(port);
        else reject(new Error('Failed to reserve a local port'));
      });
    });
  });
}

function stripJsonc(input: string): string {
  const text = input.replace(/^\uFEFF/, '');
  let noComments = '';
  let index = 0;
  let inString = false;
  let escaped = false;
  while (index < text.length) {
    const char = text[index];
    if (inString) {
      noComments += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      index += 1;
      continue;
    }
    if (char === '"') {
      inString = true;
      noComments += char;
      index += 1;
      continue;
    }
    if (char === '/' && text[index + 1] === '/') {
      index += 2;
      while (index < text.length && text[index] !== '\n' && text[index] !== '\r') index += 1;
      continue;
    }
    if (char === '/' && text[index + 1] === '*') {
      index += 2;
      while (index < text.length && !(text[index] === '*' && text[index + 1] === '/')) index += 1;
      if (index < text.length) index += 2;
      noComments += ' ';
      continue;
    }
    noComments += char;
    index += 1;
  }

  let result = '';
  inString = false;
  escaped = false;
  for (let cursor = 0; cursor < noComments.length; cursor += 1) {
    const char = noComments[cursor];
    if (inString) {
      result += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      result += char;
      continue;
    }
    if (char === ',') {
      let lookahead = cursor + 1;
      while (lookahead < noComments.length && /\s/.test(noComments[lookahead])) lookahead += 1;
      if (noComments[lookahead] === '}' || noComments[lookahead] === ']') {
        continue;
      }
    }
    result += char;
  }
  return result;
}

function validateJsonc(content: string): void {
  if (!content.trim()) return;
  try {
    JSON.parse(stripJsonc(content));
  } catch (error) {
    throw new Error(`Invalid OpenCode config: ${errorMessage(error)}`);
  }
}

function defaultConfigPath(): string {
  const configHome = process.env.XDG_CONFIG_HOME;
  if (configHome) return join(configHome, 'opencode', 'opencode.jsonc');
  const home = process.env.HOME || homedir();
  return join(home, '.config', 'opencode', 'opencode.jsonc');
}

function commandFor(binary: string): { command: string; args: string[] } {
  if (process.platform === 'win32') {
    const ext = extname(binary).toLowerCase();
    if (ext === '.cmd' || ext === '.bat') {
      return { command: 'cmd', args: ['/C', binary] };
    }
  }
  return { command: binary, args: [] };
}

export function parsePermission(value: unknown): AgentPermission | null {
  const record = asRecord(value);
  if (!record || typeof record.id !== 'string') return null;
  const sessionId =
    asString(record.sessionID) ?? asString(record.sessionId) ?? asString(record.session_id) ?? '';
  if (!sessionId) return null;
  const resources = Array.isArray(record.resources)
    ? record.resources.filter((item): item is string => typeof item === 'string')
    : [];
  const save = Array.isArray(record.save)
    ? record.save.filter((item): item is string => typeof item === 'string')
    : null;
  return {
    id: record.id,
    sessionID: sessionId,
    action: asString(record.action) ?? 'permission',
    resources,
    message: asString(record.message) ?? null,
    metadata: asRecord(record.metadata),
    save,
  };
}

export class AgentManager {
  private status: AgentStatus = stoppedStatus();
  private process: RunningProcess | null = null;
  private sseAbort: AbortController | null = null;
  private generation = 0;
  private restartAttempts = 0;
  private versionCache = new Map<string, string>();
  private permissions = new Map<string, AgentPermission>();
  private lock: Promise<void> = Promise.resolve();
  private healthTimer: ReturnType<typeof setInterval> | null = null;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private healthySince = 0;
  private listeners = new Set<AgentEventEmitter>();

  constructor(private readonly emit: AgentEventEmitter) {}

  onEvent(listener: AgentEventEmitter): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(event: string, payload: unknown): void {
    try {
      this.emit(event, payload);
    } catch {
      // ignore host emitter failures
    }
    for (const listener of Array.from(this.listeners)) {
      try {
        listener(event, payload);
      } catch {
        // ignore listener failures
      }
    }
  }

  getStatus(): AgentStatus {
    return { ...this.status };
  }

  private withLock<T>(task: () => Promise<T>): Promise<T> {
    const run = this.lock.then(task, task);
    this.lock = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  private setStatus(status: AgentStatus): void {
    this.status = status;
    this.notify('agent://status', { ...status });
  }

  private async setStatusIfCurrent(generation: number, status: AgentStatus): Promise<boolean> {
    if (this.generation !== generation) return false;
    this.setStatus(status);
    return true;
  }

  async detect(binaryPath?: string | null): Promise<AgentDetection> {
    let binary: string | null;
    try {
      binary = await resolveBinary(binaryPath ?? null);
    } catch (error) {
      return { available: false, binary: null, version: null, error: errorMessage(error) };
    }
    if (!binary) {
      return {
        available: false,
        binary: null,
        version: null,
        error:
          'OpenCode binary not found. Install opencode or set its path in Settings > Agent.',
      };
    }
    const cached = this.versionCache.get(binary);
    let version: string;
    try {
      version = cached ?? (await runVersionCommand(binary));
    } catch (error) {
      return { available: false, binary, version: null, error: errorMessage(error) };
    }
    const invalid = validateVersion(version);
    if (invalid) {
      return { available: false, binary, version, error: invalid };
    }
    this.versionCache.set(binary, version);
    return { available: true, binary, version, error: null };
  }

  async startServer(
    workspace: string | null = null,
    binaryPath: string | null = null
  ): Promise<AgentStatus> {
    this.stopped = false;
    return this.withLock(async () => {
      const result = await this.startServerInner(workspace, binaryPath, false);
      if (result) this.startHealthMonitor();
      return result;
    });
  }

  private async startServerInner(
    workspace: string | null,
    binaryPath: string | null,
    autoRestart: boolean
  ): Promise<AgentStatus> {
    if (this.process) {
      const existingWorkspace = this.process.workspace;
      if (this.status.state === 'ready' && existingWorkspace === workspace) {
        return this.getStatus();
      }
      await this.stopServerInternal();
    }

    this.generation += 1;
    const generation = this.generation;
    this.clearHealthMonitor();

    let binary: string | null;
    try {
      binary = await resolveBinary(binaryPath);
    } catch (error) {
      const message = errorMessage(error);
      await this.setStatusIfCurrent(generation, errorStatus(workspace, null, null, message));
      throw new Error(message);
    }
    if (!binary) {
      const message =
        'OpenCode binary not found. Install opencode or set its path in Settings > Agent.';
      await this.setStatusIfCurrent(generation, errorStatus(workspace, null, null, message));
      throw new Error(message);
    }

    let binaryVersion: string | null = this.versionCache.get(binary) ?? null;
    if (!binaryVersion) {
      try {
        binaryVersion = await runVersionCommand(binary);
      } catch (error) {
        const message = errorMessage(error);
        await this.setStatusIfCurrent(generation, errorStatus(workspace, binary, null, message));
        throw new Error(message);
      }
      const invalid = validateVersion(binaryVersion);
      if (invalid) {
        await this.setStatusIfCurrent(
          generation,
          errorStatus(workspace, binary, binaryVersion, invalid)
        );
        throw new Error(invalid);
      }
      this.versionCache.set(binary, binaryVersion);
    }

    await this.setStatusIfCurrent(generation, {
      state: 'starting',
      binary,
      version: binaryVersion,
      workspace,
      port: null,
      error: null,
    });

    let port: number;
    try {
      port = await reservePort();
    } catch (error) {
      const message = errorMessage(error);
      await this.setStatusIfCurrent(generation, errorStatus(workspace, binary, null, message));
      throw new Error(message);
    }
    const password = randomBytes(16).toString('hex');
    const { command, args } = commandFor(binary);
    const child = spawn(
      command,
      [...args, 'serve', '--hostname', '127.0.0.1', '--port', String(port)],
      {
        cwd: workspace && existsSync(workspace) ? workspace : undefined,
        env: { ...process.env, OPENCODE_PASSWORD: password },
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
        windowsHide: true,
      }
    );

    let stdoutBuffer = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      stdoutBuffer += chunk.toString('utf8');
      let newline = stdoutBuffer.indexOf('\n');
      while (newline >= 0) {
        const line = stdoutBuffer.slice(0, newline).replace(/\r$/, '');
        stdoutBuffer = stdoutBuffer.slice(newline + 1);
        this.notify('agent://log', { stream: 'stdout', line });
        newline = stdoutBuffer.indexOf('\n');
      }
    });
    let stderrBuffer = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      stderrBuffer += chunk.toString('utf8');
      let newline = stderrBuffer.indexOf('\n');
      while (newline >= 0) {
        const line = stderrBuffer.slice(0, newline).replace(/\r$/, '');
        stderrBuffer = stderrBuffer.slice(newline + 1);
        this.notify('agent://log', { stream: 'stderr', line });
        newline = stderrBuffer.indexOf('\n');
      }
    });

    const auth = `Basic ${Buffer.from(`${APP_SERVER_USER}:${password}`).toString('base64')}`;
    const deadline = Date.now() + START_TIMEOUT_MS;
    let serverVersion: string | null = null;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) {
        const message = `OpenCode exited before becoming ready (exit code ${child.exitCode})`;
        await this.setStatusIfCurrent(generation, errorStatus(workspace, binary, null, message));
        throw new Error(message);
      }
      try {
        const response = await fetch(`http://127.0.0.1:${port}/api/info`, {
          headers: { Authorization: auth },
          signal: AbortSignal.timeout(500),
        });
        if (response.ok) {
          const info = asRecord(await response.json().catch(() => null));
          serverVersion = asString(info?.version) ?? null;
          break;
        }
      } catch {
        // Server still starting.
      }
      await sleep(120);
    }

    if (!serverVersion) {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
      const message = 'Timed out waiting for OpenCode server';
      await this.setStatusIfCurrent(generation, errorStatus(workspace, binary, null, message));
      throw new Error(message);
    }

    const invalid = validateVersion(serverVersion);
    if (invalid) {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
      await this.setStatusIfCurrent(
        generation,
        errorStatus(workspace, binary, serverVersion, invalid)
      );
      throw new Error(invalid);
    }

    try {
      const probe = await fetch(`http://127.0.0.1:${port}/api/session`, {
        headers: { Authorization: auth },
        signal: AbortSignal.timeout(5000),
      });
      if (!probe.ok) throw new Error(`session API returned ${probe.status}`);
      const value = asRecord(await probe.json());
      if (!Array.isArray(value?.data)) {
        throw new Error('unexpected session response');
      }
    } catch (error) {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
      const message = `OpenCode server protocol is incompatible (${errorMessage(error)})`;
      await this.setStatusIfCurrent(
        generation,
        errorStatus(workspace, binary, serverVersion, message)
      );
      throw new Error(message);
    }

    if (this.generation !== generation) {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
      throw new Error('OpenCode start was cancelled');
    }

    this.process = {
      child,
      port,
      password,
      workspace,
      binary,
    };
    this.status = {
      state: 'ready',
      binary,
      version: serverVersion,
      workspace,
      port,
      error: null,
    };
    if (!autoRestart) this.restartAttempts = 0;
    this.healthySince = Date.now();
    this.permissions.clear();
    this.setStatus({ ...this.status });
    this.startSseLoop(generation, port, password);
    return this.getStatus();
  }

  private startSseLoop(generation: number, port: number, password: string): void {
    if (this.sseAbort) this.sseAbort.abort();
    const abort = new AbortController();
    this.sseAbort = abort;
    void (async () => {
      let backoff = 1000;
      let connectedOnce = false;
      const auth = `Basic ${Buffer.from(`${APP_SERVER_USER}:${password}`).toString('base64')}`;
      while (!abort.signal.aborted && this.generation === generation) {
        try {
          const response = await fetch(`http://127.0.0.1:${port}/api/event`, {
            headers: { Authorization: auth },
            signal: abort.signal,
          });
          if (response.ok && response.body) {
            backoff = 1000;
            if (connectedOnce) this.notify('agent://resync', {});
            connectedOnce = true;
            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';
            while (true) {
              const { value, done } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true });
              let newline = buffer.indexOf('\n');
              while (newline >= 0) {
                let line = buffer.slice(0, newline);
                buffer = buffer.slice(newline + 1);
                if (line.endsWith('\r')) line = line.slice(0, -1);
                if (line.startsWith('data:')) {
                  const data = line.slice(5).trim();
                  if (data) {
                    try {
                      this.handleAgentEvent(JSON.parse(data));
                    } catch {
                      // Ignore malformed events.
                    }
                  }
                }
                newline = buffer.indexOf('\n');
              }
              if (buffer.length > SSE_MAX_BUFFER_BYTES) break;
            }
          }
        } catch {
          if (abort.signal.aborted) return;
        }
        await sleep(backoff, abort.signal);
        backoff = Math.min(backoff * 2, SSE_MAX_BACKOFF_MS);
      }
    })();
  }

  private handleAgentEvent(payload: unknown): void {
    const record = asRecord(payload);
    if (!record) return;
    const eventType = asString(record.type) ?? '';
    const data = asRecord(record.data) ?? record;
    if (eventType === 'permission.asked') {
      const permission = parsePermission(data);
      if (permission) {
        this.permissions.set(permission.id, permission);
        this.notify('agent://permission', permission);
      }
    } else if (eventType.startsWith('permission.')) {
      const requestId =
        asString(data.requestID) ?? asString(data.requestId) ?? asString(data.id);
      if (requestId && this.permissions.delete(requestId)) {
        this.notify('agent://permission-resolved', { requestId });
      }
    }
    this.notify('agent://event', record);
  }

  private startHealthMonitor(): void {
    this.clearHealthMonitor();
    if (!this.process || this.stopped) return;
    const generation = this.generation;
    this.healthTimer = setInterval(() => {
      if (this.generation !== generation || !this.process || this.stopped) {
        this.clearHealthMonitor();
        return;
      }
      if (Date.now() - this.healthySince >= HEALTHY_RESET_AFTER_MS) {
        this.restartAttempts = 0;
      }
      const child = this.process.child;
      if (child.exitCode === null && child.signalCode === null) return;
      const exitCode = child.exitCode ?? child.signalCode ?? 'unknown';
      this.handleCrash(generation, `OpenCode exited unexpectedly (${exitCode})`);
    }, HEALTH_INTERVAL_MS);
  }

  private clearHealthMonitor(): void {
    if (this.healthTimer) {
      clearInterval(this.healthTimer);
      this.healthTimer = null;
    }
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }

  private handleCrash(generation: number, message: string): void {
    if (this.generation !== generation || this.stopped) return;
    const processInfo = this.process;
    this.process = null;
    if (this.sseAbort) {
      this.sseAbort.abort();
      this.sseAbort = null;
    }
    this.clearHealthMonitor();
    this.restartAttempts += 1;
    const attempts = this.restartAttempts;
    const error =
      attempts > MAX_AUTO_RESTARTS
        ? `${message}. Automatic restart limit reached; click Retry to start OpenCode again.`
        : message;
    this.permissions.clear();
    this.setStatus(
      errorStatus(
        processInfo?.workspace ?? null,
        this.status.binary ?? null,
        this.status.version ?? null,
        error
      )
    );
    if (attempts > MAX_AUTO_RESTARTS) return;
    const backoff = Math.min(1000 * 2 ** Math.min(attempts, 4), SSE_MAX_BACKOFF_MS);
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      void this.withLock(async () => {
        if (this.stopped || this.generation !== generation) return;
        try {
          await this.startServerInner(
            processInfo?.workspace ?? null,
            processInfo?.binary ?? null,
            true
          );
          this.startHealthMonitor();
        } catch {
          // Status already updated with the failure.
        }
      });
    }, backoff);
  }

  async stopServer(): Promise<AgentStatus> {
    return this.withLock(() => this.stopServerInternal());
  }

  private async stopServerInternal(): Promise<AgentStatus> {
    this.stopped = true;
    this.generation += 1;
    this.restartAttempts = 0;
    this.clearHealthMonitor();
    if (this.sseAbort) {
      this.sseAbort.abort();
      this.sseAbort = null;
    }
    const processInfo = this.process;
    this.process = null;
    if (processInfo) {
      try {
        if (process.platform !== 'win32' && processInfo.child.pid) {
          process.kill(-processInfo.child.pid, 'SIGKILL');
        } else {
          processInfo.child.kill('SIGKILL');
        }
      } catch {
        // Process may already be gone.
      }
    }
    this.permissions.clear();
    const status = stoppedStatus();
    this.setStatus(status);
    return status;
  }

  async shutdown(): Promise<void> {
    await this.stopServer();
  }

  private async apiRequest(
    method: string,
    path: string,
    body?: unknown
  ): Promise<unknown> {
    if (!this.process) throw new Error('OpenCode server is not running');
    const { port, password } = this.process;
    const auth = `Basic ${Buffer.from(`${APP_SERVER_USER}:${password}`).toString('base64')}`;
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: {
        Authorization: auth,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(120_000),
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`OpenCode API error (${response.status}): ${text}`);
    }
    if (!text.trim()) return null;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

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

  async listSessions(options: {
    directory?: string | null;
    parentId?: string | null;
    archived?: boolean | null;
    search?: string | null;
    limit?: number | null;
    order?: string | null;
    cursor?: string | null;
  }): Promise<unknown> {
    const params: Array<[string, string]> = [];
    if (options.directory && options.directory.trim()) {
      params.push(['directory', canonicalizeDirectory(options.directory)]);
    }
    if (options.parentId) {
      params.push([
        'parentID',
        options.parentId === 'root' || options.parentId === 'null' ? 'null' : options.parentId,
      ]);
    }
    if (options.archived !== undefined && options.archived !== null) {
      params.push(['archived', String(Boolean(options.archived))]);
    }
    if (options.search && options.search.trim()) {
      params.push(['search', options.search.trim()]);
    }
    if (options.limit !== undefined && options.limit !== null) {
      params.push(['limit', String(options.limit)]);
    }
    if (options.order) params.push(['order', options.order]);
    if (options.cursor) params.push(['cursor', options.cursor]);
    const path = params.length > 0 ? `/api/session?${encodeParams(params)}` : '/api/session';
    return this.apiRequest('GET', path);
  }

  async createSession(options: {
    title?: string | null;
    agent?: string | null;
    model?: unknown;
    parentId?: string | null;
  }): Promise<unknown> {
    const body: Record<string, unknown> = {};
    if (options.title) body.title = options.title;
    if (options.agent) body.agent = options.agent;
    if (options.model !== undefined && options.model !== null) body.model = options.model;
    if (options.parentId) body.parentID = options.parentId;
    return this.apiRequest('POST', '/api/session', body);
  }

  getSession(sessionId: string): Promise<unknown> {
    return this.apiRequest('GET', `/api/session/${sessionId}`);
  }

  updateSession(
    sessionId: string,
    updates: { title?: string | null; archived?: boolean | null }
  ): Promise<unknown> {
    const body: Record<string, unknown> = {};
    if (updates.title !== undefined && updates.title !== null) body.title = updates.title;
    if (updates.archived !== undefined && updates.archived !== null) {
      body.archived = Boolean(updates.archived);
    }
    return this.apiRequest('PATCH', `/api/session/${sessionId}`, body);
  }

  deleteSession(sessionId: string): Promise<unknown> {
    return this.apiRequest('DELETE', `/api/session/${sessionId}`);
  }

  forkSession(sessionId: string, before?: string | null): Promise<unknown> {
    const body: Record<string, unknown> = {};
    if (before) body.before = before;
    return this.apiRequest('POST', `/api/session/${sessionId}/fork`, body);
  }

  compactSession(sessionId: string): Promise<unknown> {
    return this.apiRequest('POST', `/api/session/${sessionId}/compact`, {});
  }

  getContextUsage(sessionId: string): Promise<unknown> {
    return this.apiRequest(
      'GET',
      `/api/experimental/session/${sessionId}/context/usage`
    );
  }

  generateFromSession(sessionId: string, prompt: string, extra?: unknown): Promise<unknown> {
    const body: Record<string, unknown> = { prompt };
    const extraRecord = asRecord(extra);
    if (extraRecord) {
      for (const [key, value] of Object.entries(extraRecord)) {
        if (key !== 'prompt') body[key] = value;
      }
    }
    return this.apiRequest('POST', `/api/session/${sessionId}/generate`, body);
  }

  revertStage(sessionId: string, messageId: string, files?: boolean | null): Promise<unknown> {
    const body: Record<string, unknown> = { messageID: messageId };
    if (files !== undefined && files !== null) body.files = Boolean(files);
    return this.apiRequest('POST', `/api/session/${sessionId}/revert/stage`, body);
  }

  revertCommit(sessionId: string): Promise<unknown> {
    return this.apiRequest('POST', `/api/session/${sessionId}/revert/commit`);
  }

  revertClear(sessionId: string): Promise<unknown> {
    return this.apiRequest('DELETE', `/api/session/${sessionId}/revert`);
  }

  async getMessages(sessionId: string): Promise<unknown> {
    const all: unknown[] = [];
    let cursor: string | null = null;
    let page = 0;
    while (true) {
      const path = cursor
        ? `/api/session/${sessionId}/message?${encodeParams([['cursor', cursor]])}`
        : `/api/session/${sessionId}/message?${encodeParams([['order', 'asc']])}`;
      const value = asRecord(await this.apiRequest('GET', path));
      const pageData = Array.isArray(value?.data) ? (value.data as unknown[]) : [];
      all.push(...pageData);
      const next = asString(asRecord(value?.cursor)?.next);
      if (!next || pageData.length === 0) break;
      cursor = next;
      page += 1;
      if (page > 200 || all.length > 50_000) break;
    }
    return { data: all, cursor: { previous: null, next: null } };
  }

  sendPrompt(sessionId: string, text: string, extra?: unknown): Promise<unknown> {
    const body: Record<string, unknown> = { text };
    const extraRecord = asRecord(extra);
    if (extraRecord) {
      for (const [key, value] of Object.entries(extraRecord)) {
        if (key !== 'text') body[key] = value;
      }
    }
    return this.apiRequest('POST', `/api/session/${sessionId}/prompt`, body);
  }

  runCommand(
    sessionId: string,
    name: string,
    text: string,
    extra?: unknown
  ): Promise<unknown> {
    const body: Record<string, unknown> = { name, text };
    const extraRecord = asRecord(extra);
    if (extraRecord) {
      for (const [key, value] of Object.entries(extraRecord)) {
        if (key !== 'name' && key !== 'text') body[key] = value;
      }
    }
    return this.apiRequest('POST', `/api/session/${sessionId}/command`, body);
  }

  async setSessionAgent(sessionId: string, agent: string): Promise<unknown> {
    if (!agent.trim()) throw new Error('Agent mode is required');
    return this.apiRequest('POST', `/api/session/${sessionId}/agent`, { agent });
  }

  setSessionModel(sessionId: string, model: unknown): Promise<unknown> {
    return this.apiRequest('POST', `/api/session/${sessionId}/model`, { model });
  }

  abortSession(sessionId: string): Promise<unknown> {
    return this.apiRequest('POST', `/api/session/${sessionId}/interrupt`);
  }

  listPermissions(sessionId: string): Promise<unknown> {
    return this.apiRequest('GET', `/api/session/${sessionId}/permission`);
  }

  async respondPermission(
    sessionId: string,
    requestId: string,
    decision: string,
    message?: string | null
  ): Promise<unknown> {
    if (!['once', 'always', 'reject'].includes(decision)) {
      throw new Error(`Invalid permission decision: ${decision}`);
    }
    const body: Record<string, unknown> = { decision };
    if (message) body.message = message;
    const result = await this.apiRequest(
      'POST',
      `/api/session/${sessionId}/permission/${requestId}/reply`,
      body
    );
    if (this.permissions.delete(requestId)) {
      this.notify('agent://permission-resolved', { requestId });
    }
    return result;
  }

  listSavedPermissions(): Promise<unknown> {
    return this.apiRequest('GET', '/api/permission/saved');
  }

  updateSavedPermission(
    permissionId: string,
    updates: { action?: string | null; resource?: string | null }
  ): Promise<unknown> {
    const body: Record<string, unknown> = {};
    if (updates.action !== undefined && updates.action !== null) body.action = updates.action;
    if (updates.resource !== undefined && updates.resource !== null) {
      body.resource = updates.resource;
    }
    return this.apiRequest('PATCH', `/api/permission/saved/${permissionId}`, body);
  }

  deleteSavedPermission(permissionId: string): Promise<unknown> {
    return this.apiRequest('DELETE', `/api/permission/saved/${permissionId}`);
  }

  listAgents(): Promise<unknown> {
    return this.apiRequest('GET', '/api/agent');
  }

  listCommands(): Promise<unknown> {
    return this.apiRequest('GET', '/api/command');
  }

  listModels(): Promise<unknown> {
    return this.apiRequest('GET', '/api/model');
  }

  getDefaultModel(): Promise<unknown> {
    return this.apiRequest('GET', '/api/model/default');
  }

  listProviders(): Promise<unknown> {
    return this.apiRequest('GET', '/api/provider');
  }

  listSkills(): Promise<unknown> {
    return this.apiRequest('GET', '/api/skill');
  }

  listMcp(): Promise<unknown> {
    return this.apiRequest('GET', '/api/mcp');
  }

  listMcpResources(): Promise<unknown> {
    return this.apiRequest('GET', '/api/mcp/resource');
  }

  listPlugins(): Promise<unknown> {
    return this.apiRequest('GET', '/api/plugin');
  }

  checkPluginUpdates(target?: string | null): Promise<unknown> {
    return this.apiRequest('POST', '/api/plugin/check', { target: target ?? null });
  }

  updatePlugins(targets: string[]): Promise<unknown> {
    return this.apiRequest('POST', '/api/plugin/update', { targets });
  }

  getConfig(): Promise<unknown> {
    return this.apiRequest('GET', '/api/config');
  }

  async reloadConfig(): Promise<unknown> {
    const result = await this.apiRequest('POST', '/api/location/reload');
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

  listIntegrations(): Promise<unknown> {
    return this.apiRequest('GET', '/api/integration');
  }

  getIntegration(integrationId: string): Promise<unknown> {
    return this.apiRequest('GET', `/api/integration/${integrationId}`);
  }

  connectIntegrationOAuth(
    integrationId: string,
    methodId: string,
    answer?: unknown,
    label?: string | null
  ): Promise<unknown> {
    return this.apiRequest('POST', `/api/integration/${integrationId}/connect/oauth`, {
      methodID: methodId,
      answer: answer ?? null,
      label: label ?? null,
    });
  }

  getIntegrationOAuthAttempt(integrationId: string, attemptId: string): Promise<unknown> {
    return this.apiRequest(
      'GET',
      `/api/integration/${integrationId}/connect/oauth/${attemptId}`
    );
  }

  completeIntegrationOAuth(
    integrationId: string,
    attemptId: string,
    code?: string | null
  ): Promise<unknown> {
    return this.apiRequest(
      'POST',
      `/api/integration/${integrationId}/connect/oauth/${attemptId}/complete`,
      { code: code ?? null }
    );
  }

  cancelIntegrationOAuth(integrationId: string, attemptId: string): Promise<unknown> {
    return this.apiRequest(
      'DELETE',
      `/api/integration/${integrationId}/connect/oauth/${attemptId}`
    );
  }

  connectIntegrationKey(
    integrationId: string,
    key: string,
    answer?: unknown,
    label?: string | null
  ): Promise<unknown> {
    return this.apiRequest('POST', `/api/integration/${integrationId}/connect/key`, {
      key,
      answer: answer ?? null,
      label: label ?? null,
    });
  }

  connectIntegrationCommand(
    integrationId: string,
    methodId: string,
    label?: string | null
  ): Promise<unknown> {
    return this.apiRequest('POST', `/api/integration/${integrationId}/connect/command`, {
      methodID: methodId,
      label: label ?? null,
    });
  }

  getIntegrationCommandAttempt(integrationId: string, attemptId: string): Promise<unknown> {
    return this.apiRequest(
      'GET',
      `/api/integration/${integrationId}/connect/command/${attemptId}`
    );
  }

  cancelIntegrationCommand(integrationId: string, attemptId: string): Promise<unknown> {
    return this.apiRequest(
      'DELETE',
      `/api/integration/${integrationId}/connect/command/${attemptId}`
    );
  }

  connectIntegrationExternal(
    integrationId: string,
    methodId: string,
    answer?: unknown,
    label?: string | null
  ): Promise<unknown> {
    return this.apiRequest('POST', `/api/integration/${integrationId}/connect/external`, {
      methodID: methodId,
      answer: answer ?? null,
      label: label ?? null,
    });
  }

  listCredentials(): Promise<unknown> {
    return this.apiRequest('GET', '/api/credential');
  }

  createCredential(input: unknown): Promise<unknown> {
    return this.apiRequest('POST', '/api/credential', input);
  }

  updateCredential(credentialId: string, label: string): Promise<unknown> {
    return this.apiRequest('PATCH', `/api/credential/${credentialId}`, { label });
  }

  deleteCredential(credentialId: string): Promise<unknown> {
    return this.apiRequest('DELETE', `/api/credential/${credentialId}`);
  }

  activateCredential(credentialId: string): Promise<unknown> {
    return this.apiRequest('POST', `/api/credential/${credentialId}/activate`);
  }

  runSessionShell(sessionId: string, command: string): Promise<unknown> {
    return this.apiRequest('POST', `/api/session/${sessionId}/shell`, { command });
  }

  listShells(): Promise<unknown> {
    return this.apiRequest('GET', '/api/shell');
  }

  runShell(command: string): Promise<unknown> {
    return this.apiRequest('POST', '/api/shell', { command });
  }

  getShell(shellId: string): Promise<unknown> {
    return this.apiRequest('GET', `/api/shell/${shellId}`);
  }

  deleteShell(shellId: string): Promise<unknown> {
    return this.apiRequest('DELETE', `/api/shell/${shellId}`);
  }

  getShellOutput(shellId: string, cursor?: number | null, limit?: number | null): Promise<unknown> {
    const params: Array<[string, string]> = [];
    if (cursor !== undefined && cursor !== null) params.push(['cursor', String(cursor)]);
    if (limit !== undefined && limit !== null) params.push(['limit', String(limit)]);
    const path =
      params.length > 0
        ? `/api/shell/${shellId}/output?${encodeParams(params)}`
        : `/api/shell/${shellId}/output`;
    return this.apiRequest('GET', path);
  }

  listInbox(sessionId: string): Promise<unknown> {
    return this.apiRequest('GET', `/api/session/${sessionId}/inbox`);
  }

  updateInbox(sessionId: string, inboxId: string, delivery: unknown): Promise<unknown> {
    return this.apiRequest('PATCH', `/api/session/${sessionId}/inbox/${inboxId}`, { delivery });
  }

  cancelInbox(sessionId: string, inboxId: string): Promise<unknown> {
    return this.apiRequest('DELETE', `/api/session/${sessionId}/inbox/${inboxId}`);
  }

  listForms(): Promise<unknown> {
    return this.apiRequest('GET', '/api/form');
  }

  listSessionForms(sessionId: string): Promise<unknown> {
    return this.apiRequest('GET', `/api/session/${sessionId}/form`);
  }

  getSessionForm(sessionId: string, formId: string): Promise<unknown> {
    return this.apiRequest('GET', `/api/session/${sessionId}/form/${formId}`);
  }

  replyForm(sessionId: string, formId: string, answer: unknown): Promise<unknown> {
    return this.apiRequest('POST', `/api/session/${sessionId}/form/${formId}/reply`, { answer });
  }

  cancelForm(sessionId: string, formId: string, message?: string | null): Promise<unknown> {
    const path = message
      ? `/api/session/${sessionId}/form/${formId}?${encodeParams([['message', message]])}`
      : `/api/session/${sessionId}/form/${formId}`;
    return this.apiRequest('DELETE', path);
  }

  findFiles(query: string, directory?: string | null, fileType?: string | null): Promise<unknown> {
    const params: Array<[string, string]> = [['query', query]];
    if (directory && directory.trim()) {
      params.push(['location[directory]', canonicalizeDirectory(directory)]);
    }
    if (fileType) params.push(['type', fileType]);
    return this.apiRequest('GET', `/api/fs/find?${encodeParams(params)}`);
  }
}
