/**
 * UI Components API
 *
 * StatusBar, TreeView, Webview, and other UI components
 */

import { ExtensionHostBridge } from '../bridge';
import { Disposable, Event, EventEmitter } from './events';
import { Uri } from './uri';
import { ThemeColor, ThemeIcon } from './common';

type Command = { title: string; command: string; arguments?: unknown[] };
type ThemeIconPath = Uri | { light: Uri; dark: Uri } | ThemeIcon;

// StatusBar
export enum StatusBarAlignment {
  Left = 1,
  Right = 2,
}

export class StatusBarItem {
  readonly alignment!: StatusBarAlignment;
  readonly priority?: number;
  get text(): string {
    return '';
  }
  set text(value: string) {}
  get tooltip(): string | { value: string } | undefined {
    return undefined;
  }
  set tooltip(value: string | { value: string } | undefined) {}
  get color(): string | undefined {
    return undefined;
  }
  set color(value: string | undefined) {}
  get command(): string | Command | undefined {
    return undefined;
  }
  set command(value: string | Command | undefined) {}
  backgroundColor?: ThemeColor;
  accessibilityInformation?: { label: string; role?: string };
  name?: string;
  show(): void {}
  hide(): void {}
  dispose(): void {}
}

class StatusBarItemImpl extends StatusBarItem {
  private _text = '';
  private _tooltip?: string | { value: string };
  private _color?: string;
  private _command?: string | Command;
  private _visible = false;
  readonly alignment: StatusBarAlignment;
  readonly priority?: number;

  constructor(
    private bridge: ExtensionHostBridge,
    private owner: string,
    alignment: StatusBarAlignment,
    priority?: number,
    private id?: string
  ) {
    super();
    this.alignment = alignment;
    this.priority = priority;
    this.id = id || `statusbar_${Date.now()}_${Math.random()}`;
  }

  get text(): string {
    return this._text;
  }

  set text(value: string) {
    this._text = value;
    this.update();
  }

  get tooltip(): string | { value: string } | undefined {
    return this._tooltip;
  }

  set tooltip(value: string | { value: string } | undefined) {
    this._tooltip = value;
    this.update();
  }

  get color(): string | undefined {
    return this._color;
  }

  set color(value: string | undefined) {
    this._color = value;
    this.update();
  }

  get command(): string | Command | undefined {
    return this._command;
  }

  set command(value: string | Command | undefined) {
    this._command = value;
    this.update();
  }

  show(): void {
    this._visible = true;
    this.update();
  }

  hide(): void {
    this._visible = false;
    this.bridge.send('hideStatusBarItem', { id: this.id, owner: this.owner, visible: false });
  }

  dispose(): void {
    this.bridge.send('disposeStatusBarItem', { id: this.id, owner: this.owner });
  }

  private update(): void {
    if (this._visible) {
      this.bridge.send('updateStatusBarItem', {
        id: this.id,
        owner: this.owner,
        alignment: this.alignment,
        priority: this.priority,
        text: this._text,
        tooltip: this.serializeTooltip(),
        color: this._color,
        command: this._command,
        visible: true,
      });
    }
  }

  private serializeTooltip(): string | undefined {
    if (typeof this._tooltip === 'string') {
      return this._tooltip;
    }

    if (this._tooltip && typeof this._tooltip === 'object') {
      return this._tooltip.value;
    }

    return undefined;
  }
}

// TreeView
export class TreeItem {
  constructor(
    public label?: string | { label: string },
    public collapsibleState?: TreeItemCollapsibleState
  ) {}

  id?: string;
  iconPath?: string | { light: string; dark: string } | ThemeIconPath;
  description?: string | boolean;
  resourceUri?: Uri;
  tooltip?: string | { value: string };
  command?: Command;
  contextValue?: string;
  accessibilityInformation?: { label: string; role?: string };
}

export enum TreeItemCollapsibleState {
  None = 0,
  Collapsed = 1,
  Expanded = 2,
}

export interface TreeDataProvider<T> {
  onDidChangeTreeData?: Event<T | undefined | null | void>;
  getTreeItem(element: T): TreeItem | Promise<TreeItem>;
  getChildren(element?: T): T[] | Promise<T[]>;
  getParent?(element: T): T | undefined | Promise<T | undefined>;
  resolveTreeItem?(item: TreeItem, element: T): TreeItem | Promise<TreeItem>;
}

export interface TreeView<T> extends Disposable {
  readonly onDidExpandElement: Event<{ element: T }>;
  readonly onDidCollapseElement: Event<{ element: T }>;
  readonly selection: T[];
  readonly onDidChangeSelection: Event<{ selection: T[] }>;
  readonly visible: boolean;
  readonly onDidChangeVisibility: Event<{ visible: boolean }>;
  readonly message?: string;
  readonly title?: string;
  readonly description?: string;
  reveal(
    element: T,
    options?: { select?: boolean; focus?: boolean; expand?: boolean | number }
  ): Promise<void>;
  dispose(): void;
}

class TreeViewImpl<T> implements TreeView<T> {
  private _onDidExpandElement = new EventEmitter<{ element: T }>();
  private _onDidCollapseElement = new EventEmitter<{ element: T }>();
  private _onDidChangeSelection = new EventEmitter<{ selection: T[] }>();
  private _onDidChangeVisibility = new EventEmitter<{ visible: boolean }>();
  private _selection: T[] = [];
  private _visible = true;

  readonly onDidExpandElement = this._onDidExpandElement.event;
  readonly onDidCollapseElement = this._onDidCollapseElement.event;
  readonly onDidChangeSelection = this._onDidChangeSelection.event;
  readonly onDidChangeVisibility = this._onDidChangeVisibility.event;

  message?: string;
  title?: string;
  description?: string;

  constructor(
    private bridge: ExtensionHostBridge,
    private viewId: string,
    private dataProvider: TreeDataProvider<T>,
    private owner: string
  ) {
    this.registerProvider();
  }

  get selection(): T[] {
    return this._selection;
  }

  get visible(): boolean {
    return this._visible;
  }

  private registerProvider(): void {
    this.bridge.send('registerTreeDataProvider', {
      viewId: this.viewId,
      owner: this.owner,
    });
  }

  async reveal(
    element: T,
    options?: { select?: boolean; focus?: boolean; expand?: boolean | number }
  ): Promise<void> {
    this.bridge.send('revealTreeItem', {
      viewId: this.viewId,
      element,
      options,
    });
  }

  dispose(): void {
    this._onDidExpandElement.dispose();
    this._onDidCollapseElement.dispose();
    this._onDidChangeSelection.dispose();
    this._onDidChangeVisibility.dispose();
    this.bridge.send('disposeTreeView', { viewId: this.viewId });
  }

  handleHostEvent(event: string, payload: Record<string, unknown>): void {
    switch (event) {
      case 'didExpand':
        this._onDidExpandElement.fire({ element: payload.element as T });
        break;
      case 'didCollapse':
        this._onDidCollapseElement.fire({ element: payload.element as T });
        break;
      case 'didChangeSelection':
        this._selection = Array.isArray(payload.selection) ? (payload.selection as T[]) : [];
        this._onDidChangeSelection.fire({ selection: this._selection });
        break;
      case 'didChangeVisibility':
        this._visible = !!payload.visible;
        this._onDidChangeVisibility.fire({ visible: this._visible });
        break;
      default:
        break;
    }
  }
}

// Webview
export interface Webview {
  html: string;
  options: WebviewOptions;
  readonly onDidReceiveMessage: Event<unknown>;
  postMessage(message: unknown): Promise<boolean>;
  asWebviewUri(localResource: Uri): Uri;
  readonly cspSource: string;
}

export interface WebviewOptions {
  enableScripts?: boolean;
  enableForms?: boolean;
  enableCommandUris?: boolean;
  localResourceRoots?: Uri[];
  portMapping?: Array<{ webviewPort: number; extensionHostPort: number }>;
}

export interface WebviewPanel extends Disposable {
  readonly webview: Webview;
  readonly viewType: string;
  title: string;
  iconPath?: string | { light: string; dark: string } | ThemeIconPath;
  readonly options: WebviewPanelOptions;
  readonly viewColumn?: number;
  readonly active: boolean;
  readonly visible: boolean;
  readonly onDidChangeViewState: Event<{ webviewPanel: WebviewPanel }>;
  readonly onDidDispose: Event<void>;
  reveal(viewColumn?: number, preserveFocus?: boolean): void;
  dispose(): void;
}

export interface WebviewPanelOptions {
  enableFindWidget?: boolean;
  retainContextWhenHidden?: boolean;
}

export interface WebviewView {
  readonly viewType: string;
  readonly webview: Webview;
  readonly onDidChangeVisibility: Event<boolean>;
  readonly onDidDispose: Event<void>;
  readonly visible: boolean;
  readonly title?: string;
  readonly description?: string;
  readonly badge?: unknown;
  show?(preserveFocus?: boolean): void;
}

export interface WebviewViewResolveContext {
  state: unknown;
}

export interface WebviewViewProvider {
  resolveWebviewView(
    webviewView: WebviewView,
    context: WebviewViewResolveContext,
    token?: unknown
  ): unknown;
}

export interface WebviewViewProviderOptions {
  readonly webviewOptions?: WebviewOptions;
}

const webviewViews = new Map<string, WebviewViewImpl>();
const webviewPanels = new Map<string, WebviewPanelImpl>();

function webviewResourceUrl(fsPath: string): Uri {
  const encoded = Buffer.from(fsPath, 'utf8').toString('base64url');
  const isWindows = process.platform === 'win32';
  return Uri.from({
    scheme: isWindows ? 'http' : 'mrcode-ext',
    authority: isWindows ? 'mrcode-ext.localhost' : 'localhost',
    path: `/file/${encoded}`,
  });
}

class WebviewImpl implements Webview {
  private _html = '';
  private _options: WebviewOptions;
  private _onDidReceiveMessage = new EventEmitter<unknown>();
  private _pendingSends = new Set<Promise<unknown>>();
  private _ready: Promise<unknown> = Promise.resolve();

  readonly onDidReceiveMessage = this._onDidReceiveMessage.event;
  readonly cspSource = 'mrcode-ext: http://mrcode-ext.localhost';

  constructor(
    private bridge: ExtensionHostBridge,
    private kind: 'view' | 'panel',
    private targetId: string,
    private owner: string,
    initialOptions: WebviewOptions = {}
  ) {
    this._options = initialOptions;
  }

  get html(): string {
    return this._html;
  }

  set html(value: string) {
    this._html = typeof value === 'string' ? value : String(value ?? '');
    this.send('updateHtml', { html: this._html });
  }

  get options(): WebviewOptions {
    return this._options;
  }

  set options(value: WebviewOptions) {
    this._options = value ?? {};
    this.send('updateOptions', { options: this._options });
  }

  async postMessage(message: unknown): Promise<boolean> {
    try {
      await this.send('postMessage', { message });
      return true;
    } catch {
      return false;
    }
  }

  asWebviewUri(localResource: Uri): Uri {
    return webviewResourceUrl(localResource.fsPath ?? localResource.path);
  }

  fireMessage(message: unknown): void {
    this._onDidReceiveMessage.fire(message);
  }

  setReady(ready: Promise<unknown>): void {
    this._ready = ready.catch(() => undefined);
  }

  dispose(): void {
    this._onDidReceiveMessage.dispose();
  }

  private send(action: string, payload: Record<string, unknown>): Promise<unknown> {
    const idKey = this.kind === 'view' ? 'viewId' : 'panelId';
    const type = this.kind === 'view' ? `webviewView:${action}` : `webviewPanel:${action}`;
    const pending = this._ready
      .then(() =>
        this.bridge.send(type, {
          ...payload,
          [idKey]: this.targetId,
          owner: this.owner,
        })
      )
      .catch((error) => {
        console.error(`[Webview] Failed to send ${type}:`, error);
      });
    this._pendingSends.add(pending);
    void pending.then(() => {
      this._pendingSends.delete(pending);
    });
    return pending;
  }

  async flushPending(): Promise<void> {
    while (this._pendingSends.size > 0) {
      await Promise.all(Array.from(this._pendingSends));
    }
  }
}

class WebviewPanelImpl implements WebviewPanel {
  private _webview: WebviewImpl;
  private _title: string;
  private _active = true;
  private _visible = true;
  private _disposed = false;
  private _onDidChangeViewState = new EventEmitter<{ webviewPanel: WebviewPanel }>();
  private _onDidDispose = new EventEmitter<void>();

  readonly onDidChangeViewState = this._onDidChangeViewState.event;
  readonly onDidDispose = this._onDidDispose.event;

  constructor(
    private bridge: ExtensionHostBridge,
    public readonly panelId: string,
    public readonly viewType: string,
    title: string,
    public readonly viewColumn: number | undefined,
    public readonly options: WebviewPanelOptions,
    webviewOptions: WebviewOptions,
    private owner: string
  ) {
    this._title = title;
    this._webview = new WebviewImpl(bridge, 'panel', panelId, owner, webviewOptions);
  }

  get webview(): Webview {
    return this._webview;
  }

  setReady(ready: Promise<unknown>): void {
    this._webview.setReady(ready);
  }

  get title(): string {
    return this._title;
  }

  set title(value: string) {
    this._title = String(value ?? '');
    void this.bridge
      .send('webviewPanel:updateTitle', {
        panelId: this.panelId,
        title: this._title,
        owner: this.owner,
      })
      .catch(() => {});
  }

  get active(): boolean {
    return this._active;
  }

  get visible(): boolean {
    return this._visible;
  }

  reveal(viewColumn?: number, preserveFocus?: boolean): void {
    void this.bridge
      .send('webviewPanel:reveal', {
        panelId: this.panelId,
        viewColumn,
        preserveFocus,
        owner: this.owner,
      })
      .catch(() => {});
  }

  dispose(): void {
    this.disposeInternal(true);
  }

  fireMessage(message: unknown): void {
    this._webview.fireMessage(message);
  }

  setVisibility(visible: boolean): void {
    this._visible = visible;
    this._active = visible;
    this._onDidChangeViewState.fire({ webviewPanel: this });
  }

  disposeFromHost(): void {
    this.disposeInternal(false);
  }

  private disposeInternal(notifyHost: boolean): void {
    if (this._disposed) return;
    this._disposed = true;
    this._onDidDispose.fire();
    this._onDidDispose.dispose();
    this._onDidChangeViewState.dispose();
    this._webview.dispose();
    webviewPanels.delete(this.panelId);
    if (notifyHost) {
      void this.bridge
        .send('webviewPanel:dispose', { panelId: this.panelId, owner: this.owner })
        .catch(() => {});
    }
  }
}

class WebviewViewImpl implements WebviewView {
  private _webview: WebviewImpl;
  private _visible = true;
  private _disposed = false;
  private _onDidChangeVisibility = new EventEmitter<boolean>();
  private _onDidDispose = new EventEmitter<void>();
  private _title?: string;
  private _description?: string;

  readonly onDidChangeVisibility = this._onDidChangeVisibility.event;
  readonly onDidDispose = this._onDidDispose.event;

  constructor(
    private bridge: ExtensionHostBridge,
    private owner: string,
    public readonly viewId: string,
    webviewOptions: WebviewOptions
  ) {
    this._webview = new WebviewImpl(bridge, 'view', viewId, owner, webviewOptions);
  }

  get viewType(): string {
    return this.viewId;
  }

  get webview(): Webview {
    return this._webview;
  }

  get visible(): boolean {
    return this._visible;
  }

  get title(): string | undefined {
    return this._title;
  }

  set title(value: string | undefined) {
    this._title = value;
  }

  get description(): string | undefined {
    return this._description;
  }

  set description(value: string | undefined) {
    this._description = value;
  }

  show(_preserveFocus?: boolean): void {}

  fireMessage(message: unknown): void {
    this._webview.fireMessage(message);
  }

  flushPending(): Promise<void> {
    return this._webview.flushPending();
  }

  setVisible(visible: boolean): void {
    if (this._visible === visible) return;
    this._visible = visible;
    this._onDidChangeVisibility.fire(visible);
  }

  disposeFromHost(): void {
    if (this._disposed) return;
    this._disposed = true;
    this._onDidDispose.fire();
    this._onDidDispose.dispose();
    this._onDidChangeVisibility.dispose();
    this._webview.dispose();
    webviewViews.delete(this.viewId);
  }
}

// UI API
type TreeProviderEntry<T = unknown> = {
  provider: TreeDataProvider<T>;
  owner: string;
  view: TreeViewImpl<T>;
};

export class UIAPI {
  private currentExtensionId = '__core__';
  private treeProviders = new Map<string, TreeProviderEntry>();
  private webviewViewProviders = new Map<
    string,
    { provider: WebviewViewProvider; owner: string; options: WebviewOptions }
  >();

  constructor(private bridge: ExtensionHostBridge) {
    this.bridge.on('webviewView:resolve', async (payload: Record<string, unknown>, respond?: (response: unknown) => void) => {
      const viewId = String(payload?.viewId ?? '');
      const entry = this.webviewViewProviders.get(viewId);
      if (!entry) {
        respond?.({
          success: false,
          error: `No webview view provider registered for view: ${viewId}`,
        });
        return;
      }
      try {
        let view = webviewViews.get(viewId);
        if (!view) {
          view = new WebviewViewImpl(this.bridge, entry.owner, viewId, entry.options);
          webviewViews.set(viewId, view);
        } else {
          view.setVisible(true);
        }
        await this.runWithExtension(entry.owner, async () => {
          await Promise.resolve(
            entry.provider.resolveWebviewView(
              view as WebviewView,
              { state: undefined },
              {
                isCancellationRequested: false,
                onCancellationRequested: () => ({ dispose: () => {} }),
              }
            )
          );
        });
        await (view as WebviewViewImpl).flushPending();
        respond?.({ success: true });
      } catch (error) {
        respond?.({
          success: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    });

    this.bridge.on('webviewView:message', (payload: Record<string, unknown>) => {
      const view = webviewViews.get(String(payload?.viewId ?? ''));
      view?.fireMessage(payload?.message);
    });

    this.bridge.on('webviewView:visibility', (payload: Record<string, unknown>) => {
      webviewViews.get(String(payload?.viewId ?? ''))?.setVisible(Boolean(payload?.visible));
    });

    this.bridge.on('webviewView:dispose', (payload: Record<string, unknown>) => {
      webviewViews.get(String(payload?.viewId ?? ''))?.disposeFromHost();
    });

    this.bridge.on('webviewPanel:message', (payload: Record<string, unknown>) => {
      webviewPanels.get(String(payload?.panelId ?? ''))?.fireMessage(payload?.message);
    });

    this.bridge.on('webviewPanel:dispose', (payload: Record<string, unknown>) => {
      webviewPanels.get(String(payload?.panelId ?? ''))?.disposeFromHost();
    });
    this.bridge.on(
      'treeView:getChildren',
      async (payload: Record<string, unknown>, respond: (response: unknown) => void) => {
        respond(await this.handleTreeGetChildren(payload));
      }
    );

    this.bridge.on(
      'treeView:getTreeItem',
      async (payload: Record<string, unknown>, respond: (response: unknown) => void) => {
        respond(await this.handleTreeGetItem(payload));
      }
    );

    this.bridge.on(
      'treeView:event',
      async (payload: Record<string, unknown>, respond: (response: unknown) => void) => {
        respond(await this.handleTreeEvent(payload));
      }
    );
  }

  async runWithExtension<T>(extensionId: string, callback: () => Promise<T>): Promise<T> {
    const previous = this.currentExtensionId;
    this.currentExtensionId = extensionId || '__core__';
    try {
      return await callback();
    } finally {
      this.currentExtensionId = previous;
    }
  }

  private currentOwner(): string {
    return this.currentExtensionId || '__core__';
  }

  private async handleTreeGetChildren(payload: Record<string, unknown>) {
    const entry = this.treeProviders.get(payload.viewId as string);
    if (!entry) {
      return { success: false, error: `Tree view ${payload.viewId} not registered` };
    }

    try {
      const children = await this.runWithExtension(entry.owner, async () =>
        entry.provider.getChildren(payload.element)
      );
      return { success: true, children: children ?? [] };
    } catch (error: unknown) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  private async handleTreeGetItem(payload: Record<string, unknown>) {
    const entry = this.treeProviders.get(payload.viewId as string);
    if (!entry) {
      return { success: false, error: `Tree view ${payload.viewId} not registered` };
    }

    try {
      const item = await this.runWithExtension(entry.owner, async () =>
        entry.provider.getTreeItem(payload.element)
      );
      return { success: true, item };
    } catch (error: unknown) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  private async handleTreeEvent(payload: Record<string, unknown>) {
    const entry = this.treeProviders.get(payload.viewId as string);
    if (!entry) {
      return { success: false, error: `Tree view ${payload.viewId} not registered` };
    }

    try {
      await this.runWithExtension(entry.owner, async () => {
        entry.view.handleHostEvent(payload.event as string, payload);
      });
      return { success: true };
    } catch (error: unknown) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  createStatusBarItem(alignment?: StatusBarAlignment, priority?: number): StatusBarItem;
  createStatusBarItem(id: string, alignment?: StatusBarAlignment, priority?: number): StatusBarItem;
  createStatusBarItem(
    alignmentOrId?: StatusBarAlignment | string,
    alignmentOrPriority?: StatusBarAlignment | number,
    priority?: number
  ): StatusBarItem {
    const owner = this.currentOwner();

    if (typeof alignmentOrId === 'string') {
      return new StatusBarItemImpl(
        this.bridge,
        owner,
        (alignmentOrPriority as StatusBarAlignment) || StatusBarAlignment.Left,
        priority,
        alignmentOrId
      );
    }
    return new StatusBarItemImpl(
      this.bridge,
      owner,
      alignmentOrId || StatusBarAlignment.Left,
      alignmentOrPriority as number
    );
  }

  createTreeView<T>(
    viewId: string,
    options: { treeDataProvider: TreeDataProvider<T> }
  ): TreeView<T> {
    const owner = this.currentOwner();
    const treeView = new TreeViewImpl<T>(this.bridge, viewId, options.treeDataProvider, owner);
    this.treeProviders.set(viewId, {
      provider: options.treeDataProvider,
      owner,
      view: treeView,
    } as TreeProviderEntry);

    const originalDispose = treeView.dispose.bind(treeView);
    treeView.dispose = () => {
      this.treeProviders.delete(viewId);
      originalDispose();
    };

    return treeView;
  }

  registerTreeDataProvider<T>(
    viewId: string,
    treeDataProvider: TreeDataProvider<T>
  ): Disposable {
    const treeView = this.createTreeView(viewId, { treeDataProvider });
    return {
      dispose: () => {
        treeView.dispose();
      },
    };
  }

  registerWebviewViewProvider(
    viewId: string,
    provider: WebviewViewProvider,
    options?: WebviewViewProviderOptions
  ): Disposable {
    const owner = this.currentOwner();
    const webviewOptions = options?.webviewOptions ?? {};
    this.webviewViewProviders.set(viewId, { provider, owner, options: webviewOptions });
    void this.bridge
      .send('registerWebviewViewProvider', { viewId, owner, options: webviewOptions })
      .catch(() => {});
    return {
      dispose: () => {
        this.webviewViewProviders.delete(viewId);
        webviewViews.get(viewId)?.disposeFromHost();
        void this.bridge.send('unregisterWebviewViewProvider', { viewId, owner }).catch(() => {});
      },
    };
  }

  createWebviewPanel(
    viewType: string,
    title: string,
    showOptions: number | { viewColumn: number; preserveFocus?: boolean },
    options?: WebviewPanelOptions & { enableScripts?: boolean; localResourceRoots?: Uri[] }
  ): WebviewPanel {
    const panelId = `webview_panel_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const viewColumn = typeof showOptions === 'number' ? showOptions : showOptions.viewColumn;
    const owner = this.currentOwner();
    const webviewOptions: WebviewOptions = {
      enableScripts: options?.enableScripts,
      localResourceRoots: options?.localResourceRoots,
    };
    const panel = new WebviewPanelImpl(
      this.bridge,
      panelId,
      viewType,
      title,
      viewColumn,
      options || {},
      webviewOptions,
      owner
    );
    webviewPanels.set(panelId, panel);

    const createRequest = this.bridge.send('webviewPanel:create', {
      panelId,
      viewType,
      title,
      viewColumn,
      options: options || {},
      webviewOptions,
      owner,
    });
    panel.setReady(createRequest);
    void createRequest.catch(() => {});

    return panel;
  }

  registerWebviewPanelSerializer(viewType: string, serializer: any): Disposable {
    this.bridge.send('registerWebviewSerializer', { viewType });
    return {
      dispose: () => {
        this.bridge.send('unregisterWebviewSerializer', { viewType });
      },
    };
  }
}
