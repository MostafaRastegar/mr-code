import { promises as fs } from 'node:fs';
import * as vscode from 'vscode';
import type { AgentProfileSettingsUpdate, HostConfig, HostDeps } from '../rpc';
import type { TerminalContentSnapshot, TerminalReadOptions } from '../terminalContent';
import type { AutoApproveSettings } from '../autoApprove';
import {
  currentWorkspaceRoot,
  updateAgentProfileSettings,
  updateAutoApproveSettings,
  updateBinaryPathSetting,
} from './workspace';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface HostDepsController {
  getHostConfig(): HostConfig;
  openCenter(tab?: string): Promise<void>;
  closeCenter(): Promise<void>;
  openAgentFullscreen(): Promise<void>;
  closeAgentFullscreen(): Promise<void>;
  onAutoApproveSettingsUpdated(settings: AutoApproveSettings): Promise<void>;
  onAgentProfileSettingsUpdated(): Promise<void>;
  onAgentConfigUpdated(): Promise<void>;
  syncSessionPermissions(sessionId: string): Promise<void>;
  readTerminalContent(options: TerminalReadOptions): Promise<TerminalContentSnapshot>;
}

export function createHostDeps(
  manager: HostDeps['manager'],
  controller: HostDepsController
): HostDeps {
  return {
    manager,
    getWorkspaceRoot: () => currentWorkspaceRoot(),
    getHostConfig: () => controller.getHostConfig(),
    openFileDialog: async (multiple, title) => {
      const selection = await vscode.window.showOpenDialog({
        canSelectMany: multiple,
        canSelectFiles: true,
        canSelectFolders: false,
        title: title ?? 'Attach files to prompt',
        openLabel: 'Attach',
      });
      if (!selection || selection.length === 0) return null;
      return selection.map((uri) => uri.fsPath);
    },
    openSettings: async () => {
      try {
        await vscode.commands.executeCommand(
          'workbench.action.openSettings',
          '@ext:mrcode.mrc-agent'
        );
      } catch (error) {
        void vscode.window.showInformationMessage(
          'MRCode Agent settings: mrc-agent.binaryPath, mrc-agent.readPermissionPolicy, mrc-agent.prewarm'
        );
        console.warn('[mrc-agent] Failed to open settings:', errorMessage(error));
      }
    },
    reloadWindow: async () => {
      await vscode.commands.executeCommand('workbench.action.reloadWindow');
    },
    openCenter: async (tab) => {
      await controller.openCenter(tab ?? 'overview');
    },
    closeCenter: async () => {
      await controller.closeCenter();
    },
    openAgentFullscreen: async () => {
      await controller.openAgentFullscreen();
    },
    closeAgentFullscreen: async () => {
      await controller.closeAgentFullscreen();
    },
    confirm: async (message, options) => {
      const confirmLabel = options.confirmLabel ?? 'Confirm';
      const cancelLabel = options.cancelLabel ?? 'Cancel';
      const actions = [confirmLabel, cancelLabel];
      if (options.secondaryLabel) actions.push(options.secondaryLabel);
      const level = options.level ?? 'warning';
      const choice =
        level === 'info'
          ? await vscode.window.showInformationMessage(message, { modal: true }, ...actions)
          : level === 'error'
            ? await vscode.window.showErrorMessage(message, { modal: true }, ...actions)
            : await vscode.window.showWarningMessage(message, { modal: true }, ...actions);
      if (choice === confirmLabel) return true;
      if (choice === cancelLabel) return false;
      return undefined;
    },
    input: async (prompt, options) => {
      const result = await vscode.window.showInputBox({
        prompt,
        placeHolder: options.placeholder,
        value: options.value,
      });
      return result === undefined ? null : result;
    },
    notify: async (type, message) => {
      if (type === 'error') void vscode.window.showErrorMessage(message);
      else if (type === 'warning') void vscode.window.showWarningMessage(message);
      else void vscode.window.showInformationMessage(message);
    },
    updateAutoApprove: async (updates, scope) => {
      const settings = await updateAutoApproveSettings(updates, scope);
      await controller.onAutoApproveSettingsUpdated(settings);
      return settings;
    },
    updateAgentProfiles: async (updates: AgentProfileSettingsUpdate) => {
      await updateAgentProfileSettings(updates);
      await controller.onAgentProfileSettingsUpdated();
      return controller.getHostConfig();
    },
    syncSessionPermissions: (sessionId) => controller.syncSessionPermissions(sessionId),
    readFile: async (path) => fs.readFile(String(path), 'utf8'),
    openTextDocument: async (path) => {
      try {
        const document = await vscode.workspace.openTextDocument(vscode.Uri.file(String(path)));
        await vscode.window.showTextDocument(document, { preview: false, preserveFocus: false });
      } catch (error) {
        console.warn('[mrc-agent] Failed to open document:', errorMessage(error));
      }
    },
    readTerminalContent: async (options) => controller.readTerminalContent(options),
    runInTerminal: async (command, title) => {
      const trimmed = String(command ?? '').trim();
      if (!trimmed) return;
      const terminal = vscode.window.createTerminal({
        name: title?.trim() || 'MRC Agent',
      });
      terminal.show(true);
      terminal.sendText(trimmed, true);
    },
    setBinaryPath: async (path) => {
      await updateBinaryPathSetting(path);
      await controller.onAgentConfigUpdated();
    },
    openExternal: async (url) => {
      const value = String(url ?? '').trim();
      if (!/^https?:\/\//i.test(value)) return;
      await vscode.env.openExternal(vscode.Uri.parse(value));
    },
  };
}
