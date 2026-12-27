/**
 * VS Code API
 *
 * Main entry point for the vscode module that extensions import
 */

import { ExtensionHostBridge } from '../bridge';
import { WindowAPI, OutputChannel } from './window';
import { CommandsAPI } from './commands';
import { WorkspaceAPI } from './workspace';
import { TextDocumentAPI, TextDocument, Position, Range } from './textDocument';
import {
  TextEditorAPI,
  TextEditor,
  Selection,
  TextEdit,
  WorkspaceEdit,
  SnippetString,
  SnippetTextEdit,
  TextEditorRevealType,
  TextEditorCursorStyle,
  TextEditorLineNumbersStyle,
} from './textEditor';
import {
  LanguagesAPI,
  CompletionItem,
  Hover,
  Definition,
  Location,
  CodeAction,
  Diagnostic,
  DocumentSymbol,
} from './languages';
import { LanguageStatusItem, LanguageStatusSeverity } from './common';
import {
  UIAPI,
  StatusBarItem,
  StatusBarAlignment,
  TreeView,
  TreeDataProvider,
  TreeItem,
  TreeItemCollapsibleState,
  WebviewPanel,
  Webview,
  WebviewOptions,
  WebviewPanelOptions,
  WebviewView,
  WebviewViewProvider,
  WebviewViewResolveContext,
  WebviewViewProviderOptions,
} from './ui';
import {
  TerminalAPI,
  Terminal,
  TerminalOptions,
  Pseudoterminal,
  TerminalDimensions,
  TerminalExitReason,
  TerminalExitStatus,
  TerminalShellExecution,
} from './terminal';
import {
  EnvironmentAPIImpl,
  ExtensionsAPI,
  EnvironmentAPI,
  Extension,
  ExtensionKind,
  UIKind,
  LogLevel,
  TelemetrySender,
  TelemetryLoggerOptions,
  TelemetryLogger,
} from './env';
import {
  DebugConfigurationProviderTriggerKind,
  DebugAPI,
  TasksAPI,
  DebugSession,
  DebugConfiguration,
  DebugAdapterDescriptor,
  DebugAdapterExecutable,
  DebugAdapterServer,
  DebugAdapterNamedPipeServer,
  DebugAdapterInlineImplementation,
  Task,
  TaskProvider,
  TaskDefinition,
  TaskGroup,
  ProcessExecution,
  ShellExecution,
  CustomExecution,
  TaskRevealKind,
  TaskPanelKind,
  TaskScope,
  TaskExecution,
  ShellQuoting,
  ShellQuotedString,
  Breakpoint,
  SourceBreakpoint,
  FunctionBreakpoint,
} from './debug';
import { FileSystemAPI, FileSystemWatcher } from './fs';
import { EventEmitter, Event, Disposable } from './events';
import { Uri } from './uri';
import {
  SCMAPI,
  SourceControl,
  SourceControlResourceGroup,
  SourceControlResourceState,
  SourceControlInputBox,
} from './scm';
import {
  MarkdownString,
  ThemeColor,
  ThemeIcon,
  ConfigurationTarget,
  ExtensionMode,
  CancellationToken,
  CancellationTokenSource,
  ProgressLocation,
  Memento,
  FileType,
  FileStat,
  FilePermission,
  FileSystemError,
  EnvironmentVariableCollection,
  EnvironmentVariableMutatorType,
  CancellationError,
  CodeLens,
  l10n,
  DocumentLink,
  SignatureHelp,
  SignatureInformation,
  ParameterInformation,
  InlayHint,
  InlayHintLabelPart,
  InlayHintKind,
  InlineValueText,
  InlineValueVariableLookup,
  InlineValueEvaluatableExpression,
  InlineValueContext,
  FoldingRange,
  FoldingRangeKind,
  SelectionRange,
  CallHierarchyItem,
  TypeHierarchyItem,
  Color,
  ColorInformation,
  ColorPresentation,
  SemanticTokens,
  SemanticTokensEdit,
  SemanticTokensEdits,
  SemanticTokensBuilder,
  SemanticTokensLegend,
  ViewColumn,
  CodeActionKind,
  CodeActionTriggerKind,
  InlineCompletionItem,
  InlineCompletionList,
  LinkedEditingRanges,
  SymbolKind,
  SymbolInformation,
  WorkspaceSymbol,
  SymbolTag,
  DocumentHighlight,
  DocumentHighlightKind,
  RelativePattern,
  LanguageModelChatMessage,
  LanguageModelChatMessageRole,
  LanguageModelTextPart,
  LanguageModelToolCallPart,
  LanguageModelToolResultPart,
  LanguageModelToolResult,
  LanguageModelDataPart,
  LanguageModelError,
  DocumentDropOrPasteEditKind,
  DocumentDropOrPasteEdit,
  FileDecoration,
  QuickInputButtons,
  QuickPickItemKind,
} from './common';
import { ProgressAPI, QuickPickItem, QuickPick, InputBox } from './progress';
import {
  AuthenticationAPI,
  SecretStorageImpl,
  AuthenticationSession,
  AuthenticationProvider,
  AuthenticationProviderAuthenticationSessionsChangeEvent,
} from './authentication';
import {
  NotebooksAPI,
  NotebookCell,
  NotebookCellKind,
  NotebookDocument,
  NotebookController,
  NotebookCellExecution,
  NotebookCellExecutionState,
  NotebookCellData,
  NotebookCellOutput,
  NotebookCellOutputItem,
} from './notebooks';
import {
  CommentsAPI,
  CommentController,
  CommentThread,
  Comment,
  CommentMode,
  CommentThreadCollapsibleState,
} from './comments';
import {
  TestingAPI,
  TestController,
  TestItem,
  TestRun,
  TestRunProfile,
  TestRunProfileKind,
  TestRunRequest,
} from './testing';
import {
  FileSystemAPI as WorkspaceFSAPI,
  TextDocumentContentAPI,
  TextDocumentContentProvider,
} from './fileSystem';
import { registerBuiltinCommands } from './builtin-commands';

// Global API instances
let windowAPI: WindowAPI;
let commandsAPI: CommandsAPI;
let workspaceAPI: WorkspaceAPI;
let textDocumentAPI: TextDocumentAPI;
let textEditorAPI: TextEditorAPI;
let languagesAPI: LanguagesAPI;
let uiAPI: UIAPI;
let terminalAPI: TerminalAPI;
let environmentAPI: EnvironmentAPIImpl;
let extensionsAPI: ExtensionsAPI;
let debugAPI: DebugAPI;
let tasksAPI: TasksAPI;
let fileSystemAPI: FileSystemAPI;
let scmAPI: SCMAPI;
let progressAPI: ProgressAPI;
let authenticationAPI: AuthenticationAPI;
let notebooksAPI: NotebooksAPI;
let commentsAPI: CommentsAPI;
let testingAPI: TestingAPI;
let workspaceFSAPI: WorkspaceFSAPI;
let textDocumentContentAPI: TextDocumentContentAPI;
let bridgeRef: ExtensionHostBridge | null = null;

/**
 * Initialize the vscode API with the bridge
 */
export async function waitForAPIReady(): Promise<void> {
  if (workspaceAPI) {
    await workspaceAPI.ready();
  }
}

export function initializeAPI(bridge: ExtensionHostBridge) {
  bridgeRef = bridge;
  windowAPI = new WindowAPI(bridge);
  commandsAPI = new CommandsAPI(bridge);
  workspaceAPI = new WorkspaceAPI(bridge);
  textDocumentAPI = new TextDocumentAPI(bridge);
  workspaceAPI.setDocumentAPI(textDocumentAPI);
  textEditorAPI = new TextEditorAPI(bridge);
  textEditorAPI.setDocumentProvider((uri) => textDocumentAPI.openTextDocument(uri));
  languagesAPI = new LanguagesAPI(bridge);
  uiAPI = new UIAPI(bridge);
  terminalAPI = new TerminalAPI(bridge);
  environmentAPI = new EnvironmentAPIImpl(bridge);
  extensionsAPI = new ExtensionsAPI(bridge);
  debugAPI = new DebugAPI(bridge);
  tasksAPI = new TasksAPI(bridge);
  fileSystemAPI = new FileSystemAPI(bridge);
  scmAPI = new SCMAPI(bridge);
  progressAPI = new ProgressAPI(bridge);
  authenticationAPI = new AuthenticationAPI(bridge);
  notebooksAPI = new NotebooksAPI(bridge);
  commentsAPI = new CommentsAPI(bridge);
  testingAPI = new TestingAPI(bridge);
  workspaceFSAPI = new WorkspaceFSAPI(bridge);
  textDocumentContentAPI = new TextDocumentContentAPI(bridge);
  textDocumentAPI.setContentProviderResolver(async (uri) => {
    const provided = await textDocumentContentAPI.provideContent(uri);
    if (provided !== undefined) return provided;
    if (uri.scheme !== 'file' && workspaceFSAPI.isWritableFileSystem(uri.scheme) !== undefined) {
      try {
        const bytes = await workspaceFSAPI.readFile(uri);
        return new TextDecoder().decode(bytes);
      } catch {
        return undefined;
      }
    }
    return undefined;
  });
  textDocumentContentAPI.setDocumentLookup(
    (uri) => textDocumentAPI.getDocument(uri)?.rawText
  );
  languagesAPI.setOwnerProvider(() => commandsAPI.getCurrentExtensionId() ?? '__core__');
  debugAPI.setDispatchRegistrar((command, handler) =>
    commandsAPI.registerCommand(command, handler)
  );
  debugAPI.setOwnerProvider(() => commandsAPI.getCurrentExtensionId() ?? '__core__');
  tasksAPI.setDispatchRegistrar((command, handler) =>
    commandsAPI.registerCommand(command, handler)
  );
  tasksAPI.setOwnerProvider(() => commandsAPI.getCurrentExtensionId() ?? '__core__');
  tasksAPI.setTerminalBridge(
    (options) => terminalAPI.createTerminal(options),
    (listener) => terminalAPI.onDidCloseTerminal(listener)
  );
  languagesAPI.setDispatchRegistrar((command, handler) =>
    commandsAPI.registerCommand(command, handler)
  );
  languagesAPI.setDocumentResolver((uri) => textDocumentAPI.openTextDocument(uri));

  // Register built-in VS Code commands
  registerBuiltinCommands((command, handler) => commandsAPI.registerCommand(command, handler), {
    bridge,
    languagesAPI,
  });
  commandsAPI.setTextEditorProvider(() => textEditorAPI.getActiveEditor());
}

/**
 * Register an extension with the extensions API so it can be found via getExtension()
 * This should be called when an extension is loaded (before activation)
 */
export function registerLoadedExtension<T = any>(
  extensionId: string,
  extensionPath: string,
  packageJSON: any,
  isActive: boolean = false,
  exports?: T
): Extension<T> {
  void isActive;
  return extensionsAPI.registerExtension(extensionId, extensionPath, packageJSON, exports as T);
}

export function setExtensionActivationHandler(
  extensionId: string,
  handler: () => Promise<unknown>
): void {
  extensionsAPI.setActivationHandler(extensionId, handler);
}

export function updateExtensionActivation<T = any>(extensionId: string, exports: T): void {
  extensionsAPI.setExtensionState(extensionId, true, exports);
}

export function markExtensionInactive(extensionId: string): void {
  extensionsAPI.setExtensionState(extensionId, false);
}

export function unregisterLoadedExtension(extensionId: string): void {
  extensionsAPI.unregisterExtension(extensionId);
}

export function _updateExtensionExports<T = any>(extensionId: string, exports: T): void {
  extensionsAPI.setExtensionExports(extensionId, exports);
}

/**
 * vscode.window namespace
 */
export const window = {
  get activeTextEditor() {
    return textEditorAPI.getActiveEditor();
  },
  get visibleTextEditors() {
    return textEditorAPI.getAllEditors();
  },
  get activeNotebookEditor() {
    return undefined;
  },
  get visibleNotebookEditors() {
    return [];
  },
  get tabGroups() {
    return {
      all: [],
      activeTabGroup: undefined,
      onDidChangeTabs: () => ({ dispose: () => {} }),
      onDidChangeActiveTabGroup: () => ({ dispose: () => {} }),
    };
  },
  get onDidChangeActiveNotebookEditor() {
    return () => ({ dispose: () => {} });
  },
  get onDidChangeNotebookEditorSelection() {
    return () => ({ dispose: () => {} });
  },
  get onDidChangeNotebookEditorVisibleRanges() {
    return () => ({ dispose: () => {} });
  },
  get showInformationMessage() {
    return windowAPI.showInformationMessage.bind(windowAPI);
  },
  get showWarningMessage() {
    return windowAPI.showWarningMessage.bind(windowAPI);
  },
  get showErrorMessage() {
    return windowAPI.showErrorMessage.bind(windowAPI);
  },
  get showInputBox() {
    return windowAPI.showInputBox.bind(windowAPI);
  },
  get showQuickPick() {
    return windowAPI.showQuickPick.bind(windowAPI);
  },
  get showOpenDialog() {
    return windowAPI.showOpenDialog.bind(windowAPI);
  },
  get showSaveDialog() {
    return windowAPI.showSaveDialog.bind(windowAPI);
  },
  get showWorkspaceFolderPick() {
    return windowAPI.showWorkspaceFolderPick.bind(windowAPI);
  },
  get createOutputChannel() {
    return windowAPI.createOutputChannel.bind(windowAPI);
  },
  get setStatusBarMessage() {
    return windowAPI.setStatusBarMessage.bind(windowAPI);
  },
  get createTextEditorDecorationType() {
    return textEditorAPI.createDecorationType.bind(textEditorAPI);
  },
  // UI Components
  get createStatusBarItem() {
    return uiAPI.createStatusBarItem.bind(uiAPI);
  },
  get createTreeView() {
    return uiAPI.createTreeView.bind(uiAPI);
  },
  get registerTreeDataProvider() {
    return uiAPI.registerTreeDataProvider.bind(uiAPI);
  },
  async showTextDocument(documentOrUri: unknown, options?: unknown): Promise<TextDocument> {
    let document: TextDocument;
    const candidate = documentOrUri as { getText?: unknown; uri?: { fsPath?: string; path?: string } } | null;
    if (candidate && typeof candidate === 'object' && typeof candidate.getText === 'function') {
      document = candidate as unknown as TextDocument;
    } else {
      if (!documentOrUri) {
        throw new Error('showTextDocument: invalid document or uri');
      }
      document = await textDocumentAPI.openTextDocument(documentOrUri as any);
    }

    if (bridgeRef) {
      const rawOptions = (options && typeof options === 'object' ? options : {}) as Record<string, unknown>;
      const viewColumn = typeof options === 'number' ? options : rawOptions.viewColumn;
      try {
        await bridgeRef.request('showTextDocument', {
          uri: document.uri.scheme === 'file' ? document.uri.fsPath : document.uri.toString(),
          options: {
            ...rawOptions,
            viewColumn,
            preserveFocus: Boolean(rawOptions.preserveFocus),
          },
        });
      } catch (error) {
        console.error('[Window] showTextDocument request failed:', error);
      }
    }
    return document;
  },
  get registerUriHandler() {
    return windowAPI.registerUriHandler.bind(windowAPI);
  },
  get activeColorTheme() {
    const theme = workspaceAPI?.getConfigurationValue(undefined, 'workbench.colorTheme', 'dark');
    const normalized = String(theme ?? 'dark').toLowerCase();
    if (normalized.includes('high contrast light') || normalized === 'hc-light') {
      return { kind: ColorThemeKind.HighContrastLight };
    }
    if (normalized.includes('high contrast') || normalized === 'hc-black') {
      return { kind: ColorThemeKind.HighContrast };
    }
    if (normalized.includes('light') && !normalized.includes('dark')) {
      return { kind: ColorThemeKind.Light };
    }
    return { kind: ColorThemeKind.Dark };
  },
  get createWebviewPanel() {
    return uiAPI.createWebviewPanel.bind(uiAPI);
  },
  get registerWebviewViewProvider() {
    return uiAPI.registerWebviewViewProvider.bind(uiAPI);
  },
  get registerWebviewPanelSerializer() {
    return uiAPI.registerWebviewPanelSerializer.bind(uiAPI);
  },
  get registerFileDecorationProvider() {
    return windowAPI.registerFileDecorationProvider.bind(windowAPI);
  },
  get showNotebookDocument() {
    return async (document: any, _options?: any) => ({
      document,
      selection: undefined,
      selections: [],
      visibleRanges: [],
      viewColumn: 1,
      revealRange: () => {},
      onDidChangeViewColumn: () => ({ dispose: () => {} }),
      onDidChangeSelection: () => ({ dispose: () => {} }),
      onDidChangeVisibleRanges: () => ({ dispose: () => {} }),
    });
  },
  get registerTerminalLinkProvider() {
    return (_provider: any) => ({ dispose: () => {} });
  },
  get registerTerminalQuickFixProvider() {
    return (_provider: any) => ({ dispose: () => {} });
  },
  get onDidChangeTerminalState() {
    return (_listener: any) => ({ dispose: () => {} });
  },
  get onDidWriteTerminalData() {
    return (_listener: any) => ({ dispose: () => {} });
  },
  get onDidExecuteTerminalCommand() {
    return (_listener: any) => ({ dispose: () => {} });
  },
  get onDidChangeTerminalShellIntegration() {
    return (_listener: any) => ({ dispose: () => {} });
  },
  get onDidChangeActiveColorTheme() {
    return (_listener: any) => ({ dispose: () => {} });
  },
  // Terminal
  get terminals() {
    return terminalAPI.terminals;
  },
  get activeTerminal() {
    return terminalAPI.activeTerminal;
  },
  get createTerminal() {
    return terminalAPI.createTerminal.bind(terminalAPI);
  },
  get onDidOpenTerminal() {
    return terminalAPI.onDidOpenTerminal;
  },
  get onDidCloseTerminal() {
    return terminalAPI.onDidCloseTerminal;
  },
  get onDidChangeActiveTerminal() {
    return terminalAPI.onDidChangeActiveTerminal;
  },
  get onDidStartTerminalShellExecution() {
    return terminalAPI.onDidStartTerminalShellExecution;
  },
  get onDidEndTerminalShellExecution() {
    return terminalAPI.onDidEndTerminalShellExecution;
  },
  // Window events
  get onDidChangeActiveTextEditor() {
    return windowAPI.onDidChangeActiveTextEditor;
  },
  get onDidChangeVisibleTextEditors() {
    return windowAPI.onDidChangeVisibleTextEditors;
  },
  get onDidChangeTextEditorSelection() {
    return windowAPI.onDidChangeTextEditorSelection;
  },
  get onDidChangeTextEditorVisibleRanges() {
    return windowAPI.onDidChangeTextEditorVisibleRanges;
  },
  get onDidChangeTextEditorOptions() {
    return windowAPI.onDidChangeTextEditorOptions;
  },
  get onDidChangeTextEditorViewColumn() {
    return windowAPI.onDidChangeTextEditorViewColumn;
  },
  get onDidChangeWindowState() {
    return windowAPI.onDidChangeWindowState;
  },
  // Progress
  get withProgress() {
    return progressAPI.withProgress.bind(progressAPI);
  },
  get createQuickPick() {
    return progressAPI.createQuickPick.bind(progressAPI);
  },
  get createInputBox() {
    return progressAPI.createInputBox.bind(progressAPI);
  },
};

/**
 * vscode.commands namespace
 */
export const commands = {
  get registerCommand() {
    return commandsAPI.registerCommand.bind(commandsAPI);
  },
  get registerTextEditorCommand() {
    return commandsAPI.registerTextEditorCommand.bind(commandsAPI);
  },
  get executeCommand() {
    return commandsAPI.executeCommand.bind(commandsAPI);
  },
  get getCommands() {
    return commandsAPI.getCommands.bind(commandsAPI);
  },
};

export function __withExtensionActivation<T>(
  extensionId: string,
  callback: () => Promise<T>
): Promise<T> {
  return commandsAPI.runWithExtension(extensionId, () =>
    uiAPI.runWithExtension(extensionId, callback)
  );
}

/**
 * vscode.workspace namespace
 */
export const workspace = {
  get workspaceFolders() {
    return workspaceAPI.folders;
  },
  get name() {
    return workspaceAPI.name;
  },
  get rootPath() {
    return workspaceAPI.rootPath;
  },
  get textDocuments() {
    return textDocumentAPI.getAllDocuments();
  },
  get onWillSaveTextDocument() {
    return workspaceAPI.onWillSaveTextDocument;
  },
  getWorkspaceFolder(uri: { fsPath?: string; path?: string } | string) {
    return workspaceAPI.getWorkspaceFolder(uri);
  },
  async saveAll(includeUntitled?: boolean): Promise<boolean> {
    let allSaved = true;
    for (const document of textDocumentAPI.getAllDocuments()) {
      if (!includeUntitled && document.uri.scheme !== 'file') {
        continue;
      }
      const saved = await document.save();
      if (!saved) {
        allSaved = false;
      }
    }
    return allSaved;
  },
  get findFiles() {
    return workspaceAPI.findFiles.bind(workspaceAPI);
  },
  async openTextDocument(uriOrPath: unknown, options?: unknown): Promise<TextDocument> {
    return textDocumentAPI.openTextDocument(uriOrPath as any, options as any);
  },
  get saveTextDocument() {
    return workspaceAPI.saveTextDocument.bind(workspaceAPI);
  },
  get save() {
    return workspaceAPI.save.bind(workspaceAPI);
  },
  get saveAs() {
    return workspaceAPI.saveAs.bind(workspaceAPI);
  },
  get applyEdit() {
    return workspaceAPI.applyEdit.bind(workspaceAPI);
  },
  get getConfiguration() {
    return workspaceAPI.getConfiguration.bind(workspaceAPI);
  },
  get createFileSystemWatcher() {
    return fileSystemAPI.createFileSystemWatcher.bind(fileSystemAPI);
  },
  // Workspace events
  get onDidChangeTextDocument() {
    return workspaceAPI.onDidChangeTextDocument;
  },
  get onDidSaveTextDocument() {
    return workspaceAPI.onDidSaveTextDocument;
  },
  get onWillCreateFiles() {
    return workspaceAPI.onWillCreateFiles;
  },
  get onDidCreateFiles() {
    return workspaceAPI.onDidCreateFiles;
  },
  get onWillDeleteFiles() {
    return workspaceAPI.onWillDeleteFiles;
  },
  get onDidDeleteFiles() {
    return workspaceAPI.onDidDeleteFiles;
  },
  get onWillRenameFiles() {
    return workspaceAPI.onWillRenameFiles;
  },
  get onDidRenameFiles() {
    return workspaceAPI.onDidRenameFiles;
  },
  get updateWorkspaceFolders() {
    return workspaceAPI.updateWorkspaceFolders.bind(workspaceAPI);
  },
  get onDidOpenTextDocument() {
    return workspaceAPI.onDidOpenTextDocument;
  },
  get onDidCloseTextDocument() {
    return workspaceAPI.onDidCloseTextDocument;
  },
  get onDidChangeWorkspaceFolders() {
    return workspaceAPI.onDidChangeWorkspaceFolders;
  },
  get onDidChangeConfiguration() {
    return workspaceAPI.onDidChangeConfiguration;
  },
  // Workspace FileSystem API
  get fs() {
    return {
      stat: workspaceFSAPI.stat.bind(workspaceFSAPI),
      readDirectory: workspaceFSAPI.readDirectory.bind(workspaceFSAPI),
      createDirectory: workspaceFSAPI.createDirectory.bind(workspaceFSAPI),
      readFile: workspaceFSAPI.readFile.bind(workspaceFSAPI),
      writeFile: workspaceFSAPI.writeFile.bind(workspaceFSAPI),
      delete: workspaceFSAPI.delete.bind(workspaceFSAPI),
      rename: workspaceFSAPI.rename.bind(workspaceFSAPI),
      copy: workspaceFSAPI.copy.bind(workspaceFSAPI),
      isWritableFileSystem: workspaceFSAPI.isWritableFileSystem.bind(workspaceFSAPI),
    };
  },
  get registerTextDocumentContentProvider() {
    return textDocumentContentAPI.registerTextDocumentContentProvider.bind(textDocumentContentAPI);
  },
  get registerFileSystemProvider() {
    return workspaceAPI.registerFileSystemProvider.bind(workspaceAPI);
  },
  get registerPortAttributesProvider() {
    return workspaceAPI.registerPortAttributesProvider.bind(workspaceAPI);
  },
  get asRelativePath() {
    return workspaceAPI.asRelativePath.bind(workspaceAPI);
  },
  get workspaceFile() {
    return workspaceAPI.workspaceFile;
  },
  openNotebookDocument(uriOrType: any, content?: any) {
    return notebooksAPI.openNotebookDocument(uriOrType, content);
  },
  get notebookDocuments() {
    return notebooksAPI.notebookDocuments;
  },
  get onDidOpenNotebookDocument() {
    return notebooksAPI.onDidOpenNotebookDocument;
  },
  get onDidCloseNotebookDocument() {
    return notebooksAPI.onDidCloseNotebookDocument;
  },
  get onDidChangeNotebookDocument() {
    return notebooksAPI.onDidChangeNotebookDocument;
  },
  get onDidSaveNotebookDocument() {
    return notebooksAPI.onDidSaveNotebookDocument;
  },
  // Workspace trust
  get isTrusted() {
    return workspaceAPI.isTrusted;
  },
  get onDidGrantWorkspaceTrust() {
    return workspaceAPI.onDidGrantWorkspaceTrust;
  },
};

/**
 * vscode.languages namespace
 */
export const languages = {
  get registerCompletionItemProvider() {
    return languagesAPI.registerCompletionItemProvider.bind(languagesAPI);
  },
  get registerHoverProvider() {
    return languagesAPI.registerHoverProvider.bind(languagesAPI);
  },
  get registerDefinitionProvider() {
    return languagesAPI.registerDefinitionProvider.bind(languagesAPI);
  },
  get registerReferenceProvider() {
    return languagesAPI.registerReferenceProvider.bind(languagesAPI);
  },
  get registerCodeActionsProvider() {
    return languagesAPI.registerCodeActionsProvider.bind(languagesAPI);
  },
  get registerDocumentSymbolProvider() {
    return languagesAPI.registerDocumentSymbolProvider.bind(languagesAPI);
  },
  get registerDocumentFormattingEditProvider() {
    return languagesAPI.registerDocumentFormattingEditProvider.bind(languagesAPI);
  },
  get createDiagnosticCollection() {
    return languagesAPI.createDiagnosticCollection.bind(languagesAPI);
  },
  // Additional providers
  get registerRenameProvider() {
    return languagesAPI.registerRenameProvider.bind(languagesAPI);
  },
  get registerSignatureHelpProvider() {
    return languagesAPI.registerSignatureHelpProvider.bind(languagesAPI);
  },
  get registerCodeLensProvider() {
    return languagesAPI.registerCodeLensProvider.bind(languagesAPI);
  },
  get registerDocumentLinkProvider() {
    return languagesAPI.registerDocumentLinkProvider.bind(languagesAPI);
  },
  get registerColorProvider() {
    return languagesAPI.registerColorProvider.bind(languagesAPI);
  },
  get registerFoldingRangeProvider() {
    return languagesAPI.registerFoldingRangeProvider.bind(languagesAPI);
  },
  get registerSelectionRangeProvider() {
    return languagesAPI.registerSelectionRangeProvider.bind(languagesAPI);
  },
  get registerCallHierarchyProvider() {
    return languagesAPI.registerCallHierarchyProvider.bind(languagesAPI);
  },
  get registerTypeHierarchyProvider() {
    return languagesAPI.registerTypeHierarchyProvider.bind(languagesAPI);
  },
  get registerDocumentSemanticTokensProvider() {
    return languagesAPI.registerDocumentSemanticTokensProvider.bind(languagesAPI);
  },
  get registerDocumentRangeSemanticTokensProvider() {
    return languagesAPI.registerDocumentRangeSemanticTokensProvider.bind(languagesAPI);
  },
  get registerInlineCompletionItemProvider() {
    return languagesAPI.registerInlineCompletionItemProvider.bind(languagesAPI);
  },
  get registerDocumentRangeFormattingEditProvider() {
    return languagesAPI.registerDocumentRangeFormattingEditProvider.bind(languagesAPI);
  },
  get registerOnTypeFormattingEditProvider() {
    return languagesAPI.registerOnTypeFormattingEditProvider.bind(languagesAPI);
  },
  get registerWorkspaceSymbolProvider() {
    return languagesAPI.registerWorkspaceSymbolProvider.bind(languagesAPI);
  },
  get registerDocumentHighlightProvider() {
    return languagesAPI.registerDocumentHighlightProvider.bind(languagesAPI);
  },
  get registerImplementationProvider() {
    return languagesAPI.registerImplementationProvider.bind(languagesAPI);
  },
  get registerTypeDefinitionProvider() {
    return languagesAPI.registerTypeDefinitionProvider.bind(languagesAPI);
  },
  get registerDeclarationProvider() {
    return languagesAPI.registerDeclarationProvider.bind(languagesAPI);
  },
  get registerLinkedEditingRangeProvider() {
    return languagesAPI.registerLinkedEditingRangeProvider.bind(languagesAPI);
  },
  get registerInlayHintsProvider() {
    return languagesAPI.registerInlayHintsProvider.bind(languagesAPI);
  },
  get registerInlineValuesProvider() {
    return languagesAPI.registerInlineValuesProvider.bind(languagesAPI);
  },
  get registerDocumentPasteEditProvider() {
    return languagesAPI.registerDocumentPasteEditProvider.bind(languagesAPI);
  },
  match(selector: any, document: TextDocument) {
    return languagesAPI.match(selector, document);
  },
  getLanguages() {
    return languagesAPI.getLanguages();
  },
  get onDidChangeDiagnostics() {
    return languagesAPI.onDidChangeDiagnostics;
  },
  get setLanguageConfiguration() {
    return languagesAPI.setLanguageConfiguration.bind(languagesAPI);
  },
  get setTextDocumentLanguage() {
    return languagesAPI.setTextDocumentLanguage.bind(languagesAPI);
  },
  get createLanguageStatusItem() {
    return languagesAPI.createLanguageStatusItem.bind(languagesAPI);
  },
  getDiagnostics(uri?: string | { fsPath?: string; path?: string }) {
    return languagesAPI.getDiagnostics(uri);
  },
};

export enum ColorThemeKind {
  Light = 1,
  Dark = 2,
  HighContrast = 3,
  HighContrastLight = 4,
}

/**
 * vscode.env namespace
 */
export const env: EnvironmentAPI = {
  get appName() {
    return environmentAPI.appName;
  },
  get appRoot() {
    return environmentAPI.appRoot;
  },
  get appHost() {
    return environmentAPI.appHost;
  },
  get language() {
    return environmentAPI.language;
  },
  get clipboard() {
    return environmentAPI.clipboard;
  },
  get machineId() {
    return environmentAPI.machineId;
  },
  get sessionId() {
    return environmentAPI.sessionId;
  },
  get remoteName() {
    return environmentAPI.remoteName;
  },
  get shell() {
    return environmentAPI.shell;
  },
  get uiKind() {
    return environmentAPI.uiKind;
  },
  get uriScheme() {
    return environmentAPI.uriScheme;
  },
  get isNewAppInstall() {
    return environmentAPI.isNewAppInstall;
  },
  get isAppPortable() {
    return environmentAPI.isAppPortable;
  },
  get isTelemetryEnabled() {
    return environmentAPI.isTelemetryEnabled;
  },
  get onDidChangeTelemetryEnabled() {
    return environmentAPI.onDidChangeTelemetryEnabled;
  },
  get onDidChangeShell() {
    return environmentAPI.onDidChangeShell;
  },
  get logLevel() {
    return environmentAPI.logLevel;
  },
  get onDidChangeLogLevel() {
    return environmentAPI.onDidChangeLogLevel;
  },
  asExternalUri(target: any) {
    return environmentAPI.asExternalUri(target);
  },
  openExternal(target: any) {
    return environmentAPI.openExternal(target);
  },
  createTelemetryLogger(
    sender: TelemetrySender,
    options?: TelemetryLoggerOptions
  ): TelemetryLogger {
    return environmentAPI.createTelemetryLogger(sender, options);
  },
};

/**
 * vscode.extensions namespace
 */
export const extensions = {
  get all() {
    return extensionsAPI.all;
  },
  get onDidChange() {
    return extensionsAPI.onDidChange;
  },
  getExtension<T = any>(extensionId: string) {
    return extensionsAPI.getExtension<T>(extensionId);
  },
};

/**
 * vscode.debug namespace
 */
export const debug = {
  get activeDebugSession() {
    return debugAPI.activeDebugSession;
  },
  get activeDebugConsole() {
    return debugAPI.activeDebugConsole;
  },
  get breakpoints() {
    return debugAPI.breakpoints;
  },
  get onDidChangeActiveDebugSession() {
    return debugAPI.onDidChangeActiveDebugSession;
  },
  get onDidStartDebugSession() {
    return debugAPI.onDidStartDebugSession;
  },
  get onDidReceiveDebugSessionCustomEvent() {
    return debugAPI.onDidReceiveDebugSessionCustomEvent;
  },
  get onDidTerminateDebugSession() {
    return debugAPI.onDidTerminateDebugSession;
  },
  get onDidChangeBreakpoints() {
    return debugAPI.onDidChangeBreakpoints;
  },
  get registerDebugConfigurationProvider() {
    return debugAPI.registerDebugConfigurationProvider.bind(debugAPI);
  },
  get registerDebugVisualizationTreeProvider() {
    return debugAPI.registerDebugVisualizationTreeProvider.bind(debugAPI);
  },
  get registerDebugVisualizationProvider() {
    return debugAPI.registerDebugVisualizationProvider.bind(debugAPI);
  },
  get registerDebugAdapterDescriptorFactory() {
    return debugAPI.registerDebugAdapterDescriptorFactory.bind(debugAPI);
  },
  get registerDebugAdapterTrackerFactory() {
    return debugAPI.registerDebugAdapterTrackerFactory.bind(debugAPI);
  },
  get startDebugging() {
    return debugAPI.startDebugging.bind(debugAPI);
  },
  get stopDebugging() {
    return debugAPI.stopDebugging.bind(debugAPI);
  },
  get addBreakpoints() {
    return debugAPI.addBreakpoints.bind(debugAPI);
  },
  get removeBreakpoints() {
    return debugAPI.removeBreakpoints.bind(debugAPI);
  },
  get asDebugSourceUri() {
    return debugAPI.asDebugSourceUri.bind(debugAPI);
  },
};

/**
 * vscode.tasks namespace
 */
export const tasks = {
  get onDidStartTask() {
    return tasksAPI.onDidStartTask;
  },
  get onDidEndTask() {
    return tasksAPI.onDidEndTask;
  },
  get onDidStartTaskProcess() {
    return tasksAPI.onDidStartTaskProcess;
  },
  get onDidEndTaskProcess() {
    return tasksAPI.onDidEndTaskProcess;
  },
  get fetchTasks() {
    return tasksAPI.fetchTasks.bind(tasksAPI);
  },
  get executeTask() {
    return tasksAPI.executeTask.bind(tasksAPI);
  },
  get registerTaskProvider() {
    return tasksAPI.registerTaskProvider.bind(tasksAPI);
  },
  get taskExecutions() {
    return tasksAPI.taskExecutions;
  },
};

/**
 * vscode.scm namespace
 */
export const scm = {
  get onDidChangeActiveProvider() {
    return scmAPI.onDidChangeActiveProvider;
  },
  get createSourceControl() {
    return scmAPI.createSourceControl.bind(scmAPI);
  },
};

/**
 * vscode.authentication namespace
 */
export const authentication = {
  get onDidChangeSessions() {
    return authenticationAPI.onDidChangeSessions;
  },
  get getSession() {
    return authenticationAPI.getSession.bind(authenticationAPI);
  },
  get registerAuthenticationProvider() {
    return authenticationAPI.registerAuthenticationProvider.bind(authenticationAPI);
  },
};

/**
 * vscode.notebooks namespace
 */
export const notebooks = {
  get onDidOpenNotebookDocument() {
    return notebooksAPI.onDidOpenNotebookDocument;
  },
  get onDidCloseNotebookDocument() {
    return notebooksAPI.onDidCloseNotebookDocument;
  },
  get onDidSaveNotebookDocument() {
    return notebooksAPI.onDidSaveNotebookDocument;
  },
  get registerNotebookContentProvider() {
    return notebooksAPI.registerNotebookContentProvider.bind(notebooksAPI);
  },
  get createNotebookController() {
    return notebooksAPI.createNotebookController.bind(notebooksAPI);
  },
  get registerNotebookCellStatusBarItemProvider() {
    return () => ({ dispose: () => {} });
  },
};

/**
 * vscode.comments namespace
 */
export const comments = {
  get createCommentController() {
    return commentsAPI.createCommentController.bind(commentsAPI);
  },
};

/**
 * vscode.tests namespace
 */
export const tests = {
  get createTestController() {
    return testingAPI.createTestController.bind(testingAPI);
  },
};

const registeredLmTools = new Map<string, any>();
const registeredLmProviders = new Map<string, any>();
const lmChangeEmitter = new EventEmitter<void>();

export const lm = {
  selectChatModels(_selector?: any): Promise<any[]> {
    return Promise.resolve([]);
  },
  onDidChangeChatModels: lmChangeEmitter.event,
  get tools(): readonly any[] {
    return Array.from(registeredLmTools.entries()).map(([name, tool]) => ({
      name,
      description: typeof tool?.description === 'string' ? tool.description : '',
      inputSchema: tool?.inputSchema,
      tags: Array.isArray(tool?.tags) ? tool.tags : [],
    }));
  },
  registerTool(id: string, tool: any): Disposable {
    registeredLmTools.set(id, tool);
    lmChangeEmitter.fire();
    return new Disposable(() => {
      if (registeredLmTools.get(id) === tool) {
        registeredLmTools.delete(id);
        lmChangeEmitter.fire();
      }
    });
  },
  registerLanguageModelChatProvider(vendor: string, provider: any): Disposable {
    registeredLmProviders.set(`chat:${vendor}`, provider);
    lmChangeEmitter.fire();
    return new Disposable(() => {
      if (registeredLmProviders.get(`chat:${vendor}`) === provider) {
        registeredLmProviders.delete(`chat:${vendor}`);
        lmChangeEmitter.fire();
      }
    });
  },
  registerMcpServerDefinitionProvider(id: string, provider: any): Disposable {
    registeredLmProviders.set(`mcp:${id}`, provider);
    return new Disposable(() => {
      if (registeredLmProviders.get(`mcp:${id}`) === provider) {
        registeredLmProviders.delete(`mcp:${id}`);
      }
    });
  },
  async invokeTool(name: string, options?: any): Promise<any> {
    const tool = registeredLmTools.get(name);
    if (!tool) {
      throw new LanguageModelError(`Tool not found: ${name}`, 'NotFound');
    }
    const token = {
      isCancellationRequested: false,
      onCancellationRequested: () => new Disposable(() => {}),
    };
    return await tool.invoke(options, token);
  },
};

/**
 * Export types
 */
export {
  // Base types
  Event,
  EventEmitter,
  Disposable,
  Uri,
  // Window/UI types
  OutputChannel,
  StatusBarItem,
  StatusBarAlignment,
  TreeView,
  TreeDataProvider,
  TreeItem,
  TreeItemCollapsibleState,
  WebviewPanel,
  Webview,
  WebviewOptions,
  WebviewPanelOptions,
  WebviewView,
  WebviewViewProvider,
  WebviewViewResolveContext,
  WebviewViewProviderOptions,
  // Document/Editor types
  TextDocument,
  TextEditor,
  Position,
  Range,
  Selection,
  TextEdit,
  WorkspaceEdit,
  SnippetString,
  SnippetTextEdit,
  TextEditorRevealType,
  TextEditorCursorStyle,
  TextEditorLineNumbersStyle,
  // Language types
  CompletionItem,
  Hover,
  Definition,
  Location,
  CodeAction,
  Diagnostic,
  DocumentSymbol,
  // Terminal types
  Terminal,
  TerminalOptions,
  Pseudoterminal,
  TerminalDimensions,
  TerminalExitStatus,
  TerminalExitReason,
  TerminalShellExecution,
  // Environment types
  Extension,
  ExtensionKind,
  UIKind,
  LogLevel,
  // Debug types
  DebugSession,
  DebugConfiguration,
  DebugConfigurationProviderTriggerKind,
  DebugAdapterDescriptor,
  DebugAdapterExecutable,
  DebugAdapterServer,
  DebugAdapterNamedPipeServer,
  DebugAdapterInlineImplementation,
  Breakpoint,
  SourceBreakpoint,
  FunctionBreakpoint,
  // Task types
  Task,
  TaskProvider,
  TaskDefinition,
  TaskGroup,
  TaskScope,
  TaskExecution,
  ShellQuoting,
  ShellQuotedString,
  ProcessExecution,
  ShellExecution,
  CustomExecution,
  TaskRevealKind,
  TaskPanelKind,
  // FileSystem types
  FileSystemWatcher,
  // SCM types
  SourceControl,
  SourceControlResourceGroup,
  SourceControlResourceState,
  SourceControlInputBox,
  // Common types
  MarkdownString,
  ThemeColor,
  ThemeIcon,
  ConfigurationTarget,
  ExtensionMode,
  CancellationToken,
  CancellationTokenSource,
  ProgressLocation,
  Memento,
  FileType,
  FileStat,
  FilePermission,
  FileSystemError,
  EnvironmentVariableCollection,
  EnvironmentVariableMutatorType,
  CancellationError,
  CodeLens,
  l10n,
  DocumentLink,
  SignatureHelp,
  SignatureInformation,
  ParameterInformation,
  InlayHint,
  InlayHintLabelPart,
  InlayHintKind,
  InlineValueText,
  InlineValueVariableLookup,
  InlineValueEvaluatableExpression,
  InlineValueContext,
  FoldingRange,
  FoldingRangeKind,
  SelectionRange,
  CallHierarchyItem,
  TypeHierarchyItem,
  Color,
  ColorInformation,
  ColorPresentation,
  SemanticTokens,
  SemanticTokensEdit,
  SemanticTokensEdits,
  SemanticTokensBuilder,
  SemanticTokensLegend,
  ViewColumn,
  CodeActionKind,
  CodeActionTriggerKind,
  InlineCompletionItem,
  InlineCompletionList,
  LinkedEditingRanges,
  SymbolKind,
  SymbolInformation,
  WorkspaceSymbol,
  SymbolTag,
  DocumentHighlight,
  DocumentHighlightKind,
  RelativePattern,
  LanguageModelChatMessage,
  LanguageModelChatMessageRole,
  LanguageModelTextPart,
  LanguageModelToolCallPart,
  LanguageModelToolResultPart,
  LanguageModelToolResult,
  LanguageModelDataPart,
  LanguageModelError,
  DocumentDropOrPasteEditKind,
  DocumentDropOrPasteEdit,
  FileDecoration,
  // Progress types
  QuickPickItem,
  QuickPickItemKind,
  QuickPick,
  InputBox,
  QuickInputButtons,
  // Language Status
  LanguageStatusItem,
  LanguageStatusSeverity,
  // Authentication types
  AuthenticationSession,
  AuthenticationProvider,
  AuthenticationProviderAuthenticationSessionsChangeEvent,
  // Notebook types
  NotebookCell,
  NotebookCellKind,
  NotebookDocument,
  NotebookController,
  NotebookCellExecution,
  NotebookCellExecutionState,
  NotebookCellData,
  NotebookCellOutput,
  NotebookCellOutputItem,
  // Comments types
  CommentController,
  CommentThread,
  Comment,
  CommentMode,
  CommentThreadCollapsibleState,
  // Testing types
  TestController,
  TestItem,
  TestRun,
  TestRunProfile,
  TestRunProfileKind,
  TestRunRequest,
  // TextDocumentContentProvider
  TextDocumentContentProvider,
};

// Version info
export const version = '1.110.0';

// Extension context type
export interface ExtensionContext {
  subscriptions: { dispose(): any }[];
  extensionPath: string;
  extensionUri: Uri;
  extension: Extension<unknown>;
  globalState: Memento;
  workspaceState: Memento;
  secrets: SecretStorageImpl;
  extensionMode: ExtensionMode;
  asAbsolutePath(relativePath: string): string;
  storagePath?: string;
  globalStoragePath: string;
  logPath: string;
  storageUri?: Uri;
  globalStorageUri: Uri;
  logUri: Uri;
  environmentVariableCollection: EnvironmentVariableCollection;
  languageModelAccessInformation?: Record<string, unknown>;
}

export enum EndOfLine {
  LF = 1,
  CRLF = 2,
}

// Enums for compatibility
export enum DiagnosticSeverity {
  Error = 0,
  Warning = 1,
  Information = 2,
  Hint = 3,
}

export enum IndentAction {
  None = 0,
  Indent = 1,
  IndentOutdent = 2,
  Outdent = 3,
}

export enum CompletionItemKind {
  Text = 0,
  Method = 1,
  Function = 2,
  Constructor = 3,
  Field = 4,
  Variable = 5,
  Class = 6,
  Interface = 7,
  Module = 8,
  Property = 9,
  Unit = 10,
  Value = 11,
  Enum = 12,
  Keyword = 13,
  Snippet = 14,
  Color = 15,
  File = 16,
  Reference = 17,
  Folder = 18,
  EnumMember = 19,
  Constant = 20,
  Struct = 21,
  Event = 22,
  Operator = 23,
  TypeParameter = 24,
}
