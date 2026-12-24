import * as vscode from 'vscode';

export function activate(context: vscode.ExtensionContext) {
  const command = vscode.commands.registerCommand('{{name}}.helloWorld', () => {
    vscode.window.showInformationMessage('Hello from {{displayName}}!');
  });
  context.subscriptions.push(command);
}

export function deactivate() {}
