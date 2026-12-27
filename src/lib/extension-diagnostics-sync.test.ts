import { describe, expect, it } from 'vitest';
import {
  collectWorkspaceDiagnostics,
  diagnosticsSignature,
  diffWorkspaceDiagnostics,
  mapMonacoSeverity,
  markerToDiagnostic,
  type MonacoMarkerLike,
} from './extension-diagnostics-sync-core';

const marker = (overrides: Partial<MonacoMarkerLike> = {}): MonacoMarkerLike => ({
  severity: 8,
  startLineNumber: 2,
  startColumn: 3,
  endLineNumber: 2,
  endColumn: 8,
  message: 'Type error',
  source: 'typescript',
  code: '2322',
  resource: { toString: () => 'file:///workspace/test.ts' },
  ...overrides,
});

describe('extension diagnostics sync', () => {
  it('maps Monaco marker severities to VS Code severities', () => {
    expect(mapMonacoSeverity(8)).toBe(0);
    expect(mapMonacoSeverity(4)).toBe(1);
    expect(mapMonacoSeverity(2)).toBe(2);
    expect(mapMonacoSeverity(1)).toBe(3);
  });

  it('converts markers to 0-based extension-host diagnostics', () => {
    expect(markerToDiagnostic(marker({ code: { value: 2322 } }))).toEqual({
      range: {
        start: { line: 1, character: 2 },
        end: { line: 1, character: 7 },
      },
      message: 'Type error',
      severity: 0,
      source: 'typescript',
      code: 2322,
    });
  });

  it('groups file markers by URI and ignores non-file resources', () => {
    const grouped = collectWorkspaceDiagnostics([
      marker(),
      marker({ message: 'Second' }),
      marker({ resource: { toString: () => 'untitled:Untitled-1' } }),
    ]);
    const entries = grouped.get('file:///workspace/test.ts');
    expect(entries).toHaveLength(2);
    expect(entries?.[1].message).toBe('Second');
    expect(grouped.size).toBe(1);
  });

  it('diffs changed and cleared diagnostics', () => {
    const first = [markerToDiagnostic(marker())];
    const previous = new Map<string, string>([
      ['file:///workspace/a.ts', diagnosticsSignature(first)],
      ['file:///workspace/b.ts', diagnosticsSignature(first)],
    ]);
    const next = new Map([
      ['file:///workspace/a.ts', first],
      ['file:///workspace/c.ts', [markerToDiagnostic(marker({ message: 'New' }))]],
    ]);

    const updates = diffWorkspaceDiagnostics(previous, next);
    expect(updates).toHaveLength(2);
    expect(updates).toContainEqual({ uri: 'file:///workspace/c.ts', diagnostics: next.get('file:///workspace/c.ts') });
    expect(updates).toContainEqual({ uri: 'file:///workspace/b.ts', diagnostics: [] });
  });
});
