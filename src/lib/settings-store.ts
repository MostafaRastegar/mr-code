import { writable } from './store';

export interface Settings {
  editor: {
    fontSize: number;
    fontFamily: string;
    tabSize: number;
    insertSpaces: boolean;
    formatOnSave: boolean;
    wordWrap: 'on' | 'off' | 'wordWrapColumn';
    lineNumbers: 'on' | 'off' | 'relative';
    minimap: boolean;
    rulers: number[];
  };
  theme: {
    colorTheme: 'dark' | 'light' | 'high-contrast';
  };
  terminal: {
    fontSize: number;
    fontFamily: string;
  };
  git: {
    autoFetch: boolean;
    confirmSync: boolean;
  };
  agent: {
    binaryPath: string;
    readPermissionPolicy: 'ask' | 'allow';
    prewarm: boolean;
  };
}

const defaultSettings: Settings = {
  editor: {
    fontSize: 14,
    fontFamily: "'Droid Sans Mono', 'Vazirmatn', monospace",
    tabSize: 2,
    insertSpaces: true,
    formatOnSave: false,
    wordWrap: 'off',
    lineNumbers: 'on',
    minimap: true,
    rulers: [],
  },
  theme: {
    colorTheme: 'dark',
  },
  terminal: {
    fontSize: 14,
    fontFamily: "'Droid Sans Mono', 'Vazirmatn', monospace",
  },
  git: {
    autoFetch: false,
    confirmSync: true,
  },
  agent: {
    binaryPath: '',
    readPermissionPolicy: 'ask',
    prewarm: true,
  },
};

function loadSettings(): Settings {
  if (typeof localStorage === 'undefined') return defaultSettings;

  const stored = localStorage.getItem('mrcode-settings');
  if (!stored) return defaultSettings;

  try {
    const parsed = JSON.parse(stored) as Partial<Settings>;
    const settings: Settings = {
      ...defaultSettings,
      ...parsed,
      editor: { ...defaultSettings.editor, ...(parsed.editor ?? {}) },
      theme: { ...defaultSettings.theme, ...(parsed.theme ?? {}) },
      terminal: { ...defaultSettings.terminal, ...(parsed.terminal ?? {}) },
      git: { ...defaultSettings.git, ...(parsed.git ?? {}) },
      agent: { ...defaultSettings.agent, ...(parsed.agent ?? {}) },
    };
    if (settings.editor.fontFamily === "'Fira Code', 'Consolas', monospace") {
      settings.editor.fontFamily = defaultSettings.editor.fontFamily;
    }
    if (settings.terminal.fontFamily === "'Menlo', 'Monaco', 'Courier New', monospace") {
      settings.terminal.fontFamily = defaultSettings.terminal.fontFamily;
    }
    return settings;
  } catch (e) {
    console.error('[Settings] Failed to parse stored settings:', e);
    return defaultSettings;
  }
}

function createSettingsStore() {
  const { subscribe, set, update, getState } = writable<Settings>(loadSettings());

  return {
    subscribe,
    getState,
    set: (value: Settings) => {
      set(value);
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('mrcode-settings', JSON.stringify(value));
      }
    },
    update: (fn: (value: Settings) => Settings) => {
      update((current) => {
        const updated = fn(current);
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('mrcode-settings', JSON.stringify(updated));
        }
        return updated;
      });
    },
    reset: () => {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem('mrcode-settings');
      }
      set(defaultSettings);
    },
  };
}

export const settingsStore = createSettingsStore();
