/**
 * VS Code Window API
 *
 * Handles UI interactions like messages, input boxes, quick picks, etc.
 */

import { ExtensionHostBridge } from '../bridge';
import {
  Event,
  EventEmitter,
  TextEditorEventInfo,
  TextEditorSelectionChangeEvent,
  TextEditorVisibleRangesChangeEvent,
  TextEditorOptionsChangeEvent,
  TextEditorViewColumnChangeEvent,
} from './events';
import { Uri } from './uri';
import type { Selection } from './textEditor';

export enum MessageType {
  Info = 'info',
  Warning = 'warning',
  Error = 'error',
}

export interface MessageOptions {
  modal?: boolean;
  detail?: string;
}

export interface MessageItem {
  title: string;
  isCloseAffordance?: boolean;
}

function isMessageItem(value: unknown): value is MessageItem {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    typeof (value as { title?: unknown }).title === 'string'
  );
}

function isMessageOptions(value: unknown): value is MessageOptions {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  if ('title' in value) {
    return false;
  }
  const keys = Object.keys(value);
  return keys.length === 0 || keys.every((key) => key === 'modal' || key === 'detail');
}

export class WindowAPI {
  registerFileDecorationProvider(provider: any): { dispose(): void } {
    const entry = { provider };
    this.fileDecorationProviders.push(entry);
    return {
      dispose: () => {
        this.fileDecorationProviders = this.fileDecorationProviders.filter(
          (item) => item !== entry
        );
      },
    };
  }

  private uriHandlers: Array<{ handleUri(uri: unknown): unknown }> = [];
  private fileDecorationProviders: any[] = [];

  // Event emitters
  private _onDidChangeActiveTextEditor = new EventEmitter<TextEditorEventInfo | undefined>();
  private _onDidChangeVisibleTextEditors = new EventEmitter<TextEditorEventInfo[]>();
  private _onDidChangeTextEditorSelection = new EventEmitter<TextEditorSelectionChangeEvent>();
  private _onDidChangeTextEditorVisibleRanges =
    new EventEmitter<TextEditorVisibleRangesChangeEvent>();
  private _onDidChangeTextEditorOptions = new EventEmitter<TextEditorOptionsChangeEvent>();
  private _onDidChangeTextEditorViewColumn = new EventEmitter<TextEditorViewColumnChangeEvent>();
  private _onDidChangeWindowState = new EventEmitter<{ focused: boolean }>();

  // Events
  readonly onDidChangeActiveTextEditor: Event<TextEditorEventInfo | undefined> =
    this._onDidChangeActiveTextEditor.event;
  readonly onDidChangeVisibleTextEditors: Event<TextEditorEventInfo[]> =
    this._onDidChangeVisibleTextEditors.event;
  readonly onDidChangeTextEditorSelection: Event<TextEditorSelectionChangeEvent> =
    this._onDidChangeTextEditorSelection.event;
  readonly onDidChangeTextEditorVisibleRanges: Event<TextEditorVisibleRangesChangeEvent> =
    this._onDidChangeTextEditorVisibleRanges.event;
  readonly onDidChangeTextEditorOptions: Event<TextEditorOptionsChangeEvent> =
    this._onDidChangeTextEditorOptions.event;
  readonly onDidChangeTextEditorViewColumn: Event<TextEditorViewColumnChangeEvent> =
    this._onDidChangeTextEditorViewColumn.event;
  readonly onDidChangeWindowState: Event<{ focused: boolean }> = this._onDidChangeWindowState.event;

  constructor(private bridge: ExtensionHostBridge) {
    this.setupEventListeners();
  }

  private setupEventListeners(): void {
    this.bridge.on('activeTextEditorChanged', (data: TextEditorEventInfo | undefined) => {
      this._onDidChangeActiveTextEditor.fire(data);
    });

    this.bridge.on('visibleTextEditorsChanged', (data: TextEditorEventInfo[]) => {
      this._onDidChangeVisibleTextEditors.fire(data);
    });

    this.bridge.on('textEditorSelectionChanged', (data: TextEditorSelectionChangeEvent) => {
      this._onDidChangeTextEditorSelection.fire(data);
    });

    this.bridge.on('textEditorVisibleRangesChanged', (data: TextEditorVisibleRangesChangeEvent) => {
      this._onDidChangeTextEditorVisibleRanges.fire(data);
    });

    this.bridge.on('textEditorOptionsChanged', (data: TextEditorOptionsChangeEvent) => {
      this._onDidChangeTextEditorOptions.fire(data);
    });

    this.bridge.on('textEditorViewColumnChanged', (data: TextEditorViewColumnChangeEvent) => {
      this._onDidChangeTextEditorViewColumn.fire(data);
    });

    this.bridge.on('windowStateChanged', (data: { focused: boolean }) => {
      this._onDidChangeWindowState.fire(data);
    });

    this.bridge.on('uri-opened', (data: { uri?: unknown }) => {
      const target = data?.uri ?? data;
      for (const handler of this.uriHandlers) {
        Promise.resolve(handler.handleUri(target)).catch((error) => {
          console.error('[Window] URI handler failed:', error);
        });
      }
    });
  }

  registerUriHandler(handler: { handleUri(uri: unknown): unknown }): { dispose(): void } {
    this.uriHandlers.push(handler);
    return {
      dispose: () => {
        const index = this.uriHandlers.indexOf(handler);
        if (index >= 0) {
          this.uriHandlers.splice(index, 1);
        }
      },
    };
  }

  private async showMessage(
    type: MessageType,
    message: string,
    args: unknown[]
  ): Promise<string | MessageItem | undefined> {
    let rest = args;
    let options: MessageOptions = {};
    if (rest.length > 0 && isMessageOptions(rest[0])) {
      options = rest[0];
      rest = rest.slice(1);
    }
    const items = rest.filter(
      (item): item is string | MessageItem =>
        typeof item === 'string' || isMessageItem(item)
    );
    if (items.length === 0 && !options.modal) {
      await this.bridge.send('window-show-message', {
        type,
        message,
        detail: options.detail,
      });
      return undefined;
    }
    const actions = items.map((item) => (typeof item === 'string' ? item : item.title));
    const result = (await this.bridge.request('window-show-message-with-actions', {
      type,
      message,
      actions,
      modal: options.modal === true,
      detail: options.detail,
    })) as { action?: string | null } | null;
    const action = result?.action;
    if (action === undefined || action === null) {
      return undefined;
    }
    return items.find((item) =>
      typeof item === 'string' ? item === action : item.title === action
    );
  }

  /**
   * Show an information message
   */
  async showInformationMessage(
    message: string,
    ...args: unknown[]
  ): Promise<string | MessageItem | undefined> {
    console.error('[Window] Info:', message);
    return this.showMessage(MessageType.Info, message, args);
  }

  /**
   * Show a warning message
   */
  async showWarningMessage(
    message: string,
    ...args: unknown[]
  ): Promise<string | MessageItem | undefined> {
    console.error('[Window] Warning:', message);
    return this.showMessage(MessageType.Warning, message, args);
  }

  /**
   * Show an error message
   */
  async showErrorMessage(
    message: string,
    ...args: unknown[]
  ): Promise<string | MessageItem | undefined> {
    console.error('[Window] Error:', message);
    return this.showMessage(MessageType.Error, message, args);
  }

  /**
   * Show an input box
   */
  async showInputBox(options?: {
    prompt?: string;
    placeHolder?: string;
    value?: string;
    password?: boolean;
  }): Promise<string | undefined> {
    const result = (await this.bridge.request('window-show-input-box', options || {})) as {
      value?: string;
    } | null;
    return result?.value;
  }

  /**
   * Show a quick pick menu
   */
  async showQuickPick(
    items: string[] | { label: string; description?: string; detail?: string }[],
    options?: {
      placeHolder?: string;
      canPickMany?: boolean;
    }
  ): Promise<string | number | Array<string | number> | undefined> {
    const result = (await this.bridge.request('window-show-quick-pick', {
      items,
      options: options || {},
    })) as { selected?: number | string | Array<string | number> } | null;

    return result?.selected as string | number | Array<string | number> | undefined;
  }

  /**
   * Create an output channel
   */
  createOutputChannel(name: string, options?: { log?: boolean }): OutputChannel {
    return new OutputChannel(name, this.bridge, options);
  }

  /**
   * Set status bar message
   */
  setStatusBarMessage(text: string, hideAfterTimeout?: number): { dispose: () => void } {
    const id = Math.random().toString(36).substring(7);

    this.bridge.send('window-set-status-bar-message', {
      id,
      text,
      timeout: hideAfterTimeout,
    });

    return {
      dispose: () => {
        this.bridge.send('window-clear-status-bar-message', { id });
      },
    };
  }

  /**
   * Show an open dialog to select files or folders
   */
  async showOpenDialog(options?: OpenDialogOptions): Promise<Uri[] | undefined> {
    console.log('[Window] showOpenDialog:', options);

    const result = (await this.bridge.request('window-show-open-dialog', {
      canSelectFiles: options?.canSelectFiles ?? true,
      canSelectFolders: options?.canSelectFolders ?? false,
      canSelectMany: options?.canSelectMany ?? false,
      openLabel: options?.openLabel,
      title: options?.title,
      defaultUri: options?.defaultUri?.toString(),
      filters: options?.filters,
    })) as { uris?: string[] } | null;

    if (!result || !result.uris || result.uris.length === 0) {
      return undefined;
    }

    // Convert string URIs to Uri objects
    return result.uris.map((uriStr: string) => Uri.file(uriStr));
  }

  /**
   * Show a save dialog to select a file path
   */
  async showSaveDialog(options?: SaveDialogOptions): Promise<Uri | undefined> {
    console.log('[Window] showSaveDialog:', options);

    const result = (await this.bridge.request('window-show-save-dialog', {
      saveLabel: options?.saveLabel,
      title: options?.title,
      defaultUri: options?.defaultUri?.toString(),
      filters: options?.filters,
    })) as { uri?: string } | null;

    if (!result || !result.uri) {
      return undefined;
    }

    return Uri.file(result.uri);
  }

  /**
   * Show a workspace folder picker
   */
  async showWorkspaceFolderPick(
    options?: WorkspaceFolderPickOptions
  ): Promise<WorkspaceFolder | undefined> {
    console.log('[Window] showWorkspaceFolderPick:', options);

    const result = (await this.bridge.request('window-show-workspace-folder-pick', {
      placeHolder: options?.placeHolder,
      ignoreFocusOut: options?.ignoreFocusOut,
    })) as { uri: string; name: string; index: number } | null;

    if (!result) {
      return undefined;
    }

    return {
      uri: Uri.file(result.uri),
      name: result.name,
      index: result.index,
    };
  }
}

// ==================== File Dialog Types ====================

/**
 * Options for the open dialog
 */
export interface OpenDialogOptions {
  /** URI of the folder to open initially */
  defaultUri?: Uri;
  /** Label for the open button */
  openLabel?: string;
  /** Allow selecting files */
  canSelectFiles?: boolean;
  /** Allow selecting folders */
  canSelectFolders?: boolean;
  /** Allow selecting multiple items */
  canSelectMany?: boolean;
  /** File filters (e.g., { 'Images': ['png', 'jpg'], 'TypeScript': ['ts'] }) */
  filters?: { [name: string]: string[] };
  /** Title of the dialog */
  title?: string;
}

/**
 * Options for the save dialog
 */
export interface SaveDialogOptions {
  /** URI of the file to save initially */
  defaultUri?: Uri;
  /** Label for the save button */
  saveLabel?: string;
  /** File filters */
  filters?: { [name: string]: string[] };
  /** Title of the dialog */
  title?: string;
}

/**
 * Options for the workspace folder picker
 */
export interface WorkspaceFolderPickOptions {
  /** Placeholder text */
  placeHolder?: string;
  /** Keep dialog open when focus is lost */
  ignoreFocusOut?: boolean;
}

/**
 * Represents a workspace folder
 */
export interface WorkspaceFolder {
  /** URI of the folder */
  uri: Uri;
  /** Name of the folder */
  name: string;
  /** Index of the folder in the workspace */
  index: number;
}

/**
 * Output Channel
 */
export class OutputChannel {
  private _onDidChangeLogLevel = new EventEmitter<number>();
  private _logLevel = 3;
  private _log = false;

  readonly onDidChangeLogLevel = this._onDidChangeLogLevel.event;

  constructor(
    private name: string,
    private bridge: ExtensionHostBridge,
    options?: { log?: boolean }
  ) {
    this._log = Boolean(options?.log);
  }

  get logLevel(): number {
    return this._logLevel;
  }

  set logLevel(value: number) {
    if (value === this._logLevel) return;
    this._logLevel = value;
    this._onDidChangeLogLevel.fire(value);
  }

  append(value: string): void {
    this.bridge.send('output-channel-append', {
      channel: this.name,
      value,
    });
  }

  appendLine(value: string): void {
    this.append(value + '\n');
  }

  clear(): void {
    this.bridge.send('output-channel-clear', {
      channel: this.name,
    });
  }

  show(preserveFocus?: boolean): void {
    this.bridge.send('output-channel-show', {
      channel: this.name,
      preserveFocus,
    });
  }

  hide(): void {
    this.bridge.send('output-channel-hide', {
      channel: this.name,
    });
  }

  dispose(): void {
    this._onDidChangeLogLevel.dispose();
    this.bridge.send('output-channel-dispose', {
      channel: this.name,
    });
  }

  // Log level methods for LogOutputChannel compatibility
  trace(message: string, ...args: any[]): void {
    this.appendLine(`[TRACE] ${message} ${args.join(' ')}`);
  }

  debug(message: string, ...args: any[]): void {
    this.appendLine(`[DEBUG] ${message} ${args.join(' ')}`);
  }

  info(message: string, ...args: any[]): void {
    this.appendLine(`[INFO] ${message} ${args.join(' ')}`);
  }

  warn(message: string, ...args: any[]): void {
    this.appendLine(`[WARN] ${message} ${args.join(' ')}`);
  }

  error(error: string | Error, ...args: any[]): void {
    const msg = error instanceof Error ? error.message : error;
    this.appendLine(`[ERROR] ${msg} ${args.join(' ')}`);
  }
}
