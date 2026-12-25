import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { DriverCapabilities, ErGraph, QueryColumn } from '../../shared/types';
import type {
  ColumnInfo,
  ConnectContext,
  DbObject,
  ImportRequest,
  MutationRequest,
  QueryOptions,
  QueryOutcome,
  SqlSession,
  TableQueryArgs,
  TableReadResult,
  TableMeta,
} from './types';

interface PendingCall {
  resolve: (value: any) => void;
  reject: (error: Error) => void;
}

class SqliteSession implements SqlSession {
  readonly engine = 'sqlite' as const;
  readonly readOnly: boolean;
  private worker: Worker | null = null;
  private pending = new Map<number, PendingCall>();
  private nextId = 1;
  private openPromise: Promise<void> | null = null;
  private filePath: string;
  private closed = false;

  constructor(ctx: ConnectContext) {
    this.readOnly = Boolean(ctx.profile.readOnly);
    this.filePath = ctx.profile.filePath || ':memory:';
  }

  capabilities(): DriverCapabilities {
    return {
      rowEdit: true,
      insert: true,
      deleteRows: true,
      transactions: true,
      serverPagination: true,
      cancel: true,
    };
  }

  private spawnWorker(): Worker {
    const workerPath = join(__dirname, 'sqlite-worker.js');
    const worker = new Worker(workerPath);
    worker.on('message', (message: { id: number; ok: boolean; result?: unknown; error?: string }) => {
      const call = this.pending.get(message.id);
      if (!call) return;
      this.pending.delete(message.id);
      if (message.ok) call.resolve(message.result);
      else call.reject(new Error(message.error || 'SQLite worker error'));
    });
    worker.on('error', (error) => {
      this.rejectAll(error instanceof Error ? error : new Error(String(error)));
    });
    worker.on('exit', (code) => {
      if (this.worker === worker) this.worker = null;
      if (code !== 0) {
        this.rejectAll(new Error(`SQLite worker exited with code ${code}`));
      }
    });
    return worker;
  }

  private rejectAll(error: Error): void {
    const calls = Array.from(this.pending.values());
    this.pending.clear();
    for (const call of calls) call.reject(error);
  }

  private rawRequest<T>(worker: Worker, method: string, args?: Record<string, unknown>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      try {
        worker.postMessage({ id, method, args });
      } catch (error) {
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  private async ensureOpen(): Promise<Worker> {
    if (this.closed) throw new Error('SQLite session is closed');
    if (this.worker) return this.worker;
    if (!this.openPromise) {
      this.openPromise = (async () => {
        const worker = this.spawnWorker();
        try {
          await this.rawRequest(worker, 'open', { filePath: this.filePath, readOnly: this.readOnly });
          this.worker = worker;
        } catch (error) {
          await worker.terminate().catch(() => undefined);
          throw error;
        } finally {
          this.openPromise = null;
        }
      })();
    }
    await this.openPromise;
    if (!this.worker) throw new Error('SQLite session failed to open');
    return this.worker;
  }

  private async request<T>(method: string, args?: Record<string, unknown>): Promise<T> {
    const worker = await this.ensureOpen();
    return this.rawRequest<T>(worker, method, args);
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    const worker = this.worker;
    this.worker = null;
    if (worker) {
      try {
        await this.rawRequest(worker, 'close', {});
      } catch {
        // ignore close errors
      }
      await worker.terminate().catch(() => undefined);
    }
    this.rejectAll(new Error('SQLite session closed'));
  }

  async closeAndReopen(): Promise<void> {
    const worker = this.worker;
    this.worker = null;
    if (worker) await worker.terminate().catch(() => undefined);
  }

  listDatabases(): Promise<string[]> {
    return Promise.resolve(['main']);
  }

  listSchemas(): Promise<string[]> {
    return Promise.resolve(['main']);
  }

  listObjects(_database?: string, _schema?: string): Promise<DbObject[]> {
    return this.request<DbObject[]>('listObjects', {});
  }

  getColumns(_database: string | undefined, _schema: string | undefined, table: string): Promise<ColumnInfo[]> {
    return this.request<ColumnInfo[]>('getColumns', { table });
  }

  getTableMeta(_database: string | undefined, _schema: string | undefined, table: string): Promise<TableMeta> {
    return this.request<TableMeta>('getTableMeta', { table });
  }

  readTable(args: TableQueryArgs): Promise<TableReadResult> {
    return this.request<TableReadResult>('readTable', args as unknown as Record<string, unknown>);
  }

  query(sql: string, options?: QueryOptions): Promise<QueryOutcome> {
    return this.request<QueryOutcome>('query', {
      sql,
      maxRows: options?.maxRows,
      database: options?.database,
      schema: options?.schema,
    });
  }

  async cancel(): Promise<void> {
    if (!this.worker) return;
    this.rejectAll(new Error('Query cancelled'));
    await this.closeAndReopen();
  }

  applyChanges(request: MutationRequest): Promise<number> {
    return this.request<number>('applyChanges', request as unknown as Record<string, unknown>);
  }

  importRows(request: ImportRequest): Promise<number> {
    return this.request<number>('importRows', request as unknown as Record<string, unknown>);
  }

  getErGraph(): Promise<ErGraph> {
    return this.request<ErGraph>('getErGraph', {});
  }

  getCompletionSchema(): Promise<Record<string, string[]>> {
    return this.request<Record<string, string[]>>('getCompletionSchema', {});
  }
}

export async function connect(ctx: ConnectContext): Promise<SqlSession> {
  const session = new SqliteSession(ctx);
  try {
    await session.listObjects();
    return session;
  } catch (error) {
    await session.close();
    throw error;
  }
}
