import { invoke } from './tauri';
import { settingsStore } from './settings-store';
import {
  flattenToNestedConfig,
  settingsToVscodeJson,
  vscodeJsonToSettings,
  type ThemeReference,
} from './vscode-settings';
import { themeManager } from './theme';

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

async function fetchEffectiveConfiguration(): Promise<Record<string, unknown> | null> {
  try {
    const effective = await invoke<Record<string, unknown> | null>('get_session_configuration');
    if (!effective || typeof effective !== 'object' || Array.isArray(effective)) {
      return null;
    }

    const themes = await loadThemeReferences();
    const current = settingsStore.getState();
    const merged = { ...settingsToVscodeJson(current), ...effective };
    const next = vscodeJsonToSettings(merged, themes, { includeUnknown: false });
    next.extra = current.extra;
    settingsStore.setFromBackend(next);
    lastKnownFlat = settingsToVscodeJson(next);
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
  const effective = await refreshSettingsFromBackend();

  if (initialized) {
    return;
  }
  initialized = true;

  const currentFlat = settingsToVscodeJson(settingsStore.getState());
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
    const nextFlat = settingsToVscodeJson(settings);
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
