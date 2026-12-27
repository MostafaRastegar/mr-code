import { EventEmitter } from 'events';
import { ExtensionHostBridge } from '../bridge';
import * as vscode from '../api/vscode';
import { TextDocument } from '../api/textDocument';
import { Uri } from '../api/uri';

class FakeBridge extends EventEmitter {
  request = jest.fn(async (type: string) => {
    if (type === 'workspace-get-folders') return [];
    if (type === 'workspace-get-configuration') {
      return { config: {}, flat: { defaults: {}, global: {}, workspace: {}, effective: {} } };
    }
    return {};
  });
  send = jest.fn(async () => undefined);
}

describe('VS Code API conformance baseline', () => {
  beforeAll(() => {
    vscode.initializeAPI(new FakeBridge() as unknown as ExtensionHostBridge);
  });

  it('reports the modern engine version', () => {
    expect(vscode.version).toBe('1.110.0');
  });

  it('exposes core URI, document, editor and Memento semantics', () => {
    expect(typeof vscode.Uri.isUri).toBe('function');
    expect(vscode.Uri.file('/tmp/a b.txt').toString()).toBe('file:///tmp/a%20b.txt');
    expect(vscode.Uri.joinPath(Uri.file('/work'), 'src', 'a.ts').fsPath).toBe('/work/src/a.ts');
    const doc = new TextDocument(
      new FakeBridge() as unknown as ExtensionHostBridge,
      Uri.file('/tmp/a.py'),
      '/tmp/a.py',
      'python',
      1,
      'line1\r\nline2'
    );
    expect(doc.lineCount).toBe(2);
    expect(doc.lineAt(0).text).toBe('line1');
    expect(doc.uri).toBeInstanceOf(Uri);
    expect(doc.getWordRangeAtPosition(new vscode.Position(0, 2))).toBeDefined();
  });

  it('exposes languages APIs required by Pylance and Tailwind', () => {
    const required = [
      'match',
      'getLanguages',
      'setTextDocumentLanguage',
      'createDiagnosticCollection',
      'createLanguageStatusItem',
      'registerCompletionItemProvider',
      'registerHoverProvider',
      'registerDefinitionProvider',
      'registerReferenceProvider',
      'registerCodeActionsProvider',
      'registerDocumentSymbolProvider',
      'registerDocumentFormattingEditProvider',
      'registerDocumentRangeFormattingEditProvider',
      'registerOnTypeFormattingEditProvider',
      'registerRenameProvider',
      'registerSignatureHelpProvider',
      'registerCodeLensProvider',
      'registerDocumentLinkProvider',
      'registerColorProvider',
      'registerFoldingRangeProvider',
      'registerSelectionRangeProvider',
      'registerDocumentHighlightProvider',
      'registerImplementationProvider',
      'registerTypeDefinitionProvider',
      'registerDeclarationProvider',
      'registerWorkspaceSymbolProvider',
      'registerDocumentSemanticTokensProvider',
      'registerDocumentRangeSemanticTokensProvider',
      'registerInlayHintsProvider',
      'registerInlineValuesProvider',
      'registerInlineCompletionItemProvider',
      'registerLinkedEditingRangeProvider',
      'registerDocumentPasteEditProvider',
    ];
    for (const name of required) {
      expect(typeof (vscode.languages as Record<string, unknown>)[name]).toBe('function');
    }
    expect('onDidChangeDiagnostics' in vscode.languages).toBe(true);
    expect(typeof vscode.languages.match).toBe('function');
  });

  it('exposes workspace APIs for file operations, notebooks and watchers', () => {
    const required = [
      'openTextDocument',
      'applyEdit',
      'findFiles',
      'getConfiguration',
      'saveTextDocument',
      'asRelativePath',
      'registerTextDocumentContentProvider',
      'registerFileSystemProvider',
      'registerPortAttributesProvider',
      'createFileSystemWatcher',
      'updateWorkspaceFolders',
    ];
    for (const name of required) {
      expect(typeof (vscode.workspace as Record<string, unknown>)[name]).toBe('function');
    }
    for (const name of [
      'onDidOpenNotebookDocument',
      'onDidCloseNotebookDocument',
      'onDidChangeNotebookDocument',
      'onDidSaveNotebookDocument',
      'onDidCreateFiles',
      'onDidDeleteFiles',
      'onDidRenameFiles',
      'onWillCreateFiles',
      'onWillDeleteFiles',
      'onWillRenameFiles',
    ]) {
      expect(name in vscode.workspace).toBe(true);
    }
    expect(Array.isArray(vscode.workspace.notebookDocuments)).toBe(true);
    expect(typeof vscode.workspace.fs.readFile).toBe('function');
    expect(typeof vscode.workspace.fs.copy).toBe('function');
    expect(typeof vscode.workspace.fs.isWritableFileSystem).toBe('function');
  });

  it('exposes window, terminal, env, debug and language model APIs', () => {
    for (const name of [
      'showInformationMessage',
      'showQuickPick',
      'showInputBox',
      'showOpenDialog',
      'showSaveDialog',
      'showTextDocument',
      'withProgress',
      'createQuickPick',
      'createInputBox',
      'createOutputChannel',
      'createStatusBarItem',
      'createTerminal',
      'registerFileDecorationProvider',
      'showNotebookDocument',
      'registerTerminalLinkProvider',
      'onDidChangeTerminalState',
      'onDidWriteTerminalData',
      'onDidExecuteTerminalCommand',
    ]) {
      expect(typeof (vscode.window as Record<string, unknown>)[name]).toBe('function');
    }
    expect('tabGroups' in vscode.window).toBe(true);
    expect(typeof vscode.window.tabGroups.all).toBe('object');
    expect(typeof vscode.env.openExternal).toBe('function');
    expect(typeof vscode.debug.registerDebugConfigurationProvider).toBe('function');
    expect(typeof vscode.debug.registerDebugVisualizationProvider).toBe('function');
    expect(vscode.DebugConfigurationProviderTriggerKind.Dynamic).toBe(2);
    expect(typeof vscode.lm.selectChatModels).toBe('function');
    expect(typeof vscode.lm.registerMcpServerDefinitionProvider).toBe('function');
    expect(vscode.QuickInputButtons.Back).toBeDefined();
    expect(vscode.QuickInputButtons.Back.tooltip).toBe('Back');
    expect(vscode.QuickPickItemKind.Separator).toBe(-1);
    expect(vscode.QuickPickItemKind.Default).toBe(0);
    expect(vscode.DocumentDropOrPasteEditKind.Text.append('pylance', 'reindent').value).toBe(
      'text.pylance.reindent'
    );
    expect(typeof vscode.LanguageModelChatMessage.User).toBe('function');
    expect(typeof vscode.FileDecoration).toBe('function');
  });
});
