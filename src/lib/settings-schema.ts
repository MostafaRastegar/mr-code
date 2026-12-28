export type WordWrap = 'off' | 'on' | 'wordWrapColumn' | 'bounded';
export type LineNumbers = 'on' | 'off' | 'relative';
export type CursorStyle =
  | 'line'
  | 'block'
  | 'underline'
  | 'line-thin'
  | 'block-outline'
  | 'underline-thin';
export type TabCompletion = 'on' | 'off' | 'onlySnippets';
export type AutoIndent = 'none' | 'keep' | 'brackets' | 'advanced' | 'full';
export type ScrollbarVisibility = 'auto' | 'visible' | 'hidden';
export type QuickSuggestionsValue = boolean | 'on' | 'off' | 'inline';
export type CodeActionsOnSaveValue = boolean | 'explicit' | 'always' | 'never';
export type EditorLabelFormat = 'default' | 'short' | 'medium' | 'long';

export interface TerminalDefaultProfiles {
  windows: string;
  linux: string;
  osx: string;
}

export interface QuickSuggestionsOptions {
  other?: QuickSuggestionsValue;
  comments?: QuickSuggestionsValue;
  strings?: QuickSuggestionsValue;
}

export interface EditorSettings {
  fontSize: number;
  fontFamily: string;
  fontWeight: string;
  fontLigatures: boolean | string;
  tabSize: number;
  insertSpaces: boolean;
  formatOnSave: boolean;
  wordWrap: WordWrap;
  wordWrapColumn: number;
  lineNumbers: LineNumbers;
  minimap: boolean;
  rulers: number[];
  cursorStyle: CursorStyle;
  cursorWidth: number;
  smoothScrolling: boolean;
  unfoldOnClickAfterEndOfLine: boolean;
  stablePeek: boolean;
  stickyTabStops: boolean;
  mouseWheelZoom: boolean;
  tabCompletion: TabCompletion;
  quickSuggestions: boolean | QuickSuggestionsOptions;
  suggestPreview: boolean;
  renderLineHighlightOnlyWhenFocus: boolean;
  foldingMaximumRegions: number;
  inlineSuggestEnabled: boolean;
  wordSeparators: string;
  scrollbarVertical: ScrollbarVisibility;
  scrollbarHorizontal: ScrollbarVisibility;
  scrollbarVerticalSize: number;
  scrollbarHorizontalSize: number;
  autoIndent: AutoIndent;
  trimAutoWhitespace: boolean;
  showUnused: boolean;
  defaultFormatter: string;
  codeActionsOnSave: Record<string, CodeActionsOnSaveValue>;
}

export interface Settings {
  editor: EditorSettings;
  theme: {
    colorTheme: string;
  };
  terminal: {
    fontSize: number;
    fontFamily: string;
    scrollSensitivity: number;
    defaultProfile: TerminalDefaultProfiles;
  };
  git: {
    autoFetch: boolean;
    confirmSync: boolean;
  };
  workbench: {
    treeIndent: number;
    sideBarLocation: 'left' | 'right';
    activityBarLocation: 'default' | 'top' | 'bottom' | 'hidden';
    activityBarCompact: boolean;
    secondarySideBarDefaultVisibility: 'hidden' | 'visible';
    wrapTabs: boolean;
    colorCustomizations: Record<string, string>;
    editorDoubleClickTabToToggleGroupSizes: 'expand' | 'maximize' | 'off';
    editorPinnedTabSizing: 'normal' | 'shrink' | 'compact';
    editorPinnedTabsOnSeparateRow: boolean;
    editorAutoLockGroups: Record<string, boolean>;
    editorShowTabs: boolean;
    notificationsPosition: 'bottom-right' | 'bottom-left' | 'top-right';
    notificationsShowInTitleBar: boolean;
    editorLabelFormat: EditorLabelFormat;
    editorLimitEnabled: boolean;
    editorLimit: number;
    editorEnablePreviewFromQuickOpen: boolean;
    centeredLayoutFixedWidth: boolean;
  };
  window: {
    density: 'default' | 'compact';
  };
  files: {
    associations: Record<string, string>;
    exclude: Record<string, boolean>;
    trimTrailingWhitespace: boolean;
  };
  search: {
    exclude: Record<string, boolean>;
  };
  json: {
    validate: boolean;
    schemaDownload: boolean;
  };
  languageOverrides: Record<string, Record<string, unknown>>;
  extra: Record<string, unknown>;
}

export const defaultSettings: Settings = {
  editor: {
    fontSize: 14,
    fontFamily: "'Droid Sans Mono', 'Vazirmatn', monospace",
    fontWeight: 'normal',
    fontLigatures: false,
    tabSize: 2,
    insertSpaces: true,
    formatOnSave: false,
    wordWrap: 'off',
    wordWrapColumn: 80,
    lineNumbers: 'on',
    minimap: true,
    rulers: [],
    cursorStyle: 'line',
    cursorWidth: 0,
    smoothScrolling: false,
    unfoldOnClickAfterEndOfLine: false,
    stablePeek: false,
    stickyTabStops: false,
    mouseWheelZoom: false,
    tabCompletion: 'off',
    quickSuggestions: true,
    suggestPreview: false,
    renderLineHighlightOnlyWhenFocus: false,
    foldingMaximumRegions: 5000,
    inlineSuggestEnabled: true,
    wordSeparators: "`~!@#$%^&*()-=+[{]}\\|;:'\",.<>/?",
    scrollbarVertical: 'auto',
    scrollbarHorizontal: 'auto',
    scrollbarVerticalSize: 14,
    scrollbarHorizontalSize: 14,
    autoIndent: 'full',
    trimAutoWhitespace: false,
    showUnused: false,
    defaultFormatter: '',
    codeActionsOnSave: {},
  },
  theme: {
    colorTheme: 'dark',
  },
  terminal: {
    fontSize: 14,
    fontFamily: "'Droid Sans Mono', 'Vazirmatn', monospace",
    scrollSensitivity: 1,
    defaultProfile: { windows: '', linux: '', osx: '' },
  },
  git: {
    autoFetch: false,
    confirmSync: true,
  },
  workbench: {
    treeIndent: 8,
    sideBarLocation: 'left',
    activityBarLocation: 'default',
    activityBarCompact: false,
    secondarySideBarDefaultVisibility: 'hidden',
    wrapTabs: false,
    colorCustomizations: {},
    editorDoubleClickTabToToggleGroupSizes: 'expand',
    editorPinnedTabSizing: 'normal',
    editorPinnedTabsOnSeparateRow: false,
    editorAutoLockGroups: { terminal: true },
    editorShowTabs: true,
    notificationsPosition: 'bottom-right',
    notificationsShowInTitleBar: false,
    editorLabelFormat: 'default',
    editorLimitEnabled: false,
    editorLimit: 10,
    editorEnablePreviewFromQuickOpen: false,
    centeredLayoutFixedWidth: true,
  },
  window: {
    density: 'default',
  },
  files: {
    associations: {},
    exclude: {},
    trimTrailingWhitespace: false,
  },
  search: {
    exclude: {},
  },
  json: {
    validate: true,
    schemaDownload: true,
  },
  languageOverrides: {},
  extra: {},
};

export function cloneDefaults(): Settings {
  return {
    ...defaultSettings,
    editor: {
      ...defaultSettings.editor,
      rulers: [...defaultSettings.editor.rulers],
      quickSuggestions:
        typeof defaultSettings.editor.quickSuggestions === 'object'
          ? { ...defaultSettings.editor.quickSuggestions }
          : defaultSettings.editor.quickSuggestions,
      codeActionsOnSave: { ...defaultSettings.editor.codeActionsOnSave },
    },
    theme: { ...defaultSettings.theme },
    terminal: {
      ...defaultSettings.terminal,
      defaultProfile: { ...defaultSettings.terminal.defaultProfile },
    },
    git: { ...defaultSettings.git },
    workbench: {
      ...defaultSettings.workbench,
      colorCustomizations: { ...defaultSettings.workbench.colorCustomizations },
      editorAutoLockGroups: { ...defaultSettings.workbench.editorAutoLockGroups },
    },
    window: { ...defaultSettings.window },
    files: {
      ...defaultSettings.files,
      associations: {},
      exclude: {},
    },
    search: { exclude: {} },
    json: { ...defaultSettings.json },
    languageOverrides: {},
    extra: {},
  };
}
