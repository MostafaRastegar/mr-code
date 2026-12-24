import { writable } from './store';

export interface ExtensionSettings {
  agent: {
    binaryPath: string;
    readPermissionPolicy: string;
  };
  theme: {
    colorTheme: string;
  };
  editor: {
    fontFamily: string;
    fontSize: number;
  };
}

export const settingsStore = writable<ExtensionSettings>({
  agent: {
    binaryPath: '',
    readPermissionPolicy: 'ask',
  },
  theme: {
    colorTheme: 'dark',
  },
  editor: {
    fontFamily: "'Droid Sans Mono', 'Vazirmatn', monospace",
    fontSize: 13,
  },
});
