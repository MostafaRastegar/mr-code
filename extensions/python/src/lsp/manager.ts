import * as vscode from 'vscode';
import { getSettings, workspaceRoots } from '../config';
import type { InterpreterManager } from '../interpreter/manager';
import {
  fromPosition,
  fromRange,
  hoverContents,
  toCodeAction,
  toCompletionItem,
  toDiagnostic,
  toDocumentSymbol,
  toLocation,
  toSignatureHelp,
  toWorkspaceEdit,
  type LspCompletionItem,
  type LspDiagnostic,
  type LspPosition,
  type LspRange,
  type LspSignatureHelp,
} from './convert';
import { JsonRpcConnection } from './transport';

const PYTHON_SELECTOR = { language: 'python' };

interface ServerCapabilities {
  [key: string]: unknown;
}

export class PythonLanguageServer implements vscode.Disposable {
  private connection?: JsonRpcConnection;
  private started = false;
  private starting?: Promise<void>;
  private initialized = false;
  private readonly openVersions = new Map<string, number>();
  private readonly diagnostics: vscode.DiagnosticCollection;
  private readonly disposables: vscode.Disposable[] = [];
  private restartTimer?: NodeJS.Timeout;
  private stderrBuffer = '';
  private stopped = false;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly interpreterManager: InterpreterManager,
    private readonly output: vscode.OutputChannel
  ) {
    this.diagnostics = vscode.languages.createDiagnosticCollection('mrcode-python');
    this.disposables.push(this.diagnostics);
  }

  registerProviders(): vscode.Disposable[] {
    const completion = vscode.languages.registerCompletionItemProvider(
      PYTHON_SELECTOR,
      {
        provideCompletionItems: async (document, position, token, context) => {
          const result = await this.request<any>(document, 'textDocument/completion', {
            textDocument: { uri: document.uri.toString() },
            position: fromPosition(position),
            context: {
              triggerKind: context?.triggerKind ?? 1,
              triggerCharacter: context?.triggerCharacter,
            },
          }, token);
          if (!result) return [];
          const rawItems: LspCompletionItem[] = Array.isArray(result)
            ? result
            : Array.isArray(result.items)
              ? result.items
              : [];
          return rawItems.map((item) => toCompletionItem(item));
        },
      },
      '.',
      '(',
      '[',
      "'",
      '"'
    );
    const hover = vscode.languages.registerHoverProvider(PYTHON_SELECTOR, {
      provideHover: async (document, position, token) => {
        const result = await this.request<any>(document, 'textDocument/hover', {
          textDocument: { uri: document.uri.toString() },
          position: fromPosition(position),
        }, token);
        if (!result || !result.contents) return undefined;
        const range = result.range ? this.range(result.range) : undefined;
        return new vscode.Hover(hoverContents(result.contents) as any, range);
      },
    });
    const definition = vscode.languages.registerDefinitionProvider(PYTHON_SELECTOR, {
      provideDefinition: async (document, position, token) => {
        const result = await this.request<any>(document, 'textDocument/definition', {
          textDocument: { uri: document.uri.toString() },
          position: fromPosition(position),
        }, token);
        if (!result) return undefined;
        const items = Array.isArray(result) ? result : [result];
        const locations = items
          .filter((item) => item && (item.uri || item.targetUri))
          .map((item) => toLocation(item));
        return locations.length === 0 ? undefined : locations.length === 1 ? locations[0] : locations;
      },
    });
    const references = vscode.languages.registerReferenceProvider(PYTHON_SELECTOR, {
      provideReferences: async (document, position, context, token) => {
        const result = await this.request<any>(document, 'textDocument/references', {
          textDocument: { uri: document.uri.toString() },
          position: fromPosition(position),
          context: { includeDeclaration: context.includeDeclaration },
        }, token);
        if (!Array.isArray(result)) return undefined;
        return result.map((item) => toLocation(item));
      },
    });
    const documentSymbols = vscode.languages.registerDocumentSymbolProvider(PYTHON_SELECTOR, {
      provideDocumentSymbols: async (document, token) => {
        const result = await this.request<any>(document, 'textDocument/documentSymbol', {
          textDocument: { uri: document.uri.toString() },
        }, token);
        if (!Array.isArray(result)) return [];
        return result.map((item) => {
          if (item && item.location && !item.range) {
            return toDocumentSymbol({
              name: item.name,
              kind: item.kind,
              range: item.location.range,
              selectionRange: item.location.range,
            });
          }
          return toDocumentSymbol(item);
        });
      },
    });
    const rename = vscode.languages.registerRenameProvider(PYTHON_SELECTOR, {
      prepareRename: async (document, position, token) => {
        const result = await this.request<any>(document, 'textDocument/prepareRename', {
          textDocument: { uri: document.uri.toString() },
          position: fromPosition(position),
        }, token);
        if (!result) return undefined;
        if (result.range) return { range: this.range(result.range), placeholder: result.placeholder ?? '' };
        if (result.start && result.end) {
          const range = this.range(result as LspRange);
          return { range, placeholder: document.getText(range) };
        }
        return undefined;
      },
      provideRenameEdits: async (document, position, newName, token) => {
        const result = await this.request<any>(document, 'textDocument/rename', {
          textDocument: { uri: document.uri.toString() },
          position: fromPosition(position),
          newName,
        }, token);
        return toWorkspaceEdit(result) ?? null;
      },
    });
    const signatureHelp = vscode.languages.registerSignatureHelpProvider(
      PYTHON_SELECTOR,
      {
        provideSignatureHelp: async (document, position, token, context) => {
          const result = await this.request<LspSignatureHelp | null>(
            document,
            'textDocument/signatureHelp',
            {
              textDocument: { uri: document.uri.toString() },
              position: fromPosition(position),
              context: {
                triggerKind: (context as any)?.triggerKind ?? 1,
                triggerCharacter: (context as any)?.triggerCharacter,
                isRetrigger: false,
              },
            },
            token
          );
          if (!result) return undefined;
          return toSignatureHelp(result);
        },
      },
      '(',
      ','
    );
    const codeActions = vscode.languages.registerCodeActionsProvider(
      PYTHON_SELECTOR,
      {
        provideCodeActions: async (document, range, context, token) => {
          const result = await this.request<any>(document, 'textDocument/codeAction', {
            textDocument: { uri: document.uri.toString() },
            range: fromRange(range),
            context: {
              diagnostics: (context.diagnostics ?? []).map((diagnostic) => ({
                range: fromRange(diagnostic.range),
                severity: this.severityToLsp(diagnostic.severity),
                code: diagnostic.code,
                source: diagnostic.source,
                message: diagnostic.message,
              })),
              only: context.only ? [context.only] : undefined,
              triggerKind: context.triggerKind ?? 1,
            },
          }, token);
          if (!Array.isArray(result)) return [];
          return result.map((action) => toCodeAction(action));
        },
        resolveCodeAction: async (action, token) => {
          const data = (action as vscode.CodeAction & { data?: unknown }).data;
          if (data === undefined) return action;
          try {
            const resolved = await this.request<any>(undefined, 'codeAction/resolve', {
              title: action.title,
              kind: action.kind,
              data,
            }, token);
            const converted = resolved ? toCodeAction(resolved) : action;
            if (action.edit && !converted.edit) converted.edit = action.edit;
            if (action.command && !converted.command) converted.command = action.command;
            return converted;
          } catch {
            return action;
          }
        },
      },
      { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix, vscode.CodeActionKind.SourceOrganizeImports, vscode.CodeActionKind.Refactor] }
    );
    const workspaceSymbols = vscode.languages.registerWorkspaceSymbolProvider({
      provideWorkspaceSymbols: async (query, token) => {
        if (!this.initialized) return [];
        const result = await this.connection
          ?.request<any[]>('workspace/symbol', { query }, 15000)
          .catch(() => undefined);
        if (!Array.isArray(result)) return [];
        return result
          .filter((symbol) => symbol && symbol.name && (symbol.location?.uri || symbol.location?.targetUri))
          .map((symbol) => ({
            name: symbol.name,
            kind: Math.max(0, Math.min(25, (symbol.kind ?? 1) - 1)),
            containerName: symbol.containerName,
            location: symbol.location?.uri
              ? new vscode.Location(
                  vscode.Uri.parse(symbol.location.uri),
                  this.range(symbol.location.range)
                )
              : new vscode.Location(
                  vscode.Uri.parse(symbol.location.targetUri),
                  this.range(symbol.location.targetSelectionRange ?? symbol.location.targetRange)
                ),
          })) as any;
      },
    });
    return [completion, hover, definition, references, documentSymbols, rename, signatureHelp, codeActions, workspaceSymbols];
  }

  registerEvents(): vscode.Disposable[] {
    const disposables: vscode.Disposable[] = [];
    disposables.push(
      vscode.workspace.onDidOpenTextDocument((document) => {
        if (document.languageId !== 'python') return;
        void this.openDocument(document);
      }),
      vscode.workspace.onDidChangeTextDocument((event) => {
        const document = event.document;
        if (document.languageId !== 'python') return;
        void this.changeDocument(document);
      }),
      vscode.workspace.onDidCloseTextDocument((document) => {
        if (document.languageId !== 'python') return;
        this.closeDocument(document);
      }),
      vscode.workspace.onDidSaveTextDocument((document) => {
        if (document.languageId !== 'python') return;
        this.connection?.notify('textDocument/didSave', {
          textDocument: { uri: document.uri.toString() },
        });
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (
          event.affectsConfiguration('mrcode.python') ||
          event.affectsConfiguration('python')
        ) {
          this.scheduleRestart();
        }
      })
    );
    return disposables;
  }

  async start(): Promise<void> {
    if (this.stopped) return;
    if (this.started) return;
    if (this.starting) return this.starting;
    const settings = getSettings();
    if (settings.languageServer === 'none') {
      this.output.appendLine('Python language server is disabled (mrcode.python.languageServer = none).');
      return;
    }
    this.starting = this.startInternal().finally(() => {
      this.starting = undefined;
    });
    return this.starting;
  }

  private async startInternal(): Promise<void> {
    const serverPath = this.context.asAbsolutePath('dist/server/basedpyright/langserver.index.js');
    const interpreter = await this.interpreterManager.ensureInterpreter();
    const root = workspaceRoots()[0] ?? this.context.extensionPath;
    const connection = new JsonRpcConnection();
    this.connection = connection;

    connection.on('stderr', (text: string) => this.onStderr(text));
    connection.on('error', (error: Error) => {
      this.output.appendLine(`[error] ${error.message}`);
    });
    connection.on('exit', (info: { code?: number; signal?: string }) => {
      this.output.appendLine(`Language server exited (code=${info.code ?? 'null'}, signal=${info.signal ?? 'null'}).`);
      if (this.connection === connection) {
        this.connection = undefined;
        this.started = false;
        this.initialized = false;
      }
    });
    connection.onNotification((method, params) => this.onNotification(method, params));
    connection.onRequest((method, params) => this.onServerRequest(method, params));

    this.output.appendLine(`Starting BasedPyright language server (${serverPath})...`);
    try {
      connection.start(process.execPath, [serverPath, '--stdio'], {
        cwd: root,
        env: { ...process.env, PYTHONUNBUFFERED: '1' },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.output.appendLine(`Failed to spawn language server: ${message}`);
      this.connection = undefined;
      return;
    }

    const folders = workspaceRoots().map((folder, index) => ({
      uri: vscode.Uri.file(folder).toString(),
      name: folder.split(/[\\/]/).filter(Boolean).pop() ?? `folder${index}`,
    }));
    const rootUri = folders[0]?.uri;

    try {
      await connection.request(
        'initialize',
        {
          processId: process.pid,
          clientInfo: { name: 'mrcode-python', version: '1.0.0' },
          rootUri: rootUri ?? null,
          workspaceFolders: folders.length > 0 ? folders : null,
          capabilities: {
            textDocument: {
              synchronization: {
                dynamicRegistration: false,
                willSave: false,
                willSaveWaitUntil: false,
                didSave: true,
              },
              completion: {
                completionItem: {
                  snippetSupport: false,
                  documentationFormat: ['markdown', 'plaintext'],
                  commitCharactersSupport: true,
                  preselectSupport: true,
                },
                contextSupport: true,
              },
              hover: { contentFormat: ['markdown', 'plaintext'] },
              definition: { linkSupport: false },
              references: {},
              documentSymbol: { hierarchicalDocumentSymbolSupport: true },
              rename: { prepareSupport: true },
              signatureHelp: {
                signatureInformation: {
                  documentationFormat: ['markdown', 'plaintext'],
                  parameterInformation: { labelOffsetSupport: true },
                },
              },
              codeAction: {
                codeActionLiteralSupport: {
                  codeActionKind: {
                    valueSet: [
                      'quickfix',
                      'refactor',
                      'source.organizeImports',
                    ],
                  },
                },
                isPreferredSupport: true,
                dataSupport: true,
                resolveSupport: { properties: ['edit', 'command'] },
              },
              publishDiagnostics: {
                relatedInformation: true,
                tagSupport: { valueSet: [1, 2] },
              },
            },
            workspace: {
              configuration: true,
              workspaceFolders: true,
              symbol: {},
              applyEdit: true,
            },
            window: { workDoneProgress: false, showMessage: {} },
            general: { positionEncodings: ['utf-16'] },
          },
          initializationOptions: {
            settings: this.serverSettings(),
          },
        },
        60000
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.output.appendLine(`Language server initialization failed: ${message}`);
      connection.dispose();
      this.connection = undefined;
      return;
    }

    connection.notify('initialized', {});
    connection.notify('workspace/didChangeConfiguration', { settings: this.serverSettings() });
    this.started = true;
    this.initialized = true;
    this.output.appendLine('BasedPyright language server ready.');

    for (const document of vscode.workspace.textDocuments ?? []) {
      if (document.languageId === 'python') {
        await this.openDocument(document);
      }
    }
    void interpreter;
  }

  private serverSettings(): Record<string, unknown> {
    const settings = getSettings();
    const interpreter = this.interpreterManager.getInterpreter();
    const analysis = {
      typeCheckingMode: settings.typeCheckingMode,
      diagnosticMode: settings.diagnosticMode,
      extraPaths: settings.extraPaths,
      exclude: settings.exclude,
      autoSearchPaths: true,
      useLibraryCodeForTypes: true,
      autoImportCompletions: true,
    };
    return {
      python: {
        pythonPath: interpreter?.path ?? settings.interpreterPath,
        analysis,
      },
      basedpyright: {
        analysis,
      },
      pyright: {
        ...analysis,
      },
    };
  }

  private onServerRequest(method: string, params: any): unknown {
    if (method === 'workspace/configuration') {
      const items: Array<{ section?: string }> = Array.isArray(params?.items) ? params.items : [];
      const settings = this.serverSettings();
      return items.map((item) => {
        const section = item?.section ?? '';
        if (!section) return settings;
        if (section === 'python' || section === 'basedpyright' || section === 'pyright') {
          return settings[section];
        }
        const value = section.split('.').reduce<any>((current, part) => current?.[part], settings);
        return value ?? null;
      });
    }
    if (method === 'workspace/workspaceFolders') {
      return workspaceRoots().map((folder) => ({
        uri: vscode.Uri.file(folder).toString(),
        name: folder.split(/[\\/]/).filter(Boolean).pop() ?? folder,
      }));
    }
    if (method === 'workspace/applyEdit') {
      const edit = toWorkspaceEdit(params?.edit);
      if (!edit) return { applied: false };
      return vscode.workspace.applyEdit(edit).then((applied) => ({ applied }));
    }
    return null;
  }

  private onNotification(method: string, params: any): void {
    if (method === 'textDocument/publishDiagnostics') {
      const uri = params?.uri;
      if (typeof uri !== 'string') return;
      const diagnostics = Array.isArray(params.diagnostics)
        ? params.diagnostics.map((diagnostic: LspDiagnostic) => toDiagnostic(diagnostic))
        : [];
      const parsed = vscode.Uri.parse(uri);
      if (diagnostics.length === 0) {
        this.diagnostics.delete(parsed);
      } else {
        this.diagnostics.set(parsed, diagnostics);
      }
      return;
    }
    if (method === 'window/logMessage') {
      const type = Number(params?.type ?? 4);
      const message = typeof params?.message === 'string' ? params.message : '';
      if (message && (type <= 2 || message.startsWith('Based'))) {
        this.output.appendLine(`[server] ${message}`);
      }
      return;
    }
    if (method === 'window/showMessage') {
      const type = Number(params?.type ?? 3);
      const message = typeof params?.message === 'string' ? params.message : '';
      if (!message) return;
      if (type === 1) {
        void vscode.window.showErrorMessage(`Python: ${message}`);
      } else if (type === 2) {
        void vscode.window.showWarningMessage(`Python: ${message}`);
      } else {
        this.output.appendLine(`[server] ${message}`);
      }
    }
  }

  private onStderr(text: string): void {
    this.stderrBuffer += text;
    const lines = this.stderrBuffer.split(/\r?\n/);
    this.stderrBuffer = lines.pop() ?? '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      this.output.appendLine(`[stderr] ${trimmed}`);
    }
  }

  private range(range: LspRange): vscode.Range {
    return new vscode.Range(range.start.line, range.start.character, range.end.line, range.end.character);
  }

  private severityToLsp(severity: vscode.DiagnosticSeverity): number {
    switch (severity) {
      case vscode.DiagnosticSeverity.Error:
        return 1;
      case vscode.DiagnosticSeverity.Warning:
        return 2;
      case vscode.DiagnosticSeverity.Information:
        return 3;
      case vscode.DiagnosticSeverity.Hint:
        return 4;
      default:
        return 1;
    }
  }

  private async ensureDocument(document: vscode.TextDocument): Promise<void> {
    if (!this.started && !this.stopped) {
      await this.start();
    }
    if (!this.initialized) return;
    const uri = document.uri.toString();
    if (!this.openVersions.has(uri)) {
      await this.openDocument(document);
    } else if (this.openVersions.get(uri) !== document.version) {
      await this.changeDocument(document);
    }
  }

  private async openDocument(document: vscode.TextDocument): Promise<void> {
    if (!this.started && !this.stopped) {
      await this.start();
    }
    if (!this.initialized || !this.connection) return;
    const uri = document.uri.toString();
    if (this.openVersions.has(uri)) {
      await this.changeDocument(document);
      return;
    }
    this.openVersions.set(uri, document.version);
    this.connection.notify('textDocument/didOpen', {
      textDocument: {
        uri,
        languageId: 'python',
        version: document.version,
        text: document.getText(),
      },
    });
  }

  private async changeDocument(document: vscode.TextDocument): Promise<void> {
    if (!this.initialized || !this.connection) return;
    const uri = document.uri.toString();
    if (!this.openVersions.has(uri)) {
      await this.openDocument(document);
      return;
    }
    if (this.openVersions.get(uri) === document.version) return;
    this.openVersions.set(uri, document.version);
    this.connection.notify('textDocument/didChange', {
      textDocument: { uri, version: document.version },
      contentChanges: [{ text: document.getText() }],
    });
  }

  private closeDocument(document: vscode.TextDocument): void {
    const uri = document.uri.toString();
    if (!this.openVersions.delete(uri)) return;
    this.connection?.notify('textDocument/didClose', {
      textDocument: { uri },
    });
    this.diagnostics.delete(document.uri);
  }

  private async request<T = unknown>(
    document: vscode.TextDocument | undefined,
    method: string,
    params: unknown,
    token?: vscode.CancellationToken
  ): Promise<T | undefined> {
    if (this.stopped) return undefined;
    if (!this.started) {
      await this.start();
    }
    if (!this.initialized || !this.connection) return undefined;
    if (document) {
      await this.ensureDocument(document);
    }
    try {
      if (token) {
        return await new Promise<T | undefined>((resolve) => {
          let settled = false;
          const cancellation = token.onCancellationRequested(() => {
            settled = true;
            resolve(undefined);
          });
          this.connection!
            .request<T>(method, params)
            .then((value) => {
              if (settled) return;
              settled = true;
              cancellation.dispose();
              resolve(value);
            })
            .catch((error) => {
              if (settled) return;
              settled = true;
              cancellation.dispose();
              this.output.appendLine(`[${method}] ${error instanceof Error ? error.message : String(error)}`);
              resolve(undefined);
            });
        });
      }
      return await this.connection.request<T>(method, params);
    } catch (error) {
      this.output.appendLine(`[${method}] ${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    }
  }

  private scheduleRestart(): void {
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = setTimeout(() => {
      this.restartTimer = undefined;
      void this.restart();
    }, 300);
  }

  async restart(): Promise<void> {
    this.output.appendLine('Restarting Python language server...');
    this.disposeConnection();
    if (getSettings().languageServer === 'none') return;
    await this.start();
  }

  private disposeConnection(): void {
    for (const uri of Array.from(this.openVersions.keys())) {
      this.connection?.notify('textDocument/didClose', { textDocument: { uri } });
    }
    this.openVersions.clear();
    this.diagnostics.clear();
    const connection = this.connection;
    this.connection = undefined;
    this.started = false;
    this.initialized = false;
    connection?.dispose();
    this.stderrBuffer = '';
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = undefined;
    }
    if (this.initialized && this.connection) {
      try {
        await this.connection.request('shutdown', undefined, 2000);
        this.connection.notify('exit');
      } catch {}
    }
    this.disposeConnection();
  }

  dispose(): void {
    void this.stop();
    for (const disposable of this.disposables) {
      try {
        disposable.dispose();
      } catch {}
    }
  }
}
