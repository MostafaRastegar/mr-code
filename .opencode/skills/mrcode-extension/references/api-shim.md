# VS Code API Shim Reference

The extension host injects a `vscode` module (`extension-host/src/api/vscode.ts`). Its reported
`version` is `1.93.0`. Extensions are loaded with Node's `require`; bundle to CommonJS and mark
`vscode` as external.

## Available Namespaces

- `window` — `showInformationMessage`, `showWarningMessage`, `showErrorMessage`,
  `showInputBox`, `showQuickPick`, `showOpenDialog`, `showSaveDialog`, `showWorkspaceFolderPick`,
  `createOutputChannel`, `createStatusBarItem`, `setStatusBarMessage`, `createTerminal`,
  `terminals`, `activeTerminal`, `createTreeView`, `registerTreeDataProvider`,
  `createWebviewPanel`, `registerWebviewViewProvider`, `registerWebviewPanelSerializer`, `registerUriHandler`,
  `createTextEditorDecorationType`, `withProgress`, `createQuickPick`, `createInputBox`,
  `activeTextEditor`, `visibleTextEditors`, `activeColorTheme`, terminal/editor/window events.
- `workspace` — `workspaceFolders`, `name`, `rootPath`, `textDocuments`, `getConfiguration`,
  `onDidChangeConfiguration`, `createFileSystemWatcher`, `findFiles`, `openTextDocument`,
  `saveTextDocument`, `saveAll`, `applyEdit`, `getWorkspaceFolder`, `fs`, `isTrusted`,
  document/workspace-folder events, language provider registrations.
- `commands` — `registerCommand`, `registerTextEditorCommand`, `executeCommand`, `getCommands`.
- `languages` — completion, hover, definition, reference, code action, document symbol,
  formatting, rename, signature help, code lens, document link, color, semantic tokens,
  diagnostics collection and related providers.
- `env` — `appName`, `appRoot`, `appHost`, `language`, `machineId`, `sessionId`, `uriScheme`,
  `clipboard`, `shell`, `remoteName`, `uiKind`, `logLevel`, `isTelemetryEnabled`,
  `openExternal`, `asExternalUri`.
- `extensions` — `all`, `getExtension`.
- `debug`, `tasks`, `scm`, `authentication`, `notebooks`, `comments`, `tests`, `lm`.
- Top-level classes/enums used in manifests/examples: `Uri`, `Position`, `Range`, `Selection`,
  `Location`, `Disposable`, `EventEmitter`, `CancellationTokenSource`, `TreeItem`,
  `TreeItemCollapsibleState`, `ThemeIcon`, `ThemeColor`, `MarkdownString`, `StatusBarAlignment`,
  `ViewColumn`, `QuickPickItem`, `ProgressLocation`, `Terminal`, `Pseudoterminal`,
  `ExtensionMode`, `DiagnosticSeverity`, etc.

Always check `extension-host/src/api/vscode.ts` for the exact export before relying on an API.

## Extension Context

```ts
export interface ExtensionContext {
  subscriptions: { dispose(): any }[];
  extensionPath: string;
  extensionUri: Uri;
  globalState: Memento;
  workspaceState: Memento;
  secrets: SecretStorage;
  extensionMode: ExtensionMode;
  asAbsolutePath(relativePath: string): string;
  storageUri?: Uri;
  globalStorageUri: Uri;
  logUri: Uri;
  environmentVariableCollection: EnvironmentVariableCollection;
}
```

## Common Patterns

```ts
import * as vscode from 'vscode';

export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.commands.registerCommand('myExt.run', async () => {
      const name = await vscode.window.showInputBox({ prompt: 'Name' });
      if (!name) return;
      const pick = await vscode.window.showQuickPick(
        [{ label: 'Node.js', description: 'node' }, { label: 'Python', description: 'python' }],
        { placeHolder: 'Runtime' }
      );
      if (!pick) return;
      const terminal = vscode.window.createTerminal({ name: 'My Terminal' });
      terminal.show();
      terminal.sendText(`echo ${name} ${pick.description}`, true);
    })
  );
}

export function deactivate() {}
```

### Notes and Pitfalls

- `showQuickPick(string[])` returns the selected string; `showQuickPick(object[])` returns the
  selected object. `undefined` means the user cancelled.
- `showInputBox` returns `string | undefined`.
- `createTerminal` is asynchronous on the app side: call `show()` and `sendText()` after
  creation; the terminal opens in the panel.
- Messages (`showInformationMessage`, etc.) may include action labels as extra string args and
  resolve to the clicked action or `undefined`.
- `workspace.getConfiguration(section).get(key, defaultValue)` falls back to `defaultValue` when
  no value is stored; do not assume manifest `configuration` defaults are pre-populated in the
  app's configuration store.
- `createTerminal` and its follow-up requests (`terminalShow`, `terminalSendText`, ...) exist in
  the shim, but the current Rust IPC layer does not implement them. For CLI integrations use
  Node's `child_process` (`spawn`/`execFile`) and write results to an OutputChannel instead.
- Webview views/panels use standard `vscode` APIs; MRCode renders them in the Sidebar / overlay
  and injects an `acquireVsCodeApi()` shim. See `references/webviews.md` for CSP, resources, and
  message passing.
- Node built-ins (`fs`, `path`, `child_process`, ...) are available because the extension host
  is a Node.js process. Prefer `vscode` APIs for user-facing UI.
- Avoid top-level side effects; set up everything in `activate` and dispose via
  `context.subscriptions`.
- Keep `deactivate` idempotent for cleanup.
