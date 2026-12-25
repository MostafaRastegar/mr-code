import { readFile, writeFile } from 'node:fs/promises';
import * as vscode from 'vscode';
import type {
  ApplyChangesRequest,
  DbProfile,
  ErGraph,
  ImportRowsRequest,
  OpenWorkbenchRequest,
  ProfileInput,
  StatementResult,
  TableDataRequest,
  TableDataResponse,
  TreeNode,
} from '../shared/types';
import type { ProfileStore } from './connection/profiles';
import type { RpcHandlers, RpcHub } from './rpc';
import type { QueryStore } from './session/queries-store';
import { readConfig, SessionManager } from './session/session-manager';
import { isReadOnlyStatement, splitSqlStatements } from './sql';

export interface WorkbenchOpener {
  open(request: OpenWorkbenchRequest): Promise<void> | void;
}

export interface RouterDependencies {
  profiles: ProfileStore;
  sessions: SessionManager;
  queries: QueryStore;
  hub: RpcHub;
  workbench: WorkbenchOpener;
}

function nodeId(profileId: string, parts: Array<string | undefined>): string {
  return [profileId, ...parts.map((part) => part ?? '')].join(':');
}

function dialogFilters(input: unknown): Record<string, string[]> | undefined {
  if (!Array.isArray(input)) return undefined;
  const filters: Record<string, string[]> = {};
  for (const item of input) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as { name?: unknown; extensions?: unknown };
    if (typeof entry.name !== 'string' || !entry.name.trim()) continue;
    if (!Array.isArray(entry.extensions)) continue;
    filters[entry.name.trim()] = entry.extensions.map((extension) => String(extension));
  }
  return Object.keys(filters).length > 0 ? filters : undefined;
}

export function createHandlers(deps: RouterDependencies): RpcHandlers {
  const { profiles, sessions, queries, hub, workbench } = deps;

  const sqlEntry = (profileId: string) => sessions.requireSqlSession(profileId);
  const redisEntry = (profileId: string) => sessions.requireRedisSession(profileId);

  const handlers: RpcHandlers = {
    'profiles.list': () => profiles.list(),

    'sidebar.init': async () => ({
      profiles: await profiles.list(),
      connected: sessions.connectedIds(),
      config: readConfig(),
    }),

    'workbench.init': async (args) => {
      const profileId = String(args.profileId || '');
      const list = await profiles.list();
      const profile = list.find((entry) => entry.id === profileId);
      if (!profile) throw new Error('Connection profile not found');
      return {
        profile,
        connected: sessions.isConnected(profileId),
        config: readConfig(),
        history: queries.listHistory(),
        saved: queries.listSaved(),
        dashboard: queries.getDashboard(profileId),
      };
    },

    'profiles.save': async (args) => {
      const input = args.profile as ProfileInput;
      if (!input || typeof input !== 'object') throw new Error('Missing profile data');
      const saved = await profiles.save(input);
      if (sessions.isConnected(saved.id)) {
        await sessions.disconnect(saved.id);
      }
      hub.broadcast('profiles-changed');
      return saved;
    },

    'profiles.delete': async (args) => {
      const id = String(args.id || '');
      if (!id) throw new Error('Missing profile id');
      await sessions.disconnect(id);
      await profiles.delete(id);
      hub.broadcast('profiles-changed');
      return true;
    },

    'profiles.test': async (args) => {
      const input = args.profile as ProfileInput;
      if (!input || typeof input !== 'object') throw new Error('Missing profile data');
      return sessions.testConnection(input);
    },

    'connections.connect': async (args) => {
      const profileId = String(args.profileId || '');
      await sessions.connect(profileId);
      return { connected: true };
    },

    'connections.disconnect': async (args) => {
      const profileId = String(args.profileId || '');
      await sessions.disconnect(profileId);
      return { connected: false };
    },

    'connections.status': (args) => {
      const profileId = String(args.profileId || '');
      return { connected: sessions.isConnected(profileId) };
    },

    'meta.children': async (args) => {
      const profileId = String(args.profileId || '');
      const entry = sessions.requireEntry(profileId);
      const parentKind = (args.parentKind as string | undefined) || 'root';
      const database = args.database ? String(args.database) : undefined;
      const schema = args.schema ? String(args.schema) : undefined;
      const table = args.table ? String(args.table) : undefined;

      if (entry.engine === 'redis') {
        const db = entry.profile.redisDb ?? 0;
        return [
          {
            id: nodeId(profileId, ['redis']),
            kind: 'redis',
            label: `Key browser · db${db}`,
            hasChildren: false,
          } as TreeNode,
        ];
      }

      const { session, entry: sqlEntryValue } = sqlEntry(profileId);
      const engine = sqlEntryValue.engine;

      if (parentKind === 'root') {
        if (engine === 'sqlite') {
          const objects = await session.listObjects();
          return objects.map<TreeNode>((object) => ({
            id: nodeId(profileId, ['object', object.name]),
            kind: object.objectType === 'view' ? 'view' : 'table',
            label: object.name,
            database: 'main',
            schema: 'main',
            table: object.name,
            objectType: object.objectType,
            hasChildren: true,
          }));
        }
        const databases = await session.listDatabases();
        return databases.map<TreeNode>((name) => ({
          id: nodeId(profileId, ['database', name]),
          kind: 'database',
          label: name,
          database: name,
          hasChildren: true,
        }));
      }

      if (parentKind === 'database' && database) {
        if (engine === 'postgres') {
          const schemas = await session.listSchemas(database);
          return schemas.map<TreeNode>((name) => ({
            id: nodeId(profileId, ['schema', database, name]),
            kind: 'schema',
            label: name,
            database,
            schema: name,
            hasChildren: true,
          }));
        }
        const objects = await session.listObjects(database);
        return objects.map<TreeNode>((object) => ({
          id: nodeId(profileId, ['object', database, object.name]),
          kind: object.objectType === 'view' ? 'view' : 'table',
          label: object.name,
          database,
          table: object.name,
          objectType: object.objectType,
          hasChildren: true,
        }));
      }

      if (parentKind === 'schema' && database && schema) {
        const objects = await session.listObjects(database, schema);
        return objects.map<TreeNode>((object) => ({
          id: nodeId(profileId, ['object', database, schema, object.name]),
          kind: object.objectType === 'view' ? 'view' : 'table',
          label: object.name,
          database,
          schema,
          table: object.name,
          objectType: object.objectType,
          hasChildren: true,
        }));
      }

      if (parentKind === 'table' && table) {
        const columns = await session.getColumns(database, schema, table);
        return columns.map<TreeNode>((column) => ({
          id: nodeId(profileId, ['column', database, schema, table, column.name]),
          kind: 'column',
          label: column.name,
          dataType: column.dataType,
          nullable: column.nullable,
          isPrimaryKey: column.isPrimaryKey,
          subtitle: column.dataType,
          hasChildren: false,
        }));
      }

      return [];
    },

    'meta.er': async (args): Promise<ErGraph> => {
      const profileId = String(args.profileId || '');
      const { session, entry } = sqlEntry(profileId);
      const database = args.database ? String(args.database) : undefined;
      const schemaInput = args.schema ? String(args.schema) : undefined;
      const schema = schemaInput || (entry.engine === 'postgres' ? 'public' : undefined);
      return session.getErGraph(database, schema);
    },

    'sql.completion': async (args) => {
      const profileId = String(args.profileId || '');
      const { session, entry } = sqlEntry(profileId);
      const database = args.database ? String(args.database) : undefined;
      const schemaInput = args.schema ? String(args.schema) : undefined;
      const schema = schemaInput || (entry.engine === 'postgres' ? 'public' : undefined);
      return session.getCompletionSchema(database, schema);
    },

    'table.data': async (args): Promise<TableDataResponse> => {
      const request = args.request as TableDataRequest;
      if (!request || !request.table) throw new Error('Missing table request');
      const { session } = sqlEntry(String(request.profileId || ''));
      const limit = Math.max(1, Math.min(2000, Number(request.limit) || 100));
      const offset = Math.max(0, Number(request.offset) || 0);
      const result = await session.readTable({
        database: request.database,
        schema: request.schema,
        table: request.table,
        limit,
        offset,
        order: request.order,
        filters: request.filters,
      });
      return {
        columns: result.columns,
        rows: result.rows,
        rowCount: result.rows.length,
        hasMore: result.hasMore,
        elapsedMs: 0,
        estimatedRows: result.estimatedRows ?? null,
        sizeBytes: result.sizeBytes ?? null,
        primaryKey: result.primaryKey,
        capabilities: session.capabilities(),
      };
    },

    'table.apply': async (args) => {
      const request = args.request as ApplyChangesRequest;
      if (!request || !request.table) throw new Error('Missing apply request');
      const { session, entry } = sqlEntry(String(request.profileId || ''));
      if (entry.readOnly) throw new Error('Read-only mode is enabled: changes are blocked');
      const applied = await session.applyChanges({
        database: request.database,
        schema: request.schema,
        table: request.table,
        operations: request.operations || [],
      });
      return { applied };
    },

    'table.import': async (args) => {
      const request = args.request as ImportRowsRequest;
      if (!request || !request.table) throw new Error('Missing import request');
      const { session, entry } = sqlEntry(String(request.profileId || ''));
      if (entry.readOnly) throw new Error('Read-only mode is enabled: import is blocked');
      const imported = await session.importRows({
        database: request.database,
        schema: request.schema,
        table: request.table,
        columns: request.columns || [],
        rows: request.rows || [],
      });
      return { imported };
    },

    'query.run': async (args) => {
      const profileId = String(args.profileId || '');
      const sql = String(args.sql || '');
      if (!sql.trim()) throw new Error('SQL is empty');
      const { session, entry } = sqlEntry(profileId);
      const database = args.database ? String(args.database) : undefined;
      const schema = args.schema ? String(args.schema) : undefined;
      const maxRows = readConfig().maxRows;
      const statements = splitSqlStatements(sql);
      if (statements.length === 0) throw new Error('No SQL statement found');
      const results: StatementResult[] = [];
      const startedAll = Date.now();
      for (const statement of statements) {
        const started = Date.now();
        if (entry.readOnly && !isReadOnlyStatement(statement)) {
          results.push({
            statement,
            ok: false,
            error: 'Read-only mode is enabled: only read statements are allowed',
            columns: [],
            rows: [],
            rowCount: 0,
            elapsedMs: 0,
          });
          break;
        }
        try {
          const outcome = await session.query(statement, { database, schema, maxRows });
          results.push({
            statement,
            ok: true,
            columns: outcome.columns,
            rows: outcome.rows,
            rowCount: outcome.rows.length,
            affectedRows: outcome.affectedRows,
            elapsedMs: Date.now() - started,
            truncated: outcome.truncated,
          });
        } catch (error) {
          results.push({
            statement,
            ok: false,
            error: error instanceof Error ? error.message : String(error),
            columns: [],
            rows: [],
            rowCount: 0,
            elapsedMs: Date.now() - started,
          });
          break;
        }
      }
      const failed = results.find((result) => !result.ok);
      const skipHistory = Boolean(args.skipHistory);
      const historyEntry = skipHistory
        ? undefined
        : await queries.addHistory({
            profileId,
            engine: entry.engine,
            sql,
            ok: !failed,
            elapsedMs: Date.now() - startedAll,
            error: failed?.error,
          });
      return { results, historyEntry };
    },

    'query.cancel': async (args) => {
      const profileId = String(args.profileId || '');
      await sessions.cancel(profileId);
      return true;
    },

    'query.history.list': () => queries.listHistory(),

    'query.history.clear': async () => {
      await queries.clearHistory();
      return true;
    },

    'query.saved.list': () => queries.listSaved(),

    'query.saved.save': async (args) => {
      return queries.saveQuery({
        id: args.id ? String(args.id) : undefined,
        name: String(args.name || 'Untitled query'),
        sql: String(args.sql || ''),
        folder: args.folder ? String(args.folder) : undefined,
        engine: args.engine as DbProfile['engine'] | undefined,
      });
    },

    'query.saved.import': async (args) => {
      const entries = Array.isArray(args.entries) ? args.entries : [];
      return queries.importQueries(entries);
    },

    'query.saved.delete': async (args) => {
      await queries.deleteQuery(String(args.id || ''));
      return true;
    },

    'dashboard.get': (args) => queries.getDashboard(String(args.profileId || '')),

    'dashboard.save': async (args) => {
      const profileId = String(args.profileId || '');
      const widgets = Array.isArray(args.widgets) ? args.widgets : [];
      await queries.saveDashboard(profileId, widgets);
      return true;
    },

    'dialog.pickFile': async (args) => {
      const uris = await vscode.window.showOpenDialog({
        canSelectFiles: true,
        canSelectFolders: false,
        canSelectMany: false,
        title: args.title ? String(args.title) : undefined,
        openLabel: 'Select',
      });
      if (!uris || uris.length === 0) return null;
      return uris[0].fsPath || uris[0].path;
    },

    'dialog.openTextFile': async (args) => {
      const uris = await vscode.window.showOpenDialog({
        canSelectFiles: true,
        canSelectFolders: false,
        canSelectMany: false,
        title: args.title ? String(args.title) : undefined,
        openLabel: 'Import',
        filters: dialogFilters(args.filters),
      });
      if (!uris || uris.length === 0) return null;
      const path = uris[0].fsPath || uris[0].path;
      const content = await readFile(path, 'utf8');
      return { name: path.split(/[\\/]/).pop() || path, path, content };
    },

    'dialog.saveFile': async (args) => {
      const filename = String(args.filename || 'export.txt').replace(/[\\/:*?"<>|]+/g, '_');
      const content = String(args.content ?? '');
      const uri = await vscode.window.showSaveDialog({
        title: args.title ? String(args.title) : undefined,
        defaultUri: vscode.Uri.file(filename),
        saveLabel: 'Save',
        filters: dialogFilters(args.filters),
      });
      if (!uri) return null;
      const path = uri.fsPath || uri.path;
      await writeFile(path, content, 'utf8');
      return path;
    },

    'redis.scan': async (args) => {
      const { session } = redisEntry(String(args.profileId || ''));
      return session.scan(
        String(args.cursor ?? '0'),
        String(args.pattern ?? '*'),
        args.type ? String(args.type) : undefined,
        Number(args.count) || 200
      );
    },

    'redis.getKey': async (args) => {
      const { session } = redisEntry(String(args.profileId || ''));
      return session.getKey(String(args.key || ''));
    },

    'redis.stats': async (args) => {
      const { session } = redisEntry(String(args.profileId || ''));
      return session.stats();
    },

    'redis.deleteKey': async (args) => {
      const { session } = redisEntry(String(args.profileId || ''));
      await session.deleteKey(String(args.key || ''));
      return true;
    },

    'redis.expire': async (args) => {
      const { session } = redisEntry(String(args.profileId || ''));
      const seconds = args.seconds === null || args.seconds === undefined ? null : Number(args.seconds);
      await session.expire(String(args.key || ''), seconds);
      return true;
    },

    'redis.setString': async (args) => {
      const { session } = redisEntry(String(args.profileId || ''));
      await session.setString(String(args.key || ''), String(args.value ?? ''));
      return true;
    },

    'redis.hashSet': async (args) => {
      const { session } = redisEntry(String(args.profileId || ''));
      await session.hashSet(String(args.key || ''), String(args.field ?? ''), String(args.value ?? ''));
      return true;
    },

    'redis.hashDel': async (args) => {
      const { session } = redisEntry(String(args.profileId || ''));
      await session.hashDel(String(args.key || ''), String(args.field ?? ''));
      return true;
    },

    'redis.listPush': async (args) => {
      const { session } = redisEntry(String(args.profileId || ''));
      await session.listPush(String(args.key || ''), String(args.value ?? ''), args.side === 'left' ? 'left' : 'right');
      return true;
    },

    'redis.listSet': async (args) => {
      const { session } = redisEntry(String(args.profileId || ''));
      await session.listSet(String(args.key || ''), Number(args.index) || 0, String(args.value ?? ''));
      return true;
    },

    'redis.listRemove': async (args) => {
      const { session } = redisEntry(String(args.profileId || ''));
      await session.listRemove(String(args.key || ''), Number(args.index) || 0);
      return true;
    },

    'redis.setAdd': async (args) => {
      const { session } = redisEntry(String(args.profileId || ''));
      await session.setAdd(String(args.key || ''), String(args.member ?? ''));
      return true;
    },

    'redis.setRemove': async (args) => {
      const { session } = redisEntry(String(args.profileId || ''));
      await session.setRemove(String(args.key || ''), String(args.member ?? ''));
      return true;
    },

    'redis.zsetSet': async (args) => {
      const { session } = redisEntry(String(args.profileId || ''));
      await session.zsetSet(String(args.key || ''), String(args.member ?? ''), Number(args.score));
      return true;
    },

    'redis.zsetRemove': async (args) => {
      const { session } = redisEntry(String(args.profileId || ''));
      await session.zsetRemove(String(args.key || ''), String(args.member ?? ''));
      return true;
    },

    'redis.createKey': async (args) => {
      const { session } = redisEntry(String(args.profileId || ''));
      const key = String(args.key || '').trim();
      const type = String(args.type || 'string');
      if (!key) throw new Error('Key name is required');
      if (type === 'string') {
        await session.setString(key, String(args.value ?? ''));
      } else if (type === 'hash') {
        await session.hashSet(key, String(args.field ?? ''), String(args.value ?? ''));
      } else if (type === 'list') {
        await session.listPush(key, String(args.value ?? ''), 'right');
      } else if (type === 'set') {
        await session.setAdd(key, String(args.member ?? args.value ?? ''));
      } else if (type === 'zset') {
        await session.zsetSet(key, String(args.member ?? args.value ?? ''), Number(args.score) || 0);
      } else {
        throw new Error(`Unsupported key type: ${type}`);
      }
      return true;
    },

    'redis.command': async (args) => {
      const { session } = redisEntry(String(args.profileId || ''));
      return session.runCommand(String(args.command || ''));
    },

    'workbench.open': async (args) => {
      const request = args.request as OpenWorkbenchRequest;
      if (!request || !request.profileId) throw new Error('Missing profile id');
      await workbench.open(request);
      return true;
    },
  };

  return handlers;
}
