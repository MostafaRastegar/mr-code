'use client';
import { invoke, listen } from '../lib/tauri';

import { Fragment, useEffect, useRef, useState } from 'react';


import { editorPathToUri, editorStore, isDocumentDirty, type EditorTab, type OpenFile } from '../stores/editor';
import { settingsStore } from '../lib/settings-store';
import type { Settings } from '../lib/settings-schema';
import { resolveEditorForFile } from '../lib/vscode-settings';
import { buildMonacoEditorOptions } from '../lib/monaco-options';
import { debugStore } from '../stores/debug';
import {
  IconBraces,
  IconCircleFilled,
  IconFile,
  IconFileCode,
  IconFileText,
  IconX,
} from '@tabler/icons-react';
import { initializeMonaco } from '../lib/monaco-loader';
import { getMonacoInstance, setMonacoInstance } from '../lib/monaco-instance';
import { saveAllTabs, saveTabFile } from '../lib/editor-save';
import { formatEditorDocument } from '../lib/formatters';
import { detectLanguageFromContent } from '../lib/languages';
import { executeCommand as dispatchCommand } from '../lib/command-dispatcher';
import { notifyLayoutDragEnd, notifyLayoutDragStart } from '../stores/layout';
import ContextMenu from './ContextMenu';
import { extensionCommands, systemCommands } from '../lib/contracts/commands';
import { WindowEventName } from '../lib/contracts/events';
import { showAlertPrompt, showConfirmPrompt } from '../stores/windowPrompt';
import { clearStatusBarMessage, showStatusBarMessage } from '../stores/statusBarMessage';
import { useStoreSelector, useStoreValue } from '../lib/hooks';
import { get } from '../lib/store';
import './EditorArea.css';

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

function defineMonacoThemes(
  monaco: any,
  colorCustomizations: Record<string, string> = {},
  extra: Record<string, unknown> = {}
): void {
  const rules = buildTokenColorRules(extra);
  monaco.editor.defineTheme('mrcode-dark', {
    base: 'vs-dark',
    inherit: true,
    rules,
    colors: buildMonacoThemeColors('#13171d', colorCustomizations),
  });
  monaco.editor.defineTheme('mrcode-light', {
    base: 'vs',
    inherit: true,
    rules,
    colors: buildMonacoThemeColors('#f7f8fa', colorCustomizations),
  });
  monaco.editor.defineTheme('mrcode-high-contrast', {
    base: 'hc-black',
    inherit: true,
    rules,
    colors: buildMonacoThemeColors('#050505', colorCustomizations),
  });
}

function resolveShowUnused(settings: Settings, resolved: { showUnused: boolean }): boolean {
  if (resolved.showUnused) return true;
  return (
    settings.languageOverrides.typescript?.['editor.showUnused'] === true ||
    settings.languageOverrides.typescriptreact?.['editor.showUnused'] === true
  );
}

function configureTypeScriptDefaults(monaco: any, showUnused: boolean): void {
  monaco.languages.typescript.typescriptDefaults.setCompilerOptions({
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
  });

  monaco.languages.typescript.javascriptDefaults.setCompilerOptions({
    target: monaco.languages.typescript.ScriptTarget.ES2020,
    allowNonTsExtensions: true,
    moduleResolution: monaco.languages.typescript.ModuleResolutionKind.NodeJs,
    module: monaco.languages.typescript.ModuleKind.CommonJS,
    noEmit: true,
    esModuleInterop: true,
    allowJs: true,
    noUnusedLocals: showUnused,
    noUnusedParameters: showUnused,
  });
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
  return IconFile;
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
  const group = editorState.groups.find((item) => item.id === groupId);
  const tabs = editorState.tabs.filter((tab) => tab.groupId === groupId);
  const activeTabId = group?.activeTabId ?? null;
  const activeTab = tabs.find((t) => t.id === activeTabId);
  const activeFile = activeTab ? editorState.openFiles.get(activeTab.path) : null;
  const breadcrumbs = activeTab ? activeTab.path.split('/').filter(Boolean) : [];

  useEffect(() => {
    const language = activeFile?.language;
    if (!language) return;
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
  const isProgrammaticChangeRef = useRef(false);
  const autoSaveTimeoutRef = useRef<number | null>(null);
  const languageDetectTimeoutRef = useRef<number | null>(null);
  const breakpointDecorationsRef = useRef<string[]>([]);
  const decorationCacheRef = useRef(new Map<string, Map<string, any[]>>());
  const decorationHandlesRef = useRef(new Map<string, string[]>());
  const lastActivePathRef = useRef<string | null>(null);
  const watchedFilesRef = useRef(new Set<string>());
  const modelCacheRef = useRef(new Map<string, any>());
  const viewStatesRef = useRef(new Map<string, any>());
  const documentVersionsRef = useRef<Record<string, number>>({});

  const [monacoLoading, setMonacoLoading] = useState(true);
  const hasOpenDocuments = tabs.length > 0;

  const [contextMenuVisible, setContextMenuVisible] = useState(false);
  const [contextMenuX, setContextMenuX] = useState(0);
  const [contextMenuY, setContextMenuY] = useState(0);
  const [contextMenuContext, setContextMenuContext] = useState<Record<string, any>>({});

  function getOrCreateModel(path: string, content: string, language: string): any {
    const monaco = monacoRef.current;
    const uri = monaco.Uri.parse(editorPathToUri(path));
    let model = monaco.editor.getModel(uri);
    if (!model) {
      model = monaco.editor.createModel(content, language, uri);
    }
    return model;
  }

  function applyEditorSettings(
    editor: any,
    monaco: any,
    settings: Settings,
    path?: string,
    language?: string
  ): void {
    const resolved = resolveEditorForFile(settings, path, language);
    editor.updateOptions(buildMonacoEditorOptions(resolved));
    const model = editor.getModel();
    if (model?.updateOptions) {
      model.updateOptions({
        tabSize: resolved.tabSize,
        insertSpaces: resolved.insertSpaces,
        trimAutoWhitespace: resolved.trimAutoWhitespace,
      });
    }
    configureTypeScriptDefaults(monaco, resolveShowUnused(settings, resolved));
    try {
      monaco.languages.json?.jsonDefaults?.setDiagnosticsOptions({
        validate: settings.json.validate,
      });
    } catch (error) {
      console.warn('[EditorArea] Failed to update JSON diagnostics options:', error);
    }
    defineMonacoThemes(monaco, settings.workbench.colorCustomizations, settings.extra);
    monaco.editor.setTheme(getMonacoTheme(settings.theme.colorTheme));
  }

  async function saveCurrentFile() {
    const tab = getActiveTab();
    if (!getActiveFile() || !tab) return;
    const editor = editorRef.current;

    try {
      const content = editor ? editor.getValue() : undefined;
      await saveTabFile(tab.id, content);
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
    const activeTab = getActiveTab();
    if (!activeTab) return;
    const primary = getSelectionPayload(event.selection);
    const secondary = event.secondarySelections?.map(getSelectionPayload) ?? [];

    invoke('editor_selection_changed', {
      uri: activeTab.path,
      selection: primary,
      selections: [primary, ...secondary],
    }).catch((err) => console.error('Failed to send selection change:', err));
  }

  function emitVisibleRangesChanged() {
    const activeTab = getActiveTab();
    const editor = editorRef.current;
    if (!activeTab || !editor) return;
    const model = editor.getModel();
    if (!model) return;

    const ranges = editor.getVisibleRanges().map((range: any) => ({
      start: { line: range.startLineNumber - 1, character: range.startColumn - 1 },
      end: { line: range.endLineNumber - 1, character: range.endColumn - 1 },
    }));

    invoke('editor_visible_ranges_changed', {
      uri: activeTab.path,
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

    const activeTab = getActiveTab();
    if (activeTab && activeTab.path === detail.uri) {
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

  function applyDecorationKey(key: string, entries: any[]) {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco) return;
    const decorations = (entries || [])
      .map((entry) => {
        const rangeData = entry.range ?? entry;
        if (!rangeData || !rangeData.start || !rangeData.end) {
          return null;
        }
        const options = entry.renderOptions ?? entry.options ?? {};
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
  }

  function clearAllDecorations() {
    const editor = editorRef.current;
    if (!editor) return;
    decorationHandlesRef.current.forEach((handles, key) => {
      const cleared = editor.deltaDecorations(handles, []);
      decorationHandlesRef.current.set(key, cleared);
    });
  }

  async function handleFileChanged(changedPath: string) {
    const openFile = get(editorStore).openFiles.get(changedPath);
    if (!openFile) return;

    if (isDocumentDirty(openFile.state)) {
      showStatusBarMessage(
        'editor-file-change-conflict',
        `Skipped reloading ${changedPath}: unsaved changes`
      );
      setTimeout(() => clearStatusBarMessage('editor-file-change-conflict'), 5000);
      return;
    }

    try {
      const content = await invoke<string>('read_file', { path: changedPath });
      editorStore.updateContent(changedPath, content);

      const monaco = monacoRef.current;
      if (!monaco) return;
      const uri = monaco.Uri.parse(editorPathToUri(changedPath));
      const model = monaco.editor.getModel(uri);
      if (model && model.getValue() !== content) {
        model.setValue(content);
      }
    } catch (error) {
      console.error('Failed to reload file:', error);
    }
  }

  useEffect(() => {
    if (!hasOpenDocuments) {
      setMonacoLoading(false);
      return;
    }

    setMonacoLoading(true);
    let cancelled = false;
    let fileWatchUnlisten: (() => void) | null = null;
    let refreshEditorsListener: (() => void) | null = null;
    let decorationsListener: ((event: Event) => void) | null = null;
    let settingsUnsubscribe: (() => void) | null = null;
    let debugUnsubscribe: (() => void) | null = null;

    const init = async () => {
      // Lazy load Monaco Editor
      let monaco: any;
      try {
        monaco = await initializeMonaco();
      } catch (error) {
        console.error('Failed to load Monaco Editor:', error);
        return;
      }
      if (cancelled) return;
      monacoRef.current = monaco;
      setMonacoLoading(false);

      const currentSettings = get(settingsStore);
      const initialTab = getActiveTab();
      const initialFile = initialTab ? get(editorStore).openFiles.get(initialTab.path) : null;
      const initialEditor = resolveEditorForFile(
        currentSettings,
        initialTab?.path,
        initialFile?.language
      );

      configureTypeScriptDefaults(monaco, resolveShowUnused(currentSettings, initialEditor));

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

      try {
        monaco.languages.json?.jsonDefaults?.setDiagnosticsOptions({
          validate: currentSettings.json.validate,
        });
      } catch (error) {
        console.warn('[EditorArea] Failed to set JSON diagnostics options:', error);
      }

      defineMonacoThemes(
        monaco,
        currentSettings.workbench.colorCustomizations,
        currentSettings.extra
      );

      const editor = monaco.editor.create(editorContainerRef.current, {
        value: '',
        language: 'typescript',
        theme: getMonacoTheme(currentSettings.theme.colorTheme),
        automaticLayout: true,
        ...buildMonacoEditorOptions(initialEditor),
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
      editorRef.current = editor;
      if (cancelled) return;

      // Store Monaco instance in module singleton
      setMonacoInstance(editor);
      editor.onDidFocusEditorWidget(() => {
        editorStore.setActiveGroup(groupId);
        setMonacoInstance(editor);
      });

      // Initialize language features manager
      try {
        const { languageFeaturesManager } = await import('../lib/language-features');
        await languageFeaturesManager.initialize(editor);
        console.log('[EditorArea] Language features initialized');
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
        if (!editor) return;
        const tab = getActiveTab();
        const file = tab ? get(editorStore).openFiles.get(tab.path) : null;
        applyEditorSettings(editor, monaco, settings, tab?.path, file?.language);
      });

      // Subscribe to breakpoint changes and update decorations
      debugUnsubscribe = debugStore.subscribe((debugState) => {
        const activeTab = getActiveTab();
        if (!editor || !activeTab) return;

        const fileBreakpoints = debugState.breakpoints.get(activeTab.path) || [];

        // Create decorations for breakpoints
        const decorations = fileBreakpoints.map((bp) => ({
          range: new monaco.Range(bp.line, 1, bp.line, 1),
          options: {
            isWholeLine: false,
            glyphMarginClassName: bp.enabled ? 'breakpoint-glyph' : 'breakpoint-glyph-disabled',
            glyphMarginHoverMessage: { value: bp.enabled ? 'Breakpoint' : 'Disabled breakpoint' },
          },
        }));

        // Update decorations
        breakpointDecorationsRef.current = editor.deltaDecorations(
          breakpointDecorationsRef.current,
          decorations
        );
      });

      // Add glyph margin click handler for toggling breakpoints
      editor.onMouseDown((e: any) => {
        const target = e.target;
        if (target.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN) {
          const activeTab = getActiveTab();
          if (activeTab) {
            const lineNumber = target.position.lineNumber;
            debugStore.toggleBreakpoint(activeTab.path, lineNumber);

            // Sync with backend
            syncBreakpointsWithBackend(activeTab.path);
          }
        }
      });

      // Handle context menu (right-click)
      editor.onContextMenu((e: any) => {
        e.event.preventDefault();
        e.event.stopPropagation();

        // Get editor selection state
        const selection = editor.getSelection();
        const hasSelection = selection && !selection.isEmpty();

        const activeTab = getActiveTab();
        const activeFile = getActiveFile();

        // Get file extension
        const fileExt = activeTab?.path.split('.').pop();

        // Build context menu context
        setContextMenuContext({
          has_selection: hasSelection,
          editor_focused: true,
          explorer_focused: false,
          resource_extension: fileExt,
          resource_path: activeTab?.path,
          language_id: activeFile?.language,
          in_debug_mode: false,
        });

        // Show context menu at mouse position
        setContextMenuX(e.event.posx);
        setContextMenuY(e.event.posy);
        setContextMenuVisible(true);
      });

      // Listen for content changes
      editor.onDidChangeModelContent((e: any) => {
        const activeTab = getActiveTab();
        if (activeTab) {
          const content = editor.getValue();
          editorStore.updateContent(activeTab.path, content);
          editorStore.markDirty(activeTab.path);

          if (activeTab.path.startsWith('untitled:')) {
            const file = editorStore.getState().openFiles.get(activeTab.path);
            if (file?.languageAuto !== false) {
              if (languageDetectTimeoutRef.current !== null) {
                window.clearTimeout(languageDetectTimeoutRef.current);
              }
              languageDetectTimeoutRef.current = window.setTimeout(() => {
                languageDetectTimeoutRef.current = null;
                const current = editorStore.getState().openFiles.get(activeTab.path);
                if (!current || current.languageAuto === false) return;
                const detected = detectLanguageFromContent(editor.getValue());
                if (detected && detected !== current.language) {
                  editorStore.setLanguage(activeTab.path, detected);
                }
              }, 300);
            }
          }

          if (!isProgrammaticChangeRef.current) {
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
            const version = documentVersionsRef.current[activeTab.path] || 0;
            const newVersion = version + 1;
            documentVersionsRef.current[activeTab.path] = newVersion;
            invoke('update_text_document', {
              uri: activeTab.path,
              version: newVersion,
              contentChanges: changes,
            }).catch((err: any) => {
              console.warn('[Editor] Failed to sync document change:', err);
            });
          }

          const editorStoreState = get(editorStore);
          if (editorStoreState.autoSaveEnabled) {
            if (autoSaveTimeoutRef.current !== null) {
              clearTimeout(autoSaveTimeoutRef.current);
            }
            autoSaveTimeoutRef.current = window.setTimeout(() => {
              saveCurrentFile();
            }, editorStoreState.autoSaveDelay);
          }
        }
      });

      editor.addCommand(
        monaco.KeyMod.Shift | monaco.KeyMod.Alt | monaco.KeyCode.KeyF,
        () => {
          void formatEditorDocument();
        }
      );
      editor.addCommand(
        monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyC,
        () => {
          void dispatchCommand('editor.action.clipboardCopyAction');
        }
      );

      editor.addCommand(
        monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyX,
        () => {
          void dispatchCommand('editor.action.clipboardCutAction');
        }
      );

      editor.addCommand(
        monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyV,
        () => {
          void dispatchCommand('editor.action.clipboardPasteAction');
        }
      );


      // Keyboard shortcuts
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
        saveCurrentFile();
      });

      // Save All (Ctrl+K S)
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyK, () => {
        // Need to handle Ctrl+K chord
      });

      // For now, use Ctrl+Shift+S for Save All
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyS, () => {
        saveAllFiles();
      });

      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyW, () => {
        const activeTab = getActiveTab();
        if (activeTab) {
          handleTabClose(null, activeTab.id);
        }
      });

      decorationsListener = (event: Event) => {
        handleDecorationEvent(event as CustomEvent<any>);
      };
      window.addEventListener(
        WindowEventName.editorDecorations,
        decorationsListener as EventListener
      );

      // Listen for file change events
      fileWatchUnlisten = await listen('file-changed', async (event: any) => {
        const { path } = event.payload;
        await handleFileChanged(path);
      });
      if (cancelled) {
        fileWatchUnlisten?.();
        return;
      }

      refreshEditorsListener = () => {
        for (const path of get(editorStore).openFiles.keys()) {
          void handleFileChanged(path);
        }
      };
      window.addEventListener(WindowEventName.refreshOpenEditors, refreshEditorsListener);

      const activeTab = getActiveTab();
      if (activeTab) {
        applyDecorationsForPath(activeTab.path);
        lastActivePathRef.current = activeTab.path;
      }

      // Set up editor event listeners
      editor.onDidChangeCursorSelection((e: any) => {
        emitSelectionChanged(e);
      });

      editor.onDidScrollChange(() => {
        emitVisibleRangesChanged();
      });
    };

    init();

    return () => {
      cancelled = true;
      const editor = editorRef.current;
      if (editor) {
        const currentModel = editor.getModel();
        if (currentModel) {
          viewStatesRef.current.set(currentModel.uri.toString(), editor.saveViewState());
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

      if (editor) {
        editor.dispose();
        editorRef.current = null;
        if (getMonacoInstance() === editor) {
          setMonacoInstance(null);
        }
      }

      if (fileWatchUnlisten) {
        fileWatchUnlisten();
      }

      if (refreshEditorsListener) {
        window.removeEventListener(WindowEventName.refreshOpenEditors, refreshEditorsListener);
        refreshEditorsListener = null;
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

      for (const path of watchedFilesRef.current) {
        invoke('stop_watching_file', { path }).catch(() => {});
      }

      modelCacheRef.current.forEach((model: any) => {
        if (model && model.dispose) model.dispose();
      });
      modelCacheRef.current.clear();
      viewStatesRef.current.clear();
    };
  }, [hasOpenDocuments]);

  // Update editor when active file changes
  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco || !activeFile || !activeTab) return;

    const model = getOrCreateModel(activeTab.path, activeFile.content, activeFile.language);
    if (model && model.getLanguageId() !== activeFile.language) {
      monaco.editor.setModelLanguage(model, activeFile.language);
    }
    const currentModel = editor.getModel();
    if (currentModel !== model) {
      const savedViewState = editor.saveViewState();
      if (currentModel) {
        viewStatesRef.current.set(currentModel.uri.toString(), savedViewState);
      }
      editor.setModel(model);
      const cached = viewStatesRef.current.get(model.uri.toString());
      if (cached) {
        editor.restoreViewState(cached);
      }
    }
  }, [activeTabId, activeTab?.path, monacoLoading]);

  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco || !activeTab || !activeFile) return;
    applyEditorSettings(editor, monaco, get(settingsStore), activeTab.path, activeFile.language);
  }, [activeTabId, activeTab?.path, activeFile?.language, monacoLoading]);

  useEffect(() => {
    const handleThemeApplied = () => {
      const editor = editorRef.current;
      const monaco = monacoRef.current;
      if (!editor || !monaco) return;
      const tab = getActiveTab();
      const file = tab ? get(editorStore).openFiles.get(tab.path) : null;
      applyEditorSettings(editor, monaco, get(settingsStore), tab?.path, file?.language);
    };
    window.addEventListener(WindowEventName.themeApplied, handleThemeApplied);
    return () => window.removeEventListener(WindowEventName.themeApplied, handleThemeApplied);
  }, [groupId]);

  // Watch files when tabs change (only new files)
  useEffect(() => {
    const currentPaths = new Set(tabs.map((t) => t.path));
    for (const path of currentPaths) {
      if (path.startsWith('untitled:')) continue;
      if (!watchedFilesRef.current.has(path)) {
        watchedFilesRef.current.add(path);
        invoke('start_watching_file', { path }).catch((err: any) => {
          console.error('Failed to watch file:', path, err);
        });
      }
    }
    for (const path of watchedFilesRef.current) {
      if (!currentPaths.has(path)) {
        if (!path.startsWith('untitled:')) {
          invoke('stop_watching_file', { path }).catch((err: any) => {
            console.error('Failed to stop watching file:', path, err);
          });
        }
      }
    }
    watchedFilesRef.current = currentPaths;
  }, [tabs]);

  useEffect(() => {
    if (!editorRef.current) return;
    const currentPath = activeTab?.path ?? null;
    if (currentPath !== lastActivePathRef.current) {
      clearAllDecorations();
      if (currentPath) {
        applyDecorationsForPath(currentPath);
      }
      lastActivePathRef.current = currentPath;
    }
  }, [activeTab?.path, monacoLoading]);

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

  return (
    <>
      <div
        className="editor-area"
        role="main"
        aria-label="Editor"
        onContextMenuCapture={(event) => event.preventDefault()}
        onMouseDown={() => editorStore.setActiveGroup(groupId)}
      >
        <div className={`editor-tabs-row${wrapTabs ? ' wrap-tabs' : ''}`}>
        <div
          className={`editor-tabs${wrapTabs ? ' wrap-tabs' : ''}`}
          ref={editorTabsContainerRef}
        >
          {tabs.length === 0 ? (
            <div className="empty-tabs">
              <span className="empty-message">Open a file to start editing</span>
            </div>
          ) : (
            tabs.map((tab) => {
              const Icon = getFileIcon(tab.label);
              return (
                <div
                  key={tab.id}
                  className={`tab${tab.id === activeTabId ? ' active' : ''}`}
                  role="tab"
                  tabIndex={0}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('application/x-mrcode-tab', tab.id);
                    e.dataTransfer.effectAllowed = 'move';
                    notifyLayoutDragStart('tab', tab.id);
                  }}
                  onDragEnd={() => notifyLayoutDragEnd()}
                  onClick={() => handleTabClick(tab.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleTabClick(tab.id);
                  }}
                >
                  <span className="tab-icon">
                    <Icon size={14} />
                  </span>
                  <span className="tab-label">{tab.label}</span>
                  {tab.isDirty && <span className="dirty-indicator"><IconCircleFilled size={8} /></span>}
                  <button
                    className="tab-close"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleTabClose(e, tab.id);
                    }}
                    title="Close (Ctrl+W)"
                  >
                    <IconX size={13} />
                  </button>
                </div>
              );
            })
          )}
        </div>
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

        {breadcrumbs.length > 0 && (
          <div className="breadcrumbs">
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
        )}

        <div className="editor-container" ref={editorContainerRef}>
          {monacoLoading && hasOpenDocuments && (
            <div className="editor-loading">
              <div className="loading-spinner"></div>
              <p>Loading editor...</p>
            </div>
          )}
        </div>

        {activeFile && isDocumentDirty(activeFile.state) && (
          <div className="save-indicator">Unsaved changes - Press Ctrl+S to save</div>
        )}
      </div>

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
