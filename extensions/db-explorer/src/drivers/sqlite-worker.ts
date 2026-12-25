import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parentPort } from 'node:worker_threads';
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import type { ErGraph, ErTable, JsonValue, QueryColumn } from '../../shared/types';
import { isReadOnlyStatement, splitSqlStatements } from '../sql';
import { coerceValue, errorMessage, quoteIdentifier } from './utils';

interface WorkerRequest {
  id: number;
  method: string;
  args?: Record<string, any>;
}

interface TableColumnRow {
  name: string;
  type: string;
  notnull: number;
  dflt_value: string | null;
  pk: number;
}

let SQL: SqlJsStatic | null = null;
let db: Database | null = null;
let currentPath = ':memory:';
let readOnlyMode = false;
let dirty = false;

function requireDb(): Database {
  if (!db) throw new Error('SQLite database is not open');
  return db;
}

function normalizeSqliteValue(value: unknown): JsonValue {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Uint8Array) {
    const hex = Buffer.from(value).toString('hex');
    return `0x${hex}`;
  }
  return String(value);
}

function queryAll(sql: string, params: unknown[] = []): { columns: QueryColumn[]; rows: JsonValue[][] } {
  const statement = requireDb().prepare(sql);
  try {
    const columns = statement.getColumnNames().map((name) => ({ name, dataType: '' }));
    if (params.length > 0) statement.bind(params as any);
    const rows: JsonValue[][] = [];
    while (statement.step()) {
      rows.push((statement.get() as unknown[]).map(normalizeSqliteValue));
    }
    return { columns, rows };
  } finally {
    statement.free();
  }
}

function getColumnInfos(table: string): Array<{ name: string; dataType: string; nullable: boolean; isPrimaryKey: boolean; defaultValue: string | null }> {
  const { rows } = queryAll(`PRAGMA table_info(${quoteIdentifier(table)})`);
  return rows.map((row) => {
    const [, name, type, notnull, dflt, pk] = row as [number, string, string, number, string | null, number];
    return {
      name,
      dataType: type || 'ANY',
      nullable: !notnull,
      isPrimaryKey: Number(pk) > 0,
      defaultValue: dflt ?? null,
    };
  });
}

function listUserTables(): string[] {
  const { rows } = queryAll("SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name");
  return rows.map((row) => String(row[0]));
}

function persist(): void {
  if (!db || readOnlyMode || currentPath === ':memory:') return;
  const data = db.export();
  if (currentPath && !existsSync(currentPath)) {
    mkdirSync(dirname(currentPath), { recursive: true });
  }
  const tempPath = `${currentPath}.tmp-${process.pid}`;
  writeFileSync(tempPath, Buffer.from(data));
  renameSync(tempPath, currentPath);
  dirty = false;
}

function persistIfDirty(): void {
  if (dirty) persist();
}

async function ensureSql(): Promise<SqlJsStatic> {
  if (!SQL) {
    SQL = await initSqlJs({
      locateFile: (file: string) => join(__dirname, file),
    });
  }
  return SQL;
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
        clauses.push(`CAST(${identifier} AS TEXT) LIKE ? ESCAPE '\\'`);
        params.push(`%${escapeLike(value)}%`);
        break;
      case 'startsWith':
        clauses.push(`CAST(${identifier} AS TEXT) LIKE ? ESCAPE '\\'`);
        params.push(`${escapeLike(value)}%`);
        break;
      case 'endsWith':
        clauses.push(`CAST(${identifier} AS TEXT) LIKE ? ESCAPE '\\'`);
        params.push(`%${escapeLike(value)}`);
        break;
      case 'equals':
        clauses.push(`${identifier} = ?`);
        params.push(coerceValue(value, dataType, 'sqlite'));
        break;
      case 'notEquals':
        clauses.push(`${identifier} <> ?`);
        params.push(coerceValue(value, dataType, 'sqlite'));
        break;
      case 'gt':
        clauses.push(`${identifier} > ?`);
        params.push(coerceValue(value, dataType, 'sqlite'));
        break;
      case 'gte':
        clauses.push(`${identifier} >= ?`);
        params.push(coerceValue(value, dataType, 'sqlite'));
        break;
      case 'lt':
        clauses.push(`${identifier} < ?`);
        params.push(coerceValue(value, dataType, 'sqlite'));
        break;
      case 'lte':
        clauses.push(`${identifier} <= ?`);
        params.push(coerceValue(value, dataType, 'sqlite'));
        break;
      default:
        break;
    }
  }
  return { clause: clauses.length > 0 ? ` WHERE ${clauses.join(' AND ')}` : '', params };
}

const handlers: Record<string, (args: Record<string, any>) => Promise<unknown> | unknown> = {
  async open(args) {
    const filePath = String(args.filePath || ':memory:');
    const readOnly = Boolean(args.readOnly);
    const sql = await ensureSql();
    let data: Uint8Array | undefined;
    if (filePath !== ':memory:') {
      if (existsSync(filePath)) {
        data = new Uint8Array(readFileSync(filePath));
      } else if (readOnly) {
        throw new Error(`SQLite file not found: ${filePath}`);
      } else {
        const parent = dirname(filePath);
        if (parent && !existsSync(parent)) {
          throw new Error(`Directory does not exist: ${parent}`);
        }
      }
    }
    db = data ? new sql.Database(data) : new sql.Database();
    currentPath = filePath;
    readOnlyMode = readOnly;
    dirty = false;
    try {
      db.run('PRAGMA foreign_keys = ON');
    } catch {
      // ignore pragma errors
    }
    const versionResult = db.exec('SELECT sqlite_version()');
    const version = versionResult[0]?.values?.[0]?.[0];
    return { version: version ? String(version) : '' };
  },

  close() {
    persistIfDirty();
    if (db) {
      db.close();
      db = null;
    }
    return true;
  },

  listObjects() {
    const { rows } = queryAll("SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name");
    return rows.map((row) => ({
      name: String(row[0]),
      objectType: row[1] === 'view' ? 'view' : 'table',
    }));
  },

  getColumns(args) {
    return getColumnInfos(String(args.table));
  },

  getTableMeta(args) {
    const table = String(args.table);
    const { rows } = queryAll(`SELECT COUNT(*) FROM ${quoteIdentifier(table)}`);
    const rowEstimate = Number(rows[0]?.[0] ?? 0);
    let sizeBytes: number | null = null;
    if (currentPath !== ':memory:') {
      try {
        const pageCount = Number(queryAll('PRAGMA page_count').rows[0]?.[0] ?? 0);
        const pageSize = Number(queryAll('PRAGMA page_size').rows[0]?.[0] ?? 0);
        sizeBytes = Number.isFinite(pageCount * pageSize) ? pageCount * pageSize : null;
      } catch {
        sizeBytes = null;
      }
    }
    const columns = getColumnInfos(table);
    return {
      rowEstimate,
      sizeBytes,
      primaryKey: columns.filter((column) => column.isPrimaryKey).map((column) => column.name),
    };
  },

  readTable(args) {
    const table = String(args.table);
    const limit = Math.max(1, Number(args.limit) || 100);
    const offset = Math.max(0, Number(args.offset) || 0);
    const infos = getColumnInfos(table);
    const columnTypes = new Map(infos.map((info) => [info.name, info.dataType]));
    const primaryKey = infos.filter((info) => info.isPrimaryKey).map((info) => info.name);
    const { clause, params } = buildWhere(Array.isArray(args.filters) ? args.filters : [], columnTypes);
    const orderParts: string[] = [];
    const requestedOrder = Array.isArray(args.order) ? args.order : [];
    for (const entry of requestedOrder) {
      if (columnTypes.has(entry.column)) {
        orderParts.push(`${quoteIdentifier(entry.column)} ${entry.direction === 'desc' ? 'DESC' : 'ASC'}`);
      }
    }
    if (orderParts.length === 0 && primaryKey.length > 0) {
      for (const column of primaryKey) orderParts.push(`${quoteIdentifier(column)} ASC`);
    }
    const orderClause = orderParts.length > 0 ? ` ORDER BY ${orderParts.join(', ')}` : '';
    const sql = `SELECT * FROM ${quoteIdentifier(table)}${clause}${orderClause} LIMIT ? OFFSET ?`;
    const statement = requireDb().prepare(sql);
    try {
      statement.bind([...params, limit + 1, offset] as any);
      const columns: QueryColumn[] = statement.getColumnNames().map((name) => ({
        name,
        dataType: columnTypes.get(name) || '',
        nullable: infos.find((info) => info.name === name)?.nullable,
        isPrimaryKey: primaryKey.includes(name),
      }));
      const rows: JsonValue[][] = [];
      let count = 0;
      while (statement.step()) {
        count += 1;
        if (count <= limit) rows.push((statement.get() as unknown[]).map(normalizeSqliteValue));
      }
      const hasMore = count > limit;
      const meta = handlers.getTableMeta({ table }) as { rowEstimate: number; sizeBytes: number | null; primaryKey: string[] };
      return {
        columns,
        rows,
        hasMore,
        estimatedRows: meta.rowEstimate,
        sizeBytes: meta.sizeBytes,
        primaryKey,
      };
    } finally {
      statement.free();
    }
  },

  query(args) {
    const sql = String(args.sql || '');
    const maxRows = Math.max(1, Number(args.maxRows) || 5000);
    if (readOnlyMode && !isReadOnlyStatement(sql)) {
      throw new Error('Read-only mode is enabled: write statements are blocked');
    }
    const statements = splitSqlStatements(sql);
    if (statements.length > 1) {
      throw new Error('Execute one SQL statement at a time');
    }
    const statement = requireDb().prepare(sql);
    try {
      const columnNames = statement.getColumnNames();
      const columns: QueryColumn[] = columnNames.map((name) => ({ name, dataType: '' }));
      const rows: JsonValue[][] = [];
      let truncated = false;
      const readonlyStatement = isReadOnlyStatement(sql);
      if (columns.length > 0) {
        const drainAll = !readonlyStatement;
        while (statement.step()) {
          if (!drainAll && rows.length >= maxRows) {
            truncated = true;
            break;
          }
          rows.push((statement.get() as unknown[]).map(normalizeSqliteValue));
        }
      } else {
        statement.step();
      }
      let affectedRows: number | undefined;
      if (!readonlyStatement) {
        affectedRows = requireDb().getRowsModified();
        if (!readOnlyMode) {
          dirty = true;
          persistIfDirty();
        }
      }
      return { columns, rows, affectedRows, truncated };
    } finally {
      statement.free();
    }
  },

  applyChanges(args) {
    if (readOnlyMode) throw new Error('Read-only mode is enabled: changes are blocked');
    const table = String(args.table);
    const operations = Array.isArray(args.operations) ? args.operations : [];
    const columnTypes = new Map(getColumnInfos(table).map((info) => [info.name, info.dataType]));
    const database = requireDb();
    database.run('BEGIN');
    try {
      let applied = 0;
      for (const operation of operations) {
        if (operation.type === 'update') {
          const changes = Object.entries(operation.changes || {}) as Array<[string, JsonValue]>;
          if (changes.length === 0) continue;
          const setParts = changes.filter(([column]) => columnTypes.has(column));
          if (setParts.length === 0) continue;
          const setSql = setParts.map(([column]) => `${quoteIdentifier(column)} = ?`).join(', ');
          const values = setParts.map(([column, value]) => coerceValue(value, columnTypes.get(column) || '', 'sqlite'));
          const pkEntries = Object.entries(operation.pk || {}) as Array<[string, JsonValue]>;
          if (pkEntries.length === 0) throw new Error('Missing primary key values for update');
          const whereSql = pkEntries.map(([column]) => `${quoteIdentifier(column)} = ?`).join(' AND ');
          const pkValues = pkEntries.map(([column, value]) => coerceValue(value, columnTypes.get(column) || '', 'sqlite'));
          database.run(`UPDATE ${quoteIdentifier(table)} SET ${setSql} WHERE ${whereSql}`, [...values, ...pkValues] as any);
          applied += 1;
        } else if (operation.type === 'delete') {
          const pkEntries = Object.entries(operation.pk || {}) as Array<[string, JsonValue]>;
          if (pkEntries.length === 0) throw new Error('Missing primary key values for delete');
          const whereSql = pkEntries.map(([column]) => `${quoteIdentifier(column)} = ?`).join(' AND ');
          const pkValues = pkEntries.map(([column, value]) => coerceValue(value, columnTypes.get(column) || '', 'sqlite'));
          database.run(`DELETE FROM ${quoteIdentifier(table)} WHERE ${whereSql}`, pkValues as any);
          applied += 1;
        } else if (operation.type === 'insert') {
          const entries = Object.entries(operation.values || {}).filter(([column]) => columnTypes.has(column)) as Array<[string, JsonValue]>;
          if (entries.length === 0) {
            database.run(`INSERT INTO ${quoteIdentifier(table)} DEFAULT VALUES`);
          } else {
            const columnsSql = entries.map(([column]) => quoteIdentifier(column)).join(', ');
            const placeholders = entries.map(() => '?').join(', ');
            const values = entries.map(([column, value]) => coerceValue(value, columnTypes.get(column) || '', 'sqlite'));
            database.run(`INSERT INTO ${quoteIdentifier(table)} (${columnsSql}) VALUES (${placeholders})`, values as any);
          }
          applied += 1;
        }
      }
      database.run('COMMIT');
      dirty = true;
      persistIfDirty();
      return applied;
    } catch (error) {
      try {
        database.run('ROLLBACK');
      } catch {
        // ignore rollback failure
      }
      throw error;
    }
  },

  importRows(args) {
    if (readOnlyMode) throw new Error('Read-only mode is enabled: import is blocked');
    const table = String(args.table);
    const columns = (Array.isArray(args.columns) ? args.columns : []).map(String);
    const rows = Array.isArray(args.rows) ? args.rows : [];
    const columnTypes = new Map(getColumnInfos(table).map((info) => [info.name, info.dataType]));
    const validColumns = columns.filter((column: string) => columnTypes.has(column));
    if (validColumns.length === 0) throw new Error('No matching columns for import');
    const database = requireDb();
    database.run('BEGIN');
    try {
      const columnsSql = validColumns.map((column: string) => quoteIdentifier(column)).join(', ');
      const placeholders = validColumns.map(() => '?').join(', ');
      const statement = database.prepare(`INSERT INTO ${quoteIdentifier(table)} (${columnsSql}) VALUES (${placeholders})`);
      try {
        for (const row of rows) {
          const mapped = validColumns.map((column: string, index: number) => {
            const sourceIndex = columns.indexOf(column);
            const raw = Array.isArray(row) ? row[sourceIndex >= 0 ? sourceIndex : index] : null;
            return coerceValue(raw ?? null, columnTypes.get(column) || '', 'sqlite');
          });
          statement.run(mapped as any);
        }
      } finally {
        statement.free();
      }
      database.run('COMMIT');
      dirty = true;
      persistIfDirty();
      return rows.length;
    } catch (error) {
      try {
        database.run('ROLLBACK');
      } catch {
        // ignore
      }
      throw error;
    }
  },

  getErGraph() {
    const tables = listUserTables();
    const columnCache = new Map<string, Array<{ name: string; dataType: string; nullable: boolean; isPrimaryKey: boolean }>>();
    const erTables: ErTable[] = [];
    const relations: ErGraph['relations'] = [];
    for (const table of tables) {
      const objectRow = queryAll("SELECT type FROM sqlite_master WHERE name = ?", [table]).rows[0];
      if (objectRow && String(objectRow[0]) === 'view') continue;
      const columns = getColumnInfos(table);
      columnCache.set(table, columns);
      erTables.push({
        name: table,
        columns: columns.map((column) => ({ name: column.name, dataType: column.dataType, isPrimaryKey: column.isPrimaryKey })),
      });
    }
    for (const table of tables) {
      if (!columnCache.has(table)) continue;
      const fkRows = queryAll(`PRAGMA foreign_key_list(${quoteIdentifier(table)})`).rows;
      for (const row of fkRows) {
        const targetTable = String(row[2]);
        const fromColumn = String(row[3]);
        const toColumnRaw = row[4];
        let toColumn = toColumnRaw === null || toColumnRaw === undefined ? '' : String(toColumnRaw);
        if (!toColumn) {
          const targetColumns = columnCache.get(targetTable) || getColumnInfos(targetTable);
          toColumn = targetColumns.find((column) => column.isPrimaryKey)?.name || 'rowid';
        }
        relations.push({ fromTable: table, fromColumn, toTable: targetTable, toColumn });
      }
    }
    return { tables: erTables, relations };
  },

  getCompletionSchema() {
    const schema: Record<string, string[]> = {};
    for (const table of listUserTables()) {
      schema[table] = getColumnInfos(table).map((column) => column.name);
    }
    return schema;
  },
};

if (parentPort) {
  parentPort.on('message', async (message: WorkerRequest) => {
    const port = parentPort;
    if (!port) return;
    try {
      const handler = handlers[message.method];
      if (!handler) throw new Error(`Unknown SQLite worker method: ${message.method}`);
      const result = await handler(message.args || {});
      port.postMessage({ id: message.id, ok: true, result });
    } catch (error) {
      port.postMessage({ id: message.id, ok: false, error: errorMessage(error) });
    }
  });
}
