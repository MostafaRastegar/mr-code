'use client';
import { invoke } from '../lib/tauri';

import { Fragment, lazy, Suspense, useEffect, useRef, useState } from 'react';


import { editorPathToUri, editorStore, isDocumentDirty, type EditorTab, type OpenFile } from '../stores/editor';
import { workspaceStore } from '../stores/workspace';
import { settingsStore } from '../lib/settings-store';
import type { Settings } from '../lib/settings-schema';
import { resolveEditorForFile } from '../lib/vscode-settings';
import { buildMonacoEditorOptions } from '../lib/monaco-options';
import EditorToolbar from './EditorToolbar';
import { debugStore } from '../stores/debug';
import {
  IconBraces,
  IconCircleFilled,
  IconCode,
  IconEye,
  IconFile,
  IconFileCode,
  IconFileSpreadsheet,
  IconFileText,
  IconLock,
  IconPin,
  IconX,
} from '@tabler/icons-react';
import { initializeMonaco } from '../lib/monaco-loader';
import { getMonacoInstance, setMonacoInstance } from '../lib/monaco-instance';
import {
  disposeModelIfOrphaned,
  disposeStaleEditorModels,
  getOrCreateEditorModel,
} from '../lib/monaco-models';
import { saveAllTabs, saveTabFile } from '../lib/editor-save';
import { formatEditorDocument } from '../lib/formatters';
import {
  detectLanguageFromContent,
  isCsvFile,
  isHtmlFile,
  isImageFile,
  isMarkdownFile,
  isSvgFile,
} from '../lib/languages';
import { executeCommand as dispatchCommand } from '../lib/command-dispatcher';
import { layoutStore, notifyLayoutDragEnd, notifyLayoutDragStart } from '../stores/layout';
import ContextMenu from './ContextMenu';
import { EditorWebviewPanel } from './ExtensionWebviewPanels';
import { extensionCommands, systemCommands } from '../lib/contracts/commands';
import { WindowEventName } from '../lib/contracts/events';
import { showAlertPrompt, showConfirmPrompt } from '../stores/windowPrompt';
import { useStoreSelector, useStoreValue } from '../lib/hooks';
import { get } from '../lib/store';
import './EditorArea.css';

const MarkdownPreview = lazy(() => import('./MarkdownPreview'));
const HtmlPreview = lazy(() => import('./HtmlPreview'));
const ImagePreview = lazy(() => import('./ImagePreview'));
const CsvPreview = lazy(() => import('./CsvPreview'));

function getMonacoTheme(theme: string): string {
  switch (theme) {
    case 'light':
      return 'mrcode-light';
    case 'high-contrast':
      return 'mrcode-high-contrast';
    case 'dark':
      return 'mrcode-dark';
    default: {
      const themeType =
        typeof document !== 'undefined'
          ? document.documentElement.getAttribute('data-theme-type')
          : null;
      return themeType === 'light' ? 'mrcode-light' : 'mrcode-dark';
    }
  }
}

const decorationStyleClassCache = new Map<string, string>();
let decorationStyleClassCounter = 0;
const DECORATION_STYLE_FIELDS: Record<string, string> = {
  color: 'color',
  backgroundColor: 'background-color',
  fontStyle: 'font-style',
  fontWeight: 'font-weight',
  textDecoration: 'text-decoration',
  opacity: 'opacity',
  margin: 'margin',
  padding: 'padding',
  letterSpacing: 'letter-spacing',
  lineHeight: 'line-height',
  textShadow: 'text-shadow',
};

function appendDecorationStyleRule(style: Record<string, unknown>): string | undefined {
  if (typeof document === 'undefined') {
    return undefined;
  }
  const declarations: string[] = [];
  for (const [key, value] of Object.entries(style)) {
    const cssProperty = DECORATION_STYLE_FIELDS[key];
    if (!cssProperty || value === undefined || value === null || typeof value === 'object') {
      continue;
    }
    const safeValue = String(value).replace(/[;{}<>]/g, '');
    if (safeValue) {
      declarations.push(`${cssProperty}: ${safeValue}`);
    }
  }
  if (declarations.length === 0) {
    return undefined;
  }
  const ruleBody = `${declarations.join('; ')};`;
  const cached = decorationStyleClassCache.get(ruleBody);
  if (cached) {
    return cached;
  }
  decorationStyleClassCounter += 1;
  const className = `mrcode-decoration-${decorationStyleClassCounter}`;
  let styleElement = document.getElementById('mrcode-decoration-styles') as HTMLStyleElement | null;
  if (!styleElement) {
    styleElement = document.createElement('style');
    styleElement.id = 'mrcode-decoration-styles';
    document.head.appendChild(styleElement);
  }
  styleElement.appendChild(document.createTextNode(`.${className}{${ruleBody}}`));
  decorationStyleClassCache.set(ruleBody, className);
  return className;
}

const INLINE_DECORATION_CLASS = 'mrcode-inline-decoration-ghost';

interface InlineDecorationRender {
  side: 'after' | 'before';
  content: string;
  className: string;
}

function parseInlineDecoration(
  raw: unknown,
  side: 'after' | 'before'
): InlineDecorationRender | undefined {
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  const source = raw as Record<string, unknown>;
  const content =
    typeof source.content === 'string'
      ? source.content
      : typeof source.contentText === 'string'
        ? source.contentText
        : undefined;
  if (!content) {
    return undefined;
  }
  const className = [
    appendDecorationStyleRule(source),
    typeof source.inlineClassName === 'string' ? source.inlineClassName : undefined,
    INLINE_DECORATION_CLASS,
  ]
    .filter(Boolean)
    .join(' ');
  return { side, content, className };
}

function normalizeDecorationHover(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value
      .map((item) => normalizeDecorationHover(item))
      .filter((item) => item !== undefined);
  }
  if (typeof value === 'string') {
    return { value };
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (typeof record.value === 'string') {
      const normalized: Record<string, unknown> = { value: record.value };
      if (record.supportThemeIcons === true) normalized.supportThemeIcons = true;
      if (record.supportHtml === true) normalized.supportHtml = true;
      if (record.isTrusted !== undefined) normalized.isTrusted = record.isTrusted;
      if (record.baseUri !== undefined) normalized.baseUri = record.baseUri;
      return normalized;
    }
  }
  return undefined;
}

function toMonacoDecorationOptions(
  raw: unknown,
  hoverMessage?: unknown
): { options: Record<string, unknown>; inline: InlineDecorationRender[] } {
  const source =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const options: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (key === 'after' || key === 'before' || key in DECORATION_STYLE_FIELDS) {
      continue;
    }
    options[key] = value;
  }
  const rangeClassName = appendDecorationStyleRule(source);
  if (rangeClassName) {
    options.className =
      typeof options.className === 'string' && options.className
        ? `${options.className} ${rangeClassName}`
        : rangeClassName;
  }
  const inline: InlineDecorationRender[] = [];
  const after = parseInlineDecoration(source.after, 'after');
  if (after) {
    inline.push(after);
  }
  const before = parseInlineDecoration(source.before, 'before');
  if (before) {
    inline.push(before);
  }
  if (hoverMessage !== undefined && hoverMessage !== null && options.hoverMessage === undefined) {
    const normalized = normalizeDecorationHover(hoverMessage);
    if (normalized !== undefined) {
      options.hoverMessage = normalized;
    }
  }
  return { options, inline };
}

function buildTokenColorRules(extra: Record<string, unknown>) {
  const custom = extra['editor.tokenColorCustomizations'];
  if (!custom || typeof custom !== 'object' || Array.isArray(custom)) return [];
  const record = custom as Record<string, unknown>;
  const mappings: Record<string, string[]> = {
    comments: ['comment'],
    strings: ['string'],
    keywords: ['keyword'],
    numbers: ['number'],
    types: ['type', 'type.identifier'],
    functions: ['function', 'entity.name.function'],
    variables: ['variable', 'variable.name'],
  };
  const rules: Array<{ token: string; foreground: string }> = [];
  for (const [key, tokens] of Object.entries(mappings)) {
    const value = record[key];
    if (typeof value !== 'string') continue;
    const foreground = value.trim().replace(/^#/, '');
    if (!/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(foreground)) continue;
    for (const token of tokens) rules.push({ token, foreground });
  }
  return rules;
}

function buildMonacoThemeColors(
  defaultBackground: string,
  customizations: Record<string, string>
): Record<string, string> {
  const background = customizations['editor.background'] ?? defaultBackground;
  const colors: Record<string, string> = {
    'editor.background': background,
    'editorGutter.background': background,
    'minimap.background': background,
  };
  if (customizations['editor.foreground']) {
    colors['editor.foreground'] = customizations['editor.foreground'];
  }
  if (customizations['editor.lineHighlightBackground']) {
    colors['editor.lineHighlightBackground'] = customizations['editor.lineHighlightBackground'];
  }
  if (customizations['editor.selectionBackground']) {
    colors['editor.selectionBackground'] = customizations['editor.selectionBackground'];
  }
  if (customizations['editorLineNumber.foreground']) {
    colors['editorLineNumber.foreground'] = customizations['editorLineNumber.foreground'];
  }
  return colors;
}

function buildCsvTokenRules(palette: {
  delimiter: string;
  header: string;
  string: string;
  number: string;
  text: string;
}): Array<{ token: string; foreground: string; fontStyle?: string }> {
  return [
    { token: 'csv.delimiter', foreground: palette.delimiter },
    { token: 'csv.header', foreground: palette.header, fontStyle: 'bold' },
    { token: 'csv.string', foreground: palette.string },
    { token: 'csv.number', foreground: palette.number },
    { token: 'csv.text', foreground: palette.text },
  ];
}

function defineMonacoThemes(
  monaco: any,
  colorCustomizations: Record<string, string> = {},
  extra: Record<string, unknown> = {}
): void {
  const rules = buildTokenColorRules(extra);
  monaco.editor.defineTheme('mrcode-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      ...rules,
      ...buildCsvTokenRules({
        delimiter: 'e06c75',
        header: '61afef',
        string: '98c379',
        number: 'd19a66',
        text: 'abb2bf',
      }),
    ],
    colors: buildMonacoThemeColors('#13171d', colorCustomizations),
  });
  monaco.editor.defineTheme('mrcode-light', {
    base: 'vs',
    inherit: true,
    rules: [
      ...rules,
      ...buildCsvTokenRules({
        delimiter: 'd73a49',
        header: '005cc5',
        string: '22863a',
        number: 'b31d28',
        text: '24292e',
      }),
    ],
    colors: buildMonacoThemeColors('#f7f8fa', colorCustomizations),
  });
  monaco.editor.defineTheme('mrcode-high-contrast', {
    base: 'hc-black',
    inherit: true,
    rules: [
      ...rules,
      ...buildCsvTokenRules({
        delimiter: 'ff7b72',
        header: '79c0ff',
        string: '7ee787',
        number: 'ffa657',
        text: 'ffffff',
      }),
    ],
    colors: buildMonacoThemeColors('#050505', colorCustomizations),
  });
}

let lastThemeSignature: string | null = null;
let lastAppliedThemeName: string | null = null;

function applyMonacoTheme(monaco: any, settings: Settings): void {
  const themeName = getMonacoTheme(settings.theme.colorTheme);
  const signature = JSON.stringify({
    theme: settings.theme.colorTheme,
    colorCustomizations: settings.workbench.colorCustomizations,
    extra: settings.extra,
  });
  if (signature !== lastThemeSignature) {
    defineMonacoThemes(monaco, settings.workbench.colorCustomizations, settings.extra);
    lastThemeSignature = signature;
  }
  if (themeName !== lastAppliedThemeName) {
    monaco.editor.setTheme(themeName);
    lastAppliedThemeName = themeName;
  }
}

function resolveShowUnused(settings: Settings): boolean {
  return (
    settings.editor.showUnused ||
    settings.languageOverrides.typescript?.['editor.showUnused'] === true ||
    settings.languageOverrides.typescriptreact?.['editor.showUnused'] === true
  );
}

let lastTypeScriptShowUnused: boolean | null = null;
let lastTypeScriptCompilerOptions: any = null;
let lastJavaScriptCompilerOptions: any = null;
let typeScriptWorkersMayBeRunning = false;
let typeScriptDiagnosticsConfigured = false;
let lastJsonDiagnostics: { validate: boolean; schemaDownload: boolean } | null = null;

function isTypeScriptLanguage(language: string): boolean {
  return (
    language === 'typescript' ||
    language === 'javascript' ||
    language === 'typescriptreact' ||
    language === 'javascriptreact'
  );
}

function configureTypeScriptDiagnostics(monaco: any): void {
  if (typeScriptDiagnosticsConfigured) return;
  typeScriptDiagnosticsConfigured = true;
  monaco.languages.typescript.typescriptDefaults.setDiagnosticsOptions({
    noSemanticValidation: false,
    noSyntaxValidation: false,
    diagnosticCodesToIgnore: [],
  });
  monaco.languages.typescript.javascriptDefaults.setDiagnosticsOptions({
    noSemanticValidation: false,
    noSyntaxValidation: false,
    diagnosticCodesToIgnore: [],
  });
}

function configureJsonDiagnostics(
  monaco: any,
  validate: boolean,
  schemaDownload: boolean
): void {
  const jsonDefaults = monaco.languages.json?.jsonDefaults;
  if (!jsonDefaults) return;
  if (
    lastJsonDiagnostics &&
    lastJsonDiagnostics.validate === validate &&
    lastJsonDiagnostics.schemaDownload === schemaDownload
  ) {
    return;
  }
  lastJsonDiagnostics = { validate, schemaDownload };
  try {
    jsonDefaults.setDiagnosticsOptions({ validate, enableSchemaRequest: schemaDownload });
  } catch (error) {
    console.warn('[EditorArea] Failed to set JSON diagnostics options:', error);
  }
}

function configureTypeScriptDefaults(monaco: any, showUnused: boolean): void {
  if (lastTypeScriptShowUnused === showUnused) return;
  lastTypeScriptShowUnused = showUnused;

  const typescriptOptions = {
    target: monaco.languages.typescript.ScriptTarget.ES2020,
    allowNonTsExtensions: true,
    moduleResolution: monaco.languages.typescript.ModuleResolutionKind.NodeJs,
    module: monaco.languages.typescript.ModuleKind.CommonJS,
    noEmit: true,
    esModuleInterop: true,
    jsx: monaco.languages.typescript.JsxEmit.React,
    reactNamespace: 'React',
    allowJs: true,
    typeRoots: ['node_modules/@types'],
    noUnusedLocals: showUnused,
    noUnusedParameters: showUnused,
  };

  const javascriptOptions = {
    target: monaco.languages.typescript.ScriptTarget.ES2020,
    allowNonTsExtensions: true,
    moduleResolution: monaco.languages.typescript.ModuleResolutionKind.NodeJs,
    module: monaco.languages.typescript.ModuleKind.CommonJS,
    noEmit: true,
    esModuleInterop: true,
    allowJs: true,
    jsx: monaco.languages.typescript.JsxEmit.React,
    noUnusedLocals: showUnused,
    noUnusedParameters: showUnused,
  };

  lastTypeScriptCompilerOptions = typescriptOptions;
  lastJavaScriptCompilerOptions = javascriptOptions;
  typeScriptWorkersMayBeRunning = true;

  monaco.languages.typescript.typescriptDefaults.setCompilerOptions(typescriptOptions);
  monaco.languages.typescript.javascriptDefaults.setCompilerOptions(javascriptOptions);
}

function isTypeScriptLibModel(model: any): boolean {
  const path = String(model?.uri?.path ?? model?.uri?.toString?.() ?? '');
  return /(^|\/)lib\.[^/]+\.d\.ts$/i.test(path);
}

function isModelAttachedToEditor(monaco: any, model: any): boolean {
  try {
    const editors = monaco.editor.getEditors?.() ?? [];
    return editors.some((editor: any) => {
      try {
        return editor.getModel() === model;
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}

function stopIdleTypeScriptWorkers(monaco: any): void {
  if (!monaco || !typeScriptWorkersMayBeRunning) return;
  if (!lastTypeScriptCompilerOptions || !lastJavaScriptCompilerOptions) return;

  const models: any[] = monaco.editor.getModels();
  const hasUserTypeScriptModels = models.some((model: any) => {
    if (!model || model.isDisposed?.()) return false;
    return isTypeScriptLanguage(model.getLanguageId()) && !isTypeScriptLibModel(model);
  });
  if (hasUserTypeScriptModels) {
    typeScriptWorkersMayBeRunning = true;
    return;
  }

  typeScriptWorkersMayBeRunning = false;
  for (const model of models) {
    if (!model || model.isDisposed?.()) continue;
    if (!isTypeScriptLibModel(model)) continue;
    if (isModelAttachedToEditor(monaco, model)) continue;
    try {
      model.dispose();
    } catch {
    }
  }

  try {
    monaco.languages.typescript.typescriptDefaults.setCompilerOptions(
      lastTypeScriptCompilerOptions
    );
    monaco.languages.typescript.javascriptDefaults.setCompilerOptions(
      lastJavaScriptCompilerOptions
    );
  } catch (error) {
    console.warn('[EditorArea] Failed to stop idle TypeScript workers:', error);
  }
}

function getFileIcon(label: string) {
  if (
    label.endsWith('.rs') ||
    label.endsWith('.ts') ||
    label.endsWith('.js') ||
    label.endsWith('.svelte')
  ) {
    return IconFileCode;
  }
  if (label.endsWith('.json')) return IconBraces;
  if (label.endsWith('.md')) return IconFileText;
  if (/\.(csv|tsv)$/i.test(label)) return IconFileSpreadsheet;
  return IconFile;
}

function tabPathDescription(
  path: string,
  rootPath: string | null,
  format: 'default' | 'short' | 'medium' | 'long'
): string {
  if (format === 'default') return '';
  const normalized = path.replace(/\\/g, '/');
  const parts = normalized.split('/').filter(Boolean);
  if (parts.length <= 1) return '';
  const dirParts = parts.slice(0, -1);
  if (format === 'short') return dirParts[dirParts.length - 1] ?? '';
  const root = rootPath ? rootPath.replace(/\\/g, '/').replace(/\/+$/, '') : '';
  if (format === 'medium') {
    if (root && normalized.toLowerCase().startsWith(`${root.toLowerCase()}/`)) {
      return normalized.slice(root.length + 1).split('/').slice(0, -1).join('/');
    }
    return dirParts.join('/');
  }
  return dirParts.join('/');
}

export default function EditorArea({
  groupId = 'group-1',
  onClosePane,
}: {
  groupId?: string;
  onClosePane?: () => void;
}) {
  const editorState = useStoreValue(editorStore);
  const wrapTabs = useStoreSelector(settingsStore, (s) => s.workbench.wrapTabs);
  const pinnedTabSizing = useStoreSelector(
    settingsStore,
    (s) => s.workbench.editorPinnedTabSizing
  );
  const pinnedTabsOnSeparateRow = useStoreSelector(
    settingsStore,
    (s) => s.workbench.editorPinnedTabsOnSeparateRow
  );
  const doubleClickTabSetting = useStoreSelector(
    settingsStore,
    (s) => s.workbench.editorDoubleClickTabToToggleGroupSizes
  );
  const showTabs = useStoreSelector(settingsStore, (s) => s.workbench.editorShowTabs);
  const editorLabelFormat = useStoreSelector(settingsStore, (s) => s.workbench.editorLabelFormat);
  const breadcrumbsEnabled = useStoreSelector(
    settingsStore,
    (s) => s.extra['breadcrumbs.enabled'] !== false
  );
  const stickyScrollEnabled = useStoreSelector(settingsStore, (s) =>
    Boolean(s.extra['editor.stickyScroll.enabled'])
  );
  const [tabMenu, setTabMenu] = useState<{ x: number; y: number; tabId: string } | null>(null);
  const group = editorState.groups.find((item) => item.id === groupId);
  const tabs = editorState.tabs.filter((tab) => tab.groupId === groupId);
  const activeTabId = group?.activeTabId ?? null;
  const activeTab = tabs.find((t) => t.id === activeTabId);
  const activeIsWebview = activeTab?.kind === 'webview';
  const activeFile =
    activeTab && !activeIsWebview ? editorState.openFiles.get(activeTab.path) : null;
  const activeIsMarkdown = Boolean(
    activeTab && !activeIsWebview && isMarkdownFile(activeTab.path, activeFile?.language)
  );
  const markdownPreviewActive = activeIsMarkdown && Boolean(activeTab?.markdownPreview);
  const activeIsHtml = Boolean(
    activeTab && !activeIsWebview && isHtmlFile(activeTab.path, activeFile?.language)
  );
  const htmlPreviewActive = activeIsHtml && Boolean(activeTab?.htmlPreview);
  const activeIsImage = Boolean(
    activeTab && !activeIsWebview && isImageFile(activeTab.path)
  );
  const activeIsSvg = Boolean(
    activeTab && !activeIsWebview && isSvgFile(activeTab.path, activeFile?.language)
  );
  const svgPreviewActive = activeIsSvg && Boolean(activeTab?.svgPreview);
  const activeIsCsv = Boolean(
    activeTab && !activeIsWebview && isCsvFile(activeTab.path, activeFile?.language)
  );
  const csvPreviewActive = activeIsCsv && Boolean(activeTab?.csvPreview);
  const hasPreviewToggle = activeIsMarkdown || activeIsHtml || activeIsSvg || activeIsCsv;
  const previewToggleActive =
    markdownPreviewActive || htmlPreviewActive || svgPreviewActive || csvPreviewActive;
  const workspaceRootPath = useStoreSelector(workspaceStore, (state) => state.rootPath);
  const breadcrumbs =
    activeTab && !activeIsWebview ? activeTab.path.split('/').filter(Boolean) : [];

  useEffect(() => {
    const language = activeFile?.language;
    if (!language || language === 'image') return;
    void extensionCommands.triggerActivation('onLanguage', language).catch(() => {});
  }, [activeTab?.path, activeFile?.language]);

  function getActiveTab(): EditorTab | undefined {
    const state = get(editorStore);
    const currentGroup = state.groups.find((item) => item.id === groupId);
    if (!currentGroup?.activeTabId) return state.tabs.find((t) => t.id === activeTabId);
    return state.tabs.find((t) => t.id === currentGroup.activeTabId);
  }

  function getActiveFile(): OpenFile | null {
    const state = get(editorStore);
    const tab = getActiveTab();
    return tab ? state.openFiles.get(tab.path) ?? null : null;
  }

  const editorContainerRef = useRef<HTMLDivElement | null>(null);
  const editorTabsContainerRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<any>(null);
  const monacoRef = useRef<any>(null);
  const autoSaveTimeoutRef = useRef<number | null>(null);
  const languageDetectTimeoutRef = useRef<number | null>(null);
  const breakpointDecorationsRef = useRef<string[]>([]);
  const decorationCacheRef = useRef(new Map<string, Map<string, any[]>>());
  const decorationHandlesRef = useRef(new Map<string, string[]>());
  const inlineWidgetsRef = useRef(new Map<string, any[]>());
  const inlineWidgetIdRef = useRef(0);
  const lastActivePathRef = useRef<string | null>(null);
  const viewStatesRef = useRef(new Map<string, any>());
  const documentVersionsRef = useRef<Record<string, number>>({});

  const [monacoLoading, setMonacoLoading] = useState(true);
  const hasOpenDocuments = tabs.some((tab) => tab.kind !== 'webview');

  const [contextMenuVisible, setContextMenuVisible] = useState(false);
  const [contextMenuX, setContextMenuX] = useState(0);
  const [contextMenuY, setContextMenuY] = useState(0);
  const [contextMenuContext, setContextMenuContext] = useState<Record<string, any>>({});

  function getPathForModel(model: any): string | null {
    if (!model || model.isDisposed?.()) return null;
    const uri = model.uri.toString();
    const fsPath = typeof model.uri?.fsPath === 'string' ? model.uri.fsPath : '';
    let decodedUri = uri;
    try {
      decodedUri = decodeURI(uri);
    } catch {
      // keep raw URI
    }
    const state = get(editorStore);
    return (
      state.tabs.find(
        (item) =>
          (fsPath && item.path === fsPath) ||
          editorPathToUri(item.path) === uri ||
          editorPathToUri(item.path) === decodedUri
      )?.path ?? null
    );
  }

  function applyEditorSettings(
    editor: any,
    monaco: any,
    settings: Settings,
    path?: string,
    language?: string
  ): void {
    const resolved = resolveEditorForFile(settings, path, language);
    editor.updateOptions({ ...buildMonacoEditorOptions(resolved), stickyScroll: { enabled: stickyScrollEnabled } });
    const model = editor.getModel();
    if (model?.updateOptions) {
      model.updateOptions({
        tabSize: resolved.tabSize,
        insertSpaces: resolved.insertSpaces,
        trimAutoWhitespace: resolved.trimAutoWhitespace,
      });
    }
    configureTypeScriptDefaults(monaco, resolveShowUnused(settings));
    configureJsonDiagnostics(monaco, settings.json.validate, settings.json.schemaDownload);
    applyMonacoTheme(monaco, settings);
  }

  async function saveCurrentFile() {
    const tab = getActiveTab();
    if (!getActiveFile() || !tab) return;
    try {
      await saveTabFile(tab.id);
    } catch (error) {
      await showAlertPrompt(`Failed to save file: ${error}`, { level: 'error' });
    }
  }

  async function saveAllFiles() {
    await saveAllTabs();
  }

  function handleTabClick(tabId: string) {
    editorStore.switchTab(tabId);
  }

  async function handleTabClose(e: { stopPropagation(): void } | null, tabId: string) {
    if (e) e.stopPropagation();

    const tab = get(editorStore).tabs.find((t) => t.id === tabId);
    if (!tab) return;

    if (tab.isDirty) {
      const filename = tab.label;
      const action = await showConfirmPrompt(
        `Do you want to save the changes you made to ${filename}?\n\nYour changes will be lost if you don't save them.`,
        { level: 'warning', confirmLabel: 'Save', cancelLabel: "Don't Save" }
      );

      if (action === true) {
        try {
          const saved = await saveTabFile(tab.id);
          if (!saved) return;
        } catch (error) {
          await showAlertPrompt(`Failed to save file: ${error}`, { level: 'error' });
          return;
        }
      } else if (action === false) {
        // "Don't Save" — proceed to close without saving
      } else {
        // Cancelled (undefined) — don't close
        return;
      }
    }

    const editor = editorRef.current;
    if (editor) {
      const currentModel = editor.getModel();
      if (currentModel) {
        viewStatesRef.current.set(currentModel.uri.toString(), editor.saveViewState());
      }
    }

    editorStore.closeTab(tabId, true);
  }

  async function syncBreakpointsWithBackend(filePath: string) {
    try {
      const breakpoints = debugStore.getBreakpoints(filePath);
      const backendBreakpoints = breakpoints.map((bp) => ({
        line: bp.line,
        condition: bp.condition || null,
      }));

      // Call backend to set breakpoints for this file
      await invoke('set_breakpoints', {
        filePath,
        breakpoints: backendBreakpoints,
      });

      console.log('[Debug] Synced breakpoints for', filePath, backendBreakpoints);
    } catch (error) {
      console.error('[Debug] Failed to sync breakpoints:', error);
    }
  }

  function getSelectionPayload(selection: any) {
    const monaco = monacoRef.current;
    return {
      start: { line: selection.startLineNumber - 1, character: selection.startColumn - 1 },
      end: { line: selection.endLineNumber - 1, character: selection.endColumn - 1 },
      anchor: {
        line: selection.selectionStartLineNumber - 1,
        character: selection.selectionStartColumn - 1,
      },
      active: { line: selection.positionLineNumber - 1, character: selection.positionColumn - 1 },
      isReversed: selection.direction === monaco.SelectionDirection.RTL,
    };
  }

  function emitSelectionChanged(event: any) {
    const editor = editorRef.current;
    const path = getPathForModel(editor?.getModel());
    if (!path) return;
    const primary = getSelectionPayload(event.selection);
    const secondary = event.secondarySelections?.map(getSelectionPayload) ?? [];

    invoke('editor_selection_changed', {
      uri: path,
      selection: primary,
      selections: [primary, ...secondary],
    }).catch((err) => console.error('Failed to send selection change:', err));
  }

  function emitVisibleRangesChanged() {
    const editor = editorRef.current;
    const path = editor ? getPathForModel(editor.getModel()) : null;
    if (!editor || !path) return;
    const model = editor.getModel();
    if (!model || model.isDisposed?.()) return;

    const ranges = editor.getVisibleRanges().map((range: any) => ({
      start: { line: range.startLineNumber - 1, character: range.startColumn - 1 },
      end: { line: range.endLineNumber - 1, character: range.endColumn - 1 },
    }));

    invoke('editor_visible_ranges_changed', {
      uri: path,
      ranges,
    }).catch((err) => console.error('Failed to send visible ranges:', err));
  }

  function handleDecorationEvent(event: CustomEvent<any>) {
    const detail = event.detail;
    if (!detail || !detail.uri || !detail.key) {
      return;
    }

    const entries = Array.isArray(detail.decorations) ? detail.decorations : [];
    let cacheForFile = decorationCacheRef.current.get(detail.uri);
    if (!cacheForFile) {
      cacheForFile = new Map();
      decorationCacheRef.current.set(detail.uri, cacheForFile);
    }

    cacheForFile.set(detail.key, entries);

    const currentModel = editorRef.current?.getModel();
    if (
      currentModel &&
      !currentModel.isDisposed?.() &&
      currentModel.uri.toString() === editorPathToUri(detail.uri)
    ) {
      applyDecorationKey(detail.key, entries);
    }
  }

  function applyDecorationsForPath(path: string) {
    if (!path) return;
    const cacheForFile = decorationCacheRef.current.get(path);
    if (!cacheForFile) {
      return;
    }

    for (const [key, entries] of cacheForFile.entries()) {
      applyDecorationKey(key, entries);
    }
  }

  function removeInlineWidgetsForKey(key: string) {
    const editor = editorRef.current;
    const widgets = inlineWidgetsRef.current.get(key);
    if (!widgets) return;
    for (const widget of widgets) {
      try {
        editor?.removeContentWidget?.(widget);
      } catch {
        // ignore disposed editors/widgets
      }
    }
    inlineWidgetsRef.current.delete(key);
  }

  function clearInlineWidgets() {
    const editor = editorRef.current;
    for (const widgets of inlineWidgetsRef.current.values()) {
      for (const widget of widgets) {
        try {
          editor?.removeContentWidget?.(widget);
        } catch {
          // ignore disposed editors/widgets
        }
      }
    }
    inlineWidgetsRef.current.clear();
  }

  function addInlineWidget(
    editor: any,
    monaco: any,
    key: string,
    inline: InlineDecorationRender,
    rangeData: any
  ) {
    const node = document.createElement('span');
    node.className = inline.className;
    node.textContent = inline.content;
    node.setAttribute('aria-hidden', 'true');
    try {
      editor.applyFontInfo?.(node);
    } catch {
      // ignore font info failures
    }
    const anchor =
      inline.side === 'after'
        ? {
            lineNumber: rangeData.end.line + 1,
            column: rangeData.end.character + 1,
          }
        : {
            lineNumber: rangeData.start.line + 1,
            column: rangeData.start.character + 1,
          };
    inlineWidgetIdRef.current += 1;
    const widgetId = `mrcode-inline-decoration-${inlineWidgetIdRef.current}`;
    const widget = {
      allowEditorOverflow: false,
      suppressMouseDown: false,
      getId: () => widgetId,
      getDomNode: () => node,
      getPosition: () => ({
        position: anchor,
        preference: [monaco.editor.ContentWidgetPositionPreference.EXACT],
      }),
    };
    try {
      editor.addContentWidget(widget);
    } catch {
      return;
    }
    const widgets = inlineWidgetsRef.current.get(key) ?? [];
    widgets.push(widget);
    inlineWidgetsRef.current.set(key, widgets);
  }

  function applyDecorationKey(key: string, entries: any[]) {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco) return;
    const inlineEntries: Array<{ inline: InlineDecorationRender; rangeData: any }> = [];
    const decorations = (entries || [])
      .map((entry) => {
        const rangeData = entry.range ?? entry;
        if (!rangeData || !rangeData.start || !rangeData.end) {
          return null;
        }
        const { options, inline } = toMonacoDecorationOptions(
          entry.renderOptions ?? entry.options ?? {},
          entry.hoverMessage
        );
        for (const item of inline) {
          inlineEntries.push({ inline: item, rangeData });
        }
        return {
          range: new monaco.Range(
            rangeData.start.line + 1,
            rangeData.start.character + 1,
            rangeData.end.line + 1,
            rangeData.end.character + 1
          ),
          options,
        };
      })
      .filter(Boolean);

    const existing = decorationHandlesRef.current.get(key) ?? [];
    const newHandles = editor.deltaDecorations(existing, decorations);
    decorationHandlesRef.current.set(key, newHandles);

    removeInlineWidgetsForKey(key);
    for (const { inline, rangeData } of inlineEntries) {
      addInlineWidget(editor, monaco, key, inline, rangeData);
    }
  }

  function clearAllDecorations() {
    const editor = editorRef.current;
    clearInlineWidgets();
    if (!editor) return;
    try {
      const handles = Array.from(decorationHandlesRef.current.values()).flat();
      if (handles.length > 0) {
        editor.deltaDecorations(handles, []);
      }
      if (breakpointDecorationsRef.current.length > 0) {
        editor.deltaDecorations(breakpointDecorationsRef.current, []);
      }
    } catch (error) {
      console.warn('[EditorArea] Failed to clear decorations:', error);
    }
    decorationHandlesRef.current.clear();
    breakpointDecorationsRef.current = [];
  }

  function applyBreakpointsForPath(path: string | null) {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco || !path) return;
    const fileBreakpoints = get(debugStore).breakpoints.get(path) || [];
    const decorations = fileBreakpoints.map((bp) => ({
      range: new monaco.Range(bp.line, 1, bp.line, 1),
      options: {
        isWholeLine: false,
        glyphMarginClassName: bp.enabled ? 'breakpoint-glyph' : 'breakpoint-glyph-disabled',
        glyphMarginHoverMessage: { value: bp.enabled ? 'Breakpoint' : 'Disabled breakpoint' },
      },
    }));
    breakpointDecorationsRef.current = editor.deltaDecorations(
      breakpointDecorationsRef.current,
      decorations
    );
  }

  useEffect(() => {
    if (!hasOpenDocuments) {
      setMonacoLoading(false);
      return;
    }

    setMonacoLoading(true);
    let cancelled = false;
    let decorationsListener: ((event: Event) => void) | null = null;
    let settingsUnsubscribe: (() => void) | null = null;
    let debugUnsubscribe: (() => void) | null = null;
    const editorDisposables: Array<{ dispose(): void }> = [];

    const init = async () => {
      let monaco: any;
      try {
        monaco = await initializeMonaco();
      } catch (error) {
        console.error('Failed to load Monaco Editor:', error);
        if (!cancelled) setMonacoLoading(false);
        return;
      }
      if (cancelled) return;
      if (!editorContainerRef.current) {
        setMonacoLoading(false);
        return;
      }

      monacoRef.current = monaco;

      const currentSettings = get(settingsStore);
      const initialTab = getActiveTab();
      const initialFile = initialTab ? get(editorStore).openFiles.get(initialTab.path) : null;
      const initialEditor = resolveEditorForFile(
        currentSettings,
        initialTab?.path,
        initialFile?.language
      );

      configureTypeScriptDefaults(monaco, resolveShowUnused(currentSettings));
      configureTypeScriptDiagnostics(monaco);
      configureJsonDiagnostics(
        monaco,
        currentSettings.json.validate,
        currentSettings.json.schemaDownload
      );

      applyMonacoTheme(monaco, currentSettings);

      const editor = monaco.editor.create(editorContainerRef.current, {
        model: null,
        theme: getMonacoTheme(currentSettings.theme.colorTheme),
        automaticLayout: true,
        ...buildMonacoEditorOptions(initialEditor),
        stickyScroll: { enabled: stickyScrollEnabled },
        roundedSelection: false,
        scrollBeyondLastLine: false,
        readOnly: false,
        glyphMargin: true,
        contextmenu: false,
        suggestOnTriggerCharacters: true,
        parameterHints: {
          enabled: true,
        },
      });
      if (cancelled) {
        editor.dispose();
        return;
      }

      const track = (disposable: any) => {
        if (disposable && typeof disposable.dispose === 'function') {
          editorDisposables.push(disposable);
        }
        return disposable;
      };
      const registerAction = (
        id: string,
        label: string,
        keybindings: number[],
        run: () => void
      ) => {
        track(
          editor.addAction({
            id,
            label,
            keybindings,
            run: () => {
              run();
            },
          })
        );
      };

      editorRef.current = editor;
      lastActivePathRef.current = null;
      setMonacoLoading(false);

      setMonacoInstance(editor);
      track(
        editor.onDidFocusEditorWidget(() => {
          editorStore.setActiveGroup(groupId);
          setMonacoInstance(editor);
        })
      );

      try {
        const { languageFeaturesManager } = await import('../lib/language-features');
        await languageFeaturesManager.initialize(editor);
      } catch (error) {
        console.error('[EditorArea] Failed to initialize language features:', error);
      }
      if (cancelled) return;

      try {
        const { initializeExtensionSnippets } = await import('../lib/extension-snippets');
        await initializeExtensionSnippets();
      } catch (error) {
        console.error('[EditorArea] Failed to initialize extension snippets:', error);
      }
      if (cancelled) return;

      settingsUnsubscribe = settingsStore.subscribe((settings) => {
        if (!editor || editorRef.current !== editor) return;
        try {
          const path = getPathForModel(editor.getModel());
          const file = path ? get(editorStore).openFiles.get(path) : null;
          applyEditorSettings(editor, monaco, settings, path ?? undefined, file?.language);
        } catch (error) {
          console.warn('[EditorArea] Failed to apply editor settings:', error);
        }
      });

      debugUnsubscribe = debugStore.subscribe((debugState) => {
        const current = editorRef.current;
        if (!current || current !== editor) return;
        const path = getPathForModel(current.getModel());
        if (!path) return;

        const fileBreakpoints = debugState.breakpoints.get(path) || [];
        const decorations = fileBreakpoints.map((bp) => ({
          range: new monaco.Range(bp.line, 1, bp.line, 1),
          options: {
            isWholeLine: false,
            glyphMarginClassName: bp.enabled ? 'breakpoint-glyph' : 'breakpoint-glyph-disabled',
            glyphMarginHoverMessage: { value: bp.enabled ? 'Breakpoint' : 'Disabled breakpoint' },
          },
        }));

        breakpointDecorationsRef.current = current.deltaDecorations(
          breakpointDecorationsRef.current,
          decorations
        );
      });

      track(
        editor.onMouseDown((e: any) => {
          const target = e.target;
          if (target.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN) {
            const path = getPathForModel(editor.getModel());
            if (path) {
              const lineNumber = target.position.lineNumber;
              debugStore.toggleBreakpoint(path, lineNumber);
              syncBreakpointsWithBackend(path);
            }
          }
        })
      );

      track(
        editor.onContextMenu((e: any) => {
          e.event.preventDefault();
          e.event.stopPropagation();

          const selection = editor.getSelection();
          const hasSelection = selection && !selection.isEmpty();
          const path = getPathForModel(editor.getModel());
          const activeFile = path ? get(editorStore).openFiles.get(path) : null;
          const fileExt = path?.split('.').pop();

          setContextMenuContext({
            has_selection: hasSelection,
            editor_focused: true,
            explorer_focused: false,
            resource_extension: fileExt,
            resource_path: path ?? undefined,
            language_id: activeFile?.language,
            in_debug_mode: false,
          });

          setContextMenuX(e.event.posx);
          setContextMenuY(e.event.posy);
          setContextMenuVisible(true);
        })
      );

      track(
        editor.onDidChangeModelContent((e: any) => {
        const model = editor.getModel();
        const path = getPathForModel(model);
        if (!model || !path) return;

        const content = model.getValue();
        const state = get(editorStore);
        const file = state.openFiles.get(path);
        if (!file || file.content === content) return;

        editorStore.applyEditorChange(path, content);

        if (path.startsWith('untitled:')) {
          if (file.languageAuto !== false) {
            if (languageDetectTimeoutRef.current !== null) {
              window.clearTimeout(languageDetectTimeoutRef.current);
            }
            languageDetectTimeoutRef.current = window.setTimeout(() => {
              languageDetectTimeoutRef.current = null;
              const current = editorStore.getState().openFiles.get(path);
              if (!current || current.languageAuto === false) return;
              if (!model || model.isDisposed?.()) return;
              const detected = detectLanguageFromContent(model.getValue());
              if (detected && detected !== current.language) {
                editorStore.setLanguage(path, detected);
              }
            }, 300);
          }
        }

        const changes = e.changes.map((change: any) => ({
          range: change.range
            ? {
                start: {
                  line: change.range.startLineNumber - 1,
                  character: change.range.startColumn - 1,
                },
                end: {
                  line: change.range.endLineNumber - 1,
                  character: change.range.endColumn - 1,
                },
              }
            : null,
          rangeOffset: change.rangeOffset,
          rangeLength: change.rangeLength,
          text: change.text,
        }));
        const version = (documentVersionsRef.current[path] || 0) + 1;
        documentVersionsRef.current[path] = version;
        invoke('update_text_document', {
          uri: path,
          version,
          contentChanges: changes,
        }).catch((err: any) => {
          console.warn('[Editor] Failed to sync document change:', err);
        });

        const editorStoreState = get(editorStore);
        if (editorStoreState.autoSaveEnabled) {
          if (autoSaveTimeoutRef.current !== null) {
            clearTimeout(autoSaveTimeoutRef.current);
          }
          autoSaveTimeoutRef.current = window.setTimeout(() => {
            autoSaveTimeoutRef.current = null;
            void saveTabFile(path).catch((err) => {
              console.error('[EditorArea] Auto-save failed:', err);
            });
          }, editorStoreState.autoSaveDelay);
        }
        })
      );

      registerAction(
        'mrcode.formatDocument',
        'Format Document',
        [monaco.KeyMod.Shift | monaco.KeyMod.Alt | monaco.KeyCode.KeyF],
        () => {
          void formatEditorDocument();
        }
      );
      registerAction(
        'mrcode.clipboardCopy',
        'Copy',
        [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyC],
        () => {
          void dispatchCommand('editor.action.clipboardCopyAction').catch((error) =>
            console.error('[Editor] Copy failed:', error)
          );
        }
      );
      registerAction(
        'mrcode.clipboardCut',
        'Cut',
        [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyX],
        () => {
          void dispatchCommand('editor.action.clipboardCutAction').catch((error) =>
            console.error('[Editor] Cut failed:', error)
          );
        }
      );
      registerAction(
        'mrcode.clipboardPaste',
        'Paste',
        [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyV],
        () => {
          void dispatchCommand('editor.action.clipboardPasteAction').catch((error) =>
            console.error('[Editor] Paste failed:', error)
          );
        }
      );
      registerAction(
        'mrcode.saveFile',
        'Save File',
        [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS],
        () => {
          void saveCurrentFile().catch((error) => console.error('[Editor] Save failed:', error));
        }
      );
      registerAction(
        'mrcode.saveAllFiles',
        'Save All Files',
        [monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyS],
        () => {
          void saveAllFiles().catch((error) => console.error('[Editor] Save all failed:', error));
        }
      );
      registerAction(
        'mrcode.closeTab',
        'Close Tab',
        [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyW],
        () => {
          const activeTab = getActiveTab();
          if (activeTab) {
            void handleTabClose(null, activeTab.id).catch((error) =>
              console.error('[Editor] Close tab failed:', error)
            );
          }
        }
      );

      decorationsListener = (event: Event) => {
        handleDecorationEvent(event as CustomEvent<any>);
      };
      window.addEventListener(
        WindowEventName.editorDecorations,
        decorationsListener as EventListener
      );

      track(
        editor.onDidChangeCursorSelection((e: any) => {
          emitSelectionChanged(e);
        })
      );

      track(
        editor.onDidScrollChange(() => {
          emitVisibleRangesChanged();
        })
      );
    };

    void init();

    return () => {
      cancelled = true;
      const editor = editorRef.current;
      let currentModel: any = null;
      if (editor) {
        currentModel = editor.getModel();
        if (currentModel && !currentModel.isDisposed?.()) {
          try {
            viewStatesRef.current.set(
              currentModel.uri.toString(),
              editor.saveViewState()
            );
          } catch {
          }
        }
      }

      if (decorationsListener) {
        window.removeEventListener(
          WindowEventName.editorDecorations,
          decorationsListener as EventListener
        );
        decorationsListener = null;
      }

      clearAllDecorations();

      for (const disposable of editorDisposables.splice(0).reverse()) {
        try {
          disposable.dispose();
        } catch {
        }
      }

      if (editor) {
        editor.dispose();
        editorRef.current = null;
        if (getMonacoInstance() === editor) {
          setMonacoInstance(null);
        }
      }
      if (currentModel) {
        disposeModelIfOrphaned(currentModel);
      }

      if (settingsUnsubscribe) settingsUnsubscribe();
      if (debugUnsubscribe) debugUnsubscribe();

      if (autoSaveTimeoutRef.current !== null) {
        clearTimeout(autoSaveTimeoutRef.current);
        autoSaveTimeoutRef.current = null;
      }
      if (languageDetectTimeoutRef.current !== null) {
        window.clearTimeout(languageDetectTimeoutRef.current);
        languageDetectTimeoutRef.current = null;
      }

      lastActivePathRef.current = null;
      decorationCacheRef.current.clear();
      decorationHandlesRef.current.clear();
      breakpointDecorationsRef.current = [];
      viewStatesRef.current.clear();
      disposeStaleEditorModels();
      if (monacoRef.current) {
        stopIdleTypeScriptWorkers(monacoRef.current);
      }
    };
  }, [hasOpenDocuments]);

  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco || monacoLoading) return;

    const targetModel =
      activeTab && activeFile && !activeIsImage
        ? getOrCreateEditorModel(activeTab.path, activeFile.content, activeFile.language)
        : null;
    const currentModel = editor.getModel();
    if (targetModel && isTypeScriptLanguage(targetModel.getLanguageId())) {
      typeScriptWorkersMayBeRunning = true;
    }
    if (currentModel === targetModel) return;

    const savedViewState =
      currentModel && !currentModel.isDisposed?.() ? editor.saveViewState() : null;
    if (currentModel && savedViewState) {
      viewStatesRef.current.set(currentModel.uri.toString(), savedViewState);
    }

    clearAllDecorations();
    editor.setModel(targetModel);
    decorationHandlesRef.current.clear();
    breakpointDecorationsRef.current = [];

    if (targetModel) {
      const cached = viewStatesRef.current.get(targetModel.uri.toString());
      if (cached) {
        editor.restoreViewState(cached);
      }
      const selection = editor.getSelection() ?? new monaco.Selection(1, 1, 1, 1);
      emitSelectionChanged({ selection, secondarySelections: [] });
      emitVisibleRangesChanged();
    }
    if (currentModel) {
      disposeModelIfOrphaned(currentModel);
    }
  }, [activeTabId, activeTab?.path, activeFile?.language, activeFile?.content, activeIsImage, monacoLoading]);

  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco || !activeTab || !activeFile || activeIsImage) return;
    try {
      applyEditorSettings(editor, monaco, get(settingsStore), activeTab.path, activeFile.language);
    } catch (error) {
      console.warn('[EditorArea] Failed to apply editor settings:', error);
    }
  }, [activeTabId, activeTab?.path, activeFile?.language, activeIsImage, monacoLoading]);

  useEffect(() => {
    const handleThemeApplied = () => {
      const editor = editorRef.current;
      const monaco = monacoRef.current;
      if (!editor || !monaco) return;
      try {
        const path = getPathForModel(editor.getModel());
        const file = path ? get(editorStore).openFiles.get(path) : null;
        applyEditorSettings(editor, monaco, get(settingsStore), path ?? undefined, file?.language);
      } catch (error) {
        console.warn('[EditorArea] Failed to apply theme settings:', error);
      }
    };
    window.addEventListener(WindowEventName.themeApplied, handleThemeApplied);
    return () => window.removeEventListener(WindowEventName.themeApplied, handleThemeApplied);
  }, [groupId]);

  useEffect(() => {
    if (monacoLoading) return;
    const openPaths = new Set(editorState.tabs.map((tab) => tab.path));
    disposeStaleEditorModels(editorRef.current?.getModel() ?? null);
    if (monacoRef.current) {
      stopIdleTypeScriptWorkers(monacoRef.current);
    }

    for (const path of Array.from(decorationCacheRef.current.keys())) {
      if (!openPaths.has(path)) decorationCacheRef.current.delete(path);
    }
    const openUris = new Set(Array.from(openPaths).map((path) => editorPathToUri(path)));
    for (const uri of Array.from(viewStatesRef.current.keys())) {
      if (!openUris.has(uri)) viewStatesRef.current.delete(uri);
    }
  }, [editorState.tabs, monacoLoading]);

  useEffect(() => {
    if (editorState.activeGroupId !== groupId) return;
    const editor = editorRef.current;
    if (editor) {
      setMonacoInstance(editor);
    }
  }, [editorState.activeGroupId, groupId, monacoLoading]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || monacoLoading) return;
    const currentPath = activeIsWebview || activeIsImage ? null : activeTab?.path ?? null;
    if (currentPath !== lastActivePathRef.current) {
      lastActivePathRef.current = currentPath;
      if (currentPath) {
        applyDecorationsForPath(currentPath);
        applyBreakpointsForPath(currentPath);
      }
    }
  }, [activeTab?.path, activeIsWebview, activeIsImage, monacoLoading]);

  useEffect(() => {
    if (!activeTabId || !editorTabsContainerRef.current) return;
    requestAnimationFrame(() => {
      const container = editorTabsContainerRef.current;
      if (!container) return;
      const activeEl = container.querySelector('.tab.active');
      if (activeEl) {
        activeEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
      }
    });
  }, [activeTabId]);

  useEffect(() => {
    if (!tabMenu) return;
    const close = () => setTabMenu(null);
    window.addEventListener('mousedown', close);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('blur', close);
    };
  }, [tabMenu]);

  const renderTab = (tab: EditorTab) => {
    const Icon = tab.kind === 'webview' ? IconFileText : getFileIcon(tab.label);
    const description = tabPathDescription(tab.path, workspaceRootPath, editorLabelFormat);
    return (
      <div
        key={tab.id}
        className={`tab${tab.id === activeTabId ? ' active' : ''}${
          tab.isPinned ? ' pinned' : ''
        }${tab.isPinned ? ` pinned-${pinnedTabSizing}` : ''}${tab.isPreview ? ' preview' : ''}`}
        role="tab"
        tabIndex={0}
        draggable
        title={tab.path}
        onDragStart={(e) => {
          e.dataTransfer.setData('application/x-mrcode-tab', tab.id);
          e.dataTransfer.setData('text/plain', tab.id);
          e.dataTransfer.effectAllowed = 'move';
          notifyLayoutDragStart('tab', tab.id);
        }}
        onDragEnd={() => notifyLayoutDragEnd()}
        onClick={() => handleTabClick(tab.id)}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setTabMenu({ x: e.clientX, y: e.clientY, tabId: tab.id });
        }}
        onDoubleClick={(e) => {
          if (doubleClickTabSetting === 'off') return;
          e.preventDefault();
          layoutStore.toggleMaximizeEditorGroup();
        }}
        onMouseDown={(e) => {
          if (e.button === 1) e.preventDefault();
        }}
        onAuxClick={(e) => {
          if (e.button !== 1) return;
          e.preventDefault();
          e.stopPropagation();
          void handleTabClose(e, tab.id).catch((error) =>
            console.error('[Editor] Close tab failed:', error)
          );
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') handleTabClick(tab.id);
        }}
      >
        <span className="tab-icon">
          <Icon size={14} />
        </span>
        <span className="tab-label">{tab.label}</span>
        {description && <span className="tab-description">{description}</span>}
        {tab.isDirty && <span className="dirty-indicator"><IconCircleFilled size={8} /></span>}
        {tab.isPinned && (
          <span
            className="tab-pin"
            role="button"
            title="Unpin"
            aria-label="Unpin tab"
            onClick={(e) => {
              e.stopPropagation();
              editorStore.setTabPinned(tab.id, false);
            }}
          >
            <IconPin size={11} />
          </span>
        )}
        <button
          className="tab-close"
          onClick={(e) => {
            e.stopPropagation();
            void handleTabClose(e, tab.id).catch((error) =>
              console.error('[Editor] Close tab failed:', error)
            );
          }}
          title="Close (Ctrl+W)"
        >
          <IconX size={13} />
        </button>
      </div>
    );
  };

  const pinnedTabs = tabs.filter((tab) => tab.isPinned);
  const regularTabs = tabs.filter((tab) => !tab.isPinned);

  return (
    <>
      <div
        className="editor-area"
        role="main"
        aria-label="Editor"
        onContextMenuCapture={(event) => event.preventDefault()}
        onMouseDown={() => editorStore.setActiveGroup(groupId)}
      >
        <div className={`editor-tabs-row${wrapTabs ? ' wrap-tabs' : ''}`} style={showTabs ? undefined : { display: 'none' }}>
        <div className="editor-tabs-stack">
        {pinnedTabsOnSeparateRow && pinnedTabs.length > 0 && (
          <div className={`editor-tabs pinned-row${wrapTabs ? ' wrap-tabs' : ''}`}>
            {pinnedTabs.map(renderTab)}
          </div>
        )}
        <div
          className={`editor-tabs${wrapTabs ? ' wrap-tabs' : ''}`}
          ref={editorTabsContainerRef}
        >
          {tabs.length === 0 ? (
            <div className="empty-tabs">
              <span className="empty-message">Open a file to start editing</span>
            </div>
          ) : pinnedTabsOnSeparateRow ? (
            regularTabs.map(renderTab)
          ) : (
            [...pinnedTabs, ...regularTabs].map(renderTab)
          )}
        </div>
        </div>
        <button
          className={`editor-group-lock${group?.locked ? ' locked' : ''}`}
          title={group?.locked ? 'Unlock Editor Group' : 'Lock Editor Group'}
          aria-label={group?.locked ? 'Unlock Editor Group' : 'Lock Editor Group'}
          onClick={(e) => {
            e.stopPropagation();
            editorStore.toggleGroupLock(groupId);
          }}
        >
          {group?.locked ? <IconLock size={13} /> : <IconLock size={13} />}
        </button>
        {onClosePane && (
          <button
            className="editor-pane-close"
            title="Close row"
            onClick={(e) => {
              e.stopPropagation();
              onClosePane();
            }}
          >
            <IconX size={13} />
          </button>
        )}
        </div>

        {activeTab && !activeIsWebview && !activeIsImage && activeFile && (
          <EditorToolbar languageId={activeFile.language} resourcePath={activeTab.path} />
        )}

        {breadcrumbsEnabled && breadcrumbs.length > 0 && (
          <div className="breadcrumbs">
            <div className="breadcrumb-path">
              {breadcrumbs.map((crumb, i) => (
                <Fragment key={`${i}-${crumb}`}>
                  {i > 0 && <span className="breadcrumb-separator">/</span>}
                  <span
                    className={`breadcrumb-item${i === breadcrumbs.length - 1 ? ' last' : ''}`}
                  >
                    {crumb}
                  </span>
                </Fragment>
              ))}
            </div>
            {hasPreviewToggle && activeTab && (
              <button
                type="button"
                className={`markdown-preview-toggle${previewToggleActive ? ' active' : ''}`}
                aria-pressed={previewToggleActive}
                title={
                  previewToggleActive
                    ? `Show ${activeIsHtml ? 'HTML' : activeIsSvg ? 'SVG' : activeIsCsv ? 'CSV' : 'Markdown'} Source (Ctrl+Shift+V)`
                    : `Open ${activeIsHtml ? 'HTML Live Preview' : activeIsSvg ? 'SVG Preview' : activeIsCsv ? 'CSV Preview' : 'Markdown Preview'} (Ctrl+Shift+V)`
                }
                onClick={(event) => {
                  event.stopPropagation();
                  if (activeIsHtml) {
                    editorStore.toggleHtmlPreview(activeTab.id);
                  } else if (activeIsSvg) {
                    editorStore.toggleSvgPreview(activeTab.id);
                  } else if (activeIsCsv) {
                    editorStore.toggleCsvPreview(activeTab.id);
                  } else {
                    editorStore.toggleMarkdownPreview(activeTab.id);
                  }
                }}
              >
                {previewToggleActive ? (
                  <IconCode size={13} />
                ) : (
                  <IconEye size={13} />
                )}
                <span>{previewToggleActive ? 'Source' : 'Preview'}</span>
              </button>
            )}
          </div>
        )}

        <div
          className="editor-container"
          ref={editorContainerRef}
          style={
            activeIsWebview || activeIsImage || previewToggleActive
              ? { display: 'none' }
              : undefined
          }
        >
          {monacoLoading && hasOpenDocuments && (
            <div className="editor-loading">
              <div className="loading-spinner"></div>
              <p>Loading editor...</p>
            </div>
          )}
        </div>

        {activeIsMarkdown && markdownPreviewActive && activeTab && activeFile && (
          <div className="editor-markdown-preview">
            <Suspense
              fallback={
                <div className="editor-loading">
                  <div className="loading-spinner"></div>
                  <p>Loading preview...</p>
                </div>
              }
            >
              <MarkdownPreview key={activeTab.id} content={activeFile.content} />
            </Suspense>
          </div>
        )}

        {activeIsHtml && htmlPreviewActive && activeTab && activeFile && (
          <div className="editor-html-preview">
            <Suspense
              fallback={
                <div className="editor-loading">
                  <div className="loading-spinner"></div>
                  <p>Starting live preview...</p>
                </div>
              }
            >
              <HtmlPreview
                key={activeTab.id}
                path={activeTab.path}
                content={activeFile.content}
                rootPath={workspaceRootPath}
              />
            </Suspense>
          </div>
        )}

        {activeIsSvg && svgPreviewActive && activeTab && activeFile && (
          <div className="editor-image-preview">
            <Suspense
              fallback={
                <div className="editor-loading">
                  <div className="loading-spinner"></div>
                  <p>Loading preview...</p>
                </div>
              }
            >
              <ImagePreview
                key={activeTab.id}
                path={activeTab.path}
                content={activeFile.content}
                isSvg
              />
            </Suspense>
          </div>
        )}

        {activeIsCsv && csvPreviewActive && activeTab && activeFile && (
          <div className="editor-csv-preview">
            <Suspense
              fallback={
                <div className="editor-loading">
                  <div className="loading-spinner"></div>
                  <p>Loading preview...</p>
                </div>
              }
            >
              <CsvPreview key={activeTab.id} path={activeTab.path} content={activeFile.content} />
            </Suspense>
          </div>
        )}

        {activeIsImage && activeTab && activeFile && (
          <div className="editor-image-preview">
            <Suspense
              fallback={
                <div className="editor-loading">
                  <div className="loading-spinner"></div>
                  <p>Loading image...</p>
                </div>
              }
            >
              <ImagePreview key={activeTab.id} path={activeTab.path} content={activeFile.content} />
            </Suspense>
          </div>
        )}

        {activeIsWebview && activeTab?.webviewPanelId && (
          <div className="editor-webview-container">
            <EditorWebviewPanel
              panelId={activeTab.webviewPanelId}
              title={activeTab.label}
            />
          </div>
        )}

        {activeFile && isDocumentDirty(activeFile.state) && (
          <div className="save-indicator">Unsaved changes - Press Ctrl+S to save</div>
        )}
      </div>

      {tabMenu && (
        <div
          className="tab-context-menu"
          style={{ position: 'fixed', left: tabMenu.x, top: tabMenu.y, zIndex: 9000 }}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <button
            className="tab-context-menu-item"
            onClick={() => {
              editorStore.togglePinTab(tabMenu.tabId);
              setTabMenu(null);
            }}
          >
            {editorState.tabs.find((tab) => tab.id === tabMenu.tabId)?.isPinned
              ? 'Unpin'
              : 'Pin'}
          </button>
          <button
            className="tab-context-menu-item"
            onClick={() => {
              const id = tabMenu.tabId;
              setTabMenu(null);
              void handleTabClose(null, id);
            }}
          >
            Close
          </button>
          <button
            className="tab-context-menu-item"
            onClick={() => {
              const id = tabMenu.tabId;
              setTabMenu(null);
              const others = tabs.filter((tab) => tab.id !== id && !tab.isPinned);
              for (const tab of others) {
                void handleTabClose(null, tab.id);
              }
            }}
          >
            Close Others
          </button>
          <button
            className="tab-context-menu-item"
            onClick={() => {
              setTabMenu(null);
              const closable = tabs.filter((tab) => !tab.isPinned);
              for (const tab of closable) {
                void handleTabClose(null, tab.id);
              }
            }}
          >
            Close All
          </button>
          <button
            className="tab-context-menu-item"
            onClick={() => {
              setTabMenu(null);
              const state = get(editorStore);
              const target = state.tabs.find((tab) => tab.id === tabMenu?.tabId);
              if (target) {
                const group = state.groups.find((item) => item.id === target.groupId);
                if (group) editorStore.toggleGroupLock(group.id);
              }
            }}
          >
            Toggle Group Lock
          </button>
        </div>
      )}

      <ContextMenu
        visible={contextMenuVisible}
        x={contextMenuX}
        y={contextMenuY}
        location="editor/context"
        context={contextMenuContext}
        onClose={() => setContextMenuVisible(false)}
      />
    </>
  );
}
