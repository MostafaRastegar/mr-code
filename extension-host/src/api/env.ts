import { ExtensionHostBridge } from '../bridge';
import { Event, EventEmitter } from './events';
import { Uri } from './uri';

export interface EnvironmentAPI {
  readonly appName: string;
  readonly appRoot: string;
  readonly appHost: string;
  readonly language: string;
  readonly clipboard: Clipboard;
  readonly machineId: string;
  readonly sessionId: string;
  readonly remoteName: string | undefined;
  readonly shell: string;
  readonly uiKind: UIKind;
  readonly uriScheme: string;
  readonly isNewAppInstall: boolean;
  readonly isAppPortable: boolean;
  readonly isTelemetryEnabled: boolean;
  readonly onDidChangeTelemetryEnabled: Event<boolean>;
  readonly onDidChangeShell: Event<string>;
  readonly logLevel: LogLevel;
  readonly onDidChangeLogLevel: Event<LogLevel>;
  asExternalUri(target: Uri): Promise<Uri>;
  openExternal(target: Uri | string): Promise<boolean>;
  createTelemetryLogger(sender: TelemetrySender, options?: TelemetryLoggerOptions): TelemetryLogger;
}

export interface Clipboard {
  readText(): Promise<string>;
  writeText(value: string): Promise<void>;
}

export enum UIKind {
  Desktop = 1,
  Web = 2,
}

export enum LogLevel {
  Off = 0,
  Trace = 1,
  Debug = 2,
  Info = 3,
  Warning = 4,
  Error = 5,
}

class ClipboardImpl implements Clipboard {
  constructor(private bridge: ExtensionHostBridge) {}

  async readText(): Promise<string> {
    const result = (await this.bridge.request('clipboardReadText', {})) as { text?: string };
    return result?.text || '';
  }

  async writeText(value: string): Promise<void> {
    await this.bridge.request('clipboardWriteText', { text: String(value ?? '') });
  }
}

export class EnvironmentAPIImpl implements EnvironmentAPI {
  private _onDidChangeTelemetryEnabled = new EventEmitter<boolean>();
  private _onDidChangeLogLevel = new EventEmitter<LogLevel>();
  private _onDidChangeShell = new EventEmitter<string>();
  private _clipboard: Clipboard;
  private _logLevel = LogLevel.Info;

  readonly onDidChangeTelemetryEnabled = this._onDidChangeTelemetryEnabled.event;
  readonly onDidChangeLogLevel = this._onDidChangeLogLevel.event;
  readonly onDidChangeShell = this._onDidChangeShell.event;

  readonly appName = 'MRCode';
  readonly appRoot = '/';
  readonly appHost = 'desktop';
  readonly language = 'en';
  readonly machineId = 'machine-' + Date.now();
  readonly sessionId = 'session-' + Date.now();
  readonly remoteName = undefined;
  readonly shell =
    process.env.SHELL || (process.platform === 'win32' ? 'cmd.exe' : '/bin/bash');
  readonly uiKind = UIKind.Desktop;
  readonly uriScheme = 'vscode';
  readonly isNewAppInstall = false;
  readonly isAppPortable = false;
  readonly isTelemetryEnabled = false;

  get logLevel(): LogLevel {
    return this._logLevel;
  }

  constructor(private bridge: ExtensionHostBridge) {
    this._clipboard = new ClipboardImpl(bridge);
  }

  get clipboard(): Clipboard {
    return this._clipboard;
  }

  asExternalUri(target: Uri): Promise<Uri> {
    if (Uri.isUri(target) && (target.scheme === 'http' || target.scheme === 'https')) {
      return Promise.resolve(target);
    }
    return Promise.resolve(target);
  }

  async openExternal(target: Uri | string): Promise<boolean> {
    const uri = typeof target === 'string' ? target : Uri.isUri(target) ? target.toString() : String(target);
    try {
      const result = (await this.bridge.request('openExternal', {
        uri,
        url: uri,
      })) as { success?: boolean } | boolean | null;
      if (typeof result === 'boolean') return result;
      return result?.success !== false;
    } catch (error) {
      console.error('[Env] openExternal failed:', error);
      return false;
    }
  }

  createTelemetryLogger(sender: TelemetrySender, options?: TelemetryLoggerOptions): TelemetryLogger {
    return new TelemetryLoggerImpl(sender, options);
  }
}

export interface TelemetrySender {
  sendEventData(eventName: string, data?: Record<string, unknown>): void;
  sendErrorData(error: Error, data?: Record<string, unknown>): void;
  flush?(): void | Promise<void>;
}

export interface TelemetryLoggerOptions {
  ignoreBuiltInCommonProperties?: boolean;
  ignoreUnhandledErrors?: boolean;
  additionalCommonProperties?: Record<string, unknown>;
}

export interface TelemetryLogger {
  readonly onDidChangeEnableStates: Event<TelemetryLogger>;
  readonly isUsageEnabled: boolean;
  readonly isErrorsEnabled: boolean;
  logUsage(eventName: string, data?: Record<string, unknown>): void;
  logError(eventNameOrError: string | Error, data?: Record<string, unknown>): void;
  dispose(): void;
}

class TelemetryLoggerImpl implements TelemetryLogger {
  private _onDidChangeEnableStates = new EventEmitter<TelemetryLogger>();
  readonly onDidChangeEnableStates = this._onDidChangeEnableStates.event;
  readonly isUsageEnabled = false;
  readonly isErrorsEnabled = false;

  constructor(private sender: TelemetrySender, private options?: TelemetryLoggerOptions) {
    void this.options;
  }

  logUsage(eventName: string, data?: Record<string, unknown>): void {
    if (this.isUsageEnabled) {
      this.sender.sendEventData(eventName, data);
    }
  }

  logError(eventNameOrError: string | Error, data?: Record<string, unknown>): void {
    if (this.isErrorsEnabled) {
      if (eventNameOrError instanceof Error) {
        this.sender.sendErrorData(eventNameOrError, data);
      } else {
        this.sender.sendEventData(eventNameOrError, data);
      }
    }
  }

  dispose(): void {
    this.sender.flush?.();
    this._onDidChangeEnableStates.dispose();
  }
}

export class Extension<T> {
  readonly id!: string;
  readonly extensionUri!: Uri;
  readonly extensionPath!: string;
  readonly packageJSON!: Record<string, unknown>;
  readonly extensionKind!: ExtensionKind;
  get isActive(): boolean {
    return false;
  }
  get exports(): T {
    return undefined as unknown as T;
  }
  activate(): Promise<T> {
    return Promise.resolve(undefined as unknown as T);
  }
}

export enum ExtensionKind {
  UI = 1,
  Workspace = 2,
}

export class ExtensionImpl<T> extends Extension<T> {
  private _isActive = false;
  private _exports: T | undefined;
  readonly id: string;
  readonly extensionUri: Uri;
  readonly extensionPath: string;
  readonly packageJSON: Record<string, unknown>;
  readonly extensionKind: ExtensionKind;

  constructor(
    id: string,
    extensionUri: Uri,
    extensionPath: string,
    packageJSON: Record<string, unknown>,
    extensionKind: ExtensionKind,
    private activateHandler?: () => Promise<T>
  ) {
    super();
    this.id = id;
    this.extensionUri = extensionUri;
    this.extensionPath = extensionPath;
    this.packageJSON = packageJSON;
    this.extensionKind = extensionKind;
  }

  get isActive(): boolean {
    return this._isActive;
  }

  get exports(): T {
    return this._exports as T;
  }

  setActiveState(active: boolean, exports?: T): void {
    this._isActive = active;
    if (active) {
      this._exports = exports;
    } else {
      this._exports = undefined;
    }
  }

  setExports(exports: T | undefined): void {
    this._exports = exports;
  }

  setActivateHandler(handler: () => Promise<T>): void {
    this.activateHandler = handler;
  }

  async activate(): Promise<T> {
    if (this._isActive) {
      return this.exports;
    }
    if (this.activateHandler) {
      const exports = await this.activateHandler();
      if (exports !== undefined) {
        this._exports = exports;
      }
    }
    return this.exports;
  }
}

export class ExtensionsAPI {
  private _onDidChange = new EventEmitter<void>();
  private _extensions: ExtensionImpl<unknown>[] = [];
  private activateHandlers = new Map<string, () => Promise<unknown>>();

  readonly onDidChange = this._onDidChange.event;

  constructor(private bridge: ExtensionHostBridge) {
    void this.bridge;
  }

  get all(): readonly Extension<unknown>[] {
    return this._extensions;
  }

  getExtension<T>(extensionId: string): Extension<T> | undefined {
    if (typeof extensionId !== 'string') return undefined;
    const exact = this._extensions.find((ext) => ext.id === extensionId);
    if (exact) return exact as Extension<T>;
    const lower = extensionId.toLowerCase();
    return this._extensions.find((ext) => ext.id.toLowerCase() === lower) as
      | Extension<T>
      | undefined;
  }

  registerExtension<T>(
    id: string,
    path: string,
    packageJSON: Record<string, unknown>,
    exports?: T
  ): Extension<T> {
    const existingIndex = this._extensions.findIndex((ext) => ext.id === id);
    const ext = new ExtensionImpl<T>(
      id,
      Uri.file(path),
      path,
      packageJSON,
      ExtensionKind.Workspace,
      () => this.activateExtension(id)
    );
    if (exports !== undefined) {
      ext.setExports(exports);
    }
    if (existingIndex >= 0) {
      this._extensions.splice(existingIndex, 1, ext as ExtensionImpl<unknown>);
    } else {
      this._extensions.push(ext as ExtensionImpl<unknown>);
    }
    this._onDidChange.fire();
    return ext;
  }

  private async activateExtension<T>(id: string): Promise<T> {
    const handler = this.activateHandlers.get(id);
    if (!handler) {
      const ext = this.getExtension<T>(id);
      return ext ? ext.exports : (undefined as unknown as T);
    }
    const exports = await handler();
    return exports as T;
  }

  setActivationHandler(extensionId: string, handler: () => Promise<unknown>): void {
    this.activateHandlers.set(extensionId, handler);
  }

  clearActivationHandler(extensionId: string): void {
    this.activateHandlers.delete(extensionId);
  }

  setExtensionState<T>(extensionId: string, active: boolean, exports?: T): void {
    const ext = this.getExtension<T>(extensionId) as ExtensionImpl<T> | undefined;
    if (!ext) return;
    const hadState = ext.isActive;
    ext.setActiveState(active, exports);
    if (hadState !== active) {
      this._onDidChange.fire();
    }
  }

  setExtensionExports<T>(extensionId: string, exports: T): void {
    const ext = this.getExtension<T>(extensionId) as ExtensionImpl<T> | undefined;
    if (!ext) return;
    ext.setExports(exports);
  }

  unregisterExtension(id: string): void {
    const next = this._extensions.filter((item) => item.id !== id);
    if (next.length === this._extensions.length) return;
    this._extensions = next;
    this.activateHandlers.delete(id);
    this._onDidChange.fire();
  }
}
