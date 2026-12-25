/**
 * VS Code Workspace API
 *
 * Handles workspace folder management, file operations, and configuration
 */

import { ExtensionHostBridge } from '../bridge';
import {
  Event,
  EventEmitter,
  Disposable,
  TextDocumentChangeEvent,
  ConfigurationChangeEvent,
  WorkspaceFoldersChangeEvent,
} from './events';
import { Uri } from './uri';
import { WorkspaceEdit, TextEdit } from './textEditor';
import { Range, TextDocument } from './textDocument';
import * as path from 'path';
import * as fs from 'fs';

// Types for workspace edit serialization
interface WorkspaceEditEntry {
  uri: string;
  range: {
    start: { line: number; character: number };
    end: { line: number; character: number };
  };
  newText: string;
}

interface FileOperation {
  uri: string;
  options?: {
    overwrite?: boolean;
    ignoreIfExists?: boolean;
    ignoreIfNotExists?: boolean;
    recursive?: boolean;
  };
}

interface RenameOperation {
  oldUri: string;
  newUri: string;
  options?: {
    overwrite?: boolean;
    ignoreIfExists?: boolean;
  };
}

export interface OpenTextDocumentResult {
  uri: { fsPath: string; scheme: string };
  fileName: string;
  getText: () => string;
  lineCount: number;
}

export interface WorkspaceFolder {
  uri: { fsPath: string; scheme: string };
  name: string;
  index: number;
}

export interface WorkspaceConfigurationProxy {
  get: <T>(key: string, defaultValue?: T) => T;
  has: (key: string) => boolean;
  update: (
    key: string,
    value: unknown,
    configurationTarget?: string | number | boolean
  ) => Promise<void>;
  inspect: <T>(key: string) => Record<string, unknown> | undefined;
  [key: string]: unknown;
}

interface ConfigurationLayers {
  defaults: Record<string, unknown>;
  global: Record<string, unknown>;
  workspace: Record<string, unknown>;
  effective: Record<string, unknown>;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function readNestedValue(record: Record<string, unknown>, path: string): unknown {
  const segments = path.split('.').filter(Boolean);
  let current: unknown = record;
  for (const segment of segments) {
    if (!current || typeof current !== 'object' || Array.isArray(current)) {
      return undefined;
    }
    const next = (current as Record<string, unknown>)[segment];
    if (next === undefined) {
      return undefined;
    }
    current = next;
  }
  return current;
}

function flattenConfigurationTree(
  value: Record<string, unknown>,
  prefix = '',
  out: Record<string, unknown> = {}
): Record<string, unknown> {
  for (const [key, entry] of Object.entries(value)) {
    if (entry === null || entry === undefined) continue;
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (fullKey.includes('.') || fullKey.startsWith('[')) {
      out[fullKey] = entry;
      continue;
    }
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const object = entry as Record<string, unknown>;
      if (object && Object.keys(object).length > 0 && !Object.keys(object).some((key) => key.includes('.') || key.startsWith('['))) {
        flattenConfigurationTree(object, fullKey, out);
        continue;
      }
    }
    out[fullKey] = entry;
  }
  return out;
}

export class WorkspaceAPI {
  private workspaceFolders: WorkspaceFolder[] = [];
  private configurationData: Record<string, unknown> = {};
  private configurationLayers: ConfigurationLayers = {
    defaults: {},
    global: {},
    workspace: {},
    effective: {},
  };
  private fileWatchers = new Map<string, FileSystemWatcherImpl>();
  private initialLoad: Promise<void>;

  // Event emitters
  private _onDidChangeTextDocument = new EventEmitter<TextDocumentChangeEvent>();
  private _onDidSaveTextDocument = new EventEmitter<TextDocument>();
  private _onDidOpenTextDocument = new EventEmitter<TextDocument>();
  private _onDidCloseTextDocument = new EventEmitter<TextDocument>();
  private _onDidChangeWorkspaceFolders = new EventEmitter<WorkspaceFoldersChangeEvent>();
  private _onDidChangeConfiguration = new EventEmitter<ConfigurationChangeEvent>();
  private _onDidGrantWorkspaceTrust = new EventEmitter<void>();
  private _onWillSaveTextDocument = new EventEmitter<{ document: TextDocument; reason?: number }>();

  // Events
  readonly onDidChangeTextDocument = this._onDidChangeTextDocument.event;
  readonly onDidSaveTextDocument = this._onDidSaveTextDocument.event;
  readonly onDidOpenTextDocument = this._onDidOpenTextDocument.event;
  readonly onDidCloseTextDocument = this._onDidCloseTextDocument.event;
  readonly onDidChangeWorkspaceFolders = this._onDidChangeWorkspaceFolders.event;
  readonly onDidChangeConfiguration = this._onDidChangeConfiguration.event;
  readonly onDidGrantWorkspaceTrust = this._onDidGrantWorkspaceTrust.event;
  readonly onWillSaveTextDocument = this._onWillSaveTextDocument.event;

  // Workspace trust - always trusted for now
  readonly isTrusted: boolean = true;

  constructor(private bridge: ExtensionHostBridge) {
    this.setupEventListeners();
    // Request workspace folders from main app
    this.initialLoad = Promise.all([
      this.loadWorkspaceFolders(),
      this.loadConfiguration(),
    ]).then(() => undefined);
  }

  async ready(): Promise<void> {
    await this.initialLoad;
  }

  private setupEventListeners(): void {
    this.bridge.on('textDocumentChanged', (data: TextDocumentChangeEvent) => {
      this._onDidChangeTextDocument.fire(data);
    });

    this.bridge.on('textDocumentSaved', (data: TextDocument) => {
      this._onDidSaveTextDocument.fire(data);
    });

    this.bridge.on('textDocumentWillSave', (data: { document: TextDocument; reason?: number }) => {
      this._onWillSaveTextDocument.fire(data);
    });

    this.bridge.on('textDocumentOpened', (data: TextDocument) => {
      this._onDidOpenTextDocument.fire(data);
    });

    this.bridge.on('textDocumentClosed', (data: TextDocument) => {
      this._onDidCloseTextDocument.fire(data);
    });

    this.bridge.on('workspaceFoldersChanged', async () => {
      await this.reloadWorkspaceFolders();
    });

    this.bridge.on(
      'configurationChanged',
      async (data: { section?: string; key?: string; keys?: string[] }) => {
        await this.loadConfiguration();
        const section: string | undefined = data?.section || undefined;
        const key: string | undefined = data?.key || undefined;
        const explicitKeys = Array.isArray(data?.keys)
          ? data.keys.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0)
          : [];
        const changedPath = [section, key].filter(Boolean).join('.');
        const changedPaths = explicitKeys.length > 0 ? explicitKeys : changedPath ? [changedPath] : [];

        this._onDidChangeConfiguration.fire({
          affectsConfiguration: (testSection?: string) => {
            if (!testSection) {
              return true;
            }
            if (changedPaths.length === 0) {
              return true;
            }
            return changedPaths.some(
              (path) => path === testSection || path.startsWith(`${testSection}.`)
            );
          },
        });
      }
    );

    this.bridge.on('fsWatcher:event', (data: { id?: string; event?: string; path?: string }) => {
      this.handleFileSystemWatcherEvent(data);
    });
  }

  private async loadConfiguration() {
    try {
      const response = (await this.bridge.request('workspace-get-configuration', {
        section: null,
      })) as {
        config?: Record<string, unknown>;
        flat?: {
          defaults?: Record<string, unknown>;
          global?: Record<string, unknown>;
          workspace?: Record<string, unknown>;
          effective?: Record<string, unknown>;
        };
      } | null;
      this.configurationData = asRecord(response?.config);
      if (response?.flat) {
        this.configurationLayers = {
          defaults: asRecord(response.flat.defaults),
          global: asRecord(response.flat.global),
          workspace: asRecord(response.flat.workspace),
          effective: asRecord(response.flat.effective),
        };
      } else {
        this.configurationLayers = {
          defaults: {},
          global: {},
          workspace: {},
          effective: flattenConfigurationTree(this.configurationData),
        };
      }
    } catch (error) {
      console.error('[Workspace] Failed to load configuration:', error);
      this.configurationData = {};
      this.configurationLayers = {
        defaults: {},
        global: {},
        workspace: {},
        effective: {},
      };
    }
  }

  private async loadWorkspaceFolders() {
    try {
      const response = await this.bridge.request('workspace-get-folders', {});
      // Handle response - it's already an array from Tauri
      const folders = Array.isArray(response) ? response : [];
      this.workspaceFolders = folders.map((folderPath: string, index: number) => ({
        uri: {
          fsPath: folderPath,
          scheme: 'file',
        },
        name: path.basename(folderPath),
        index,
      }));
    } catch (error) {
      console.error('[Workspace] Failed to load workspace folders:', error);
      this.workspaceFolders = [];
    }
  }

  private async reloadWorkspaceFolders() {
    const previous = this.workspaceFolders;
    await this.loadWorkspaceFolders();
    const previousRoots = new Set(previous.map((folder) => folder.uri.fsPath));
    const nextRoots = new Set(this.workspaceFolders.map((folder) => folder.uri.fsPath));
    const event: WorkspaceFoldersChangeEvent = {
      added: this.workspaceFolders.filter((folder) => !previousRoots.has(folder.uri.fsPath)),
      removed: previous.filter((folder) => !nextRoots.has(folder.uri.fsPath)),
    };
    this._onDidChangeWorkspaceFolders.fire(event);
  }

  /**
   * Get workspace folders
   */
  get folders(): readonly WorkspaceFolder[] | undefined {
    return this.workspaceFolders.length > 0 ? this.workspaceFolders : undefined;
  }

  /**
   * Get workspace name
   */
  get name(): string | undefined {
    if (this.workspaceFolders.length > 0) {
      return this.workspaceFolders[0].name;
    }
    return undefined;
  }

  /**
   * Get workspace root path (deprecated, use workspaceFolders instead)
   */
  get rootPath(): string | undefined {
    if (this.workspaceFolders.length > 0) {
      return this.workspaceFolders[0].uri.fsPath;
    }
    return undefined;
  }

  getWorkspaceFolder(uri: string | { fsPath?: string; path?: string }): WorkspaceFolder | undefined {
    const fsPath = typeof uri === 'string' ? uri : uri.fsPath ?? uri.path ?? '';
    if (!fsPath) return undefined;
    let bestMatch: WorkspaceFolder | undefined;
    for (const folder of this.workspaceFolders) {
      const root = folder.uri.fsPath;
      if (!root) continue;
      const normalizedRoot = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
      if (fsPath === root || fsPath.startsWith(normalizedRoot)) {
        if (!bestMatch || root.length > bestMatch.uri.fsPath.length) {
          bestMatch = folder;
        }
      }
    }
    return bestMatch;
  }

  /**
   * Find files in workspace
   */
  async findFiles(
    include: string,
    exclude?: string,
    maxResults?: number
  ): Promise<{ fsPath: string; scheme: string }[]> {
    const result = (await this.bridge.request('workspace-find-files', {
      include,
      exclude,
      maxResults,
    })) as { files: string[] };

    return result.files.map((file: string) => ({
      fsPath: file,
      scheme: 'file',
    }));
  }

  /**
   * Open a text document
   */
  async openTextDocument(uri: string | { fsPath: string }): Promise<OpenTextDocumentResult> {
    const filePath = typeof uri === 'string' ? uri : uri.fsPath;

    const content = fs.readFileSync(filePath, 'utf-8');

    return {
      uri: { fsPath: filePath, scheme: 'file' },
      fileName: filePath,
      getText: () => content,
      lineCount: content.split('\n').length,
    };
  }

  /**
   * Save a text document
   */
  async saveTextDocument(document: { fileName: string; getText: () => string }): Promise<boolean> {
    try {
      await this.bridge.request('workspace-save-document', {
        path: document.fileName,
        content: document.getText(),
      });
      return true;
    } catch (error) {
      console.error('[Workspace] Failed to save document:', error);
      return false;
    }
  }

  /**
   * Apply a workspace edit
   * This allows making edits to multiple files at once
   */
  async applyEdit(edit: WorkspaceEdit): Promise<boolean> {
    console.log('[Workspace] Applying workspace edit');

    try {
      // Serialize the workspace edit
      const edits: WorkspaceEditEntry[] = [];

      for (const [uri, textEdits] of edit.entries()) {
        const uriObj = uri as unknown as { path?: string; fsPath?: string };
        const uriPath = typeof uri === 'string' ? uri : uriObj.path || uriObj.fsPath || '';

        for (const textEdit of textEdits) {
          edits.push({
            uri: uriPath,
            range: {
              start: {
                line: textEdit.range.start.line,
                character: textEdit.range.start.character,
              },
              end: {
                line: textEdit.range.end.line,
                character: textEdit.range.end.character,
              },
            },
            newText: textEdit.newText,
          });
        }
      }

      // Also handle file operations (create, delete, rename)
      const createFiles: FileOperation[] = [];
      const deleteFiles: FileOperation[] = [];
      const renameFiles: RenameOperation[] = [];

      // Check if edit has file operations (VS Code 1.48+)
      if (
        typeof (edit as unknown as { _fileOperations?: unknown })._fileOperations !== 'undefined'
      ) {
        const fileOps = (
          edit as unknown as {
            _fileOperations: Map<
              string,
              { type: string; newUri?: string; options?: FileOperation['options'] }
            >;
          }
        )._fileOperations;
        for (const [opUri, op] of fileOps) {
          if (op.type === 'create') {
            createFiles.push({
              uri: opUri,
              options: op.options,
            });
          } else if (op.type === 'delete') {
            deleteFiles.push({
              uri: opUri,
              options: op.options,
            });
          } else if (op.type === 'rename') {
            renameFiles.push({
              oldUri: opUri,
              newUri: op.newUri ?? '',
              options: op.options,
            });
          }
        }
      }

      const result = (await this.bridge.request('workspace-apply-edit', {
        edits,
        createFiles,
        deleteFiles,
        renameFiles,
      })) as { success: boolean; failureReason?: string };

      if (!result.success) {
        console.error('[Workspace] Apply edit failed:', result.failureReason);
        return false;
      }

      return true;
    } catch (error) {
      console.error('[Workspace] Failed to apply workspace edit:', error);
      return false;
    }
  }

  /**
   * Get configuration
   */
  getConfiguration(section?: string): WorkspaceConfigurationProxy {
    return WorkspaceConfiguration(this, section);
  }

  private fullConfigurationKey(section: string | undefined, key: string): string {
    const normalizedSection = section?.trim();
    if (!normalizedSection) {
      return key;
    }
    if (!key) {
      return normalizedSection;
    }
    if (key === normalizedSection || key.startsWith(`${normalizedSection}.`)) {
      return key;
    }
    return `${normalizedSection}.${key}`;
  }

  private layerValue<T>(layer: Record<string, unknown>, key: string): T | undefined {
    return Object.prototype.hasOwnProperty.call(layer, key) ? (layer[key] as T) : undefined;
  }

  getConfigurationValue(section: string | undefined, key: string, defaultValue?: unknown): unknown {
    if (!key) {
      return defaultValue;
    }
    const effective = this.configurationLayers.effective;
    const fullKey = this.fullConfigurationKey(section, key);
    if (Object.prototype.hasOwnProperty.call(effective, fullKey)) {
      return effective[fullKey];
    }
    if (Object.prototype.hasOwnProperty.call(effective, key)) {
      return effective[key];
    }
    const normalizedSection = section?.trim();
    if (normalizedSection) {
      const sectionValue = this.layerValue<unknown>(effective, normalizedSection);
      if (sectionValue && typeof sectionValue === 'object' && !Array.isArray(sectionValue)) {
        const sectionRecord = sectionValue as Record<string, unknown>;
        if (Object.prototype.hasOwnProperty.call(sectionRecord, key)) {
          return sectionRecord[key];
        }
        const nested = readNestedValue(sectionRecord, key);
        if (nested !== undefined) {
          return nested;
        }
      }
    }
    return defaultValue;
  }

  getConfigurationInspect(section: string | undefined, key: string): Record<string, unknown> {
    const fullKey = this.fullConfigurationKey(section, key);
    const workspaceValue = this.layerValue(this.configurationLayers.workspace, fullKey);
    return {
      key: fullKey,
      defaultValue: this.layerValue(this.configurationLayers.defaults, fullKey),
      globalValue: this.layerValue(this.configurationLayers.global, fullKey),
      workspaceValue,
      workspaceFolderValue: workspaceValue,
    };
  }

  async updateConfiguration(
    section: string | undefined,
    key: string,
    value: unknown,
    configurationTarget?: string | number | boolean
  ): Promise<void> {
    const payloadValue = value === undefined ? null : value;
    const target = this.normalizeConfigurationTarget(configurationTarget);

    await this.bridge.request('workspace-update-configuration', {
      section: section ?? null,
      key,
      value: payloadValue,
      target,
    });
    await this.loadConfiguration();
  }

  private normalizeConfigurationTarget(
    target: string | number | boolean | undefined
  ): string | null {
    if (target === undefined || target === null) {
      return null;
    }
    if (target === true || target === 1 || target === 'global') {
      return 'global';
    }
    if (target === false || target === 2 || target === 'workspace') {
      return 'workspace';
    }
    if (target === 3 || target === 'workspaceFolder' || target === 'workspace_folder') {
      return 'workspaceFolder';
    }
    return typeof target === 'string' && target ? target : null;
  }

  /**
   * Create file system watcher
   */
  createFileSystemWatcher(
    globPattern: string,
    ignoreCreateEvents?: boolean,
    ignoreChangeEvents?: boolean,
    ignoreDeleteEvents?: boolean
  ): FileSystemWatcherImpl {
    const pattern = globPattern || '**/*';
    const watcherId = `fsWatcher_${Date.now()}_${Math.random().toString(36).slice(2)}`;

    void this.bridge
      .request('workspace-register-watcher', {
        id: watcherId,
        globPattern: pattern,
        ignoreCreateEvents: !!ignoreCreateEvents,
        ignoreChangeEvents: !!ignoreChangeEvents,
        ignoreDeleteEvents: !!ignoreDeleteEvents,
      })
      .catch((error: any) => {
        console.error('[Workspace] Failed to register file watcher:', error);
      });

    const watcher = new FileSystemWatcherImpl(
      this,
      this.bridge,
      watcherId,
      !!ignoreCreateEvents,
      !!ignoreChangeEvents,
      !!ignoreDeleteEvents
    );

    this.fileWatchers.set(watcherId, watcher);
    return watcher;
  }

  private handleFileSystemWatcherEvent(payload: { id?: string; event?: string; path?: string }) {
    const id = payload?.id;
    const event = payload?.event;
    const pathValue = payload?.path;
    if (!id || !event || !pathValue) {
      return;
    }

    const watcher = this.fileWatchers.get(id);
    watcher?.handleHostEvent(event, pathValue);
  }

  removeWatcher(id: string) {
    this.fileWatchers.delete(id);
  }
}

class FileSystemWatcherImpl implements Disposable {
  private disposed = false;
  private _onDidCreate = new EventEmitter<Uri>();
  private _onDidChange = new EventEmitter<Uri>();
  private _onDidDelete = new EventEmitter<Uri>();

  readonly onDidCreate = this._onDidCreate.event;
  readonly onDidChange = this._onDidChange.event;
  readonly onDidDelete = this._onDidDelete.event;

  constructor(
    private workspace: WorkspaceAPI,
    private bridge: ExtensionHostBridge,
    private id: string,
    private ignoreCreate: boolean,
    private ignoreChange: boolean,
    private ignoreDelete: boolean
  ) {}

  handleHostEvent(event: string, path: string) {
    if (!path) {
      return;
    }

    const uri = Uri.file(path);

    switch (event) {
      case 'created':
        if (!this.ignoreCreate) {
          this._onDidCreate.fire(uri);
        }
        break;
      case 'changed':
        if (!this.ignoreChange) {
          this._onDidChange.fire(uri);
        }
        break;
      case 'deleted':
        if (!this.ignoreDelete) {
          this._onDidDelete.fire(uri);
        }
        break;
      default:
        break;
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.disposed = true;
    this.workspace.removeWatcher(this.id);

    void this.bridge
      .request('workspace-unregister-watcher', { id: this.id })
      .catch((error: any) => {
        console.error('[Workspace] Failed to unregister file watcher:', error);
      });

    this._onDidCreate.dispose();
    this._onDidChange.dispose();
    this._onDidDelete.dispose();
  }
}

// Empty configuration proxy for undefined configuration values
// This allows chained access like config.pylance.indexing.subkey to return undefined
// instead of throwing "Cannot read properties of undefined"
const EMPTY_CONFIG: Record<string, unknown> = new Proxy(
  {},
  {
    get(_target: Record<string, unknown>, prop: string | symbol): unknown {
      // Return undefined for primitive conversions and known methods
      if (typeof prop === 'symbol') return undefined;
      if (prop === 'toString' || prop === 'valueOf' || prop === 'toJSON') return () => undefined;
      // Return itself for any other property access to support deep chaining
      return EMPTY_CONFIG;
    },
    has(): boolean {
      return false;
    },
  }
);

class WorkspaceConfigurationImpl {
  constructor(
    private workspace: WorkspaceAPI,
    private section?: string
  ) {}

  get<T = unknown>(key: string, defaultValue?: T): T {
    const value = this.workspace.getConfigurationValue(this.section, key, defaultValue);
    // Return the value or default - don't use EMPTY_CONFIG here as it breaks array methods
    // Extensions are expected to handle undefined config values
    return value as T;
  }

  has(key: string): boolean {
    return this.workspace.getConfigurationValue(this.section, key, undefined) !== undefined;
  }

  update(
    key: string,
    value: unknown,
    configurationTarget?: string | number | boolean
  ): Promise<void> {
    return this.workspace.updateConfiguration(this.section, key, value, configurationTarget);
  }

  inspect<T>(key: string):
    | {
        key: string;
        defaultValue?: T;
        globalValue?: T;
        workspaceValue?: T;
        workspaceFolderValue?: T;
        defaultLanguageValue?: T;
        globalLanguageValue?: T;
        workspaceLanguageValue?: T;
        workspaceFolderLanguageValue?: T;
        languageIds?: string[];
      }
    | undefined {
    const inspected = this.workspace.getConfigurationInspect(this.section, key);
    return {
      key: inspected.key as string,
      defaultValue: inspected.defaultValue as T | undefined,
      globalValue: inspected.globalValue as T | undefined,
      workspaceValue: inspected.workspaceValue as T | undefined,
      workspaceFolderValue: inspected.workspaceFolderValue as T | undefined,
    };
  }
}

/**
 * Create a WorkspaceConfiguration with Proxy support for bracket notation access
 * VS Code allows both config.get('key') and config['key'] access patterns
 */
function WorkspaceConfiguration(
  workspace: WorkspaceAPI,
  section?: string
): WorkspaceConfigurationProxy {
  const impl = new WorkspaceConfigurationImpl(workspace, section);

  return new Proxy(impl as unknown as WorkspaceConfigurationProxy, {
    get(_target: WorkspaceConfigurationProxy, prop: string | symbol): unknown {
      // Handle known methods first
      if (prop === 'get') return impl.get.bind(impl);
      if (prop === 'has') return impl.has.bind(impl);
      if (prop === 'update') return impl.update.bind(impl);
      if (prop === 'inspect') return impl.inspect.bind(impl);

      // Handle symbol properties (like Symbol.toStringTag)
      if (typeof prop === 'symbol') return undefined;

      // For any other property access, use get() to retrieve the value
      // This enables config['pylance'] style access
      // Note: impl.get() already returns EMPTY_CONFIG for undefined values
      return impl.get(prop);
    },
    has(_target: WorkspaceConfigurationProxy, prop: string | symbol): boolean {
      if (typeof prop === 'symbol') return false;
      return impl.has(prop as string);
    },
  });
}
