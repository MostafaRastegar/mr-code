import { createClient, type ClickHouseClient } from '@clickhouse/client';
import type { DriverCapabilities, ErGraph, ErTable, JsonValue, QueryColumn } from '../../shared/types';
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
import { escapeSingleQuoted, errorMessage, firstKeywordFor, normalizeChValue, quoteIdentifier, toClickHouseLiteral } from './utils';

interface JsonCompactResult {
  meta?: Array<{ name: string; type: string }>;
  data?: unknown[][];
  rows?: number;
}

interface ClickHouseBaseOptions {
  url: string;
  username: string;
  password: string;
  request_timeout: number;
}

class ClickHouseSession implements SqlSession {
  readonly engine = 'clickhouse' as const;
  readonly readOnly: boolean;
  private clients = new Map<string, ClickHouseClient>();
  private baseOptions: ClickHouseBaseOptions;
  private defaultDatabase: string;
  private currentAbort: AbortController | null = null;

  constructor(ctx: ConnectContext) {
    this.readOnly = Boolean(ctx.profile.readOnly);
    this.defaultDatabase = ctx.profile.database || 'default';
    const secure = (ctx.profile.sslMode || 'disable') !== 'disable';
    const host = ctx.host || ctx.profile.host || 'localhost';
    const port = ctx.port || ctx.profile.port || (secure ? 8443 : 8123);
    this.baseOptions = {
      url: `${secure ? 'https' : 'http'}://${host}:${port}`,
      username: ctx.profile.user || 'default',
      password: ctx.password || '',
      request_timeout: 30000,
    };
  }

  private clientFor(database?: string): ClickHouseClient {
    const db = database || this.defaultDatabase;
    let client = this.clients.get(db);
    if (!client) {
      client = createClient({ ...this.baseOptions, database: db });
      this.clients.set(db, client);
    }
    return client;
  }

  private settings(): Record<string, unknown> | undefined {
    if (this.readOnly) return { readonly: 1 };
    return undefined;
  }

  private resolveDb(database?: string, schema?: string): string {
    return database || schema || this.defaultDatabase;
  }

  private async jsonQuery<T>(sql: string, params?: Record<string, unknown>, database?: string): Promise<T[]> {
    try {
      const result = await this.clientFor(database).query({
        query: sql,
        query_params: params,
        format: 'JSONEachRow',
        clickhouse_settings: this.settings() as any,
      });
      return (await result.json()) as T[];
    } catch (error) {
      throw new Error(errorMessage(error));
    }
  }

  private async command(sql: string, database?: string): Promise<{ affectedRows?: number }> {
    try {
      const result = (await this.clientFor(database).command({
        query: sql,
        clickhouse_settings: this.settings() as any,
      })) as unknown as { summary?: Record<string, unknown>; response_headers?: Record<string, string> };
      const summary = result?.summary || {};
      const written = Number(summary.written_rows ?? summary.result_rows ?? NaN);
      return { affectedRows: Number.isFinite(written) ? written : undefined };
    } catch (error) {
      throw new Error(errorMessage(error));
    }
  }

  async init(): Promise<{ version: string }> {
    try {
      const rows = await this.jsonQuery<{ version: string }>('SELECT version() AS version', undefined, this.defaultDatabase);
      return { version: String(rows[0]?.version || '') };
    } catch (error) {
      throw new Error(`ClickHouse connection failed: ${errorMessage(error)}`);
    }
  }

  capabilities(): DriverCapabilities {
    return {
      rowEdit: false,
      insert: true,
      deleteRows: false,
      transactions: false,
      serverPagination: true,
      cancel: true,
    };
  }

  async close(): Promise<void> {
    const clients = Array.from(this.clients.values());
    this.clients.clear();
    for (const client of clients) {
      await client.close().catch(() => undefined);
    }
  }

  async listDatabases(): Promise<string[]> {
    const rows = await this.jsonQuery<{ name: string }>('SELECT name FROM system.databases ORDER BY name');
    return rows.map((row) => String(row.name));
  }

  async listSchemas(database?: string): Promise<string[]> {
    return this.listDatabases();
  }

  async listObjects(database?: string, schema?: string): Promise<DbObject[]> {
    const db = this.resolveDb(database, schema);
    const rows = await this.jsonQuery<{ name: string; engine: string }>(
      'SELECT name, engine FROM system.tables WHERE database = {db:String} AND is_temporary = 0 ORDER BY name',
      { db },
      db
    );
    return rows.map((row) => ({
      name: String(row.name),
      objectType: /view/i.test(String(row.engine)) ? 'view' : 'table',
    }));
  }

  async getColumns(database: string | undefined, schema: string | undefined, table: string): Promise<ColumnInfo[]> {
    const db = this.resolveDb(database, schema);
    const rows = await this.jsonQuery<{ name: string; type: string; pk: number | string }>(
      'SELECT name, type, is_in_primary_key AS pk FROM system.columns WHERE database = {db:String} AND table = {table:String} ORDER BY position',
      { db, table },
      db
    );
    return rows.map((row) => {
      const dataType = String(row.type || '');
      return {
        name: String(row.name),
        dataType,
        nullable: dataType.startsWith('Nullable('),
        isPrimaryKey: Number(row.pk) > 0,
      };
    });
  }

  async getTableMeta(database: string | undefined, schema: string | undefined, table: string): Promise<TableMeta> {
    const db = this.resolveDb(database, schema);
    const rows = await this.jsonQuery<{ total_rows: string | number; total_bytes: string | number }>(
      'SELECT total_rows, total_bytes FROM system.tables WHERE database = {db:String} AND name = {table:String}',
      { db, table },
      db
    );
    const row = rows[0];
    const rowEstimate = row ? Number(row.total_rows) : null;
    const sizeBytes = row ? Number(row.total_bytes) : null;
    const columns = await this.getColumns(db, undefined, table);
    return {
      rowEstimate: Number.isFinite(rowEstimate as number) ? (rowEstimate as number) : null,
      sizeBytes: Number.isFinite(sizeBytes as number) ? (sizeBytes as number) : null,
      primaryKey: columns.filter((column) => column.isPrimaryKey).map((column) => column.name),
    };
  }

  private buildWhere(filters: Array<{ column: string; operator: string; value?: string }>, columnTypes: Map<string, string>): string {
    const clauses: string[] = [];
    for (const filter of filters) {
      const identifier = quoteIdentifier(filter.column, 'backtick');
      const value = filter.value ?? '';
      const dataType = columnTypes.get(filter.column) || '';
      const literal = toClickHouseLiteral(value, dataType);
      const escaped = escapeSingleQuoted(value, true);
      switch (filter.operator) {
        case 'isNull':
          clauses.push(`${identifier} IS NULL`);
          break;
        case 'isNotNull':
          clauses.push(`${identifier} IS NOT NULL`);
          break;
        case 'contains':
          clauses.push(`positionCaseInsensitive(toString(${identifier}), ${escaped}) > 0`);
          break;
        case 'startsWith':
          clauses.push(`startsWith(toString(${identifier}), ${escaped})`);
          break;
        case 'endsWith':
          clauses.push(`endsWith(toString(${identifier}), ${escaped})`);
          break;
        case 'equals':
          clauses.push(`${identifier} = ${literal}`);
          break;
        case 'notEquals':
          clauses.push(`${identifier} != ${literal}`);
          break;
        case 'gt':
          clauses.push(`${identifier} > ${literal}`);
          break;
        case 'gte':
          clauses.push(`${identifier} >= ${literal}`);
          break;
        case 'lt':
          clauses.push(`${identifier} < ${literal}`);
          break;
        case 'lte':
          clauses.push(`${identifier} <= ${literal}`);
          break;
        default:
          break;
      }
    }
    return clauses.length > 0 ? ` WHERE ${clauses.join(' AND ')}` : '';
  }

  async readTable(args: TableQueryArgs): Promise<TableReadResult> {
    const db = this.resolveDb(args.database, args.schema);
    const table = args.table;
    const columnInfos = await this.getColumns(db, undefined, table);
    const columnTypes = new Map(columnInfos.map((column) => [column.name, column.dataType]));
    const primaryKey = columnInfos.filter((column) => column.isPrimaryKey).map((column) => column.name);
    const where = this.buildWhere(args.filters || [], columnTypes);
    const orderParts: string[] = [];
    for (const order of args.order || []) {
      if (columnTypes.has(order.column)) {
        orderParts.push(`${quoteIdentifier(order.column, 'backtick')} ${order.direction === 'desc' ? 'DESC' : 'ASC'}`);
      }
    }
    if (orderParts.length === 0 && primaryKey.length > 0) {
      for (const column of primaryKey) orderParts.push(`${quoteIdentifier(column, 'backtick')} ASC`);
    }
    const orderSql = orderParts.length > 0 ? ` ORDER BY ${orderParts.join(', ')}` : '';
    const limit = Math.max(1, Number(args.limit) || 100);
    const offset = Math.max(0, Number(args.offset) || 0);
    const sql = `SELECT * FROM ${quoteIdentifier(db, 'backtick')}.${quoteIdentifier(table, 'backtick')}${where}${orderSql} LIMIT ${limit + 1} OFFSET ${offset}`;
    const parsed = await this.runJsonCompact(sql, db);
    const data = parsed.data || [];
    const hasMore = data.length > limit;
    const rows = data.slice(0, limit).map((row) => row.map(normalizeChValue));
    const metaColumns: QueryColumn[] = (parsed.meta || []).map((column) => ({
      name: column.name,
      dataType: column.type,
      nullable: String(column.type).startsWith('Nullable('),
      isPrimaryKey: primaryKey.includes(column.name),
    }));
    const meta = await this.getTableMeta(db, undefined, table);
    return {
      columns: metaColumns,
      rows,
      hasMore,
      estimatedRows: meta.rowEstimate,
      sizeBytes: meta.sizeBytes,
      primaryKey,
    };
  }

  private async runJsonCompact(sql: string, database?: string, withAbort = false): Promise<JsonCompactResult> {
    const abort = withAbort ? new AbortController() : null;
    if (abort) this.currentAbort = abort;
    try {
      const result = await this.clientFor(database).query({
        query: sql,
        format: 'JSONCompact',
        clickhouse_settings: this.settings() as any,
        abort_signal: abort?.signal,
      });
      return (await result.json()) as JsonCompactResult;
    } catch (error) {
      throw new Error(errorMessage(error));
    } finally {
      if (abort && this.currentAbort === abort) this.currentAbort = null;
    }
  }

  async query(sql: string, options?: QueryOptions): Promise<QueryOutcome> {
    const db = options?.database || options?.schema || this.defaultDatabase;
    const keyword = firstKeywordFor(sql);
    const isRead = ['select', 'with', 'show', 'describe', 'desc', 'explain', 'values', 'table'].includes(keyword);
    if (isRead) {
      const parsed = await this.runJsonCompact(sql, db, true);
      const columns: QueryColumn[] = (parsed.meta || []).map((column) => ({ name: column.name, dataType: column.type }));
      const rawRows = (parsed.data || []).map((row) => row.map(normalizeChValue));
      const maxRows = options?.maxRows && options.maxRows > 0 ? options.maxRows : 5000;
      const truncated = rawRows.length > maxRows;
      return {
        columns,
        rows: truncated ? rawRows.slice(0, maxRows) : rawRows,
        truncated,
      };
    }
    const outcome = await this.command(sql, db);
    return {
      columns: [],
      rows: [],
      affectedRows: outcome.affectedRows,
    };
  }

  async cancel(): Promise<void> {
    if (this.currentAbort) this.currentAbort.abort();
  }

  async applyChanges(request: MutationRequest): Promise<number> {
    if (this.readOnly) throw new Error('Read-only mode is enabled: changes are blocked');
    const db = this.resolveDb(request.database, request.schema);
    const target = `${quoteIdentifier(db, 'backtick')}.${quoteIdentifier(request.table, 'backtick')}`;
    const columns = await this.getColumns(db, undefined, request.table);
    const columnTypes = new Map(columns.map((column) => [column.name, column.dataType]));
    let applied = 0;
    for (const operation of request.operations) {
      if (operation.type !== 'insert') {
        throw new Error('ClickHouse does not support row updates or deletes here. Use ALTER TABLE ... UPDATE / DELETE mutations in the SQL editor.');
      }
      const entries = Object.entries(operation.values || {}).filter(([column]) => columnTypes.has(column));
      if (entries.length === 0) {
        throw new Error('An inserted row needs at least one column value for ClickHouse');
      }
      const columnsSql = entries.map(([column]) => quoteIdentifier(column, 'backtick')).join(', ');
      const valuesSql = entries
        .map(([column, value]) => toClickHouseLiteral(value, columnTypes.get(column) || ''))
        .join(', ');
      await this.command(`INSERT INTO ${target} (${columnsSql}) VALUES (${valuesSql})`, db);
      applied += 1;
    }
    return applied;
  }

  async importRows(request: ImportRequest): Promise<number> {
    if (this.readOnly) throw new Error('Read-only mode is enabled: import is blocked');
    const db = this.resolveDb(request.database, request.schema);
    const target = `${quoteIdentifier(db, 'backtick')}.${quoteIdentifier(request.table, 'backtick')}`;
    const columns = await this.getColumns(db, undefined, request.table);
    const columnTypes = new Map(columns.map((column) => [column.name, column.dataType]));
    const validColumns = request.columns.filter((column) => columnTypes.has(column));
    if (validColumns.length === 0) throw new Error('No matching columns for import');
    const columnsSql = validColumns.map((column) => quoteIdentifier(column, 'backtick')).join(', ');
    const batchSize = 500;
    let inserted = 0;
    for (let start = 0; start < request.rows.length; start += batchSize) {
      const batch = request.rows.slice(start, start + batchSize);
      const valuesSql = batch
        .map((row) => {
          const cells = validColumns.map((column, index) => {
            const sourceIndex = request.columns.indexOf(column);
            const raw = row[sourceIndex >= 0 ? sourceIndex : index] ?? null;
            return toClickHouseLiteral(raw, columnTypes.get(column) || '');
          });
          return `(${cells.join(', ')})`;
        })
        .join(', ');
      if (valuesSql) {
        await this.command(`INSERT INTO ${target} (${columnsSql}) VALUES ${valuesSql}`, db);
        inserted += batch.length;
      }
    }
    return inserted;
  }

  async getErGraph(database?: string, schema?: string): Promise<ErGraph> {
    const db = this.resolveDb(database, schema);
    const tableRows = await this.jsonQuery<{ name: string }>(
      'SELECT name FROM system.tables WHERE database = {db:String} AND engine NOT LIKE \'%View%\' AND is_temporary = 0 ORDER BY name',
      { db },
      db
    );
    let names = tableRows.map((row) => String(row.name));
    let note: string | undefined = 'ClickHouse does not define foreign keys; showing tables and columns only.';
    if (names.length > 80) {
      names = names.slice(0, 80);
      note = `${note} Showing the first 80 of ${tableRows.length} tables.`;
    }
    if (names.length === 0) return { tables: [], relations: [], note };
    const columnRows = await this.jsonQuery<{ table: string; name: string; type: string; pk: number | string }>(
      'SELECT table, name, type, is_in_primary_key AS pk FROM system.columns WHERE database = {db:String} ORDER BY table, position',
      { db },
      db
    );
    const included = new Set(names);
    const byTable = new Map<string, ErTable>();
    for (const name of names) byTable.set(name, { name, schema: db, columns: [] });
    for (const row of columnRows) {
      const tableName = String(row.table);
      const table = byTable.get(tableName);
      if (!table || !included.has(tableName)) continue;
      table.columns.push({ name: String(row.name), dataType: String(row.type), isPrimaryKey: Number(row.pk) > 0 });
    }
    return { tables: Array.from(byTable.values()), relations: [], note };
  }

  async getCompletionSchema(database?: string, schema?: string): Promise<Record<string, string[]>> {
    const db = this.resolveDb(database, schema);
    const rows = await this.jsonQuery<{ table: string; name: string }>(
      'SELECT table, name FROM system.columns WHERE database = {db:String} ORDER BY table, position',
      { db },
      db
    );
    const result: Record<string, string[]> = {};
    for (const row of rows) {
      const table = String(row.table);
      if (!result[table]) result[table] = [];
      result[table].push(String(row.name));
    }
    return result;
  }
}

export async function connect(ctx: ConnectContext): Promise<SqlSession> {
  const session = new ClickHouseSession(ctx);
  try {
    await session.init();
    return session;
  } catch (error) {
    await session.close().catch(() => undefined);
    throw error;
  }
}
