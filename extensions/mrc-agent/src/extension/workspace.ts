import * as vscode from 'vscode';
import type { HostConfig } from '../rpc';

export function currentWorkspaceRoot(): string | null {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null;
}

export function readSettings(): {
  binaryPath: string;
  readPermissionPolicy: string;
  prewarm: boolean;
} {
  const config = vscode.workspace.getConfiguration('mrc-agent');
  return {
    binaryPath: config.get<string>('binaryPath', '').trim(),
    readPermissionPolicy: config.get<string>('readPermissionPolicy', 'ask'),
    prewarm: config.get<boolean>('prewarm', true),
  };
}

export function readHostConfig(): HostConfig {
  const settings = readSettings();
  return {
    workspaceRoot: currentWorkspaceRoot(),
    binaryPath: settings.binaryPath,
    readPermissionPolicy: settings.readPermissionPolicy,
  };
}
