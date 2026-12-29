import * as vscode from 'vscode';
import type {
  AgentModelProfile,
  AgentModelProfileMap,
  AgentProfileSettingsUpdate,
  HostConfig,
} from '../rpc';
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

export function normalizeAgentProfiles(value: unknown): AgentModelProfileMap {
  let source = value;
  if (typeof source === 'string') {
    const trimmed = source.trim();
    if (!trimmed) return {};
    try {
      source = JSON.parse(trimmed) as unknown;
    } catch {
      return {};
    }
  }
  if (!source || typeof source !== 'object' || Array.isArray(source)) return {};
  const result: AgentModelProfileMap = {};
  for (const [agentId, raw] of Object.entries(source as Record<string, unknown>)) {
    if (!agentId || !raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const record = raw as Record<string, unknown>;
    const providerID = typeof record.providerID === 'string' ? record.providerID.trim() : '';
    const id = typeof record.id === 'string' ? record.id.trim() : '';
    if (!providerID || !id) continue;
    const variant = typeof record.variant === 'string' ? record.variant.trim() : '';
    const profile: AgentModelProfile = variant
      ? { providerID, id, variant }
      : { providerID, id };
    result[agentId] = profile;
  }
  return result;
}

export function readSettings(): {
  binaryPath: string;
  readPermissionPolicy: string;
  prewarm: boolean;
  autoApprove: AutoApproveSettings;
  isolateAgentProfiles: boolean;
  agentProfiles: AgentModelProfileMap;
} {
  const config = vscode.workspace.getConfiguration('mrc-agent');
  const readPermissionPolicy = config.get<string>('readPermissionPolicy', 'ask');
  return {
    binaryPath: config.get<string>('binaryPath', '').trim(),
    readPermissionPolicy,
    prewarm: config.get<boolean>('prewarm', true),
    autoApprove: readAutoApproveSettings(config, readPermissionPolicy),
    isolateAgentProfiles: config.get<boolean>('isolateAgentProfiles', false),
    agentProfiles: normalizeAgentProfiles(config.get<unknown>('agentProfiles', {})),
  };
}

export function readHostConfig(): HostConfig {
  const settings = readSettings();
  return {
    workspaceRoot: currentWorkspaceRoot(),
    binaryPath: settings.binaryPath,
    readPermissionPolicy: settings.readPermissionPolicy,
    autoApprove: settings.autoApprove,
    isolateAgentProfiles: settings.isolateAgentProfiles,
    agentProfiles: settings.agentProfiles,
  };
}

export async function updateAgentProfileSettings(
  updates: AgentProfileSettingsUpdate
): Promise<void> {
  const config = vscode.workspace.getConfiguration('mrc-agent');
  const tasks: Thenable<void>[] = [];
  if (typeof updates.enabled === 'boolean') {
    tasks.push(
      config.update('isolateAgentProfiles', updates.enabled, vscode.ConfigurationTarget.Global)
    );
  }
  if (updates.profiles) {
    const next = normalizeAgentProfiles(config.get<unknown>('agentProfiles', ''));
    for (const [agentId, profile] of Object.entries(updates.profiles)) {
      if (!agentId) continue;
      if (!profile) {
        delete next[agentId];
        continue;
      }
      const normalized = normalizeAgentProfiles({ [agentId]: profile })[agentId];
      if (normalized) next[agentId] = normalized;
    }
    tasks.push(
      config.update('agentProfiles', JSON.stringify(next), vscode.ConfigurationTarget.Global)
    );
  }
  await Promise.all(tasks);
}

export async function updateBinaryPathSetting(path: string): Promise<string> {
  const config = vscode.workspace.getConfiguration('mrc-agent');
  const trimmed = path.trim();
  const target = currentWorkspaceRoot()
    ? vscode.ConfigurationTarget.Workspace
    : vscode.ConfigurationTarget.Global;
  await config.update('binaryPath', trimmed, target);
  return trimmed;
}

export async function updateAutoApproveSettings(
  updates: Partial<Record<AutoApproveSettingKey, boolean>>,
  scope?: 'workspace' | 'global'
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
      const target =
        scope === 'global'
          ? vscode.ConfigurationTarget.Global
          : hasWorkspace
            ? vscode.ConfigurationTarget.Workspace
            : vscode.ConfigurationTarget.Global;
      await config.update(`autoApprove.${rawKey}`, value, target);
      continue;
    }
    await config.update(`autoApprove.${rawKey}`, value, vscode.ConfigurationTarget.Global);
  }
  return readHostConfig().autoApprove;
}
