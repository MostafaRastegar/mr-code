import { writable } from './store';

export interface WebviewSettings {
  agent: {
    binaryPath: string;
    readPermissionPolicy: 'ask' | 'allow';
    prewarm: boolean;
  };
}

export const settingsStore = writable<WebviewSettings>({
  agent: {
    binaryPath: '',
    readPermissionPolicy: 'ask',
    prewarm: true,
  },
});

export function applyHostSettings(settings: {
  binaryPath?: string;
  readPermissionPolicy?: string;
  prewarm?: boolean;
}): void {
  settingsStore.update((current) => ({
    ...current,
    agent: {
      binaryPath: settings.binaryPath ?? current.agent.binaryPath,
      readPermissionPolicy:
        settings.readPermissionPolicy === 'allow' ? 'allow' : 'ask',
      prewarm: settings.prewarm ?? current.agent.prewarm,
    },
  }));
}
