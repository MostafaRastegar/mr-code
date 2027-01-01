import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { globalOpenCodeConfigDir } from './builtinOpenCode';
import {
  normalizeTerminalOptions,
  normalizeTerminalSnapshot,
  parseTerminalBridgeDescriptor,
  terminalBridgeFileName,
  type TerminalBridgeDescriptor,
  type TerminalContentSnapshot,
  type TerminalReadOptions,
} from '../terminalContent';

type TerminalContentReader = (options: TerminalReadOptions) => Promise<TerminalContentSnapshot>;

function writeJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  res.end(body);
}

function headerValue(req: IncomingMessage, name: string): string {
  const value = req.headers[name];
  if (Array.isArray(value)) return value[0] ?? '';
  return typeof value === 'string' ? value : '';
}

export class TerminalBridge {
  private server: Server | null = null;
  private descriptor: TerminalBridgeDescriptor | null = null;
  private filePath: string | null = null;

  constructor(
    private readonly readTerminal: TerminalContentReader,
    private readonly getWorkspaceRoot: () => string | null,
    private readonly configDir: string = globalOpenCodeConfigDir(),
    private readonly variant?: 'vscode'
  ) {}

  async start(): Promise<void> {
    if (this.server) return;
    const workspaceRoot = this.getWorkspaceRoot();
    const token = randomBytes(24).toString('hex');
    const server = createServer((req, res) => {
      void this.handle(req, res);
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address();
    if (!address || typeof address === 'string') {
      server.close();
      throw new Error('Terminal bridge failed to bind to a local port');
    }
    const filePath = join(this.configDir, terminalBridgeFileName(workspaceRoot, this.variant));
    const descriptor: TerminalBridgeDescriptor = {
      port: address.port,
      token,
      workspaceRoot,
      pid: process.pid,
    };
    await fs.mkdir(this.configDir, { recursive: true });
    await fs.writeFile(filePath, JSON.stringify(descriptor), { mode: 0o600 });
    this.server = server;
    this.descriptor = descriptor;
    this.filePath = filePath;
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      if (req.method !== 'GET') {
        writeJson(res, 405, { available: false, error: 'Method not allowed' });
        return;
      }
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname !== '/terminal') {
        writeJson(res, 404, { available: false, error: 'Not found' });
        return;
      }
      const token = headerValue(req, 'x-mrc-token') || url.searchParams.get('token') || '';
      if (!this.descriptor || token !== this.descriptor.token) {
        writeJson(res, 403, { available: false, error: 'Forbidden' });
        return;
      }
      const options = normalizeTerminalOptions({
        terminalId: url.searchParams.get('terminalId') ?? undefined,
        maxLines: url.searchParams.get('maxLines') ?? undefined,
        includeSelection:
          url.searchParams.get('includeSelection') === null
            ? true
            : url.searchParams.get('includeSelection') !== 'false',
      });
      const snapshot = await this.readTerminal(options);
      writeJson(res, 200, snapshot);
    } catch (error) {
      writeJson(res, 500, {
        available: false,
        source: 'mrcode',
        content: '',
        selection: '',
        truncated: false,
        lineCount: 0,
        totalLines: 0,
        terminals: [],
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async dispose(): Promise<void> {
    const server = this.server;
    const filePath = this.filePath;
    const descriptor = this.descriptor;
    this.server = null;
    this.filePath = null;
    this.descriptor = null;
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    if (filePath) {
      try {
        const existing = parseTerminalBridgeDescriptor(await fs.readFile(filePath, 'utf8'));
        if (!existing || !descriptor || existing.token === descriptor.token) {
          await fs.rm(filePath, { force: true });
        }
      } catch {
        // descriptor already gone
      }
    }
  }
}
