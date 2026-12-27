/**
 * Notebook API
 *
 * Support for interactive notebooks (Jupyter, etc.)
 */

import { ExtensionHostBridge } from '../bridge';
import { Event, EventEmitter, Disposable } from './events';
import { Uri } from './uri';
import { CancellationToken } from './common';
import { TextDocument } from './textDocument';

export enum NotebookCellKind {
  Markup = 1,
  Code = 2,
}

export enum NotebookCellExecutionState {
  Idle = 1,
  Pending = 2,
  Executing = 3,
}

export class NotebookCellData {
  constructor(
    public kind: NotebookCellKind,
    public value: string,
    public languageId: string
  ) {}

  outputs?: NotebookCellOutput[];
  metadata?: Record<string, unknown>;
  executionSummary?: NotebookCellExecutionSummary;
}

export interface NotebookCellExecutionSummary {
  executionOrder?: number;
  success?: boolean;
  timing?: { startTime: number; endTime: number };
}

export class NotebookCellOutput {
  constructor(
    public items: NotebookCellOutputItem[],
    public metadata?: Record<string, unknown>
  ) {}
}

export class NotebookCellOutputItem {
  constructor(
    public data: Uint8Array,
    public mime: string
  ) {}

  static text(value: string, mime?: string): NotebookCellOutputItem {
    const encoder = new TextEncoder();
    return new NotebookCellOutputItem(encoder.encode(value), mime || 'text/plain');
  }

  static json(value: unknown, mime?: string): NotebookCellOutputItem {
    const encoder = new TextEncoder();
    return new NotebookCellOutputItem(
      encoder.encode(JSON.stringify(value)),
      mime || 'application/json'
    );
  }

  static error(value: Error): NotebookCellOutputItem {
    const encoder = new TextEncoder();
    return new NotebookCellOutputItem(
      encoder.encode(value.stack || value.message),
      'application/vnd.code.notebook.error'
    );
  }

  static stdout(value: string): NotebookCellOutputItem {
    const encoder = new TextEncoder();
    return new NotebookCellOutputItem(
      encoder.encode(value),
      'application/vnd.code.notebook.stdout'
    );
  }

  static stderr(value: string): NotebookCellOutputItem {
    const encoder = new TextEncoder();
    return new NotebookCellOutputItem(
      encoder.encode(value),
      'application/vnd.code.notebook.stderr'
    );
  }
}

export class NotebookCell {
  readonly index: number;
  readonly kind: NotebookCellKind;
  readonly document: TextDocument;
  readonly metadata: Record<string, unknown>;
  readonly outputs: readonly NotebookCellOutput[];
  readonly executionSummary: NotebookCellExecutionSummary | undefined;

  constructor(
    index: number,
    kind: NotebookCellKind,
    document: TextDocument,
    metadata: Record<string, unknown> = {},
    outputs: NotebookCellOutput[] = [],
    executionSummary?: NotebookCellExecutionSummary
  ) {
    this.index = index;
    this.kind = kind;
    this.document = document;
    this.metadata = metadata;
    this.outputs = outputs;
    this.executionSummary = executionSummary;
  }
}

export interface NotebookCellRange {
  start: number;
  end: number;
}

export class NotebookDocument {
  readonly uri: Uri;
  readonly notebookType: string;
  version: number;
  isDirty: boolean;
  readonly isUntitled: boolean;
  readonly isClosed: boolean;
  readonly metadata: Record<string, unknown>;
  private readonly cells: NotebookCell[];

  constructor(
    uri: Uri,
    notebookType: string,
    cells: NotebookCell[],
    metadata: Record<string, unknown> = {},
    isUntitled = uri.scheme !== 'file'
  ) {
    this.uri = uri;
    this.notebookType = notebookType;
    this.cells = cells;
    this.metadata = metadata;
    this.version = 1;
    this.isDirty = false;
    this.isUntitled = isUntitled;
    this.isClosed = false;
  }

  get cellCount(): number {
    return this.cells.length;
  }

  cellAt(index: number): NotebookCell {
    const cell = this.cells[index];
    if (!cell) throw new Error(`Notebook cell index out of range: ${index}`);
    return cell;
  }

  getCells(range?: NotebookCellRange): NotebookCell[] {
    if (!range) return [...this.cells];
    const start = Math.max(0, range.start);
    const end = Math.min(this.cells.length, Math.max(start, range.end));
    return this.cells.slice(start, end);
  }

  save(): Promise<boolean> {
    return Promise.resolve(false);
  }
}

export function createNotebookDocument(
  bridge: ExtensionHostBridge,
  uri: Uri,
  notebookType: string,
  data: NotebookData | undefined,
  isUntitled = uri.scheme !== 'file'
): NotebookDocument {
  const rawCells = Array.isArray(data?.cells) ? data.cells : [];
  const cells = rawCells.map((cellData, index) => {
    const cellUri = Uri.from({
      scheme: 'vscode-notebook-cell',
      path: `${uri.path || '/'}/cell-${index}`,
      fragment: uri.scheme === 'file' ? undefined : uri.toString(),
    });
    const document = new TextDocument(
      bridge,
      cellUri,
      cellUri.path,
      cellData.languageId || 'plaintext',
      1,
      cellData.value ?? '',
      false,
      false
    );
    return new NotebookCell(
      index,
      cellData.kind,
      document,
      cellData.metadata || {},
      Array.isArray(cellData.outputs) ? [...cellData.outputs] : [],
      cellData.executionSummary
    );
  });
  return new NotebookDocument(uri, notebookType, cells, data?.metadata || {}, isUntitled);
}

export interface NotebookData {
  cells: NotebookCellData[];
  metadata?: Record<string, unknown>;
}

export interface NotebookDocumentContentProvider {
  onDidChangeNotebookContentOptions?: Event<unknown>;
  readonly options?: Record<string, unknown>;
  openNotebook(uri: Uri, openContext: unknown): Promise<NotebookData>;
  saveNotebook?(document: NotebookDocument, token: CancellationToken): Promise<void>;
  saveNotebookAs?(
    targetResource: Uri,
    document: NotebookDocument,
    token: CancellationToken
  ): Promise<void>;
  backupNotebook?(
    document: NotebookDocument,
    context: unknown,
    token: CancellationToken
  ): Promise<unknown>;
}

export enum NotebookControllerAffinity {
  Default = 1,
  Preferred = 2,
}

export interface NotebookController {
  readonly id: string;
  readonly notebookType: string;
  readonly supportedLanguages?: string[];
  label: string;
  description?: string;
  detail?: string;
  supportsExecutionOrder?: boolean;
  readonly onDidChangeSelectedNotebooks: Event<{ notebook: NotebookDocument; selected: boolean }>;
  createNotebookCellExecution(cell: NotebookCell): NotebookCellExecution;
  dispose(): void;
  updateNotebookAffinity(notebook: NotebookDocument, affinity: NotebookControllerAffinity): void;
}

export interface NotebookCellExecution {
  readonly cell: NotebookCell;
  readonly token: CancellationToken;
  executionOrder: number | undefined;
  start(startTime?: number): void;
  end(success: boolean | undefined, endTime?: number): void;
  clearOutput(cell?: NotebookCell): Promise<void>;
  replaceOutput(
    output: NotebookCellOutput | readonly NotebookCellOutput[],
    cell?: NotebookCell
  ): Promise<void>;
  appendOutput(
    output: NotebookCellOutput | readonly NotebookCellOutput[],
    cell?: NotebookCell
  ): Promise<void>;
  replaceOutputItems(
    items: NotebookCellOutputItem | readonly NotebookCellOutputItem[],
    output: NotebookCellOutput
  ): Promise<void>;
  appendOutputItems(
    items: NotebookCellOutputItem | readonly NotebookCellOutputItem[],
    output: NotebookCellOutput
  ): Promise<void>;
}

class NotebookCellExecutionImpl implements NotebookCellExecution {
  private _executionOrder?: number;

  constructor(
    private bridge: ExtensionHostBridge,
    public readonly cell: NotebookCell,
    public readonly token: CancellationToken
  ) {}

  get executionOrder(): number | undefined {
    return this._executionOrder;
  }

  set executionOrder(value: number | undefined) {
    this._executionOrder = value;
  }

  start(startTime?: number): void {
    void this.bridge
      .send('notebookCellExecutionStart', {
        cell: this.cell?.document?.uri?.toString(),
        startTime,
      })
      .catch(() => {});
  }

  end(success: boolean | undefined, endTime?: number): void {
    void this.bridge
      .send('notebookCellExecutionEnd', {
        cell: this.cell?.document?.uri?.toString(),
        success,
        endTime,
      })
      .catch(() => {});
  }

  async clearOutput(cell?: NotebookCell): Promise<void> {
    const target = cell || this.cell;
    if (target) {
      (target as unknown as { outputs: NotebookCellOutput[] }).outputs = [];
    }
    await this.bridge
      .request('notebookCellClearOutput', { cell: target?.document?.uri?.toString() })
      .catch(() => {});
  }

  async replaceOutput(
    output: NotebookCellOutput | readonly NotebookCellOutput[],
    cell?: NotebookCell
  ): Promise<void> {
    const target = cell || this.cell;
    if (target) {
      (target as unknown as { outputs: NotebookCellOutput[] }).outputs = Array.isArray(output)
        ? [...(output as NotebookCellOutput[])]
        : [output as NotebookCellOutput];
    }
    await this.bridge
      .request('notebookCellReplaceOutput', {
        cell: target?.document?.uri?.toString(),
        output,
      })
      .catch(() => {});
  }

  async appendOutput(
    output: NotebookCellOutput | readonly NotebookCellOutput[],
    cell?: NotebookCell
  ): Promise<void> {
    const target = cell || this.cell;
    if (target) {
      const existing = target.outputs as NotebookCellOutput[];
      const appended = Array.isArray(output)
        ? (output as NotebookCellOutput[])
        : [output as NotebookCellOutput];
      (target as unknown as { outputs: NotebookCellOutput[] }).outputs = [...existing, ...appended];
    }
    await this.bridge
      .request('notebookCellAppendOutput', {
        cell: target?.document?.uri?.toString(),
        output,
      })
      .catch(() => {});
  }

  async replaceOutputItems(
    items: NotebookCellOutputItem | readonly NotebookCellOutputItem[],
    output: NotebookCellOutput
  ): Promise<void> {
    if (output) {
      output.items = Array.isArray(items)
        ? [...(items as NotebookCellOutputItem[])]
        : [items as NotebookCellOutputItem];
    }
    await this.bridge
      .request('notebookCellReplaceOutputItems', { output, items })
      .catch(() => {});
  }

  async appendOutputItems(
    items: NotebookCellOutputItem | readonly NotebookCellOutputItem[],
    output: NotebookCellOutput
  ): Promise<void> {
    if (output) {
      const appended = Array.isArray(items)
        ? (items as NotebookCellOutputItem[])
        : [items as NotebookCellOutputItem];
      output.items = [...output.items, ...appended];
    }
    await this.bridge
      .request('notebookCellAppendOutputItems', { output, items })
      .catch(() => {});
  }
}

class NotebookControllerImpl implements NotebookController {
  private _label: string;
  private _description?: string;
  private _detail?: string;
  private _supportsExecutionOrder?: boolean;
  private _onDidChangeSelectedNotebooks = new EventEmitter<{
    notebook: NotebookDocument;
    selected: boolean;
  }>();

  readonly onDidChangeSelectedNotebooks = this._onDidChangeSelectedNotebooks.event;

  constructor(
    private bridge: ExtensionHostBridge,
    public readonly id: string,
    public readonly notebookType: string,
    label: string,
    public readonly supportedLanguages?: string[]
  ) {
    this._label = label;
  }

  get label(): string {
    return this._label;
  }

  set label(value: string) {
    this._label = value;
  }

  get description(): string | undefined {
    return this._description;
  }

  set description(value: string | undefined) {
    this._description = value;
  }

  get detail(): string | undefined {
    return this._detail;
  }

  set detail(value: string | undefined) {
    this._detail = value;
  }

  get supportsExecutionOrder(): boolean | undefined {
    return this._supportsExecutionOrder;
  }

  set supportsExecutionOrder(value: boolean | undefined) {
    this._supportsExecutionOrder = value;
  }

  createNotebookCellExecution(cell: NotebookCell): NotebookCellExecution {
    return new NotebookCellExecutionImpl(this.bridge, cell, {
      isCancellationRequested: false,
      onCancellationRequested: () => ({ dispose: () => {} }),
    });
  }

  updateNotebookAffinity(notebook: NotebookDocument, affinity: NotebookControllerAffinity): void {
    void this.bridge
      .send('updateNotebookAffinity', {
        controllerId: this.id,
        notebook: notebook?.uri?.toString(),
        affinity,
      })
      .catch(() => {});
  }

  dispose(): void {
    this._onDidChangeSelectedNotebooks.dispose();
    void this.bridge.send('disposeNotebookController', { id: this.id }).catch(() => {});
  }
}

export class NotebooksAPI {
  private _onDidOpenNotebookDocument = new EventEmitter<NotebookDocument>();
  private _onDidCloseNotebookDocument = new EventEmitter<NotebookDocument>();
  private _onDidSaveNotebookDocument = new EventEmitter<NotebookDocument>();
  private _onDidChangeNotebookDocument = new EventEmitter<{
    notebook: NotebookDocument;
    contentChanges: unknown[];
    metadata?: unknown;
  }>();
  private openedDocuments: NotebookDocument[] = [];
  private contentProviders = new Map<string, NotebookDocumentContentProvider>();
  private controllers = new Map<string, NotebookControllerImpl>();

  readonly onDidOpenNotebookDocument = this._onDidOpenNotebookDocument.event;
  readonly onDidCloseNotebookDocument = this._onDidCloseNotebookDocument.event;
  readonly onDidSaveNotebookDocument = this._onDidSaveNotebookDocument.event;
  readonly onDidChangeNotebookDocument = this._onDidChangeNotebookDocument.event;

  get notebookDocuments(): readonly NotebookDocument[] {
    return this.openedDocuments;
  }

  constructor(private bridge: ExtensionHostBridge) {
    this.setupListeners();
  }

  private setupListeners(): void {
    this.bridge.on('notebookOpened', (data: { document?: NotebookDocument; uri?: string; data?: NotebookData; notebookType?: string }) => {
      if (data?.document instanceof NotebookDocument) {
        if (!this.openedDocuments.includes(data.document)) {
          this.openedDocuments = [...this.openedDocuments, data.document];
        }
        this._onDidOpenNotebookDocument.fire(data.document);
        return;
      }
      if (data?.uri) {
        const uri = Uri.parse(String(data.uri));
        const document = createNotebookDocument(
          this.bridge,
          uri,
          data.notebookType || 'notebook',
          data.data
        );
        this.openedDocuments = [...this.openedDocuments, document];
        this._onDidOpenNotebookDocument.fire(document);
      }
    });

    this.bridge.on('notebookClosed', (data: { document?: NotebookDocument; uri?: string }) => {
      const document =
        data?.document instanceof NotebookDocument
          ? data.document
          : this.openedDocuments.find((doc) => doc.uri.toString() === data?.uri);
      if (!document) return;
      this.openedDocuments = this.openedDocuments.filter((doc) => doc !== document);
      this._onDidCloseNotebookDocument.fire(document);
    });

    this.bridge.on('notebookSaved', (data: { document?: NotebookDocument; uri?: string }) => {
      const document =
        data?.document instanceof NotebookDocument
          ? data.document
          : this.openedDocuments.find((doc) => doc.uri.toString() === data?.uri);
      if (document) this._onDidSaveNotebookDocument.fire(document);
    });

    this.bridge.on(
      'notebookChanged',
      (data: { document?: NotebookDocument; uri?: string; contentChanges?: unknown[]; metadata?: unknown }) => {
        const document =
          data?.document instanceof NotebookDocument
            ? data.document
            : this.openedDocuments.find((doc) => doc.uri.toString() === data?.uri);
        if (!document) return;
        document.version += 1;
        document.isDirty = true;
        this._onDidChangeNotebookDocument.fire({
          notebook: document,
          contentChanges: Array.isArray(data.contentChanges) ? data.contentChanges : [],
          metadata: data.metadata,
        });
      }
    );
  }

  async openNotebookDocument(
    uriOrType: Uri | string,
    content?: NotebookData
  ): Promise<NotebookDocument> {
    const uri = uriOrType instanceof Uri ? uriOrType : (() => {
      try {
        return Uri.parse(uriOrType);
      } catch {
        return Uri.file(uriOrType);
      }
    })();
    const existing = this.openedDocuments.find((doc) => doc.uri.toString() === uri.toString());
    if (existing) return existing;
    const inferredType =
      uri.path.endsWith('.ipynb') ? 'jupyter-notebook' : uri.path.endsWith('.dib') ? 'interactive' : 'notebook';
    const notebookType =
      typeof uriOrType === 'string' && !/^[A-Za-z][A-Za-z0-9+.-]*:/.test(uriOrType) && !uriOrType.includes('/')
        ? uriOrType
        : inferredType;
    let data = content;
    if (!data) {
      const provider =
        this.contentProviders.get(notebookType) ||
        this.contentProviders.get(uri.scheme) ||
        [...this.contentProviders.values()][0];
      if (provider) {
        data = await provider.openNotebook(uri, {});
      }
    }
    const document = createNotebookDocument(this.bridge, uri, notebookType, data);
    this.openedDocuments = [...this.openedDocuments, document];
    this._onDidOpenNotebookDocument.fire(document);
    return document;
  }

  closeNotebookDocument(document: NotebookDocument): void {
    if (!this.openedDocuments.includes(document)) return;
    this.openedDocuments = this.openedDocuments.filter((doc) => doc !== document);
    (document as { isClosed: boolean }).isClosed = true;
    this._onDidCloseNotebookDocument.fire(document);
  }

  registerNotebookContentProvider(
    notebookType: string,
    provider: NotebookDocumentContentProvider,
    options?: Record<string, unknown>
  ): Disposable {
    this.contentProviders.set(notebookType, provider);
    void this.bridge
      .send('registerNotebookContentProvider', { notebookType, options })
      .catch(() => {});

    return new Disposable(() => {
      if (this.contentProviders.get(notebookType) === provider) {
        this.contentProviders.delete(notebookType);
      }
      void this.bridge
        .send('unregisterNotebookContentProvider', { notebookType })
        .catch(() => {});
    });
  }

  createNotebookController(
    id: string,
    notebookType: string,
    label: string,
    handler?: (
      cells: NotebookCell[],
      notebook: NotebookDocument,
      controller: NotebookController
    ) => void | Promise<void>,
    supportedLanguages?: string[]
  ): NotebookController {
    const controller = new NotebookControllerImpl(
      this.bridge,
      id,
      notebookType,
      label,
      supportedLanguages
    );
    this.controllers.set(id, controller);
    void this.bridge
      .send('createNotebookController', {
        id,
        notebookType,
        label,
      })
      .catch(() => {});
    if (handler) {
      (controller as any).executeHandler = handler;
    }
    return controller;
  }
}
