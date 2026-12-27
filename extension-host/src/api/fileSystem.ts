/**
 * FileSystem API (workspace.fs)
 *
 * File system operations for workspace
 */

import { ExtensionHostBridge } from '../bridge';
import { Uri } from './uri';
import { FileType, FileStat, FilePermission, FileSystemError } from './common';

export { FileType, FileStat, FilePermission, FileSystemError };

export interface FileSystemProvider {
  readonly onDidChangeFile?: any;
  watch?(uri: Uri, options: { recursive: boolean; excludes: string[] }): any;
  stat(uri: Uri): FileStat | Promise<FileStat>;
  readDirectory(uri: Uri): [string, FileType][] | Promise<[string, FileType][]>;
  createDirectory(uri: Uri): void | Promise<void>;
  readFile(uri: Uri): Uint8Array | Promise<Uint8Array>;
  writeFile(
    uri: Uri,
    content: Uint8Array,
    options: { create: boolean; overwrite: boolean }
  ): void | Promise<void>;
  delete(uri: Uri, options: { recursive: boolean }): void | Promise<void>;
  rename(
    oldUri: Uri,
    newUri: Uri,
    options: { overwrite: boolean }
  ): void | Promise<void>;
  copy?(
    source: Uri,
    destination: Uri,
    options: { overwrite: boolean }
  ): void | Promise<void>;
}

interface RegisteredFileSystemProvider {
  provider: FileSystemProvider;
  options?: { isCaseSensitive?: boolean; isReadonly?: boolean };
}

const customFileSystemProviders = new Map<string, RegisteredFileSystemProvider>();

export function registerCustomFileSystemProvider(
  scheme: string,
  provider: FileSystemProvider,
  options?: { isCaseSensitive?: boolean; isReadonly?: boolean }
): { dispose(): void } {
  customFileSystemProviders.set(scheme, { provider, options });
  return {
    dispose: () => {
      const current = customFileSystemProviders.get(scheme);
      if (current?.provider === provider) {
        customFileSystemProviders.delete(scheme);
      }
    },
  };
}

export function hasCustomFileSystemProvider(scheme: string): boolean {
  return customFileSystemProviders.has(scheme);
}

function classifyProviderError(error: unknown, uri: Uri): FileSystemError {
  if (error instanceof FileSystemError) return error;
  const message = error instanceof Error ? error.message : String(error);
  const code = (error as { code?: unknown })?.code;
  const haystack = `${typeof code === 'string' ? code : ''} ${message}`;
  if (haystack.includes('EntryNotFound') || haystack.includes('FileNotFound')) {
    return FileSystemError.FileNotFound(uri.toString());
  }
  if (haystack.includes('EntryExists') || haystack.includes('FileExists')) {
    return FileSystemError.FileExists(uri.toString());
  }
  if (haystack.includes('NoPermissions')) {
    return FileSystemError.NoPermissions(uri.toString());
  }
  if (haystack.includes('EntryIsADirectory') || haystack.includes('FileIsADirectory')) {
    return FileSystemError.FileIsADirectory(uri.toString());
  }
  if (haystack.includes('EntryNotADirectory') || haystack.includes('FileNotADirectory')) {
    return FileSystemError.FileNotADirectory(uri.toString());
  }
  return error instanceof FileSystemError ? error : FileSystemError.Unavailable(uri.toString());
}

function classifyFsError(error: Error, uri: Uri): FileSystemError {
  const code = (error as unknown as { code?: unknown }).code;
  const msg = `${typeof code === 'string' ? code : ''} ${error.message || ''}`;
  if (
    msg.includes('No such file') ||
    msg.includes('not found') ||
    msg.includes('ENOENT') ||
    msg.includes('FileNotFound') ||
    msg.includes('EntryNotFound')
  ) {
    return FileSystemError.FileNotFound(uri.toString());
  }
  if (
    msg.includes('Already exists') ||
    msg.includes('EEXIST') ||
    msg.includes('EntryExists') ||
    msg.includes('FileExists')
  ) {
    return FileSystemError.FileExists(uri.toString());
  }
  if (
    msg.includes('Not a directory') ||
    msg.includes('ENOTDIR') ||
    msg.includes('EntryNotADirectory') ||
    msg.includes('FileNotADirectory')
  ) {
    return FileSystemError.FileNotADirectory(uri.toString());
  }
  if (
    msg.includes('Is a directory') ||
    msg.includes('EISDIR') ||
    msg.includes('EntryIsADirectory') ||
    msg.includes('FileIsADirectory')
  ) {
    return FileSystemError.FileIsADirectory(uri.toString());
  }
  if (
    msg.includes('Permission denied') ||
    msg.includes('EACCES') ||
    msg.includes('NoPermissions') ||
    msg.includes('Access denied')
  ) {
    return FileSystemError.NoPermissions(uri.toString());
  }
  return FileSystemError.Unavailable(uri.toString());
}

export class FileSystemAPI {
  constructor(private bridge: ExtensionHostBridge) {}

  private customProvider(uri: Uri): RegisteredFileSystemProvider | undefined {
    if (!uri || uri.scheme === 'file') return undefined;
    return customFileSystemProviders.get(uri.scheme);
  }

  async stat(uri: Uri): Promise<FileStat> {
    const custom = this.customProvider(uri);
    if (custom) {
      try {
        return await custom.provider.stat(uri);
      } catch (error) {
        throw classifyProviderError(error, uri);
      }
    }
    try {
      const result = (await this.bridge.request('fsStat', {
        uri: uri.toString(),
      })) as { stat: FileStat };
      return result.stat;
    } catch (error: any) {
      throw classifyFsError(error instanceof Error ? error : new Error(String(error)), uri);
    }
  }

  async readDirectory(uri: Uri): Promise<[string, FileType][]> {
    const custom = this.customProvider(uri);
    if (custom) {
      try {
        return await custom.provider.readDirectory(uri);
      } catch (error) {
        throw classifyProviderError(error, uri);
      }
    }
    try {
      const result = (await this.bridge.request('fsReadDirectory', {
        uri: uri.toString(),
      })) as { entries: [string, FileType][] };
      return result.entries;
    } catch (error: any) {
      throw classifyFsError(error instanceof Error ? error : new Error(String(error)), uri);
    }
  }

  async createDirectory(uri: Uri): Promise<void> {
    const custom = this.customProvider(uri);
    if (custom) {
      try {
        await custom.provider.createDirectory(uri);
        return;
      } catch (error) {
        throw classifyProviderError(error, uri);
      }
    }
    try {
      await this.bridge.request('fsCreateDirectory', {
        uri: uri.toString(),
      });
    } catch (error: any) {
      throw classifyFsError(error instanceof Error ? error : new Error(String(error)), uri);
    }
  }

  async readFile(uri: Uri): Promise<Uint8Array> {
    const custom = this.customProvider(uri);
    if (custom) {
      try {
        const data = await custom.provider.readFile(uri);
        return data instanceof Uint8Array ? data : new Uint8Array(data);
      } catch (error) {
        throw classifyProviderError(error, uri);
      }
    }
    try {
      const result = (await this.bridge.request('fsReadFile', {
        uri: uri.toString(),
      })) as { data: number[] };
      return new Uint8Array(result.data);
    } catch (error: any) {
      throw classifyFsError(error instanceof Error ? error : new Error(String(error)), uri);
    }
  }

  async writeFile(uri: Uri, content: Uint8Array): Promise<void> {
    const custom = this.customProvider(uri);
    if (custom) {
      try {
        await custom.provider.writeFile(uri, content, { create: true, overwrite: true });
        return;
      } catch (error) {
        throw classifyProviderError(error, uri);
      }
    }
    try {
      await this.bridge.request('fsWriteFile', {
        uri: uri.toString(),
        content: Array.from(content),
      });
    } catch (error: any) {
      throw classifyFsError(error instanceof Error ? error : new Error(String(error)), uri);
    }
  }

  async delete(uri: Uri, options?: { recursive?: boolean; useTrash?: boolean }): Promise<void> {
    const custom = this.customProvider(uri);
    if (custom) {
      try {
        await custom.provider.delete(uri, { recursive: Boolean(options?.recursive) });
        return;
      } catch (error) {
        throw classifyProviderError(error, uri);
      }
    }
    try {
      await this.bridge.request('fsDelete', {
        uri: uri.toString(),
        options,
      });
    } catch (error: any) {
      throw classifyFsError(error instanceof Error ? error : new Error(String(error)), uri);
    }
  }

  async rename(source: Uri, target: Uri, options?: { overwrite?: boolean }): Promise<void> {
    const sourceCustom = this.customProvider(source);
    const targetCustom = this.customProvider(target);
    if (sourceCustom || targetCustom) {
      const custom = sourceCustom || targetCustom!;
      if (source.scheme !== target.scheme) {
        throw FileSystemError.Unavailable(source.toString());
      }
      try {
        await custom.provider.rename(source, target, {
          overwrite: Boolean(options?.overwrite),
        });
        return;
      } catch (error) {
        throw classifyProviderError(error, source);
      }
    }
    try {
      await this.bridge.request('fsRename', {
        oldUri: source.toString(),
        newUri: target.toString(),
        options,
      });
    } catch (error: any) {
      throw classifyFsError(error instanceof Error ? error : new Error(String(error)), source);
    }
  }

  async copy(source: Uri, target: Uri, options?: { overwrite?: boolean }): Promise<void> {
    const sourceCustom = this.customProvider(source);
    const targetCustom = this.customProvider(target);
    if (sourceCustom || targetCustom) {
      const custom = sourceCustom || targetCustom!;
      if (source.scheme !== target.scheme) {
        throw FileSystemError.Unavailable(source.toString());
      }
      try {
        if (typeof custom.provider.copy === 'function') {
          await custom.provider.copy(source, target, { overwrite: Boolean(options?.overwrite) });
        } else {
          const content = await custom.provider.readFile(source);
          await custom.provider.writeFile(target, content, {
            create: true,
            overwrite: Boolean(options?.overwrite),
          });
        }
        return;
      } catch (error) {
        throw classifyProviderError(error, source);
      }
    }
    try {
      await this.bridge.request('fsCopy', {
        source: source.toString(),
        destination: target.toString(),
        options,
      });
    } catch (error: any) {
      throw classifyFsError(error instanceof Error ? error : new Error(String(error)), source);
    }
  }

  isWritableFileSystem(scheme: string): boolean | undefined {
    if (scheme === 'file') return true;
    const custom = customFileSystemProviders.get(scheme);
    if (!custom) return undefined;
    return !custom.options?.isReadonly;
  }
}

// TextDocumentContentProvider
export interface TextDocumentContentProvider {
  onDidChange?: any;
  provideTextDocumentContent(uri: Uri, token: any): string | Promise<string> | undefined | null;
}

export class TextDocumentContentAPI {
  private providers = new Map<string, TextDocumentContentProvider>();
  private documentLookup?: (uri: Uri) => string | undefined;

  constructor(private bridge: ExtensionHostBridge) {
    this.setupListeners();
  }

  setDocumentLookup(lookup: (uri: Uri) => string | undefined): void {
    this.documentLookup = lookup;
  }

  private setupListeners(): void {
    this.bridge.on('provideTextDocumentContentRequest', async (data: any, respond: Function) => {
      try {
        const uri = data?.uri instanceof Uri ? data.uri : Uri.parse(String(data?.uri ?? ''));
        let content: string | undefined = this.documentLookup?.(uri);
        if (content === undefined) {
          const provider = this.providers.get(uri.scheme);
          if (provider) {
            const value = await provider.provideTextDocumentContent(uri, data?.token);
            content = typeof value === 'string' ? value : undefined;
          }
        }
        respond({ content: content ?? null });
      } catch (error) {
        respond({
          content: null,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    });

    this.bridge.on('provideTextDocumentContent', async (data: any) => {
      const provider = this.providers.get(data.scheme);
      if (provider) {
        const content = await provider.provideTextDocumentContent(Uri.parse(data.uri), data.token);
        this.bridge.send('textDocumentContentResult', {
          requestId: data.requestId,
          content,
        });
      }
    });
  }

  registerTextDocumentContentProvider(scheme: string, provider: TextDocumentContentProvider): any {
    this.providers.set(scheme, provider);

    void this.bridge.send('registerTextDocumentContentProvider', { scheme }).catch(() => {});
    let changeDisposable: { dispose?: () => void } | undefined;
    if (provider.onDidChange && typeof provider.onDidChange === 'function') {
      changeDisposable = provider.onDidChange(async (uri: Uri) => {
        const target = uri instanceof Uri ? uri : Uri.parse(String(uri));
        try {
          const content = await this.provideContent(target);
          if (content !== undefined) {
            this.bridge.emit('textDocumentChanged', {
              uri: target.toString(),
              text: content,
            });
            void this.bridge
              .send('textDocumentContentUpdated', {
                uri: target.toString(),
                content,
              })
              .catch((error: unknown) => {
                console.warn('[TextDocumentContentProvider] Failed to notify UI:', error);
              });
          }
        } catch (error) {
          console.error('[TextDocumentContentProvider] Failed to update content:', error);
        }
      });
    }

    return {
      dispose: () => {
        this.providers.delete(scheme);
        changeDisposable?.dispose?.();
        void this.bridge.send('unregisterTextDocumentContentProvider', { scheme }).catch(() => {});
      },
    };
  }

  async provideContent(uri: Uri): Promise<string | undefined> {
    const provider = this.providers.get(uri.scheme);
    if (!provider) return undefined;
    const value = await provider.provideTextDocumentContent(uri, undefined);
    return typeof value === 'string' ? value : undefined;
  }
}
