import { ExtensionHostBridge } from '../bridge';
import { Event, EventEmitter, Disposable } from './events';
import { Uri } from './uri';

export interface FileSystemWatcher extends Disposable {
  readonly ignoreCreateEvents: boolean;
  readonly ignoreChangeEvents: boolean;
  readonly ignoreDeleteEvents: boolean;
  readonly onDidCreate: Event<Uri>;
  readonly onDidChange: Event<Uri>;
  readonly onDidDelete: Event<Uri>;
  dispose(): void;
}

class FileSystemWatcherImpl implements FileSystemWatcher {
  private _onDidCreate = new EventEmitter<Uri>();
  private _onDidChange = new EventEmitter<Uri>();
  private _onDidDelete = new EventEmitter<Uri>();
  private disposed = false;

  readonly onDidCreate = this._onDidCreate.event;
  readonly onDidChange = this._onDidChange.event;
  readonly onDidDelete = this._onDidDelete.event;

  constructor(
    private bridge: ExtensionHostBridge,
    private watcherId: string,
    private globPattern: string,
    public readonly ignoreCreateEvents: boolean,
    public readonly ignoreChangeEvents: boolean,
    public readonly ignoreDeleteEvents: boolean
  ) {
    this.setupListeners();
  }

  private setupListeners(): void {
    this.bridge.on('fsWatcher:event', (data: any) => {
      if (this.disposed) return;
      if (!data || data.id !== this.watcherId || !data.path) return;
      const uri = Uri.file(String(data.path));
      switch (data.event) {
        case 'created':
          if (!this.ignoreCreateEvents) this._onDidCreate.fire(uri);
          break;
        case 'changed':
          if (!this.ignoreChangeEvents) this._onDidChange.fire(uri);
          break;
        case 'deleted':
          if (!this.ignoreDeleteEvents) this._onDidDelete.fire(uri);
          break;
        default:
          break;
      }
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this._onDidCreate.dispose();
    this._onDidChange.dispose();
    this._onDidDelete.dispose();
    void this.bridge
      .request('workspace-unregister-watcher', { id: this.watcherId })
      .catch(() => {});
  }
}

export class FileSystemAPI {
  constructor(private bridge: ExtensionHostBridge) {}

  createFileSystemWatcher(
    globPattern: string | { pattern?: string; base?: string; baseUri?: Uri },
    ignoreCreateEvents?: boolean,
    ignoreChangeEvents?: boolean,
    ignoreDeleteEvents?: boolean
  ): FileSystemWatcher {
    const watcherId = `fsWatcher_host_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const pattern =
      typeof globPattern === 'string'
        ? globPattern
        : globPattern?.pattern || '**/*';
    const base =
      typeof globPattern === 'string'
        ? undefined
        : globPattern?.base ||
          (globPattern?.baseUri instanceof Uri ? globPattern.baseUri.fsPath : undefined);

    const watcher = new FileSystemWatcherImpl(
      this.bridge,
      watcherId,
      pattern,
      Boolean(ignoreCreateEvents),
      Boolean(ignoreChangeEvents),
      Boolean(ignoreDeleteEvents)
    );

    void this.bridge
      .request('workspace-register-watcher', {
        id: watcherId,
        globPattern: pattern,
        base,
        ignoreCreateEvents: Boolean(ignoreCreateEvents),
        ignoreChangeEvents: Boolean(ignoreChangeEvents),
        ignoreDeleteEvents: Boolean(ignoreDeleteEvents),
      })
      .catch((error: unknown) => {
        console.error('[FileSystem] Failed to register watcher:', error);
      });

    return watcher;
  }
}
