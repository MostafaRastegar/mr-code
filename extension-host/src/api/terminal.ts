/**
 * Terminal API
 *
 * Integrated terminal support
 */

import { ExtensionHostBridge } from '../bridge';
import { Event, EventEmitter, Disposable } from './events';
import { Uri } from './uri';
import { ThemeIcon } from './common';

// Terminal Options
export interface TerminalOptions {
  name?: string;
  shellPath?: string;
  shellArgs?: string[] | string;
  cwd?: string | { fsPath: string };
  env?: { [key: string]: string | null | undefined };
  strictEnv?: boolean;
  hideFromUser?: boolean;
  message?: string;
  iconPath?: Uri | { light: Uri; dark: Uri } | ThemeIcon;
  color?: ThemeIcon;
}

export interface ExtensionTerminalOptions {
  name: string;
  pty: Pseudoterminal;
  iconPath?: Uri | { light: Uri; dark: Uri } | ThemeIcon;
  color?: ThemeIcon;
}

export class Pseudoterminal {
  onDidWrite!: Event<string>;
  onDidOverrideDimensions?: Event<TerminalDimensions | undefined>;
  onDidClose?: Event<number | void>;
  onDidChangeName?: Event<string>;
  open(initialDimensions: TerminalDimensions | undefined): void {}
  close(): void {}
  handleInput?(data: string): void;
  setDimensions?(dimensions: TerminalDimensions): void;
}

export interface TerminalDimensions {
  readonly columns: number;
  readonly rows: number;
}

export interface TerminalExitStatus {
  readonly code: number | undefined;
  readonly reason: TerminalExitReason;
}

export enum TerminalExitReason {
  Unknown = 0,
  Shutdown = 1,
  Process = 2,
  User = 3,
  Extension = 4,
}

// Export Terminal as a class (not interface) so extensions can reference it at runtime
export class Terminal {
  readonly name!: string;
  get processId(): Promise<number | undefined> {
    return Promise.resolve(undefined);
  }
  readonly creationOptions!: Readonly<TerminalOptions | ExtensionTerminalOptions>;
  get exitStatus(): TerminalExitStatus | undefined {
    return undefined;
  }
  sendText(text: string, shouldExecute?: boolean): void {}
  show(preserveFocus?: boolean): void {}
  hide(): void {}
  dispose(): void {}
}

class TerminalImpl extends Terminal {
  private _exitStatus?: TerminalExitStatus;
  private _processId: Promise<number | undefined>;
  private pty?: Pseudoterminal;
  private ptyDisposables: Array<{ dispose?: () => void }> = [];
  private ptyOpened = false;
  private ptyClosed = false;
  readonly name: string;
  readonly creationOptions: Readonly<TerminalOptions | ExtensionTerminalOptions>;

  constructor(
    private bridge: ExtensionHostBridge,
    private terminalId: string,
    name: string,
    creationOptions: Readonly<TerminalOptions | ExtensionTerminalOptions>
  ) {
    super();
    this.name = name;
    this.creationOptions = creationOptions;
    this.pty = (creationOptions as ExtensionTerminalOptions).pty;
    if (this.pty) {
      this.setupPty(this.pty);
    }
    this._processId = this.getProcessId();
  }

  private setupPty(pty: Pseudoterminal): void {
    if (pty.onDidWrite && typeof pty.onDidWrite === 'function') {
      this.ptyDisposables.push(
        pty.onDidWrite((data: string) => {
          void this.bridge
            .send('terminalData', {
              terminalId: this.terminalId,
              data,
            })
            .catch((error: unknown) => console.error('[Terminal] PTY write failed:', error));
        }) as { dispose(): void }
      );
    }
    if (pty.onDidClose && typeof pty.onDidClose === 'function') {
      this.ptyDisposables.push(
        pty.onDidClose((code?: number | void) => {
          if (this.ptyClosed) return;
          this.ptyClosed = true;
          this._exitStatus = {
            code: typeof code === 'number' ? code : undefined,
            reason: TerminalExitReason.Process,
          };
          void this.bridge
            .send('terminalDispose', { terminalId: this.terminalId })
            .catch(() => {});
          this.bridge.emit('terminalClosed', {
            terminalId: this.terminalId,
            exitCode: typeof code === 'number' ? code : undefined,
          });
        }) as { dispose(): void }
      );
    }
  }

  openPty(): void {
    if (!this.pty || this.ptyOpened || this.ptyClosed) return;
    this.ptyOpened = true;
    try {
      this.pty.open({ columns: 80, rows: 24 });
    } catch (error) {
      console.error('[Terminal] Pseudoterminal.open failed:', error);
    }
  }

  handlePtyInput(data: string): void {
    if (!this.pty || this.ptyClosed) return;
    try {
      this.pty.handleInput?.(data);
    } catch (error) {
      console.error('[Terminal] Pseudoterminal.handleInput failed:', error);
    }
  }

  handlePtyDimensions(dimensions: TerminalDimensions): void {
    if (!this.pty || this.ptyClosed) return;
    try {
      this.pty.setDimensions?.(dimensions);
    } catch (error) {
      console.error('[Terminal] Pseudoterminal.setDimensions failed:', error);
    }
  }

  private async getProcessId(): Promise<number | undefined> {
    try {
      const result = (await this.bridge.request('getTerminalProcessId', {
        terminalId: this.terminalId,
      })) as { processId?: number };
      return result.processId;
    } catch {
      return undefined;
    }
  }

  get processId(): Promise<number | undefined> {
    return this._processId;
  }

  get exitStatus(): TerminalExitStatus | undefined {
    return this._exitStatus;
  }

  sendText(text: string, shouldExecute = true): void {
    if (this.pty) {
      if (this.ptyClosed) return;
      const data = shouldExecute && !text.endsWith('\n') ? `${text}\n` : text;
      this.handlePtyInput(data);
      return;
    }
    void this.bridge
      .send('terminalSendText', {
        terminalId: this.terminalId,
        text,
        shouldExecute,
      })
      .catch((error: unknown) => console.error('[Terminal] sendText failed:', error));
  }

  show(preserveFocus?: boolean): void {
    void this.bridge
      .send('terminalShow', {
        terminalId: this.terminalId,
        preserveFocus,
      })
      .catch(() => {});
  }

  hide(): void {
    void this.bridge
      .send('terminalHide', {
        terminalId: this.terminalId,
      })
      .catch(() => {});
  }

  dispose(): void {
    if (this.pty && !this.ptyClosed) {
      this.ptyClosed = true;
      try {
        this.pty.close();
      } catch (error) {
        console.error('[Terminal] Pseudoterminal.close failed:', error);
      }
    }
    for (const disposable of this.ptyDisposables.splice(0)) {
      try {
        disposable.dispose?.();
      } catch {}
    }
    void this.bridge
      .send('terminalDispose', {
        terminalId: this.terminalId,
      })
      .catch(() => {});
    this.bridge.emit('terminalClosed', { terminalId: this.terminalId });
  }
}

export class TerminalAPI {
  private _onDidOpenTerminal = new EventEmitter<Terminal>();
  private _onDidCloseTerminal = new EventEmitter<Terminal>();
  private _onDidChangeActiveTerminal = new EventEmitter<Terminal | undefined>();
  private _onDidStartTerminalShellExecution = new EventEmitter<TerminalShellExecution>();
  private _onDidEndTerminalShellExecution = new EventEmitter<TerminalShellExecution>();
  private _terminals: TerminalImpl[] = [];
  private _terminalIds = new Map<Terminal, string>();
  private _activeTerminal?: Terminal;

  readonly onDidOpenTerminal = this._onDidOpenTerminal.event;
  readonly onDidCloseTerminal = this._onDidCloseTerminal.event;
  readonly onDidChangeActiveTerminal = this._onDidChangeActiveTerminal.event;
  readonly onDidStartTerminalShellExecution = this._onDidStartTerminalShellExecution.event;
  readonly onDidEndTerminalShellExecution = this._onDidEndTerminalShellExecution.event;

  constructor(private bridge: ExtensionHostBridge) {
    this.setupListeners();
  }

  private findById(terminalId: string): TerminalImpl | undefined {
    return this._terminals.find((terminal) => this._terminalIds.get(terminal) === terminalId);
  }

  private setupListeners(): void {
    this.bridge.on(
      'terminalOpened',
      (data: { terminalId: string; name: string; options: TerminalOptions }) => {
        if (!data?.terminalId || this.findById(data.terminalId)) return;
        const terminal = new TerminalImpl(this.bridge, data.terminalId, data.name, data.options);
        this._terminalIds.set(terminal, data.terminalId);
        this._terminals.push(terminal);
        this._onDidOpenTerminal.fire(terminal);
      }
    );

    this.bridge.on('terminalReady', (data: { terminalId?: string }) => {
      if (!data?.terminalId) return;
      this.findById(data.terminalId)?.openPty();
    });

    this.bridge.on('terminalInput', (data: { terminalId?: string; data?: string }) => {
      if (!data?.terminalId || typeof data.data !== 'string') return;
      this.findById(data.terminalId)?.handlePtyInput(data.data);
    });

    this.bridge.on(
      'terminalDimensions',
      (data: { terminalId?: string; cols?: number; rows?: number }) => {
        if (
          !data?.terminalId ||
          typeof data.cols !== 'number' ||
          typeof data.rows !== 'number'
        ) {
          return;
        }
        this.findById(data.terminalId)?.handlePtyDimensions({
          columns: data.cols,
          rows: data.rows,
        });
      }
    );

    this.bridge.on(
      'terminalClosed',
      (data: { terminalId?: string; exitCode?: number }) => {
        if (!data?.terminalId) return;
        const terminal = this.findById(data.terminalId);
        if (!terminal) return;
        this._terminals = this._terminals.filter((t) => t !== terminal);
        this._terminalIds.delete(terminal);
        if (this._activeTerminal === terminal) {
          this._activeTerminal = undefined;
          this._onDidChangeActiveTerminal.fire(undefined);
        }
        this._onDidCloseTerminal.fire(terminal);
      }
    );
  }

  get terminals(): readonly Terminal[] {
    return this._terminals;
  }

  get activeTerminal(): Terminal | undefined {
    return this._activeTerminal;
  }

  private registerTerminal(terminal: TerminalImpl, terminalId: string): Terminal {
    this._terminalIds.set(terminal, terminalId);
    this._terminals.push(terminal);
    this._activeTerminal = terminal;
    this._onDidOpenTerminal.fire(terminal);
    this._onDidChangeActiveTerminal.fire(terminal);
    return terminal;
  }

  createTerminal(options?: TerminalOptions | ExtensionTerminalOptions): Terminal;
  createTerminal(name?: string, shellPath?: string, shellArgs?: string[] | string): Terminal;
  createTerminal(
    nameOrOptions?: string | TerminalOptions | ExtensionTerminalOptions,
    shellPath?: string,
    shellArgs?: string[] | string
  ): Terminal {
    const terminalId = `terminal_${Date.now()}_${Math.random().toString(36).slice(2)}`;

    let options: TerminalOptions | ExtensionTerminalOptions;
    if (typeof nameOrOptions === 'string') {
      options = { name: nameOrOptions, shellPath, shellArgs };
    } else {
      options = nameOrOptions || {};
    }

    const isPty = Boolean((options as ExtensionTerminalOptions).pty);
    const name = options.name || 'Terminal';
    const serializableOptions = isPty
      ? { name, iconPath: (options as any).iconPath, color: (options as any).color }
      : {
          name: options.name,
          shellPath: (options as TerminalOptions).shellPath,
          shellArgs: (options as TerminalOptions).shellArgs,
          cwd: (options as TerminalOptions).cwd,
          env: (options as TerminalOptions).env,
          strictEnv: (options as TerminalOptions).strictEnv,
          hideFromUser: (options as TerminalOptions).hideFromUser,
          message: (options as TerminalOptions).message,
          iconPath: (options as TerminalOptions).iconPath,
          color: (options as TerminalOptions).color,
        };

    const terminal = new TerminalImpl(this.bridge, terminalId, name, options);
    if (isPty) {
      void this.bridge
        .send('createExtensionTerminal', {
          terminalId,
          name,
          options: serializableOptions,
        })
        .catch((error: unknown) => console.error('[Terminal] createTerminal failed:', error));
    } else {
      void this.bridge
        .send('createTerminal', {
          terminalId,
          options: serializableOptions,
        })
        .catch((error: unknown) => console.error('[Terminal] createTerminal failed:', error));
    }

    this.registerTerminal(terminal, terminalId);
    return terminal;
  }

  createTerminalFromOptions(options: TerminalOptions | ExtensionTerminalOptions): Terminal {
    return this.createTerminal(options as ExtensionTerminalOptions);
  }
}

export interface TerminalShellExecution {
  readonly terminal: Terminal;
  readonly commandLine: { value: string; isTrusted: boolean };
  readonly cwd: Uri | undefined;
  readonly executionId: string;
}
