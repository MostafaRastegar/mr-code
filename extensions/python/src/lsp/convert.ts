import * as vscode from 'vscode';

export interface LspPosition {
  line: number;
  character: number;
}

export interface LspRange {
  start: LspPosition;
  end: LspPosition;
}

export interface LspTextEdit {
  range: LspRange;
  newText: string;
}

export interface LspDiagnostic {
  range: LspRange;
  severity?: number;
  code?: unknown;
  source?: string;
  message: string;
  relatedInformation?: Array<{ location: { uri: string; range: LspRange }; message: string }>;
  tags?: number[];
}

export function toRange(range: LspRange): vscode.Range {
  return new vscode.Range(
    range.start.line,
    range.start.character,
    range.end.line,
    range.end.character
  );
}

export function fromPosition(position: vscode.Position): LspPosition {
  return { line: position.line, character: position.character };
}

export function fromRange(range: vscode.Range): LspRange {
  return {
    start: fromPosition(range.start),
    end: fromPosition(range.end),
  };
}

function severityFromLsp(severity?: number): vscode.DiagnosticSeverity {
  switch (severity) {
    case 1:
      return vscode.DiagnosticSeverity.Error;
    case 2:
      return vscode.DiagnosticSeverity.Warning;
    case 3:
      return vscode.DiagnosticSeverity.Information;
    case 4:
      return vscode.DiagnosticSeverity.Hint;
    default:
      return vscode.DiagnosticSeverity.Error;
  }
}

function codeFromLsp(code: unknown): string | number | undefined {
  if (code === undefined || code === null) return undefined;
  if (typeof code === 'string' || typeof code === 'number') return code;
  if (typeof code === 'object' && 'value' in (code as Record<string, unknown>)) {
    return codeFromLsp((code as Record<string, unknown>).value);
  }
  return String(code);
}

export function toDiagnostic(diagnostic: LspDiagnostic): vscode.Diagnostic {
  const result = new vscode.Diagnostic(
    toRange(diagnostic.range),
    diagnostic.message,
    severityFromLsp(diagnostic.severity)
  );
  result.source = diagnostic.source ?? 'basedpyright';
  result.code = codeFromLsp(diagnostic.code);
  if (Array.isArray(diagnostic.relatedInformation) && diagnostic.relatedInformation.length > 0) {
    result.relatedInformation = diagnostic.relatedInformation.map((info) => ({
      location: new vscode.Location(
        vscode.Uri.parse(info.location.uri),
        toRange(info.location.range)
      ),
      message: info.message,
    }));
  }
  if (Array.isArray(diagnostic.tags)) {
    (result as vscode.Diagnostic & { tags?: number[] }).tags = diagnostic.tags.map((tag) =>
      tag === 1 ? 1 : tag === 2 ? 0 : tag
    );
  }
  return result;
}

export function toLocation(
  item:
    | { uri: string; range: LspRange }
    | { targetUri: string; targetSelectionRange?: LspRange; targetRange: LspRange }
): vscode.Location {
  if ('uri' in item) {
    return new vscode.Location(vscode.Uri.parse(item.uri), toRange(item.range));
  }
  return new vscode.Location(
    vscode.Uri.parse(item.targetUri),
    toRange(item.targetSelectionRange ?? item.targetRange)
  );
}

export function toCompletionItemKind(kind?: number): vscode.CompletionItemKind {
  if (typeof kind !== 'number') return vscode.CompletionItemKind.Text;
  const mapped = Math.max(0, Math.min(24, kind - 1));
  return mapped as vscode.CompletionItemKind;
}

export interface LspCompletionItem {
  label: string | { label: string };
  kind?: number;
  detail?: string;
  documentation?: string | { kind?: string; value: string };
  sortText?: string;
  filterText?: string;
  insertText?: string;
  insertTextFormat?: number;
  textEdit?: { range: LspRange; newText: string };
  additionalTextEdits?: LspTextEdit[];
  preselect?: boolean;
  commitCharacters?: string[];
  data?: unknown;
}

export function toCompletionItem(item: LspCompletionItem): vscode.CompletionItem {
  const label = typeof item.label === 'string' ? item.label : item.label?.label ?? '';
  const result = new vscode.CompletionItem(label, toCompletionItemKind(item.kind));
  if (item.detail !== undefined) result.detail = item.detail;
  if (item.documentation !== undefined) {
    result.documentation =
      typeof item.documentation === 'string'
        ? item.documentation
        : new vscode.MarkdownString(item.documentation.value ?? '');
  }
  if (item.sortText !== undefined) result.sortText = item.sortText;
  if (item.filterText !== undefined) result.filterText = item.filterText;
  if (item.insertText !== undefined) result.insertText = item.insertText;
  if (item.preselect !== undefined) result.preselect = item.preselect;
  if (item.commitCharacters !== undefined) result.commitCharacters = item.commitCharacters;
  if (item.textEdit) {
    (result as vscode.CompletionItem & { range?: vscode.Range }).range = toRange(item.textEdit.range);
    if (item.insertText === undefined) result.insertText = item.textEdit.newText;
  }
  if (item.additionalTextEdits && item.additionalTextEdits.length > 0) {
    (result as vscode.CompletionItem & { additionalTextEdits?: vscode.TextEdit[] }).additionalTextEdits =
      item.additionalTextEdits.map(
        (edit) => new vscode.TextEdit(toRange(edit.range), edit.newText)
      );
  }
  return result;
}

export function hoverContents(
  contents:
    | string
    | { kind?: string; language?: string; value: string }
    | Array<string | { kind?: string; language?: string; value: string }>
): string | vscode.MarkdownString | Array<string | vscode.MarkdownString> {
  const convert = (entry: string | { kind?: string; language?: string; value: string }) => {
    if (typeof entry === 'string') return new vscode.MarkdownString(entry);
    if (entry.value.includes('\n') || entry.kind === 'markdown' || entry.language === 'markdown') {
      return new vscode.MarkdownString(
        entry.language && entry.language !== 'markdown'
          ? '```' + entry.language + '\n' + entry.value + '\n```'
          : entry.value
      );
    }
    if (entry.language) {
      return new vscode.MarkdownString('```' + entry.language + '\n' + entry.value + '\n```');
    }
    return new vscode.MarkdownString(entry.value);
  };
  if (Array.isArray(contents)) {
    return contents.map(convert);
  }
  return convert(contents);
}

export function toWorkspaceEdit(edit: any): vscode.WorkspaceEdit | undefined {
  if (!edit) return undefined;
  const workspaceEdit = new vscode.WorkspaceEdit();
  let hasChanges = false;
  const changes =
    edit.changes && typeof edit.changes === 'object'
      ? (edit.changes as Record<string, LspTextEdit[]>)
      : undefined;
  if (changes) {
    for (const [uri, edits] of Object.entries(changes)) {
      for (const textEdit of edits ?? []) {
        workspaceEdit.replace(vscode.Uri.parse(uri), toRange(textEdit.range), textEdit.newText);
        hasChanges = true;
      }
    }
  }
  if (Array.isArray(edit.documentChanges)) {
    for (const change of edit.documentChanges) {
      if (change?.textDocument?.uri && Array.isArray(change.edits)) {
        const uri = vscode.Uri.parse(change.textDocument.uri);
        for (const textEdit of change.edits as LspTextEdit[]) {
          if (!textEdit.range) continue;
          workspaceEdit.replace(uri, toRange(textEdit.range), textEdit.newText);
          hasChanges = true;
        }
      }
    }
  }
  return hasChanges ? workspaceEdit : undefined;
}

export function toCodeAction(action: any): vscode.CodeAction {
  const result = new vscode.CodeAction(typeof action.title === 'string' ? action.title : 'Code action', action.kind);
  result.edit = toWorkspaceEdit(action.edit);
  if (action.command) {
    result.command = {
      title: action.command.title ?? action.title ?? '',
      command: action.command.command,
      arguments: action.command.arguments,
    };
  }
  result.isPreferred = Boolean(action.isPreferred);
  if (Array.isArray(action.diagnostics)) {
    result.diagnostics = action.diagnostics.map((diagnostic: LspDiagnostic) => toDiagnostic(diagnostic));
  }
  if (action.disabled) {
    result.disabled =
      typeof action.disabled === 'string'
        ? action.disabled
        : { reason: action.disabled.reason ?? 'Disabled' };
  }
  (result as vscode.CodeAction & { data?: unknown }).data = action.data;
  return result;
}

export interface LspSignatureHelp {
  signatures: Array<{
    label: string;
    documentation?: string | { value: string };
    parameters?: Array<{ label: string | [number, number]; documentation?: string | { value: string } }>;
    activeParameter?: number;
  }>;
  activeSignature?: number;
  activeParameter?: number;
}

export function toSignatureHelp(help: LspSignatureHelp): vscode.SignatureHelp {
  const result = new vscode.SignatureHelp();
  result.activeSignature = help.activeSignature ?? 0;
  result.activeParameter = help.activeParameter ?? 0;
  result.signatures = (help.signatures ?? []).map((signature) => {
    const info = new vscode.SignatureInformation(
      signature.label,
      signature.documentation
        ? typeof signature.documentation === 'string'
          ? signature.documentation
          : signature.documentation.value
        : undefined
    );
    info.parameters = (signature.parameters ?? []).map((parameter) => {
      const label =
        typeof parameter.label === 'string'
          ? parameter.label
          : Array.isArray(parameter.label)
            ? signature.label.slice(parameter.label[0], parameter.label[1])
            : '';
      const parameterInfo = new vscode.ParameterInformation(label);
      parameterInfo.documentation = parameter.documentation
        ? typeof parameter.documentation === 'string'
          ? parameter.documentation
          : parameter.documentation.value
        : undefined;
      return parameterInfo;
    });
    if (signature.activeParameter !== undefined) info.activeParameter = signature.activeParameter;
    return info;
  });
  return result;
}

export function toDocumentSymbol(symbol: any): vscode.DocumentSymbol {
  const range = toRange(symbol.range ?? symbol.location?.range ?? { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } });
  const selectionRange = toRange(symbol.selectionRange ?? symbol.range ?? range);
  const kind = Math.max(0, Math.min(25, (typeof symbol.kind === 'number' ? symbol.kind : 1) - 1));
  const result = new vscode.DocumentSymbol(
    symbol.name ?? '',
    symbol.detail ?? '',
    kind as vscode.SymbolKind,
    range,
    selectionRange
  );
  result.children = (symbol.children ?? []).map((child: any) => toDocumentSymbol(child));
  return result;
}
