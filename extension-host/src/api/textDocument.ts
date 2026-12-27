import * as nodeFs from 'fs';
import { ExtensionHostBridge } from '../bridge';
import { Uri } from './uri';

export class Position {
  constructor(
    public readonly line: number,
    public readonly character: number
  ) {}

  isEqual(other: Position): boolean {
    return this.line === other.line && this.character === other.character;
  }

  isBefore(other: Position): boolean {
    return this.line < other.line || (this.line === other.line && this.character < other.character);
  }

  isAfter(other: Position): boolean {
    return this.line > other.line || (this.line === other.line && this.character > other.character);
  }

  isBeforeOrEqual(other: Position): boolean {
    return this.isBefore(other) || this.isEqual(other);
  }

  isAfterOrEqual(other: Position): boolean {
    return this.isAfter(other) || this.isEqual(other);
  }

  compareTo(other: Position): number {
    if (this.line < other.line) return -1;
    if (this.line > other.line) return 1;
    if (this.character < other.character) return -1;
    if (this.character > other.character) return 1;
    return 0;
  }

  translate(lineDelta: number, characterDelta?: number): Position;
  translate(change: { lineDelta?: number; characterDelta?: number }): Position;
  translate(
    lineDeltaOrChange: number | { lineDelta?: number; characterDelta?: number },
    characterDelta?: number
  ): Position {
    if (typeof lineDeltaOrChange === 'number') {
      return new Position(this.line + lineDeltaOrChange, this.character + (characterDelta ?? 0));
    }
    return new Position(
      this.line + (lineDeltaOrChange.lineDelta ?? 0),
      this.character + (lineDeltaOrChange.characterDelta ?? 0)
    );
  }

  with(line?: number, character?: number): Position;
  with(change: { line?: number; character?: number }): Position;
  with(
    lineOrChange?: number | { line?: number; character?: number },
    character?: number
  ): Position {
    if (typeof lineOrChange === 'number') {
      return new Position(lineOrChange, character ?? this.character);
    }
    if (lineOrChange && typeof lineOrChange === 'object') {
      return new Position(lineOrChange.line ?? this.line, lineOrChange.character ?? this.character);
    }
    return new Position(this.line, this.character);
  }
}

export class Range {
  public readonly start: Position;
  public readonly end: Position;

  constructor(start: Position, end: Position);
  constructor(startLine: number, startCharacter: number, endLine: number, endCharacter: number);
  constructor(
    startOrStartLine: Position | number,
    endOrStartCharacter: Position | number,
    endLine?: number,
    endCharacter?: number
  ) {
    if (startOrStartLine instanceof Position && endOrStartCharacter instanceof Position) {
      this.start = startOrStartLine;
      this.end = endOrStartCharacter;
    } else if (typeof startOrStartLine === 'number' && typeof endOrStartCharacter === 'number') {
      this.start = new Position(startOrStartLine, endOrStartCharacter);
      this.end = new Position(endLine ?? 0, endCharacter ?? 0);
    } else {
      throw new Error('Invalid Range constructor arguments');
    }
  }

  isEmpty(): boolean {
    return this.start.isEqual(this.end);
  }

  isSingleLine(): boolean {
    return this.start.line === this.end.line;
  }

  contains(positionOrRange: Position | Range): boolean {
    if (positionOrRange instanceof Position) {
      return positionOrRange.isAfterOrEqual(this.start) && positionOrRange.isBeforeOrEqual(this.end);
    }
    return this.contains(positionOrRange.start) && this.contains(positionOrRange.end);
  }

  isEqual(other: Range): boolean {
    return this.start.isEqual(other.start) && this.end.isEqual(other.end);
  }

  intersection(other: Range): Range | undefined {
    const start = this.start.isAfter(other.start) ? this.start : other.start;
    const end = this.end.isBefore(other.end) ? this.end : other.end;
    if (start.isAfter(end)) {
      return undefined;
    }
    return new Range(start, end);
  }

  union(other: Range): Range {
    const start = this.start.isBefore(other.start) ? this.start : other.start;
    const end = this.end.isAfter(other.end) ? this.end : other.end;
    return new Range(start, end);
  }

  with(start?: Position, end?: Position): Range;
  with(change: { start?: Position; end?: Position }): Range;
  with(startOrChange?: Position | { start?: Position; end?: Position }, end?: Position): Range {
    if (startOrChange instanceof Position) {
      return new Range(startOrChange, end ?? this.end);
    }
    if (startOrChange && typeof startOrChange === 'object') {
      return new Range(startOrChange.start ?? this.start, startOrChange.end ?? this.end);
    }
    return new Range(this.start, this.end);
  }
}

export function asPosition(value: unknown, fallbackLine = 0, fallbackCharacter = 0): Position {
  const candidate = value as { line?: unknown; character?: unknown } | null | undefined;
  const line =
    candidate && typeof candidate.line === 'number' && Number.isFinite(candidate.line)
      ? Math.max(0, candidate.line)
      : fallbackLine;
  const character =
    candidate && typeof candidate.character === 'number' && Number.isFinite(candidate.character)
      ? Math.max(0, candidate.character)
      : fallbackCharacter;
  return new Position(line, character);
}

export function asRange(value: unknown, fallback?: Range): Range {
  const candidate = value as { start?: unknown; end?: unknown } | null | undefined;
  if (candidate && candidate.start && candidate.end) {
    return new Range(asPosition(candidate.start), asPosition(candidate.end));
  }
  if (candidate && 'line' in candidate) {
    const position = asPosition(candidate);
    return new Range(position, position);
  }
  return fallback ?? new Range(0, 0, 0, 0);
}

export class TextLine {
  readonly lineNumber: number;
  readonly text: string;
  readonly range: Range;
  readonly rangeIncludingLineBreak: Range;
  readonly firstNonWhitespaceCharacterIndex: number;
  readonly isEmptyOrWhitespace: boolean;

  constructor(lineNumber: number, text: string, isLastLine: boolean) {
    this.lineNumber = lineNumber;
    this.text = text;
    this.range = new Range(lineNumber, 0, lineNumber, text.length);
    this.rangeIncludingLineBreak = isLastLine
      ? new Range(lineNumber, 0, lineNumber, text.length)
      : new Range(lineNumber, 0, lineNumber + 1, 0);
    const trimmed = text.trimStart();
    this.firstNonWhitespaceCharacterIndex = text.length - trimmed.length;
    this.isEmptyOrWhitespace = trimmed.length === 0;
  }
}

export class TextDocumentContentChangeEvent {
  readonly range?: Range;
  readonly rangeOffset?: number;
  readonly rangeLength?: number;
  readonly text: string;

  constructor(text: string, range?: Range, rangeOffset?: number, rangeLength?: number) {
    this.text = text;
    this.range = range;
    this.rangeOffset = rangeOffset;
    this.rangeLength = rangeLength;
  }
}

interface LineInfo {
  lines: string[];
  starts: number[];
  ends: number[];
}

function computeLineInfo(text: string): LineInfo {
  const lines: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  let lineStart = 0;
  const newline = /\r\n|\r|\n/g;
  let match: RegExpExecArray | null;
  while ((match = newline.exec(text)) !== null) {
    starts.push(lineStart);
    ends.push(match.index);
    lines.push(text.slice(lineStart, match.index));
    lineStart = match.index + match[0].length;
  }
  starts.push(lineStart);
  ends.push(text.length);
  lines.push(text.slice(lineStart));
  return { lines, starts, ends };
}

export class TextDocument {
  readonly uri: Uri;
  readonly fileName: string;
  readonly isUntitled: boolean;
  languageId: string;
  version: number;
  isDirty: boolean;
  isClosed: boolean;
  eol: number;
  private _text: string;
  private readonly bridge: ExtensionHostBridge;

  constructor(
    bridge: ExtensionHostBridge,
    uri: Uri | string | { scheme?: string; path?: string; fsPath?: string },
    fileName: string,
    languageId: string,
    version: number,
    text: string,
    isDirty: boolean = false,
    isClosed: boolean = false,
    eol: number = 1
  ) {
    this.bridge = bridge;
    this.uri = TextDocument.coerceUri(uri);
    this.fileName = fileName || (this.uri.scheme === 'file' ? this.uri.fsPath : this.uri.path);
    this.isUntitled = this.uri.scheme !== 'file';
    this.languageId = languageId;
    this.version = version;
    this._text = typeof text === 'string' ? text : '';
    this.isDirty = isDirty;
    this.isClosed = isClosed;
    this.eol = eol === 2 || this._text.includes('\r\n') ? 2 : 1;
  }

  static coerceUri(value: unknown): Uri {
    if (value instanceof Uri) return value;
    if (Uri.isUri(value)) {
      const candidate = value as Uri;
      return Uri.from({
        scheme: candidate.scheme,
        authority: candidate.authority,
        path: candidate.path,
        query: candidate.query,
        fragment: candidate.fragment,
      });
    }
    if (typeof value === 'string') {
      if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(value)) {
        return Uri.parse(value);
      }
      return Uri.file(value);
    }
    const record = (value || {}) as { scheme?: unknown; path?: unknown; fsPath?: unknown };
    if (typeof record.scheme === 'string' && typeof record.path === 'string') {
      return Uri.from({
        scheme: record.scheme,
        path: record.path,
      });
    }
    if (typeof record.fsPath === 'string') return Uri.file(record.fsPath);
    if (typeof record.path === 'string') return Uri.file(record.path);
    return Uri.file('');
  }

  get lineCount(): number {
    return computeLineInfo(this._text).lines.length;
  }

  get lineTexts(): string[] {
    return computeLineInfo(this._text).lines;
  }

  lineAt(lineOrPosition: number | Position): TextLine {
    const info = computeLineInfo(this._text);
    const lineNumber =
      typeof lineOrPosition === 'number' ? lineOrPosition : lineOrPosition.line;
    if (lineNumber < 0 || lineNumber >= info.lines.length) {
      throw new Error(`Line number ${lineNumber} is out of range`);
    }
    return new TextLine(lineNumber, info.lines[lineNumber], lineNumber === info.lines.length - 1);
  }

  offsetAt(position: Position): number {
    const info = computeLineInfo(this._text);
    const probed = this.validatePosition(position);
    const line = Math.max(0, Math.min(probed.line, info.lines.length - 1));
    const character = Math.max(
      0,
      Math.min(probed.character, info.lines[line]?.length ?? 0)
    );
    return info.starts[line] + character;
  }

  positionAt(offset: number): Position {
    const info = computeLineInfo(this._text);
    const clamped = Math.max(0, Math.min(Number.isFinite(offset) ? offset : 0, this._text.length));
    let lineIndex = info.starts.length - 1;
    for (let index = 0; index < info.starts.length; index += 1) {
      if (info.starts[index] <= clamped) {
        lineIndex = index;
      } else {
        break;
      }
    }
    const lineStart = info.starts[lineIndex];
    const lineLength = info.ends[lineIndex] - lineStart;
    const character = Math.max(0, Math.min(clamped - lineStart, lineLength));
    return new Position(lineIndex, character);
  }

  getText(range?: Range): string {
    if (!range) {
      return this._text;
    }
    const startOffset = this.offsetAt(range.start);
    const endOffset = this.offsetAt(range.end);
    return this._text.substring(Math.min(startOffset, endOffset), Math.max(startOffset, endOffset));
  }

  getWordRangeAtPosition(position: Position, regex?: RegExp): Range | undefined {
    const validated = this.validatePosition(position);
    const line = this.lineAt(validated.line);
    const text = line.text;
    if (!text) return undefined;
    const defaultPattern =
      /(-?\d*\.\d\w*)|([^\`\~\!\@\#\%\^\&\*\(\)\-\=\+\[\{\]\}\\\|\;\:\'\"\,\.\<\>\/\?\s]+)/g;
    let pattern: RegExp;
    if (regex instanceof RegExp) {
      const flags = regex.global ? regex.flags : `${regex.flags}g`;
      pattern = new RegExp(regex.source, flags);
    } else {
      pattern = new RegExp(defaultPattern.source, defaultPattern.flags);
    }
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      if (match[0].length === 0) {
        pattern.lastIndex += 1;
        continue;
      }
      const start = match.index;
      const end = start + match[0].length;
      if (start <= validated.character && validated.character <= end) {
        return new Range(validated.line, start, validated.line, end);
      }
      if (start > validated.character) {
        break;
      }
    }
    return undefined;
  }

  validateRange(range: Range): Range {
    const start = this.validatePosition(range.start);
    const end = this.validatePosition(range.end);
    return start.isAfter(end) ? new Range(end, start) : new Range(start, end);
  }

  validatePosition(position: Position): Position {
    const info = computeLineInfo(this._text);
    const line = Math.max(0, Math.min(Math.floor(position.line) || 0, info.lines.length - 1));
    const rawCharacter = Number.isFinite(position.character) ? Math.floor(position.character) : 0;
    const character = Math.max(0, Math.min(rawCharacter, info.lines[line].length));
    return new Position(line, character);
  }

  async save(): Promise<boolean> {
    if (this.uri.scheme !== 'file') {
      return false;
    }
    try {
      const result = (await this.bridge.request('saveDocument', {
        uri: this.uri.fsPath,
        content: this._text,
      })) as { success?: boolean; version?: number; content?: string } | null;
      if (result?.version) {
        this.version = result.version;
      }
      this.isDirty = false;
      return result?.success !== false;
    } catch (error) {
      console.error('[TextDocument] Save failed:', error);
      return false;
    }
  }

  updateContent(text: string, version?: number, markDirty?: boolean): void {
    this._text = text;
    if (typeof version === 'number' && Number.isFinite(version)) {
      this.version = version;
    } else {
      this.version += 1;
    }
    if (typeof markDirty === 'boolean') {
      this.isDirty = markDirty;
    }
  }

  setTextInternal(text: string): void {
    this._text = text;
  }

  get rawText(): string {
    return this._text;
  }

  applyContentChanges(
    changes: Array<{ range?: Range; text?: string }>
  ): TextDocumentContentChangeEvent[] {
    const normalized: TextDocumentContentChangeEvent[] = [];
    for (const change of changes) {
      const text = typeof change.text === 'string' ? change.text : '';
      if (change.range) {
        const range = this.validateRange(change.range);
        const offset = this.offsetAt(range.start);
        const endOffset = this.offsetAt(range.end);
        const rangeLength = Math.max(0, endOffset - offset);
        const before = this._text;
        this._text = `${before.slice(0, offset)}${text}${before.slice(endOffset)}`;
        normalized.push(new TextDocumentContentChangeEvent(text, range, offset, rangeLength));
      } else {
        this._text = text;
        normalized.push(new TextDocumentContentChangeEvent(text));
      }
    }
    return normalized;
  }
}

export interface OpenTextDocumentOptions {
  language?: string;
  content?: string;
}

export class TextDocumentAPI {
  private documents = new Map<string, TextDocument>();
  private contentProviderResolver?: (uri: Uri) => Promise<string | undefined> | string | undefined;

  constructor(private bridge: ExtensionHostBridge) {
    this.bridge.on('textDocumentOpened', (data: any) => this.handleOpened(data));
    this.bridge.on('textDocumentChanged', (data: any) => this.handleChanged(data));
    this.bridge.on('textDocumentSaved', (data: any) => this.handleSaved(data));
    this.bridge.on('textDocumentClosed', (data: any) => this.handleClosed(data));
  }

  setContentProviderResolver(
    resolver: (uri: Uri) => Promise<string | undefined> | string | undefined
  ): void {
    this.contentProviderResolver = resolver;
  }

  private normalizeUri(uriOrPath: unknown): Uri {
    if (uriOrPath instanceof Uri) return uriOrPath;
    if (Uri.isUri(uriOrPath)) return TextDocument.coerceUri(uriOrPath);
    if (typeof uriOrPath === 'string') {
      if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(uriOrPath)) {
        return Uri.parse(uriOrPath);
      }
      return Uri.file(uriOrPath);
    }
    const record = uriOrPath as { uri?: unknown; fsPath?: unknown; path?: unknown } | null;
    if (record?.uri) return this.normalizeUri(record.uri);
    if (record && (typeof record.fsPath === 'string' || typeof record.path === 'string')) {
      return TextDocument.coerceUri(record);
    }
    return Uri.file('');
  }

  private lookup(uri: Uri): TextDocument | undefined {
    const direct = this.documents.get(uri.toString());
    if (direct) return direct;
    const fallback = this.documents.get(uri.fsPath);
    if (fallback) return fallback;
    for (const document of this.documents.values()) {
      if (document.uri.fsPath === uri.fsPath) return document;
    }
    return undefined;
  }

  private createDocument(uri: Uri, data: any, options?: OpenTextDocumentOptions): TextDocument {
    const rawText =
      typeof options?.content === 'string'
        ? options.content
        : typeof data?.text === 'string'
          ? data.text
          : '';
    const eol = typeof data?.eol === 'number' ? data.eol : rawText.includes('\r\n') ? 2 : 1;
    return new TextDocument(
      this.bridge,
      uri,
      uri.scheme === 'file' ? uri.fsPath : uri.path,
      options?.language ||
        (typeof data?.languageId === 'string' && data.languageId) ||
        'plaintext',
      typeof data?.version === 'number' ? data.version : 1,
      rawText,
      Boolean(data?.isDirty),
      false,
      eol
    );
  }

  private updateDocument(document: TextDocument, data: any): void {
    if (typeof data?.text === 'string') {
      document.setTextInternal(data.text);
    }
    if (typeof data?.version === 'number') {
      document.version = data.version;
    } else if (typeof data?.text === 'string') {
      document.version += 1;
    }
    if (typeof data?.languageId === 'string' && data.languageId) {
      document.languageId = data.languageId;
    }
    if (typeof data?.isDirty === 'boolean') {
      document.isDirty = data.isDirty;
    }
    if (typeof data?.eol === 'number') {
      document.eol = data.eol;
    }
  }

  private normalizeChanges(data: any, previousText: string, previousDocument?: TextDocument): TextDocumentContentChangeEvent[] {
    const rawChanges = Array.isArray(data?.contentChanges) ? data.contentChanges : [];
    const changes: TextDocumentContentChangeEvent[] = [];
    for (const raw of rawChanges) {
      if (!raw || typeof raw !== 'object') continue;
      const text = typeof raw.text === 'string' ? raw.text : '';
      const range =
        raw.range && typeof raw.range === 'object'
          ? asRange({ start: raw.start ?? raw.range.start, end: raw.end ?? raw.range.end })
          : undefined;
      changes.push(
        new TextDocumentContentChangeEvent(
          text,
          range,
          typeof raw.rangeOffset === 'number' ? raw.rangeOffset : undefined,
          typeof raw.rangeLength === 'number' ? raw.rangeLength : undefined
        )
      );
    }
    if (changes.length === 0 && typeof data?.text === 'string' && data.text !== previousText) {
      const previousRange = previousDocument
        ? new Range(0, 0, previousDocument.lineCount - 1, previousDocument.lineAt(previousDocument.lineCount - 1).text.length)
        : undefined;
      changes.push(new TextDocumentContentChangeEvent(data.text, previousRange));
    }
    return changes;
  }

  private handleOpened(data: any): void {
    const raw = data?.uri ?? data?.path;
    if (!raw) return;
    const uri = this.normalizeUri(raw);
    let document = this.lookup(uri);
    let isNew = false;
    if (!document) {
      document = this.createDocument(uri, data);
      this.documents.set(uri.toString(), document);
      isNew = true;
    } else {
      this.updateDocument(document, data);
      document.isClosed = false;
    }
    if (isNew) {
      this.bridge.emit('workspaceTextDocumentOpened', document);
    }
  }

  private handleChanged(data: any): void {
    const raw = data?.uri ?? data?.document?.uri ?? data?.path;
    if (!raw) return;
    const uri = this.normalizeUri(raw);
    let document = this.lookup(uri);
    let isNew = false;
    if (!document) {
      document = this.createDocument(uri, data);
      this.documents.set(uri.toString(), document);
      isNew = true;
    }
    const previousText = document.rawText;
    const contentChanges = this.normalizeChanges(data, previousText, document);
    if (typeof data?.text === 'string') {
      this.updateDocument(document, data);
    } else if (contentChanges.length > 0) {
      document.applyContentChanges(contentChanges);
      if (typeof data?.version === 'number') {
        document.version = data.version;
      } else {
        document.version += 1;
      }
      if (typeof data?.isDirty === 'boolean') {
        document.isDirty = data.isDirty;
      }
    } else {
      this.updateDocument(document, data);
    }
    if (isNew) {
      this.bridge.emit('workspaceTextDocumentOpened', document);
    }
    this.bridge.emit('workspaceTextDocumentChanged', { document, contentChanges });
  }

  private handleSaved(data: any): void {
    const raw = data?.uri ?? data?.document?.uri ?? data?.path;
    if (!raw) return;
    const uri = this.normalizeUri(raw);
    let document = this.lookup(uri);
    if (!document) {
      document = this.createDocument(uri, data);
      this.documents.set(uri.toString(), document);
    } else {
      this.updateDocument(document, { ...data, isDirty: false });
    }
    document.isDirty = false;
    this.bridge.emit('workspaceTextDocumentSaved', document);
  }

  private handleClosed(data: any): void {
    const raw = data?.uri ?? data?.path;
    if (!raw) return;
    const uri = this.normalizeUri(raw);
    const document = this.lookup(uri);
    if (!document) return;
    document.isClosed = true;
    this.documents.delete(document.uri.toString());
    this.documents.delete(uri.toString());
    this.bridge.emit('workspaceTextDocumentClosed', document);
  }

  async openTextDocument(
    uriOrPath: string | Uri | { fsPath?: string; path?: string; uri?: unknown },
    options?: OpenTextDocumentOptions
  ): Promise<TextDocument> {
    const uri = this.normalizeUri(uriOrPath);
    const existing = this.lookup(uri);
    if (existing) {
      return existing;
    }

    if (uri.scheme === 'untitled') {
      const document = this.createDocument(uri, { languageId: options?.language }, options);
      this.documents.set(uri.toString(), document);
      this.bridge.emit('workspaceTextDocumentOpened', document);
      return document;
    }

    if (uri.scheme !== 'file') {
      let text: string | undefined = options?.content;
      if (text === undefined && this.contentProviderResolver) {
        text = await this.contentProviderResolver(uri);
      }
      if (text === undefined) {
        throw new Error(`Unable to open text document with scheme '${uri.scheme}': ${uri.toString()}`);
      }
      const document = this.createDocument(uri, { languageId: options?.language, text }, options);
      this.documents.set(uri.toString(), document);
      this.bridge.emit('workspaceTextDocumentOpened', document);
      return document;
    }

    let docData: any = null;
    let openError: unknown;
    try {
      docData = await this.bridge.request('openTextDocument', { path: uri.fsPath });
    } catch (error) {
      openError = error;
    }

    if (!docData) {
      try {
        const text = await nodeFs.promises.readFile(uri.fsPath, 'utf-8');
        docData = {
          uri: uri.toString(),
          text,
          languageId: options?.language || inferLanguageId(uri.fsPath),
          version: 1,
          isDirty: false,
          eol: text.includes('\r\n') ? 2 : 1,
        };
      } catch {
        throw openError instanceof Error ? openError : new Error(String(openError));
      }
    }

    const document = this.createDocument(uri, docData, options);
    this.documents.set(uri.toString(), document);
    this.bridge.emit('workspaceTextDocumentOpened', document);
    return document;
  }

  getDocument(uri: string | Uri): TextDocument | undefined {
    return this.lookup(this.normalizeUri(uri));
  }

  getAllDocuments(): TextDocument[] {
    return Array.from(this.documents.values());
  }

  closeDocument(uri: string | Uri): void {
    const normalized = this.normalizeUri(uri);
    const document = this.lookup(normalized);
    if (!document) return;
    document.isClosed = true;
    this.documents.delete(document.uri.toString());
    this.documents.delete(normalized.toString());
  }

  findDocumentForChange(data: any): TextDocument | undefined {
    const raw = data?.uri ?? data?.document?.uri ?? data?.path;
    if (!raw) return undefined;
    return this.lookup(this.normalizeUri(raw));
  }
}

function inferLanguageId(filePath: string): string {
  const extension = filePath.split('.').pop()?.toLowerCase() ?? '';
  const map: Record<string, string> = {
    rs: 'rust',
    ts: 'typescript',
    tsx: 'typescriptreact',
    js: 'javascript',
    jsx: 'javascriptreact',
    mjs: 'javascript',
    cjs: 'javascript',
    py: 'python',
    pyi: 'python',
    java: 'java',
    cs: 'csharp',
    cpp: 'cpp',
    cxx: 'cpp',
    cc: 'cpp',
    h: 'cpp',
    hpp: 'cpp',
    go: 'go',
    rb: 'ruby',
    swift: 'swift',
    kt: 'kotlin',
    php: 'php',
    json: 'json',
    jsonc: 'jsonc',
    yaml: 'yaml',
    yml: 'yaml',
    toml: 'toml',
    md: 'markdown',
    html: 'html',
    htm: 'html',
    css: 'css',
    scss: 'scss',
    less: 'less',
  };
  return map[extension] || 'plaintext';
}
