import * as vscode from 'vscode';

export function activate(context: vscode.ExtensionContext) {
  const command = vscode.commands.registerCommand('{{name}}.helloWorld', () => {
    const greeting = vscode.workspace
      .getConfiguration('{{name}}')
      .get<string>('greeting', 'Hello from {{displayName}}!');
    vscode.window.showInformationMessage(greeting);
  });
  context.subscriptions.push(command);
}

export function deactivate() {}
