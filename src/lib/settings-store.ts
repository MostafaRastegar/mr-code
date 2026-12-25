import { writable } from './store';
import { cloneDefaults, type Settings } from './settings-schema';
import { vscodeJsonToSettings } from './vscode-settings';

export type { Settings } from './settings-schema';

function loadSettings(): Settings {
  if (typeof localStorage === 'undefined') return cloneDefaults();

  const stored = localStorage.getItem('mrcode-settings');
  if (!stored) return cloneDefaults();

  try {
    const parsed = JSON.parse(stored);
    const settings = vscodeJsonToSettings(parsed);
    if (settings.editor.fontFamily === "'Fira Code', 'Consolas', monospace") {
      settings.editor.fontFamily = cloneDefaults().editor.fontFamily;
    }
    if (settings.terminal.fontFamily === "'Menlo', 'Monaco', 'Courier New', monospace") {
      settings.terminal.fontFamily = cloneDefaults().terminal.fontFamily;
    }
    localStorage.setItem('mrcode-settings', JSON.stringify(settings));
    return settings;
  } catch (e) {
    console.error('[Settings] Failed to parse stored settings:', e);
    return cloneDefaults();
  }
}

function createSettingsStore() {
  const { subscribe, set, update, getState } = writable<Settings>(loadSettings());
  let applyingBackendConfiguration = false;

  const saveLocal = (value: Settings) => {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('mrcode-settings', JSON.stringify(value));
    }
  };

  return {
    subscribe,
    getState,
    set: (value: Settings) => {
      set(value);
      saveLocal(value);
    },
    setFromBackend: (value: Settings) => {
      applyingBackendConfiguration = true;
      try {
        set(value);
        saveLocal(value);
      } finally {
        applyingBackendConfiguration = false;
      }
    },
    isApplyingBackendSettings: () => applyingBackendConfiguration,
    update: (fn: (value: Settings) => Settings) => {
      update((current) => {
        const updated = fn(current);
        saveLocal(updated);
        return updated;
      });
    },
    reset: () => {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem('mrcode-settings');
      }
      set(cloneDefaults());
    },
  };
}

export const settingsStore = createSettingsStore();
