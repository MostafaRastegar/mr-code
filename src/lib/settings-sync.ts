import { invoke } from './tauri';
import { settingsStore, type Settings } from './settings-store';
import { cloneDefaults } from './settings-schema';
import {
  flattenToNestedConfig,
  settingsToVscodeJson,
  settingsToVscodeJsonSparse,
  vscodeJsonToSettings,
  type ThemeReference,
} from './vscode-settings';
import { themeManager } from './theme';
import {
  ensureExtensionSettingsSourcesReady,
  pruneRegisteredExtensionDefaults,
  pruneUnregisteredExtensionSettings,
} from './extension-settings-registry';

let initialized = false;
let unsubscribe: (() => void) | null = null;
let refreshPromise: Promise<Record<string, unknown> | null> | null = null;
let lastKnownFlat: Record<string, unknown> = {};

async function loadThemeReferences(): Promise<ThemeReference[]> {
  try {
    const themes = await themeManager.getAllColorThemes();
    return themes.map((theme) => ({ id: theme.id, label: theme.label }));
  } catch {
    return [];
  }
}

function cleanSettings(settings: Settings): void {
  pruneRegisteredExtensionDefaults(settings);
  pruneUnregisteredExtensionSettings(settings);
}

async function fetchEffectiveConfiguration(): Promise<Record<string, unknown> | null> {
  try {
    const effective = await invoke<Record<string, unknown> | null>('get_session_configuration');
    if (!effective || typeof effective !== 'object' || Array.isArray(effective)) {
      return null;
    }

    await ensureExtensionSettingsSourcesReady();
    const themes = await loadThemeReferences();
    const current = JSON.parse(JSON.stringify(settingsStore.getState())) as Settings;
    cleanSettings(current);
    const merged = { ...settingsToVscodeJsonSparse(current), ...effective };
    const next = vscodeJsonToSettings(merged, themes);
    cleanSettings(next);
    const nextFlat = settingsToVscodeJsonSparse(next);
    const deletions: Record<string, unknown> = {};
    for (const key of Object.keys(effective)) {
      if (!Object.prototype.hasOwnProperty.call(nextFlat, key)) {
        deletions[key] = null;
      }
    }
    settingsStore.setFromBackend(next);
    lastKnownFlat = nextFlat;
    syncFlatSettings(deletions);
    return effective;
  } catch (error) {
    console.error('[SettingsSync] Failed to load backend configuration:', error);
    return null;
  }
}

export async function refreshSettingsFromBackend(): Promise<Record<string, unknown> | null> {
  while (refreshPromise) {
    await refreshPromise;
  }

  refreshPromise = fetchEffectiveConfiguration();
  try {
    return await refreshPromise;
  } finally {
    refreshPromise = null;
  }
}

function syncFlatSettings(flat: Record<string, unknown>): void {
  if (Object.keys(flat).length === 0) {
    return;
  }
  void invoke('sync_vscode_settings', {
    settings: flattenToNestedConfig(flat),
  }).catch(() => {});
}

export async function initializeSettingsSync(): Promise<void> {
  const defaultFlat = settingsToVscodeJson(cloneDefaults());
  await invoke('set_core_configuration_defaults', {
    settings: flattenToNestedConfig(defaultFlat),
  }).catch(() => {});

  const effective = await refreshSettingsFromBackend();

  if (initialized) {
    return;
  }
  initialized = true;

  const currentFlat = settingsToVscodeJsonSparse(settingsStore.getState());
  const missing: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(currentFlat)) {
    if (!effective || !Object.prototype.hasOwnProperty.call(effective, key)) {
      missing[key] = value;
    }
  }
  lastKnownFlat = currentFlat;
  syncFlatSettings(missing);

  unsubscribe = settingsStore.subscribe((settings) => {
    if (settingsStore.isApplyingBackendSettings()) {
      return;
    }
    const nextFlat = settingsToVscodeJsonSparse(settings);
    const changed: Record<string, unknown> = {};
    const keys = new Set([...Object.keys(lastKnownFlat), ...Object.keys(nextFlat)]);
    for (const key of keys) {
      const previousValue = lastKnownFlat[key];
      const nextValue = nextFlat[key];
      if (JSON.stringify(previousValue) !== JSON.stringify(nextValue)) {
        changed[key] = nextValue === undefined ? null : nextValue;
      }
    }
    lastKnownFlat = nextFlat;
    syncFlatSettings(changed);
  });
}

export function disposeSettingsSync(): void {
  if (unsubscribe) {
    unsubscribe();
    unsubscribe = null;
  }
  initialized = false;
}
