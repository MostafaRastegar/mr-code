import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { extname } from 'node:path';
import { resolveBinary, runVersionCommand, validateVersion } from './discovery';
import { discoverService, serviceAuthHeader, startSharedService, type ServiceEndpoint } from './service';
import { parsePermission } from './permissions';
import type { AgentDetection, AgentEventEmitter, AgentPermission, AgentStatus, RunningProcess } from './types';
import {
  asRecord,
  asString,
  canonicalizeDirectory,
  encodeParams,
  errorMessage,
  portFromUrl,
  reservePort,
  sleep,
} from './util';

const START_TIMEOUT_MS = 12_000;
const HEALTH_INTERVAL_MS = 1_000;
const HEALTHY_RESET_AFTER_MS = 30_000;
const MAX_AUTO_RESTARTS = 3;
const SSE_MAX_BACKOFF_MS = 30_000;
const SSE_MAX_BUFFER_BYTES = 4 * 1024 * 1024;

function stoppedStatus(): AgentStatus {
  return { state: 'stopped', binary: null, version: null, workspace: null, port: null, error: null };
}

function errorStatus(workspace: string | null, binary: string | null, version: string | null, error: string): AgentStatus {
  return { state: 'error', binary, version, workspace, port: null, error };
}

function commandFor(binary: string): { command: string; args: string[] } {
  if (process.platform === 'win32') {
    const ext = extname(binary).toLowerCase();
    if (ext === '.cmd' || ext === '.bat') return { command: 'cmd', args: ['/C', `"${binary}"`] };
  }
  return { command: binary, args: [] };
}

export class AgentRuntime {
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
  private healthCheckInFlight = false;
  private sharedHealthFailures = 0;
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
      if (this.status.state === 'ready') {
        if (this.process.workspace !== workspace) {
          this.process.workspace = workspace;
          this.status = { ...this.status, workspace };
          this.setStatus({ ...this.status });
        }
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

    let endpoint: ServiceEndpoint | null = null;
    try {
      endpoint = await startSharedService(binary, START_TIMEOUT_MS);
    } catch (sharedError) {
      this.notify('agent://log', {
        stream: 'stderr',
        line: `Shared OpenCode service unavailable (${errorMessage(
          sharedError
        )}); starting standalone server`,
      });
    }

    let running: RunningProcess;
    let serverVersion: string;
    if (endpoint) {
      const invalid = validateVersion(endpoint.version ?? '');
      if (invalid) {
        await this.setStatusIfCurrent(
          generation,
          errorStatus(workspace, binary, endpoint.version, invalid)
        );
        throw new Error(invalid);
      }
      try {
        await this.probeSessionApi(endpoint.url, endpoint.password, workspace);
      } catch (error) {
        const message = errorMessage(error);
        await this.setStatusIfCurrent(
          generation,
          errorStatus(workspace, binary, endpoint.version, message)
        );
        throw error;
      }
      if (this.generation !== generation) throw new Error('OpenCode start was cancelled');
      serverVersion = endpoint.version ?? binaryVersion;
      running = {
        child: null,
        url: endpoint.url,
        port: portFromUrl(endpoint.url),
        password: endpoint.password,
        workspace,
        binary,
        serviceId: endpoint.id || endpoint.url,
      };
    } else {
      const standalone = await this.startStandaloneServer(binary, workspace, generation);
      running = standalone.running;
      serverVersion = standalone.version;
    }

    if (this.generation !== generation) {
      if (running.child) {
        try {
          running.child.kill('SIGKILL');
        } catch {
          // ignore
        }
      }
      throw new Error('OpenCode start was cancelled');
    }

    this.process = running;
    this.status = {
      state: 'ready',
      binary,
      version: serverVersion,
      workspace,
      port: running.port,
      error: null,
    };
    if (!autoRestart) this.restartAttempts = 0;
    this.sharedHealthFailures = 0;
    this.healthySince = Date.now();
    this.permissions.clear();
    this.setStatus({ ...this.status });
    this.startSseLoop(generation);
    return this.getStatus();
  }

  private async probeSessionApi(
    url: string,
    password: string,
    workspace: string | null
  ): Promise<void> {
    try {
      const path = workspace
        ? `/api/session?limit=1&${encodeParams([
            ['directory', canonicalizeDirectory(workspace)],
          ])}`
        : '/api/session?limit=1';
      const probe = await fetch(`${url}${path}`, {
        headers: { Authorization: serviceAuthHeader(password) },
        signal: AbortSignal.timeout(5000),
      });
      if (!probe.ok) throw new Error(`session API returned ${probe.status}`);
      const value = asRecord(await probe.json());
      if (!Array.isArray(value?.data)) {
        throw new Error('unexpected session response');
      }
    } catch (error) {
      throw new Error(`OpenCode server protocol is incompatible (${errorMessage(error)})`);
    }
  }

  private async startStandaloneServer(
    binary: string,
    workspace: string | null,
    generation: number
  ): Promise<{ running: RunningProcess; version: string }> {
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

    const auth = serviceAuthHeader(password);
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
      await this.probeSessionApi(`http://127.0.0.1:${port}`, password, workspace);
    } catch (error) {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
      await this.setStatusIfCurrent(
        generation,
        errorStatus(workspace, binary, serverVersion, errorMessage(error))
      );
      throw error;
    }

    if (this.generation !== generation) {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
      throw new Error('OpenCode start was cancelled');
    }

    return {
      running: {
        child,
        url: `http://127.0.0.1:${port}`,
        port,
        password,
        workspace,
        binary,
        serviceId: null,
      },
      version: serverVersion,
    };
  }

  private startSseLoop(generation: number): void {
    if (this.sseAbort) this.sseAbort.abort();
    const abort = new AbortController();
    this.sseAbort = abort;
    void (async () => {
      let backoff = 1000;
      let connectedOnce = false;
      while (!abort.signal.aborted && this.generation === generation) {
        const running = this.process;
        if (!running) break;
        try {
          const response = await fetch(`${running.url}/api/event`, {
            headers: { Authorization: serviceAuthHeader(running.password) },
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
        if (abort.signal.aborted || this.generation !== generation) return;
        if (running.serviceId !== null) {
          await this.reconcileSharedEndpoint(generation);
        }
        await sleep(backoff, abort.signal);
        backoff = Math.min(backoff * 2, SSE_MAX_BACKOFF_MS);
      }
    })();
  }

  private async reconcileSharedEndpoint(generation: number): Promise<boolean> {
    const current = this.process;
    if (!current || current.serviceId === null) return false;
    const endpoint = await discoverService();
    if (this.generation !== generation || !this.process) return false;
    if (!endpoint) return false;
    if (endpoint.url === this.process.url && endpoint.password === this.process.password) {
      return false;
    }
    this.process = {
      ...this.process,
      url: endpoint.url,
      port: portFromUrl(endpoint.url),
      password: endpoint.password,
      serviceId: endpoint.id || endpoint.url,
    };
    this.status = {
      ...this.status,
      port: this.process.port,
      version: endpoint.version ?? this.status.version,
    };
    this.setStatus({ ...this.status });
    if (this.sseAbort) {
      this.sseAbort.abort();
      this.sseAbort = null;
    }
    this.notify('agent://resync', {});
    this.startSseLoop(generation);
    return true;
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
      const running = this.process;
      if (running.child) {
        if (running.child.exitCode === null && running.child.signalCode === null) return;
        const exitCode = running.child.exitCode ?? running.child.signalCode ?? 'unknown';
        this.handleCrash(generation, `OpenCode exited unexpectedly (${exitCode})`);
        return;
      }
      if (this.healthCheckInFlight) return;
      this.healthCheckInFlight = true;
      void this.checkSharedServiceHealth(generation, running);
    }, HEALTH_INTERVAL_MS);
  }

  private async checkSharedServiceHealth(
    generation: number,
    running: RunningProcess
  ): Promise<void> {
    let healthy = false;
    try {
      const response = await fetch(`${running.url}/api/info`, {
        headers: { Authorization: serviceAuthHeader(running.password) },
        signal: AbortSignal.timeout(1200),
      });
      healthy = response.ok;
    } catch {
      healthy = false;
    } finally {
      this.healthCheckInFlight = false;
    }
    if (this.generation !== generation || this.process !== running || this.stopped) return;
    if (healthy) {
      this.sharedHealthFailures = 0;
      return;
    }
    const changed = await this.reconcileSharedEndpoint(generation);
    if (changed) {
      this.sharedHealthFailures = 0;
      return;
    }
    this.sharedHealthFailures += 1;
    if (this.sharedHealthFailures >= 3) {
      this.sharedHealthFailures = 0;
      this.handleCrash(generation, 'OpenCode service is unreachable');
    }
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
    this.healthCheckInFlight = false;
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
    this.sharedHealthFailures = 0;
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
    if (processInfo?.child) {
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

  resolvePermission(requestId: string): void {
    if (this.permissions.delete(requestId)) {
      this.notify('agent://permission-resolved', { requestId });
    }
  }

  getConnection(): { url: string; password: string; workspace: string | null } | null {
    return this.process
      ? { url: this.process.url, password: this.process.password, workspace: this.process.workspace }
      : null;
  }

}
