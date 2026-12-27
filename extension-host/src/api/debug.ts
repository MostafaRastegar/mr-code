/**
 * Debug API
 *
 * Debugging support
 */

import { ExtensionHostBridge } from '../bridge';
import { Event, EventEmitter, Disposable, DebugSessionCustomEvent } from './events';
import { CancellationToken, CancellationTokenSource } from './common';

export interface WorkspaceFolder {
  uri: { fsPath: string; scheme: string; path?: string; toString?: () => string };
  name: string;
  index: number;
}

export interface BreakpointsChangeEvent {
  added: Breakpoint[];
  removed: Breakpoint[];
  changed: Breakpoint[];
}

export interface DebugSessionStartEvent {
  id: string;
  type: string;
  name: string;
  workspaceFolder?: WorkspaceFolder;
  configuration: DebugConfiguration;
}

export interface DebugConsole {
  append(value: string): void;
  appendLine(value: string): void;
}

export interface DebugConfiguration {
  type: string;
  name: string;
  request: string;
  [key: string]: unknown;
}

export class DebugAdapterDescriptor {}

export class DebugAdapterExecutable extends DebugAdapterDescriptor {
  constructor(
    public readonly command: string,
    public readonly args: string[] = [],
    public readonly options?: {
      cwd?: string;
      env?: { [key: string]: string | null | undefined };
    }
  ) {
    super();
  }
}

export class DebugAdapterServer extends DebugAdapterDescriptor {
  constructor(
    public readonly port: number,
    public readonly host?: string
  ) {
    super();
  }
}

export class DebugAdapterNamedPipeServer extends DebugAdapterDescriptor {
  constructor(public readonly path: string) {
    super();
  }
}

export class DebugAdapterInlineImplementation extends DebugAdapterDescriptor {
  constructor(public readonly implementation: unknown) {
    super();
  }
}

export interface DebugConfigurationProvider {
  provideDebugConfigurations?(
    folder: WorkspaceFolder | undefined,
    token?: CancellationToken
  ): Promise<DebugConfiguration[]>;
  resolveDebugConfiguration?(
    folder: WorkspaceFolder | undefined,
    config: DebugConfiguration,
    token?: CancellationToken
  ): Promise<DebugConfiguration | null | undefined>;
  resolveDebugConfigurationWithSubstitutedVariables?(
    folder: WorkspaceFolder | undefined,
    config: DebugConfiguration,
    token?: CancellationToken
  ): Promise<DebugConfiguration | null | undefined>;
}

export interface DebugAdapterDescriptorFactory {
  createDebugAdapterDescriptor(
    session: DebugSession,
    executable: DebugAdapterExecutable | undefined
  ): Promise<DebugAdapterDescriptor | null | undefined>;
}

export interface DebugAdapterTrackerFactory {
  createDebugAdapterTracker(
    session: DebugSession,
    mode?: unknown
  ): Promise<DebugAdapterTracker | null | undefined> | DebugAdapterTracker | null | undefined;
}

export interface DebugAdapterTracker {
  onWillStartSession?(): void;
  onWillReceiveMessage?(message: unknown): void;
  onDidSendMessage?(message: unknown): void;
  onWillStopSession?(): void;
  onError?(error: Error): void;
  onExit?(code: number | undefined, signal: string | undefined): void;
}

export class Breakpoint {
  readonly id: string;
  readonly enabled: boolean;
  readonly condition?: string;
  readonly hitCondition?: string;
  readonly logMessage?: string;

  constructor(
    enabled = true,
    condition?: string,
    hitCondition?: string,
    logMessage?: string
  ) {
    this.id = `bp_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    this.enabled = enabled;
    this.condition = condition;
    this.hitCondition = hitCondition;
    this.logMessage = logMessage;
  }
}

export class SourceBreakpoint extends Breakpoint {
  readonly location: {
    uri: { fsPath: string; scheme: string; path?: string };
    range: { start: { line: number; character: number }; end: { line: number; character: number } };
  };

  constructor(
    location: {
      uri: { fsPath: string; scheme: string; path?: string };
      range: {
        start: { line: number; character: number };
        end: { line: number; character: number };
      };
    },
    enabled = true,
    condition?: string,
    hitCondition?: string,
    logMessage?: string
  ) {
    super(enabled, condition, hitCondition, logMessage);
    this.location = location;
  }
}

export class FunctionBreakpoint extends Breakpoint {
  readonly functionName: string;

  constructor(
    functionName: string,
    enabled = true,
    condition?: string,
    hitCondition?: string,
    logMessage?: string
  ) {
    super(enabled, condition, hitCondition, logMessage);
    this.functionName = functionName;
  }
}

export class DebugSession {
  readonly id!: string;
  readonly type!: string;
  readonly name!: string;
  readonly workspaceFolder!: WorkspaceFolder | undefined;
  readonly configuration!: DebugConfiguration;
  customRequest(command: string, args?: Record<string, unknown>): Promise<unknown> {
    return Promise.resolve(undefined);
  }
  getDebugProtocolBreakpoint(breakpoint: { id?: string }): Promise<unknown | undefined> {
    return Promise.resolve(undefined);
  }
}

class DebugSessionImpl extends DebugSession {
  constructor(
    private bridge: ExtensionHostBridge,
    id: string,
    type: string,
    name: string,
    workspaceFolder: WorkspaceFolder | undefined,
    configuration: DebugConfiguration
  ) {
    super();
    (this as { id: string }).id = id;
    (this as { type: string }).type = type;
    (this as { name: string }).name = name;
    (this as { workspaceFolder: WorkspaceFolder | undefined }).workspaceFolder = workspaceFolder;
    (this as { configuration: DebugConfiguration }).configuration = configuration;
  }

  async customRequest(command: string, args?: Record<string, unknown>): Promise<unknown> {
    const result = (await this.bridge.request('debugCustomRequest', {
      sessionId: this.id,
      command,
      args,
    })) as { response?: unknown };
    return result.response;
  }

  async getDebugProtocolBreakpoint(breakpoint: { id?: string }): Promise<unknown | undefined> {
    const result = (await this.bridge.request('debugGetProtocolBreakpoint', {
      sessionId: this.id,
      breakpoint,
    })) as { protocolBreakpoint?: unknown };
    return result.protocolBreakpoint;
  }
}

export class DebugAPI {
  private _onDidChangeActiveDebugSession = new EventEmitter<DebugSession | undefined>();
  private _onDidStartDebugSession = new EventEmitter<DebugSession>();
  private _onDidReceiveDebugSessionCustomEvent = new EventEmitter<DebugSessionCustomEvent>();
  private _onDidTerminateDebugSession = new EventEmitter<DebugSession>();
  private _onDidChangeBreakpoints = new EventEmitter<BreakpointsChangeEvent>();

  readonly onDidChangeActiveDebugSession = this._onDidChangeActiveDebugSession.event;
  readonly onDidStartDebugSession = this._onDidStartDebugSession.event;
  readonly onDidReceiveDebugSessionCustomEvent = this._onDidReceiveDebugSessionCustomEvent.event;
  readonly onDidTerminateDebugSession = this._onDidTerminateDebugSession.event;
  readonly onDidChangeBreakpoints = this._onDidChangeBreakpoints.event;

  private _activeDebugSession?: DebugSession;
  private _breakpoints: Breakpoint[] = [];
  private _configProviders = new Map<
    string,
    { debugType: string; provider: DebugConfigurationProvider; owner: string; triggerKind: number }
  >();
  private _descriptorFactories = new Map<
    string,
    { debugType: string; factory: DebugAdapterDescriptorFactory; owner: string }
  >();
  private _trackerFactories = new Map<
    string,
    { debugType: string; factory: DebugAdapterTrackerFactory; owner: string }
  >();
  private _sessions = new Map<string, DebugSession>();
  private _counter = 0;
  private dispatchRegistrar?: (
    command: string,
    handler: (...args: any[]) => any
  ) => { dispose(): void };
  private ownerProvider?: () => string;

  constructor(private bridge: ExtensionHostBridge) {
    this.setupListeners();
  }

  setDispatchRegistrar(
    registrar: (command: string, handler: (...args: any[]) => any) => { dispose(): void }
  ): void {
    this.dispatchRegistrar = registrar;
  }

  setOwnerProvider(provider: () => string): void {
    this.ownerProvider = provider;
  }

  private nextProviderId(prefix: string): string {
    this._counter += 1;
    return `${prefix}_${Date.now().toString(36)}_${this._counter}`;
  }

  private setupListeners(): void {
    this.bridge.on('debugSessionStarted', (data: DebugSessionStartEvent) => {
      const session = new DebugSessionImpl(
        this.bridge,
        data.id,
        data.type,
        data.name,
        data.workspaceFolder,
        data.configuration
      );
      this._sessions.set(session.id, session);
      this._activeDebugSession = session;
      this._onDidChangeActiveDebugSession.fire(session);
      this._onDidStartDebugSession.fire(session);
    });

    this.bridge.on('debugSessionTerminated', (data: DebugSessionStartEvent) => {
      const session =
        this._sessions.get(data.id) ??
        new DebugSessionImpl(
          this.bridge,
          data.id,
          data.type,
          data.name,
          data.workspaceFolder,
          data.configuration
        );
      this._sessions.delete(session.id);
      if (this._activeDebugSession?.id === session.id) {
        this._activeDebugSession = undefined;
        this._onDidChangeActiveDebugSession.fire(undefined);
      }
      this._onDidTerminateDebugSession.fire(session);
    });

    this.bridge.on(
      'debugSessionCustomEvent',
      (data: { session?: DebugSessionStartEvent; event?: string; body?: unknown } | undefined) => {
        if (!data?.session) return;
        const session =
          this._sessions.get(data.session.id) ??
          new DebugSessionImpl(
            this.bridge,
            data.session.id,
            data.session.type,
            data.session.name,
            data.session.workspaceFolder,
            data.session.configuration
          );
        this._onDidReceiveDebugSessionCustomEvent.fire({
          session,
          event: data.event ?? '',
          body: data.body,
        });
      }
    );
  }

  get activeDebugSession(): DebugSession | undefined {
    return this._activeDebugSession;
  }

  get activeDebugConsole(): DebugConsole {
    return {
      append: (value: string) => {
        void this.bridge.send('debugConsoleAppend', { value }).catch(() => {});
      },
      appendLine: (value: string) => {
        void this.bridge.send('debugConsoleAppendLine', { value }).catch(() => {});
      },
    };
  }

  get breakpoints(): readonly Breakpoint[] {
    return this._breakpoints;
  }

  private deserializeFolder(raw: any): WorkspaceFolder | undefined {
    if (!raw || typeof raw !== 'object') return undefined;
    return raw as WorkspaceFolder;
  }

  private serializeFolder(folder: WorkspaceFolder | undefined): unknown {
    if (!folder) return null;
    const uri = folder.uri as any;
    return {
      name: folder.name,
      index: folder.index,
      uri: {
        scheme: uri?.scheme ?? 'file',
        path: uri?.path ?? uri?.fsPath ?? '',
        fsPath: uri?.fsPath ?? uri?.path ?? '',
      },
    };
  }

  private async invokeConfigProvider(
    provider: DebugConfigurationProvider,
    method: string,
    args: any[]
  ): Promise<any> {
    const tokenSource = new CancellationTokenSource();
    const token = tokenSource.token;
    try {
      const folder = this.deserializeFolder(args[0]);
      const config = args[1] && typeof args[1] === 'object' ? args[1] : {};
      if (method === 'provideDebugConfigurations') {
        if (typeof provider.provideDebugConfigurations !== 'function') return [];
        const result = await provider.provideDebugConfigurations(folder, token);
        return Array.isArray(result) ? result : [];
      }
      if (method === 'resolveDebugConfigurationWithSubstitutedVariables') {
        if (typeof provider.resolveDebugConfigurationWithSubstitutedVariables === 'function') {
          const result = await provider.resolveDebugConfigurationWithSubstitutedVariables(
            folder,
            config,
            token
          );
          return result === undefined ? config : result;
        }
        if (typeof provider.resolveDebugConfiguration === 'function') {
          const result = await provider.resolveDebugConfiguration(folder, config, token);
          return result === undefined ? config : result;
        }
        return config;
      }
      if (typeof provider.resolveDebugConfiguration !== 'function') return config;
      const result = await provider.resolveDebugConfiguration(folder, config, token);
      return result === undefined ? config : result;
    } finally {
      tokenSource.dispose();
    }
  }

  async invokeDescriptorFactory(factory: DebugAdapterDescriptorFactory, args: any[]): Promise<any> {
    const tokenSource = new CancellationTokenSource();
    try {
      const sessionData = args[0] || {};
      const session = new DebugSessionImpl(
        this.bridge,
        sessionData.id ?? '',
        sessionData.type ?? '',
        sessionData.name ?? '',
        sessionData.workspaceFolder,
        sessionData.configuration ?? { type: '', name: '', request: 'launch' }
      );
      const rawExecutable = args[1];
      const executable =
        rawExecutable && typeof rawExecutable === 'object'
          ? new DebugAdapterExecutable(
              rawExecutable.command ?? '',
              Array.isArray(rawExecutable.args) ? rawExecutable.args : [],
              rawExecutable.options
            )
          : undefined;
      const descriptor = await factory.createDebugAdapterDescriptor(session, executable);
      if (!descriptor) return null;
      const record = descriptor as any;
      if (typeof record.command === 'string') {
        return {
          type: 'executable',
          command: record.command,
          args: Array.isArray(record.args) ? record.args : [],
          options: record.options,
        };
      }
      if (typeof record.port === 'number') {
        return { type: 'server', port: record.port, host: record.host };
      }
      if (typeof record.path === 'string') {
        return { type: 'namedpipe', path: record.path };
      }
      return null;
    } finally {
      tokenSource.dispose();
    }
  }

  registerDebugConfigurationProvider(
    debugType: string,
    provider: DebugConfigurationProvider,
    triggerKind: number = DebugConfigurationProviderTriggerKind.Initial
  ): Disposable {
    const providerId = this.nextProviderId('debugConfig');
    const owner = this.ownerProvider?.() ?? '__core__';
    const disposables: Array<{ dispose(): void }> = [];
    if (this.dispatchRegistrar) {
      for (const method of [
        'provideDebugConfigurations',
        'resolveDebugConfiguration',
        'resolveDebugConfigurationWithSubstitutedVariables',
      ]) {
        disposables.push(
          this.dispatchRegistrar(`${providerId}.${method}`, (...args: any[]) =>
            this.invokeConfigProvider(provider, method, args)
          )
        );
      }
    }
    this._configProviders.set(providerId, {
      debugType,
      provider,
      owner,
      triggerKind,
    });
    void this.bridge
      .send('registerDebugConfigurationProvider', {
        providerId,
        debugType,
        owner,
        triggerKind,
      })
      .catch((error: unknown) => {
        console.error('[Debug] Failed to register configuration provider:', error);
      });

    return new Disposable(() => {
      for (const disposable of disposables.splice(0)) {
        try {
          disposable.dispose();
        } catch {}
      }
      this._configProviders.delete(providerId);
      void this.bridge
        .send('unregisterDebugConfigurationProvider', { providerId, debugType, owner })
        .catch(() => {});
    });
  }

  registerDebugAdapterDescriptorFactory(
    debugType: string,
    factory: DebugAdapterDescriptorFactory
  ): Disposable {
    const providerId = this.nextProviderId('debugFactory');
    const owner = this.ownerProvider?.() ?? '__core__';
    const disposables: Array<{ dispose(): void }> = [];
    if (this.dispatchRegistrar) {
      disposables.push(
        this.dispatchRegistrar(
          `${providerId}.createDebugAdapterDescriptor`,
          (...args: any[]) => this.invokeDescriptorFactory(factory, args)
        )
      );
    }
    this._descriptorFactories.set(providerId, { debugType, factory, owner });
    void this.bridge
      .send('registerDebugAdapterDescriptorFactory', {
        providerId,
        debugType,
        owner,
      })
      .catch((error: unknown) => {
        console.error('[Debug] Failed to register descriptor factory:', error);
      });

    return new Disposable(() => {
      for (const disposable of disposables.splice(0)) {
        try {
          disposable.dispose();
        } catch {}
      }
      this._descriptorFactories.delete(providerId);
      void this.bridge
        .send('unregisterDebugAdapterDescriptorFactory', { providerId, debugType, owner })
        .catch(() => {});
    });
  }

  registerDebugVisualizationTreeProvider(provider: unknown): Disposable {
    void provider;
    return new Disposable(() => {});
  }

  registerDebugVisualizationProvider(provider: unknown): Disposable {
    void provider;
    return new Disposable(() => {});
  }

  registerDebugAdapterTrackerFactory(
    debugType: string,
    factory: DebugAdapterTrackerFactory
  ): Disposable {
    const providerId = this.nextProviderId('debugTracker');
    const owner = this.ownerProvider?.() ?? '__core__';
    const disposables: Array<{ dispose(): void }> = [];
    if (this.dispatchRegistrar) {
      disposables.push(
        this.dispatchRegistrar(`${providerId}.createDebugAdapterTracker`, async (...args: any[]) => {
          const sessionData = args[0] || {};
          const session = new DebugSessionImpl(
            this.bridge,
            sessionData.id ?? '',
            sessionData.type ?? '',
            sessionData.name ?? '',
            sessionData.workspaceFolder,
            sessionData.configuration ?? { type: '', name: '', request: 'launch' }
          );
          const tracker = await factory.createDebugAdapterTracker(session, args[1]);
          return tracker
            ? {
                onWillStartSession: typeof tracker.onWillStartSession === 'function',
                onWillReceiveMessage: typeof tracker.onWillReceiveMessage === 'function',
                onDidSendMessage: typeof tracker.onDidSendMessage === 'function',
                onWillStopSession: typeof tracker.onWillStopSession === 'function',
                onError: typeof tracker.onError === 'function',
                onExit: typeof tracker.onExit === 'function',
              }
            : null;
        })
      );
    }
    this._trackerFactories.set(providerId, { debugType, factory, owner });
    void this.bridge
      .send('registerDebugAdapterTrackerFactory', { providerId, debugType, owner })
      .catch(() => {});

    return new Disposable(() => {
      for (const disposable of disposables.splice(0)) {
        try {
          disposable.dispose();
        } catch {}
      }
      this._trackerFactories.delete(providerId);
      void this.bridge
        .send('unregisterDebugAdapterTrackerFactory', { providerId, debugType, owner })
        .catch(() => {});
    });
  }

  async startDebugging(
    folder: WorkspaceFolder | undefined,
    nameOrConfiguration: string | DebugConfiguration,
    parentSessionOrOptions?: DebugSession | { noDebug?: boolean }
  ): Promise<boolean> {
    try {
      const result = (await this.bridge.request('startDebugging', {
        folder: this.serializeFolder(folder),
        nameOrConfiguration,
        parentSessionOrOptions,
      })) as { success?: boolean; error?: string } | null;
      if (result?.error) console.error('[Debug] startDebugging failed:', result.error);
      return Boolean(result?.success);
    } catch (error) {
      console.error('[Debug] startDebugging request failed:', error);
      return false;
    }
  }

  async stopDebugging(session?: DebugSession): Promise<void> {
    try {
      await this.bridge.request('stopDebugging', {
        sessionId: session?.id ?? this._activeDebugSession?.id,
      });
    } catch (error) {
      console.error('[Debug] stopDebugging failed:', error);
    }
  }

  addBreakpoints(breakpoints: Breakpoint[]): void {
    this._breakpoints.push(...breakpoints);
    void this.bridge.send('addBreakpoints', { breakpoints }).catch(() => {});
    this._onDidChangeBreakpoints.fire({ added: breakpoints, removed: [], changed: [] });
  }

  removeBreakpoints(breakpoints: Breakpoint[]): void {
    this._breakpoints = this._breakpoints.filter((bp) => !breakpoints.includes(bp));
    void this.bridge.send('removeBreakpoints', { breakpoints }).catch(() => {});
    this._onDidChangeBreakpoints.fire({ added: [], removed: breakpoints, changed: [] });
  }

  asDebugSourceUri(
    source: { path: string },
    session?: DebugSession
  ): { scheme: string; path: string; query?: string } {
    return { scheme: 'debug', path: source.path };
  }
}

export enum DebugConfigurationProviderTriggerKind {
  Initial = 1,
  Dynamic = 2,
}

// ==================== Tasks API ====================

export enum ShellQuoting {
  Escape = 1,
  Strong = 2,
  Weak = 3,
}

export interface ShellQuotedString {
  value: string;
  quoting: ShellQuoting;
}

export class ProcessExecution {
  constructor(
    public process: string,
    public args: string[] = [],
    public options?: { cwd?: string; env?: { [key: string]: string } }
  ) {}
}

export class ShellExecution {
  commandLine?: string;
  command?: string | ShellQuotedString;
  args?: Array<string | ShellQuotedString>;
  options?: {
    cwd?: string;
    env?: { [key: string]: string };
    executable?: string;
    shellArgs?: string[];
  };

  constructor(
    commandLineOrCommand: string | ShellQuotedString,
    argsOrOptions?:
      | Array<string | ShellQuotedString>
      | {
          cwd?: string;
          env?: { [key: string]: string };
          executable?: string;
          shellArgs?: string[];
        },
    options?: {
      cwd?: string;
      env?: { [key: string]: string };
      executable?: string;
      shellArgs?: string[];
    }
  ) {
    if (Array.isArray(argsOrOptions)) {
      this.command = commandLineOrCommand;
      this.args = argsOrOptions;
      this.options = options;
    } else {
      this.commandLine =
        typeof commandLineOrCommand === 'string'
          ? commandLineOrCommand
          : commandLineOrCommand.value;
      this.options = argsOrOptions as any;
    }
  }
}

export interface CustomExecution {
  callback: (resolvedDefinition: TaskDefinition) => Promise<Pseudoterminal>;
}

export interface Pseudoterminal {
  onDidWrite: Event<string>;
  onDidClose?: Event<number | void>;
  open(initialDimensions?: { columns: number; rows: number }): void;
  close(): void;
  handleInput?(data: string): void;
}

export interface TaskDefinition {
  readonly type: string;
  [name: string]: unknown;
}

export enum TaskScope {
  Global = 1,
  Workspace = 2,
}

export class TaskGroup {
  static readonly Clean = new TaskGroup('clean', 'Clean');
  static readonly Build = new TaskGroup('build', 'Build');
  static readonly Rebuild = new TaskGroup('rebuild', 'Rebuild');
  static readonly Test = new TaskGroup('test', 'Test');

  readonly id: string;
  readonly label: string;
  isDefault?: boolean | { filePattern?: string };

  constructor(id: string, label: string) {
    this.id = id;
    this.label = label;
  }
}

export interface TaskPresentationOptions {
  reveal?: TaskRevealKind;
  echo?: boolean;
  focus?: boolean;
  panel?: TaskPanelKind;
  showReuseMessage?: boolean;
  clear?: boolean;
  group?: string;
}

export enum TaskRevealKind {
  Always = 1,
  Silent = 2,
  Never = 3,
}

export enum TaskPanelKind {
  Shared = 1,
  Dedicated = 2,
  New = 3,
}

export interface RunOptions {
  reevaluateOnRerun?: boolean;
}

export class Task {
  readonly definition!: TaskDefinition;
  readonly scope!: WorkspaceFolder | number | undefined;
  name!: string;
  detail?: string;
  execution?: ProcessExecution | ShellExecution | CustomExecution;
  isBackground!: boolean;
  source!: string;
  group?: TaskGroup;
  presentationOptions!: TaskPresentationOptions;
  problemMatchers!: string[];
  runOptions!: RunOptions;

  constructor(
    definition?: TaskDefinition,
    scope?: WorkspaceFolder | number,
    name?: string,
    source?: string,
    execution?: ProcessExecution | ShellExecution | CustomExecution,
    problemMatchers?: string | string[]
  ) {
    if (definition) (this as { definition: TaskDefinition }).definition = definition;
    if (scope !== undefined)
      (this as { scope: WorkspaceFolder | number | undefined }).scope = scope;
    if (name) this.name = name;
    if (source) this.source = source;
    if (execution) this.execution = execution;
    this.isBackground = false;
    this.presentationOptions = {};
    this.problemMatchers = Array.isArray(problemMatchers)
      ? problemMatchers
      : problemMatchers
        ? [problemMatchers]
        : [];
    this.runOptions = {};
  }
}

export interface TaskProvider<T extends Task = Task> {
  provideTasks(token?: CancellationToken): Promise<T[]>;
  resolveTask(task: T, token?: CancellationToken): Promise<T | undefined>;
}

export interface TaskExecution {
  readonly task: Task;
  readonly startTime?: number;
  readonly endTime?: number;
  readonly exitCode?: number;
  terminate?(): void;
}

export class TasksAPI {
  private _onDidStartTask = new EventEmitter<TaskExecution>();
  private _onDidEndTask = new EventEmitter<TaskExecution>();
  private _onDidStartTaskProcess = new EventEmitter<{ execution: TaskExecution; processId?: number }>();
  private _onDidEndTaskProcess = new EventEmitter<{
    execution: TaskExecution;
    exitCode?: number;
  }>();

  readonly onDidStartTask = this._onDidStartTask.event;
  readonly onDidEndTask = this._onDidEndTask.event;
  readonly onDidStartTaskProcess = this._onDidStartTaskProcess.event;
  readonly onDidEndTaskProcess = this._onDidEndTaskProcess.event;

  private providers = new Map<
    string,
    { type: string; provider: TaskProvider; owner: string; disposables: Array<{ dispose(): void }> }
  >();
  private executions: TaskExecution[] = [];
  private counter = 0;
  private dispatchRegistrar?: (
    command: string,
    handler: (...args: any[]) => any
  ) => { dispose(): void };
  private ownerProvider?: () => string;
  private terminalFactory?: (options: any) => any;
  private terminalCloseSubscribe?: (listener: (terminal: any) => void) => { dispose(): void };
  private terminalExecutions = new Map<any, TaskExecution>();

  constructor(private bridge: ExtensionHostBridge) {}

  setDispatchRegistrar(
    registrar: (command: string, handler: (...args: any[]) => any) => { dispose(): void }
  ): void {
    this.dispatchRegistrar = registrar;
  }

  setOwnerProvider(provider: () => string): void {
    this.ownerProvider = provider;
  }

  setTerminalBridge(
    factory: (options: any) => any,
    subscribeClose: (listener: (terminal: any) => void) => { dispose(): void }
  ): void {
    this.terminalFactory = factory;
    this.terminalCloseSubscribe = subscribeClose;
    subscribeClose((terminal) => {
      const execution = this.terminalExecutions.get(terminal);
      if (!execution) return;
      this.terminalExecutions.delete(terminal);
      if (execution.endTime === undefined) {
        (execution as any).endTime = Date.now();
        this._onDidEndTaskProcess.fire({ execution, exitCode: execution.exitCode });
        this._onDidEndTask.fire(execution);
      }
    });
  }

  private nextId(prefix: string): string {
    this.counter += 1;
    return `${prefix}_${Date.now().toString(36)}_${this.counter}`;
  }

  get taskExecutions(): readonly TaskExecution[] {
    return this.executions;
  }

  async fetchTasks(filter?: { type?: string }): Promise<Task[]> {
    const tokenSource = new CancellationTokenSource();
    const token = tokenSource.token;
    const tasks: Task[] = [];
    try {
      for (const entry of this.providers.values()) {
        if (filter?.type && entry.type !== filter.type) continue;
        try {
          const provided = await entry.provider.provideTasks(token);
          if (Array.isArray(provided)) tasks.push(...provided);
        } catch (error) {
          console.error(`[Tasks] Provider ${entry.type} failed:`, error);
        }
      }
    } finally {
      tokenSource.dispose();
    }
    return tasks;
  }

  private resolveCommandLine(execution: ShellExecution): string {
    if (typeof execution.commandLine === 'string') return execution.commandLine;
    const quote = (value: string | ShellQuotedString): string => {
      if (typeof value === 'string') return /\s/.test(value) ? `"${value}"` : value;
      if (value.quoting === ShellQuoting.Strong) return `'${value.value.replace(/'/g, "'\\''")}'`;
      if (value.quoting === ShellQuoting.Weak) return `"${value.value}"`;
      return /\s/.test(value.value) ? `"${value.value}"` : value.value;
    };
    const command = execution.command ? quote(execution.command) : '';
    const args = Array.isArray(execution.args) ? execution.args.map(quote).join(' ') : '';
    return [command, args].filter(Boolean).join(' ');
  }

  async executeTask(task: Task): Promise<TaskExecution> {
    const tokenSource = new CancellationTokenSource();
    try {
      let resolvedTask = task;
      if (!resolvedTask.execution) {
        const entry = this.providers.get(resolvedTask.definition?.type ?? '');
        if (entry) {
          try {
            const resolved = await entry.provider.resolveTask(resolvedTask, tokenSource.token);
            if (resolved) resolvedTask = resolved;
          } catch (error) {
            console.error('[Tasks] resolveTask failed:', error);
          }
        }
      }
      const executionRecord: TaskExecution = {
        task: resolvedTask,
        startTime: Date.now(),
        terminate: () => {
          const terminal = Array.from(this.terminalExecutions.entries()).find(
            ([, execution]) => execution === executionRecord
          )?.[0];
          if (terminal) {
            terminal.dispose?.();
            return;
          }
          if (executionRecord.endTime === undefined) {
            (executionRecord as any).endTime = Date.now();
            this._onDidEndTaskProcess.fire({ execution: executionRecord });
            this._onDidEndTask.fire(executionRecord);
          }
        },
      };
      this.executions.push(executionRecord);
      this._onDidStartTask.fire(executionRecord);

      const execution = resolvedTask.execution;
      if (!execution) {
        throw new Error(`Task '${resolvedTask.name}' has no execution`);
      }

      if ('callback' in execution && typeof execution.callback === 'function') {
        const pty = await execution.callback(resolvedTask.definition);
        if (!this.terminalFactory) throw new Error('Terminal support unavailable');
        const terminal = this.terminalFactory({ name: resolvedTask.name, pty });
        this.terminalExecutions.set(terminal, executionRecord);
        this._onDidStartTaskProcess.fire({ execution: executionRecord });
        return executionRecord;
      }

      if ('process' in execution) {
        if (!this.terminalFactory) throw new Error('Terminal support unavailable');
        const terminal = this.terminalFactory({
          name: resolvedTask.name,
          shellPath: execution.process,
          shellArgs: execution.args,
          cwd: execution.options?.cwd,
          env: execution.options?.env,
        });
        this.terminalExecutions.set(terminal, executionRecord);
        this._onDidStartTaskProcess.fire({ execution: executionRecord });
        return executionRecord;
      }

      if (!this.terminalFactory) throw new Error('Terminal support unavailable');
      const shellExecution = execution as ShellExecution;
      const commandLine = this.resolveCommandLine(shellExecution);
      const terminal = this.terminalFactory({
        name: resolvedTask.name,
        cwd: shellExecution.options?.cwd,
        env: shellExecution.options?.env,
        shellPath: shellExecution.options?.executable,
        shellArgs: shellExecution.options?.shellArgs,
      });
      this.terminalExecutions.set(terminal, executionRecord);
      this._onDidStartTaskProcess.fire({ execution: executionRecord });
      setTimeout(() => {
        try {
          terminal.sendText(commandLine, true);
        } catch (error) {
          console.error('[Tasks] Failed to send task command:', error);
        }
      }, 80);
      return executionRecord;
    } finally {
      tokenSource.dispose();
    }
  }

  registerTaskProvider(type: string, provider: TaskProvider): Disposable {
    const providerId = this.nextId('taskProvider');
    const owner = this.ownerProvider?.() ?? '__core__';
    const disposables: Array<{ dispose(): void }> = [];
    if (this.dispatchRegistrar) {
      disposables.push(
        this.dispatchRegistrar(`${providerId}.provideTasks`, async (...args: any[]) => {
          const tokenSource = new CancellationTokenSource();
          try {
            return (await provider.provideTasks(tokenSource.token)) ?? [];
          } finally {
            tokenSource.dispose();
          }
        })
      );
      disposables.push(
        this.dispatchRegistrar(`${providerId}.resolveTask`, async (...args: any[]) => {
          const tokenSource = new CancellationTokenSource();
          try {
            return (await provider.resolveTask(args[0], tokenSource.token)) ?? undefined;
          } finally {
            tokenSource.dispose();
          }
        })
      );
    }
    this.providers.set(providerId, { type, provider, owner, disposables });
    void this.bridge
      .send('registerTaskProvider', { providerId, type, owner })
      .catch((error: unknown) => console.warn('[Tasks] Failed to register provider:', error));

    return new Disposable(() => {
      for (const disposable of disposables.splice(0)) {
        try {
          disposable.dispose();
        } catch {}
      }
      this.providers.delete(providerId);
      void this.bridge
        .send('unregisterTaskProvider', { providerId, type, owner })
        .catch(() => {});
    });
  }
}
