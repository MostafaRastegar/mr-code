import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';

export interface LspRequestMessage {
  jsonrpc: '2.0';
  id: number | string;
  method: string;
  params?: unknown;
}

export interface JsonRpcError {
  code: number;
  message: string;
  data?: unknown;
}

export class ResponseError extends Error {
  constructor(
    public readonly code: number,
    message: string,
    public readonly data?: unknown
  ) {
    super(message);
    this.name = 'ResponseError';
  }
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  method: string;
  timer?: NodeJS.Timeout;
}

type NotificationHandler = (method: string, params: unknown) => void;
type RequestHandler = (method: string, params: unknown) => unknown | Promise<unknown>;

export class JsonRpcConnection extends EventEmitter {
  private process?: ChildProcessWithoutNullStreams;
  private buffer = Buffer.alloc(0);
  private nextId = 1;
  private pending = new Map<number, PendingRequest>();
  private notificationHandler?: NotificationHandler;
  private requestHandler?: RequestHandler;
  private disposed = false;

  start(command: string, args: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv }): void {
    if (this.process) return;
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.process = child;

    child.stdout.on('data', (chunk: Buffer) => this.onData(chunk));
    child.stderr.on('data', (chunk: Buffer) => {
      this.emit('stderr', chunk.toString('utf8'));
    });
    child.on('error', (error) => {
      this.emit('error', error);
      this.rejectAll(new Error(`Language server process error: ${error.message}`));
    });
    child.on('exit', (code, signal) => {
      this.emit('exit', { code, signal });
      this.rejectAll(
        new Error(
          `Language server exited (code=${code ?? 'null'}, signal=${signal ?? 'null'})`
        )
      );
      this.process = undefined;
    });
  }

  onNotification(handler: NotificationHandler): void {
    this.notificationHandler = handler;
  }

  onRequest(handler: RequestHandler): void {
    this.requestHandler = handler;
  }

  async request<T = unknown>(method: string, params?: unknown, timeoutMs = 30000): Promise<T> {
    if (!this.process || this.disposed) {
      throw new Error('Language server is not running');
    }
    const id = this.nextId++;
    const message: LspRequestMessage = { jsonrpc: '2.0', id, method, params };
    return new Promise<T>((resolve, reject) => {
      const entry: PendingRequest = {
        resolve: (value) => resolve(value as T),
        reject,
        method,
      };
      if (timeoutMs > 0) {
        entry.timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new Error(`Language server request timed out: ${method}`));
        }, timeoutMs);
        entry.timer.unref?.();
      }
      this.pending.set(id, entry);
      try {
        this.write(message);
      } catch (error) {
        this.pending.delete(id);
        if (entry.timer) clearTimeout(entry.timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  notify(method: string, params?: unknown): void {
    if (!this.process || this.disposed) return;
    try {
      this.write({ jsonrpc: '2.0', method, params });
    } catch {
      // connection is shutting down
    }
  }

  cancelRequest(id: number, method: string): void {
    const entry = this.pending.get(id);
    if (!entry) return;
    this.notify('$/cancelRequest', { id });
  }

  private write(message: unknown): void {
    if (!this.process?.stdin || this.process.stdin.destroyed) {
      throw new Error('Language server stdin is closed');
    }
    const payload = JSON.stringify(message);
    const header = `Content-Length: ${Buffer.byteLength(payload, 'utf8')}\r\n\r\n`;
    this.process.stdin.write(header + payload);
  }

  private onData(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    for (;;) {
      const headerEnd = this.buffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) return;
      const header = this.buffer.subarray(0, headerEnd).toString('ascii');
      const match = /Content-Length:\s*(\d+)/i.exec(header);
      if (!match) {
        this.buffer = this.buffer.subarray(headerEnd + 4);
        continue;
      }
      const length = Number(match[1]);
      const total = headerEnd + 4 + length;
      if (this.buffer.length < total) return;
      const body = this.buffer.subarray(headerEnd + 4, total).toString('utf8');
      this.buffer = this.buffer.subarray(total);
      try {
        this.handleMessage(JSON.parse(body));
      } catch (error) {
        this.emit('error', error instanceof Error ? error : new Error(String(error)));
      }
    }
  }

  private handleMessage(message: any): void {
    if (!message || typeof message !== 'object') return;
    if (typeof message.method === 'string') {
      if (message.id !== undefined && message.id !== null) {
        void this.handleServerRequest(message.id, message.method, message.params);
      } else {
        try {
          this.notificationHandler?.(message.method, message.params);
        } catch (error) {
          this.emit('error', error instanceof Error ? error : new Error(String(error)));
        }
      }
      return;
    }
    if (message.id === undefined || message.id === null) return;
    const entry = this.pending.get(Number(message.id));
    if (!entry) return;
    this.pending.delete(Number(message.id));
    if (entry.timer) clearTimeout(entry.timer);
    if (message.error) {
      const error = message.error as JsonRpcError;
      entry.reject(new ResponseError(error.code ?? -32603, error.message ?? 'LSP error', error.data));
    } else {
      entry.resolve(message.result);
    }
  }

  private async handleServerRequest(id: number | string, method: string, params: unknown): Promise<void> {
    try {
      let result: unknown = null;
      if (method === 'workspace/configuration') {
        result = this.requestHandler ? await this.requestHandler(method, params) : [];
      } else if (method === 'workspace/workspaceFolders') {
        result = this.requestHandler ? await this.requestHandler(method, params) : [];
      } else if (method === 'client/registerCapability' || method === 'client/unregisterCapability') {
        result = null;
      } else if (method === 'window/workDoneProgress/create') {
        result = null;
      } else if (method === 'window/showMessageRequest') {
        result = null;
      } else if (method === 'workspace/applyEdit') {
        result = this.requestHandler ? await this.requestHandler(method, params) : { applied: false };
      } else if (this.requestHandler) {
        result = await this.requestHandler(method, params);
      }
      this.write({ jsonrpc: '2.0', id, result });
    } catch (error) {
      const err = error as { code?: number; message?: string; data?: unknown };
      this.write({
        jsonrpc: '2.0',
        id,
        error: { code: err.code ?? -32603, message: err.message ?? String(error), data: err.data },
      });
    }
  }

  private rejectAll(error: Error): void {
    for (const [, entry] of this.pending) {
      if (entry.timer) clearTimeout(entry.timer);
      entry.reject(error);
    }
    this.pending.clear();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.rejectAll(new Error('Language server connection disposed'));
    const child = this.process;
    this.process = undefined;
    if (child) {
      try {
        child.stdin.end();
      } catch {}
      try {
        child.kill('SIGTERM');
      } catch {}
      setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {}
      }, 1500).unref?.();
    }
    this.removeAllListeners();
  }
}
