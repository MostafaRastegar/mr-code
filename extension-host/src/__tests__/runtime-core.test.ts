import { EventEmitter } from 'events';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Uri } from '../api/uri';
import {
  Position,
  Range,
  TextDocument,
  TextDocumentContentChangeEvent,
  TextDocumentAPI,
} from '../api/textDocument';
import {
  Selection,
  TextEditorEdit,
  WorkspaceEdit,
  TextEdit,
} from '../api/textEditor';
import {
  CancellationTokenSource,
  MementoImpl,
  CancellationToken,
  RelativePattern,
  EnvironmentVariableCollection,
  EnvironmentVariableMutatorType,
  FileSystemError,
} from '../api/common';
import { PersistentMemento } from '../extensions/storage';
import { WorkspaceAPI } from '../api/workspace';
import { ExtensionHostBridge } from '../bridge';
import { CommandsAPI } from '../api/commands';
import { ExtensionsAPI, ExtensionKind } from '../api/env';

class FakeBridge extends EventEmitter {
  request = jest.fn(async (..._args: unknown[]): Promise<unknown> => ({}));
  send = jest.fn(async (..._args: unknown[]): Promise<void> => undefined);
}

describe('Uri runtime semantics', () => {
  it('roundtrips encoded file URIs and preserves query/fragment', () => {
    const uri = Uri.file('/tmp/my folder/test.ts');
    expect(uri.scheme).toBe('file');
    expect(uri.path).toBe('/tmp/my folder/test.ts');
    expect(uri.fsPath).toBe('/tmp/my folder/test.ts');
    expect(uri.toString()).toBe('file:///tmp/my%20folder/test.ts');

    const parsed = Uri.parse(uri.toString());
    expect(parsed.path).toBe('/tmp/my folder/test.ts');
    expect(parsed.fsPath).toBe('/tmp/my folder/test.ts');

    const custom = Uri.parse('untitled:Untitled-1?foo=bar#frag');
    expect(custom.scheme).toBe('untitled');
    expect(custom.query).toBe('foo=bar');
    expect(custom.fragment).toBe('frag');
    expect(custom.with({ query: 'x=1' }).toString()).toBe('untitled:Untitled-1?x=1#frag');
  });

  it('supports Windows drive paths and joinPath', () => {
    const windows = Uri.file('C:\\Users\\dev\\main.py');
    expect(windows.fsPath).toBe('C:\\Users\\dev\\main.py');
    expect(windows.path).toBe('/C:/Users/dev/main.py');

    const joined = Uri.joinPath(Uri.file('/work/project'), 'src', 'app.ts');
    expect(joined.fsPath).toBe('/work/project/src/app.ts');

    const joinedFromRoot = Uri.joinPath(Uri.parse('vscode-vfs://host/'), 'a', 'b');
    expect(joinedFromRoot.path).toBe('/a/b');
  });

  it('recognizes serialized URIs with isUri', () => {
    const uri = Uri.file('/tmp/a.txt');
    expect(Uri.isUri(uri)).toBe(true);
    expect(Uri.isUri(uri.toJSON())).toBe(true);
    expect(Uri.isUri({ path: '/tmp/a.txt' })).toBe(false);
    expect(Uri.isUri('file:///tmp/a.txt')).toBe(false);
  });
});

describe('TextDocument and TextLine runtime', () => {
  const createDocument = (text: string, eol?: number) =>
    new TextDocument(
      new FakeBridge() as unknown as ExtensionHostBridge,
      Uri.file('/tmp/sample.py'),
      '/tmp/sample.py',
      'python',
      1,
      text,
      false,
      false,
      eol
    );

  it('handles CRLF lines, offsets and ranges', () => {
    const doc = createDocument('print("hello")\r\nprint("world")\r\n');
    expect(doc.lineCount).toBe(3);
    expect(doc.eol).toBe(2);
    expect(doc.uri).toBeInstanceOf(Uri);
    expect(doc.lineAt(0).text).toBe('print("hello")');
    expect(doc.lineAt(1).text).toBe('print("world")');
    expect(doc.lineAt(2).text).toBe('');
    expect(doc.lineAt(0).range.end.character).toBe(14);
    expect(doc.getText(new Range(0, 0, 0, 5))).toBe('print');
    expect(doc.getText(new Range(new Position(0, 6), new Position(0, 13)))).toBe('"hello"');
    expect(doc.offsetAt(new Position(1, 0))).toBe(16);
    expect(doc.positionAt(16)).toEqual(new Position(1, 0));
    expect(doc.positionAt(15)).toEqual(new Position(0, 14));
    expect(doc.validatePosition(new Position(99, 99))).toEqual(new Position(2, 0));
    expect(doc.validateRange(new Range(2, 0, 0, 0))).toEqual(new Range(0, 0, 2, 0));
  });

  it('finds words with global and non-global regular expressions', () => {
    const doc = createDocument('const value = computeValue();');
    expect(doc.getWordRangeAtPosition(new Position(0, 8))).toEqual(new Range(0, 6, 0, 11));
    expect(doc.getWordRangeAtPosition(new Position(0, 20), /\w+/)).toEqual(
      new Range(0, 14, 0, 26)
    );
    expect(doc.getWordRangeAtPosition(new Position(0, 0), /\d+/)).toBeUndefined();
  });

  it('applies content changes and increments versions', () => {
    const doc = createDocument('one\ntwo');
    const changes = doc.applyContentChanges([
      { range: new Range(0, 0, 0, 3), text: 'uno' },
      { range: new Range(1, 0, 1, 3), text: 'dos' },
    ]);
    expect(doc.getText()).toBe('uno\ndos');
    expect(changes).toHaveLength(2);
    expect(changes[0]).toBeInstanceOf(TextDocumentContentChangeEvent);
    doc.updateContent('final', undefined, true);
    expect(doc.version).toBe(2);
    expect(doc.isDirty).toBe(true);
    expect(doc.lineAt(0).text).toBe('final');
  });

  it('opens untitled and custom-provider documents through TextDocumentAPI', async () => {
    const bridge = new FakeBridge();
    const api = new TextDocumentAPI(bridge as unknown as ExtensionHostBridge);
    const opened = jest.fn();
    bridge.on('workspaceTextDocumentOpened', opened);

    const untitled = await api.openTextDocument('untitled:Untitled-1', { language: 'markdown' });
    expect(untitled.uri).toBeInstanceOf(Uri);
    expect(untitled.uri.scheme).toBe('untitled');
    expect(untitled.isUntitled).toBe(true);
    expect(untitled.languageId).toBe('markdown');
    expect(api.getDocument('untitled:Untitled-1')).toBe(untitled);

    api.setContentProviderResolver(async (uri) =>
      uri.scheme === 'memory' ? `content:${uri.path}` : undefined
    );
    const custom = await api.openTextDocument('memory:/hello%20world');
    expect(custom.getText()).toBe('content:/hello world');
    expect(opened).toHaveBeenCalledTimes(2);
  });
});

describe('Editor, Memento and common runtime', () => {
  it('builds selections and collects TextEditorEdit changes', () => {
    const selection = new Selection(5, 3, 1, 2);
    expect(selection.isReversed).toBe(true);
    expect(selection.start).toEqual(new Position(1, 2));
    expect(selection.end).toEqual(new Position(5, 3));

    const builder = new TextEditorEdit();
    builder.insert(new Position(0, 0), 'a');
    builder.replace(new Range(0, 0, 0, 1), 'b');
    builder.delete(new Range(1, 0, 1, 2));
    builder.setEndOfLine(2);
    expect(builder.getEdits()).toHaveLength(3);
    expect(builder.getEndOfLine()).toBe(2);
  });

  it('uses standard FileSystemError codes', () => {
    expect(FileSystemError.FileNotFound().code).toBe('FileNotFound');
    expect(FileSystemError.FileExists().code).toBe('FileExists');
    expect(FileSystemError.FileNotADirectory().code).toBe('FileNotADirectory');
    expect(FileSystemError.FileIsADirectory().code).toBe('FileIsADirectory');
    expect(FileSystemError.NoPermissions().code).toBe('NoPermissions');
    expect(FileSystemError.Unavailable().code).toBe('Unavailable');
  });

  it('tracks global and scoped environment variable collections', () => {
    const snapshots: unknown[] = [];
    const collection = new EnvironmentVariableCollection((snapshot) => snapshots.push(snapshot));
    collection.replace('GLOBAL', 'one');
    const folder = Uri.file('/work/project');
    const scoped = collection.getScoped({ workspaceFolder: { uri: folder } as any });
    scoped.append('PATH', ':/extra');
    scoped.prepend('PYTHONPATH', '/first:');

    expect(collection.get('GLOBAL')).toEqual({
      type: EnvironmentVariableMutatorType.Replace,
      value: 'one',
    });
    expect(scoped.get('PATH')).toEqual({
      type: EnvironmentVariableMutatorType.Append,
      value: ':/extra',
    });
    expect(snapshots.length).toBe(3);
    expect(collection.snapshot()).toEqual({
      global: [['GLOBAL', { type: 1, value: 'one' }]],
      scoped: {
        '/work/project': [
          ['PATH', { type: 2, value: ':/extra' }],
          ['PYTHONPATH', { type: 3, value: '/first:' }],
        ],
      },
    });
  });

  it('supports WorkspaceEdit entries and file operations', () => {
    const edit = new WorkspaceEdit();
    const uri = Uri.file('/tmp/file.ts');
    edit.replace(uri, new Range(0, 0, 0, 1), 'x');
    edit.insert(uri, new Position(1, 0), 'y');
    edit.createFile(Uri.file('/tmp/new.ts'));
    edit.renameFile(uri, Uri.file('/tmp/renamed.ts'));
    expect(edit.has(uri)).toBe(true);
    expect(edit.entries()).toHaveLength(1);
    expect(edit.entries()[0][1]).toHaveLength(2);
    expect(edit.getFileOperationEntries().map((entry) => entry.type)).toEqual([
      'create',
      'rename',
    ]);
  });

  it('implements Memento.setKeysForSync and persistence', async () => {
    const memory = new MementoImpl();
    memory.setKeysForSync(['b', 'a', 3 as unknown as string]);
    expect(memory.getSyncKeys()).toEqual(['b', 'a']);
    await memory.update('a', 1);
    expect(memory.get('a')).toBe(1);
    expect(memory.keys()).toEqual(['a']);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mrcode-memento-'));
    try {
      const file = path.join(dir, 'state.json');
      const persistent = new PersistentMemento(file);
      persistent.setKeysForSync(['theme']);
      expect(persistent.getSyncKeys()).toEqual(['theme']);
      await persistent.update('theme', 'dark');
      const reloaded = new PersistentMemento(file);
      expect(reloaded.get('theme')).toBe('dark');
      expect(reloaded.keys()).toEqual(['theme']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fires cancellation events through CancellationTokenSource', () => {
    const source = new CancellationTokenSource();
    const token: CancellationToken = source.token;
    const listener = jest.fn();
    token.onCancellationRequested(listener);
    expect(token.isCancellationRequested).toBe(false);
    source.cancel();
    expect(token.isCancellationRequested).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    source.cancel();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('builds RelativePattern from workspace folders and URIs', () => {
    const folder = { uri: Uri.file('/work/app'), name: 'app', index: 0 };
    const pattern = new RelativePattern(folder, '**/*.ts');
    expect(pattern.base).toBe('/work/app');
    expect(pattern.baseUri.fsPath).toBe('/work/app');
    expect(pattern.pattern).toBe('**/*.ts');
  });
});

describe('Workspace configuration and commands', () => {
  it('resolves defaults, layering, language overrides and inspect', async () => {
    const bridge = new FakeBridge();
    bridge.request.mockImplementation(async (type: unknown) => {
      if (type === 'workspace-get-folders') return ['/work/project'];
      if (type === 'workspace-get-configuration') {
        return {
          config: {},
          flat: {
            defaults: { 'python.analysis.typeCheckingMode': 'off', 'editor.tabSize': 4 },
            global: { 'editor.tabSize': 2 },
            workspace: { 'python.analysis.typeCheckingMode': 'basic' },
            effective: {
              'python.analysis.typeCheckingMode': 'basic',
              'editor.tabSize': 2,
              '[python]': { 'editor.tabSize': 8 },
            },
          },
        };
      }
      return {};
    });
    const workspace = new WorkspaceAPI(bridge as unknown as ExtensionHostBridge);
    await workspace.ready();
    expect(workspace.name).toBe('project');
    expect(workspace.folders?.[0].uri).toBeInstanceOf(Uri);
    expect(workspace.getConfiguration('python.analysis').get('typeCheckingMode')).toBe('basic');
    expect(workspace.getConfiguration('python.analysis').has('typeCheckingMode')).toBe(true);
    expect(workspace.getConfiguration('python.analysis').has('missing')).toBe(false);
    expect(
      workspace.getConfiguration('editor', { languageId: 'python' }).get('tabSize')
    ).toBe(8);
    expect(workspace.getConfiguration('editor').get('tabSize')).toBe(2);
    const inspected = workspace.getConfiguration('python.analysis').inspect('typeCheckingMode');
    expect(inspected?.globalValue).toBeUndefined();
    expect(inspected?.workspaceValue).toBe('basic');
    expect(inspected?.defaultValue).toBe('off');

    const updates: unknown[] = [];
    bridge.request.mockImplementation(async (type: unknown, payload: unknown) => {
      if (type === 'workspace-update-configuration') {
        updates.push(payload);
        return { success: true };
      }
      if (type === 'workspace-get-configuration') {
        return { config: {}, flat: { defaults: {}, global: {}, workspace: {}, effective: {} } };
      }
      return {};
    });
    await workspace
      .getConfiguration('python.analysis')
      .update('typeCheckingMode', 'strict', true);
    expect(updates[0]).toMatchObject({
      section: 'python.analysis',
      key: 'typeCheckingMode',
      value: 'strict',
      target: 'global',
    });

    const changed = jest.fn();
    workspace.onDidChangeConfiguration(changed);
    bridge.emit('configurationChanged', {
      section: 'python',
      key: 'analysis.typeCheckingMode',
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(changed).toHaveBeenCalledTimes(1);
    const event = changed.mock.calls[0][0];
    expect(event.affectsConfiguration('python')).toBe(true);
    expect(event.affectsConfiguration('python.analysis')).toBe(true);
    expect(event.affectsConfiguration('python.analysis.typeCheckingMode')).toBe(true);
    expect(event.affectsConfiguration('tailwindCSS')).toBe(false);

    expect(workspace.asRelativePath(Uri.file('/work/project/src/main.py'))).toBe('src/main.py');
    expect(
      workspace.asRelativePath(Uri.file('/work/project/src/main.py'), true)
    ).toBe('project/src/main.py');
  });

  it('executes local commands with values and propagates errors', async () => {
    const bridge = new FakeBridge();
    bridge.request.mockImplementation(async (type: unknown) => {
      if (type === 'executeCommandRequest') {
        return { success: true, result: 42 };
      }
      return {};
    });
    const commands = new CommandsAPI(bridge as unknown as ExtensionHostBridge);
    commands.registerCommand('local.add', (a: number, b: number) => a + b);
    commands.registerCommand('local.fail', () => {
      throw new Error('local failure');
    });
    await expect(commands.executeCommand('local.add', 2, 3)).resolves.toBe(5);
    await expect(commands.executeCommand('remote.value')).resolves.toBe(42);
    await expect(commands.executeCommand('local.fail')).rejects.toThrow('local failure');
  });

  it('delegates Extension.activate and exposes real state/exports', async () => {
    const bridge = new FakeBridge();
    const api = new ExtensionsAPI(bridge as unknown as ExtensionHostBridge);
    const changed = jest.fn();
    api.onDidChange(changed);
    const extension = api.registerExtension('pub.demo', '/tmp/demo', { name: 'demo' });
    const handler = jest.fn(async () => ({ answer: 42 }));
    api.setActivationHandler('pub.demo', handler);
    api.setExtensionState('pub.demo', true, { answer: 42 });

    expect(extension.isActive).toBe(true);
    expect(extension.exports).toEqual({ answer: 42 });
    expect(extension.extensionKind).toBe(ExtensionKind.Workspace);
    const activated = await extension.activate();
    expect(activated).toEqual({ answer: 42 });
    expect(handler).not.toHaveBeenCalled();
    expect(changed).toHaveBeenCalledTimes(2);

    api.setExtensionState('pub.demo', false);
    expect(extension.isActive).toBe(false);
    expect(extension.exports).toBeUndefined();
    expect(api.getExtension('PUB.DEMO')).toBe(extension);
  });
});
