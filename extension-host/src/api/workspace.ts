import * as nodePath from 'path';
import * as nodeFs from 'fs';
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
import { WorkspaceEdit } from './textEditor';
import { Range, TextDocument, asRange, TextDocumentAPI } from './textDocument';
import { ConfigurationTarget } from './common';
import { registerCustomFileSystemProvider } from './fileSystem';

export interface OpenTextDocumentResult {
  uri: Uri;
  fileName: string;
  getText: () => string;
  lineCount: number;
}

export interface WorkspaceFolder {
  uri: Uri;
  name: string;
  index: number;
}

export interface WorkspaceConfigurationProxy {
  get<T>(key: string, defaultValue?: T): T;
  has(key: string): boolean;
  update(
    key: string,
    value: unknown,
    configurationTarget?: boolean | ConfigurationTarget | string | number | null
  ): Promise<void>;
  inspect<T>(key: string): Record<string, unknown> | undefined;
  [key: string]: unknown;
}

export type ConfigurationScope =
  | Uri
  | { uri?: Uri; languageId?: string }
  | string
  | undefined;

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

function cloneLayer(value: unknown): Record<string, unknown> {
  return { ...asRecord(value) };
}

function readNestedValue(record: Record<string, unknown>, path: string): unknown {
  if (Object.prototype.hasOwnProperty.call(record, path)) {
    return record[path];
  }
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
      if (
        object &&
        Object.keys(object).length > 0 &&
        !Object.keys(object).some((key) => key.includes('.') || key.startsWith('[')) &&
        !Object.keys(object).some((key) => key === 'default' || key === 'type')
      ) {
        flattenConfigurationTree(object, fullKey, out);
        continue;
      }
    }
    out[fullKey] = entry;
  }
  return out;
}

function globToRegExp(pattern: string): RegExp {
  const normalized = (pattern || '**/*').replace(/\\/g, '/');
  let regex = '^';
  for (let index = 0; index < normalized.length; index += 1) {
    const character = normalized[index];
    if (character === '*') {
      if (normalized[index + 1] === '*') {
        index += 1;
        if (normalized[index + 1] === '/') {
          index += 1;
          regex += '(?:.*/)?';
        } else {
          regex += '.*';
        }
      } else {
        regex += '[^/]*';
      }
    } else if (character === '?') {
      regex += '[^/]';
    } else if (character === '{') {
      const end = normalized.indexOf('}', index);
      if (end > index) {
        const options = normalized
          .slice(index + 1, end)
          .split(',')
          .map((option) => option.replace(/[.+^${}()|[\]\\]/g, '\\$&'));
        regex += `(?:${options.join('|')})`;
        index = end;
      } else {
        regex += '\\{';
      }
    } else {
      regex += character.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  regex += '$';
  return new RegExp(regex);
}

function splitTopLevelPatterns(value: string | undefined): string[] {
  if (!value) return [];
  const patterns: string[] = [];
  let current = '';
  let depth = 0;
  for (const character of value) {
    if (character === '{' || character === '[') depth += 1;
    if (character === '}' || character === ']') depth = Math.max(0, depth - 1);
    if (character === ',' && depth === 0) {
      if (current.trim()) patterns.push(current.trim());
      current = '';
      continue;
    }
    current += character;
  }
  if (current.trim()) patterns.push(current.trim());
  return patterns;
}

function scopeLanguageId(scope: ConfigurationScope): string | undefined {
  if (!scope || typeof scope === 'string') return undefined;
  if (scope instanceof Uri) return undefined;
  const candidate = scope as { languageId?: unknown };
  return typeof candidate.languageId === 'string' ? candidate.languageId : undefined;
}

export class WorkspaceAPI {
  private workspaceFolders: WorkspaceFolder[] = [];
  private documentAPI?: TextDocumentAPI;
  private configurationData: Record<string, unknown> = {};
  private configurationLayers: ConfigurationLayers = {
    defaults: {},
    global: {},
    workspace: {},
    effective: {},
  };
  private fileWatchers = new Map<string, FileSystemWatcherImpl>();
  private initialLoad: Promise<void>;

  private _onDidChangeTextDocument = new EventEmitter<TextDocumentChangeEvent>();
  private _onDidSaveTextDocument = new EventEmitter<TextDocument>();
  private _onDidOpenTextDocument = new EventEmitter<TextDocument>();
  private _onDidCloseTextDocument = new EventEmitter<TextDocument>();
  private _onDidChangeWorkspaceFolders = new EventEmitter<WorkspaceFoldersChangeEvent>();
  private _onDidChangeConfiguration = new EventEmitter<ConfigurationChangeEvent>();
  private _onDidGrantWorkspaceTrust = new EventEmitter<void>();
  private _onWillSaveTextDocument = new EventEmitter<{ document: TextDocument; reason?: number }>();
  private _onWillCreateFiles = new EventEmitter<{ files: Uri[]; waitUntil(thenable: Promise<unknown>): void }>();
  private _onDidCreateFiles = new EventEmitter<{ files: Uri[] }>();
  private _onWillDeleteFiles = new EventEmitter<{ files: Uri[]; waitUntil(thenable: Promise<unknown>): void }>();
  private _onDidDeleteFiles = new EventEmitter<{ files: Uri[] }>();
  private _onWillRenameFiles = new EventEmitter<{ files: Array<{ oldUri: Uri; newUri: Uri }>; waitUntil(thenable: Promise<unknown>): void }>();
  private _onDidRenameFiles = new EventEmitter<{ files: Array<{ oldUri: Uri; newUri: Uri }> }>();

  readonly onDidChangeTextDocument = this._onDidChangeTextDocument.event;
  readonly onDidSaveTextDocument = this._onDidSaveTextDocument.event;
  readonly onDidOpenTextDocument = this._onDidOpenTextDocument.event;
  readonly onDidCloseTextDocument = this._onDidCloseTextDocument.event;
  readonly onDidChangeWorkspaceFolders = this._onDidChangeWorkspaceFolders.event;
  readonly onDidChangeConfiguration = this._onDidChangeConfiguration.event;
  readonly onDidGrantWorkspaceTrust = this._onDidGrantWorkspaceTrust.event;
  readonly onWillSaveTextDocument = this._onWillSaveTextDocument.event;
  readonly onWillCreateFiles = this._onWillCreateFiles.event;
  readonly onDidCreateFiles = this._onDidCreateFiles.event;
  readonly onWillDeleteFiles = this._onWillDeleteFiles.event;
  readonly onDidDeleteFiles = this._onDidDeleteFiles.event;
  readonly onWillRenameFiles = this._onWillRenameFiles.event;
  readonly onDidRenameFiles = this._onDidRenameFiles.event;
  readonly isTrusted: boolean = true;

  constructor(private bridge: ExtensionHostBridge) {
    this.setupEventListeners();
    this.initialLoad = Promise.all([
      this.loadWorkspaceFolders(),
      this.loadConfiguration(),
    ]).then(() => undefined);
  }

  async ready(): Promise<void> {
    await this.initialLoad;
  }

  setDocumentAPI(api: TextDocumentAPI): void {
    this.documentAPI = api;
  }

  private setupEventListeners(): void {
    this.bridge.on('workspaceTextDocumentChanged', (data: TextDocumentChangeEvent) => {
      this._onDidChangeTextDocument.fire(data);
    });

    this.bridge.on('workspaceTextDocumentSaved', (data: TextDocument) => {
      this._onDidSaveTextDocument.fire(data);
    });

    this.bridge.on('textDocumentWillSave', (data: { document: TextDocument; reason?: number }) => {
      this._onWillSaveTextDocument.fire(data);
    });

    this.bridge.on('workspaceTextDocumentOpened', (data: TextDocument) => {
      this._onDidOpenTextDocument.fire(data);
    });

    this.bridge.on('workspaceTextDocumentClosed', (data: TextDocument) => {
      this._onDidCloseTextDocument.fire(data);
    });

    this.bridge.on('workspaceFoldersChanged', async () => {
      await this.reloadWorkspaceFolders();
    });

    this.bridge.on(
      'configurationChanged',
      async (data: { section?: string; key?: string; keys?: string[] }) => {
        await this.loadConfiguration();
        const changedPaths = this.changedConfigurationPaths(data);
        this._onDidChangeConfiguration.fire({
          affectsConfiguration: (testSection?: string) => {
            if (!testSection) {
              return true;
            }
            if (changedPaths.length === 0) {
              return true;
            }
            return changedPaths.some((changedPath) => {
              return (
                changedPath === testSection ||
                changedPath.startsWith(`${testSection}.`) ||
                testSection.startsWith(`${changedPath}.`)
              );
            });
          },
        });
      }
    );

    this.bridge.on('fsWatcher:event', (data: { id?: string; event?: string; path?: string }) => {
      this.handleFileSystemWatcherEvent(data);
    });
  }

  private changedConfigurationPaths(data: {
    section?: string;
    key?: string;
    keys?: string[];
  }): string[] {
    const explicitKeys = Array.isArray(data?.keys)
      ? data.keys.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0)
      : [];
    if (explicitKeys.length > 0) {
      return explicitKeys;
    }
    const section = data?.section?.trim();
    const key = data?.key?.trim();
    if (section && key) {
      if (key === section || key.startsWith(`${section}.`)) {
        return [key];
      }
      return [`${section}.${key}`];
    }
    if (key) return [key];
    if (section) return [section];
    return [];
  }

  private async loadConfiguration(): Promise<void> {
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
          defaults: cloneLayer(response.flat.defaults),
          global: cloneLayer(response.flat.global),
          workspace: cloneLayer(response.flat.workspace),
          effective: cloneLayer(response.flat.effective),
        };
      } else {
        const flat = flattenConfigurationTree(this.configurationData);
        this.configurationLayers = {
          defaults: {},
          global: {},
          workspace: {},
          effective: flat,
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

  private async loadWorkspaceFolders(): Promise<void> {
    try {
      const response = await this.bridge.request('workspace-get-folders', {});
      const paths = Array.isArray(response) ? response : [];
      this.workspaceFolders = paths
        .filter((folderPath): folderPath is string => typeof folderPath === 'string' && !!folderPath)
        .map((folderPath, index) => ({
          uri: Uri.file(folderPath),
          name: nodePath.basename(folderPath),
          index,
        }));
    } catch (error) {
      console.error('[Workspace] Failed to load workspace folders:', error);
      this.workspaceFolders = [];
    }
  }

  private async reloadWorkspaceFolders(): Promise<void> {
    const previous = this.workspaceFolders;
    await this.loadWorkspaceFolders();
    const previousRoots = new Set(previous.map((folder) => folder.uri.fsPath));
    const nextRoots = new Set(this.workspaceFolders.map((folder) => folder.uri.fsPath));
    const event: WorkspaceFoldersChangeEvent = {
      added: this.workspaceFolders.filter((folder) => !previousRoots.has(folder.uri.fsPath)) as any,
      removed: previous.filter((folder) => !nextRoots.has(folder.uri.fsPath)) as any,
    };
    if (event.added.length > 0 || event.removed.length > 0) {
      this._onDidChangeWorkspaceFolders.fire(event);
    }
  }

  get folders(): readonly WorkspaceFolder[] | undefined {
    return this.workspaceFolders.length > 0 ? this.workspaceFolders : undefined;
  }

  get name(): string | undefined {
    if (this.workspaceFolders.length > 0) {
      return this.workspaceFolders[0].name;
    }
    return undefined;
  }

  get rootPath(): string | undefined {
    if (this.workspaceFolders.length > 0) {
      return this.workspaceFolders[0].uri.fsPath;
    }
    return undefined;
  }

  get workspaceFile(): Uri | undefined {
    return undefined;
  }

  private fileSystemProviders = new Map<string, any>();
  private portAttributesProviders: any[] = [];

  registerPortAttributesProvider(selector: any, provider: any, _token?: any): Disposable {
    const entry = { selector, provider };
    this.portAttributesProviders.push(entry);
    return new Disposable(() => {
      this.portAttributesProviders = this.portAttributesProviders.filter((item) => item !== entry);
    });
  }

  registerFileSystemProvider(scheme: string, provider: any, options?: { isCaseSensitive?: boolean; isReadonly?: boolean }): Disposable {
    return registerCustomFileSystemProvider(scheme, provider, options);
  }

  asRelativePath(pathOrUri: string | Uri, includeWorkspaceFolder?: boolean): string {
    const rawPath =
      typeof pathOrUri === 'string'
        ? pathOrUri
        : pathOrUri instanceof Uri
          ? pathOrUri.fsPath
          : (pathOrUri as { fsPath?: string; path?: string })?.fsPath ??
            (pathOrUri as { path?: string })?.path ??
            '';
    if (!rawPath) return '';
    for (const folder of this.workspaceFolders) {
      const root = folder.uri.fsPath;
      if (!root) continue;
      const prefix = root.endsWith(nodePath.sep) ? root : `${root}${nodePath.sep}`;
      if (rawPath === root) {
        return includeWorkspaceFolder ? folder.name : '';
      }
      if (rawPath.startsWith(prefix)) {
        const relative = rawPath.slice(prefix.length).split(nodePath.sep).join('/');
        return includeWorkspaceFolder ? `${folder.name}/${relative}` : relative;
      }
    }
    return rawPath;
  }

  getWorkspaceFolder(uri: Uri | string | { fsPath?: string; path?: string }): WorkspaceFolder | undefined {
    const fsPath = typeof uri === 'string' ? uri : uri.fsPath ?? uri.path ?? '';
    if (!fsPath) return undefined;
    let bestMatch: WorkspaceFolder | undefined;
    for (const folder of this.workspaceFolders) {
      const root = folder.uri.fsPath;
      if (!root) continue;
      const normalizedRoot = root.endsWith(nodePath.sep) ? root : `${root}${nodePath.sep}`;
      if (fsPath === root || fsPath.startsWith(normalizedRoot)) {
        if (!bestMatch || root.length > bestMatch.uri.fsPath.length) {
          bestMatch = folder;
        }
      }
    }
    return bestMatch;
  }

  async findFiles(
    include: string | { pattern?: string; base?: string; baseUri?: Uri },
    exclude?: string | null,
    maxResults?: number,
    token?: { isCancellationRequested?: boolean }
  ): Promise<Uri[]> {
    const includePattern =
      typeof include === 'string'
        ? include
        : include && typeof include.pattern === 'string'
          ? include.pattern
          : '**/*';
    const excludePattern =
      typeof exclude === 'string' ? exclude : undefined;
    const requestedMax = typeof maxResults === 'number' && maxResults > 0 ? maxResults : 5000;
    try {
      const result = (await this.bridge.request('workspace-find-files', {
        include: includePattern,
        exclude: excludePattern,
        maxResults: requestedMax,
      })) as { files?: string[] } | null;
      if (token?.isCancellationRequested) return [];
      const files = result?.files;
      if (Array.isArray(files)) {
        return files.map((file) => Uri.file(file));
      }
    } catch (error) {
      console.warn('[Workspace] Host findFiles failed, using local fallback:', error);
    }
    return this.findFilesLocally(includePattern, excludePattern, requestedMax, token);
  }

  private async findFilesLocally(
    includePattern: string,
    excludePattern: string | undefined,
    maxResults: number,
    token?: { isCancellationRequested?: boolean }
  ): Promise<Uri[]> {
    const includeRegex = globToRegExp(includePattern);
    const excludePatterns = splitTopLevelPatterns(excludePattern);
    const excludeRegexes = excludePatterns.map(globToRegExp);
    const roots = this.workspaceFolders.map((folder) => folder.uri.fsPath);
    if (roots.length === 0 && this.rootPath) roots.push(this.rootPath);
    const results: Uri[] = [];
    const skipDirectories = new Set(['node_modules', '.git']);
    let visited = 0;
    const maxVisited = 50000;

    const walk = async (root: string, dir: string): Promise<void> => {
      if (results.length >= maxResults || visited >= maxVisited) return;
      if (token?.isCancellationRequested) return;
      let entries: nodeFs.Dirent[];
      try {
        entries = await nodeFs.promises.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (results.length >= maxResults || visited >= maxVisited) return;
        if (token?.isCancellationRequested) return;
        visited += 1;
        if (entry.isDirectory() && skipDirectories.has(entry.name)) continue;
        const fullPath = nodePath.join(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(root, fullPath);
        } else if (entry.isFile()) {
          const relative = nodePath.relative(root, fullPath).split(nodePath.sep).join('/');
          if (!includeRegex.test(relative)) continue;
          if (excludeRegexes.some((regex) => regex.test(relative))) continue;
          results.push(Uri.file(fullPath));
        }
      }
    };

    for (const root of roots) {
      await walk(root, root);
      if (results.length >= maxResults || token?.isCancellationRequested) break;
    }
    return results;
  }

  async save(uri: Uri | string | { fsPath?: string; path?: string }): Promise<Uri | undefined> {
    if (!uri) return undefined;
    const target = uri instanceof Uri ? uri : TextDocument.coerceUri(uri);
    const document = this.documentAPI?.getDocument(target);
    if (!document) return undefined;
    try {
      const saved = await document.save();
      return saved ? document.uri : undefined;
    } catch (error) {
      console.error('[Workspace] Failed to save document:', error);
      return undefined;
    }
  }

  async saveAs(
    uri: Uri | string | { fsPath?: string; path?: string },
    _options?: unknown
  ): Promise<Uri | undefined> {
    return this.save(uri);
  }

  async saveTextDocument(document: TextDocument): Promise<boolean> {
    if (!document) return false;
    if (typeof (document as { save?: unknown }).save === 'function') {
      try {
        return await document.save();
      } catch (error) {
        console.error('[Workspace] Failed to save document:', error);
        return false;
      }
    }
    try {
      const getText = (document as { getText?: () => string }).getText;
      const content = typeof getText === 'function' ? getText.call(document) : '';
      const uri = (document as { uri?: Uri; fileName?: string }).uri;
      const filePath = uri?.fsPath ?? (document as { fileName?: string }).fileName ?? '';
      await this.bridge.request('workspace-save-document', {
        path: filePath,
        content,
      });
      return true;
    } catch (error) {
      console.error('[Workspace] Failed to save document:', error);
      return false;
    }
  }

  async applyEdit(edit: WorkspaceEdit, token?: { isCancellationRequested?: boolean }): Promise<boolean> {
    if (!edit || typeof edit.entries !== 'function') {
      return false;
    }
    try {
      for (const [uriEntry, textEdits] of edit.entries()) {
        if (token?.isCancellationRequested) return false;
        const uri = Uri.isUri(uriEntry) ? uriEntry : TextDocument.coerceUri(uriEntry);
        if (!Array.isArray(textEdits) || textEdits.length === 0) continue;
        const payloadEdits = textEdits.map((textEdit) => ({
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
        }));
        const document = this.documentAPI?.getDocument(uri);
        if (document) {
          const baseContent = document.rawText;
          const previousVersion = document.version;
          const sortedEdits = [...textEdits].sort((left, right) => {
            const startLine = right.range.start.line - left.range.start.line;
            if (startLine !== 0) return startLine;
            return right.range.start.character - left.range.start.character;
          });
          const contentChanges = document.applyContentChanges(
            sortedEdits.map((textEdit) => ({
              range: textEdit.range,
              text: textEdit.newText,
            }))
          );
          const result = (await this.bridge.request('applyEdits', {
            uri: uri.scheme === 'file' ? uri.fsPath : uri.toString(),
            edits: payloadEdits,
            baseContent,
            inMemory: true,
          })) as { content?: string; version?: number } | null;
          if (result?.content !== undefined && result.content !== document.rawText) {
            document.setTextInternal(result.content);
          }
          document.version =
            typeof result?.version === 'number' ? result.version : previousVersion + 1;
          document.isDirty = true;
          this._onDidChangeTextDocument.fire({ document, contentChanges: contentChanges as any });
        } else {
          await this.bridge.request('applyEdits', {
            uri: uri.scheme === 'file' ? uri.fsPath : uri.toString(),
            edits: payloadEdits,
            inMemory: false,
          });
        }
      }

      if (typeof edit.getFileOperationEntries === 'function') {
        for (const operation of edit.getFileOperationEntries()) {
          if (token?.isCancellationRequested) return false;
          const targetPath = operation.uri.fsPath || operation.uri.toString();
          if (operation.type === 'create') {
            await this.bridge.request('fsWriteFile', {
              uri: targetPath,
              content: Array.from(Buffer.from('', 'utf-8')),
            });
            this._onDidCreateFiles.fire({ files: [operation.uri] });
          } else if (operation.type === 'delete') {
            await this.bridge.request('fsDelete', {
              uri: targetPath,
              options: operation.options || {},
            });
            this._onDidDeleteFiles.fire({ files: [operation.uri] });
          } else if (operation.type === 'rename' && operation.newUri) {
            await this.bridge.request('fsRename', {
              oldUri: targetPath,
              newUri: operation.newUri.fsPath || operation.newUri.toString(),
            });
            this._onDidRenameFiles.fire({
              files: [{ oldUri: operation.uri, newUri: operation.newUri }],
            });
          }
        }
      }
      return true;
    } catch (error) {
      console.error('[Workspace] Failed to apply workspace edit:', error);
      return false;
    }
  }

  getConfiguration(section?: string, scope?: ConfigurationScope): WorkspaceConfigurationProxy {
    return WorkspaceConfiguration(this, section, scope);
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
    if (Object.prototype.hasOwnProperty.call(layer, key)) {
      return layer[key] as T;
    }
    return undefined;
  }

  private languageOverrideValue(languageId: string | undefined, fullKey: string): unknown {
    if (!languageId) return undefined;
    for (const layer of [
      this.configurationLayers.effective,
      this.configurationLayers.workspace,
      this.configurationLayers.global,
      this.configurationLayers.defaults,
    ]) {
      const override = layer[`[${languageId}]`];
      if (override && typeof override === 'object' && !Array.isArray(override)) {
        const found = readNestedValue(override as Record<string, unknown>, fullKey);
        if (found !== undefined) return found;
      }
    }
    return undefined;
  }

  private findEffectiveValue(fullKey: string, rawKey: string, section?: string): unknown {
    const effective = this.configurationLayers.effective;
    if (Object.prototype.hasOwnProperty.call(effective, fullKey)) {
      return effective[fullKey];
    }
    if (Object.prototype.hasOwnProperty.call(effective, rawKey)) {
      return effective[rawKey];
    }
    const nested = readNestedValue(effective, fullKey);
    if (nested !== undefined) {
      return nested;
    }
    const normalizedSection = section?.trim();
    if (normalizedSection) {
      const sectionValue = this.layerValue<unknown>(effective, normalizedSection);
      if (sectionValue && typeof sectionValue === 'object' && !Array.isArray(sectionValue)) {
        const sectionRecord = sectionValue as Record<string, unknown>;
        if (Object.prototype.hasOwnProperty.call(sectionRecord, rawKey)) {
          return sectionRecord[rawKey];
        }
        const nestedSection = readNestedValue(sectionRecord, rawKey);
        if (nestedSection !== undefined) {
          return nestedSection;
        }
      }
    }
    return undefined;
  }

  getConfigurationValue(
    section: string | undefined,
    key: string,
    defaultValue?: unknown,
    scope?: ConfigurationScope
  ): unknown {
    if (!key) {
      return defaultValue;
    }
    const fullKey = this.fullConfigurationKey(section, key);
    const languageValue = this.languageOverrideValue(scopeLanguageId(scope), fullKey);
    if (languageValue !== undefined) {
      return languageValue;
    }
    const value = this.findEffectiveValue(fullKey, key, section);
    return value !== undefined ? value : defaultValue;
  }

  getConfigurationInspect(
    section: string | undefined,
    key: string,
    scope?: ConfigurationScope
  ): Record<string, unknown> {
    const fullKey = this.fullConfigurationKey(section, key);
    const languageId = scopeLanguageId(scope);
    const inspectLayer = (layer: Record<string, unknown>): unknown => {
      if (Object.prototype.hasOwnProperty.call(layer, fullKey)) {
        return layer[fullKey];
      }
      return readNestedValue(layer, fullKey);
    };
    const languageValue = this.languageOverrideValue(languageId, fullKey);
    return {
      key: fullKey,
      defaultValue: inspectLayer(this.configurationLayers.defaults),
      globalValue: inspectLayer(this.configurationLayers.global),
      workspaceValue: inspectLayer(this.configurationLayers.workspace),
      workspaceFolderValue: inspectLayer(this.configurationLayers.workspace),
      defaultLanguageValue: languageValue,
      globalLanguageValue: languageId
        ? readNestedValue(asRecord(this.configurationLayers.global[`[${languageId}]`]), fullKey)
        : undefined,
      workspaceLanguageValue: languageId
        ? readNestedValue(asRecord(this.configurationLayers.workspace[`[${languageId}]`]), fullKey)
        : undefined,
      languageIds: languageId ? [languageId] : undefined,
    };
  }

  async updateConfiguration(
    section: string | undefined,
    key: string,
    value: unknown,
    configurationTarget?: boolean | ConfigurationTarget | string | number | null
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
    target: boolean | ConfigurationTarget | string | number | null | undefined
  ): string | null {
    if (target === undefined || target === null) {
      return null;
    }
    if (target === true || target === ConfigurationTarget.Global || target === 1 || target === 'global') {
      return 'global';
    }
    if (target === false || target === ConfigurationTarget.Workspace || target === 2 || target === 'workspace') {
      return 'workspace';
    }
    if (target === ConfigurationTarget.WorkspaceFolder || target === 3 || target === 'workspaceFolder' || target === 'workspace_folder') {
      return 'workspaceFolder';
    }
    return typeof target === 'string' && target ? target : null;
  }

  createFileSystemWatcher(
    globPattern: string | { pattern?: string; base?: string },
    ignoreCreateEvents?: boolean,
    ignoreChangeEvents?: boolean,
    ignoreDeleteEvents?: boolean
  ): FileSystemWatcherImpl {
    const pattern =
      typeof globPattern === 'string'
        ? globPattern || '**/*'
        : globPattern?.pattern || '**/*';
    const watcherId = `fsWatcher_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    void this.bridge
      .request('workspace-register-watcher', {
        id: watcherId,
        globPattern: pattern,
        ignoreCreateEvents: !!ignoreCreateEvents,
        ignoreChangeEvents: !!ignoreChangeEvents,
        ignoreDeleteEvents: !!ignoreDeleteEvents,
      })
      .catch((error: unknown) => {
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

  private handleFileSystemWatcherEvent(payload: { id?: string; event?: string; path?: string }): void {
    const { id, event, path: pathValue } = payload || {};
    if (!id || !event || !pathValue) return;
    const watcher = this.fileWatchers.get(id);
    watcher?.handleHostEvent(event, pathValue);
    const uri = Uri.file(pathValue);
    if (event === 'created') {
      this._onDidCreateFiles.fire({ files: [uri] });
    } else if (event === 'deleted') {
      this._onDidDeleteFiles.fire({ files: [uri] });
    }
  }

  async updateWorkspaceFolders(
    start: number,
    deleteCount: number | null | undefined,
    ...folderPaths: Array<{ uri: Uri; name?: string }>
  ): Promise<boolean> {
    const removals = deleteCount && deleteCount > 0
      ? this.workspaceFolders.slice(start, start + deleteCount)
      : [];
    for (const folder of removals) {
      try {
        await this.bridge.request('workspace-remove-folder', {
          uri: folder.uri.toString(),
          path: folder.uri.fsPath,
        });
      } catch (error) {
        console.error('[Workspace] Failed to remove workspace folder:', error);
        return false;
      }
    }
    for (const folder of folderPaths) {
      try {
        await this.bridge.request('workspace-add-folder', {
          uri: folder.uri.toString(),
          path: folder.uri.fsPath,
        });
      } catch (error) {
        console.error('[Workspace] Failed to add workspace folder:', error);
        return false;
      }
    }
    return true;
  }

  removeWatcher(id: string): void {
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

  handleHostEvent(event: string, pathValue: string): void {
    if (!pathValue) return;
    const uri = Uri.file(pathValue);
    if (event === 'created' && !this.ignoreCreate) {
      this._onDidCreate.fire(uri);
    } else if (event === 'changed' && !this.ignoreChange) {
      this._onDidChange.fire(uri);
    } else if (event === 'deleted' && !this.ignoreDelete) {
      this._onDidDelete.fire(uri);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.workspace.removeWatcher(this.id);
    void this.bridge
      .request('workspace-unregister-watcher', { id: this.id })
      .catch((error: unknown) => {
        console.error('[Workspace] Failed to unregister file watcher:', error);
      });
    this._onDidCreate.dispose();
    this._onDidChange.dispose();
    this._onDidDelete.dispose();
  }
}

class WorkspaceConfigurationImpl {
  constructor(
    private workspace: WorkspaceAPI,
    private section?: string,
    private scope?: ConfigurationScope
  ) {}

  get<T = unknown>(key: string, defaultValue?: T): T {
    return this.workspace.getConfigurationValue(
      this.section,
      key,
      defaultValue,
      this.scope
    ) as T;
  }

  has(key: string): boolean {
    return (
      this.workspace.getConfigurationValue(this.section, key, undefined, this.scope) !==
      undefined
    );
  }

  update(
    key: string,
    value: unknown,
    configurationTarget?: boolean | ConfigurationTarget | string | number | null
  ): Promise<void> {
    return this.workspace.updateConfiguration(
      this.section,
      key,
      value,
      configurationTarget
    );
  }

  inspect<T>(key: string): Record<string, unknown> | undefined {
    const inspected = this.workspace.getConfigurationInspect(this.section, key, this.scope);
    return inspected as Record<string, unknown>;
  }

  toJSON(): Record<string, unknown> {
    const target = this.workspace.getConfigurationValue(
      this.section,
      '',
      undefined,
      this.scope
    );
    return asRecord(target);
  }
}

function WorkspaceConfiguration(
  workspace: WorkspaceAPI,
  section?: string,
  scope?: ConfigurationScope
): WorkspaceConfigurationProxy {
  const impl = new WorkspaceConfigurationImpl(workspace, section, scope);
  return new Proxy(impl as unknown as WorkspaceConfigurationProxy, {
    get(_target: WorkspaceConfigurationProxy, prop: string | symbol): unknown {
      if (prop === 'get') return impl.get.bind(impl);
      if (prop === 'has') return impl.has.bind(impl);
      if (prop === 'update') return impl.update.bind(impl);
      if (prop === 'inspect') return impl.inspect.bind(impl);
      if (prop === 'toJSON') return impl.toJSON.bind(impl);
      if (prop === 'then') return undefined;
      if (typeof prop === 'symbol') return undefined;
      return impl.get(prop);
    },
    has(_target: WorkspaceConfigurationProxy, prop: string | symbol): boolean {
      if (typeof prop === 'symbol') return false;
      return impl.has(prop as string);
    },
  });
}
