/**
 * Languages API
 *
 * Provides language-specific features like completion, hover, etc.
 */

import { ExtensionHostBridge } from '../bridge';
import { TextDocument, Position, Range, asPosition, asRange } from './textDocument';
import { WorkspaceEdit } from './textEditor';
import { Uri } from './uri';
import { EventEmitter, Event } from './events';
import {
  CancellationToken,
  CancellationTokenSource,
  CodeLens,
  DocumentLink,
  DocumentHighlight,
  InlayHint,
  InlayHintLabelPart,
  SelectionRange,
  ColorInformation,
  ColorPresentation,
  FoldingRange,
  SemanticTokens,
  CallHierarchyItem,
  TypeHierarchyItem,
  InlineCompletionItem,
  InlineCompletionList,
  WorkspaceSymbol,
  SymbolKind,
  SymbolTag,
  SignatureHelp,
  Color,
  LanguageStatusItem,
  LanguageStatusSeverity,
} from './common';

export interface DocumentFilter {
  language?: string;
  scheme?: string;
  pattern?: string;
}

export type DocumentSelector = DocumentFilter[];

function normalizeCodeActionKinds(value: unknown): string[] {
  const entries = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
  const kinds: string[] = [];
  for (const entry of entries) {
    if (typeof entry === 'string') {
      if (entry) kinds.push(entry);
      continue;
    }
    if (entry && typeof entry === 'object') {
      const kindValue = (entry as { value?: unknown }).value;
      if (typeof kindValue === 'string' && kindValue) {
        kinds.push(kindValue);
      }
    }
  }
  return kinds;
}

function normalizeCodeActionMetadata(metadata: unknown): Record<string, unknown> | undefined {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return undefined;
  }
  const record = { ...(metadata as Record<string, unknown>) };
  if ('providedCodeActionKinds' in record) {
    record.providedCodeActionKinds = normalizeCodeActionKinds(record.providedCodeActionKinds);
  }
  return record;
}

function normalizeSelector(selector: DocumentSelector | string | string[]): DocumentFilter[] {
  if (Array.isArray(selector)) {
    if (selector.length === 0) return [];
    if (typeof selector[0] === 'string') {
      return (selector as string[]).map((lang) => ({ language: lang }));
    }
    return selector as DocumentFilter[];
  }
  if (typeof selector === 'string') {
    return [{ language: selector }];
  }
  return [];
}

function selectorMatchesLanguage(
  selector: DocumentFilter[],
  languageId: string,
  uri?: string
): boolean {
  return selector.some((filter) => {
    if (filter.language && filter.language !== languageId && filter.language !== '*') {
      return false;
    }
    if (filter.scheme && uri && !uri.startsWith(filter.scheme + ':')) {
      return false;
    }
    if (filter.pattern && uri && !globMatch(filter.pattern, uri)) {
      return false;
    }
    return true;
  });
}

function globMatch(pattern: string, text: string): boolean {
  if (pattern === '*') return true;
  if (pattern.includes('*')) {
    const parts = pattern.split('*');
    if (parts.length === 2) {
      return text.startsWith(parts[0]) && text.endsWith(parts[1]);
    }
  }
  return pattern === text;
}

function globMatchPath(pattern: string, text: string): boolean {
  const normalizedPattern = pattern.replace(/\\/g, '/');
  const normalizedText = text.replace(/\\/g, '/');
  let regex = '^';
  for (let index = 0; index < normalizedPattern.length; index += 1) {
    const character = normalizedPattern[index];
    if (character === '*') {
      if (normalizedPattern[index + 1] === '*') {
        index += 1;
        if (normalizedPattern[index + 1] === '/') {
          index += 1;
          regex += '(?:.*/)?';
        } else {
          regex += '.*';
        }
      } else {
        regex += '[^/]*';
      }
    } else if (character === '?') {
      regex += '[^/]';
    } else if (character === '{') {
      const end = normalizedPattern.indexOf('}', index);
      if (end > index) {
        const options = normalizedPattern
          .slice(index + 1, end)
          .split(',')
          .map((option) => option.replace(/[.+^${}()|[\]\\]/g, '\\$&'));
        regex += `(?:${options.join('|')})`;
        index = end;
      } else {
        regex += '\\{';
      }
    } else {
      regex += character.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  regex += '$';
  return new RegExp(regex).test(normalizedText);
}

function selectorToLanguagesArray(selector: DocumentSelector | string | string[]): string[] {
  const filters = normalizeSelector(selector);
  return [...new Set(filters.map((f) => f.language).filter((l): l is string => !!l))];
}

interface ProviderEntry<T> {
  provider: T;
  selector: DocumentFilter[];
}

export class CompletionItem {
  constructor(
    public label: string,
    public kind?: number
  ) {}

  detail?: string;
  documentation?: string | { value: string };
  sortText?: string;
  filterText?: string;
  insertText?: string;
  range?: Range;
  command?: { title: string; command: string; arguments?: unknown[] };
}

export interface CompletionList {
  isIncomplete: boolean;
  items: CompletionItem[];
}

export class Hover {
  constructor(
    public contents: string | string[] | { language: string; value: string }[],
    public range?: Range
  ) {}
}

export interface Definition {
  uri: { path: string; fsPath: string };
  range: Range;
}

export class Location {
  constructor(
    public uri: { path: string; fsPath: string },
    public range: Range
  ) {}
}

export class CodeAction {
  constructor(
    public title: string,
    public kind?: string
  ) {}

  edit?: WorkspaceEdit;
  command?: { title: string; command: string; arguments?: unknown[] };
  diagnostics?: Diagnostic[];
  isPreferred?: boolean;
  disabled?: { reason: string } | string;
  data?: unknown;
}

export class Diagnostic {
  constructor(
    public range: Range,
    public message: string,
    public severity: number = 0 // 0=Error, 1=Warning, 2=Info, 3=Hint
  ) {}

  source?: string;
  code?: string | number;
  relatedInformation?: { location: Location; message: string }[];
}

export class DocumentSymbol {
  constructor(
    public name: string,
    public detail: string,
    public kind: number,
    public range: Range,
    public selectionRange: Range
  ) {}

  children?: DocumentSymbol[];
}

// Provider interfaces
export interface CompletionItemProvider {
  provideCompletionItems(
    document: TextDocument,
    position: Position,
    token?: CancellationToken,
    context?: { triggerKind: number; triggerCharacter?: string }
  ): CompletionItem[] | CompletionList | Promise<CompletionItem[] | CompletionList>;
}

export interface HoverProvider {
  provideHover(
    document: TextDocument,
    position: Position,
    token?: CancellationToken
  ): Hover | null | undefined | Promise<Hover | null | undefined>;
}

export interface DefinitionProvider {
  provideDefinition(
    document: TextDocument,
    position: Position,
    token?: CancellationToken
  ):
    | Definition
    | Definition[]
    | null
    | undefined
    | Promise<Definition | Definition[] | null | undefined>;
}

export interface ReferenceProvider {
  provideReferences(
    document: TextDocument,
    position: Position,
    context: { includeDeclaration: boolean },
    token?: CancellationToken
  ): Location[] | null | undefined | Promise<Location[] | null | undefined>;
}

export interface CodeActionProvider {
  provideCodeActions(
    document: TextDocument,
    range: Range,
    context: { diagnostics: Diagnostic[]; only?: string; triggerKind?: number },
    token?: CancellationToken
  ): CodeAction[] | null | undefined | Promise<CodeAction[] | null | undefined>;
  resolveCodeAction?(
    codeAction: CodeAction,
    token?: CancellationToken
  ): CodeAction | null | undefined | Promise<CodeAction | null | undefined>;
}

export interface DocumentSymbolProvider {
  provideDocumentSymbols(
    document: TextDocument,
    token?: CancellationToken
  ): DocumentSymbol[] | null | undefined | Promise<DocumentSymbol[] | null | undefined>;
}

export interface DocumentFormattingEditProvider {
  provideDocumentFormattingEdits(
    document: TextDocument,
    options: { tabSize: number; insertSpaces: boolean },
    token?: CancellationToken
  ):
    | { range: Range; newText: string }[]
    | null
    | undefined
    | Promise<{ range: Range; newText: string }[] | null | undefined>;
}

// Additional provider interfaces
export interface RenameProvider {
  provideRenameEdits(
    document: TextDocument,
    position: Position,
    newName: string,
    token?: CancellationToken
  ): WorkspaceEdit | null | undefined | Promise<WorkspaceEdit | null | undefined>;
  prepareRename?(
    document: TextDocument,
    position: Position,
    token?: CancellationToken
  ):
    | Range
    | { range: Range; placeholder: string }
    | null
    | undefined
    | Promise<Range | { range: Range; placeholder: string } | null | undefined>;
}

export interface SignatureHelpProvider {
  provideSignatureHelp(
    document: TextDocument,
    position: Position,
    token?: CancellationToken,
    context?: { triggerKind: number; triggerCharacter?: string }
  ): SignatureHelp | null | undefined | Promise<SignatureHelp | null | undefined>;
}

export interface CodeLensProvider {
  provideCodeLenses(document: TextDocument, token?: CancellationToken): CodeLens[];
  resolveCodeLens?(codeLens: CodeLens, token?: CancellationToken): CodeLens;
}

export interface DocumentLinkProvider {
  provideDocumentLinks(
    document: TextDocument,
    token?: CancellationToken
  ): DocumentLink[] | null | undefined | Promise<DocumentLink[] | null | undefined>;
  resolveDocumentLink?(
    link: DocumentLink,
    token?: CancellationToken
  ): DocumentLink | null | undefined | Promise<DocumentLink | null | undefined>;
}

export interface InlayHintProvider {
  provideInlayHints(
    document: TextDocument,
    range: Range,
    token?: CancellationToken
  ): InlayHint[] | null | undefined | Promise<InlayHint[] | null | undefined>;
  resolveInlayHint?(
    hint: InlayHint,
    token?: CancellationToken
  ): InlayHint | null | undefined | Promise<InlayHint | null | undefined>;
}

export interface InlineValuesProvider {
  onDidChangeInlineValues?: Event<unknown>;
  provideInlineValues(
    document: TextDocument,
    viewPort: Range,
    context: { frameId?: number; stoppedLocation?: Range } | undefined,
    token?: CancellationToken
  ):
    | import('./common').InlineValueText[]
    | import('./common').InlineValueVariableLookup[]
    | import('./common').InlineValueEvaluatableExpression[]
    | unknown[]
    | null
    | undefined
    | Promise<unknown[] | null | undefined>;
}

export interface DocumentPasteEditProvider {
  provideDocumentPasteEdits?(
    document: TextDocument,
    ranges: Range[],
    context: Record<string, unknown>,
    token?: CancellationToken
  ): unknown;
  provideDocumentDropEdits?(
    document: TextDocument,
    position: Position,
    context: Record<string, unknown>,
    token?: CancellationToken
  ): unknown;
  prepareDocumentPaste?(
    document: TextDocument,
    ranges: Range[],
    context: Record<string, unknown>,
    token?: CancellationToken
  ): unknown;
  provideDocumentPasteEditsMetadata?: unknown;
}

export interface DocumentColorProvider {
  provideDocumentColors(document: TextDocument, token?: CancellationToken): ColorInformation[];
  provideColorPresentations(
    color: Color,
    context: { document: TextDocument; range: Range },
    token?: CancellationToken
  ): ColorPresentation[];
}

export interface FoldingRangeProvider {
  provideFoldingRanges(
    document: TextDocument,
    context: { maxRanges?: number },
    token?: CancellationToken
  ): FoldingRange[];
}

export interface SelectionRangeProvider {
  provideSelectionRanges(
    document: TextDocument,
    positions: Position[],
    token?: CancellationToken
  ): SelectionRange[];
}

export interface CallHierarchyProvider {
  prepareCallHierarchy(
    document: TextDocument,
    position: Position,
    token?: CancellationToken
  ):
    | CallHierarchyItem
    | CallHierarchyItem[]
    | null
    | undefined
    | Promise<CallHierarchyItem | CallHierarchyItem[] | null | undefined>;
  provideCallHierarchyIncomingCalls(
    item: CallHierarchyItem,
    token?: CancellationToken
  ): { from: CallHierarchyItem; fromRanges: Range[] }[];
  provideCallHierarchyOutgoingCalls(
    item: CallHierarchyItem,
    token?: CancellationToken
  ): { to: CallHierarchyItem; fromRanges: Range[] }[];
}

export interface TypeHierarchyProvider {
  prepareTypeHierarchy(
    document: TextDocument,
    position: Position,
    token?: CancellationToken
  ):
    | TypeHierarchyItem
    | TypeHierarchyItem[]
    | null
    | undefined
    | Promise<TypeHierarchyItem | TypeHierarchyItem[] | null | undefined>;
  provideTypeHierarchySupertypes(
    item: TypeHierarchyItem,
    token?: CancellationToken
  ): TypeHierarchyItem[];
  provideTypeHierarchySubtypes(
    item: TypeHierarchyItem,
    token?: CancellationToken
  ): TypeHierarchyItem[];
}

export interface SemanticTokensLegend {
  tokenTypes: string[];
  tokenModifiers: string[];
}

export interface DocumentSemanticTokensProvider {
  provideDocumentSemanticTokens(
    document: TextDocument,
    token?: CancellationToken
  ): SemanticTokens | null | undefined | Promise<SemanticTokens | null | undefined>;
  provideDocumentSemanticTokensEdits?(
    document: TextDocument,
    previousResultId: string,
    token?: CancellationToken
  ):
    | SemanticTokens
    | { edits: { start: number; deleteCount: number; data?: number[] }[] }
    | null
    | undefined;
}

export interface InlineCompletionItemProvider {
  provideInlineCompletionItems(
    document: TextDocument,
    position: Position,
    context: { triggerKind: number; selectedCompletionInfo?: { range: Range; text: string } },
    token?: CancellationToken
  ):
    | InlineCompletionItem[]
    | InlineCompletionList
    | null
    | undefined
    | Promise<InlineCompletionItem[] | InlineCompletionList | null | undefined>;
}

export interface DocumentRangeFormattingEditProvider {
  provideDocumentRangeFormattingEdits(
    document: TextDocument,
    range: Range,
    options: { tabSize: number; insertSpaces: boolean },
    token?: CancellationToken
  ): { range: Range; newText: string }[];
}

export interface OnTypeFormattingEditProvider {
  provideOnTypeFormattingEdits(
    document: TextDocument,
    position: Position,
    ch: string,
    options: { tabSize: number; insertSpaces: boolean },
    token?: CancellationToken
  ): { range: Range; newText: string }[];
}

export interface WorkspaceSymbolProvider {
  provideWorkspaceSymbols(query: string, token?: CancellationToken): WorkspaceSymbol[];
  resolveWorkspaceSymbol?(symbol: WorkspaceSymbol, token?: CancellationToken): WorkspaceSymbol;
}

export interface DocumentHighlightProvider {
  provideDocumentHighlights(
    document: TextDocument,
    position: Position,
    token?: CancellationToken
  ): DocumentHighlight[];
}

export interface ImplementationProvider {
  provideImplementation(
    document: TextDocument,
    position: Position,
    token?: any
  ):
    | Definition
    | Definition[]
    | null
    | undefined
    | Promise<Definition | Definition[] | null | undefined>;
}

export interface TypeDefinitionProvider {
  provideTypeDefinition(
    document: TextDocument,
    position: Position,
    token?: any
  ):
    | Definition
    | Definition[]
    | null
    | undefined
    | Promise<Definition | Definition[] | null | undefined>;
}

export interface DeclarationProvider {
  provideDeclaration(
    document: TextDocument,
    position: Position,
    token?: any
  ):
    | Definition
    | Definition[]
    | null
    | undefined
    | Promise<Definition | Definition[] | null | undefined>;
}

export type IndentActionValue = 0 | 1 | 2 | 3;

export interface EnterAction {
  indentText: string;
  outdentText: string;
  appendText: string;
  removeText: number;
  indentAction: IndentActionValue;
}

export interface LanguageConfiguration {
  comments?: {
    lineComment?: string;
    blockComment?: [string, string];
  };
  brackets?: [string, string][];
  wordPattern?: RegExp;
  indentationRules?: {
    increaseIndentPattern: RegExp;
    decreaseIndentPattern: RegExp;
    unIndentedLinePattern?: RegExp;
  };
  onEnterRules?: {
    beforeText: RegExp;
    afterText?: RegExp;
    previousLineText?: RegExp;
    action: EnterAction;
  }[];
  autoClosingPairs?: {
    open: string;
    close: string;
    notIn?: string[];
  }[];
  surroundingPairs?: {
    open: string;
    close: string;
  }[];
  folding?: {
    offSide?: boolean;
    markers?: {
      start: RegExp;
      end: RegExp;
    };
  };
}

/**
 * LanguagesAPI manages language providers
 */
export class LanguagesAPI {
  private completionProviders = new Map<string, ProviderEntry<CompletionItemProvider>[]>();
  private hoverProviders = new Map<string, ProviderEntry<HoverProvider>[]>();
  private definitionProviders = new Map<string, ProviderEntry<DefinitionProvider>[]>();
  private referenceProviders = new Map<string, ProviderEntry<ReferenceProvider>[]>();
  private codeActionProviders = new Map<string, ProviderEntry<CodeActionProvider>[]>();
  private symbolProviders = new Map<string, ProviderEntry<DocumentSymbolProvider>[]>();
  private formattingProviders = new Map<string, ProviderEntry<DocumentFormattingEditProvider>[]>();
  private renameProviders = new Map<string, ProviderEntry<RenameProvider>[]>();
  private signatureHelpProviders = new Map<string, ProviderEntry<SignatureHelpProvider>[]>();
  private codeLensProviders = new Map<string, ProviderEntry<CodeLensProvider>[]>();
  private documentColorProviders = new Map<string, ProviderEntry<DocumentColorProvider>[]>();
  private foldingRangeProviders = new Map<string, ProviderEntry<FoldingRangeProvider>[]>();
  private selectionRangeProviders = new Map<string, ProviderEntry<SelectionRangeProvider>[]>();
  private workspaceSymbolProviders: WorkspaceSymbolProvider[] = [];
  private documentHighlightProviders = new Map<
    string,
    ProviderEntry<DocumentHighlightProvider>[]
  >();
  private rangeFormattingProviders = new Map<
    string,
    ProviderEntry<DocumentRangeFormattingEditProvider>[]
  >();
  private onTypeFormattingProviders = new Map<
    string,
    ProviderEntry<OnTypeFormattingEditProvider>[]
  >();
  private semanticTokensProviders = new Map<
    string,
    ProviderEntry<DocumentSemanticTokensProvider>[]
  >();
  private implementationProviders = new Map<string, ProviderEntry<ImplementationProvider>[]>();
  private typeDefinitionProviders = new Map<string, ProviderEntry<TypeDefinitionProvider>[]>();
  private declarationProviders = new Map<string, ProviderEntry<DeclarationProvider>[]>();
  private documentLinkProviders = new Map<string, ProviderEntry<DocumentLinkProvider>[]>();
  private inlineCompletionProviders = new Map<
    string,
    ProviderEntry<InlineCompletionItemProvider>[]
  >();
  private rangeSemanticTokensProviders = new Map<
    string,
    ProviderEntry<DocumentSemanticTokensProvider>[]
  >();
  private localProviders = new Map<string, { type: string; provider: any; dispose: () => void }>();
  private inlayHintProviders = new Map<string, ProviderEntry<InlayHintProvider>[]>();
  private inlineValueProviders = new Map<string, ProviderEntry<InlineValuesProvider>[]>();
  private documentPasteEditProviders = new Map<
    string,
    ProviderEntry<DocumentPasteEditProvider>[]
  >();
  private linkedEditingProviders = new Map<string, ProviderEntry<any>[]>();
  private diagnosticCollections = new Set<DiagnosticCollection>();
  private externalDiagnostics = new Map<string, Diagnostic[]>();
  private diagnosticChangeEmitter = new EventEmitter<{ uris: Uri[] }>();
  private dispatchRegistrar?: (
    command: string,
    handler: (...args: any[]) => any
  ) => { dispose(): void };
  private ownerProvider?: () => string;
  private documentResolver?: (uri: string) => Promise<TextDocument | undefined>;
  private providerCounter = 0;

  readonly onDidChangeDiagnostics = this.diagnosticChangeEmitter.event;

  constructor(private bridge: ExtensionHostBridge) {
    this.setupMessageHandlers();
    this.bridge.on('workspaceDiagnosticsChanged', (payload: unknown) => {
      this.applyWorkspaceDiagnostics(payload);
    });
  }

  setDispatchRegistrar(
    registrar: (command: string, handler: (...args: any[]) => any) => { dispose(): void }
  ): void {
    this.dispatchRegistrar = registrar;
  }

  setOwnerProvider(provider: () => string): void {
    this.ownerProvider = provider;
  }

  setDocumentResolver(resolver: (uri: string) => Promise<TextDocument | undefined>): void {
    this.documentResolver = resolver;
  }

  private nextProviderId(): string {
    this.providerCounter += 1;
    return `provider_${Date.now().toString(36)}_${this.providerCounter}`;
  }

  private registerProvider<T>(
    store: Map<string, ProviderEntry<T>[]>,
    selector: DocumentSelector | string | string[],
    provider: T,
    providerType: string,
    payload: Record<string, unknown>,
    methods: string[]
  ): { dispose(): void } {
    const languages = this.addProviders(store, selector, provider);
    const normalizedSelector = normalizeSelector(selector);
    const providerId = this.nextProviderId();
    const owner = this.ownerProvider?.() ?? '__core__';
    const disposables: Array<{ dispose(): void }> = [];
    if (this.dispatchRegistrar) {
      for (const method of methods) {
        disposables.push(
          this.dispatchRegistrar(`${providerId}.${method}`, (...args: any[]) =>
            this.invokeProvider(providerType, provider as any, method, args)
          )
        );
      }
    }
    const removeLocal = () => {
      this.removeProviders(store, languages, provider);
      for (const disposable of disposables.splice(0)) {
        try {
          disposable.dispose();
        } catch {}
      }
      this.localProviders.delete(providerId);
      void this.bridge
        .send('unregisterLanguageProvider', {
          providerId,
          owner,
          type: providerType,
        })
        .catch((error: unknown) => {
          console.warn(`[Languages] Failed to unregister ${providerType} provider:`, error);
        });
    };
    this.localProviders.set(providerId, {
      type: providerType,
      provider,
      dispose: removeLocal,
    });
    const messageType =
      providerType === 'codeAction'
        ? 'registerCodeActionsProvider'
        : `register${providerType[0].toUpperCase()}${providerType.slice(1)}Provider`;
    void this.bridge
      .send(messageType, {
        ...payload,
        providerId,
        owner,
        languages: normalizedSelector,
        selector: normalizedSelector,
      })
      .catch((error: unknown) => {
        console.error(`[Languages] Failed to register ${providerType} provider:`, error);
      });
    return { dispose: removeLocal };
  }

  private addProviders<T>(
    store: Map<string, ProviderEntry<T>[]>,
    selector: DocumentSelector | string | string[],
    provider: T
  ): string[] {
    const filters = normalizeSelector(selector);
    const languages = selectorToLanguagesArray(selector);
    for (const language of languages) {
      if (!store.has(language)) {
        store.set(language, []);
      }
      store.get(language)!.push({ provider, selector: filters });
    }
    return languages;
  }

  private removeProviders<T>(
    store: Map<string, ProviderEntry<T>[]>,
    languages: string[],
    provider: T
  ): void {
    for (const language of languages) {
      const entries = store.get(language);
      if (!entries) {
        continue;
      }

      const index = entries.findIndex((entry) => entry.provider === provider);
      if (index !== -1) {
        entries.splice(index, 1);
      }

      if (entries.length === 0) {
        store.delete(language);
      }
    }
  }

  private getProvidersForLanguage<T>(
    store: Map<string, ProviderEntry<T>[]>,
    languageId: string
  ): T[] {
    const entries = store.get(languageId) || [];
    return entries.map((entry) => entry.provider);
  }

  match(selector: DocumentSelector | string | string[], document: TextDocument): number {
    if (!document) return 0;
    const filters = normalizeSelector(selector);
    const languageId = document.languageId;
    const uri = document.uri;
    const uriString = uri?.toString?.() ?? '';
    const fsPath = uri?.fsPath ?? '';
    let score = 0;
    for (const filter of filters) {
      if (filter.language && filter.language !== '*' && filter.language !== languageId) continue;
      if (filter.scheme && filter.scheme !== uri?.scheme) continue;
      if (filter.pattern && !globMatchPath(filter.pattern, fsPath || uriString)) continue;
      score += 10;
      if (filter.language && filter.language === languageId) score += 5;
      if (filter.scheme) score += 2;
      if (filter.pattern) score += 1;
    }
    return score;
  }

  getLanguages(): string[] {
    const languages = new Set<string>(['plaintext']);
    const addKeys = (map: Map<string, unknown>) => {
      for (const key of map.keys()) languages.add(key);
    };
    addKeys(this.completionProviders);
    addKeys(this.hoverProviders);
    addKeys(this.definitionProviders);
    addKeys(this.symbolProviders);
    return Array.from(languages);
  }

  private serializeUri(value: unknown): string | undefined {
    if (value === undefined || value === null) return undefined;
    if (typeof value === 'string') return value;
    if (value instanceof Uri) return value.toString();
    if (Uri.isUri(value)) return (value as Uri).toString();
    const record = value as { fsPath?: unknown; path?: unknown; scheme?: unknown };
    if (typeof record.fsPath === 'string' && record.fsPath) {
      return Uri.file(record.fsPath).toString();
    }
    if (typeof record.path === 'string') {
      return Uri.from({
        scheme: typeof record.scheme === 'string' ? record.scheme : 'file',
        path: record.path,
      }).toString();
    }
    return undefined;
  }

  private serializeRange(range: unknown): any {
    if (!range) return undefined;
    const candidate = range as { start?: any; end?: any };
    if (!candidate.start || !candidate.end) return undefined;
    return {
      start: { line: candidate.start.line ?? 0, character: candidate.start.character ?? 0 },
      end: { line: candidate.end.line ?? 0, character: candidate.end.character ?? 0 },
    };
  }

  private serializeLocation(location: unknown): any {
    if (!location || typeof location !== 'object') return location;
    const value = location as {
      uri?: unknown;
      range?: unknown;
      targetUri?: unknown;
      targetRange?: unknown;
      targetSelectionRange?: unknown;
      originSelectionRange?: unknown;
    };
    const uri = this.serializeUri(value.uri ?? value.targetUri);
    const range = value.range ?? value.targetSelectionRange ?? value.targetRange;
    if (!uri) return undefined;
    return { uri, range: this.serializeRange(range) };
  }

  private serializeLocations(result: unknown): any {
    if (!result) return result;
    if (Array.isArray(result)) {
      return result.map((item) => this.serializeLocation(item)).filter(Boolean);
    }
    return this.serializeLocation(result);
  }

  private serializeTextEdits(result: unknown): any {
    if (!result) return result;
    if (!Array.isArray(result)) return result;
    return result.map((edit: any) => ({
      range: this.serializeRange(edit?.range),
      newText: edit?.newText ?? '',
    }));
  }

  private serializeWorkspaceEdit(edit: unknown): any {
    if (!edit || typeof edit !== 'object') return undefined;
    const workspaceEdit = edit as {
      entries?: () => IterableIterator<[any, any[]]>;
      changes?: Record<string, any[]>;
      getFileOperationEntries?: () => Array<{
        uri: any;
        type: string;
        options?: any;
        newUri?: any;
      }>;
    };
    const changes: Record<string, any[]> = {};
    if (typeof workspaceEdit.entries === 'function') {
      for (const [uri, edits] of workspaceEdit.entries()) {
        const uriString = this.serializeUri(uri);
        if (!uriString) continue;
        changes[uriString] = (edits || []).map((textEdit: any) => ({
          range: this.serializeRange(textEdit?.range),
          newText: textEdit?.newText ?? '',
        }));
      }
    } else if (workspaceEdit.changes && typeof workspaceEdit.changes === 'object') {
      for (const [uri, edits] of Object.entries(workspaceEdit.changes)) {
        changes[uri] = (edits || []).map((textEdit: any) => ({
          range: this.serializeRange(textEdit?.range),
          newText: textEdit?.newText ?? '',
        }));
      }
    }
    const fileOperations =
      typeof workspaceEdit.getFileOperationEntries === 'function'
        ? workspaceEdit.getFileOperationEntries().map((entry) => ({
            uri: this.serializeUri(entry.uri),
            type: entry.type,
            options: entry.options,
            newUri: entry.newUri ? this.serializeUri(entry.newUri) : undefined,
          }))
        : [];
    return { changes, fileOperations };
  }

  private serializeMarkdown(value: unknown): unknown {
    if (value === undefined || value === null) return undefined;
    if (typeof value === 'string') return value;
    if (typeof value === 'object' && typeof (value as any).value === 'string') {
      return (value as any).value;
    }
    return value;
  }

  private serializeDiagnostic(diagnostic: any): any {
    if (!diagnostic || typeof diagnostic !== 'object') return diagnostic;
    return {
      range: this.serializeRange(diagnostic.range),
      message: diagnostic.message ?? '',
      severity: diagnostic.severity ?? 0,
      code: diagnostic.code,
      source: diagnostic.source,
      relatedInformation: Array.isArray(diagnostic.relatedInformation)
        ? diagnostic.relatedInformation.map((info: any) => ({
            location: this.serializeLocation(info?.location),
            message: info?.message ?? '',
          }))
        : undefined,
    };
  }

  private serializeCodeAction(action: any): any {
    if (!action || typeof action !== 'object') return action;
    return {
      title: action?.title ?? '',
      kind:
        action?.kind && typeof action.kind === 'object' && typeof action.kind.value === 'string'
          ? action.kind.value
          : action?.kind,
      diagnostics: Array.isArray(action?.diagnostics)
        ? action.diagnostics.map((diagnostic: any) => this.serializeDiagnostic(diagnostic))
        : undefined,
      edit: this.serializeWorkspaceEdit(action?.edit),
      command: action?.command,
      isPreferred: action?.isPreferred,
      disabled: action?.disabled,
      data: action?.data,
    };
  }

  private serializeInlayHintLabelPart(part: any): any {
    if (typeof part === 'string') return { label: part };
    return {
      label: part?.label ?? part?.value ?? '',
      tooltip: this.serializeMarkdown(part?.tooltip),
      command: part?.command,
      location: part?.location ? this.serializeLocation(part.location) : undefined,
    };
  }

  private serializeInlayHint(hint: any): any {
    if (!hint) return hint;
    return {
      position: hint.position
        ? {
            line: hint.position.line ?? 0,
            character: hint.position.character ?? 0,
          }
        : undefined,
      label:
        typeof hint.label === 'string'
          ? hint.label
          : Array.isArray(hint.label)
            ? hint.label.map((part: any) => this.serializeInlayHintLabelPart(part))
            : '',
      kind: hint.kind,
      tooltip: this.serializeMarkdown(hint.tooltip),
      textEdits: this.serializeTextEdits(hint.textEdits),
      paddingLeft: hint.paddingLeft,
      paddingRight: hint.paddingRight,
    };
  }

  private serializeInlineValue(value: any): any {
    if (!value || typeof value !== 'object') return null;
    const range = this.serializeRange(value.range);
    if (!range) return null;
    if (typeof value.text === 'string') {
      return { type: 'text', range, text: value.text };
    }
    if ('variableName' in value) {
      return {
        type: 'variableLookup',
        range,
        variableName: value.variableName,
        caseSensitiveLookup: value.caseSensitiveLookup !== false,
      };
    }
    if ('expression' in value) {
      return { type: 'evaluatable', range, expression: value.expression };
    }
    return null;
  }

  private deserializeDiagnostic(raw: any): any {
    if (!raw || typeof raw !== 'object') return null;
    const range = asRange(raw.range ?? raw);
    return {
      range,
      message: typeof raw.message === 'string' ? raw.message : '',
      severity:
        typeof raw.severity === 'number'
          ? raw.severity > 4
            ? Math.max(0, Math.min(3, raw.severity - 1))
            : raw.severity
          : 0,
      code: raw.code,
      source: raw.source,
      relatedInformation: Array.isArray(raw.relatedInformation)
        ? raw.relatedInformation.map((info: any) => ({
            location: info?.location
              ? {
                  uri: info.location.uri,
                  range: asRange(info.location.range),
                }
              : undefined,
            message: info?.message ?? '',
          }))
        : undefined,
    };
  }

  private serializeDocumentSymbolNode(symbol: any): any {
    return {
      name: symbol?.name ?? '',
      detail: symbol?.detail ?? '',
      kind: symbol?.kind ?? 0,
      tags: symbol?.tags,
      range: this.serializeRange(symbol?.range),
      selectionRange: this.serializeRange(symbol?.selectionRange ?? symbol?.range),
      children: Array.isArray(symbol?.children)
        ? symbol.children.map((child: any) => this.serializeDocumentSymbolNode(child))
        : [],
    };
  }

  private serializeCompletionItem(item: any): any {
    if (!item) return item;
    const documentation =
      item.documentation && typeof item.documentation === 'object'
        ? item.documentation
        : item.documentation;
    const insertText =
      item.insertText && typeof item.insertText === 'object' && 'value' in item.insertText
        ? item.insertText.value
        : item.insertText;
    const textEdit = item.textEdit
      ? {
          range: this.serializeRange(item.textEdit.range),
          newText: item.textEdit.newText,
        }
      : undefined;
    return {
      label:
        item.label && typeof item.label === 'object'
          ? item.label.label ?? item.label.value ?? ''
          : item.label,
      kind: item.kind,
      detail: item.detail,
      documentation,
      sortText: item.sortText,
      filterText: item.filterText,
      insertText,
      range: this.serializeRange(item.range),
      textEdit,
      additionalTextEdits: this.serializeTextEdits(item.additionalTextEdits),
      command: item.command,
      tags: item.tags,
      insertTextRules: item.insertTextRules,
      commitCharacters: item.commitCharacters,
      preselect: item.preselect,
      keepWhitespace: item.keepWhitespace,
    };
  }

  private serializeSelectionRange(item: any): any[] {
    const chain: any[] = [];
    let current = item;
    let depth = 0;
    while (current && depth < 32) {
      if (current.range) {
        chain.push({ range: this.serializeRange(current.range) });
      } else if (current.start && current.end) {
        chain.push({ range: this.serializeRange(current) });
      }
      current = current.parent;
      depth += 1;
    }
    return chain;
  }

  private async resolveProviderDocument(uriValue: any): Promise<TextDocument> {
    const uriString = this.serializeUri(uriValue) ?? '';
    if (this.documentResolver && uriString) {
      const resolved = await this.documentResolver(uriString);
      if (resolved) return resolved;
    }
    if (uriString) {
      try {
        const opened = (await this.bridge.request('openTextDocument', { path: uriString })) as any;
        return this.createTextDocument(
          { ...opened, uri: opened?.uri ?? uriString },
          opened?.languageId
        );
      } catch (error) {
        throw new Error(
          `Unable to resolve document for provider request (${uriString}): ${
            error instanceof Error ? error.message : String(error)
          }`
        );
      }
    }
    throw new Error('Provider request is missing a document URI');
  }

  private async invokeProvider(
    providerType: string,
    provider: any,
    method: string,
    args: any[]
  ): Promise<any> {
    const tokenSource = new CancellationTokenSource();
    const token = tokenSource.token;
    try {
      if (providerType === 'workspaceSymbol') {
        if (method === 'resolveWorkspaceSymbol' && provider.resolveWorkspaceSymbol) {
          const symbol = args[0];
          const resolved = await provider.resolveWorkspaceSymbol(symbol, token);
          return this.serializeLocation(resolved);
        }
        const result = await provider.provideWorkspaceSymbols?.(args[0] ?? '', token);
        if (!result) return null;
        return result.map((symbol: any) => ({
          name: symbol?.name ?? '',
          kind: symbol?.kind ?? 0,
          containerName: symbol?.containerName,
          location: symbol?.location ? this.serializeLocation(symbol.location) : undefined,
        }));
      }

      const document = await this.resolveProviderDocument(args[0]);
      const position = asPosition(args[1]);
      const range = asRange(args[1]);
      const options = args[method === 'provideOnTypeFormattingEdits' ? 3 : method === 'provideDocumentRangeFormattingEdits' || method === 'provideRangeFormattingEdits' ? 2 : 1] || {};

      switch (providerType) {
        case 'completion': {
          const context = args[2];
          const result = await provider.provideCompletionItems(document, position, token, context);
          if (!result) return null;
          if (Array.isArray(result)) {
            return {
              isIncomplete: false,
              items: result.map((item: any) => this.serializeCompletionItem(item)),
            };
          }
          return {
            isIncomplete: Boolean(result.isIncomplete),
            items: Array.isArray(result.items)
              ? result.items.map((item: any) => this.serializeCompletionItem(item))
              : [],
          };
        }
        case 'hover': {
          const result = await provider.provideHover(document, position, token);
          if (!result) return null;
          const contents = Array.isArray(result.contents)
            ? result.contents.map((entry: any) =>
                typeof entry === 'string' ? entry : { value: entry?.value ?? String(entry) }
              )
            : typeof result.contents === 'string'
              ? result.contents
              : { value: result.contents?.value ?? '' };
          return {
            contents,
            range: this.serializeRange(result.range),
          };
        }
        case 'definition':
        case 'implementation':
        case 'typeDefinition':
        case 'declaration': {
          const callMethod: Record<string, string> = {
            definition: 'provideDefinition',
            implementation: 'provideImplementation',
            typeDefinition: 'provideTypeDefinition',
            declaration: 'provideDeclaration',
          };
          const result = await provider[callMethod[providerType]](document, position, token);
          return this.serializeLocations(result);
        }
        case 'references': {
          const result = await provider.provideReferences(
            document,
            position,
            { includeDeclaration: args[2]?.includeDeclaration ?? args[2] ?? true },
            token
          );
          return result ? this.serializeLocations(result) : null;
        }
        case 'documentHighlight': {
          const result = await provider.provideDocumentHighlights(document, position, token);
          if (!result) return null;
          return result.map((item: any) => ({
            range: this.serializeRange(item?.range),
            kind: item?.kind,
          }));
        }
        case 'codeAction': {
          if (method === 'resolveCodeAction') {
            if (typeof provider.resolveCodeAction !== 'function') {
              return this.serializeCodeAction(args[1]);
            }
            const raw = args[1] ?? {};
            const action = new CodeAction(raw.title ?? '', raw.kind);
            action.edit = raw.edit;
            action.command = raw.command;
            action.diagnostics = raw.diagnostics;
            action.isPreferred = raw.isPreferred;
            action.disabled = raw.disabled;
            action.data = raw.data;
            const resolved = await provider.resolveCodeAction(action, token);
            return this.serializeCodeAction(resolved ?? action);
          }
          const diagnostics = Array.isArray(args[2]?.diagnostics)
            ? args[2].diagnostics
                .map((diagnostic: any) => this.deserializeDiagnostic(diagnostic))
                .filter(Boolean)
            : [];
          const context: { diagnostics: any[]; only?: string; triggerKind?: number } = {
            diagnostics,
          };
          if (typeof args[2]?.only === 'string') context.only = args[2].only;
          if (typeof args[2]?.triggerKind === 'number') context.triggerKind = args[2].triggerKind;
          const result = await provider.provideCodeActions(
            document,
            asRange(args[1]),
            context,
            token
          );
          if (!result) return [];
          return result.map((action: any) => this.serializeCodeAction(action));
        }
        case 'documentSymbol': {
          const result = await provider.provideDocumentSymbols(document, token);
          if (!result) return null;
          return result.map((symbol: any) => this.serializeDocumentSymbolNode(symbol));
        }
        case 'formatting': {
          const result = await provider.provideDocumentFormattingEdits(
            document,
            {
              tabSize: options.tabSize ?? 4,
              insertSpaces: options.insertSpaces ?? true,
            },
            token
          );
          return result ? this.serializeTextEdits(result) : null;
        }
        case 'rangeFormatting': {
          const result = await provider.provideDocumentRangeFormattingEdits(
            document,
            asRange(args[1]),
            { tabSize: options.tabSize ?? 4, insertSpaces: options.insertSpaces ?? true },
            token
          );
          return result ? this.serializeTextEdits(result) : null;
        }
        case 'onTypeFormatting': {
          const result = await provider.provideOnTypeFormattingEdits(
            document,
            asPosition(args[1]),
            args[2] ?? '',
            { tabSize: options.tabSize ?? 4, insertSpaces: options.insertSpaces ?? true },
            token
          );
          return result ? this.serializeTextEdits(result) : null;
        }
        case 'rename': {
          if (method === 'prepareRename') {
            if (typeof provider.prepareRename !== 'function') return null;
            const result = await provider.prepareRename(document, asPosition(args[1]), token);
            if (!result) return null;
            if (result.range) {
              return {
                range: this.serializeRange(result.range),
                placeholder: result.placeholder ?? '',
              };
            }
            return { range: this.serializeRange(result), placeholder: '' };
          }
          const result = await provider.provideRenameEdits(
            document,
            asPosition(args[1]),
            args[2] ?? '',
            token
          );
          return this.serializeWorkspaceEdit(result);
        }
        case 'signatureHelp': {
          const result = await provider.provideSignatureHelp(
            document,
            asPosition(args[1]),
            token,
            args[2]
          );
          if (!result) return null;
          return {
            signatures: (result.signatures || []).map((signature: any) => ({
              label: signature?.label ?? '',
              documentation: signature?.documentation,
              parameters: (signature?.parameters || []).map((parameter: any) => ({
                label: parameter?.label,
                documentation: parameter?.documentation,
              })),
              activeParameter: signature?.activeParameter,
            })),
            activeSignature: result.activeSignature ?? 0,
            activeParameter: result.activeParameter ?? 0,
          };
        }
        case 'codeLens': {
          if (method === 'resolveCodeLens') {
            if (typeof provider.resolveCodeLens !== 'function') {
              return {
                range: this.serializeRange(args[1]?.range),
                command: args[1]?.command,
                isResolved: args[1]?.isResolved,
              };
            }
            const result = await provider.resolveCodeLens(args[1], token);
            return {
              range: this.serializeRange(result?.range),
              command: result?.command,
              isResolved: result?.isResolved,
            };
          }
          const result = await provider.provideCodeLenses(document, token);
          if (!result) return null;
          return result.map((lens: any) => ({
            range: this.serializeRange(lens?.range),
            command: lens?.command,
            isResolved: lens?.isResolved,
          }));
        }
        case 'documentLink': {
          if (method === 'resolveDocumentLink') {
            const raw = args[1] ?? {};
            if (typeof provider.resolveDocumentLink !== 'function') return raw;
            const targetUri = raw.target ? Uri.parse(String(raw.target)) : undefined;
            const link = new DocumentLink(asRange(raw.range), targetUri);
            link.tooltip = raw.tooltip;
            link.data = raw.data;
            const result = await provider.resolveDocumentLink(link, token);
            return {
              range: this.serializeRange(result?.range),
              target: this.serializeUri(result?.target),
              tooltip: result?.tooltip,
              data: result?.data,
            };
          }
          const result = await provider.provideDocumentLinks(document, token);
          if (!result) return null;
          return result.map((link: any) => ({
            range: this.serializeRange(link?.range),
            target: this.serializeUri(link?.target),
            tooltip: link?.tooltip,
            data: link?.data,
          }));
        }
        case 'inlayHints': {
          if (method === 'resolveInlayHint') {
            const raw = args[1] ?? {};
            if (typeof provider.resolveInlayHint !== 'function') return this.serializeInlayHint(raw);
            const hint = new InlayHint(
              asPosition(raw.position),
              raw.label ?? '',
              raw.kind
            );
            hint.tooltip = raw.tooltip;
            hint.paddingLeft = raw.paddingLeft;
            hint.paddingRight = raw.paddingRight;
            hint.textEdits = raw.textEdits;
            const resolved = await provider.resolveInlayHint(hint, token);
            return this.serializeInlayHint(resolved ?? hint);
          }
          const result = await provider.provideInlayHints(
            document,
            asRange(args[1]),
            token
          );
          if (!result) return null;
          return result.map((hint: any) => this.serializeInlayHint(hint));
        }
        case 'inlineValues': {
          if (typeof provider.provideInlineValues !== 'function') return null;
          const context = args[2] && typeof args[2] === 'object' ? args[2] : {};
          if (context.stoppedLocation) {
            context.stoppedLocation = asRange(context.stoppedLocation);
          }
          const result = await provider.provideInlineValues(
            document,
            asRange(args[1]),
            context,
            token
          );
          if (!result) return null;
          return result
            .map((value: any) => this.serializeInlineValue(value))
            .filter(Boolean);
        }
        case 'documentPasteEdit': {
          if (method === 'provideDocumentPasteEdits') {
            if (typeof provider.provideDocumentPasteEdits !== 'function') return [];
            const ranges = Array.isArray(args[1]) ? args[1].map((range: any) => asRange(range)) : [];
            const result = await provider.provideDocumentPasteEdits(
              document,
              ranges,
              args[2] ?? {},
              token
            );
            return result ?? [];
          }
          if (method === 'provideDocumentDropEdits') {
            if (typeof provider.provideDocumentDropEdits !== 'function') return [];
            const result = await provider.provideDocumentDropEdits(
              document,
              asPosition(args[1]),
              args[2] ?? {},
              token
            );
            return result ?? [];
          }
          if (method === 'prepareDocumentPaste') {
            if (typeof provider.prepareDocumentPaste !== 'function') return null;
            const ranges = Array.isArray(args[1]) ? args[1].map((range: any) => asRange(range)) : [];
            const result = await provider.prepareDocumentPaste(
              document,
              ranges,
              args[2] ?? {},
              token
            );
            return result ?? null;
          }
          return null;
        }
        case 'foldingRange': {
          const result = await provider.provideFoldingRanges(document, {}, token);
          if (!result) return null;
          return result.map((item: any) => ({
            startLine: item?.startLine ?? item?.start ?? 0,
            endLine: item?.endLine ?? item?.end ?? 0,
            kind: item?.kind,
          }));
        }
        case 'selectionRange': {
          const positions = Array.isArray(args[1]) ? args[1] : [args[1]];
          const plainPositions = positions.map((item: any) => asPosition(item));
          const result = await provider.provideSelectionRanges(document, plainPositions, token);
          if (!result) return null;
          return result.map((entry: any) => this.serializeSelectionRange(entry));
        }
        case 'semanticTokens':
        case 'rangeSemanticTokens': {
          if (method === 'provideDocumentSemanticTokensEdits' || method === 'provideDocumentRangeSemanticTokensEdits') {
            if (typeof provider.provideDocumentSemanticTokensEdits === 'function') {
              const result = await provider.provideDocumentSemanticTokensEdits(
                document,
                args[1] ?? '',
                token
              );
              if (!result) return null;
              if (Array.isArray(result.data)) {
                return { resultId: result.resultId, data: Array.from(result.data) };
              }
              return result;
            }
          }
          if (method === 'provideDocumentRangeSemanticTokens' && typeof provider.provideDocumentRangeSemanticTokens === 'function') {
            const result = await provider.provideDocumentRangeSemanticTokens(
              document,
              asRange(args[1]),
              token
            );
            if (!result) return null;
            return { resultId: result.resultId, data: Array.from(result.data || []) };
          }
          const result = await provider.provideDocumentSemanticTokens(document, token);
          if (!result) return null;
          return { resultId: result.resultId, data: Array.from(result.data || []) };
        }
        case 'color': {
          if (method === 'provideColorPresentations') {
            const context = args[1] || {};
            const colorValue = context.color ?? context;
            const color = new Color(
              Number(colorValue?.red ?? 0),
              Number(colorValue?.green ?? 0),
              Number(colorValue?.blue ?? 0),
              Number(colorValue?.alpha ?? 1)
            );
            const result = await provider.provideColorPresentations(
              color,
              { document, range: asRange(context.range) },
              token
            );
            if (!result) return [];
            return result.map((presentation: any) => ({
              label: presentation?.label ?? '',
              textEdit: presentation?.textEdit
                ? {
                    range: this.serializeRange(presentation.textEdit.range),
                    newText: presentation.textEdit.newText,
                  }
                : undefined,
              additionalTextEdits: this.serializeTextEdits(presentation?.additionalTextEdits),
            }));
          }
          const result = await provider.provideDocumentColors(document, token);
          if (!result) return [];
          return result.map((item: any) => ({
            range: this.serializeRange(item?.range),
            color: {
              red: item?.color?.red ?? 0,
              green: item?.color?.green ?? 0,
              blue: item?.color?.blue ?? 0,
              alpha: item?.color?.alpha ?? 1,
            },
          }));
        }
        case 'linkedEditingRange': {
          if (typeof provider.provideLinkedEditingRanges !== 'function') return null;
          const result = await provider.provideLinkedEditingRanges(document, position, token);
          if (!result) return null;
          return {
            ranges: (result.ranges || []).map((item: any) => this.serializeRange(item)),
            wordPattern: result.wordPattern ? String(result.wordPattern) : undefined,
          };
        }
        case 'inlineCompletion': {
          const context = args[2] || { triggerKind: 1 };
          const result = await provider.provideInlineCompletionItems(
            document,
            position,
            context,
            token
          );
          if (!result) return null;
          const items = Array.isArray(result) ? result : result.items || [];
          return {
            items: items.map((item: any) => ({
              insertText:
                item?.insertText && typeof item.insertText === 'object'
                  ? item.insertText.value
                  : item?.insertText ?? '',
              range: this.serializeRange(item?.range),
              filterText: item?.filterText,
              command: item?.command,
            })),
          };
        }
        default:
          throw new Error(`Unsupported provider type: ${providerType}`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[Languages] Provider ${providerType}.${method} failed: ${message}`);
      throw error;
    } finally {
      tokenSource.dispose();
    }
  }

  private createTextDocument(rawDocument: any, languageId: string): TextDocument {
    const rawUri = rawDocument?.uri;
    const uriString = typeof rawUri === 'string' ? rawUri : rawUri?.fsPath || rawUri?.path || '';
    const fsPath = uriString.replace(/^file:\/\//, '');

    return new TextDocument(
      this.bridge,
      {
        path: rawUri?.path || fsPath,
        fsPath,
        scheme: rawUri?.scheme || 'file',
      },
      fsPath,
      rawDocument?.languageId || languageId || 'plaintext',
      rawDocument?.version || 1,
      rawDocument?.text || '',
      Boolean(rawDocument?.isDirty),
      Boolean(rawDocument?.isClosed),
      rawDocument?.eol || 1
    );
  }

  private createPosition(rawPosition: any): Position {
    return new Position(rawPosition?.line || 0, rawPosition?.character || 0);
  }

  private createRange(rawRange: any): Range {
    return new Range(this.createPosition(rawRange?.start), this.createPosition(rawRange?.end));
  }

  private async getDocumentFromRequest(data: any): Promise<TextDocument> {
    const document = data?.document || {};
    if (typeof document.text === 'string') {
      return this.createTextDocument(document, data?.languageId);
    }

    const rawUri = document.uri;
    const uriString =
      typeof rawUri === 'string' ? rawUri : rawUri?.fsPath || rawUri?.path || data?.uri || '';

    if (!uriString) {
      return this.createTextDocument(document, data?.languageId);
    }

    try {
      const opened = (await this.bridge.request('openTextDocument', { path: uriString })) as any;
      return this.createTextDocument(
        {
          ...document,
          ...opened,
          uri: opened?.uri || uriString,
          languageId: opened?.languageId || data?.languageId,
          text: opened?.text || document.text || '',
        },
        data?.languageId
      );
    } catch {
      return this.createTextDocument(document, data?.languageId);
    }
  }

  private setupMessageHandlers(): void {
    // Handle requests from main process to trigger providers

    // Completion provider
    this.bridge.on('provideCompletion', async (data: any) => {
      const providers = this.getProvidersForLanguage(this.completionProviders, data.languageId);
      const results: CompletionItem[] = [];
      const document = await this.getDocumentFromRequest(data);
      const position = this.createPosition(data.position);

      for (const provider of providers) {
        try {
          const result = await provider.provideCompletionItems(
            document,
            position,
            data.token,
            data.context
          );

          if (Array.isArray(result)) {
            results.push(...result);
          } else if (result && 'items' in result) {
            results.push(...result.items);
          }
        } catch (error) {
          console.error('[Languages] Completion provider error:', error);
        }
      }

      this.bridge.send('completionResult', { requestId: data.requestId, items: results });
    });

    // Hover provider
    this.bridge.on('provideHover', async (data: any, respond: Function) => {
      const providers = this.getProvidersForLanguage(this.hoverProviders, data.languageId);
      const document = await this.getDocumentFromRequest(data);
      const position = this.createPosition(data.position);

      for (const provider of providers) {
        try {
          const result = await provider.provideHover(document, position, data.token);

          if (result) {
            respond({
              contents: result.contents,
              range: result.range,
            });
            return;
          }
        } catch (error) {
          console.error('[Languages] Hover provider error:', error);
        }
      }

      respond(null);
    });

    // Definition provider
    this.bridge.on('provideDefinition', async (data: any, respond: Function) => {
      const providers = this.getProvidersForLanguage(this.definitionProviders, data.languageId);
      const document = await this.getDocumentFromRequest(data);
      const position = this.createPosition(data.position);

      for (const provider of providers) {
        try {
          const result = await provider.provideDefinition(document, position, data.token);

          if (result) {
            // Normalize result to array
            const definitions = Array.isArray(result) ? result : [result];
            respond({
              definitions: definitions.map((d) => ({
                uri: d.uri,
                range: d.range,
              })),
            });
            return;
          }
        } catch (error) {
          console.error('[Languages] Definition provider error:', error);
        }
      }

      respond({ definitions: [] });
    });

    this.bridge.on('provideImplementation', async (data: any, respond: Function) => {
      const providers = this.getProvidersForLanguage(this.implementationProviders, data.languageId);
      const document = await this.getDocumentFromRequest(data);
      const position = this.createPosition(data.position);

      for (const provider of providers) {
        try {
          const result = await provider.provideImplementation(document, position, data.token);
          if (result) {
            const definitions = Array.isArray(result) ? result : [result];
            respond(definitions.map((d) => ({ uri: d.uri, range: d.range })));
            return;
          }
        } catch (error) {
          console.error('[Languages] Implementation provider error:', error);
        }
      }

      respond([]);
    });

    this.bridge.on('provideTypeDefinition', async (data: any, respond: Function) => {
      const providers = this.getProvidersForLanguage(this.typeDefinitionProviders, data.languageId);
      const document = await this.getDocumentFromRequest(data);
      const position = this.createPosition(data.position);

      for (const provider of providers) {
        try {
          const result = await provider.provideTypeDefinition(document, position, data.token);
          if (result) {
            const definitions = Array.isArray(result) ? result : [result];
            respond(definitions.map((d) => ({ uri: d.uri, range: d.range })));
            return;
          }
        } catch (error) {
          console.error('[Languages] Type definition provider error:', error);
        }
      }

      respond([]);
    });

    this.bridge.on('provideDeclaration', async (data: any, respond: Function) => {
      const providers = this.getProvidersForLanguage(this.declarationProviders, data.languageId);
      const document = await this.getDocumentFromRequest(data);
      const position = this.createPosition(data.position);

      for (const provider of providers) {
        try {
          const result = await provider.provideDeclaration(document, position, data.token);
          if (result) {
            const definitions = Array.isArray(result) ? result : [result];
            respond(definitions.map((d) => ({ uri: d.uri, range: d.range })));
            return;
          }
        } catch (error) {
          console.error('[Languages] Declaration provider error:', error);
        }
      }

      respond([]);
    });

    // Reference provider
    this.bridge.on('provideReferences', async (data: any, respond: Function) => {
      const providers = this.getProvidersForLanguage(this.referenceProviders, data.languageId);
      const document = await this.getDocumentFromRequest(data);
      const position = this.createPosition(data.position);

      for (const provider of providers) {
        try {
          const result = await provider.provideReferences(
            document,
            position,
            { includeDeclaration: data.includeDeclaration ?? true },
            data.token
          );

          if (result) {
            respond({
              references: result.map((r) => ({
                uri: r.uri,
                range: r.range,
              })),
            });
            return;
          }
        } catch (error) {
          console.error('[Languages] Reference provider error:', error);
        }
      }

      respond({ references: [] });
    });

    // Code action provider
    this.bridge.on('provideCodeActions', async (data: any, respond: Function) => {
      const providers = this.getProvidersForLanguage(this.codeActionProviders, data.languageId);
      const allActions: CodeAction[] = [];
      const document = await this.getDocumentFromRequest(data);
      const range = this.createRange(data.range);

      for (const provider of providers) {
        try {
          const result = await provider.provideCodeActions(
            document,
            range,
            { diagnostics: data.diagnostics || [] },
            data.token
          );

          if (result) {
            allActions.push(...result);
          }
        } catch (error) {
          console.error('[Languages] Code action provider error:', error);
        }
      }

      respond({
        actions: allActions.map((a) => ({
          title: a.title,
          kind: a.kind,
          edit: a.edit,
          command: a.command,
          isPreferred: a.isPreferred,
        })),
      });
    });

    // Document symbol provider
    this.bridge.on('provideDocumentSymbols', async (data: any, respond: Function) => {
      const providers = this.getProvidersForLanguage(this.symbolProviders, data.languageId);
      const document = await this.getDocumentFromRequest(data);

      for (const provider of providers) {
        try {
          const result = await provider.provideDocumentSymbols(document, data.token);

          if (result) {
            respond({
              symbols: result.map((s) => this.serializeDocumentSymbol(s)),
            });
            return;
          }
        } catch (error) {
          console.error('[Languages] Document symbol provider error:', error);
        }
      }

      respond({ symbols: [] });
    });

    // Document formatting provider
    this.bridge.on('provideDocumentFormatting', async (data: any, respond: Function) => {
      const providers = this.getProvidersForLanguage(this.formattingProviders, data.languageId);
      const document = await this.getDocumentFromRequest(data);

      for (const provider of providers) {
        try {
          const result = await provider.provideDocumentFormattingEdits(
            document,
            {
              tabSize: data.options?.tabSize || 4,
              insertSpaces: data.options?.insertSpaces ?? true,
            },
            data.token
          );

          if (result) {
            respond({
              edits: result.map((e) => ({
                range: e.range,
                newText: e.newText,
              })),
            });
            return;
          }
        } catch (error) {
          console.error('[Languages] Formatting provider error:', error);
        }
      }

      respond({ edits: [] });
    });

    this.bridge.on('provideSignatureHelp', async (data: any, respond: Function) => {
      const providers = this.getProvidersForLanguage(this.signatureHelpProviders, data.languageId);
      const document = await this.getDocumentFromRequest(data);
      const position = this.createPosition(data.position);

      for (const provider of providers) {
        try {
          const result = await provider.provideSignatureHelp(
            document,
            position,
            data.token,
            data.context
          );
          if (result) {
            respond(result);
            return;
          }
        } catch (error) {
          console.error('[Languages] Signature help provider error:', error);
        }
      }

      respond(null);
    });

    this.bridge.on('provideRename', async (data: any, respond: Function) => {
      const providers = this.getProvidersForLanguage(this.renameProviders, data.languageId);
      const document = await this.getDocumentFromRequest(data);
      const position = this.createPosition(data.position);

      for (const provider of providers) {
        try {
          const result = await provider.provideRenameEdits(
            document,
            position,
            data.newName,
            data.token
          );
          if (result) {
            respond(result);
            return;
          }
        } catch (error) {
          console.error('[Languages] Rename provider error:', error);
        }
      }

      respond(null);
    });

    this.bridge.on('prepareRename', async (data: any, respond: Function) => {
      const providers = this.getProvidersForLanguage(this.renameProviders, data.languageId);
      const document = await this.getDocumentFromRequest(data);
      const position = this.createPosition(data.position);

      for (const provider of providers) {
        if (!provider.prepareRename) {
          continue;
        }

        try {
          const result = await provider.prepareRename(document, position, data.token);
          if (result) {
            respond(result);
            return;
          }
        } catch (error) {
          console.error('[Languages] Prepare rename provider error:', error);
        }
      }

      respond(null);
    });

    this.bridge.on('provideCodeLenses', async (data: any, respond: Function) => {
      const providers = this.getProvidersForLanguage(this.codeLensProviders, data.languageId);
      const document = await this.getDocumentFromRequest(data);
      const lenses: any[] = [];

      for (const provider of providers) {
        try {
          const result = await provider.provideCodeLenses(document, data.token);
          if (Array.isArray(result)) {
            lenses.push(...result);
          }
        } catch (error) {
          console.error('[Languages] Code lens provider error:', error);
        }
      }

      respond(lenses);
    });

    this.bridge.on('provideDocumentLinks', async (data: any, respond: Function) => {
      const providers = this.getProvidersForLanguage(this.documentLinkProviders, data.languageId);
      const document = await this.getDocumentFromRequest(data);
      const links: any[] = [];

      for (const provider of providers) {
        try {
          const result = await provider.provideDocumentLinks(document, data.token);
          if (Array.isArray(result)) {
            links.push(...result);
          }
        } catch (error) {
          console.error('[Languages] Document link provider error:', error);
        }
      }

      respond(links);
    });

    this.bridge.on('provideDocumentHighlights', async (data: any, respond: Function) => {
      const providers = this.getProvidersForLanguage(
        this.documentHighlightProviders,
        data.languageId
      );
      const document = await this.getDocumentFromRequest(data);
      const position = this.createPosition(data.position);

      for (const provider of providers) {
        try {
          const result = await provider.provideDocumentHighlights(document, position, data.token);
          if (result) {
            respond(result);
            return;
          }
        } catch (error) {
          console.error('[Languages] Document highlight provider error:', error);
        }
      }

      respond([]);
    });

    this.bridge.on('provideFoldingRanges', async (data: any, respond: Function) => {
      const providers = this.getProvidersForLanguage(this.foldingRangeProviders, data.languageId);
      const document = await this.getDocumentFromRequest(data);

      for (const provider of providers) {
        try {
          const result = await provider.provideFoldingRanges(
            document,
            data.context || {},
            data.token
          );
          if (result) {
            respond(result);
            return;
          }
        } catch (error) {
          console.error('[Languages] Folding range provider error:', error);
        }
      }

      respond([]);
    });

    this.bridge.on('provideSelectionRanges', async (data: any, respond: Function) => {
      const providers = this.getProvidersForLanguage(this.selectionRangeProviders, data.languageId);
      const document = await this.getDocumentFromRequest(data);
      const positions = (data.positions || []).map((position: any) =>
        this.createPosition(position)
      );

      for (const provider of providers) {
        try {
          const result = await provider.provideSelectionRanges(document, positions, data.token);
          if (result) {
            respond(result);
            return;
          }
        } catch (error) {
          console.error('[Languages] Selection range provider error:', error);
        }
      }

      respond([]);
    });

    this.bridge.on('provideWorkspaceSymbols', async (data: any, respond: Function) => {
      for (const provider of this.workspaceSymbolProviders) {
        try {
          const result = await provider.provideWorkspaceSymbols(data.query || '', data.token);
          if (result) {
            respond(result);
            return;
          }
        } catch (error) {
          console.error('[Languages] Workspace symbol provider error:', error);
        }
      }

      respond([]);
    });

    this.bridge.on('provideRangeFormatting', async (data: any, respond: Function) => {
      const providers = this.getProvidersForLanguage(
        this.rangeFormattingProviders,
        data.languageId
      );
      const document = await this.getDocumentFromRequest(data);
      const range = this.createRange(data.range);

      for (const provider of providers) {
        try {
          const result = await provider.provideDocumentRangeFormattingEdits(
            document,
            range,
            data.options || {},
            data.token
          );
          if (result) {
            respond(result);
            return;
          }
        } catch (error) {
          console.error('[Languages] Range formatting provider error:', error);
        }
      }

      respond([]);
    });

    this.bridge.on('provideOnTypeFormatting', async (data: any, respond: Function) => {
      const providers = this.getProvidersForLanguage(
        this.onTypeFormattingProviders,
        data.languageId
      );
      const document = await this.getDocumentFromRequest(data);
      const position = this.createPosition(data.position);

      for (const provider of providers) {
        try {
          const result = await provider.provideOnTypeFormattingEdits(
            document,
            position,
            data.ch || '',
            data.options || {},
            data.token
          );
          if (result) {
            respond(result);
            return;
          }
        } catch (error) {
          console.error('[Languages] On-type formatting provider error:', error);
        }
      }

      respond([]);
    });

    this.bridge.on('provideInlineCompletionItems', async (data: any, respond: Function) => {
      const providers = this.getProvidersForLanguage(
        this.inlineCompletionProviders,
        data.languageId
      );
      const document = await this.getDocumentFromRequest(data);
      const position = this.createPosition(data.position);

      for (const provider of providers) {
        try {
          const result = await provider.provideInlineCompletionItems(
            document,
            position,
            data.context || {},
            data.token
          );
          if (result) {
            respond(result);
            return;
          }
        } catch (error) {
          console.error('[Languages] Inline completion provider error:', error);
        }
      }

      respond(null);
    });

    this.bridge.on('provideSemanticTokens', async (data: any, respond: Function) => {
      const providers = this.getProvidersForLanguage(this.semanticTokensProviders, data.languageId);
      const document = await this.getDocumentFromRequest(data);

      for (const provider of providers) {
        try {
          const result = await provider.provideDocumentSemanticTokens(document, data.token);
          if (result) {
            respond(result);
            return;
          }
        } catch (error) {
          console.error('[Languages] Semantic tokens provider error:', error);
        }
      }

      respond(null);
    });

    this.bridge.on('provideDocumentColors', async (data: any, respond: Function) => {
      const providers = this.getProvidersForLanguage(this.documentColorProviders, data.languageId);
      const document = await this.getDocumentFromRequest(data);

      for (const provider of providers) {
        try {
          const result = await provider.provideDocumentColors(document, data.token);
          if (result) {
            respond(result);
            return;
          }
        } catch (error) {
          console.error('[Languages] Document colors provider error:', error);
        }
      }

      respond([]);
    });

    this.bridge.on('provideColorPresentations', async (data: any, respond: Function) => {
      const providers = this.getProvidersForLanguage(this.documentColorProviders, data.languageId);

      for (const provider of providers) {
        try {
          const result = await provider.provideColorPresentations(
            data.color,
            data.context,
            data.token
          );
          if (result) {
            respond(result);
            return;
          }
        } catch (error) {
          console.error('[Languages] Color presentations provider error:', error);
        }
      }

      respond([]);
    });
  }

  /**
   * Serialize a DocumentSymbol to plain object (including children)
   */
  private serializeDocumentSymbol(symbol: DocumentSymbol): any {
    return {
      name: symbol.name,
      detail: symbol.detail,
      kind: symbol.kind,
      range: symbol.range,
      selectionRange: symbol.selectionRange,
      children: symbol.children?.map((c) => this.serializeDocumentSymbol(c)) || [],
    };
  }

  registerCompletionItemProvider(
    selector: DocumentSelector | string | string[],
    provider: CompletionItemProvider,
    ...triggerCharacters: string[]
  ): { dispose(): void } {
    return this.registerProvider(
      this.completionProviders,
      selector,
      provider,
      'completion',
      { triggerCharacters },
      ['provideCompletionItems']
    );
  }

  registerHoverProvider(
    selector: DocumentSelector | string | string[],
    provider: HoverProvider
  ): { dispose(): void } {
    return this.registerProvider(
      this.hoverProviders,
      selector,
      provider,
      'hover',
      {},
      ['provideHover']
    );
  }

  registerDefinitionProvider(
    selector: DocumentSelector | string | string[],
    provider: DefinitionProvider
  ): { dispose(): void } {
    return this.registerProvider(
      this.definitionProviders,
      selector,
      provider,
      'definition',
      {},
      ['provideDefinition']
    );
  }

  registerReferenceProvider(
    selector: DocumentSelector | string | string[],
    provider: ReferenceProvider
  ): { dispose(): void } {
    return this.registerProvider(
      this.referenceProviders,
      selector,
      provider,
      'references',
      {},
      ['provideReferences']
    );
  }

  registerCodeActionsProvider(
    selector: DocumentSelector | string | string[],
    provider: CodeActionProvider,
    metadata?: any
  ): { dispose(): void } {
    return this.registerProvider(
      this.codeActionProviders,
      selector,
      provider,
      'codeAction',
      { metadata: normalizeCodeActionMetadata(metadata) },
      ['provideCodeActions', 'resolveCodeAction']
    );
  }

  registerDocumentSymbolProvider(
    selector: DocumentSelector | string | string[],
    provider: DocumentSymbolProvider
  ): { dispose(): void } {
    return this.registerProvider(
      this.symbolProviders,
      selector,
      provider,
      'documentSymbol',
      {},
      ['provideDocumentSymbols']
    );
  }

  registerDocumentFormattingEditProvider(
    selector: DocumentSelector | string | string[],
    provider: DocumentFormattingEditProvider
  ): { dispose(): void } {
    return this.registerProvider(
      this.formattingProviders,
      selector,
      provider,
      'formatting',
      {},
      ['provideDocumentFormattingEdits']
    );
  }

  // Diagnostics collection
  createDiagnosticCollection(name?: string): DiagnosticCollection {
    const collection = new DiagnosticCollection(this.bridge, name, (uri) => {
      if (uri) {
        this.diagnosticChangeEmitter.fire({ uris: [Uri.parse(uri)] });
      } else {
        const uris: Uri[] = [];
        for (const item of this.diagnosticCollections) {
          item.forEach((entryUri) => {
            uris.push(entryUri instanceof Uri ? entryUri : Uri.parse(String(entryUri)));
          });
        }
        this.diagnosticChangeEmitter.fire({ uris });
      }
    });
    this.diagnosticCollections.add(collection);
    const originalDispose = collection.dispose.bind(collection);
    collection.dispose = () => {
      this.diagnosticCollections.delete(collection);
      originalDispose();
    };
    return collection;
  }

  private diagnosticKey(diagnostic: any): string {
    const range = diagnostic?.range;
    const code =
      diagnostic?.code && typeof diagnostic.code === 'object'
        ? diagnostic.code.value
        : diagnostic?.code;
    return [
      range?.start?.line ?? 0,
      range?.start?.character ?? 0,
      range?.end?.line ?? 0,
      range?.end?.character ?? 0,
      diagnostic?.severity ?? 0,
      diagnostic?.message ?? '',
      diagnostic?.source ?? '',
      code ?? '',
    ].join('|');
  }

  private mergeDiagnostics(diagnostics: Diagnostic[]): Diagnostic[] {
    const merged: Diagnostic[] = [];
    const seen = new Set<string>();
    for (const diagnostic of diagnostics) {
      const key = this.diagnosticKey(diagnostic);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(diagnostic);
    }
    return merged;
  }

  private applyWorkspaceDiagnostics(payload: unknown): void {
    const record =
      payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
    if (!record) return;
    const rawUpdates = Array.isArray(record.updates)
      ? record.updates
      : typeof record.uri === 'string'
        ? [record]
        : [];
    const changedUris = new Set<string>();
    for (const rawUpdate of rawUpdates) {
      const update =
        rawUpdate && typeof rawUpdate === 'object'
          ? (rawUpdate as Record<string, unknown>)
          : null;
      if (!update || typeof update.uri !== 'string' || !update.uri) continue;
      const key = DiagnosticCollection.uriKey(update.uri);
      const diagnostics = Array.isArray(update.diagnostics)
        ? (update.diagnostics as Diagnostic[])
        : [];
      if (diagnostics.length === 0) {
        this.externalDiagnostics.delete(key);
      } else {
        this.externalDiagnostics.set(key, diagnostics);
      }
      changedUris.add(key);
    }
    if (changedUris.size > 0) {
      this.diagnosticChangeEmitter.fire({
        uris: Array.from(changedUris).map((uri) => Uri.parse(uri)),
      });
    }
  }

  getDiagnostics(uri?: string | Uri | { fsPath?: string; path?: string }): Diagnostic[] {
    if (uri !== undefined) {
      const key = DiagnosticCollection.uriKey(uri);
      const diagnostics: Diagnostic[] = [];
      for (const collection of this.diagnosticCollections) {
        const entries = collection.get(key);
        if (entries) {
          diagnostics.push(...entries);
        }
      }
      const external = this.externalDiagnostics.get(key);
      if (external) diagnostics.push(...external);
      return this.mergeDiagnostics(diagnostics);
    }
    const byUri = new Map<string, Diagnostic[]>();
    for (const collection of this.diagnosticCollections) {
      collection.forEach((entryUri, diagnostics) => {
        const key = entryUri.toString();
        const entries = byUri.get(key) ?? [];
        entries.push(...diagnostics);
        byUri.set(key, entries);
      });
    }
    for (const [key, diagnostics] of this.externalDiagnostics) {
      const entries = byUri.get(key) ?? [];
      entries.push(...diagnostics);
      byUri.set(key, entries);
    }
    const all: Diagnostic[] = [];
    for (const diagnostics of byUri.values()) {
      all.push(...this.mergeDiagnostics(diagnostics));
    }
    return all;
  }

  // Additional Language Providers
  registerRenameProvider(
    selector: DocumentSelector | string | string[],
    provider: RenameProvider
  ): { dispose(): void } {
    return this.registerProvider(
      this.renameProviders,
      selector,
      provider,
      'rename',
      { prepareProvider: Boolean(provider.prepareRename) },
      ['provideRenameEdits', 'prepareRename']
    );
  }

  registerSignatureHelpProvider(
    selector: DocumentSelector | string | string[],
    provider: SignatureHelpProvider,
    ...triggerCharacters: string[]
  ): { dispose(): void } {
    return this.registerProvider(
      this.signatureHelpProviders,
      selector,
      provider,
      'signatureHelp',
      { triggerCharacters },
      ['provideSignatureHelp']
    );
  }

  registerCodeLensProvider(
    selector: DocumentSelector | string | string[],
    provider: CodeLensProvider
  ): { dispose(): void } {
    return this.registerProvider(
      this.codeLensProviders,
      selector,
      provider,
      'codeLens',
      {},
      ['provideCodeLenses', 'resolveCodeLens']
    );
  }

  registerDocumentLinkProvider(
    selector: DocumentSelector | string | string[],
    provider: DocumentLinkProvider
  ): { dispose(): void } {
    return this.registerProvider(
      this.documentLinkProviders,
      selector,
      provider,
      'documentLink',
      {},
      ['provideDocumentLinks', 'resolveDocumentLink']
    );
  }

  registerColorProvider(
    selector: DocumentSelector | string | string[],
    provider: DocumentColorProvider
  ): { dispose(): void } {
    return this.registerProvider(
      this.documentColorProviders,
      selector,
      provider,
      'color',
      {},
      ['provideDocumentColors', 'provideColorPresentations']
    );
  }

  registerFoldingRangeProvider(
    selector: DocumentSelector | string | string[],
    provider: FoldingRangeProvider
  ): { dispose(): void } {
    return this.registerProvider(
      this.foldingRangeProviders,
      selector,
      provider,
      'foldingRange',
      {},
      ['provideFoldingRanges']
    );
  }

  registerSelectionRangeProvider(
    selector: DocumentSelector | string | string[],
    provider: SelectionRangeProvider
  ): { dispose(): void } {
    return this.registerProvider(
      this.selectionRangeProviders,
      selector,
      provider,
      'selectionRange',
      {},
      ['provideSelectionRanges']
    );
  }

  registerCallHierarchyProvider(
    selector: DocumentSelector | string | string[],
    provider: CallHierarchyProvider
  ): { dispose(): void } {
    this.bridge.send('registerCallHierarchyProvider', { selector });
    return { dispose: () => {} };
  }

  registerTypeHierarchyProvider(
    selector: DocumentSelector | string | string[],
    provider: TypeHierarchyProvider
  ): { dispose(): void } {
    this.bridge.send('registerTypeHierarchyProvider', { selector });
    return { dispose: () => {} };
  }

  registerDocumentSemanticTokensProvider(
    selector: DocumentSelector | string | string[],
    provider: DocumentSemanticTokensProvider,
    legend: SemanticTokensLegend
  ): { dispose(): void } {
    return this.registerProvider(
      this.semanticTokensProviders,
      selector,
      provider,
      'semanticTokens',
      { legend, metadata: { tokenTypes: legend?.tokenTypes, tokenModifiers: legend?.tokenModifiers } },
      ['provideDocumentSemanticTokens', 'provideDocumentSemanticTokensEdits']
    );
  }

  registerDocumentRangeSemanticTokensProvider(
    selector: DocumentSelector | string | string[],
    provider: DocumentSemanticTokensProvider & {
      provideDocumentRangeSemanticTokens?: (document: TextDocument, range: Range, token?: any) => any;
    },
    legend: SemanticTokensLegend
  ): { dispose(): void } {
    return this.registerProvider(
      this.rangeSemanticTokensProviders,
      selector,
      provider,
      'rangeSemanticTokens',
      { legend, metadata: { tokenTypes: legend?.tokenTypes, tokenModifiers: legend?.tokenModifiers } },
      ['provideDocumentRangeSemanticTokens']
    );
  }

  registerInlineCompletionItemProvider(
    selector: DocumentSelector | string | string[],
    provider: InlineCompletionItemProvider
  ): { dispose(): void } {
    return this.registerProvider(
      this.inlineCompletionProviders,
      selector,
      provider,
      'inlineCompletion',
      {},
      ['provideInlineCompletionItems']
    );
  }

  registerDocumentRangeFormattingEditProvider(
    selector: DocumentSelector | string | string[],
    provider: DocumentRangeFormattingEditProvider
  ): { dispose(): void } {
    return this.registerProvider(
      this.rangeFormattingProviders,
      selector,
      provider,
      'rangeFormatting',
      {},
      ['provideDocumentRangeFormattingEdits']
    );
  }

  registerOnTypeFormattingEditProvider(
    selector: DocumentSelector | string | string[],
    provider: OnTypeFormattingEditProvider,
    firstTriggerCharacter: string,
    ...moreTriggerCharacters: string[]
  ): { dispose(): void } {
    return this.registerProvider(
      this.onTypeFormattingProviders,
      selector,
      provider,
      'onTypeFormatting',
      { triggerCharacters: [firstTriggerCharacter, ...moreTriggerCharacters] },
      ['provideOnTypeFormattingEdits']
    );
  }

  registerWorkspaceSymbolProvider(provider: WorkspaceSymbolProvider): { dispose(): void } {
    this.workspaceSymbolProviders.push(provider);
    const providerId = this.nextProviderId();
    const owner = this.ownerProvider?.() ?? '__core__';
    const disposables: Array<{ dispose(): void }> = [];
    if (this.dispatchRegistrar) {
      disposables.push(
        this.dispatchRegistrar(`${providerId}.provideWorkspaceSymbols`, (...args: any[]) =>
          this.invokeProvider('workspaceSymbol', provider, 'provideWorkspaceSymbols', args)
        )
      );
    }
    void this.bridge
      .send('registerWorkspaceSymbolProvider', {
        providerId,
        owner,
        languages: [],
        selector: [],
      })
      .catch((error: unknown) => {
        console.error('[Languages] Failed to register workspace symbol provider:', error);
      });
    return {
      dispose: () => {
        this.workspaceSymbolProviders = this.workspaceSymbolProviders.filter(
          (entry) => entry !== provider
        );
        for (const disposable of disposables.splice(0)) {
          try {
            disposable.dispose();
          } catch {}
        }
        void this.bridge
          .send('unregisterLanguageProvider', {
            providerId,
            owner,
            type: 'workspaceSymbol',
          })
          .catch((error: unknown) => {
            console.warn('[Languages] Failed to unregister workspace symbol provider:', error);
          });
      },
    };
  }

  registerDocumentHighlightProvider(
    selector: DocumentSelector | string | string[],
    provider: DocumentHighlightProvider
  ): { dispose(): void } {
    return this.registerProvider(
      this.documentHighlightProviders,
      selector,
      provider,
      'documentHighlight',
      {},
      ['provideDocumentHighlights']
    );
  }

  registerImplementationProvider(
    selector: DocumentSelector | string | string[],
    provider: ImplementationProvider
  ): { dispose(): void } {
    return this.registerProvider(
      this.implementationProviders,
      selector,
      provider,
      'implementation',
      {},
      ['provideImplementation']
    );
  }

  registerTypeDefinitionProvider(
    selector: DocumentSelector | string | string[],
    provider: TypeDefinitionProvider
  ): { dispose(): void } {
    return this.registerProvider(
      this.typeDefinitionProviders,
      selector,
      provider,
      'typeDefinition',
      {},
      ['provideTypeDefinition']
    );
  }

  registerDeclarationProvider(
    selector: DocumentSelector | string | string[],
    provider: DeclarationProvider
  ): { dispose(): void } {
    return this.registerProvider(
      this.declarationProviders,
      selector,
      provider,
      'declaration',
      {},
      ['provideDeclaration']
    );
  }

  registerLinkedEditingRangeProvider(
    selector: DocumentSelector | string | string[],
    provider: any
  ): { dispose(): void } {
    return this.registerProvider(
      this.linkedEditingProviders,
      selector,
      provider,
      'linkedEditingRange',
      {},
      ['provideLinkedEditingRanges']
    );
  }

  registerInlayHintsProvider(
    selector: DocumentSelector | string | string[],
    provider: InlayHintProvider
  ): { dispose(): void } {
    return this.registerProvider(
      this.inlayHintProviders,
      selector,
      provider,
      'inlayHints',
      {},
      ['provideInlayHints', 'resolveInlayHint']
    );
  }

  registerInlineValuesProvider(
    selector: DocumentSelector | string | string[],
    provider: InlineValuesProvider
  ): { dispose(): void } {
    return this.registerProvider(
      this.inlineValueProviders,
      selector,
      provider,
      'inlineValues',
      {},
      ['provideInlineValues']
    );
  }

  registerDocumentPasteEditProvider(
    selector: DocumentSelector | string | string[],
    provider: DocumentPasteEditProvider,
    metadata?: any
  ): { dispose(): void } {
    return this.registerProvider(
      this.documentPasteEditProviders,
      selector,
      provider,
      'documentPasteEdit',
      { metadata },
      ['provideDocumentPasteEdits', 'provideDocumentDropEdits', 'prepareDocumentPaste']
    );
  }

  setLanguageConfiguration(
    language: string,
    configuration: LanguageConfiguration
  ): { dispose(): void } {
    this.bridge.send('setLanguageConfiguration', { language, configuration });
    return { dispose: () => {} };
  }

  async setTextDocumentLanguage(
    document: TextDocument,
    languageId: string
  ): Promise<TextDocument> {
    if (document) {
      document.languageId = languageId;
    }
    return document;
  }

  createLanguageStatusItem(
    id: string,
    selector: DocumentSelector | string | string[]
  ): LanguageStatusItem {
    const item = new LanguageStatusItem(id, id);
    return item;
  }
}

/**
 * DiagnosticCollection for managing diagnostics
 */
export class DiagnosticCollection {
  private diagnostics = new Map<string, Diagnostic[]>();

  constructor(
    private bridge: ExtensionHostBridge,
    private name?: string,
    private onChange?: (uri?: string) => void
  ) {}

  static uriKey(uri: string | Uri | { fsPath?: string; path?: string; scheme?: string }): string {
    if (typeof uri === 'string') {
      if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(uri)) {
        return Uri.parse(uri).toString();
      }
      return Uri.file(uri).toString();
    }
    if (uri instanceof Uri) return uri.toString();
    if (Uri.isUri(uri)) return (uri as Uri).toString();
    const record = uri as { fsPath?: string; path?: string; scheme?: string };
    if (record.fsPath) return Uri.file(record.fsPath).toString();
    if (record.path) {
      return Uri.from({ scheme: record.scheme || 'file', path: record.path }).toString();
    }
    return 'file:///';
  }

  set(uri: string | Uri | { path?: string; fsPath?: string }, diagnostics: Diagnostic[]): void {
    const uriStr = DiagnosticCollection.uriKey(uri);
    this.diagnostics.set(uriStr, diagnostics);
    this.bridge.send('updateDiagnostics', {
      collection: this.name,
      uri: uriStr,
      diagnostics,
    });
    this.onChange?.(uriStr);
  }

  delete(uri: string | Uri | { path?: string; fsPath?: string }): void {
    const uriStr = DiagnosticCollection.uriKey(uri);
    this.diagnostics.delete(uriStr);
    this.bridge.send('clearDiagnostics', {
      collection: this.name,
      uri: uriStr,
    });
    this.onChange?.(uriStr);
  }

  clear(): void {
    this.diagnostics.clear();
    this.bridge.send('clearAllDiagnostics', {
      collection: this.name,
    });
    this.onChange?.();
  }

  forEach(
    callback: (uri: Uri, diagnostics: Diagnostic[], collection: DiagnosticCollection) => void
  ): void {
    this.diagnostics.forEach((diagnostics, uri) => {
      callback(Uri.parse(uri), diagnostics, this);
    });
  }

  get(uri: string | Uri | { path?: string; fsPath?: string }): Diagnostic[] | undefined {
    const uriStr = typeof uri === 'string' ? uri : uri instanceof Uri ? uri.toString() : (uri as { fsPath?: string }).fsPath;
    return this.diagnostics.get(uriStr ?? '');
  }

  has(uri: string | Uri | { path?: string; fsPath?: string }): boolean {
    const uriStr = typeof uri === 'string' ? uri : uri instanceof Uri ? uri.toString() : (uri as { fsPath?: string }).fsPath;
    return this.diagnostics.has(uriStr ?? '');
  }

  dispose(): void {
    this.clear();
    this.diagnostics.clear();
  }
}
