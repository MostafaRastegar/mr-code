import { Client, type ClientConfig } from 'pg';
import type { DriverCapabilities, ErGraph, ErRelation, ErTable, JsonValue, QueryColumn } from '../../shared/types';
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
import { coerceValue, errorMessage, normalizeValue, quoteIdentifier } from './utils';

const OID_TYPES: Record<number, string> = {
  16: 'boolean',
  17: 'bytea',
  18: 'char',
  19: 'name',
  20: 'bigint',
  21: 'smallint',
  23: 'integer',
  25: 'text',
  26: 'oid',
  114: 'json',
  700: 'real',
  701: 'double precision',
  790: 'money',
  869: 'inet',
  1042: 'character',
  1043: 'character varying',
  1082: 'date',
  1083: 'time',
  1114: 'timestamp',
  1184: 'timestamptz',
  1186: 'interval',
  1266: 'timetz',
  1700: 'numeric',
  2950: 'uuid',
  3802: 'jsonb',
  1000: 'boolean[]',
  1005: 'smallint[]',
  1007: 'integer[]',
  1009: 'text[]',
  1015: 'varchar[]',
  1016: 'bigint[]',
  1021: 'float4[]',
  1022: 'float8[]',
  1028: 'oid[]',
  1115: 'timestamp[]',
  1182: 'date[]',
  1185: 'timestamptz[]',
  1231: 'numeric[]',
  2951: 'uuid[]',
};

function oidTypeName(oid: number): string {
  return OID_TYPES[oid] || `oid:${oid}`;
}

function escapeLike(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

function buildWhere(filters: Array<{ column: string; operator: string; value?: string }>, columnTypes: Map<string, string>): { clause: string; params: unknown[] } {
  const clauses: string[] = [];
  const params: unknown[] = [];
  for (const filter of filters) {
    const identifier = quoteIdentifier(filter.column);
    const value = filter.value ?? '';
    const dataType = columnTypes.get(filter.column) || '';
    switch (filter.operator) {
      case 'isNull':
        clauses.push(`${identifier} IS NULL`);
        break;
      case 'isNotNull':
        clauses.push(`${identifier} IS NOT NULL`);
        break;
      case 'contains':
        params.push(`%${escapeLike(value)}%`);
        clauses.push(`CAST(${identifier} AS TEXT) ILIKE $${params.length} ESCAPE '\\'`);
        break;
      case 'startsWith':
        params.push(`${escapeLike(value)}%`);
        clauses.push(`CAST(${identifier} AS TEXT) ILIKE $${params.length} ESCAPE '\\'`);
        break;
      case 'endsWith':
        params.push(`%${escapeLike(value)}`);
        clauses.push(`CAST(${identifier} AS TEXT) ILIKE $${params.length} ESCAPE '\\'`);
        break;
      case 'equals':
        params.push(coerceValue(value, dataType, 'pg'));
        clauses.push(`${identifier} = $${params.length}`);
        break;
      case 'notEquals':
        params.push(coerceValue(value, dataType, 'pg'));
        clauses.push(`${identifier} <> $${params.length}`);
        break;
      case 'gt':
        params.push(coerceValue(value, dataType, 'pg'));
        clauses.push(`${identifier} > $${params.length}`);
        break;
      case 'gte':
        params.push(coerceValue(value, dataType, 'pg'));
        clauses.push(`${identifier} >= $${params.length}`);
        break;
      case 'lt':
        params.push(coerceValue(value, dataType, 'pg'));
        clauses.push(`${identifier} < $${params.length}`);
        break;
      case 'lte':
        params.push(coerceValue(value, dataType, 'pg'));
        clauses.push(`${identifier} <= $${params.length}`);
        break;
      default:
        break;
    }
  }
  return { clause: clauses.length > 0 ? ` WHERE ${clauses.join(' AND ')}` : '', params };
}

class PostgresSession implements SqlSession {
  readonly engine = 'postgres' as const;
  readonly readOnly: boolean;
  private client: Client;
  private config: ClientConfig;
  private backendPid: number | null = null;
  private mainDatabase: string | undefined;
  private baseConfig: ClientConfig;

  constructor(ctx: ConnectContext) {
    this.readOnly = Boolean(ctx.profile.readOnly);
    const host = ctx.host || ctx.profile.host || 'localhost';
    const port = ctx.port || ctx.profile.port || 5432;
    const sslMode = ctx.profile.sslMode || 'disable';
    const ssl = sslMode === 'disable' ? false : sslMode === 'verify-full' ? { rejectUnauthorized: true } : { rejectUnauthorized: false };
    this.baseConfig = {
      host,
      port,
      user: ctx.profile.user || undefined,
      password: ctx.password || undefined,
      ssl,
      connectionTimeoutMillis: 15000,
      application_name: 'mrcode-db-explorer',
    };
    this.mainDatabase = ctx.profile.database || undefined;
    this.config = { ...this.baseConfig, database: this.mainDatabase };
    this.client = new Client(this.config);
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

  private async newClient(database?: string): Promise<Client> {
    const client = new Client({ ...this.baseConfig, database: database ?? this.mainDatabase });
    await client.connect();
    if (this.readOnly) {
      await client.query('SET default_transaction_read_only = on');
    }
    return client;
  }

  async init(): Promise<{ version: string }> {
    try {
      await this.client.connect();
    } catch (error) {
      throw new Error(`PostgreSQL connection failed: ${errorMessage(error)}`);
    }
    const pidResult = await this.client.query('SELECT pg_backend_pid() AS pid');
    this.backendPid = Number(pidResult.rows[0]?.pid ?? 0) || null;
    if (this.readOnly) {
      await this.client.query('SET default_transaction_read_only = on');
    }
    const versionResult = await this.client.query('SELECT version() AS version');
    return { version: String(versionResult.rows[0]?.version || '') };
  }

  private async withClient<T>(database: string | undefined, fn: (client: Client) => Promise<T>): Promise<T> {
    if (!database || database === this.mainDatabase) return fn(this.client);
    const client = await this.newClient(database);
    try {
      return await fn(client);
    } finally {
      await client.end().catch(() => undefined);
    }
  }

  private async setSchema(client: Client, schema: string | undefined): Promise<void> {
    if (!schema) return;
    await client.query(`SET search_path TO ${quoteIdentifier(schema)}`);
  }

  async close(): Promise<void> {
    await this.client.end().catch(() => undefined);
  }

  async listDatabases(): Promise<string[]> {
    const result = await this.client.query('SELECT datname FROM pg_database WHERE datistemplate = false AND datallowconn = true ORDER BY datname');
    return result.rows.map((row) => String(row.datname));
  }

  async listSchemas(database?: string): Promise<string[]> {
    return this.withClient(database, async (client) => {
      const result = await client.query(
        "SELECT schema_name FROM information_schema.schemata WHERE schema_name NOT IN ('pg_catalog','information_schema') AND schema_name NOT LIKE 'pg_toast%' AND schema_name NOT LIKE 'pg_temp%' ORDER BY schema_name"
      );
      return result.rows.map((row) => String(row.schema_name));
    });
  }

  async listObjects(database?: string, schema?: string): Promise<DbObject[]> {
    return this.withClient(database, async (client) => {
      const schemaName = schema || 'public';
      const result = await client.query(
        `SELECT table_name AS name, table_type AS type FROM information_schema.tables WHERE table_schema = $1
         UNION ALL
         SELECT matviewname AS name, 'MATERIALIZED VIEW' AS type FROM pg_matviews WHERE schemaname = $1
         ORDER BY name`,
        [schemaName]
      );
      return result.rows.map((row) => ({
        name: String(row.name),
        objectType: String(row.type).includes('VIEW') ? 'view' : 'table',
      }));
    });
  }

  async getColumns(database: string | undefined, schema: string | undefined, table: string): Promise<ColumnInfo[]> {
    return this.withClient(database, async (client) => {
      const schemaName = schema || 'public';
      const result = await client.query(
        `SELECT c.column_name, c.data_type, c.is_nullable, c.column_default,
           EXISTS(
             SELECT 1 FROM information_schema.table_constraints tc
             JOIN information_schema.key_column_usage kcu
               ON tc.constraint_name = kcu.constraint_name
              AND tc.table_schema = kcu.table_schema
              AND tc.table_name = kcu.table_name
             WHERE tc.constraint_type = 'PRIMARY KEY'
               AND tc.table_schema = c.table_schema
               AND tc.table_name = c.table_name
               AND kcu.column_name = c.column_name
           ) AS is_pk
         FROM information_schema.columns c
         WHERE c.table_schema = $1 AND c.table_name = $2
         ORDER BY c.ordinal_position`,
        [schemaName, table]
      );
      return result.rows.map((row) => ({
        name: String(row.column_name),
        dataType: String(row.data_type || ''),
        nullable: row.is_nullable === 'YES',
        isPrimaryKey: Boolean(row.is_pk),
        defaultValue: row.column_default === null || row.column_default === undefined ? null : String(row.column_default),
      }));
    });
  }

  async getTableMeta(database: string | undefined, schema: string | undefined, table: string): Promise<TableMeta> {
    return this.withClient(database, async (client) => {
      const schemaName = schema || 'public';
      let rowEstimate: number | null = null;
      let sizeBytes: number | null = null;
      try {
        const sizeResult = await client.query(
          `SELECT c.reltuples::bigint AS row_estimate, pg_total_relation_size(c.oid) AS size_bytes
           FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = $1 AND c.relname = $2`,
          [schemaName, table]
        );
        const row = sizeResult.rows[0];
        if (row) {
          const estimate = Number(row.row_estimate);
          rowEstimate = Number.isFinite(estimate) && estimate >= 0 ? estimate : null;
          const size = Number(row.size_bytes);
          sizeBytes = Number.isFinite(size) ? size : null;
        }
      } catch {
        rowEstimate = null;
        sizeBytes = null;
      }
      const pkResult = await client.query(
        `SELECT kcu.column_name
         FROM information_schema.table_constraints tc
         JOIN information_schema.key_column_usage kcu
           ON tc.constraint_name = kcu.constraint_name
          AND tc.table_schema = kcu.table_schema
          AND tc.table_name = kcu.table_name
         WHERE tc.constraint_type = 'PRIMARY KEY' AND tc.table_schema = $1 AND tc.table_name = $2
         ORDER BY kcu.ordinal_position`,
        [schemaName, table]
      );
      return {
        rowEstimate,
        sizeBytes,
        primaryKey: pkResult.rows.map((row) => String(row.column_name)),
      };
    });
  }

  async readTable(args: TableQueryArgs): Promise<TableReadResult> {
    const database = args.database;
    const schema = args.schema || 'public';
    const table = args.table;
    return this.withClient(database, async (client) => {
      const columns = await this.getColumns(database, schema, table);
      const columnTypes = new Map(columns.map((column) => [column.name, column.dataType]));
      const primaryKey = columns.filter((column) => column.isPrimaryKey).map((column) => column.name);
      const { clause, params } = buildWhere(args.filters || [], columnTypes);
      const orderParts: string[] = [];
      for (const order of args.order || []) {
        if (columnTypes.has(order.column)) {
          orderParts.push(`${quoteIdentifier(order.column)} ${order.direction === 'desc' ? 'DESC' : 'ASC'}`);
        }
      }
      if (orderParts.length === 0 && primaryKey.length > 0) {
        for (const column of primaryKey) orderParts.push(`${quoteIdentifier(column)} ASC`);
      }
      const orderSql = orderParts.length > 0 ? ` ORDER BY ${orderParts.join(', ')}` : '';
      const limit = Math.max(1, Number(args.limit) || 100);
      const offset = Math.max(0, Number(args.offset) || 0);
      const sql = `SELECT * FROM ${quoteIdentifier(schema)}.${quoteIdentifier(table)}${clause}${orderSql} LIMIT ${limit + 1} OFFSET ${offset}`;
      const started = Date.now();
      const result = await client.query({ text: sql, values: params, rowMode: 'array' });
      const rawRows = (result.rows as unknown as unknown[][]) || [];
      const hasMore = rawRows.length > limit;
      const rows = rawRows.slice(0, limit).map((row) => row.map(normalizeValue));
      const fields = result.fields || [];
      const queryColumns: QueryColumn[] = fields.map((field) => ({
        name: field.name,
        dataType: columnTypes.get(field.name) || oidTypeName(field.dataTypeID),
        nullable: columns.find((column) => column.name === field.name)?.nullable,
        isPrimaryKey: primaryKey.includes(field.name),
      }));
      const meta = await this.getTableMeta(database, schema, table);
      void started;
      return {
        columns: queryColumns,
        rows,
        hasMore,
        estimatedRows: meta.rowEstimate,
        sizeBytes: meta.sizeBytes,
        primaryKey,
      };
    });
  }

  async query(sql: string, options?: QueryOptions): Promise<QueryOutcome> {
    const database = options?.database;
    return this.withClient(database, async (client) => {
      await this.setSchema(client, options?.schema);
      const result = await client.query({ text: sql, rowMode: 'array' });
      const fields = result.fields || [];
      const columns: QueryColumn[] = fields.map((field) => ({
        name: field.name,
        dataType: oidTypeName(field.dataTypeID),
      }));
      const rowsRaw = ((result.rows as unknown as unknown[][]) || []).map((row) => row.map(normalizeValue));
      const maxRows = options?.maxRows && options.maxRows > 0 ? options.maxRows : 5000;
      const truncated = rowsRaw.length > maxRows;
      const rows = truncated ? rowsRaw.slice(0, maxRows) : rowsRaw;
      return {
        columns,
        rows,
        affectedRows: result.command && result.command !== 'SELECT' && rowsRaw.length === 0 ? result.rowCount ?? 0 : undefined,
        truncated,
      };
    });
  }

  async cancel(): Promise<void> {
    if (!this.backendPid) return;
    const client = await this.newClient();
    try {
      await client.query('SELECT pg_cancel_backend($1)', [this.backendPid]);
    } finally {
      await client.end().catch(() => undefined);
    }
  }

  async applyChanges(request: MutationRequest): Promise<number> {
    if (this.readOnly) throw new Error('Read-only mode is enabled: changes are blocked');
    const schema = request.schema || 'public';
    const target = `${quoteIdentifier(schema)}.${quoteIdentifier(request.table)}`;
    return this.withClient(request.database, async (client) => {
      const columns = await this.getColumns(request.database, schema, request.table);
      const columnTypes = new Map(columns.map((column) => [column.name, column.dataType]));
      await client.query('BEGIN');
      try {
        let applied = 0;
        for (const operation of request.operations) {
          if (operation.type === 'update') {
            const changes = Object.entries(operation.changes || {}).filter(([column]) => columnTypes.has(column));
            if (changes.length === 0) continue;
            const values = changes.map(([column, value]) => coerceValue(value, columnTypes.get(column) || '', 'pg'));
            const setSql = changes.map(([column], index) => `${quoteIdentifier(column)} = $${index + 1}`).join(', ');
            const pkEntries = Object.entries(operation.pk || {});
            if (pkEntries.length === 0) throw new Error('Missing primary key for update');
            const whereParts = pkEntries.map(([column, value], index) => {
              values.push(coerceValue(value, columnTypes.get(column) || '', 'pg'));
              return `${quoteIdentifier(column)} = $${changes.length + index + 1}`;
            });
            await client.query(`UPDATE ${target} SET ${setSql} WHERE ${whereParts.join(' AND ')}`, values);
            applied += 1;
          } else if (operation.type === 'delete') {
            const pkEntries = Object.entries(operation.pk || {});
            if (pkEntries.length === 0) throw new Error('Missing primary key for delete');
            const values: unknown[] = [];
            const whereParts = pkEntries.map(([column, value], index) => {
              values.push(coerceValue(value, columnTypes.get(column) || '', 'pg'));
              return `${quoteIdentifier(column)} = $${index + 1}`;
            });
            await client.query(`DELETE FROM ${target} WHERE ${whereParts.join(' AND ')}`, values);
            applied += 1;
          } else if (operation.type === 'insert') {
            const entries = Object.entries(operation.values || {}).filter(([column]) => columnTypes.has(column));
            if (entries.length === 0) {
              await client.query(`INSERT INTO ${target} DEFAULT VALUES`);
            } else {
              const columnsSql = entries.map(([column]) => quoteIdentifier(column)).join(', ');
              const placeholders = entries.map((_, index) => `$${index + 1}`).join(', ');
              const values = entries.map(([column, value]) => coerceValue(value, columnTypes.get(column) || '', 'pg'));
              await client.query(`INSERT INTO ${target} (${columnsSql}) VALUES (${placeholders})`, values);
            }
            applied += 1;
          }
        }
        await client.query('COMMIT');
        return applied;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      }
    });
  }

  async importRows(request: ImportRequest): Promise<number> {
    if (this.readOnly) throw new Error('Read-only mode is enabled: import is blocked');
    const schema = request.schema || 'public';
    const target = `${quoteIdentifier(schema)}.${quoteIdentifier(request.table)}`;
    return this.withClient(request.database, async (client) => {
      const columns = await this.getColumns(request.database, schema, request.table);
      const columnTypes = new Map(columns.map((column) => [column.name, column.dataType]));
      const validColumns = request.columns.filter((column) => columnTypes.has(column));
      if (validColumns.length === 0) throw new Error('No matching columns for import');
      await client.query('BEGIN');
      try {
        const columnsSql = validColumns.map((column) => quoteIdentifier(column)).join(', ');
        const placeholders = validColumns.map((_, index) => `$${index + 1}`).join(', ');
        const insertSql = `INSERT INTO ${target} (${columnsSql}) VALUES (${placeholders})`;
        for (const row of request.rows) {
          const values = validColumns.map((column, columnIndex) => {
            const sourceIndex = request.columns.indexOf(column);
            const raw = row[sourceIndex >= 0 ? sourceIndex : columnIndex] ?? null;
            return coerceValue(raw, columnTypes.get(column) || '', 'pg');
          });
          await client.query(insertSql, values);
        }
        await client.query('COMMIT');
        return request.rows.length;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      }
    });
  }

  async getErGraph(database?: string, schema?: string): Promise<ErGraph> {
    const schemaName = schema || 'public';
    return this.withClient(database, async (client) => {
      const tablesResult = await client.query(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = $1 AND table_type = 'BASE TABLE' ORDER BY table_name",
        [schemaName]
      );
      let tableNames = tablesResult.rows.map((row) => String(row.table_name));
      let note: string | undefined;
      if (tableNames.length > 80) {
        tableNames = tableNames.slice(0, 80);
        note = `Showing the first 80 of ${tablesResult.rows.length} tables`;
      }
      if (tableNames.length === 0) return { tables: [], relations: [], note };
      const columnsResult = await client.query(
        'SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = $1 ORDER BY table_name, ordinal_position',
        [schemaName]
      );
      const pkResult = await client.query(
        `SELECT tc.table_name, kcu.column_name
         FROM information_schema.table_constraints tc
         JOIN information_schema.key_column_usage kcu
           ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema AND tc.table_name = kcu.table_name
         WHERE tc.constraint_type = 'PRIMARY KEY' AND tc.table_schema = $1`,
        [schemaName]
      );
      const fkResult = await client.query(
        `SELECT tc.table_name AS from_table, kcu.column_name AS from_column, ccu.table_name AS to_table, ccu.column_name AS to_column
         FROM information_schema.table_constraints tc
         JOIN information_schema.key_column_usage kcu
           ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema AND tc.table_name = kcu.table_name
         JOIN information_schema.constraint_column_usage ccu
           ON ccu.constraint_name = tc.constraint_name AND ccu.constraint_schema = tc.constraint_schema
         WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = $1
         ORDER BY tc.table_name, kcu.ordinal_position`,
        [schemaName]
      );
      const included = new Set(tableNames);
      const pkSet = new Set(pkResult.rows.map((row) => `${row.table_name}.${row.column_name}`));
      const tablesMap = new Map<string, ErTable>();
      for (const name of tableNames) {
        tablesMap.set(name, { name, schema: schemaName, columns: [] });
      }
      for (const row of columnsResult.rows) {
        const tableName = String(row.table_name);
        const table = tablesMap.get(tableName);
        if (!table) continue;
        table.columns.push({
          name: String(row.column_name),
          dataType: String(row.data_type || ''),
          isPrimaryKey: pkSet.has(`${tableName}.${row.column_name}`),
        });
      }
      const relations: ErRelation[] = [];
      for (const row of fkResult.rows) {
        const fromTable = String(row.from_table);
        const toTable = String(row.to_table);
        if (!included.has(fromTable) || !included.has(toTable)) continue;
        relations.push({
          fromTable,
          fromColumn: String(row.from_column),
          toTable,
          toColumn: String(row.to_column),
        });
      }
      return { tables: Array.from(tablesMap.values()), relations, note };
    });
  }

  async getCompletionSchema(database?: string, schema?: string): Promise<Record<string, string[]>> {
    const schemaName = schema || 'public';
    return this.withClient(database, async (client) => {
      const result = await client.query(
        'SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = $1 ORDER BY table_name, ordinal_position',
        [schemaName]
      );
      const schemaMap: Record<string, string[]> = {};
      for (const row of result.rows) {
        const tableName = String(row.table_name);
        if (!schemaMap[tableName]) schemaMap[tableName] = [];
        schemaMap[tableName].push(String(row.column_name));
      }
      return schemaMap;
    });
  }
}

export async function connect(ctx: ConnectContext): Promise<SqlSession> {
  const session = new PostgresSession(ctx);
  try {
    await session.init();
    return session;
  } catch (error) {
    await session.close().catch(() => undefined);
    throw error;
  }
}
