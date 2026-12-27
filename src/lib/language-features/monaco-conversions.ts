import type * as monaco from 'monaco-editor';
import { requireMonaco } from '../monaco-loader';
import {
  DiagnosticSeverity,
  type Diagnostic,
  type Location,
  type Range,
} from './types';

export function convertRangeToMonaco(range: Range): monaco.IRange {
  return {
    startLineNumber: range.start.line + 1,
    startColumn: range.start.character + 1,
    endLineNumber: range.end.line + 1,
    endColumn: range.end.character + 1,
  };
}

export function convertLocationToMonaco(location: Location): monaco.languages.Location {
  const monaco = requireMonaco();
  return {
    uri: monaco.Uri.parse(location.uri),
    range: convertRangeToMonaco(location.range),
  };
}

export function convertSelectionRange(range: any): monaco.languages.SelectionRange {
  return {
    range: convertRangeToMonaco(range.range),
  };
}

export function convertDocumentSymbol(symbol: any): monaco.languages.DocumentSymbol {
  const monaco = requireMonaco();
  return {
    name: symbol.name,
    detail: symbol.detail || '',
    kind: symbol.kind || monaco.languages.SymbolKind.Variable,
    tags: symbol.tags || [],
    range: convertRangeToMonaco(symbol.range),
    selectionRange: convertRangeToMonaco(symbol.selectionRange || symbol.range),
    children: symbol.children
      ? symbol.children.map((child: any) => convertDocumentSymbol(child))
      : [],
  };
}

export function convertWorkspaceEditToMonaco(
  edit: any,
): monaco.languages.WorkspaceEdit | undefined {
  if (!edit || typeof edit !== 'object') return undefined;
  const monaco = requireMonaco();
  const edits: Array<monaco.languages.IWorkspaceTextEdit | monaco.languages.IWorkspaceFileEdit> = [];
  const changes = edit.changes && typeof edit.changes === 'object' ? edit.changes : {};
  for (const [uri, textEdits] of Object.entries(changes)) {
    const resource = monaco.Uri.parse(uri);
    for (const textEdit of Array.isArray(textEdits) ? (textEdits as any[]) : []) {
      edits.push({
        resource,
        versionId: undefined,
        textEdit: {
          range: convertRangeToMonaco(textEdit.range),
          text: textEdit.newText ?? textEdit.text ?? '',
        },
      });
    }
  }
  for (const operation of Array.isArray(edit.fileOperations) ? edit.fileOperations : []) {
    if (!operation?.uri) continue;
    const oldResource = monaco.Uri.parse(operation.uri);
    if (operation.type === 'create') {
      edits.push({ newResource: oldResource, options: operation.options });
    } else if (operation.type === 'delete') {
      edits.push({ oldResource, options: operation.options });
    } else if (operation.type === 'rename' && operation.newUri) {
      edits.push({
        oldResource,
        newResource: monaco.Uri.parse(operation.newUri),
        options: operation.options,
      });
    }
  }
  return edits.length > 0 ? { edits } : undefined;
}

export function convertSeverityToMonaco(
  severity: DiagnosticSeverity,
): monaco.MarkerSeverity {
  const monaco = requireMonaco();
  switch (severity) {
    case DiagnosticSeverity.Error:
      return monaco.MarkerSeverity.Error;
    case DiagnosticSeverity.Warning:
      return monaco.MarkerSeverity.Warning;
    case DiagnosticSeverity.Information:
      return monaco.MarkerSeverity.Info;
    case DiagnosticSeverity.Hint:
      return monaco.MarkerSeverity.Hint;
    default:
      return monaco.MarkerSeverity.Info;
  }
}

function normalizeUriForMatch(value: string): string {
  try {
    const parsed = new URL(value);
    return decodeURIComponent(`file://${parsed.pathname}${parsed.search}${parsed.hash}`);
  } catch {
    return value;
  }
}

const pendingDiagnostics = new Map<string, { uri: string; diagnostics: Diagnostic[] }>();

function findModelForUri(monaco: ReturnType<typeof requireMonaco>, uri: string) {
  const normalizedUri = normalizeUriForMatch(uri);
  return monaco.editor.getModels().find((candidate) => {
    const candidateUri = candidate.uri.toString();
    return (
      candidateUri === uri ||
      normalizeUriForMatch(candidateUri) === normalizedUri ||
      candidate.uri.fsPath === normalizedUri
    );
  });
}

export function updateMonacoDiagnostics(uri: string, diagnostics: Diagnostic[]) {
  let monaco: ReturnType<typeof requireMonaco>;
  try {
    monaco = requireMonaco();
  } catch {
    pendingDiagnostics.set(normalizeUriForMatch(uri), { uri, diagnostics });
    return;
  }
  const model = findModelForUri(monaco, uri);
  if (!model) {
    pendingDiagnostics.set(normalizeUriForMatch(uri), { uri, diagnostics });
    return;
  }
  pendingDiagnostics.delete(normalizeUriForMatch(uri));

  const markers: monaco.editor.IMarkerData[] = diagnostics.map((diag) => ({
    severity: convertSeverityToMonaco(diag.severity),
    startLineNumber: diag.range.start.line + 1,
    startColumn: diag.range.start.character + 1,
    endLineNumber: diag.range.end.line + 1,
    endColumn: diag.range.end.character + 1,
    message: diag.message,
    source: diag.source,
    code: diag.code,
  }));

  monaco.editor.setModelMarkers(model, 'extension', markers);
}

export function flushPendingDiagnostics() {
  if (pendingDiagnostics.size === 0) return;
  let monaco: ReturnType<typeof requireMonaco>;
  try {
    monaco = requireMonaco();
  } catch {
    return;
  }
  for (const [key, entry] of Array.from(pendingDiagnostics.entries())) {
    if (findModelForUri(monaco, entry.uri)) {
      pendingDiagnostics.delete(key);
      updateMonacoDiagnostics(entry.uri, entry.diagnostics);
    }
  }
}
