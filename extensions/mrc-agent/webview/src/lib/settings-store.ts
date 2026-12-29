import { writable } from './store';
import type { AgentModelRef } from './agent/api';

export type AgentModelMap = Record<string, AgentModelRef>;

export function normalizeAgentModelMap(value: unknown): AgentModelMap {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: AgentModelMap = {};
  for (const [agentId, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!agentId || !raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const record = raw as Record<string, unknown>;
    const providerID = typeof record.providerID === 'string' ? record.providerID : '';
    const id = typeof record.id === 'string' ? record.id : '';
    if (!providerID || !id) continue;
    const variant = typeof record.variant === 'string' && record.variant ? record.variant : undefined;
    result[agentId] = variant ? { providerID, id, variant } : { providerID, id };
  }
  return result;
}

export interface AutoApproveSettings {
  readProject: boolean;
  readAll: boolean;
  editProject: boolean;
  editAll: boolean;
  executeSafe: boolean;
  executeAll: boolean;
  gitCommit: boolean;
  gitPush: boolean;
  browser: boolean;
  mcp: boolean;
  notifications: boolean;
  yolo: boolean;
}

export const AUTO_APPROVE_KEYS: Array<keyof AutoApproveSettings> = [
  'readProject',
  'readAll',
  'editProject',
  'editAll',
  'executeSafe',
  'executeAll',
  'gitCommit',
  'gitPush',
  'browser',
  'mcp',
  'notifications',
  'yolo',
];

export const WORKSPACE_AUTO_APPROVE_KEYS: Array<keyof AutoApproveSettings> = [
  'readProject',
  'readAll',
  'editProject',
  'editAll',
  'executeSafe',
  'executeAll',
  'gitCommit',
  'gitPush',
];

export const GLOBAL_AUTO_APPROVE_KEYS: Array<keyof AutoApproveSettings> = [
  'browser',
  'mcp',
  'notifications',
  'yolo',
];

export const DEFAULT_AUTO_APPROVE_SETTINGS: AutoApproveSettings = {
  readProject: true,
  readAll: false,
  editProject: true,
  editAll: false,
  executeSafe: true,
  executeAll: false,
  gitCommit: false,
  gitPush: false,
  browser: false,
  mcp: false,
  notifications: false,
  yolo: false,
};

export function normalizeAutoApproveSettings(value: unknown): AutoApproveSettings {
  const record =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const settings = { ...DEFAULT_AUTO_APPROVE_SETTINGS };
  for (const key of AUTO_APPROVE_KEYS) {
    if (typeof record[key] === 'boolean') settings[key] = record[key] as boolean;
  }
  return settings;
}

export interface WebviewSettings {
  agent: {
    binaryPath: string;
    readPermissionPolicy: 'ask' | 'allow';
    prewarm: boolean;
    autoApprove: AutoApproveSettings;
    isolateAgentProfiles: boolean;
    agentProfiles: AgentModelMap;
  };
}

export const settingsStore = writable<WebviewSettings>({
  agent: {
    binaryPath: '',
    readPermissionPolicy: 'ask',
    prewarm: true,
    autoApprove: { ...DEFAULT_AUTO_APPROVE_SETTINGS },
    isolateAgentProfiles: false,
    agentProfiles: {},
  },
});

export function applyHostSettings(settings: {
  binaryPath?: string;
  readPermissionPolicy?: string;
  prewarm?: boolean;
  autoApprove?: Partial<AutoApproveSettings>;
  isolateAgentProfiles?: boolean;
  agentProfiles?: unknown;
}): void {
  settingsStore.update((current) => ({
    ...current,
    agent: {
      binaryPath: settings.binaryPath ?? current.agent.binaryPath,
      readPermissionPolicy:
        settings.readPermissionPolicy === 'allow' ? 'allow' : 'ask',
      prewarm: settings.prewarm ?? current.agent.prewarm,
      autoApprove: settings.autoApprove
        ? normalizeAutoApproveSettings({ ...current.agent.autoApprove, ...settings.autoApprove })
        : current.agent.autoApprove,
      isolateAgentProfiles:
        settings.isolateAgentProfiles ?? current.agent.isolateAgentProfiles,
      agentProfiles:
        settings.agentProfiles !== undefined
          ? normalizeAgentModelMap(settings.agentProfiles)
          : current.agent.agentProfiles,
    },
  }));
}
