import { EventEmitter } from 'events';
import { ExtensionHostBridge } from '../bridge';
import { LanguagesAPI, DiagnosticCollection } from '../api/languages';
import { Uri } from '../api/uri';

class FakeBridge extends EventEmitter {
  request = jest.fn(async () => ({}));
  send = jest.fn(async () => undefined);
}

function makeDiagnostic(message: string, line = 0) {
  return {
    range: {
      start: { line, character: 0 },
      end: { line, character: 5 },
    },
    message,
    severity: 0,
    source: 'typescript',
    code: '2322',
  };
}

describe('workspace diagnostics sync', () => {
  let bridge: FakeBridge;
  let languages: LanguagesAPI;
  let uri: Uri;

  beforeEach(() => {
    bridge = new FakeBridge();
    languages = new LanguagesAPI(bridge as unknown as ExtensionHostBridge);
    uri = Uri.file('/workspace/test.ts');
  });

  it('returns diagnostics injected from the editor and clears them', () => {
    bridge.emit('workspaceDiagnosticsChanged', {
      uri: uri.toString(),
      diagnostics: [makeDiagnostic('Type error')],
    });

    expect(languages.getDiagnostics(uri)).toEqual([makeDiagnostic('Type error')]);

    bridge.emit('workspaceDiagnosticsChanged', {
      uri: uri.toString(),
      diagnostics: [],
    });
    expect(languages.getDiagnostics(uri)).toEqual([]);
  });

  it('merges extension collections and external diagnostics without duplicates', () => {
    const collection = languages.createDiagnosticCollection('ext');
    collection.set(uri, [
      makeDiagnostic('Duplicate'),
      makeDiagnostic('Extension only'),
    ] as unknown as Parameters<typeof collection.set>[1]);
    bridge.emit('workspaceDiagnosticsChanged', {
      uri: uri.toString(),
      diagnostics: [makeDiagnostic('Duplicate'), makeDiagnostic('Editor only')],
    });

    const diagnostics = languages.getDiagnostics(uri);
    expect(diagnostics).toHaveLength(3);
    expect(diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
      'Duplicate',
      'Extension only',
      'Editor only',
    ]);
    expect(languages.getDiagnostics()).toHaveLength(3);
  });

  it('fires onDidChangeDiagnostics for updated and cleared URIs', () => {
    const changes: string[] = [];
    languages.onDidChangeDiagnostics((event) => {
      changes.push(...event.uris.map((entry) => entry.toString()));
    });

    bridge.emit('workspaceDiagnosticsChanged', {
      uri: uri.toString(),
      diagnostics: [makeDiagnostic('Type error')],
    });
    bridge.emit('workspaceDiagnosticsChanged', {
      uri: uri.toString(),
      diagnostics: [],
    });

    expect(changes).toEqual([uri.toString(), uri.toString()]);
  });

  it('supports batched updates', () => {
    const other = Uri.file('/workspace/other.ts');
    bridge.emit('workspaceDiagnosticsChanged', {
      updates: [
        { uri: uri.toString(), diagnostics: [makeDiagnostic('A')] },
        { uri: other.toString(), diagnostics: [makeDiagnostic('B', 3)] },
      ],
    });

    expect(languages.getDiagnostics(uri)).toHaveLength(1);
    expect(languages.getDiagnostics(other)).toHaveLength(1);
    expect(DiagnosticCollection.uriKey(other)).toBe(other.toString());
  });
});
