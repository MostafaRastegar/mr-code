import { EventEmitter } from 'events';
import { ExtensionHostBridge } from '../bridge';
import * as vscode from '../api/vscode';
import { TextDocument, Position, Range } from '../api/textDocument';
import { TextDocumentAPI } from '../api/textDocument';
import { WorkspaceAPI } from '../api/workspace';
import { WorkspaceEdit } from '../api/textEditor';
import { CommandsAPI } from '../api/commands';
import { LanguagesAPI } from '../api/languages';
import { ProgressAPI } from '../api/progress';
import { Uri } from '../api/uri';

class FakeBridge extends EventEmitter {
  sent: Array<{ type: string; payload: any }> = [];
  requestImpl: (type: string, payload: any) => Promise<any>;

  constructor() {
    super();
    this.requestImpl = async (type: string) => {
      if (type === 'workspace-get-folders') return [];
      if (type === 'workspace-get-configuration') {
        return { config: {}, flat: { defaults: {}, global: {}, workspace: {}, effective: {} } };
      }
      if (type === 'workspace-get-open-documents') return { documents: [], activeEditor: null };
      if (type === 'get-extensions-dir') return '';
      return {};
    };
  }

  request = jest.fn(async (type: string, payload: any) => this.requestImpl(type, payload));
  send = jest.fn(async (type: string, payload: any) => {
    this.sent.push({ type, payload });
    return undefined;
  });
}

describe('Extended VS Code API runtime', () => {
  let bridge: FakeBridge;

  beforeEach(() => {
    bridge = new FakeBridge();
    vscode.initializeAPI(bridge as unknown as ExtensionHostBridge);
  });

  it('normalizes code action kind metadata to string values', () => {
    const languages = new LanguagesAPI(bridge as unknown as ExtensionHostBridge);
    languages.setOwnerProvider(() => 'pub.test');
    languages.registerCodeActionsProvider(
      'typescript',
      {
        provideCodeActions() {
          return [];
        },
      },
      { providedCodeActionKinds: [{ value: 'quickfix' }, 'refactor'] }
    );
    const registration = bridge.sent.find(
      (entry) => entry.type === 'registerCodeActionsProvider'
    )?.payload;
    expect(registration.metadata.providedCodeActionKinds).toEqual(['quickfix', 'refactor']);
  });

  it('exposes shell change events and workspace save helpers', async () => {
    expect(typeof vscode.env.onDidChangeShell).toBe('function');
    expect(vscode.env.onDidChangeShell(() => {})).toEqual(
      expect.objectContaining({ dispose: expect.any(Function) })
    );
    expect(vscode.env.isAppPortable).toBe(false);
    expect(vscode.CodeActionTriggerKind.Invoke).toBe(1);
    expect(vscode.CodeActionTriggerKind.Automatic).toBe(2);
    expect(typeof vscode.workspace.save).toBe('function');
    expect(typeof vscode.workspace.saveAs).toBe('function');
  });

  it('dispatches and serializes code actions, links, inlay hints and inline values', async () => {
    const commands = new CommandsAPI(bridge as unknown as ExtensionHostBridge);
    const languages = new LanguagesAPI(bridge as unknown as ExtensionHostBridge);
    languages.setDispatchRegistrar((command, handler) =>
      commands.registerCommand(command, handler)
    );
    languages.setOwnerProvider(() => 'pub.test');
    languages.setDocumentResolver(async (uri) => {
      return new TextDocument(
        bridge as unknown as ExtensionHostBridge,
        Uri.parse(uri),
        '/work/a.ts',
        'typescript',
        1,
        'const value = 1;\n'
      );
    });

    const edit = new WorkspaceEdit();
    edit.replace(Uri.file('/work/a.ts'), new Range(0, 0, 0, 5), 'let');
    const actionDisposable = languages.registerCodeActionsProvider(
      'typescript',
      {
        provideCodeActions() {
          return [
            {
              title: 'Convert to let',
              kind: 'quickfix',
              edit,
              command: { title: 'Apply', command: 'pub.test.apply' },
              isPreferred: true,
            } as any,
          ];
        },
      },
      { providedCodeActionKinds: ['quickfix'] }
    );
    const actionId = bridge.sent.find((entry) => entry.type === 'registerCodeActionsProvider')
      ?.payload.providerId;
    const actions = await commands.executeCommand(
      `${actionId}.provideCodeActions`,
      'file:///work/a.ts',
      { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
      { diagnostics: [] }
    );
    expect(actions[0]).toMatchObject({
      title: 'Convert to let',
      kind: 'quickfix',
      isPreferred: true,
      command: { command: 'pub.test.apply' },
    });
    expect(actions[0].edit.changes['file:///work/a.ts'][0]).toMatchObject({
      range: { start: { line: 0, character: 0 }, end: { line: 0, character: 5 } },
      newText: 'let',
    });

    const linkDisposable = languages.registerDocumentLinkProvider('typescript', {
      provideDocumentLinks() {
        const link = new vscode.DocumentLink(new Range(0, 0, 0, 5), Uri.file('/work/other.ts'));
        (link as any).data = { token: 7 };
        return [link];
      },
      resolveDocumentLink(link) {
        (link as any).tooltip = `resolved:${JSON.stringify((link as any).data)}`;
        return link;
      },
    });
    const linkId = bridge.sent.find((entry) => entry.type === 'registerDocumentLinkProvider')
      ?.payload.providerId;
    const links = await commands.executeCommand(`${linkId}.provideDocumentLinks`, 'file:///work/a.ts');
    expect(links[0]).toMatchObject({
      target: 'file:///work/other.ts',
      data: { token: 7 },
    });
    const resolvedLink = await commands.executeCommand(
      `${linkId}.resolveDocumentLink`,
      'file:///work/a.ts',
      links[0]
    );
    expect(resolvedLink.tooltip).toContain('resolved:');

    const inlayDisposable = languages.registerInlayHintsProvider('typescript', {
      provideInlayHints() {
        const part = new vscode.InlayHintLabelPart(': number');
        return [new vscode.InlayHint(new Position(0, 13), [part], vscode.InlayHintKind.Type)];
      },
    });
    const inlayId = bridge.sent.find((entry) => entry.type === 'registerInlayHintsProvider')
      ?.payload.providerId;
    const hints = await commands.executeCommand(
      `${inlayId}.provideInlayHints`,
      'file:///work/a.ts',
      { start: { line: 0, character: 0 }, end: { line: 0, character: 20 } }
    );
    expect(hints[0]).toMatchObject({
      position: { line: 0, character: 13 },
      kind: vscode.InlayHintKind.Type,
      label: [{ label: ': number' }],
    });

    const inlineDisposable = languages.registerInlineValuesProvider('typescript', {
      provideInlineValues() {
        return [new vscode.InlineValueText(new Range(0, 6, 0, 11), '1')];
      },
    });
    const inlineId = bridge.sent.find((entry) => entry.type === 'registerInlineValuesProvider')
      ?.payload.providerId;
    const inlineValues = await commands.executeCommand(
      `${inlineId}.provideInlineValues`,
      'file:///work/a.ts',
      { start: { line: 0, character: 0 }, end: { line: 0, character: 20 } },
      {}
    );
    expect(inlineValues).toEqual([
      {
        type: 'text',
        range: { start: { line: 0, character: 6 }, end: { line: 0, character: 11 } },
        text: '1',
      },
    ]);

    actionDisposable.dispose();
    linkDisposable.dispose();
    inlayDisposable.dispose();
    inlineDisposable.dispose();
    const unregistered = bridge.sent
      .filter((entry) => entry.type === 'unregisterLanguageProvider')
      .map((entry) => entry.payload.providerId);
    expect(unregistered).toEqual(expect.arrayContaining([actionId, linkId, inlayId, inlineId]));
  });

  it('flushes webview view updates before reporting resolve success', async () => {
    const originalSend = bridge.send.bind(bridge);
    let releaseUpdate: (() => void) | undefined;
    bridge.send = jest.fn(async (type: string, payload: any) => {
      if (type === 'webviewView:updateHtml') {
        await new Promise<void>((resolve) => {
          releaseUpdate = resolve;
        });
      }
      return originalSend(type, payload);
    });
    const providerDisposable = vscode.window.registerWebviewViewProvider('pub.view', {
      resolveWebviewView(view) {
        view.webview.html = '<html>ready</html>';
      },
    });
    let responded: any;
    const responsePromise = new Promise<any>((resolve) => {
      bridge.emit('webviewView:resolve', { viewId: 'pub.view' }, (response: any) => {
        responded = response;
        resolve(response);
      });
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(responded).toBeUndefined();
    expect(typeof releaseUpdate).toBe('function');
    releaseUpdate?.();
    await expect(responsePromise).resolves.toEqual({ success: true });
    expect(
      bridge.sent.some(
        (entry) =>
          entry.type === 'webviewView:updateHtml' &&
          entry.payload.viewId === 'pub.view' &&
          entry.payload.html === '<html>ready</html>'
      )
    ).toBe(true);
    providerDisposable.dispose();
  });

  it('applies workspace edits to stale host documents with precise changes', async () => {
    bridge.requestImpl = async (type, payload) => {
      if (type === 'workspace-get-folders') return [];
      if (type === 'workspace-get-configuration') {
        return { config: {}, flat: { defaults: {}, global: {}, workspace: {}, effective: {} } };
      }
      if (type === 'applyEdits') {
        return { success: true, content: 'ZBC', version: 3 };
      }
      return {};
    };
    const documents = new TextDocumentAPI(bridge as unknown as ExtensionHostBridge);
    const workspace = new WorkspaceAPI(bridge as unknown as ExtensionHostBridge);
    workspace.setDocumentAPI(documents);
    await workspace.ready();
    const document = await documents.openTextDocument('untitled:EditTest');
    expect(document.getText()).toBe('');
    document.updateContent('ABC', 1, false);
    const changed = jest.fn();
    workspace.onDidChangeTextDocument(changed);
    const edit = new WorkspaceEdit();
    edit.replace(Uri.parse('untitled:EditTest'), new Range(0, 0, 0, 1), 'Z');
    await expect(workspace.applyEdit(edit)).resolves.toBe(true);
    expect(document.getText()).toBe('ZBC');
    expect(document.version).toBe(3);
    expect(document.isDirty).toBe(true);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(changed.mock.calls[0][0].contentChanges[0].text).toBe('Z');
    const request = bridge.request.mock.calls.find(([type]) => type === 'applyEdits');
    expect(request?.[1]).toMatchObject({
      uri: 'untitled:EditTest',
      baseContent: 'ABC',
      inMemory: true,
    });
  });

  it('serves TextDocumentContentProvider documents and change updates', async () => {
    let listener: ((uri: Uri) => void) | undefined;
    const providerDisposable = vscode.workspace.registerTextDocumentContentProvider('mem', {
      onDidChange: ((cb: (uri: Uri) => void) => {
        listener = cb;
        return { dispose: () => {} };
      }) as any,
      provideTextDocumentContent(uri: Uri) {
        return `content:${uri.path}`;
      },
    });
    const document = await vscode.workspace.openTextDocument(Uri.parse('mem:/doc'));
    expect(document.getText()).toBe('content:/doc');
    listener?.(Uri.parse('mem:/doc'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(bridge.sent.some((entry) => entry.type === 'textDocumentContentUpdated')).toBe(true);
    providerDisposable.dispose();
  });

  it('supports QuickPick live events, buttons, and selection indices', async () => {
    const progress = new ProgressAPI(bridge as unknown as ExtensionHostBridge);
    let resolveRequest: ((value: any) => void) | undefined;
    bridge.requestImpl = (type) => {
      if (type === 'window-show-quick-pick') {
        return new Promise((resolve) => {
          resolveRequest = resolve;
        });
      }
      return Promise.resolve({});
    };
    const quickPick = progress.createQuickPick();
    const itemAction = { iconPath: new vscode.ThemeIcon('gear'), tooltip: 'Configure' };
    const originalTwo = { label: 'Two', buttons: [itemAction] };
    quickPick.items = [{ label: 'One' }, originalTwo, { label: 'Three' }];
    const changed = jest.fn();
    const active = jest.fn();
    const accepted = jest.fn();
    const hidden = jest.fn();
    const button = jest.fn();
    const itemButton = jest.fn();
    quickPick.onDidChangeValue(changed);
    quickPick.onDidChangeActive(active);
    quickPick.onDidAccept(accepted);
    quickPick.onDidHide(hidden);
    quickPick.onDidTriggerButton(button);
    quickPick.onDidTriggerItemButton(itemButton);
    quickPick.buttons = [{ iconPath: new vscode.ThemeIcon('add'), tooltip: 'Add' }];
    quickPick.show();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const request = bridge.request.mock.calls.find(([type]) => type === 'window-show-quick-pick');
    const requestId = request?.[1].requestId;
    expect(requestId).toBeTruthy();
    expect(request?.[1].options.buttons[0].tooltip).toBe('Add');

    bridge.emit('quickPickValueChanged', { requestId, value: 'tw' });
    expect(changed).toHaveBeenCalledWith('tw');
    bridge.emit('quickPickButtonTriggered', { requestId, buttonIndex: 0 });
    expect(button).toHaveBeenCalledTimes(1);
    bridge.emit('quickPickItemButtonTriggered', { requestId, itemIndex: 1, buttonIndex: 0 });
    expect(itemButton).toHaveBeenCalledWith({ item: originalTwo, button: itemAction });
    bridge.emit('quickPickActiveChanged', { requestId, indices: [1] });
    expect(active.mock.calls[0][0][0].label).toBe('Two');
    quickPick.items = [
      { label: 'One' },
      { label: 'Two', description: 'updated' },
      { label: 'Three' },
    ];
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(
      bridge.sent.some(
        (entry) =>
          entry.type === 'window-update-quick-pick' && entry.payload.requestId === requestId
      )
    ).toBe(true);
    resolveRequest?.({ selected: { indices: [1] } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(accepted).toHaveBeenCalledTimes(1);
    expect(hidden).toHaveBeenCalledTimes(1);
    expect(quickPick.selectedItems[0]?.label).toBe('Two');
  });

  it('cancels progress through host events', async () => {
    const progress = new ProgressAPI(bridge as unknown as ExtensionHostBridge);
    let resolveTask: (() => void) | undefined;
    const taskDone = new Promise<void>((resolve) => {
      resolveTask = resolve;
    });
    let cancelled = false;
    const resultPromise = progress.withProgress(
      { location: vscode.ProgressLocation.Notification, title: 'Work', cancellable: true },
      async (progressValue, token) => {
        token.onCancellationRequested(() => {
          cancelled = true;
          resolveTask?.();
        });
        await taskDone;
        return 'done';
      }
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    const start = bridge.sent.find((entry) => entry.type === 'startProgress');
    expect(start?.payload.title).toBe('Work');
    bridge.emit('progressCancelled', { progressId: start?.payload.progressId });
    await expect(resultPromise).resolves.toBe('done');
    expect(cancelled).toBe(true);
  });

  it('registers and dispatches debug providers and descriptor factories', async () => {
    const configDisposable = vscode.debug.registerDebugConfigurationProvider('python', {
      provideDebugConfigurations() {
        return Promise.resolve([{ type: 'python', name: 'Run', request: 'launch' }]);
      },
      resolveDebugConfiguration(_folder, config) {
        return Promise.resolve({ ...config, program: '/work/app.py' });
      },
    });
    const configRegistration = bridge.sent.find(
      (entry) => entry.type === 'registerDebugConfigurationProvider'
    );
    const configId = configRegistration?.payload.providerId;
    expect(configId).toBeTruthy();
    const resolved = await vscode.commands.executeCommand(
      `${configId}.resolveDebugConfiguration`,
      { uri: { scheme: 'file', path: '/work', fsPath: '/work' }, name: 'work', index: 0 },
      { type: 'python', name: 'Run', request: 'launch' }
    );
    expect(resolved.program).toBe('/work/app.py');

    const descriptorDisposable = vscode.debug.registerDebugAdapterDescriptorFactory('python', {
      async createDebugAdapterDescriptor() {
        return new vscode.DebugAdapterExecutable('python', ['-m', 'debugpy.adapter']);
      },
    });
    const descriptorId = bridge.sent.find(
      (entry) => entry.type === 'registerDebugAdapterDescriptorFactory'
    )?.payload.providerId;
    const descriptor = await vscode.commands.executeCommand(
      `${descriptorId}.createDebugAdapterDescriptor`,
      { id: 's1', type: 'python', name: 'Run', configuration: { type: 'python', name: 'Run', request: 'launch' } },
      null
    );
    expect(descriptor).toMatchObject({
      type: 'executable',
      command: 'python',
      args: ['-m', 'debugpy.adapter'],
    });

    bridge.requestImpl = async (type) => {
      if (type === 'startDebugging') return { success: true };
      return {};
    };
    await expect(
      vscode.debug.startDebugging(undefined, {
        type: 'python',
        name: 'Run',
        request: 'launch',
        program: '/work/app.py',
      })
    ).resolves.toBe(true);
    configDisposable.dispose();
    descriptorDisposable.dispose();
    expect(
      bridge.sent.filter((entry) => entry.type === 'unregisterDebugConfigurationProvider').length
    ).toBe(1);
    expect(
      bridge.sent.filter((entry) => entry.type === 'unregisterDebugAdapterDescriptorFactory')
        .length
    ).toBe(1);
  });

  it('fetches and executes task providers through real terminal adapters', async () => {
    const started = jest.fn();
    const ended = jest.fn();
    vscode.tasks.onDidStartTask(started);
    vscode.tasks.onDidEndTask(ended);
    const disposable = vscode.tasks.registerTaskProvider('custom', {
      provideTasks: async () => [
        new vscode.Task(
          { type: 'custom', id: 'task-1' },
          vscode.TaskScope.Workspace,
          'Custom task',
          'test'
        ),
      ],
      resolveTask: async (task) => task,
    });
    const tasks = await vscode.tasks.fetchTasks({ type: 'custom' });
    expect(tasks).toHaveLength(1);
    expect(tasks[0].name).toBe('Custom task');
    const registration = bridge.sent.find((entry) => entry.type === 'registerTaskProvider');
    expect(registration?.payload.type).toBe('custom');

    const writeEmitter = new vscode.EventEmitter<string>();
    const pty = {
      onDidWrite: writeEmitter.event,
      open: jest.fn(),
      close: jest.fn(),
    } as unknown as vscode.Pseudoterminal;
    const task = new vscode.Task(
      { type: 'pty' },
      vscode.TaskScope.Workspace,
      'PTY task',
      'test',
      { callback: async () => pty }
    );
    const execution = await vscode.tasks.executeTask(task);
    expect(execution.task.name).toBe('PTY task');
    expect(started).toHaveBeenCalledTimes(1);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(bridge.sent.some((entry) => entry.type === 'createExtensionTerminal')).toBe(true);
    execution.terminate?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(ended).toHaveBeenCalledTimes(1);
    disposable.dispose();
    expect(
      bridge.sent.some(
        (entry) =>
          entry.type === 'unregisterTaskProvider' &&
          entry.payload.providerId === registration?.payload.providerId
      )
    ).toBe(true);
  });

  it('supports live InputBox value and validation updates', async () => {
    const progress = new ProgressAPI(bridge as unknown as ExtensionHostBridge);
    let resolveRequest: ((value: any) => void) | undefined;
    bridge.requestImpl = (type) => {
      if (type === 'window-show-input-box') {
        return new Promise((resolve) => {
          resolveRequest = resolve;
        });
      }
      return Promise.resolve({});
    };
    const inputBox = progress.createInputBox();
    const changed = jest.fn();
    const accepted = jest.fn();
    inputBox.onDidChangeValue(changed);
    inputBox.onDidAccept(accepted);
    inputBox.title = 'Environment';
    inputBox.prompt = 'Path';
    inputBox.show();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const request = bridge.request.mock.calls.find(([type]) => type === 'window-show-input-box');
    const requestId = request?.[1].requestId;
    expect(requestId).toBeTruthy();
    bridge.emit('inputBoxValueChanged', { requestId, value: '/python' });
    expect(changed).toHaveBeenCalledWith('/python');
    inputBox.validationMessage = 'Check path';
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(
      bridge.sent.some(
        (entry) =>
          entry.type === 'window-update-input-box' &&
          entry.payload.requestId === requestId &&
          entry.payload.state.validationMessage === 'Check path'
      )
    ).toBe(true);
    resolveRequest?.({ value: '/python' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(accepted).toHaveBeenCalledTimes(1);
  });

  it('opens notebooks, runs cell executions, and exposes LM tools', async () => {
    const opened = jest.fn();
    vscode.workspace.onDidOpenNotebookDocument(opened);
    const document = await vscode.workspace.openNotebookDocument('untitled:test.ipynb', {
      cells: [
        new vscode.NotebookCellData(vscode.NotebookCellKind.Code, 'print(1)', 'python'),
        new vscode.NotebookCellData(vscode.NotebookCellKind.Markup, '# Title', 'markdown'),
      ],
    });
    expect(opened).toHaveBeenCalledTimes(1);
    expect(document.cellCount).toBe(2);
    expect(document.cellAt(0).document.getText()).toBe('print(1)');
    expect(document.getCells({ start: 0, end: 1 })).toHaveLength(1);

    const controller = vscode.notebooks.createNotebookController(
      'test.controller',
      'jupyter-notebook',
      'Test'
    );
    const execution = controller.createNotebookCellExecution(document.cellAt(0));
    await execution.replaceOutput(new vscode.NotebookCellOutput([vscode.NotebookCellOutputItem.text('ok')]));
    expect(document.cellAt(0).outputs).toHaveLength(1);

    const invoked = jest.fn(async (options: any) => ({ echoed: options.input }));
    const toolDisposable = vscode.lm.registerTool('echo', { invoke: invoked });
    expect(vscode.lm.tools.some((tool) => tool.name === 'echo')).toBe(true);
    await expect(vscode.lm.invokeTool('echo', { input: 'hi' })).resolves.toEqual({
      echoed: 'hi',
    });
    toolDisposable.dispose();
    expect(vscode.lm.tools.some((tool) => tool.name === 'echo')).toBe(false);
  });

  it('supports extension Pseudoterminals with input, output and close events', async () => {
    const writeEmitter = new vscode.EventEmitter<string>();
    const closeEmitter = new vscode.EventEmitter<number | void>();
    const input = jest.fn();
    const pty = {
      onDidWrite: writeEmitter.event,
      onDidClose: closeEmitter.event,
      open: jest.fn(),
      close: jest.fn(),
      handleInput: input,
    } as unknown as vscode.Pseudoterminal;
    const terminal = vscode.window.createTerminal({ name: 'PTY', pty });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const created = bridge.sent.find((entry) => entry.type === 'createExtensionTerminal');
    expect(created?.payload.name).toBe('PTY');
    const terminalId = created?.payload.terminalId;
    expect((pty.open as jest.Mock).mock.calls.length).toBe(0);
    bridge.emit('terminalReady', { terminalId });
    expect((pty.open as jest.Mock).mock.calls.length).toBe(1);
    bridge.emit('terminalInput', { terminalId, data: 'hello' });
    expect(input).toHaveBeenCalledWith('hello');
    writeEmitter.fire('output');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(
      bridge.sent.some(
        (entry) =>
          entry.type === 'terminalData' &&
          entry.payload.terminalId === terminalId &&
          entry.payload.data === 'output'
      )
    ).toBe(true);
    const closed = jest.fn();
    vscode.window.onDidCloseTerminal(closed);
    closeEmitter.fire(0);
    expect(closed).toHaveBeenCalledTimes(1);
    expect(vscode.window.terminals.length).toBe(0);
    terminal.dispose();
  });
});
