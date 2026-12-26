import { writable } from './store';

export interface AutoApproveSettings {
  readProject: boolean;
  readAll: boolean;
  editProject: boolean;
  editAll: boolean;
  executeSafe: boolean;
  executeAll: boolean;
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
];

export const GLOBAL_AUTO_APPROVE_KEYS: Array<keyof AutoApproveSettings> = [
  'browser',
  'mcp',
  'notifications',
  'yolo',
];

export const DEFAULT_AUTO_APPROVE_SETTINGS: AutoApproveSettings = {
  readProject: false,
  readAll: false,
  editProject: false,
  editAll: false,
  executeSafe: false,
  executeAll: false,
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
  };
}

export const settingsStore = writable<WebviewSettings>({
  agent: {
    binaryPath: '',
    readPermissionPolicy: 'ask',
    prewarm: true,
    autoApprove: { ...DEFAULT_AUTO_APPROVE_SETTINGS },
  },
});

export function applyHostSettings(settings: {
  binaryPath?: string;
  readPermissionPolicy?: string;
  prewarm?: boolean;
  autoApprove?: Partial<AutoApproveSettings>;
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
    },
  }));
}
