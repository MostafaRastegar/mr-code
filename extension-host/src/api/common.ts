/**
 * Common Types and Utility Classes
 *
 * MarkdownString, ThemeColor, ThemeIcon, and other shared utilities
 */

import { Range, Position } from './textDocument';
import { Uri } from './uri';
import { TextEdit, WorkspaceEdit } from './textEditor';
import { Event, Disposable, EventEmitter } from './events';

export class MarkdownString {
  value: string;
  isTrusted?: boolean | { enabledCommands: string[] };
  supportThemeIcons?: boolean;
  supportHtml?: boolean;
  baseUri?: Uri;

  constructor(value?: string, supportThemeIcons?: boolean) {
    this.value = value || '';
    this.supportThemeIcons = supportThemeIcons;
  }

  appendText(value: string): MarkdownString {
    // Escape markdown special characters
    this.value += value
      .replace(/\\/g, '\\\\')
      .replace(/\*/g, '\\*')
      .replace(/_/g, '\\_')
      .replace(/\[/g, '\\[')
      .replace(/\]/g, '\\]')
      .replace(/`/g, '\\`');
    return this;
  }

  appendMarkdown(value: string): MarkdownString {
    this.value += value;
    return this;
  }

  appendCodeblock(value: string, language?: string): MarkdownString {
    this.value += '\n```' + (language || '') + '\n';
    this.value += value;
    this.value += '\n```\n';
    return this;
  }

  appendLink(target: string | Uri, label: string): MarkdownString {
    const href = typeof target === 'string' ? target : target.toString();
    this.value += `[${label}](${href})`;
    return this;
  }
}

export class ThemeColor {
  constructor(public readonly id: string) {}
}

export class ThemeIcon {
  static readonly File = new ThemeIcon('file');
  static readonly Folder = new ThemeIcon('folder');

  constructor(
    public readonly id: string,
    public readonly color?: ThemeColor
  ) {}
}

export enum ConfigurationTarget {
  Global = 1,
  Workspace = 2,
  WorkspaceFolder = 3,
}

export enum ExtensionMode {
  Production = 1,
  Development = 2,
  Test = 3,
}

export interface CancellationToken {
  isCancellationRequested: boolean;
  onCancellationRequested: Event<any>;
}

export class CancellationTokenSource {
  private _emitter = new EventEmitter<void>();
  private _isCancelled = false;
  readonly token: CancellationToken;

  constructor() {
    const emitter = this._emitter;
    const source = this;
    this.token = {
      get isCancellationRequested(): boolean {
        return source._isCancelled;
      },
      onCancellationRequested: emitter.event,
    };
  }

  cancel(): void {
    if (this._isCancelled) return;
    this._isCancelled = true;
    this._emitter.fire();
  }

  dispose(): void {
    if (!this._isCancelled) {
      this._isCancelled = true;
    }
    this._emitter.dispose();
  }
}

export class QuickPickItem {
  constructor(public label: string) {}

  description?: string;
  detail?: string;
  picked?: boolean;
  alwaysShow?: boolean;
  buttons?: QuickInputButton[];
}

export interface QuickInputButton {
  iconPath: Uri | { light: Uri; dark: Uri } | ThemeIcon;
  tooltip?: string;
}

export const QuickInputButtons = {
  Back: {
    iconPath: new ThemeIcon('arrow-left'),
    tooltip: 'Back',
  } as QuickInputButton,
};

export interface QuickPickItemButtonEvent<T extends QuickPickItem> {
  item: T;
  button: QuickInputButton;
}

export enum QuickPickItemKind {
  Separator = -1,
  Default = 0,
}

export interface InputBoxOptions {
  value?: string;
  valueSelection?: [number, number];
  prompt?: string;
  placeHolder?: string;
  password?: boolean;
  ignoreFocusOut?: boolean;
  validateInput?(value: string): string | undefined | null | Promise<string | undefined | null>;
}

export interface QuickPickOptions {
  title?: string;
  placeHolder?: string;
  matchOnDescription?: boolean;
  matchOnDetail?: boolean;
  canPickMany?: boolean;
  ignoreFocusOut?: boolean;
  onDidSelectItem?(item: QuickPickItem | string): void;
}

export interface ProgressOptions {
  location: ProgressLocation | { viewId: string };
  title?: string;
  cancellable?: boolean;
}

export enum ProgressLocation {
  SourceControl = 1,
  Window = 10,
  Notification = 15,
}

export interface Progress<T> {
  report(value: T): void;
}

export interface Memento {
  get<T>(key: string): T | undefined;
  get<T>(key: string, defaultValue: T): T;
  update(key: string, value: unknown): Promise<void>;
  keys(): readonly string[];
  setKeysForSync(keys: readonly string[]): void;
}

export class MementoImpl implements Memento {
  private storage = new Map<string, unknown>();
  private syncKeys: string[] = [];

  get<T>(key: string, defaultValue?: T): T | undefined {
    return this.storage.has(key) ? (this.storage.get(key) as T) : defaultValue;
  }

  async update(key: string, value: unknown): Promise<void> {
    if (value === undefined) {
      this.storage.delete(key);
    } else {
      this.storage.set(key, value);
    }
  }

  keys(): readonly string[] {
    return Array.from(this.storage.keys());
  }

  setKeysForSync(keys: readonly string[]): void {
    this.syncKeys = Array.isArray(keys) ? keys.filter((key): key is string => typeof key === 'string') : [];
  }

  getSyncKeys(): readonly string[] {
    return [...this.syncKeys];
  }
}

export enum FileType {
  Unknown = 0,
  File = 1,
  Directory = 2,
  SymbolicLink = 64,
}

export interface FileStat {
  type: FileType;
  ctime: number;
  mtime: number;
  size: number;
}

export enum FilePermission {
  Readonly = 1,
}

export class FileSystemError extends Error {
  static FileExists(messageOrUri?: string | Uri): FileSystemError {
    return new FileSystemError('FileExists', messageOrUri);
  }

  static FileNotFound(messageOrUri?: string | Uri): FileSystemError {
    return new FileSystemError('FileNotFound', messageOrUri);
  }

  static FileNotADirectory(messageOrUri?: string | Uri): FileSystemError {
    return new FileSystemError('FileNotADirectory', messageOrUri);
  }

  static FileIsADirectory(messageOrUri?: string | Uri): FileSystemError {
    return new FileSystemError('FileIsADirectory', messageOrUri);
  }

  static NoPermissions(messageOrUri?: string | Uri): FileSystemError {
    return new FileSystemError('NoPermissions', messageOrUri);
  }

  static Unavailable(messageOrUri?: string | Uri): FileSystemError {
    return new FileSystemError('Unavailable', messageOrUri);
  }

  constructor(
    public code: string,
    messageOrUri?: string | Uri
  ) {
    super(typeof messageOrUri === 'string' ? messageOrUri : code);
    this.name = code;
  }
}

// EnvironmentVariableCollection
export enum EnvironmentVariableMutatorType {
  Replace = 1,
  Append = 2,
  Prepend = 3,
}

export interface EnvironmentVariableMutation {
  type: EnvironmentVariableMutatorType;
  value: string;
}

export interface EnvironmentVariableCollectionSnapshot {
  global: Array<[string, EnvironmentVariableMutation]>;
  scoped: Record<string, Array<[string, EnvironmentVariableMutation]>>;
}

export class EnvironmentVariableCollection {
  persistent: boolean = true;
  description: string | { value: string } | undefined;
  private variables = new Map<string, EnvironmentVariableMutation>();
  private scopedCollections = new Map<string, EnvironmentVariableCollection>();
  private readonly root: EnvironmentVariableCollection;
  private readonly onChange?: (snapshot: EnvironmentVariableCollectionSnapshot) => void;

  constructor(
    onChange?: (snapshot: EnvironmentVariableCollectionSnapshot) => void,
    root?: EnvironmentVariableCollection,
    private readonly scopeKey?: string
  ) {
    this.onChange = onChange;
    this.root = root ?? this;
  }

  private notify(): void {
    this.root.onChange?.(this.root.snapshot());
  }

  private scopeIdentifier(scope?: {
    workspaceFolder?: { uri?: { fsPath?: string; path?: string; toString?: () => string } | string };
  }): string {
    const uri = scope?.workspaceFolder?.uri;
    if (typeof uri === 'string') return uri;
    if (uri && typeof uri === 'object') {
      if (typeof uri.fsPath === 'string' && uri.fsPath) return uri.fsPath;
      if (typeof uri.path === 'string' && uri.path) return uri.path;
      if (typeof uri.toString === 'function') return uri.toString();
    }
    return '';
  }

  getScoped(scope?: {
    workspaceFolder?: { uri?: { fsPath?: string; path?: string; toString?: () => string } | string };
  }): EnvironmentVariableCollection {
    const key = this.scopeIdentifier(scope);
    if (!key) return this.root;
    let collection = this.root.scopedCollections.get(key);
    if (!collection) {
      collection = new EnvironmentVariableCollection(undefined, this.root, key);
      this.root.scopedCollections.set(key, collection);
    }
    return collection;
  }

  replace(variable: string, value: string): void {
    this.variables.set(variable, { type: EnvironmentVariableMutatorType.Replace, value });
    this.notify();
  }

  append(variable: string, value: string): void {
    this.variables.set(variable, { type: EnvironmentVariableMutatorType.Append, value });
    this.notify();
  }

  prepend(variable: string, value: string): void {
    this.variables.set(variable, { type: EnvironmentVariableMutatorType.Prepend, value });
    this.notify();
  }

  get(variable: string): EnvironmentVariableMutation | undefined {
    const entry = this.variables.get(variable);
    return entry ? { ...entry } : undefined;
  }

  forEach(
    callback: (
      variable: string,
      mutator: EnvironmentVariableMutation,
      collection: EnvironmentVariableCollection
    ) => void,
    thisArg?: unknown
  ): void {
    for (const [variable, mutator] of this.variables.entries()) {
      callback.call(thisArg, variable, mutator, this);
    }
  }

  delete(variable: string): void {
    if (this.variables.delete(variable)) {
      this.notify();
    }
  }

  clear(): void {
    if (this.variables.size > 0) {
      this.variables.clear();
      this.notify();
    }
  }

  snapshot(): EnvironmentVariableCollectionSnapshot {
    const root = this.root;
    const scoped: Record<string, Array<[string, EnvironmentVariableMutation]>> = {};
    for (const [key, collection] of root.scopedCollections.entries()) {
      if (collection.variables.size === 0) continue;
      scoped[key] = Array.from(collection.variables.entries(), ([variable, mutator]) => [
        variable,
        { ...mutator },
      ]);
    }
    return {
      global: Array.from(root.variables.entries(), ([variable, mutator]) => [
        variable,
        { ...mutator },
      ]),
      scoped,
    };
  }

  [Symbol.iterator](): Iterator<[string, EnvironmentVariableMutation]> {
    return this.variables.entries();
  }
}

// CancellationError - thrown when an operation is cancelled
export class CancellationError extends Error {
  constructor() {
    super('Cancelled');
    this.name = 'CancellationError';
  }
}

// CodeLens class
export class CodeLens {
  range: Range;
  command?: {
    title: string;
    command: string;
    tooltip?: string;
    arguments?: unknown[];
  };
  isResolved: boolean = false;

  constructor(
    range: Range,
    command?: { title: string; command: string; tooltip?: string; arguments?: unknown[] }
  ) {
    this.range = range;
    this.command = command;
    this.isResolved = !!command;
  }
}

// l10n API for localization
export const l10n = {
  t(message: string, ...args: unknown[]): string {
    if (args.length === 0) return message;
    if (args.length === 1 && typeof args[0] === 'object' && args[0] !== null) {
      const obj = args[0] as Record<string, unknown>;
      return message.replace(/\{(\w+)\}/g, (_, key) => String(obj[key] ?? `{${key}}`));
    }
    return message.replace(/\{(\d+)\}/g, (_, index) =>
      String(args[parseInt(index)] ?? `{${index}}`)
    );
  },
  bundle: undefined as string | undefined,
  uri: undefined as Uri | undefined,
};

// DocumentLink class
export class DocumentLink {
  range: Range;
  target?: Uri;
  tooltip?: string;
  data?: unknown;

  constructor(range: Range, target?: Uri) {
    this.range = range;
    this.target = target;
  }
}

// SignatureHelp class
export class SignatureHelp {
  signatures: SignatureInformation[] = [];
  activeSignature: number = 0;
  activeParameter: number = 0;
}

// SignatureInformation class
export class SignatureInformation {
  label: string;
  documentation?: string | { value: string };
  parameters: ParameterInformation[] = [];
  activeParameter?: number;

  constructor(label: string, documentation?: string | { value: string }) {
    this.label = label;
    this.documentation = documentation;
  }
}

// ParameterInformation class
export class ParameterInformation {
  label: string | [number, number];
  documentation?: string | { value: string };

  constructor(label: string | [number, number], documentation?: string | { value: string }) {
    this.label = label;
    this.documentation = documentation;
  }
}

// InlayHintLabelPart class
export class InlayHintLabelPart {
  value: string;
  tooltip?: string | MarkdownString | { value: string };
  location?: { uri: Uri; range: Range };
  command?: { title: string; command: string; arguments?: unknown[] };

  constructor(value: string) {
    this.value = value;
  }
}

// InlayHint class
export class InlayHint {
  position: Position;
  label: string | InlayHintLabelPart[];
  kind?: InlayHintKind;
  textEdits?: TextEdit[];
  tooltip?: string | MarkdownString | { value: string };
  paddingLeft?: boolean;
  paddingRight?: boolean;

  constructor(position: Position, label: string | InlayHintLabelPart[], kind?: InlayHintKind) {
    this.position = position;
    this.label = label;
    this.kind = kind;
  }
}

export enum InlayHintKind {
  Type = 1,
  Parameter = 2,
}

// InlineValue classes
export class InlineValueText {
  constructor(
    public readonly range: Range,
    public readonly text: string
  ) {}
}

export class InlineValueVariableLookup {
  constructor(
    public readonly range: Range,
    public readonly variableName?: string,
    public readonly caseSensitiveLookup: boolean = true
  ) {}
}

export class InlineValueEvaluatableExpression {
  constructor(
    public readonly range: Range,
    public readonly expression?: string
  ) {}
}

export interface InlineValueContext {
  readonly frameId: number;
  readonly stoppedLocation: Range;
}

// FoldingRange class
export class FoldingRange {
  start: number;
  end: number;
  kind?: FoldingRangeKind;

  constructor(start: number, end: number, kind?: FoldingRangeKind) {
    this.start = start;
    this.end = end;
    this.kind = kind;
  }
}

export enum FoldingRangeKind {
  Comment = 1,
  Imports = 2,
  Region = 3,
}

// SelectionRange class
export class SelectionRange {
  range: Range;
  parent?: SelectionRange;

  constructor(range: Range, parent?: SelectionRange) {
    this.range = range;
    this.parent = parent;
  }
}

// CallHierarchyItem class
export class CallHierarchyItem {
  name: string;
  kind: SymbolKind;
  tags?: SymbolTag[];
  detail?: string;
  uri: Uri;
  range: Range;
  selectionRange: Range;

  constructor(
    kind: SymbolKind,
    name: string,
    detail: string,
    uri: Uri,
    range: Range,
    selectionRange: Range
  ) {
    this.kind = kind;
    this.name = name;
    this.detail = detail;
    this.uri = uri;
    this.range = range;
    this.selectionRange = selectionRange;
  }
}

// TypeHierarchyItem class
export class TypeHierarchyItem {
  name: string;
  kind: SymbolKind;
  tags?: SymbolTag[];
  detail?: string;
  uri: Uri;
  range: Range;
  selectionRange: Range;

  constructor(
    kind: SymbolKind,
    name: string,
    detail: string,
    uri: Uri,
    range: Range,
    selectionRange: Range
  ) {
    this.kind = kind;
    this.name = name;
    this.detail = detail;
    this.uri = uri;
    this.range = range;
    this.selectionRange = selectionRange;
  }
}

// Color class
export class Color {
  readonly red: number;
  readonly green: number;
  readonly blue: number;
  readonly alpha: number;

  constructor(red: number, green: number, blue: number, alpha: number) {
    this.red = red;
    this.green = green;
    this.blue = blue;
    this.alpha = alpha;
  }
}

// ColorInformation class
export class ColorInformation {
  range: Range;
  color: Color;

  constructor(range: Range, color: Color) {
    this.range = range;
    this.color = color;
  }
}

// ColorPresentation class
export class ColorPresentation {
  label: string;
  textEdit?: TextEdit;
  additionalTextEdits?: TextEdit[];

  constructor(label: string) {
    this.label = label;
  }
}

// SemanticTokens class
export class SemanticTokens {
  readonly resultId?: string;
  readonly data: Uint32Array;

  constructor(data: Uint32Array, resultId?: string) {
    this.data = data;
    this.resultId = resultId;
  }
}

export class SemanticTokensEdit {
  constructor(
    public readonly start: number,
    public readonly deleteCount: number,
    public readonly data?: Uint32Array
  ) {}
}

export class SemanticTokensEdits {
  constructor(
    public readonly edits: SemanticTokensEdit[],
    public readonly resultId?: string
  ) {}
}

// SemanticTokensBuilder class
export class SemanticTokensBuilder {
  private _data: number[] = [];

  push(
    line: number,
    char: number,
    length: number,
    tokenType: number,
    tokenModifiers?: number
  ): void {
    this._data.push(line, char, length, tokenType, tokenModifiers || 0);
  }

  build(resultId?: string): SemanticTokens {
    return new SemanticTokens(new Uint32Array(this._data), resultId);
  }
}

// SemanticTokensLegend class
export class SemanticTokensLegend {
  readonly tokenTypes: string[];
  readonly tokenModifiers: string[];

  constructor(tokenTypes: string[], tokenModifiers?: string[]) {
    this.tokenTypes = tokenTypes;
    this.tokenModifiers = tokenModifiers || [];
  }
}

// ViewColumn enum
export enum ViewColumn {
  Active = -1,
  Beside = -2,
  One = 1,
  Two = 2,
  Three = 3,
  Four = 4,
  Five = 5,
  Six = 6,
  Seven = 7,
  Eight = 8,
  Nine = 9,
}

// CodeActionKind class
export class CodeActionKind {
  static readonly Empty = new CodeActionKind('');
  static readonly QuickFix = new CodeActionKind('quickfix');
  static readonly Refactor = new CodeActionKind('refactor');
  static readonly RefactorExtract = new CodeActionKind('refactor.extract');
  static readonly RefactorInline = new CodeActionKind('refactor.inline');
  static readonly RefactorRewrite = new CodeActionKind('refactor.rewrite');
  static readonly Source = new CodeActionKind('source');
  static readonly SourceOrganizeImports = new CodeActionKind('source.organizeImports');
  static readonly SourceFixAll = new CodeActionKind('source.fixAll');

  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  append(parts: string): CodeActionKind {
    return new CodeActionKind(this.value ? `${this.value}.${parts}` : parts);
  }

  intersects(other: CodeActionKind): boolean {
    return this.value === other.value || other.value.startsWith(this.value + '.');
  }

  contains(other: CodeActionKind): boolean {
    return this.value === other.value || other.value.startsWith(this.value + '.');
  }
}

export enum CodeActionTriggerKind {
  Invoke = 1,
  Automatic = 2,
}

// InlineCompletionItem class
export class InlineCompletionItem {
  insertText: string | { value: string };
  filterText?: string;
  range?: Range;
  command?: { title: string; command: string; arguments?: unknown[] };

  constructor(
    insertText: string | { value: string },
    range?: Range,
    command?: { title: string; command: string; arguments?: unknown[] }
  ) {
    this.insertText = insertText;
    this.range = range;
    this.command = command;
  }
}

// InlineCompletionList class
export class InlineCompletionList {
  items: InlineCompletionItem[];

  constructor(items: InlineCompletionItem[]) {
    this.items = items;
  }
}

// LinkedEditingRanges class
export class LinkedEditingRanges {
  readonly ranges: Range[];
  readonly wordPattern?: RegExp;

  constructor(ranges: Range[], wordPattern?: RegExp) {
    this.ranges = ranges;
    this.wordPattern = wordPattern;
  }
}

// SymbolKind enum
export enum SymbolKind {
  File = 0,
  Module = 1,
  Namespace = 2,
  Package = 3,
  Class = 4,
  Method = 5,
  Property = 6,
  Field = 7,
  Constructor = 8,
  Enum = 9,
  Interface = 10,
  Function = 11,
  Variable = 12,
  Constant = 13,
  String = 14,
  Number = 15,
  Boolean = 16,
  Array = 17,
  Object = 18,
  Key = 19,
  Null = 20,
  EnumMember = 21,
  Struct = 22,
  Event = 23,
  Operator = 24,
  TypeParameter = 25,
}

// SymbolInformation class (deprecated but still used)
export class SymbolInformation {
  name: string;
  kind: SymbolKind;
  containerName?: string;
  location: { uri: Uri; range: Range };
  tags?: SymbolTag[];

  constructor(
    name: string,
    kind: SymbolKind,
    containerName: string,
    location: { uri: Uri; range: Range }
  );
  constructor(name: string, kind: SymbolKind, range: Range, uri?: Uri, containerName?: string);
  constructor(
    name: string,
    kind: SymbolKind,
    containerNameOrRange: string | Range,
    locationOrUri?: { uri: Uri; range: Range } | Uri,
    containerName?: string
  ) {
    this.name = name;
    this.kind = kind;

    if (typeof containerNameOrRange === 'string') {
      this.containerName = containerNameOrRange;
      this.location = locationOrUri as { uri: Uri; range: Range };
    } else {
      this.containerName = containerName;
      this.location = {
        uri: locationOrUri as Uri,
        range: containerNameOrRange as Range,
      };
    }
  }
}

// WorkspaceSymbol class
export class WorkspaceSymbol {
  name: string;
  kind: SymbolKind;
  containerName?: string;
  location: { uri: Uri; range: Range };
  tags?: SymbolTag[];

  constructor(
    name: string,
    kind: SymbolKind,
    containerName: string,
    location: { uri: Uri; range: Range }
  ) {
    this.name = name;
    this.kind = kind;
    this.containerName = containerName;
    this.location = location;
  }
}

// SymbolTag enum
export enum SymbolTag {
  Deprecated = 1,
}

// DocumentHighlight class
export class DocumentHighlight {
  range: Range;
  kind?: DocumentHighlightKind;

  constructor(range: Range, kind?: DocumentHighlightKind) {
    this.range = range;
    this.kind = kind;
  }
}

export enum DocumentHighlightKind {
  Text = 0,
  Read = 1,
  Write = 2,
}

// Rename types
export class RenameEdit {
  entries(): IterableIterator<[Uri, TextEdit[]]> {
    return new Map<Uri, TextEdit[]>().entries();
  }
}

export enum LanguageStatusSeverity {
  Information = 0,
  Warning = 1,
  Error = 2,
}

export class LanguageStatusItem {
  id: string;
  name: string;
  severity: LanguageStatusSeverity;
  text: string;
  detail?: string;
  busy: boolean;
  command?: { title: string; command: string; arguments?: unknown[] };

  constructor(id: string, name: string, severity?: LanguageStatusSeverity) {
    this.id = id;
    this.name = name;
    this.severity = severity ?? LanguageStatusSeverity.Information;
    this.text = '';
    this.busy = false;
  }

  dispose(): void {}
}

// RelativePattern for glob matching
export class RelativePattern {
  base: string;
  baseUri: Uri;
  pattern: string;

  constructor(base: string | Uri | { uri?: Uri; fsPath?: string; path?: string }, pattern: string) {
    if (typeof base === 'string') {
      this.base = base;
      this.baseUri = Uri.file(base);
    } else if (base instanceof Uri) {
      this.base = base.fsPath || base.path;
      this.baseUri = base;
    } else if (base && (base as { uri?: Uri }).uri instanceof Uri) {
      this.baseUri = (base as { uri: Uri }).uri;
      this.base = this.baseUri.fsPath || this.baseUri.path;
    } else {
      const record = base as { fsPath?: string; path?: string } | undefined;
      this.base = record?.fsPath || record?.path || '';
      this.baseUri = Uri.file(this.base);
    }
    this.pattern = pattern;
  }
}

export enum LanguageModelChatMessageRole {
  User = 1,
  Assistant = 2,
}

export class LanguageModelTextPart {
  constructor(public value: string) {}
}

export class LanguageModelToolCallPart {
  constructor(
    public callId: string,
    public name: string,
    public input: Record<string, unknown>
  ) {}
}

export class LanguageModelToolResultPart {
  constructor(
    public callId: string,
    public content: Array<LanguageModelTextPart | LanguageModelToolCallPart | LanguageModelDataPart>
  ) {}
}

export class LanguageModelToolResult {
  constructor(
    public content: Array<LanguageModelTextPart | LanguageModelToolCallPart | LanguageModelDataPart>
  ) {}
}

export class LanguageModelDataPart {
  constructor(
    public data: Uint8Array,
    public mimeType: string
  ) {}

  static text(value: string, mimeType?: string): LanguageModelDataPart {
    return new LanguageModelDataPart(new TextEncoder().encode(value), mimeType || 'text/plain');
  }

  static json(value: unknown, mimeType?: string): LanguageModelDataPart {
    return new LanguageModelDataPart(
      new TextEncoder().encode(JSON.stringify(value)),
      mimeType || 'application/json'
    );
  }
}

export class LanguageModelChatMessage {
  role: LanguageModelChatMessageRole;
  content: Array<LanguageModelTextPart | LanguageModelToolCallPart | LanguageModelToolResultPart | string>;
  name?: string;

  constructor(
    role: LanguageModelChatMessageRole,
    content: string | Array<LanguageModelTextPart | LanguageModelToolCallPart | LanguageModelToolResultPart>,
    name?: string
  ) {
    this.role = role;
    this.content = typeof content === 'string' ? [content] : content;
    this.name = name;
  }

  static User(
    content: string | Array<LanguageModelTextPart | LanguageModelToolCallPart | LanguageModelToolResultPart>,
    name?: string
  ): LanguageModelChatMessage {
    return new LanguageModelChatMessage(LanguageModelChatMessageRole.User, content, name);
  }

  static Assistant(
    content: string | Array<LanguageModelTextPart | LanguageModelToolCallPart | LanguageModelToolResultPart>,
    name?: string
  ): LanguageModelChatMessage {
    return new LanguageModelChatMessage(LanguageModelChatMessageRole.Assistant, content, name);
  }
}

export class LanguageModelError extends Error {
  code: string;

  constructor(message: string, code?: string) {
    super(message);
    this.name = 'LanguageModelError';
    this.code = code || 'Unknown';
  }

  static NotFound(message?: string): LanguageModelError {
    return new LanguageModelError(message || 'Not found', 'NotFound');
  }

  static NoPermissions(message?: string): LanguageModelError {
    return new LanguageModelError(message || 'No permissions', 'NoPermissions');
  }

  static Blocked(message?: string): LanguageModelError {
    return new LanguageModelError(message || 'Blocked', 'Blocked');
  }
}

export class DocumentDropOrPasteEditKind {
  static readonly Empty = new DocumentDropOrPasteEditKind('');
  static readonly Text = new DocumentDropOrPasteEditKind('text');

  readonly value: string;

  constructor(value: string) {
    this.value = value;
  }

  append(...parts: string[]): DocumentDropOrPasteEditKind {
    return new DocumentDropOrPasteEditKind(
      [this.value, ...parts.filter(Boolean)].filter(Boolean).join('.')
    );
  }

  intersects(other: DocumentDropOrPasteEditKind): boolean {
    return (
      this.value === other.value ||
      this.value.startsWith(`${other.value}.`) ||
      other.value.startsWith(`${this.value}.`)
    );
  }

  contains(other: DocumentDropOrPasteEditKind): boolean {
    return this.value === other.value || other.value.startsWith(`${this.value}.`);
  }
}

export class DocumentDropOrPasteEdit {
  constructor(
    public title: string,
    public edit: unknown,
    public kind: DocumentDropOrPasteEditKind
  ) {}
  yieldTo?: { providerId: string; handled: boolean }[];
}

export class FileDecoration {
  constructor(
    public readonly badge?: string,
    public readonly tooltip?: string,
    public readonly color?: ThemeColor,
    public readonly propagate?: boolean
  ) {}
}
