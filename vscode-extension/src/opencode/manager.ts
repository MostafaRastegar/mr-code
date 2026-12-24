import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { realpathSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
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
  sessionId?: string;
  session_id?: string;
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
}

function stoppedStatus(): AgentStatus {
  return { state: 'stopped', binary: null, version: null, workspace: null, port: null, error: null };
}

function errorStatus(
  workspace: string | null,
  binary: string | null,
  version: string | null,
  error: string
): AgentStatus {
  return { state: 'error', binary, version, workspace, port: null, error };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function basicAuth(password: string): string {
  return `Basic ${Buffer.from(`${APP_SERVER_USER}:${password}`).toString('base64')}`;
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

export function parsePermission(value: unknown): AgentPermission | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== 'string') return null;
  const sessionId =
    (typeof record.sessionID === 'string' && record.sessionID) ||
    (typeof record.sessionId === 'string' && record.sessionId) ||
    (typeof record.session_id === 'string' && record.session_id) ||
    '';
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
    action: typeof record.action === 'string' ? record.action : 'permission',
    resources,
    message: typeof record.message === 'string' ? record.message : null,
    metadata:
      record.metadata && typeof record.metadata === 'object'
        ? (record.metadata as Record<string, unknown>)
        : null,
    save,
  };
}

export function drainSseEvents(buffer: Buffer): { events: unknown[]; rest: Buffer } {
  const events: unknown[] = [];
  let start = 0;
  while (true) {
    const newline = buffer.indexOf(0x0a, start);
    if (newline === -1) break;
    let end = newline;
    if (end > start && buffer[end - 1] === 0x0d) end -= 1;
    const line = buffer.subarray(start, end).toString('utf8');
    if (line.startsWith('data:')) {
      const data = line.slice(5).trim();
      if (data) {
        try {
          events.push(JSON.parse(data));
        } catch {
          // Ignore malformed events.
        }
      }
    }
    start = newline + 1;
  }
  return { events, rest: Buffer.from(start > 0 ? buffer.subarray(start) : buffer) };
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
    return realpathSync(trimmed);
  } catch {
    return trimmed.replace(/[\\/]+$/, '') || trimmed;
  }
}

function reservePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', (error) => reject(new Error(`Failed to reserve a local port: ${error.message}`)));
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

function restartBackoff(attempt: number): number {
  const exponent = Math.min(Math.max(attempt, 1), 4);
  return Math.min(1000 * 2 ** exponent, SSE_MAX_BACKOFF_MS);
}

export class AgentManager {
  private status: AgentStatus = stoppedStatus();
  private process: RunningProcess | null = null;
  private sseAbort: AbortController | null = null;
  private generation = 0;
  private restartAttempts = 0;
  private versionCache = new Map<string, string>();
  private permissions = new Map<string, AgentPermission>();
  private startLock: Promise<void> = Promise.resolve();
  private startInFlight: Promise<AgentStatus> | null = null;

  constructor(private readonly emit: AgentEventEmitter) {}

  getStatus(): AgentStatus {
    return { ...this.status };
  }

  private setStatus(status: AgentStatus): void {
    this.status = status;
    this.emit('agent://status', { ...status });
  }

  private withStartLock<T>(task: () => Promise<T>): Promise<T> {
    const run = this.startLock.then(task, task);
    this.startLock = run.then(
      () => undefined,
      () => undefined
    );
    return run;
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

  async startServer(workspace: string | null, binaryPath?: string | null): Promise<AgentStatus> {
    const run = this.withStartLock(async () => {
      const status = await this.startServerInner(workspace, binaryPath ?? null, false);
      if (status.state === 'ready') {
        void this.runHealthMonitor(this.generation, workspace, binaryPath ?? null);
      }
      return status;
    });
    this.startInFlight = run;
    try {
      return await run;
    } finally {
      if (this.startInFlight === run) this.startInFlight = null;
    }
  }

  private async startServerInner(
    workspace: string | null,
    binaryPath: string | null,
    autoRestart: boolean
  ): Promise<AgentStatus> {
    if (this.process) {
      const sameWorkspace = this.process.workspace === workspace;
      if (this.status.state === 'ready' && sameWorkspace) {
        return this.getStatus();
      }
      await this.stopServerInternal(true);
    }

    const generation = ++this.generation;
    let binary: string | null;
    try {
      binary = await resolveBinary(binaryPath);
    } catch (error) {
      const message = errorMessage(error);
      this.setStatus(errorStatus(workspace, null, null, message));
      throw new Error(message);
    }
    if (!binary) {
      const message =
        'OpenCode binary not found. Install opencode or set its path in Settings > Agent.';
      this.setStatus(errorStatus(workspace, null, null, message));
      throw new Error(message);
    }

    const binaryText = binary;
    const cachedVersion = this.versionCache.get(binary);
    let binaryVersion: string | null = null;
    if (cachedVersion) {
      binaryVersion = cachedVersion;
    } else {
      let versionText: string;
      try {
        versionText = await runVersionCommand(binary);
      } catch (error) {
        const message = errorMessage(error);
        this.setStatus(errorStatus(workspace, binaryText, null, message));
        throw new Error(message);
      }
      const invalid = validateVersion(versionText);
      if (invalid) {
        this.setStatus(errorStatus(workspace, binaryText, versionText, invalid));
        throw new Error(invalid);
      }
      this.versionCache.set(binary, versionText);
      binaryVersion = versionText;
    }

    this.setStatus({
      state: 'starting',
      binary: binaryText,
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
      this.setStatus(errorStatus(workspace, binaryText, null, message));
      throw new Error(message);
    }
    const password = randomUUID().replace(/-/g, '');

    const child = spawn(
      binary,
      ['serve', '--hostname', '127.0.0.1', '--port', String(port)],
      {
        cwd: workspace && this.isDirectory(workspace) ? workspace : undefined,
        env: { ...process.env, OPENCODE_PASSWORD: password },
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
        windowsHide: true,
      }
    );

    child.stdout?.on('data', (chunk: Buffer) => {
      for (const line of chunk.toString('utf8').split(/\r?\n/)) {
        if (line) this.emit('agent://log', { stream: 'stdout', line });
      }
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      for (const line of chunk.toString('utf8').split(/\r?\n/)) {
        if (line) this.emit('agent://log', { stream: 'stderr', line });
      }
    });

    let serverVersion: string | undefined;
    const deadline = Date.now() + START_TIMEOUT_MS;
    while (true) {
      if (child.exitCode !== null) {
        const message = `OpenCode exited before becoming ready (exit code ${child.exitCode})`;
        this.setStatus(errorStatus(workspace, binaryText, null, message));
        throw new Error(message);
      }
      try {
        const response = await fetch(`http://127.0.0.1:${port}/api/info`, {
          headers: { Authorization: basicAuth(password) },
          signal: AbortSignal.timeout(500),
        });
        if (response.ok) {
          const value = (await response.json()) as { version?: unknown };
          serverVersion = typeof value.version === 'string' ? value.version : undefined;
          break;
        }
      } catch {
        // Server not ready yet.
      }
      if (Date.now() >= deadline) {
        this.killChild(child);
        const message = 'Timed out waiting for OpenCode server';
        this.setStatus(errorStatus(workspace, binaryText, null, message));
        throw new Error(message);
      }
      await sleep(120);
    }

    if (!serverVersion) {
      this.killChild(child);
      const message = 'OpenCode server did not report a protocol version';
      this.setStatus(errorStatus(workspace, binaryText, binaryVersion, message));
      throw new Error(message);
    }
    const versionError = validateVersion(serverVersion);
    if (versionError) {
      this.killChild(child);
      this.setStatus(errorStatus(workspace, binaryText, serverVersion, versionError));
      throw new Error(versionError);
    }

    const probe = await fetch(`http://127.0.0.1:${port}/api/session`, {
      headers: { Authorization: basicAuth(password) },
      signal: AbortSignal.timeout(5000),
    }).catch((error: unknown) => {
      throw new Error(`OpenCode protocol probe failed: ${errorMessage(error)}`);
    });
    if (!probe.ok) {
      this.killChild(child);
      const message = `OpenCode server protocol is incompatible (session API returned ${probe.status})`;
      this.setStatus(errorStatus(workspace, binaryText, serverVersion, message));
      throw new Error(message);
    }
    const probeBody = (await probe.json().catch(() => null)) as { data?: unknown } | null;
    if (!probeBody || !Array.isArray(probeBody.data)) {
      this.killChild(child);
      const message = 'OpenCode server protocol is incompatible (unexpected session response)';
      this.setStatus(errorStatus(workspace, binaryText, serverVersion, message));
      throw new Error(message);
    }

    if (this.generation !== generation) {
      this.killChild(child);
      throw new Error('OpenCode start was cancelled');
    }

    const sseAbort = new AbortController();
    this.sseAbort = sseAbort;
    void this.runSseLoop(port, password, sseAbort.signal);
    this.process = { child, port, password, workspace };
    this.permissions.clear();
    if (!autoRestart) this.restartAttempts = 0;

    const ready: AgentStatus = {
      state: 'ready',
      binary: binaryText,
      version: serverVersion,
      workspace,
      port,
      error: null,
    };
    this.setStatus(ready);
    return { ...ready };
  }

  private isDirectory(path: string): boolean {
    try {
      return statSync(path).isDirectory();
    } catch {
      return false;
    }
  }

  private killChild(child: ChildProcess): void {
    try {
      if (process.platform !== 'win32' && child.pid) {
        try {
          process.kill(-child.pid, 'SIGKILL');
          return;
        } catch {
          // Fall through to direct kill.
        }
      }
      child.kill('SIGKILL');
    } catch {
      // Process already gone.
    }
  }

  private async stopServerInternal(silent: boolean): Promise<AgentStatus> {
    this.generation += 1;
    this.restartAttempts = 0;
    const sse = this.sseAbort;
    this.sseAbort = null;
    sse?.abort();
    const processInfo = this.process;
    this.process = null;
    this.permissions.clear();
    if (processInfo) {
      const child = processInfo.child;
      const closed = new Promise<void>((resolve) => {
        if (child.exitCode !== null) {
          resolve();
          return;
        }
        const timer = setTimeout(resolve, 1500);
        child.once('close', () => {
          clearTimeout(timer);
          resolve();
        });
      });
      this.killChild(child);
      await closed;
    }
    const status = stoppedStatus();
    if (!silent) this.setStatus(status);
    return status;
  }

  async stopServer(): Promise<AgentStatus> {
    if (this.startInFlight) {
      try {
        await this.startInFlight;
      } catch {
        // Ignore failed start.
      }
    }
    const status = await this.withStartLock(() => this.stopServerInternal(false));
    return status;
  }

  async shutdown(): Promise<void> {
    try {
      await this.stopServerInternal(true);
    } catch {
      // Ignore shutdown errors.
    }
  }

  private async runHealthMonitor(
    generation: number,
    workspace: string | null,
    binaryPath: string | null
  ): Promise<void> {
    const started = Date.now();
    while (true) {
      await sleep(HEALTH_INTERVAL_MS);
      if (this.generation !== generation) return;
      if (!this.process || this.status.state !== 'ready') return;
      if (this.restartAttempts > 0 && Date.now() - started >= HEALTHY_RESET_AFTER_MS) {
        this.restartAttempts = 0;
      }
      if (this.process.child.exitCode === null) continue;

      const exitCode = this.process.child.exitCode;
      this.process = null;
      this.sseAbort?.abort();
      this.sseAbort = null;
      this.permissions.clear();
      this.restartAttempts += 1;
      const message = `OpenCode exited unexpectedly (exit code ${exitCode})`;
      if (this.restartAttempts > MAX_AUTO_RESTARTS) {
        this.setStatus(
          errorStatus(
            workspace,
            this.status.binary ?? null,
            this.status.version ?? null,
            `${message}. Automatic restart limit reached; click Retry to start OpenCode again.`
          )
        );
        return;
      }
      this.setStatus(
        errorStatus(workspace, this.status.binary ?? null, this.status.version ?? null, message)
      );
      await sleep(restartBackoff(this.restartAttempts));
      if (this.generation !== generation || this.process || String(this.status.state) !== 'error') return;
      try {
        const status = await this.startServerInner(workspace, binaryPath, true);
        if (status.state === 'ready') {
          generation = this.generation;
        } else {
          return;
        }
      } catch {
        return;
      }
    }
  }

  private async runSseLoop(port: number, password: string, signal: AbortSignal): Promise<void> {
    let backoff = 1000;
    let connectedOnce = false;
    while (!signal.aborted) {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/api/event`, {
          headers: { Authorization: basicAuth(password) },
          signal,
        });
        if (response.ok && response.body) {
          backoff = 1000;
          if (connectedOnce) this.emit('agent://resync', {});
          connectedOnce = true;
          const reader = response.body.getReader();
          let buffer: Buffer = Buffer.alloc(0);
          while (!signal.aborted) {
            const { value, done } = await reader.read();
            if (done) break;
            if (!value) continue;
            buffer = Buffer.concat([buffer, Buffer.from(value)]);
            const drained = drainSseEvents(buffer);
            buffer = drained.rest;
            for (const payload of drained.events) {
              this.handleAgentEvent(payload);
            }
            if (buffer.length > SSE_MAX_BUFFER_BYTES) break;
          }
        }
      } catch {
        if (signal.aborted) return;
      }
      await sleep(backoff, signal);
      backoff = Math.min(backoff * 2, SSE_MAX_BACKOFF_MS);
    }
  }

  private handleAgentEvent(payload: unknown): void {
    if (!payload || typeof payload !== 'object') return;
    const event = payload as { type?: unknown; data?: unknown };
    const eventType = typeof event.type === 'string' ? event.type : '';
    if (eventType === 'permission.asked') {
      const data = event.data && typeof event.data === 'object' ? event.data : payload;
      const permission = parsePermission(data);
      if (permission) {
        this.permissions.set(permission.id, permission);
        this.emit('agent://permission', permission);
      }
    } else if (eventType.startsWith('permission.')) {
      const data = (event.data && typeof event.data === 'object' ? event.data : payload) as Record<
        string,
        unknown
      >;
      const requestId =
        (typeof data.requestID === 'string' && data.requestID) ||
        (typeof data.requestId === 'string' && data.requestId) ||
        (typeof data.id === 'string' && data.id) ||
        '';
      if (requestId && this.permissions.delete(requestId)) {
        this.emit('agent://permission-resolved', { requestId });
      }
    }
    this.emit('agent://event', payload);
  }

  private async apiRequest(method: string, path: string, body?: unknown): Promise<any> {
    if (!this.process) throw new Error('OpenCode server is not running');
    const { port, password } = this.process;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 120_000);
    try {
      const headers: Record<string, string> = { Authorization: basicAuth(password) };
      let payload: string | undefined;
      if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
        payload = JSON.stringify(body);
      }
      let response: Response;
      try {
        response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method,
          headers,
          body: payload,
          signal: controller.signal,
        });
      } catch (error) {
        throw new Error(`OpenCode request failed: ${errorMessage(error)}`);
      }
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
    } finally {
      clearTimeout(timer);
    }
  }

  async listSessions(options: {
    directory?: string | null;
    parentId?: string | null;
    archived?: boolean | null;
    search?: string | null;
    limit?: number | null;
    order?: string | null;
    cursor?: string | null;
  }): Promise<any> {
    const params: Array<[string, string]> = [];
    if (options.directory?.trim()) params.push(['directory', canonicalizeDirectory(options.directory)]);
    if (options.parentId != null) {
      params.push([
        'parentID',
        options.parentId === 'root' || options.parentId === 'null' ? 'null' : options.parentId,
      ]);
    }
    if (options.archived != null) params.push(['archived', String(options.archived)]);
    if (options.search) params.push(['search', options.search]);
    if (options.limit != null) params.push(['limit', String(options.limit)]);
    if (options.order) params.push(['order', options.order]);
    if (options.cursor) params.push(['cursor', options.cursor]);
    const path = params.length ? `/api/session?${encodeParams(params)}` : '/api/session';
    return this.apiRequest('GET', path);
  }

  async createSession(
    title: string | null,
    agent: string | null,
    model: unknown,
    parentId: string | null
  ): Promise<any> {
    const body: Record<string, unknown> = {};
    if (title != null) body.title = title;
    if (agent != null) body.agent = agent;
    if (model != null) body.model = model;
    if (parentId != null) body.parentID = parentId;
    return this.apiRequest('POST', '/api/session', body);
  }

  getSession(sessionId: string): Promise<any> {
    return this.apiRequest('GET', `/api/session/${sessionId}`);
  }

  updateSession(
    sessionId: string,
    title: string | null,
    archived: boolean | null
  ): Promise<any> {
    const body: Record<string, unknown> = {};
    if (title != null) body.title = title;
    if (archived != null) body.archived = archived;
    return this.apiRequest('PATCH', `/api/session/${sessionId}`, body);
  }

  deleteSession(sessionId: string): Promise<any> {
    return this.apiRequest('DELETE', `/api/session/${sessionId}`);
  }

  forkSession(sessionId: string, before: string | null): Promise<any> {
    const body: Record<string, unknown> = {};
    if (before != null) body.before = before;
    return this.apiRequest('POST', `/api/session/${sessionId}/fork`, body);
  }

  compactSession(sessionId: string): Promise<any> {
    return this.apiRequest('POST', `/api/session/${sessionId}/compact`, {});
  }

  revertStage(sessionId: string, messageId: string, files: boolean | null): Promise<any> {
    const body: Record<string, unknown> = { messageID: messageId };
    if (files != null) body.files = files;
    return this.apiRequest('POST', `/api/session/${sessionId}/revert/stage`, body);
  }

  revertCommit(sessionId: string): Promise<any> {
    return this.apiRequest('POST', `/api/session/${sessionId}/revert/commit`);
  }

  revertClear(sessionId: string): Promise<any> {
    return this.apiRequest('DELETE', `/api/session/${sessionId}/revert`);
  }

  async getMessages(sessionId: string): Promise<any> {
    const all: unknown[] = [];
    let cursor: string | null = null;
    let page = 0;
    while (true) {
      const path = cursor
        ? `/api/session/${sessionId}/message?${encodeParams([['cursor', cursor]])}`
        : `/api/session/${sessionId}/message?${encodeParams([['order', 'asc']])}`;
      const value = await this.apiRequest('GET', path);
      const pageData = Array.isArray(value?.data) ? value.data : [];
      all.push(...pageData);
      const next =
        typeof value?.cursor?.next === 'string' && value.cursor.next ? value.cursor.next : null;
      if (!next || pageData.length === 0) break;
      cursor = next;
      page += 1;
      if (page > 200 || all.length > 50_000) break;
    }
    return { data: all, cursor: { previous: null, next: null } };
  }

  sendPrompt(sessionId: string, text: string, extra: unknown): Promise<any> {
    const body: Record<string, unknown> = { text };
    if (extra && typeof extra === 'object' && !Array.isArray(extra)) {
      for (const [key, value] of Object.entries(extra as Record<string, unknown>)) {
        if (key !== 'text') body[key] = value;
      }
    }
    return this.apiRequest('POST', `/api/session/${sessionId}/prompt`, body);
  }

  runCommand(sessionId: string, name: string, text: string, extra: unknown): Promise<any> {
    const body: Record<string, unknown> = { name, text };
    if (extra && typeof extra === 'object' && !Array.isArray(extra)) {
      for (const [key, value] of Object.entries(extra as Record<string, unknown>)) {
        if (key !== 'name' && key !== 'text') body[key] = value;
      }
    }
    return this.apiRequest('POST', `/api/session/${sessionId}/command`, body);
  }

  setSessionAgent(sessionId: string, agent: string): Promise<any> {
    if (!agent.trim()) return Promise.reject(new Error('Agent mode is required'));
    return this.apiRequest('POST', `/api/session/${sessionId}/agent`, { agent });
  }

  setSessionModel(sessionId: string, model: unknown): Promise<any> {
    return this.apiRequest('POST', `/api/session/${sessionId}/model`, { model });
  }

  abortSession(sessionId: string): Promise<any> {
    return this.apiRequest('POST', `/api/session/${sessionId}/interrupt`);
  }

  listPermissions(sessionId: string): Promise<any> {
    return this.apiRequest('GET', `/api/session/${sessionId}/permission`);
  }

  async respondPermission(
    sessionId: string,
    requestId: string,
    decision: string,
    message: string | null
  ): Promise<any> {
    if (!['once', 'always', 'reject'].includes(decision)) {
      throw new Error(`Invalid permission decision: ${decision}`);
    }
    const body: Record<string, unknown> = { decision };
    if (message != null) body.message = message;
    const result = await this.apiRequest(
      'POST',
      `/api/session/${sessionId}/permission/${requestId}/reply`,
      body
    );
    if (this.permissions.delete(requestId)) {
      this.emit('agent://permission-resolved', { requestId });
    }
    return result;
  }

  listSavedPermissions(): Promise<any> {
    return this.apiRequest('GET', '/api/permission/saved');
  }

  updateSavedPermission(
    permissionId: string,
    action: string | null,
    resource: string | null
  ): Promise<any> {
    const body: Record<string, unknown> = {};
    if (action != null) body.action = action;
    if (resource != null) body.resource = resource;
    return this.apiRequest('PATCH', `/api/permission/saved/${permissionId}`, body);
  }

  deleteSavedPermission(permissionId: string): Promise<any> {
    return this.apiRequest('DELETE', `/api/permission/saved/${permissionId}`);
  }

  listAgents(): Promise<any> {
    return this.apiRequest('GET', '/api/agent');
  }

  listCommands(): Promise<any> {
    return this.apiRequest('GET', '/api/command');
  }

  listModels(): Promise<any> {
    return this.apiRequest('GET', '/api/model');
  }

  getDefaultModel(): Promise<any> {
    return this.apiRequest('GET', '/api/model/default');
  }

  listProviders(): Promise<any> {
    return this.apiRequest('GET', '/api/provider');
  }

  listSkills(): Promise<any> {
    return this.apiRequest('GET', '/api/skill');
  }

  listMcp(): Promise<any> {
    return this.apiRequest('GET', '/api/mcp');
  }

  listMcpResources(): Promise<any> {
    return this.apiRequest('GET', '/api/mcp/resource');
  }

  listPlugins(): Promise<any> {
    return this.apiRequest('GET', '/api/plugin');
  }

  checkPluginUpdates(target: string | null): Promise<any> {
    return this.apiRequest('POST', '/api/plugin/check', { target });
  }

  updatePlugins(targets: string[]): Promise<any> {
    return this.apiRequest('POST', '/api/plugin/update', { targets });
  }

  getConfig(): Promise<any> {
    return this.apiRequest('GET', '/api/config');
  }

  reloadConfig(): Promise<any> {
    return this.apiRequest('POST', '/api/location/reload');
  }

  listIntegrations(): Promise<any> {
    return this.apiRequest('GET', '/api/integration');
  }

  getIntegration(integrationId: string): Promise<any> {
    return this.apiRequest('GET', `/api/integration/${integrationId}`);
  }

  connectIntegrationOAuth(
    integrationId: string,
    methodId: string,
    answer: unknown,
    label: string | null
  ): Promise<any> {
    return this.apiRequest('POST', `/api/integration/${integrationId}/connect/oauth`, {
      methodID: methodId,
      answer,
      label,
    });
  }

  getIntegrationOAuthAttempt(integrationId: string, attemptId: string): Promise<any> {
    return this.apiRequest(
      'GET',
      `/api/integration/${integrationId}/connect/oauth/${attemptId}`
    );
  }

  completeIntegrationOAuth(
    integrationId: string,
    attemptId: string,
    code: string | null
  ): Promise<any> {
    return this.apiRequest(
      'POST',
      `/api/integration/${integrationId}/connect/oauth/${attemptId}/complete`,
      { code }
    );
  }

  cancelIntegrationOAuth(integrationId: string, attemptId: string): Promise<any> {
    return this.apiRequest(
      'DELETE',
      `/api/integration/${integrationId}/connect/oauth/${attemptId}`
    );
  }

  connectIntegrationKey(
    integrationId: string,
    key: string,
    answer: unknown,
    label: string | null
  ): Promise<any> {
    return this.apiRequest('POST', `/api/integration/${integrationId}/connect/key`, {
      key,
      answer,
      label,
    });
  }

  connectIntegrationCommand(
    integrationId: string,
    methodId: string,
    label: string | null
  ): Promise<any> {
    return this.apiRequest('POST', `/api/integration/${integrationId}/connect/command`, {
      methodID: methodId,
      label,
    });
  }

  getIntegrationCommandAttempt(integrationId: string, attemptId: string): Promise<any> {
    return this.apiRequest(
      'GET',
      `/api/integration/${integrationId}/connect/command/${attemptId}`
    );
  }

  cancelIntegrationCommand(integrationId: string, attemptId: string): Promise<any> {
    return this.apiRequest(
      'DELETE',
      `/api/integration/${integrationId}/connect/command/${attemptId}`
    );
  }

  connectIntegrationExternal(
    integrationId: string,
    methodId: string,
    answer: unknown,
    label: string | null
  ): Promise<any> {
    return this.apiRequest('POST', `/api/integration/${integrationId}/connect/external`, {
      methodID: methodId,
      answer,
      label,
    });
  }

  listCredentials(): Promise<any> {
    return this.apiRequest('GET', '/api/credential');
  }

  createCredential(input: unknown): Promise<any> {
    return this.apiRequest('POST', '/api/credential', input);
  }

  updateCredential(credentialId: string, label: string): Promise<any> {
    return this.apiRequest('PATCH', `/api/credential/${credentialId}`, { label });
  }

  deleteCredential(credentialId: string): Promise<any> {
    return this.apiRequest('DELETE', `/api/credential/${credentialId}`);
  }

  activateCredential(credentialId: string): Promise<any> {
    return this.apiRequest('POST', `/api/credential/${credentialId}/activate`);
  }

  runSessionShell(sessionId: string, command: string): Promise<any> {
    return this.apiRequest('POST', `/api/session/${sessionId}/shell`, { command });
  }

  listShells(): Promise<any> {
    return this.apiRequest('GET', '/api/shell');
  }

  runShell(command: string): Promise<any> {
    return this.apiRequest('POST', '/api/shell', { command });
  }

  getShell(shellId: string): Promise<any> {
    return this.apiRequest('GET', `/api/shell/${shellId}`);
  }

  deleteShell(shellId: string): Promise<any> {
    return this.apiRequest('DELETE', `/api/shell/${shellId}`);
  }

  getShellOutput(shellId: string, cursor: number | null, limit: number | null): Promise<any> {
    const params: Array<[string, string]> = [];
    if (cursor != null) params.push(['cursor', String(cursor)]);
    if (limit != null) params.push(['limit', String(limit)]);
    const path = params.length
      ? `/api/shell/${shellId}/output?${encodeParams(params)}`
      : `/api/shell/${shellId}/output`;
    return this.apiRequest('GET', path);
  }

  listInbox(sessionId: string): Promise<any> {
    return this.apiRequest('GET', `/api/session/${sessionId}/inbox`);
  }

  updateInbox(sessionId: string, inboxId: string, delivery: unknown): Promise<any> {
    return this.apiRequest('PATCH', `/api/session/${sessionId}/inbox/${inboxId}`, { delivery });
  }

  cancelInbox(sessionId: string, inboxId: string): Promise<any> {
    return this.apiRequest('DELETE', `/api/session/${sessionId}/inbox/${inboxId}`);
  }

  listForms(): Promise<any> {
    return this.apiRequest('GET', '/api/form');
  }

  listSessionForms(sessionId: string): Promise<any> {
    return this.apiRequest('GET', `/api/session/${sessionId}/form`);
  }

  getSessionForm(sessionId: string, formId: string): Promise<any> {
    return this.apiRequest('GET', `/api/session/${sessionId}/form/${formId}`);
  }

  replyForm(sessionId: string, formId: string, answer: unknown): Promise<any> {
    return this.apiRequest('POST', `/api/session/${sessionId}/form/${formId}/reply`, { answer });
  }

  cancelForm(sessionId: string, formId: string, message: string | null): Promise<any> {
    const path = message
      ? `/api/session/${sessionId}/form/${formId}?${encodeParams([['message', message]])}`
      : `/api/session/${sessionId}/form/${formId}`;
    return this.apiRequest('DELETE', path);
  }

  findFiles(query: string, directory: string | null, fileType: string | null): Promise<any> {
    const params: Array<[string, string]> = [['query', query]];
    if (directory?.trim()) params.push(['location[directory]', canonicalizeDirectory(directory)]);
    if (fileType) params.push(['type', fileType]);
    return this.apiRequest('GET', `/api/fs/find?${encodeParams(params)}`);
  }
}

export { parseVersion };
