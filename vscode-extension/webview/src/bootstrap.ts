import { initialHostConfig, listenHost, type HostConfig } from './vscode';
import { settingsStore } from './lib/settings-store';
import { workspaceStore } from './stores/workspace';
import { applyEditorsState } from './stores/editor';

export function applyHostConfig(config: HostConfig): void {
  workspaceStore.update((state) => {
    state.rootPath = config.workspaceRoot ?? null;
    return state;
  });
  settingsStore.update((state) => {
    state.agent.binaryPath = config.binaryPath ?? '';
    state.agent.readPermissionPolicy = config.readPermissionPolicy ?? 'ask';
    return state;
  });
}

export function initializeHostBridge(): void {
  applyHostConfig(initialHostConfig);
  listenHost<HostConfig>('host/config', (config) => {
    applyHostConfig({
      workspaceRoot: config.workspaceRoot ?? null,
      binaryPath: config.binaryPath ?? '',
      readPermissionPolicy: config.readPermissionPolicy ?? 'ask',
    });
  });
  listenHost<{ dirtyPaths?: string[]; openPaths?: string[] }>('host/editors', (payload) => {
    applyEditorsState(payload?.dirtyPaths ?? [], payload?.openPaths ?? []);
  });
}
