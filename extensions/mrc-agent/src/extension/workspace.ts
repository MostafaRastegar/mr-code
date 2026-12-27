import * as vscode from 'vscode';
import type { HostConfig } from '../rpc';
import {
  AUTO_APPROVE_KEYS,
  isAutoApproveSettingKey,
  isWorkspaceAutoApproveKey,
  normalizeAutoApproveSettings,
  withLegacyReadPolicy,
  type AutoApproveSettingKey,
  type AutoApproveSettings,
} from '../autoApprove';

export function currentWorkspaceRoot(): string | null {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null;
}

function inspectLayerValue(
  config: vscode.WorkspaceConfiguration,
  key: string
): boolean | undefined {
  const inspected = config.inspect<boolean>(key);
  if (!inspected) return undefined;
  const record = inspected as Record<string, unknown>;
  const workspaceFolderValue = record.workspaceFolderValue;
  if (typeof workspaceFolderValue === 'boolean') return workspaceFolderValue;
  const workspaceValue = record.workspaceValue;
  if (typeof workspaceValue === 'boolean') return workspaceValue;
  return undefined;
}

function inspectGlobalValue(
  config: vscode.WorkspaceConfiguration,
  key: string
): boolean {
  const inspected = config.inspect<boolean>(key);
  if (inspected) {
    const record = inspected as Record<string, unknown>;
    if (typeof record.globalValue === 'boolean') return record.globalValue;
    if (typeof record.defaultValue === 'boolean') return record.defaultValue;
  }
  return config.get<boolean>(key, false);
}

function readAutoApproveSettings(
  config: vscode.WorkspaceConfiguration,
  legacyReadPolicy: string
): AutoApproveSettings {
  const raw: Record<string, unknown> = {};
  const hasWorkspace = Boolean(currentWorkspaceRoot());
  for (const key of AUTO_APPROVE_KEYS) {
    if (isWorkspaceAutoApproveKey(key)) {
      const workspaceValue = hasWorkspace
        ? inspectLayerValue(config, `autoApprove.${key}`)
        : undefined;
      raw[key] =
        typeof workspaceValue === 'boolean'
          ? workspaceValue
          : inspectGlobalValue(config, `autoApprove.${key}`);
    } else {
      raw[key] = inspectGlobalValue(config, `autoApprove.${key}`);
    }
  }
  return withLegacyReadPolicy(normalizeAutoApproveSettings(raw), legacyReadPolicy);
}

export function readSettings(): {
  binaryPath: string;
  readPermissionPolicy: string;
  prewarm: boolean;
  autoApprove: AutoApproveSettings;
} {
  const config = vscode.workspace.getConfiguration('mrc-agent');
  const readPermissionPolicy = config.get<string>('readPermissionPolicy', 'ask');
  return {
    binaryPath: config.get<string>('binaryPath', '').trim(),
    readPermissionPolicy,
    prewarm: config.get<boolean>('prewarm', true),
    autoApprove: readAutoApproveSettings(config, readPermissionPolicy),
  };
}

export function readHostConfig(): HostConfig {
  const settings = readSettings();
  return {
    workspaceRoot: currentWorkspaceRoot(),
    binaryPath: settings.binaryPath,
    readPermissionPolicy: settings.readPermissionPolicy,
    autoApprove: settings.autoApprove,
  };
}

export async function updateAutoApproveSettings(
  updates: Partial<Record<AutoApproveSettingKey, boolean>>
): Promise<AutoApproveSettings> {
  const config = vscode.workspace.getConfiguration('mrc-agent');
  const hasWorkspace = Boolean(currentWorkspaceRoot());
  for (const [rawKey, value] of Object.entries(updates)) {
    if (!isAutoApproveSettingKey(rawKey) || typeof value !== 'boolean') continue;
    if (isWorkspaceAutoApproveKey(rawKey)) {
      if (
        rawKey === 'readProject' &&
        value === false &&
        config.get<string>('readPermissionPolicy', 'ask') === 'allow'
      ) {
        await config.update(
          'readPermissionPolicy',
          'ask',
          vscode.ConfigurationTarget.Global
        );
      }
      const target = hasWorkspace
        ? vscode.ConfigurationTarget.Workspace
        : vscode.ConfigurationTarget.Global;
      await config.update(`autoApprove.${rawKey}`, value, target);
      continue;
    }
    await config.update(`autoApprove.${rawKey}`, value, vscode.ConfigurationTarget.Global);
  }
  return readHostConfig().autoApprove;
}
