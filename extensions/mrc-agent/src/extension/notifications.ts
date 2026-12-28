import * as vscode from 'vscode';

export interface HostNotificationOptions {
  title?: string;
  message: string;
  level?: 'info' | 'warning' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}

export async function showHostNotification(options: HostNotificationOptions): Promise<void> {
  const title = options.title ?? 'MRCode Agent';
  const level = options.level ?? 'info';

  let hasNativeHostNotification = false;
  try {
    const commands = await vscode.commands.getCommands(true);
    hasNativeHostNotification = commands.includes('mrcode.showOsNotification');
  } catch {
    hasNativeHostNotification = false;
  }

  if (hasNativeHostNotification) {
    try {
      await vscode.commands.executeCommand('mrcode.showOsNotification', {
        title,
        body: options.message,
        level,
      });
    } catch {
      // OS notification is the only notification channel in MRCode; do not fall back to in-app modals.
    }
    return;
  }

  const show =
    level === 'error'
      ? vscode.window.showErrorMessage
      : level === 'warning'
        ? vscode.window.showWarningMessage
        : vscode.window.showInformationMessage;

  if (options.actionLabel) {
    void show(options.message, options.actionLabel).then((choice) => {
      if (choice === options.actionLabel) options.onAction?.();
    });
    return;
  }

  void show(options.message);
}
