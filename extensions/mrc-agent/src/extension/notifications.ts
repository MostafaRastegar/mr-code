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
  let nativeShown = false;
  try {
    await vscode.commands.executeCommand('mrcode.showOsNotification', {
      title,
      body: options.message,
      level,
    });
    nativeShown = true;
  } catch {
    nativeShown = false;
  }

  if (nativeShown) {
    if (level === 'error') void vscode.window.showErrorMessage(options.message);
    else if (level === 'warning') void vscode.window.showWarningMessage(options.message);
    else void vscode.window.showInformationMessage(options.message);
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
  } else {
    void show(options.message);
  }
}
