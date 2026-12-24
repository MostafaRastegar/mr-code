# Webviews, Sidebar Views, and VS Code Compatibility

MRCode now supports standard VS Code webview views (`viewsContainers.activitybar` + a view with
`"type": "webview"` + `window.registerWebviewViewProvider`) and webview panels
(`window.createWebviewPanel`). Write extensions against the standard `vscode` API only so the
same VSIX works in both MRCode and Visual Studio Code.

## Manifest

```json
{
  "contributes": {
    "viewsContainers": {
      "activitybar": [
        {
          "id": "my-extension",
          "title": "My Extension",
          "icon": "media/icon.svg"
        }
      ]
    },
    "views": {
      "my-extension": [
        {
          "id": "my-extension.view",
          "type": "webview",
          "name": "View",
          "contextualTitle": "My Extension"
        }
      ]
    }
  }
}
```

`contributes.viewsContainers.activitybar` entries appear in MRCode's Activity Bar. A container
can contain webview views and tree views. Use `activationEvents: ["onView:<viewId>", ...]`.

## Sidebar webview view

```ts
class MyViewProvider implements vscode.WebviewViewProvider {
  constructor(private readonly extensionUri: vscode.Uri) {}

  resolveWebviewView(view: vscode.WebviewView) {
    view.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'dist')],
    };
    view.webview.html = this.html(view.webview);
    view.webview.onDidReceiveMessage((message) => {
      // handle messages from the webview
    });
  }

  private html(webview: vscode.Webview) {
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview.js')
    );
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview.css')
    );
    const nonce = '...random...';
    return `<!DOCTYPE html>
<html>
<head>
  <meta http-equiv="Content-Security-Policy"
    content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'; font-src ${webview.cspSource} data:; img-src ${webview.cspSource} data: https:;">
  <link rel="stylesheet" href="${styleUri}">
</head>
<body>
  <div id="root"></div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}

export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('my-extension.view', new MyViewProvider(context.extensionUri))
  );
}
```

- `view.webview.asWebviewUri(uri)` returns a loadable URI in both hosts.
- `view.webview.cspSource` returns the correct CSP source in both hosts.
- Use `view.webview.postMessage(...)` and `view.webview.onDidReceiveMessage(...)`.
- MRCode injects an `acquireVsCodeApi()` shim into the iframe so standard VS Code webview
  scripts work unchanged. Your webview script can also read `acquireVsCodeApi()` normally.
- In the webview, listen with `window.addEventListener('message', ...)` exactly as in VS Code.

## Webview panels

`vscode.window.createWebviewPanel(viewType, title, vscode.ViewColumn.Active, options)` works in
both hosts. In MRCode it is presented as a full-window overlay; in VS Code it is a normal editor
panel. `panel.webview`, `panel.title`, `panel.reveal()`, `panel.onDidDispose()`, and
`panel.iconPath` are supported.

## VS Code-only APIs to avoid

The MRCode extension host runs standard Node.js code and implements most commonly used APIs,
but not every API is complete. Keep to features you need and test in MRCode. In particular avoid
depending on `window.createTerminal` for the current IPC host; use Node's `child_process` for CLI
integrations and an OutputChannel for logs. Check `extension-host/src/api/vscode.ts` for the
exact surface supported by MRCode.
