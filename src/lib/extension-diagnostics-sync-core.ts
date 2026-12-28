export type WorkspaceDiagnosticSeverity = 0 | 1 | 2 | 3;

export interface WorkspaceDiagnostic {
  range: {
    start: { line: number; character: number };
    end: { line: number; character: number };
  };
  message: string;
  severity: WorkspaceDiagnosticSeverity;
  source?: string;
  code?: string | number;
}

export interface MonacoMarkerLike {
  severity: number;
  startLineNumber: number;
  startColumn: number;
  endLineNumber: number;
  endColumn: number;
  message: string;
  source?: string;
  code?: string | number | { value?: string | number };
  resource?: { toString?: () => string };
}

export function mapMonacoSeverity(severity: number): WorkspaceDiagnosticSeverity {
  if (severity >= 8) return 0;
  if (severity >= 4) return 1;
  if (severity >= 2) return 2;
  return 3;
}

function normalizeDiagnosticCode(
  code: MonacoMarkerLike['code']
): string | number | undefined {
  if (typeof code === 'string' || typeof code === 'number') return code;
  if (code && typeof code === 'object') {
    const value = code.value;
    if (typeof value === 'string' || typeof value === 'number') return value;
  }
  return undefined;
}

export function markerToDiagnostic(marker: MonacoMarkerLike): WorkspaceDiagnostic {
  const diagnostic: WorkspaceDiagnostic = {
    range: {
      start: {
        line: Math.max(0, marker.startLineNumber - 1),
        character: Math.max(0, marker.startColumn - 1),
      },
      end: {
        line: Math.max(0, marker.endLineNumber - 1),
        character: Math.max(0, marker.endColumn - 1),
      },
    },
    message: marker.message ?? '',
    severity: mapMonacoSeverity(marker.severity),
  };
  if (typeof marker.source === 'string' && marker.source) {
    diagnostic.source = marker.source;
  }
  const code = normalizeDiagnosticCode(marker.code);
  if (code !== undefined) {
    diagnostic.code = code;
  }
  return diagnostic;
}

export function collectWorkspaceDiagnostics(
  markers: ReadonlyArray<MonacoMarkerLike>
): Map<string, WorkspaceDiagnostic[]> {
  const grouped = new Map<string, WorkspaceDiagnostic[]>();
  for (const marker of markers) {
    const uri = marker.resource?.toString?.();
    if (!uri || !uri.startsWith('file://')) continue;
    const entries = grouped.get(uri) ?? [];
    entries.push(markerToDiagnostic(marker));
    grouped.set(uri, entries);
  }
  return grouped;
}

export function diagnosticsSignature(diagnostics: WorkspaceDiagnostic[]): string {
  return JSON.stringify(diagnostics);
}

export function diffWorkspaceDiagnostics(
  previous: Map<string, string>,
  next: Map<string, WorkspaceDiagnostic[]>
): Array<{ uri: string; diagnostics: WorkspaceDiagnostic[] }> {
  const updates: Array<{ uri: string; diagnostics: WorkspaceDiagnostic[] }> = [];
  for (const [uri, diagnostics] of next) {
    if (previous.get(uri) !== diagnosticsSignature(diagnostics)) {
      updates.push({ uri, diagnostics });
    }
  }
  for (const [uri, signature] of previous) {
    if (!next.has(uri) && signature !== diagnosticsSignature([])) {
      updates.push({ uri, diagnostics: [] });
    }
  }
  return updates;
}
