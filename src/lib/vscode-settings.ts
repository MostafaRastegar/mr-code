import {
  cloneDefaults,
  type AutoIndent,
  type CursorStyle,
  type EditorSettings,
  type QuickSuggestionsOptions,
  type QuickSuggestionsValue,
  type ScrollbarVisibility,
  type Settings,
  type TabCompletion,
  type WordWrap,
} from './settings-schema';

export interface ThemeReference {
  id: string;
  label: string;
}

type JsonRecord = Record<string, unknown>;

const STRUCTURED_KEYS = new Set([
  'editor',
  'theme',
  'terminal',
  'git',
  'workbench',
  'window',
  'files',
  'search',
  'json',
  'languageOverrides',
  'extra',
]);

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function cloneRecord<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function stringRecord(value: unknown): Record<string, string> {
  const result: Record<string, string> = {};
  if (!isRecord(value)) return result;
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'string' && entry.trim()) result[key] = entry;
  }
  return result;
}

function booleanRecord(value: unknown): Record<string, boolean> {
  const result: Record<string, boolean> = {};
  if (!isRecord(value)) return result;
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'boolean') result[key] = entry;
  }
  return result;
}

function sanitizeQuickSuggestions(
  value: unknown
): boolean | QuickSuggestionsOptions | undefined {
  if (typeof value === 'boolean') return value;
  if (!isRecord(value)) return undefined;
  const result: QuickSuggestionsOptions = {};
  const keys: Array<keyof QuickSuggestionsOptions> = ['other', 'comments', 'strings'];
  let hasValue = false;
  for (const key of keys) {
    const entry = value[key];
    if (
      typeof entry === 'boolean' ||
      entry === 'on' ||
      entry === 'off' ||
      entry === 'inline'
    ) {
      result[key] = entry as QuickSuggestionsValue;
      hasValue = true;
    }
  }
  return hasValue ? result : undefined;
}

function sanitizeCodeActionsOnSave(
  value: unknown
): Record<string, boolean | 'explicit' | 'always' | 'never'> | null {
  if (value === null) return {};
  if (!isRecord(value)) return null;
  const result: Record<string, boolean | 'explicit' | 'always' | 'never'> = {};
  for (const [kind, setting] of Object.entries(value)) {
    if (!kind.trim()) continue;
    if (
      typeof setting === 'boolean' ||
      setting === 'explicit' ||
      setting === 'always' ||
      setting === 'never'
    ) {
      result[kind] = setting;
    }
  }
  return result;
}

function applyEditorOption(editor: EditorSettings, key: string, value: unknown): boolean {
  switch (key) {
    case 'fontSize':
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) editor.fontSize = value;
      return true;
    case 'fontFamily':
      if (typeof value === 'string' && value.trim()) editor.fontFamily = value;
      return true;
    case 'fontWeight':
      if (typeof value === 'string' && value.trim()) editor.fontWeight = value;
      else if (typeof value === 'number' && Number.isFinite(value)) editor.fontWeight = String(value);
      return true;
    case 'fontLigatures':
      if (typeof value === 'boolean' || typeof value === 'string') editor.fontLigatures = value;
      return true;
    case 'tabSize':
      if (typeof value === 'number' && Number.isFinite(value) && value >= 1) editor.tabSize = value;
      return true;
    case 'insertSpaces':
      if (typeof value === 'boolean') editor.insertSpaces = value;
      return true;
    case 'formatOnSave':
      if (typeof value === 'boolean') editor.formatOnSave = value;
      return true;
    case 'wordWrap':
      if (
        value === 'off' ||
        value === 'on' ||
        value === 'wordWrapColumn' ||
        value === 'bounded'
      ) {
        editor.wordWrap = value as WordWrap;
      }
      return true;
    case 'wordWrapColumn':
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        editor.wordWrapColumn = Math.floor(value);
      }
      return true;
    case 'lineNumbers':
      if (value === 'on' || value === 'off' || value === 'relative') {
        editor.lineNumbers = value;
      } else if (value === 'interval') {
        editor.lineNumbers = 'on';
      }
      return true;
    case 'minimap.enabled':
      if (typeof value === 'boolean') editor.minimap = value;
      return true;
    case 'rulers':
      if (Array.isArray(value)) {
        editor.rulers = value
          .map((entry) => {
            if (typeof entry === 'number' && Number.isFinite(entry)) return entry;
            if (isRecord(entry) && typeof entry.column === 'number' && Number.isFinite(entry.column)) {
              return entry.column;
            }
            return null;
          })
          .filter((entry): entry is number => entry !== null);
      }
      return true;
    case 'cursorStyle':
      if (
        value === 'line' ||
        value === 'block' ||
        value === 'underline' ||
        value === 'line-thin' ||
        value === 'block-outline' ||
        value === 'underline-thin'
      ) {
        editor.cursorStyle = value as CursorStyle;
      }
      return true;
    case 'cursorWidth':
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
        editor.cursorWidth = value;
      }
      return true;
    case 'smoothScrolling':
      if (typeof value === 'boolean') editor.smoothScrolling = value;
      return true;
    case 'unfoldOnClickAfterEndOfLine':
      if (typeof value === 'boolean') editor.unfoldOnClickAfterEndOfLine = value;
      return true;
    case 'stablePeek':
      if (typeof value === 'boolean') editor.stablePeek = value;
      return true;
    case 'stickyTabStops':
      if (typeof value === 'boolean') editor.stickyTabStops = value;
      return true;
    case 'mouseWheelZoom':
      if (typeof value === 'boolean') editor.mouseWheelZoom = value;
      return true;
    case 'tabCompletion':
      if (value === 'on' || value === 'off' || value === 'onlySnippets') {
        editor.tabCompletion = value as TabCompletion;
      }
      return true;
    case 'quickSuggestions': {
      const sanitized = sanitizeQuickSuggestions(value);
      if (sanitized !== undefined) editor.quickSuggestions = sanitized;
      return true;
    }
    case 'suggest.preview':
      if (typeof value === 'boolean') editor.suggestPreview = value;
      return true;
    case 'renderLineHighlightOnlyWhenFocus':
      if (typeof value === 'boolean') editor.renderLineHighlightOnlyWhenFocus = value;
      return true;
    case 'foldingMaximumRegions':
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        editor.foldingMaximumRegions = Math.floor(value);
      }
      return true;
    case 'inlineSuggest.enabled':
      if (typeof value === 'boolean') editor.inlineSuggestEnabled = value;
      return true;
    case 'wordSeparators':
      if (typeof value === 'string') editor.wordSeparators = value;
      return true;
    case 'scrollbar.verticalScrollbarSize':
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        editor.scrollbarVerticalSize = Math.floor(value);
      }
      return true;
    case 'scrollbar.horizontalScrollbarSize':
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        editor.scrollbarHorizontalSize = Math.floor(value);
      }
      return true;
    case 'scrollbar.vertical':
      if (value === 'auto' || value === 'visible' || value === 'hidden') {
        editor.scrollbarVertical = value as ScrollbarVisibility;
      }
      return true;
    case 'scrollbar.horizontal':
      if (value === 'auto' || value === 'visible' || value === 'hidden') {
        editor.scrollbarHorizontal = value as ScrollbarVisibility;
      }
      return true;
    case 'autoIndent':
      if (
        value === 'none' ||
        value === 'keep' ||
        value === 'brackets' ||
        value === 'advanced' ||
        value === 'full'
      ) {
        editor.autoIndent = value as AutoIndent;
      }
      return true;
    case 'trimAutoWhitespace':
      if (typeof value === 'boolean') editor.trimAutoWhitespace = value;
      return true;
    case 'showUnused':
      if (typeof value === 'boolean') editor.showUnused = value;
      return true;
    case 'defaultFormatter':
      if (typeof value === 'string') editor.defaultFormatter = value;
      return true;
    case 'codeActionsOnSave': {
      const sanitized = sanitizeCodeActionsOnSave(value);
      if (sanitized) editor.codeActionsOnSave = sanitized;
      return true;
    }
    default:
      return false;
  }
}

export function resolveColorTheme(value: unknown, themes: ThemeReference[] = []): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'dark' || normalized === 'light' || normalized === 'high-contrast') {
    return normalized;
  }
  const matched = themes.find(
    (theme) =>
      theme.id.toLowerCase() === normalized || theme.label.toLowerCase() === normalized
  );
  if (matched) return matched.id;
  if (normalized.includes('high contrast') || normalized === 'hc-black' || normalized === 'hc-light') {
    return 'high-contrast';
  }
  if (normalized.includes('light')) return 'light';
  if (normalized.includes('dark')) return 'dark';
  return undefined;
}

export function themeToVscodeValue(themeId: string): string {
  switch (themeId) {
    case 'dark':
      return 'Dark+';
    case 'light':
      return 'Default Light+';
    case 'high-contrast':
      return 'Default High Contrast';
    default:
      return themeId;
  }
}

function applyFlatKey(
  settings: Settings,
  key: string,
  value: unknown,
  themes: ThemeReference[]
): boolean {
  if (key.startsWith('editor.')) {
    return applyEditorOption(settings.editor, key.slice('editor.'.length), value);
  }

  switch (key) {
    case 'terminal.integrated.fontSize':
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        settings.terminal.fontSize = value;
      }
      return true;
    case 'terminal.integrated.fontFamily':
      if (typeof value === 'string' && value.trim()) settings.terminal.fontFamily = value;
      return true;
    case 'terminal.integrated.mouseWheelScrollSensitivity':
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        settings.terminal.scrollSensitivity = value;
      }
      return true;
    case 'git.autofetch':
      if (typeof value === 'boolean') settings.git.autoFetch = value;
      return true;
    case 'git.confirmSync':
      if (typeof value === 'boolean') settings.git.confirmSync = value;
      return true;
    case 'workbench.colorTheme': {
      const resolved = resolveColorTheme(value, themes);
      if (resolved) settings.theme.colorTheme = resolved;
      return true;
    }
    case 'workbench.tree.indent':
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
        settings.workbench.treeIndent = Math.floor(value);
      }
      return true;
    case 'workbench.sideBar.location':
      if (value === 'left' || value === 'right') settings.workbench.sideBarLocation = value;
      return true;
    case 'workbench.activityBar.location':
      if (value === 'default' || value === 'top' || value === 'bottom' || value === 'hidden' || value === 'side') {
        settings.workbench.activityBarLocation = value === 'side' ? 'default' : (value as Settings['workbench']['activityBarLocation']);
      }
      return true;
    case 'workbench.activityBar.visible':
      if (typeof value === 'boolean') {
        settings.workbench.activityBarLocation = value ? 'default' : 'hidden';
      }
      return true;
    case 'workbench.activityBar.compact':
      if (typeof value === 'boolean') settings.workbench.activityBarCompact = value;
      return true;
    case 'workbench.secondarySideBar.defaultVisibility':
      if (value === 'hidden' || value === 'visible') {
        settings.workbench.secondarySideBarDefaultVisibility = value;
      }
      return true;
    case 'workbench.editor.wrapTabs':
      if (typeof value === 'boolean') settings.workbench.wrapTabs = value;
      return true;
    case 'workbench.editor.doubleClickTabToToggleEditorGroupSizes':
      if (value === 'expand' || value === 'maximize' || value === 'off') {
        settings.workbench.editorDoubleClickTabToToggleGroupSizes = value;
      }
      return true;
    case 'workbench.editor.pinnedTabSizing':
      if (value === 'normal' || value === 'shrink' || value === 'compact') {
        settings.workbench.editorPinnedTabSizing = value;
      }
      return true;
    case 'workbench.editor.pinnedTabsOnSeparateRow':
      if (typeof value === 'boolean') settings.workbench.editorPinnedTabsOnSeparateRow = value;
      return true;
    case 'workbench.editor.autoLockGroups':
      if (isRecord(value)) settings.workbench.editorAutoLockGroups = booleanRecord(value);
      return true;
    case 'workbench.editor.showTabs':
      if (typeof value === 'boolean') settings.workbench.editorShowTabs = value;
      return true;
    case 'workbench.editor.labelFormat':
      if (
        value === 'default' ||
        value === 'short' ||
        value === 'medium' ||
        value === 'long'
      ) {
        settings.workbench.editorLabelFormat = value;
      }
      return true;
    case 'workbench.editor.limit.enabled':
      if (typeof value === 'boolean') settings.workbench.editorLimitEnabled = value;
      return true;
    case 'workbench.editor.limit.value':
      if (typeof value === 'number' && Number.isFinite(value) && value >= 1) {
        settings.workbench.editorLimit = Math.floor(value);
      }
      return true;
    case 'workbench.editor.enablePreviewFromQuickOpen':
      if (typeof value === 'boolean') {
        settings.workbench.editorEnablePreviewFromQuickOpen = value;
      }
      return true;
    case 'workbench.editor.centeredLayoutFixedWidth':
      if (typeof value === 'boolean') settings.workbench.centeredLayoutFixedWidth = value;
      return true;
    case 'workbench.notifications.position':
      if (value === 'bottom-right' || value === 'bottom-left' || value === 'top-right') {
        settings.workbench.notificationsPosition = value;
      }
      return true;
    case 'workbench.notifications.showInTitleBar':
      if (typeof value === 'boolean') settings.workbench.notificationsShowInTitleBar = value;
      return true;
    case 'window.density.layout':
      if (value === 'default' || value === 'compact') settings.window.density = value;
      return true;
    case 'workbench.colorCustomizations':
      if (isRecord(value)) settings.workbench.colorCustomizations = stringRecord(value);
      return true;
    case 'files.associations':
      if (isRecord(value)) settings.files.associations = stringRecord(value);
      return true;
    case 'files.exclude':
      if (isRecord(value)) settings.files.exclude = booleanRecord(value);
      return true;
    case 'files.trimTrailingWhitespace':
      if (typeof value === 'boolean') settings.files.trimTrailingWhitespace = value;
      return true;
    case 'search.exclude':
      if (isRecord(value)) settings.search.exclude = booleanRecord(value);
      return true;
    case 'json.validate.enable':
      if (typeof value === 'boolean') settings.json.validate = value;
      return true;
    case 'json.schemaDownload.enable':
      if (typeof value === 'boolean') settings.json.schemaDownload = value;
      return true;
    case 'terminal.integrated.defaultProfile.windows':
      if (typeof value === 'string') settings.terminal.defaultProfile.windows = value;
      return true;
    case 'terminal.integrated.defaultProfile.linux':
      if (typeof value === 'string') settings.terminal.defaultProfile.linux = value;
      return true;
    case 'terminal.integrated.defaultProfile.osx':
      if (typeof value === 'string') settings.terminal.defaultProfile.osx = value;
      return true;
    default:
      return false;
  }
}

function applyLegacySettings(settings: Settings, raw: JsonRecord): void {
  if (isRecord(raw.editor)) {
    for (const [key, value] of Object.entries(raw.editor)) {
      if (key === 'minimap') {
        if (typeof value === 'boolean') settings.editor.minimap = value;
        else if (isRecord(value) && typeof value.enabled === 'boolean') {
          settings.editor.minimap = value.enabled;
        }
        continue;
      }
      applyEditorOption(settings.editor, key, value);
    }
  }
  if (isRecord(raw.theme) && typeof raw.theme.colorTheme === 'string' && raw.theme.colorTheme.trim()) {
    settings.theme.colorTheme = raw.theme.colorTheme;
  }
  if (isRecord(raw.terminal)) {
    if (typeof raw.terminal.fontSize === 'number' && Number.isFinite(raw.terminal.fontSize)) {
      settings.terminal.fontSize = raw.terminal.fontSize;
    }
    if (typeof raw.terminal.fontFamily === 'string' && raw.terminal.fontFamily.trim()) {
      settings.terminal.fontFamily = raw.terminal.fontFamily;
    }
    const sensitivity = raw.terminal.scrollSensitivity ?? raw.terminal.mouseWheelScrollSensitivity;
    if (typeof sensitivity === 'number' && Number.isFinite(sensitivity) && sensitivity > 0) {
      settings.terminal.scrollSensitivity = sensitivity;
    }
    if (isRecord(raw.terminal.defaultProfile)) {
      const profiles = raw.terminal.defaultProfile;
      if (typeof profiles.windows === 'string') settings.terminal.defaultProfile.windows = profiles.windows;
      if (typeof profiles.linux === 'string') settings.terminal.defaultProfile.linux = profiles.linux;
      if (typeof profiles.osx === 'string') settings.terminal.defaultProfile.osx = profiles.osx;
    }
  }
  if (isRecord(raw.git)) {
    if (typeof raw.git.autoFetch === 'boolean') settings.git.autoFetch = raw.git.autoFetch;
    if (typeof raw.git.confirmSync === 'boolean') settings.git.confirmSync = raw.git.confirmSync;
  }
  if (isRecord(raw.workbench)) {
    if (
      typeof raw.workbench.treeIndent === 'number' &&
      Number.isFinite(raw.workbench.treeIndent) &&
      raw.workbench.treeIndent >= 0
    ) {
      settings.workbench.treeIndent = Math.floor(raw.workbench.treeIndent);
    }
    if (raw.workbench.sideBarLocation === 'left' || raw.workbench.sideBarLocation === 'right') {
      settings.workbench.sideBarLocation = raw.workbench.sideBarLocation;
    }
    if (
      raw.workbench.activityBarLocation === 'default' ||
      raw.workbench.activityBarLocation === 'top' ||
      raw.workbench.activityBarLocation === 'bottom' ||
      raw.workbench.activityBarLocation === 'hidden'
    ) {
      settings.workbench.activityBarLocation = raw.workbench.activityBarLocation;
    }
    if (typeof raw.workbench.wrapTabs === 'boolean') {
      settings.workbench.wrapTabs = raw.workbench.wrapTabs;
    }
    if (typeof raw.workbench.activityBarCompact === 'boolean') {
      settings.workbench.activityBarCompact = raw.workbench.activityBarCompact;
    }
    if (
      raw.workbench.secondarySideBarDefaultVisibility === 'hidden' ||
      raw.workbench.secondarySideBarDefaultVisibility === 'visible'
    ) {
      settings.workbench.secondarySideBarDefaultVisibility =
        raw.workbench.secondarySideBarDefaultVisibility;
    }
    if (
      raw.workbench.editorDoubleClickTabToToggleGroupSizes === 'expand' ||
      raw.workbench.editorDoubleClickTabToToggleGroupSizes === 'maximize' ||
      raw.workbench.editorDoubleClickTabToToggleGroupSizes === 'off'
    ) {
      settings.workbench.editorDoubleClickTabToToggleGroupSizes =
        raw.workbench.editorDoubleClickTabToToggleGroupSizes;
    }
    if (
      raw.workbench.editorPinnedTabSizing === 'normal' ||
      raw.workbench.editorPinnedTabSizing === 'shrink' ||
      raw.workbench.editorPinnedTabSizing === 'compact'
    ) {
      settings.workbench.editorPinnedTabSizing = raw.workbench.editorPinnedTabSizing;
    }
    if (typeof raw.workbench.editorPinnedTabsOnSeparateRow === 'boolean') {
      settings.workbench.editorPinnedTabsOnSeparateRow =
        raw.workbench.editorPinnedTabsOnSeparateRow;
    }
    if (isRecord(raw.workbench.editorAutoLockGroups)) {
      settings.workbench.editorAutoLockGroups = booleanRecord(raw.workbench.editorAutoLockGroups);
    }
    if (typeof raw.workbench.editorShowTabs === 'boolean') {
      settings.workbench.editorShowTabs = raw.workbench.editorShowTabs;
    }
    if (
      raw.workbench.notificationsPosition === 'bottom-right' ||
      raw.workbench.notificationsPosition === 'bottom-left' ||
      raw.workbench.notificationsPosition === 'top-right'
    ) {
      settings.workbench.notificationsPosition = raw.workbench.notificationsPosition;
    }
    if (typeof raw.workbench.notificationsShowInTitleBar === 'boolean') {
      settings.workbench.notificationsShowInTitleBar =
        raw.workbench.notificationsShowInTitleBar;
    }
    if (isRecord(raw.workbench.colorCustomizations)) {
      settings.workbench.colorCustomizations = stringRecord(raw.workbench.colorCustomizations);
    }
    if (
      raw.workbench.editorLabelFormat === 'default' ||
      raw.workbench.editorLabelFormat === 'short' ||
      raw.workbench.editorLabelFormat === 'medium' ||
      raw.workbench.editorLabelFormat === 'long'
    ) {
      settings.workbench.editorLabelFormat = raw.workbench.editorLabelFormat;
    }
    if (typeof raw.workbench.editorLimitEnabled === 'boolean') {
      settings.workbench.editorLimitEnabled = raw.workbench.editorLimitEnabled;
    }
    if (
      typeof raw.workbench.editorLimit === 'number' &&
      Number.isFinite(raw.workbench.editorLimit) &&
      raw.workbench.editorLimit >= 1
    ) {
      settings.workbench.editorLimit = Math.floor(raw.workbench.editorLimit);
    }
    if (typeof raw.workbench.editorEnablePreviewFromQuickOpen === 'boolean') {
      settings.workbench.editorEnablePreviewFromQuickOpen =
        raw.workbench.editorEnablePreviewFromQuickOpen;
    }
    if (typeof raw.workbench.centeredLayoutFixedWidth === 'boolean') {
      settings.workbench.centeredLayoutFixedWidth = raw.workbench.centeredLayoutFixedWidth;
    }
  }
  if (isRecord(raw.window)) {
    if (raw.window.density === 'default' || raw.window.density === 'compact') {
      settings.window.density = raw.window.density;
    }
  }
  if (isRecord(raw.files)) {
    if (isRecord(raw.files.associations)) {
      settings.files.associations = stringRecord(raw.files.associations);
    }
    if (isRecord(raw.files.exclude)) {
      settings.files.exclude = booleanRecord(raw.files.exclude);
    }
    if (typeof raw.files.trimTrailingWhitespace === 'boolean') {
      settings.files.trimTrailingWhitespace = raw.files.trimTrailingWhitespace;
    }
  }
  if (isRecord(raw.search) && isRecord(raw.search.exclude)) {
    settings.search.exclude = booleanRecord(raw.search.exclude);
  }
  if (isRecord(raw.json)) {
    if (typeof raw.json.validate === 'boolean') settings.json.validate = raw.json.validate;
    if (typeof raw.json.schemaDownload === 'boolean') {
      settings.json.schemaDownload = raw.json.schemaDownload;
    }
  }
  if (isRecord(raw.languageOverrides)) {
    for (const [scope, overrides] of Object.entries(raw.languageOverrides)) {
      if (isRecord(overrides)) settings.languageOverrides[scope] = cloneRecord(overrides);
    }
  }
  if (isRecord(raw.extra)) {
    Object.assign(settings.extra, cloneRecord(raw.extra));
  }
}

export function vscodeJsonToSettings(
  raw: unknown,
  themes: ThemeReference[] = [],
  options: { includeUnknown?: boolean } = {}
): Settings {
  const settings = cloneDefaults();
  if (!isRecord(raw)) return settings;

  applyLegacySettings(settings, raw);

  for (const [key, value] of Object.entries(raw)) {
    if (key.startsWith('[') && key.endsWith(']')) {
      const scope = key.slice(1, -1).trim();
      if (scope && isRecord(value)) {
        settings.languageOverrides[scope] = cloneRecord(value);
      }
    }
  }

  for (const [key, value] of Object.entries(raw)) {
    if (STRUCTURED_KEYS.has(key) || key === 'extra') continue;
    if (key.startsWith('[') && key.endsWith(']')) continue;
    if (applyFlatKey(settings, key, value, themes)) continue;
    if (options.includeUnknown !== false) settings.extra[key] = value;
  }

  return settings;
}

export function settingsToVscodeJson(settings: Settings): Record<string, unknown> {
  const editor = settings.editor;
  const raw: Record<string, unknown> = { ...cloneRecord(settings.extra) };

  raw['editor.fontSize'] = editor.fontSize;
  raw['editor.fontFamily'] = editor.fontFamily;
  raw['editor.fontWeight'] = editor.fontWeight;
  raw['editor.fontLigatures'] = editor.fontLigatures;
  raw['editor.tabSize'] = editor.tabSize;
  raw['editor.insertSpaces'] = editor.insertSpaces;
  raw['editor.formatOnSave'] = editor.formatOnSave;
  raw['editor.wordWrap'] = editor.wordWrap;
  raw['editor.wordWrapColumn'] = editor.wordWrapColumn;
  raw['editor.lineNumbers'] = editor.lineNumbers;
  raw['editor.minimap.enabled'] = editor.minimap;
  raw['editor.rulers'] = [...editor.rulers];
  raw['editor.cursorStyle'] = editor.cursorStyle;
  raw['editor.cursorWidth'] = editor.cursorWidth;
  raw['editor.smoothScrolling'] = editor.smoothScrolling;
  raw['editor.unfoldOnClickAfterEndOfLine'] = editor.unfoldOnClickAfterEndOfLine;
  raw['editor.stablePeek'] = editor.stablePeek;
  raw['editor.stickyTabStops'] = editor.stickyTabStops;
  raw['editor.mouseWheelZoom'] = editor.mouseWheelZoom;
  raw['editor.tabCompletion'] = editor.tabCompletion;
  raw['editor.quickSuggestions'] =
    typeof editor.quickSuggestions === 'object'
      ? cloneRecord(editor.quickSuggestions)
      : editor.quickSuggestions;
  raw['editor.suggest.preview'] = editor.suggestPreview;
  raw['editor.renderLineHighlightOnlyWhenFocus'] = editor.renderLineHighlightOnlyWhenFocus;
  raw['editor.foldingMaximumRegions'] = editor.foldingMaximumRegions;
  raw['editor.inlineSuggest.enabled'] = editor.inlineSuggestEnabled;
  raw['editor.wordSeparators'] = editor.wordSeparators;
  raw['editor.scrollbar.verticalScrollbarSize'] = editor.scrollbarVerticalSize;
  raw['editor.scrollbar.horizontalScrollbarSize'] = editor.scrollbarHorizontalSize;
  raw['editor.scrollbar.vertical'] = editor.scrollbarVertical;
  raw['editor.scrollbar.horizontal'] = editor.scrollbarHorizontal;
  raw['editor.autoIndent'] = editor.autoIndent;
  raw['editor.trimAutoWhitespace'] = editor.trimAutoWhitespace;
  raw['editor.showUnused'] = editor.showUnused;
  raw['editor.defaultFormatter'] = editor.defaultFormatter;
  raw['editor.codeActionsOnSave'] = cloneRecord(editor.codeActionsOnSave);

  raw['terminal.integrated.fontSize'] = settings.terminal.fontSize;
  raw['terminal.integrated.fontFamily'] = settings.terminal.fontFamily;
  raw['terminal.integrated.mouseWheelScrollSensitivity'] = settings.terminal.scrollSensitivity;
  raw['terminal.integrated.defaultProfile.windows'] = settings.terminal.defaultProfile.windows;
  raw['terminal.integrated.defaultProfile.linux'] = settings.terminal.defaultProfile.linux;
  raw['terminal.integrated.defaultProfile.osx'] = settings.terminal.defaultProfile.osx;

  raw['git.autofetch'] = settings.git.autoFetch;
  raw['git.confirmSync'] = settings.git.confirmSync;

  raw['workbench.colorTheme'] = themeToVscodeValue(settings.theme.colorTheme);
  raw['workbench.tree.indent'] = settings.workbench.treeIndent;
  raw['workbench.sideBar.location'] = settings.workbench.sideBarLocation;
  raw['workbench.activityBar.location'] = settings.workbench.activityBarLocation;
  raw['workbench.activityBar.compact'] = settings.workbench.activityBarCompact;
  raw['workbench.secondarySideBar.defaultVisibility'] =
    settings.workbench.secondarySideBarDefaultVisibility;
  raw['workbench.editor.wrapTabs'] = settings.workbench.wrapTabs;
  raw['workbench.editor.doubleClickTabToToggleEditorGroupSizes'] =
    settings.workbench.editorDoubleClickTabToToggleGroupSizes;
  raw['workbench.editor.pinnedTabSizing'] = settings.workbench.editorPinnedTabSizing;
  raw['workbench.editor.pinnedTabsOnSeparateRow'] =
    settings.workbench.editorPinnedTabsOnSeparateRow;
  raw['workbench.editor.autoLockGroups'] = { ...settings.workbench.editorAutoLockGroups };
  raw['workbench.editor.showTabs'] = settings.workbench.editorShowTabs;
  raw['workbench.editor.labelFormat'] = settings.workbench.editorLabelFormat;
  raw['workbench.editor.limit.enabled'] = settings.workbench.editorLimitEnabled;
  raw['workbench.editor.limit.value'] = settings.workbench.editorLimit;
  raw['workbench.editor.enablePreviewFromQuickOpen'] =
    settings.workbench.editorEnablePreviewFromQuickOpen;
  raw['workbench.editor.centeredLayoutFixedWidth'] =
    settings.workbench.centeredLayoutFixedWidth;
  raw['workbench.notifications.position'] = settings.workbench.notificationsPosition;
  raw['workbench.notifications.showInTitleBar'] = settings.workbench.notificationsShowInTitleBar;
  raw['window.density.layout'] = settings.window.density;
  raw['workbench.colorCustomizations'] = { ...settings.workbench.colorCustomizations };

  raw['files.associations'] = { ...settings.files.associations };
  raw['files.exclude'] = { ...settings.files.exclude };
  raw['files.trimTrailingWhitespace'] = settings.files.trimTrailingWhitespace;
  raw['search.exclude'] = { ...settings.search.exclude };
  raw['json.validate.enable'] = settings.json.validate;
  raw['json.schemaDownload.enable'] = settings.json.schemaDownload;

  for (const [scope, overrides] of Object.entries(settings.languageOverrides)) {
    raw[`[${scope}]`] = cloneRecord(overrides);
  }

  return raw;
}

let cachedDefaultRaw: Record<string, unknown> | null = null;

function defaultVscodeJsonRaw(): Record<string, unknown> {
  if (!cachedDefaultRaw) {
    cachedDefaultRaw = settingsToVscodeJson(cloneDefaults());
  }
  return cachedDefaultRaw;
}

export function settingsToVscodeJsonSparse(settings: Settings): Record<string, unknown> {
  const raw = settingsToVscodeJson(settings);
  const defaults = defaultVscodeJsonRaw();
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (
      Object.prototype.hasOwnProperty.call(defaults, key) &&
      JSON.stringify(value) === JSON.stringify(defaults[key])
    ) {
      continue;
    }
    result[key] = value;
  }
  return result;
}

export function resolveLanguageScope(language?: string, path?: string): string | undefined {
  if (path) {
    const normalized = path.split(/[\\/]/).pop() ?? path;
    const dot = normalized.lastIndexOf('.');
    const ext = dot === -1 ? '' : normalized.slice(dot + 1).toLowerCase();
    if (ext === 'tsx') return 'typescriptreact';
    if (ext === 'jsx') return 'javascriptreact';
    if (ext === 'jsonc') return 'jsonc';
  }
  return language || undefined;
}

export function resolveEditorForFile(
  settings: Settings,
  path?: string,
  language?: string
): EditorSettings {
  const editor: EditorSettings = {
    ...settings.editor,
    rulers: [...settings.editor.rulers],
    quickSuggestions:
      typeof settings.editor.quickSuggestions === 'object'
        ? { ...settings.editor.quickSuggestions }
        : settings.editor.quickSuggestions,
    codeActionsOnSave: { ...settings.editor.codeActionsOnSave },
  };
  const scope = resolveLanguageScope(language, path);
  if (!scope) return editor;
  const overrides = settings.languageOverrides[scope];
  if (!overrides) return editor;
  for (const [key, value] of Object.entries(overrides)) {
    if (!key.startsWith('editor.')) continue;
    applyEditorOption(editor, key.slice('editor.'.length), value);
  }
  return editor;
}

export function resolveScopedSetting(
  settings: Settings,
  key: string,
  path?: string,
  language?: string
): unknown {
  const scope = resolveLanguageScope(language, path);
  if (!scope) return undefined;
  const overrides = settings.languageOverrides[scope];
  if (!overrides || !Object.prototype.hasOwnProperty.call(overrides, key)) return undefined;
  return overrides[key];
}

export function shouldTrimTrailingWhitespace(
  settings: Settings,
  path?: string,
  language?: string
): boolean {
  const scoped = resolveScopedSetting(settings, 'files.trimTrailingWhitespace', path, language);
  if (typeof scoped === 'boolean') return scoped;
  return settings.files.trimTrailingWhitespace;
}

function hasFlatAncestorKey(flat: Record<string, unknown>, key: string): boolean {
  let separator = key.indexOf('.');
  while (separator !== -1) {
    if (Object.prototype.hasOwnProperty.call(flat, key.slice(0, separator))) return true;
    separator = key.indexOf('.', separator + 1);
  }
  return false;
}

export function flattenVscodeJson(raw: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const flattenInto = (prefix: string, value: unknown) => {
    if (
      isRecord(value) &&
      Object.keys(value).length > 0 &&
      !Object.keys(value).some((key) => key.includes('.') || key.startsWith('['))
    ) {
      for (const [key, entry] of Object.entries(value)) {
        flattenInto(`${prefix}.${key}`, entry);
      }
      return;
    }
    result[prefix] = value;
  };
  for (const [key, entry] of Object.entries(raw)) {
    if (key.includes('.') || key.startsWith('[')) {
      result[key] = entry;
    } else {
      flattenInto(key, entry);
    }
  }
  return result;
}

export function flattenToNestedConfig(flat: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(flat)) {
    if (!key.includes('.') || key.startsWith('[') || key.endsWith(']')) {
      result[key] = value;
      continue;
    }
    if (hasFlatAncestorKey(flat, key)) continue;
    const segments = key.split('.');
    let current = result;
    for (let index = 0; index < segments.length - 1; index += 1) {
      const segment = segments[index];
      const next = current[segment];
      if (!isRecord(next)) current[segment] = {};
      current = current[segment] as Record<string, unknown>;
    }
    current[segments[segments.length - 1]] = value;
  }
  return result;
}

export function settingsToExtensionConfig(settings: Settings): Record<string, unknown> {
  return flattenToNestedConfig(settingsToVscodeJson(settings));
}
