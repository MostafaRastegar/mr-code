import { EventEmitter } from 'events';
import { TextDocumentAPI } from '../api/textDocument';
import { WorkspaceAPI } from '../api/workspace';
import { ExtensionHostBridge } from '../bridge';

class FakeBridge extends EventEmitter {
  request = jest.fn(async (..._args: unknown[]): Promise<unknown> => ({}));
  send = jest.fn(async (..._args: unknown[]): Promise<void> => undefined);
}

describe('extension host document sync', () => {
  it('normalizes opened, changed, saved and closed document events', async () => {
    const bridge = new FakeBridge();
    const documents = new TextDocumentAPI(bridge as unknown as ExtensionHostBridge);
    bridge.request.mockImplementation(async (type: unknown) => {
      if (type === 'workspace-get-configuration') return { config: {}, flat: {} };
      if (type === 'workspace-get-folders') return [];
      return {};
    });
    const workspace = new WorkspaceAPI(bridge as unknown as ExtensionHostBridge);
    await workspace.ready();
    const opened = jest.fn();
    const changed = jest.fn();
    const saved = jest.fn();
    const closed = jest.fn();
    workspace.onDidOpenTextDocument(opened);
    workspace.onDidChangeTextDocument(changed);
    workspace.onDidSaveTextDocument(saved);
    workspace.onDidCloseTextDocument(closed);

    bridge.emit('textDocumentOpened', {
      uri: '/tmp/example.ts',
      text: 'one',
      languageId: 'typescript',
      version: 1,
      isDirty: false,
      eol: 1,
    });
    expect(workspace).toBeDefined();
    expect(opened).toHaveBeenCalledTimes(1);
    expect(documents.getAllDocuments().map((doc: any) => doc.getText())).toEqual(['one']);

    bridge.emit('textDocumentChanged', {
      uri: '/tmp/example.ts',
      text: 'one two',
      version: 2,
      isDirty: true,
      contentChanges: [],
    });
    expect(changed).toHaveBeenCalledTimes(1);
    expect(changed.mock.calls[0][0].document.getText()).toBe('one two');
    expect(documents.getDocument('/tmp/example.ts')?.isDirty).toBe(true);

    bridge.emit('textDocumentSaved', {
      uri: '/tmp/example.ts',
      text: 'one two',
      languageId: 'typescript',
      version: 2,
      isDirty: false,
      eol: 1,
    });
    expect(saved).toHaveBeenCalledTimes(1);
    expect(documents.getDocument('/tmp/example.ts')?.isDirty).toBe(false);

    bridge.emit('textDocumentClosed', { uri: '/tmp/example.ts' });
    expect(closed).toHaveBeenCalledTimes(1);
    expect(documents.getDocument('/tmp/example.ts')).toBeUndefined();
  });
});
