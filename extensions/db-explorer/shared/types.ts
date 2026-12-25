export type Engine = 'postgres' | 'sqlite' | 'redis' | 'clickhouse';

export type JsonValue = string | number | boolean | null;

export type SslMode = 'disable' | 'prefer' | 'require' | 'verify-full';

export interface SshConfig {
  enabled: boolean;
  host: string;
  port?: number;
  user: string;
  keyPath?: string;
}

export interface DbProfile {
  id: string;
  name: string;
  engine: Engine;
  host?: string;
  port?: number;
  database?: string;
  user?: string;
  password?: string;
  hasPassword?: boolean;
  sslMode?: SslMode;
  filePath?: string;
  redisDb?: number;
  ssh?: SshConfig;
  readOnly?: boolean;
}

export interface ProfileInput {
  id?: string;
  name: string;
  engine: Engine;
  host?: string;
  port?: number;
  database?: string;
  user?: string;
  password?: string;
  passwordSet?: boolean;
  sslMode?: SslMode;
  filePath?: string;
  redisDb?: number;
  ssh?: SshConfig;
  readOnly?: boolean;
}

export interface QueryColumn {
  name: string;
  dataType: string;
  nullable?: boolean;
  isPrimaryKey?: boolean;
}

export interface StatementResult {
  statement: string;
  ok: boolean;
  error?: string;
  columns: QueryColumn[];
  rows: JsonValue[][];
  rowCount: number;
  affectedRows?: number;
  elapsedMs: number;
  truncated?: boolean;
}

export type FilterOperator =
  | 'contains'
  | 'equals'
  | 'notEquals'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'startsWith'
  | 'endsWith'
  | 'isNull'
  | 'isNotNull';

export interface TableRowFilter {
  column: string;
  operator: FilterOperator;
  value?: string;
}

export interface TableOrder {
  column: string;
  direction: 'asc' | 'desc';
}

export interface DriverCapabilities {
  rowEdit: boolean;
  insert: boolean;
  deleteRows: boolean;
  transactions: boolean;
  serverPagination: boolean;
  cancel: boolean;
}

export interface TableDataRequest {
  profileId: string;
  database?: string;
  schema?: string;
  table: string;
  limit: number;
  offset: number;
  order?: TableOrder[];
  filters?: TableRowFilter[];
}

export interface TableDataResponse {
  columns: QueryColumn[];
  rows: JsonValue[][];
  rowCount: number;
  hasMore: boolean;
  elapsedMs: number;
  estimatedRows?: number | null;
  sizeBytes?: number | null;
  primaryKey: string[];
  capabilities: DriverCapabilities;
}

export type CellValues = Record<string, JsonValue>;

export type MutationOperation =
  | { type: 'update'; pk: CellValues; changes: CellValues }
  | { type: 'delete'; pk: CellValues }
  | { type: 'insert'; values: CellValues };

export interface ApplyChangesRequest {
  profileId: string;
  database?: string;
  schema?: string;
  table: string;
  operations: MutationOperation[];
}

export interface ImportRowsRequest {
  profileId: string;
  database?: string;
  schema?: string;
  table: string;
  columns: string[];
  rows: JsonValue[][];
}

export type TreeNodeKind = 'database' | 'schema' | 'table' | 'view' | 'column' | 'redis';

export interface TreeNode {
  id: string;
  kind: TreeNodeKind;
  label: string;
  database?: string;
  schema?: string;
  table?: string;
  objectType?: 'table' | 'view';
  hasChildren?: boolean;
  dataType?: string;
  nullable?: boolean;
  isPrimaryKey?: boolean;
  subtitle?: string;
}

export interface MetaChildrenRequest {
  profileId: string;
  parentKind?: 'root' | 'database' | 'schema' | 'table';
  database?: string;
  schema?: string;
  table?: string;
}

export interface ErColumn {
  name: string;
  dataType: string;
  isPrimaryKey?: boolean;
}

export interface ErTable {
  name: string;
  schema?: string;
  columns: ErColumn[];
}

export interface ErRelation {
  fromTable: string;
  fromColumn: string;
  toTable: string;
  toColumn: string;
}

export interface ErGraph {
  tables: ErTable[];
  relations: ErRelation[];
  note?: string;
}

export interface HistoryEntry {
  id: string;
  profileId?: string;
  engine?: Engine;
  sql: string;
  at: number;
  ok: boolean;
  elapsedMs?: number;
  error?: string;
}

export interface SavedQuery {
  id: string;
  name: string;
  sql: string;
  folder?: string;
  engine?: Engine;
  updatedAt: number;
}

export interface RedisScanResponse {
  cursor: string;
  keys: string[];
}

export interface RedisKeyData {
  key: string;
  type: string;
  ttl: number;
  value: unknown;
  truncated?: boolean;
  total?: number;
}

export interface RedisStats {
  dbsize: number;
  usedMemory?: number;
  maxMemory?: number;
  version?: string;
}

export interface ChartWidget {
  id: string;
  title: string;
  sql: string;
  chartType: 'bar' | 'line' | 'pie' | 'doughnut';
  xColumn: string;
  yColumn: string;
}

export interface WorkbenchInitResult {
  profile: DbProfile;
  connected: boolean;
  config: ExtensionConfig;
  history: HistoryEntry[];
  saved: SavedQuery[];
  dashboard: ChartWidget[];
}

export interface ExtensionConfig {
  defaultPageSize: number;
  maxRows: number;
  confirmDestructive: boolean;
}

export interface SidebarInitResult {
  profiles: DbProfile[];
  connected: string[];
  config: ExtensionConfig;
}

export interface TestConnectionResult {
  ok: boolean;
  message: string;
}

export interface OpenWorkbenchRequest {
  profileId: string;
  tab?: 'data' | 'query' | 'redis' | 'er' | 'dashboard';
  database?: string;
  schema?: string;
  table?: string;
  objectType?: 'table' | 'view';
  sql?: string;
}

export interface RpcRequestMessage {
  type: 'request';
  id: number;
  method: string;
  args?: Record<string, unknown>;
}

export interface RpcResponseMessage {
  type: 'response';
  id: number;
  ok: boolean;
  result?: unknown;
  error?: string;
}

export interface RpcEventMessage {
  type: 'event';
  event: string;
  payload?: unknown;
}
