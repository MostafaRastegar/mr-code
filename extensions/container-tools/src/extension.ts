import * as vscode from 'vscode';
import { ContainerController } from './actions';
import { registerCommands } from './commands';
import { registerComposeSupport } from './language/compose';
import { registerDockerfileSupport } from './language/dockerfile';
import { ContainerExplorerProvider } from './ui/provider';

const VIEW_ID = 'containers.explorer';

export function activate(context: vscode.ExtensionContext): void {
  const controller = new ContainerController(context.extensionUri);
  const provider = new ContainerExplorerProvider(controller, context.extensionUri);

  controller.hooks = {
    onToast: (kind, message) => provider.notify(kind, message),
    onStateChanged: () => provider.scheduleSnapshot(),
  };

  context.subscriptions.push(
    controller,
    vscode.window.registerWebviewViewProvider(VIEW_ID, provider, {
      webviewOptions: { retainContextWhenHidden: true },
    })
  );

  registerCommands(controller, context);
  registerDockerfileSupport(context);
  registerComposeSupport(context);

  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('containers')) {
        provider.scheduleSnapshot();
      }
    })
  );
}

export function deactivate(): void {}
