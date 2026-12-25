import type {
  DbProfile,
  DriverCapabilities,
  ErGraph,
  JsonValue,
  QueryColumn,
  RedisKeyData,
  RedisScanResponse,
  RedisStats,
} from '../../shared/types';

export interface TableMeta {
  rowEstimate?: number | null;
  sizeBytes?: number | null;
  primaryKey: string[];
}

export interface ColumnInfo {
  name: string;
  dataType: string;
  nullable: boolean;
  isPrimaryKey: boolean;
  defaultValue?: string | null;
}

export interface DbObject {
  name: string;
  objectType: 'table' | 'view';
}

export interface ConnectContext {
  profile: DbProfile;
  password?: string;
  host?: string;
  port?: number;
}

export interface TableReadResult {
  columns: QueryColumn[];
  rows: JsonValue[][];
  hasMore: boolean;
  estimatedRows?: number | null;
  sizeBytes?: number | null;
  primaryKey: string[];
}

export interface QueryOptions {
  database?: string;
  schema?: string;
  maxRows?: number;
}

export interface QueryOutcome {
  columns: QueryColumn[];
  rows: JsonValue[][];
  affectedRows?: number;
  truncated?: boolean;
}

export interface RowFilter {
  column: string;
  operator: string;
  value?: string;
}

export interface RowOrder {
  column: string;
  direction: 'asc' | 'desc';
}

export interface TableQueryArgs {
  database?: string;
  schema?: string;
  table: string;
  limit: number;
  offset: number;
  order?: RowOrder[];
  filters?: RowFilter[];
}

export interface MutationRequest {
  database?: string;
  schema?: string;
  table: string;
  operations: Array<
    | { type: 'update'; pk: Record<string, JsonValue>; changes: Record<string, JsonValue> }
    | { type: 'delete'; pk: Record<string, JsonValue> }
    | { type: 'insert'; values: Record<string, JsonValue> }
  >;
}

export interface ImportRequest {
  database?: string;
  schema?: string;
  table: string;
  columns: string[];
  rows: JsonValue[][];
}

export interface SqlSession {
  readonly engine: DbProfile['engine'];
  readonly readOnly: boolean;
  capabilities(): DriverCapabilities;
  close(): Promise<void>;
  listDatabases(): Promise<string[]>;
  listSchemas(database?: string): Promise<string[]>;
  listObjects(database?: string, schema?: string): Promise<DbObject[]>;
  getColumns(database: string | undefined, schema: string | undefined, table: string): Promise<ColumnInfo[]>;
  getTableMeta(database: string | undefined, schema: string | undefined, table: string): Promise<TableMeta>;
  readTable(args: TableQueryArgs): Promise<TableReadResult>;
  query(sql: string, options?: QueryOptions): Promise<QueryOutcome>;
  cancel(): Promise<void>;
  applyChanges(request: MutationRequest): Promise<number>;
  importRows(request: ImportRequest): Promise<number>;
  getErGraph(database?: string, schema?: string): Promise<ErGraph>;
  getCompletionSchema(database?: string, schema?: string): Promise<Record<string, string[]>>;
}

export interface RedisSession {
  readonly engine: 'redis';
  readonly readOnly: boolean;
  close(): Promise<void>;
  ping(): Promise<string>;
  stats(): Promise<RedisStats>;
  scan(cursor: string, pattern: string, type: string | undefined, count: number): Promise<RedisScanResponse>;
  getKey(key: string): Promise<RedisKeyData>;
  deleteKey(key: string): Promise<void>;
  expire(key: string, seconds: number | null): Promise<void>;
  setString(key: string, value: string): Promise<void>;
  hashSet(key: string, field: string, value: string): Promise<void>;
  hashDel(key: string, field: string): Promise<void>;
  listPush(key: string, value: string, side: 'left' | 'right'): Promise<void>;
  listSet(key: string, index: number, value: string): Promise<void>;
  listRemove(key: string, index: number): Promise<void>;
  setAdd(key: string, member: string): Promise<void>;
  setRemove(key: string, member: string): Promise<void>;
  zsetSet(key: string, member: string, score: number): Promise<void>;
  zsetRemove(key: string, member: string): Promise<void>;
  runCommand(line: string): Promise<unknown>;
}

export type DriverSession = SqlSession | RedisSession;

export interface DriverModule {
  connect(context: ConnectContext): Promise<DriverSession>;
}

export function isRedisSession(session: DriverSession): session is RedisSession {
  return session.engine === 'redis';
}
