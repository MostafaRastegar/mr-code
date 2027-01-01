import { get } from './store';
import { invoke, saveFileDialog } from './tauri';
import { systemCommands } from './contracts/commands';
import { getMonacoInstance } from './monaco-instance';
import { getLoadedMonaco } from './monaco-loader';
import { editorStore, editorPathToUri, isDocumentDirty } from '../stores/editor';
import { settingsStore } from './settings-store';
import { toastStore } from './error-handler';
import { canFormatLanguage, formatDocumentText } from './formatters';
import { isImageFile, languageFromPath } from './languages';
import { resolveLanguageForFile } from './language-resolver';
import { resolveEditorForFile, shouldTrimTrailingWhitespace } from './vscode-settings';

export { languageFromPath };

function syncModelContent(tabPath: string, content: string): void {
  const monaco = getLoadedMonaco();
  const uri = monaco?.Uri.parse(editorPathToUri(tabPath));
  const model = uri ? monaco?.editor.getModel(uri) : null;
  if (model && model.getValue() !== content) {
    model.pushEditOperations([], [{ range: model.getFullModelRange(), text: content }], () => null);
  }
}

type SaveCodeActionSetting = boolean | string;

interface CodeActionProviderInfo {
  code_action_kinds?: string[];
}

function requestedSaveCodeActionKinds(actions: Record<string, SaveCodeActionSetting>): string[] {
  return Object.entries(actions ?? {})
    .filter(([, value]) => value === true || value === 'explicit' || value === 'always')
    .map(([kind]) => kind.trim())
    .filter(Boolean);
}

function providerSupportsKind(providers: CodeActionProviderInfo[], kind: string): boolean {
  return providers.some((provider) => {
    const kinds = Array.isArray(provider.code_action_kinds) ? provider.code_action_kinds : [];
    if (kinds.length === 0) return true;
    return kinds.some(
      (entry) => entry === kind || kind.startsWith(`${entry}.`) || entry.startsWith(`${kind}.`)
    );
  });
}

async function runSaveCodeAction(
  editor: any,
  model: any,
  actionId: string,
  args: unknown,
  noChangeWaitMs: number
): Promise<void> {
  const action = editor.getAction?.(actionId);
  if (!action || !action.isSupported?.()) return;
  let changed = false;
  let lastChange = 0;
  const disposable = model?.onDidChangeContent?.(() => {
    changed = true;
    lastChange = Date.now();
  });
  const started = Date.now();
  try {
    await action.run(args);
    while (Date.now() - started < 2000) {
      await new Promise((resolve) => setTimeout(resolve, 40));
      if (changed && Date.now() - lastChange >= 120) return;
      if (!changed && Date.now() - started >= noChangeWaitMs) return;
    }
  } finally {
    disposable?.dispose?.();
  }
}

async function applyCodeActionsOnSave(
  editor: any,
  model: any,
  language: string,
  uri: string,
  actions: Record<string, SaveCodeActionSetting>
): Promise<void> {
  const kinds = requestedSaveCodeActionKinds(actions);
  if (kinds.length === 0) return;
  let providers: CodeActionProviderInfo[] = [];
  try {
    const response = await invoke<CodeActionProviderInfo[]>('get_code_action_providers', {
      language,
      uri,
    });
    if (Array.isArray(response)) providers = response;
  } catch {
    providers = [];
  }
  const hasProviders = providers.length > 0;
  const noChangeWaitMs = hasProviders ? 1200 : 400;
  for (const kind of kinds) {
    try {
      if (kind === 'source.organizeImports') {
        const action = editor.getAction?.('editor.action.organizeImports');
        if (action?.isSupported?.()) {
          await runSaveCodeAction(
            editor,
            model,
            'editor.action.organizeImports',
            undefined,
            noChangeWaitMs
          );
          continue;
        }
      } else if (kind === 'source.fixAll') {
        const action = editor.getAction?.('editor.action.fixAll');
        if (action?.isSupported?.()) {
          await runSaveCodeAction(editor, model, 'editor.action.fixAll', undefined, noChangeWaitMs);
          continue;
        }
      }
      if (hasProviders && !providerSupportsKind(providers, kind)) continue;
      if (!hasProviders && kind !== 'source.fixAll' && kind !== 'source.organizeImports') continue;
      const sourceAction = editor.getAction?.('editor.action.sourceAction');
      if (sourceAction?.isSupported?.()) {
        await runSaveCodeAction(
          editor,
          model,
          'editor.action.sourceAction',
          { kind, apply: 'first' },
          noChangeWaitMs
        );
      }
    } catch (error) {
      console.warn('[Save] Failed to run code action on save:', kind, error);
    }
  }
}

export async function saveTabFile(tabId?: string, contentOverride?: string): Promise<boolean> {
  const state = get(editorStore);
  const id = tabId ?? state.activeTabId;
  if (!id) return false;
  const tab = state.tabs.find((item) => item.id === id);
  if (!tab) return false;
  if (isImageFile(tab.path)) {
    editorStore.markClean(tab.path);
    return true;
  }
  const file = state.openFiles.get(tab.path);
  const editor = getMonacoInstance();
  const settings = get(settingsStore);
  const language = file?.language ?? languageFromPath(tab.path);
  const resolvedEditor = resolveEditorForFile(settings, tab.path, language);
  const monaco: any = getLoadedMonaco();
  const uri = monaco?.Uri.parse(editorPathToUri(tab.path));
  const model = uri ? monaco?.editor.getModel(uri) : null;

  if (contentOverride === undefined && editor && model && editor.getModel() === model) {
    await applyCodeActionsOnSave(
      editor,
      model,
      language,
      model.uri?.toString?.() ?? uri?.toString() ?? editorPathToUri(tab.path),
      resolvedEditor.codeActionsOnSave
    );
  }

  let content = contentOverride ?? file?.content ?? '';
  if (contentOverride === undefined && file) {
    if (model) {
      content = model.getValue();
    } else if (editor) {
      const activeModel = editor.getModel();
      if (
        activeModel &&
        activeModel.uri.toString() ===
          (tab.path.startsWith('untitled:') ? tab.path : `file://${tab.path}`)
      ) {
        content = activeModel.getValue();
      }
    }
  }

  if (shouldTrimTrailingWhitespace(settings, tab.path, language)) {
    const trimmed = content.replace(/[ \t]+$/gm, '');
    if (trimmed !== content) {
      content = trimmed;
      editorStore.updateContent(tab.path, trimmed);
      syncModelContent(tab.path, trimmed);
    }
  }
  if (resolvedEditor.formatOnSave) {
    if (canFormatLanguage(language)) {
      try {
        const formatted = await formatDocumentText(
          content,
          language,
          { path: tab.path },
          { tabSize: resolvedEditor.tabSize, insertSpaces: resolvedEditor.insertSpaces }
        );
        if (formatted !== content) {
          content = formatted;
          editorStore.updateContent(tab.path, formatted);
          syncModelContent(tab.path, formatted);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error('[Save] Format on save failed:', error);
        toastStore.show({
          type: 'warning',
          message: `Format on save failed: ${message}`,
          duration: 5000,
        });
      }
    }
  }

  const wasDirty = file ? isDocumentDirty(file.state) : false;
  editorStore.markSaving(tab.path);

  if (tab.path.startsWith('untitled:')) {
    let target: string | null = null;
    try {
      target = await saveFileDialog({ defaultPath: tab.label });
    } catch (error) {
      if (wasDirty) editorStore.markDirty(tab.path);
      throw error;
    }
    if (!target) {
      if (wasDirty) editorStore.markDirty(tab.path);
      return false;
    }
    try {
      await systemCommands.writeFile(target, content);
    } catch (error) {
      editorStore.markDirty(tab.path);
      throw error;
    }
    editorStore.closeTab(tab.id, true);
    editorStore.openFile(target, content, resolveLanguageForFile(target, languageFromPath(target)));
    return true;
  }

  if (
    /^[A-Za-z][A-Za-z0-9+.-]*:/.test(tab.path) &&
    !tab.path.startsWith('file:')
  ) {
    editorStore.markClean(tab.path);
    return true;
  }

  try {
    await systemCommands.writeFile(tab.path, content);
  } catch (error) {
    editorStore.markDirty(tab.path);
    throw error;
  }
  editorStore.markClean(tab.path);
  return true;
}

export async function saveAllTabs(): Promise<void> {
  const state = get(editorStore);
  const dirtyIds = state.tabs.filter((tab) => tab.isDirty).map((tab) => tab.id);
  for (const tabId of dirtyIds) {
    try {
      await saveTabFile(tabId);
    } catch (error) {
      console.error(`Failed to save ${tabId}:`, error);
    }
  }
}
