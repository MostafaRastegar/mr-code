import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import * as vscode from 'vscode';
import { resolveCompileDatabase } from '../compileDatabase';
import type { CompilerManager } from '../compiler/manager';
import {
  expandVariables,
  getSettings,
  isCppDocument,
  splitFlags,
  workspaceRoots,
} from '../config';
import {
  fromPosition,
  fromRange,
  hoverContents,
  toCodeAction,
  toCompletionItem,
  toDiagnostic,
  toDocumentSymbol,
  toLocation,
  toRange,
  toSignatureHelp,
  toWorkspaceEdit,
  type LspCompletionItem,
  type LspDiagnostic,
  type LspRange,
  type LspSignatureHelp,
} from './convert';
import { JsonRpcConnection } from './transport';

const CPP_SELECTOR = [{ language: 'c' }, { language: 'cpp' }];

function isExecutableFile(path: string): boolean {
  try {
    const stat = statSync(path);
    if (!stat.isFile()) return false;
    if (process.platform === 'win32') return true;
    return (stat.mode & 0o111) !== 0;
  } catch {
    return false;
  }
}

function expandPath(value: string, root: string): string {
  let expanded = expandVariables(value, { workspaceFolder: root, env: process.env });
  if (expanded.startsWith('~')) {
    expanded = join(homedir(), expanded.slice(1));
  }
  return expanded;
}

function bundledClangdCandidates(context: vscode.ExtensionContext): string[] {
  const binary = process.platform === 'win32' ? 'clangd.exe' : 'clangd';
  const base = context.asAbsolutePath(join('dist', 'server', 'clangd'));
  const candidates: string[] = [];
  try {
    for (const entry of readdirSync(base, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      candidates.push(join(base, entry.name, 'bin', binary));
    }
  } catch {}
  candidates.push(join(base, 'clangd_18.1.3', 'bin', binary));
  return candidates;
}

function findOnPath(name: string): string | undefined {
  const names =
    process.platform === 'win32'
      ? [name, `${name}.exe`, `${name}.cmd`, `${name}.bat`]
      : [name];
  for (const directory of (process.env.PATH ?? '').split(delimiter)) {
    if (!directory) continue;
    for (const candidate of names) {
      const fullPath = join(directory, candidate);
      if (existsSync(fullPath)) return fullPath;
    }
  }
  return undefined;
}

function resolveClangdPath(
  context: vscode.ExtensionContext,
  root: string
): string | undefined {
  const settings = getSettings();
  if (settings.clangdPath) {
    const configured = expandPath(settings.clangdPath, root);
    if (existsSync(configured)) return configured;
  }
  for (const candidate of bundledClangdCandidates(context)) {
    if (isExecutableFile(candidate)) return candidate;
  }
  return findOnPath('clangd');
}

export class CppLanguageServer implements vscode.Disposable {
  private connection?: JsonRpcConnection;
  private started = false;
  private starting?: Promise<void>;
  private initialized = false;
  private unavailable = false;
  private readonly openVersions = new Map<string, number>();
  private readonly diagnostics: vscode.DiagnosticCollection;
  private readonly disposables: vscode.Disposable[] = [];
  private restartTimer?: NodeJS.Timeout;
  private stderrBuffer = '';
  private stopped = false;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly compilerManager: CompilerManager,
    private readonly output: vscode.OutputChannel
  ) {
    this.diagnostics = vscode.languages.createDiagnosticCollection('mrcode-cpp');
    this.disposables.push(this.diagnostics);
  }

  registerProviders(): vscode.Disposable[] {
    const completion = vscode.languages.registerCompletionItemProvider(
      CPP_SELECTOR,
      {
        provideCompletionItems: async (document, position, token, context) => {
          const result = await this.request<any>(
            document,
            'textDocument/completion',
            {
              textDocument: { uri: document.uri.toString() },
              position: fromPosition(position),
              context: {
                triggerKind: context?.triggerKind ?? 1,
                triggerCharacter: context?.triggerCharacter,
              },
            },
            token
          );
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
      '>',
      ':',
      '(',
      '[',
      '<',
      '"'
    );

    const hover = vscode.languages.registerHoverProvider(CPP_SELECTOR, {
      provideHover: async (document, position, token) => {
        const result = await this.request<any>(
          document,
          'textDocument/hover',
          {
            textDocument: { uri: document.uri.toString() },
            position: fromPosition(position),
          },
          token
        );
        if (!result || !result.contents) return undefined;
        const range = result.range ? toRange(result.range) : undefined;
        return new vscode.Hover(hoverContents(result.contents) as any, range);
      },
    });

    const locationProvider = (
      method: string,
      register: (
        selector: any,
        provider: any
      ) => vscode.Disposable
    ) =>
      register(CPP_SELECTOR, {
        provide: async (document: vscode.TextDocument, position: vscode.Position, token?: vscode.CancellationToken) => {
          const result = await this.request<any>(
            document,
            method,
            {
              textDocument: { uri: document.uri.toString() },
              position: fromPosition(position),
            },
            token
          );
          if (!result) return undefined;
          const items = Array.isArray(result) ? result : [result];
          const locations = items
            .filter((item) => item && (item.uri || item.targetUri))
            .map((item) => toLocation(item));
          return locations.length === 0
            ? undefined
            : locations.length === 1
              ? locations[0]
              : locations;
        },
      });

    const definition = locationProvider(
      'textDocument/definition',
      (selector, provider) =>
        vscode.languages.registerDefinitionProvider(selector, {
          provideDefinition: provider.provide,
        })
    );
    const declaration = locationProvider(
      'textDocument/declaration',
      (selector, provider) =>
        vscode.languages.registerDeclarationProvider(selector, {
          provideDeclaration: provider.provide,
        })
    );
    const implementation = locationProvider(
      'textDocument/implementation',
      (selector, provider) =>
        vscode.languages.registerImplementationProvider(selector, {
          provideImplementation: provider.provide,
        })
    );
    const typeDefinition = locationProvider(
      'textDocument/typeDefinition',
      (selector, provider) =>
        vscode.languages.registerTypeDefinitionProvider(selector, {
          provideTypeDefinition: provider.provide,
        })
    );

    const references = vscode.languages.registerReferenceProvider(CPP_SELECTOR, {
      provideReferences: async (document, position, context, token) => {
        const result = await this.request<any>(
          document,
          'textDocument/references',
          {
            textDocument: { uri: document.uri.toString() },
            position: fromPosition(position),
            context: { includeDeclaration: context.includeDeclaration },
          },
          token
        );
        if (!Array.isArray(result)) return undefined;
        return result.map((item) => toLocation(item));
      },
    });

    const documentSymbols = vscode.languages.registerDocumentSymbolProvider(CPP_SELECTOR, {
      provideDocumentSymbols: async (document, token) => {
        const result = await this.request<any>(
          document,
          'textDocument/documentSymbol',
          { textDocument: { uri: document.uri.toString() } },
          token
        );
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

    const documentHighlight = vscode.languages.registerDocumentHighlightProvider(
      CPP_SELECTOR,
      {
        provideDocumentHighlights: async (document, position, token) => {
          const result = await this.request<any>(
            document,
            'textDocument/documentHighlight',
            {
              textDocument: { uri: document.uri.toString() },
              position: fromPosition(position),
            },
            token
          );
          if (!Array.isArray(result)) return [];
          return result.map((item) => ({
            range: toRange(item.range),
            kind: item.kind,
          })) as any;
        },
      }
    );

    const rename = vscode.languages.registerRenameProvider(CPP_SELECTOR, {
      prepareRename: async (document, position, token) => {
        const result = await this.request<any>(
          document,
          'textDocument/prepareRename',
          {
            textDocument: { uri: document.uri.toString() },
            position: fromPosition(position),
          },
          token
        );
        if (!result) return undefined;
        if (result.range) {
          return { range: toRange(result.range), placeholder: result.placeholder ?? '' };
        }
        if (result.start && result.end) {
          const range = toRange(result as LspRange);
          return { range, placeholder: document.getText(range) };
        }
        return undefined;
      },
      provideRenameEdits: async (document, position, newName, token) => {
        const result = await this.request<any>(
          document,
          'textDocument/rename',
          {
            textDocument: { uri: document.uri.toString() },
            position: fromPosition(position),
            newName,
          },
          token
        );
        return toWorkspaceEdit(result) ?? null;
      },
    });

    const signatureHelp = vscode.languages.registerSignatureHelpProvider(
      CPP_SELECTOR,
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
      CPP_SELECTOR,
      {
        provideCodeActions: async (document, range, context, token) => {
          const result = await this.request<any>(
            document,
            'textDocument/codeAction',
            {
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
            },
            token
          );
          if (!Array.isArray(result)) return [];
          return result.map((action) => toCodeAction(action));
        },
        resolveCodeAction: async (action, token) => {
          const data = (action as vscode.CodeAction & { data?: unknown }).data;
          if (data === undefined) return action;
          try {
            const resolved = await this.request<any>(
              undefined,
              'codeAction/resolve',
              {
                title: action.title,
                kind: action.kind,
                data,
              },
              token
            );
            const converted = resolved ? toCodeAction(resolved) : action;
            if (action.edit && !converted.edit) converted.edit = action.edit;
            if (action.command && !converted.command) converted.command = action.command;
            return converted;
          } catch {
            return action;
          }
        },
      },
      {
        providedCodeActionKinds: [
          vscode.CodeActionKind.QuickFix,
          vscode.CodeActionKind.Refactor,
        ],
      }
    );

    const workspaceSymbols = vscode.languages.registerWorkspaceSymbolProvider({
      provideWorkspaceSymbols: async (query) => {
        if (!this.initialized) return [];
        const result = await this.connection
          ?.request<any[]>('workspace/symbol', { query }, 15000)
          .catch(() => undefined);
        if (!Array.isArray(result)) return [];
        return result
          .filter(
            (symbol) =>
              symbol && symbol.name && (symbol.location?.uri || symbol.location?.targetUri)
          )
          .map((symbol) => ({
            name: symbol.name,
            kind: Math.max(0, Math.min(25, (symbol.kind ?? 1) - 1)),
            containerName: symbol.containerName,
            location: symbol.location?.uri
              ? new vscode.Location(
                  vscode.Uri.parse(symbol.location.uri),
                  toRange(symbol.location.range)
                )
              : new vscode.Location(
                  vscode.Uri.parse(symbol.location.targetUri),
                  toRange(symbol.location.targetSelectionRange ?? symbol.location.targetRange)
                ),
          })) as any;
      },
    });

    const formatting = vscode.languages.registerDocumentFormattingEditProvider(
      CPP_SELECTOR,
      {
        provideDocumentFormattingEdits: async (document, options, token) => {
          const result = await this.request<any>(
            document,
            'textDocument/formatting',
            {
              textDocument: { uri: document.uri.toString() },
              options: {
                tabSize: options.tabSize,
                insertSpaces: options.insertSpaces,
              },
            },
            token
          );
          if (!Array.isArray(result)) return [];
          return result.map(
            (edit: any) => new vscode.TextEdit(toRange(edit.range), edit.newText ?? '')
          );
        },
      }
    );

    const rangeFormatting = vscode.languages.registerDocumentRangeFormattingEditProvider(
      CPP_SELECTOR,
      {
        provideDocumentRangeFormattingEdits: (document, range, options, token) =>
          this.request<any>(
            document,
            'textDocument/rangeFormatting',
            {
              textDocument: { uri: document.uri.toString() },
              range: fromRange(range),
              options: {
                tabSize: options.tabSize,
                insertSpaces: options.insertSpaces,
              },
            },
            token
          ).then((result) =>
            Array.isArray(result)
              ? result.map(
                  (edit: any) => new vscode.TextEdit(toRange(edit.range), edit.newText ?? '')
                )
              : []
          ),
      }
    );

    return [
      completion,
      hover,
      definition,
      declaration,
      implementation,
      typeDefinition,
      references,
      documentSymbols,
      documentHighlight,
      rename,
      signatureHelp,
      codeActions,
      workspaceSymbols,
      formatting,
      rangeFormatting,
    ];
  }

  registerEvents(): vscode.Disposable[] {
    const disposables: vscode.Disposable[] = [];
    disposables.push(
      vscode.workspace.onDidOpenTextDocument((document) => {
        if (!isCppDocument(document)) return;
        void this.openDocument(document);
      }),
      vscode.workspace.onDidChangeTextDocument((event) => {
        const document = event.document;
        if (!isCppDocument(document)) return;
        void this.changeDocument(document);
      }),
      vscode.workspace.onDidCloseTextDocument((document) => {
        if (!isCppDocument(document)) return;
        this.closeDocument(document);
      }),
      vscode.workspace.onDidSaveTextDocument((document) => {
        if (!isCppDocument(document)) return;
        this.connection?.notify('textDocument/didSave', {
          textDocument: { uri: document.uri.toString() },
        });
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('mrcode.cpp')) {
          this.scheduleRestart();
        }
      })
    );
    return disposables;
  }

  async start(): Promise<void> {
    if (this.stopped || this.started || this.unavailable) return;
    if (this.starting) return this.starting;
    const settings = getSettings();
    if (settings.languageServer === 'none') {
      this.output.appendLine('C/C++ language server is disabled (mrcode.cpp.languageServer = none).');
      return;
    }
    this.starting = this.startInternal().finally(() => {
      this.starting = undefined;
    });
    return this.starting;
  }

  private async startInternal(): Promise<void> {
    await this.compilerManager.initialize();
    const roots = workspaceRoots();
    const root = roots[0] ?? this.context.extensionPath;
    const clangdPath = resolveClangdPath(this.context, root);
    if (!clangdPath) {
      this.unavailable = true;
      this.output.appendLine(
        'clangd was not found. Install clangd or set mrcode.cpp.clangdPath, then restart the language server.'
      );
      return;
    }
    const settings = getSettings();
    const args: string[] = [];
    if (settings.backgroundIndex) args.push('--background-index');
    if (settings.clangTidy) args.push('--clang-tidy');
    args.push(`--completion-style=${settings.completionStyle}`);
    args.push(`--header-insertion=${settings.headerInsertion}`);
    args.push(`--fallback-style=${settings.fallbackStyle}`);
    const compileDatabase = resolveCompileDatabase(this.context, this.compilerManager, roots);
    if (compileDatabase) {
      args.push(`--compile-commands-dir=${compileDatabase.directory}`);
    }
    const driverPaths = new Set<string>();
    for (const compiler of this.compilerManager.getCompilers()) {
      driverPaths.add(compiler.path);
    }
    const cPath = this.compilerManager.getCompilerPath('c');
    const cppPath = this.compilerManager.getCompilerPath('cpp');
    if (cPath) driverPaths.add(cPath);
    if (cppPath) driverPaths.add(cppPath);
    if (driverPaths.size > 0) {
      args.push(
        `--query-driver=${Array.from(driverPaths)
          .map((entry) => entry.replace(/\\/g, '/'))
          .join(',')}`
      );
    }
    const context = { workspaceFolder: root, env: process.env };
    for (const entry of settings.clangdArguments) {
      args.push(...splitFlags(expandVariables(entry, context)));
    }

    const connection = new JsonRpcConnection();
    this.connection = connection;
    connection.on('stderr', (text) => this.onStderr(text));
    connection.on('error', (error: Error) => {
      this.output.appendLine(`[error] ${error.message}`);
    });
    connection.on('exit', (info: { code?: number; signal?: string }) => {
      this.output.appendLine(
        `Language server exited (code=${info.code ?? 'null'}, signal=${info.signal ?? 'null'}).`
      );
      if (this.connection === connection) {
        this.connection = undefined;
        this.started = false;
        this.initialized = false;
      }
    });
    connection.onNotification((method, params) => this.onNotification(method, params));
    connection.onRequest((method, params) => this.onServerRequest(method, params));

    this.output.appendLine(
      `Starting clangd (${clangdPath})${compileDatabase ? ` with compile database ${compileDatabase.directory}` : ''}...`
    );
    try {
      connection.start(clangdPath, args, {
        cwd: root,
        env: { ...process.env },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.output.appendLine(`Failed to spawn clangd: ${message}`);
      this.connection = undefined;
      this.unavailable = true;
      return;
    }

    const folders = roots.map((folder, index) => ({
      uri: vscode.Uri.file(folder).toString(),
      name: folder.split(/[\\/]/).filter(Boolean).pop() ?? `folder${index}`,
    }));
    const rootUri = folders[0]?.uri ?? vscode.Uri.file(root).toString();

    try {
      await connection.request(
        'initialize',
        {
          processId: process.pid,
          clientInfo: { name: 'mrcode-cpp', version: '1.0.0' },
          rootUri,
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
              declaration: { linkSupport: false },
              implementation: { linkSupport: false },
              typeDefinition: { linkSupport: false },
              references: {},
              documentHighlight: {},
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
                    valueSet: ['quickfix', 'refactor', 'info'],
                  },
                },
                isPreferredSupport: true,
                dataSupport: true,
                resolveSupport: { properties: ['edit', 'command'] },
              },
              formatting: {},
              rangeFormatting: {},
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
          initializationOptions: {},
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
    this.started = true;
    this.initialized = true;
    this.output.appendLine('clangd language server ready.');

    for (const document of vscode.workspace.textDocuments ?? []) {
      if (isCppDocument(document)) {
        await this.openDocument(document);
      }
    }
  }

  private onServerRequest(method: string, params: any): unknown {
    if (method === 'workspace/configuration') {
      const items: Array<{ section?: string }> = Array.isArray(params?.items) ? params.items : [];
      return items.map(() => ({}));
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
      if (diagnostics.length === 0) this.diagnostics.delete(parsed);
      else this.diagnostics.set(parsed, diagnostics);
      return;
    }
    if (method === 'window/logMessage') {
      const type = Number(params?.type ?? 4);
      const message = typeof params?.message === 'string' ? params.message : '';
      if (message && type <= 2) this.output.appendLine(`[server] ${message}`);
      return;
    }
    if (method === 'window/showMessage') {
      const type = Number(params?.type ?? 3);
      const message = typeof params?.message === 'string' ? params.message : '';
      if (!message) return;
      if (type === 1) void vscode.window.showErrorMessage(`C/C++: ${message}`);
      else if (type === 2) void vscode.window.showWarningMessage(`C/C++: ${message}`);
      else this.output.appendLine(`[server] ${message}`);
    }
  }

  private onStderr(text: string): void {
    this.stderrBuffer += text;
    const lines = this.stderrBuffer.split(/\r?\n/);
    this.stderrBuffer = lines.pop() ?? '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed) this.output.appendLine(`[clangd] ${trimmed}`);
    }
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
    if (!this.started && !this.stopped) await this.start();
    if (!this.initialized) return;
    const uri = document.uri.toString();
    if (!this.openVersions.has(uri)) await this.openDocument(document);
    else if (this.openVersions.get(uri) !== document.version) await this.changeDocument(document);
  }

  private async openDocument(document: vscode.TextDocument): Promise<void> {
    if (!this.started && !this.stopped) await this.start();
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
        languageId: document.languageId,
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
    this.connection?.notify('textDocument/didClose', { textDocument: { uri } });
    this.diagnostics.delete(document.uri);
  }

  private async request<T = unknown>(
    document: vscode.TextDocument | undefined,
    method: string,
    params: unknown,
    token?: vscode.CancellationToken
  ): Promise<T | undefined> {
    if (this.stopped) return undefined;
    if (!this.started) await this.start();
    if (!this.initialized || !this.connection) return undefined;
    if (document) await this.ensureDocument(document);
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
              this.output.appendLine(
                `[${method}] ${error instanceof Error ? error.message : String(error)}`
              );
              resolve(undefined);
            });
        });
      }
      return await this.connection.request<T>(method, params);
    } catch (error) {
      this.output.appendLine(
        `[${method}] ${error instanceof Error ? error.message : String(error)}`
      );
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
    this.output.appendLine('Restarting C/C++ language server...');
    this.disposeConnection();
    this.unavailable = false;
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
