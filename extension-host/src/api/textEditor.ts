import { ExtensionHostBridge } from '../bridge';
import {
  TextDocument,
  Position,
  Range,
  TextDocumentContentChangeEvent,
} from './textDocument';
import { Uri } from './uri';

function normalizeRange(location: Position | Range | Selection): Range {
  if (location instanceof Range) {
    return new Range(location.start, location.end);
  }
  if (location && typeof location === 'object' && 'start' in location && 'end' in location) {
    const candidate = location as unknown as Range;
    return new Range(candidate.start, candidate.end);
  }
  const position = location as Position;
  return new Range(position, position);
}

function editUriKey(uri: Uri): string {
  return uri.toString();
}

export class Selection extends Range {
  public readonly anchor: Position;
  public readonly active: Position;

  constructor(anchor: Position, active: Position);
  constructor(anchorLine: number, anchorCharacter: number, activeLine: number, activeCharacter: number);
  constructor(
    anchorOrAnchorLine: Position | number,
    activeOrAnchorCharacter: Position | number,
    activeLine?: number,
    activeCharacter?: number
  ) {
    let anchor: Position;
    let active: Position;
    if (anchorOrAnchorLine instanceof Position && activeOrAnchorCharacter instanceof Position) {
      anchor = anchorOrAnchorLine;
      active = activeOrAnchorCharacter;
    } else if (typeof anchorOrAnchorLine === 'number' && typeof activeOrAnchorCharacter === 'number') {
      anchor = new Position(anchorOrAnchorLine, activeOrAnchorCharacter);
      active = new Position(activeLine ?? 0, activeCharacter ?? 0);
    } else {
      throw new Error('Invalid Selection constructor arguments');
    }
    const start = anchor.isBefore(active) ? anchor : active;
    const end = anchor.isAfter(active) ? anchor : active;
    super(start, end);
    this.anchor = anchor;
    this.active = active;
  }

  get isReversed(): boolean {
    return this.anchor.isAfter(this.active);
  }
}

export interface TextEditorOptions {
  tabSize?: number;
  insertSpaces?: boolean;
  cursorStyle?: number;
  lineNumbers?: number;
}

export class TextEdit {
  constructor(
    public range: Range,
    public newText: string
  ) {}

  static replace(range: Range, newText: string): TextEdit {
    return new TextEdit(range, newText);
  }

  static insert(position: Position, newText: string): TextEdit {
    return new TextEdit(new Range(position, position), newText);
  }

  static delete(range: Range): TextEdit {
    return new TextEdit(range, '');
  }

  static setEndOfLine(eol: number): TextEdit {
    const edit = new TextEdit(new Range(new Position(0, 0), new Position(0, 0)), '');
    (edit as TextEdit & { _eol?: number })._eol = eol;
    return edit;
  }
}

export interface FileOperationOptions {
  overwrite?: boolean;
  ignoreIfExists?: boolean;
  ignoreIfNotExists?: boolean;
  recursive?: boolean;
}

interface FileOperationEntry {
  type: 'create' | 'delete' | 'rename';
  options?: FileOperationOptions;
  newUri?: Uri;
}

export class WorkspaceEdit {
  private _edits = new Map<string, { uri: Uri; edits: TextEdit[] }>();
  private _fileOperations = new Map<string, FileOperationEntry>();

  get size(): number {
    return this._edits.size;
  }

  entries(): [Uri, TextEdit[]][] {
    return Array.from(this._edits.values()).map((entry) => [
      entry.uri,
      entry.edits,
    ]);
  }

  set(uri: Uri, edits: TextEdit[]): void {
    this._edits.set(editUriKey(uri), {
      uri,
      edits: Array.isArray(edits) ? [...edits] : [],
    });
  }

  get(uri: Uri): TextEdit[] | undefined {
    return this._edits.get(editUriKey(uri))?.edits;
  }

  has(uri: Uri): boolean {
    return this._edits.has(editUriKey(uri));
  }

  delete(uri: Uri, range: Range): void {
    this.replace(uri, range, '');
  }

  replace(uri: Uri, range: Range, newText: string): void {
    const key = editUriKey(uri);
    const existing = this._edits.get(key);
    if (existing) {
      existing.edits.push(new TextEdit(range, newText));
    } else {
      this._edits.set(key, { uri, edits: [new TextEdit(range, newText)] });
    }
  }

  insert(uri: Uri, position: Position, newText: string): void {
    this.replace(uri, new Range(position, position), newText);
  }

  deleteEdit(uri: Uri, range: Range): void {
    this.replace(uri, range, '');
  }

  createFile(uri: Uri, options?: FileOperationOptions): void {
    this._fileOperations.set(editUriKey(uri), { type: 'create', options });
  }

  deleteFile(uri: Uri, options?: FileOperationOptions): void {
    this._fileOperations.set(editUriKey(uri), { type: 'delete', options });
  }

  renameFile(oldUri: Uri, newUri: Uri, options?: FileOperationOptions): void {
    this._fileOperations.set(editUriKey(oldUri), {
      type: 'rename',
      options,
      newUri,
    });
  }

  getFileOperations(): Array<[Uri, FileOperationEntry]> {
    const entries: Array<[Uri, FileOperationEntry]> = [];
    for (const [key, operation] of this._fileOperations.entries()) {
      const uri = Uri.isUri(key) ? (key as unknown as Uri) : Uri.parse(key);
      entries.push([uri, operation]);
    }
    return entries;
  }

  getFileOperationEntries(): Array<{ uri: Uri; type: FileOperationEntry['type']; options?: FileOperationOptions; newUri?: Uri }> {
    const result: Array<{ uri: Uri; type: FileOperationEntry['type']; options?: FileOperationOptions; newUri?: Uri }> = [];
    for (const entry of this._edits.values()) {
      void entry;
    }
    for (const [uri, operation] of this._fileOperations.entries()) {
      result.push({
        uri: Uri.parse(uri),
        type: operation.type,
        options: operation.options,
        newUri: operation.newUri,
      });
    }
    return result;
  }
}

export class SnippetTextEdit {
  readonly range: Range;
  readonly snippet: SnippetString;
  readonly annotationId?: string;

  constructor(range: Range, snippet: SnippetString, annotationId?: string) {
    this.range = range;
    this.snippet = snippet;
    this.annotationId = annotationId;
  }

  static is(candidate: unknown): candidate is SnippetTextEdit {
    return (
      !!candidate &&
      typeof candidate === 'object' &&
      'range' in candidate &&
      'snippet' in candidate
    );
  }
}

export class SnippetString {
  value: string;

  constructor(value?: string) {
    this.value = value || '';
  }

  appendText(string: string): SnippetString {
    this.value += string.replace(/\$|}/g, '\\$&').replace(/\\/g, '\\\\');
    return this;
  }

  appendTabstop(number: number = 0): SnippetString {
    this.value += `$${number}`;
    return this;
  }

  appendPlaceholder(
    value: string | ((snippet: SnippetString) => any),
    number: number = 0
  ): SnippetString {
    if (typeof value === 'function') {
      const nested = new SnippetString();
      value(nested);
      this.value += `\${${number}:${nested.value}}`;
    } else {
      this.value += `\${${number}:${value}}`;
    }
    return this;
  }

  appendChoice(values: string[], number: number = 0): SnippetString {
    this.value += `\${${number}|${values.join(',')}|}`;
    return this;
  }

  appendVariable(
    name: string,
    defaultValue: string | ((snippet: SnippetString) => any)
  ): SnippetString {
    if (typeof defaultValue === 'function') {
      const nested = new SnippetString();
      defaultValue(nested);
      this.value += `\${${name}:${nested.value}}`;
    } else {
      this.value += `\${${name}:${defaultValue}}`;
    }
    return this;
  }
}

export enum TextEditorRevealType {
  Default = 0,
  InCenter = 1,
  InCenterIfOutsideViewport = 2,
  AtTop = 3,
}

export enum TextEditorCursorStyle {
  Line = 1,
  Block = 2,
  Underline = 3,
  LineThin = 4,
  BlockOutline = 5,
  UnderlineThin = 6,
}

export enum TextEditorLineNumbersStyle {
  Off = 0,
  On = 1,
  Relative = 2,
}

export interface TextEditorDecorationType {
  key: string;
  dispose(): void;
}

class TextEditorDecorationTypeImpl implements TextEditorDecorationType {
  constructor(
    private bridge: ExtensionHostBridge,
    public readonly key: string,
    private options: any
  ) {
    void this.bridge.send('registerDecorationType', {
      key: this.key,
      options: this.options || {},
    });
  }

  dispose(): void {
    void this.bridge.send('disposeDecorationType', { key: this.key });
  }
}

export interface DecorationOptions {
  range: Range;
  hoverMessage?: string | { value: string }[];
  renderOptions?: any;
}

export class TextEditor {
  private bridge: ExtensionHostBridge;
  public viewColumn?: number;

  constructor(
    bridge: ExtensionHostBridge,
    public readonly document: TextDocument,
    public selection: Selection,
    public selections: Selection[],
    public visibleRanges: Range[],
    public options: TextEditorOptions,
    viewColumn?: number
  ) {
    this.bridge = bridge;
    this.viewColumn = viewColumn;
  }

  private emitDocumentChange(changes: TextDocumentContentChangeEvent[]): void {
    const bridge = this.bridge as ExtensionHostBridge & {
      emit?: (event: string, ...args: unknown[]) => boolean;
    };
    if (typeof bridge.emit === 'function') {
      bridge.emit('workspaceTextDocumentChanged', {
        document: this.document,
        contentChanges: changes,
      });
    }
  }

  async edit(callback: (editBuilder: TextEditorEdit) => void | Promise<void>): Promise<boolean> {
    const editBuilder = new TextEditorEdit();
    try {
      await callback(editBuilder);
    } catch (error) {
      console.error('[TextEditor] Edit callback failed:', error);
      return false;
    }

    try {
      const edits = editBuilder.getEdits();
      if (edits.length === 0 && editBuilder.getEndOfLine() === undefined) {
        return true;
      }
      const baseContent = this.document.rawText;
      const sortedEdits = [...edits].sort((left, right) => {
        const startLine = right.range.start.line - left.range.start.line;
        if (startLine !== 0) return startLine;
        return right.range.start.character - left.range.start.character;
      });
      const result = (await this.bridge.request('applyEdits', {
        uri: this.document.uri.scheme === 'file' ? this.document.uri.fsPath : this.document.uri.toString(),
        edits,
        endOfLine: editBuilder.getEndOfLine(),
        baseContent,
        inMemory: true,
      })) as { content?: string; version?: number } | null;
      const changes: TextDocumentContentChangeEvent[] = [];
      if (result?.content !== undefined) {
        for (const edit of sortedEdits) {
          changes.push(
            new TextDocumentContentChangeEvent(edit.newText, edit.range, undefined, undefined)
          );
        }
        const applied = this.document.applyContentChanges(
          sortedEdits.map((edit) => ({ range: edit.range, text: edit.newText }))
        );
        if (this.document.rawText !== result.content) {
          const previousRange = new Range(
            0,
            0,
            this.document.lineCount - 1,
            this.document.lineAt(this.document.lineCount - 1).text.length
          );
          this.document.setTextInternal(result.content);
          changes.length = 0;
          changes.push(new TextDocumentContentChangeEvent(result.content, previousRange));
        } else {
          changes.length = 0;
          changes.push(...applied);
        }
        this.document.version =
          typeof result.version === 'number' ? result.version : this.document.version + 1;
        this.document.isDirty = true;
        this.emitDocumentChange(changes);
      }
      return true;
    } catch (error) {
      console.error('[TextEditor] Edit failed:', error);
      return false;
    }
  }

  async insertSnippet(
    snippet: string | SnippetString,
    location?: Position | Range | Position[] | Range[]
  ): Promise<boolean> {
    try {
      const snippetText = typeof snippet === 'string' ? snippet : snippet.value;
      const result = (await this.bridge.request('insertSnippet', {
        uri: this.document.uri.scheme === 'file' ? this.document.uri.fsPath : this.document.uri.toString(),
        snippet: snippetText,
        location,
        baseContent: this.document.rawText,
        inMemory: true,
      })) as { content?: string; version?: number } | null;
      if (result?.content !== undefined) {
        const previousRange = new Range(
          0,
          0,
          this.document.lineCount - 1,
          this.document.lineAt(this.document.lineCount - 1).text.length
        );
        this.document.updateContent(result.content, result.version, true);
        this.emitDocumentChange([
          new TextDocumentContentChangeEvent(result.content, previousRange),
        ]);
      }
      return true;
    } catch (error) {
      console.error('[TextEditor] Insert snippet failed:', error);
      return false;
    }
  }

  setDecorations(decorationType: any, rangesOrOptions: Range[] | any[]): void {
    const key = decorationType?.key;
    if (!key) {
      console.warn('[TextEditor] setDecorations called without a valid decoration type');
      return;
    }
    void this.bridge.send('setDecorations', {
      uri: this.document.uri.fsPath,
      key,
      decorations: rangesOrOptions,
    });
  }

  revealRange(range: Range, revealType?: number): void {
    this.bridge.send('revealRange', {
      uri: this.document.uri.fsPath,
      range,
      revealType,
    });
  }

  hide(): void {
    this.bridge.send('hideEditor', {
      uri: this.document.uri.fsPath,
    });
  }

  show(column?: number): void {
    this.bridge.send('showEditor', {
      uri: this.document.uri.fsPath,
      column,
    });
  }
}

export class TextEditorEdit {
  private edits: TextEdit[] = [];
  private endOfLine?: number;

  replace(location: Position | Range | Selection, value: string): void {
    this.edits.push({ range: normalizeRange(location), newText: value });
  }

  insert(location: Position, value: string): void {
    this.edits.push({
      range: new Range(location, location),
      newText: value,
    });
  }

  delete(location: Range | Selection): void {
    this.edits.push({ range: normalizeRange(location), newText: '' });
  }

  setEndOfLine(endOfLine: number): void {
    this.endOfLine = endOfLine;
  }

  getEdits(): TextEdit[] {
    return this.edits;
  }

  getEndOfLine(): number | undefined {
    return this.endOfLine;
  }
}

export class TextEditorAPI {
  private editors = new Map<string, TextEditor>();
  private activeEditor: TextEditor | undefined;
  private documentProvider?: (uri: string | Uri) => Promise<TextDocument | undefined>;
  private pendingEditors = new Map<string, Promise<TextEditor | undefined>>();

  constructor(private bridge: ExtensionHostBridge) {
    this.setupListeners();
  }

  setDocumentProvider(provider: (uri: string | Uri) => Promise<TextDocument | undefined>): void {
    this.documentProvider = provider;
  }

  private changeActiveEditor(editor: TextEditor | undefined): void {
    if (this.activeEditor === editor) {
      return;
    }
    this.activeEditor = editor;
    this.bridge.emit('activeTextEditorChanged', editor);
  }

  private setupListeners(): void {
    this.bridge.on('textDocumentOpened', () => {});
    this.bridge.on('workspaceTextDocumentChanged', (data: any) => {
      const uri = data?.document?.uri?.fsPath ?? data?.document?.uri?.path;
      if (!uri) return;
      const editor = this.editors.get(uri);
      if (editor && data.document) {
        editor.document.setTextInternal(data.document.getText?.() ?? data.document.rawText ?? '');
      }
    });

    this.bridge.on('activeEditorChanged', (data: any) => {
      const rawUri = data?.uri ?? data;
      const uri = typeof rawUri === 'string' ? rawUri : rawUri?.fsPath ?? rawUri?.path ?? '';
      if (!uri) {
        this.changeActiveEditor(undefined);
        return;
      }
      void this.resolveEditor(uri, data)
        .then((editor) => {
          if (editor) {
            if (typeof data?.viewColumn === 'number') {
              editor.viewColumn = data.viewColumn;
            }
            this.changeActiveEditor(editor);
          }
        })
        .catch((error) => {
          console.error('[TextEditor] Failed to resolve active editor:', error);
        });
    });

    this.bridge.on('workspaceTextDocumentClosed', (document: any) => {
      const uri = document?.uri?.fsPath ?? document?.uri?.path;
      if (!uri) return;
      const editor = this.editors.get(uri);
      if (!editor) return;
      this.editors.delete(uri);
      if (this.activeEditor === editor) {
        this.changeActiveEditor(undefined);
      }
    });

    this.bridge.on('selectionChanged', (data: any) => {
      if (!data || typeof data.uri !== 'string' || !data.uri) {
        return;
      }
      const existing = this.editors.get(data.uri);
      if (existing) {
        this.applySelection(existing, data);
        return;
      }
      void this.resolveEditor(data.uri, data)
        .then((editor) => {
          if (editor) {
            this.applySelection(editor, data);
          }
        })
        .catch((error) => {
          console.error('[TextEditor] Failed to resolve editor for selection:', error);
        });
    });

    this.bridge.on('visibleRangesChanged', (data: any) => {
      const editor = this.editors.get(data.uri);
      if (editor && Array.isArray(data.ranges)) {
        editor.visibleRanges = data.ranges.map((range: unknown) => {
          const record = range as { start?: { line: number; character: number }; end?: { line: number; character: number } };
          if (record?.start && record?.end) {
            return new Range(
              new Position(record.start.line, record.start.character),
              new Position(record.end.line, record.end.character)
            );
          }
          return new Range(0, 0, 0, 0);
        });
      }
    });
  }

  private async resolveEditor(uri: string, data?: any): Promise<TextEditor | undefined> {
    const existing = this.editors.get(uri);
    if (existing) {
      return existing;
    }
    const pending = this.pendingEditors.get(uri);
    if (pending) {
      return pending;
    }
    if (!this.documentProvider) {
      return undefined;
    }
    const promise = this.documentProvider(uri)
      .then((document) => {
        if (!document) {
          return undefined;
        }
        const key = document.uri.fsPath || uri;
        const current = this.editors.get(key);
        if (current) {
          return current;
        }
        const editor = this.createEditor(document);
        if (typeof data?.viewColumn === 'number') {
          editor.viewColumn = data.viewColumn;
        }
        this.editors.set(key, editor);
        return editor;
      })
      .finally(() => {
        this.pendingEditors.delete(uri);
      });
    this.pendingEditors.set(uri, promise);
    return promise;
  }

  private toPosition(value: any, fallbackLine: number, fallbackCharacter: number): Position {
    const line = typeof value?.line === 'number' ? value.line : fallbackLine;
    const character = typeof value?.character === 'number' ? value.character : fallbackCharacter;
    return new Position(line, character);
  }

  private toSelection(value: any): Selection | undefined {
    if (!value || typeof value !== 'object') {
      return undefined;
    }
    if (value.anchor && value.active) {
      return new Selection(
        this.toPosition(value.anchor, 0, 0),
        this.toPosition(value.active, 0, 0)
      );
    }
    if (value.start && value.end) {
      const start = this.toPosition(value.start, 0, 0);
      const end = this.toPosition(value.end, 0, 0);
      if ('anchor' in value && 'active' in value) {
        return new Selection(
          this.toPosition(value.anchor, start.line, start.character),
          this.toPosition(value.active, end.line, end.character)
        );
      }
      return new Selection(start, end);
    }
    return undefined;
  }

  private applySelection(editor: TextEditor, data: any): void {
    const selection = this.toSelection(data.selection);
    if (!selection) {
      return;
    }
    const selections: Selection[] = Array.isArray(data.selections)
      ? data.selections
          .map((item: any) => this.toSelection(item))
          .filter((item: Selection | undefined): item is Selection => Boolean(item))
      : [];
    editor.selection = selection;
    editor.selections = selections.length > 0 ? selections : [selection];

    this.changeActiveEditor(editor);
    this.bridge.emit('textEditorSelectionChanged', {
      textEditor: editor,
      selections: editor.selections,
      kind: undefined,
    });
  }

  createEditor(document: TextDocument): TextEditor {
    const zeroPosition = new Position(0, 0);
    const selection = new Selection(zeroPosition, zeroPosition);
    const lastLine = document.lineCount > 0 ? document.lineCount - 1 : 0;
    const endPosition = new Position(lastLine, document.lineAt(lastLine).text.length);
    const editor = new TextEditor(
      this.bridge,
      document,
      selection,
      [selection],
      [new Range(zeroPosition, endPosition)],
      {
        tabSize: 4,
        insertSpaces: true,
        cursorStyle: 1,
        lineNumbers: 1,
      },
      1
    );

    this.editors.set(document.uri.fsPath || document.uri.toString(), editor);
    return editor;
  }

  getActiveEditor(): TextEditor | undefined {
    return this.activeEditor;
  }

  getEditor(uri: string): TextEditor | undefined {
    return this.editors.get(uri);
  }

  getAllEditors(): TextEditor[] {
    return Array.from(this.editors.values());
  }

  setActiveEditor(editor: TextEditor | undefined): void {
    this.changeActiveEditor(editor);
  }

  createDecorationType(options: any): TextEditorDecorationType {
    const key = `decoration_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    return new TextEditorDecorationTypeImpl(this.bridge, key, options);
  }
}
