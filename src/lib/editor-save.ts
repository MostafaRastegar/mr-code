import { get } from './store';
import { saveFileDialog } from './tauri';
import { systemCommands } from './contracts/commands';
import { getMonacoInstance } from './monaco-instance';
import { getLoadedMonaco } from './monaco-loader';
import { editorStore, editorPathToUri, isDocumentDirty } from '../stores/editor';
import { settingsStore } from './settings-store';
import { toastStore } from './error-handler';
import { canFormatLanguage, formatDocumentText } from './formatters';
import { languageFromPath } from './languages';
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

export async function saveTabFile(tabId?: string, contentOverride?: string): Promise<boolean> {
  const state = get(editorStore);
  const id = tabId ?? state.activeTabId;
  if (!id) return false;
  const tab = state.tabs.find((item) => item.id === id);
  if (!tab) return false;
  const file = state.openFiles.get(tab.path);
  const editor = getMonacoInstance();
  let content = contentOverride ?? file?.content ?? '';
  if (contentOverride === undefined && file) {
    const monaco = getLoadedMonaco();
    const uri = monaco?.Uri.parse(editorPathToUri(tab.path));
    const model = uri ? monaco?.editor.getModel(uri) : null;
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

  const settings = get(settingsStore);
  const language = file?.language ?? languageFromPath(tab.path);
  if (shouldTrimTrailingWhitespace(settings, tab.path, language)) {
    const trimmed = content.replace(/[ \t]+$/gm, '');
    if (trimmed !== content) {
      content = trimmed;
      editorStore.updateContent(tab.path, trimmed);
      syncModelContent(tab.path, trimmed);
    }
  }
  const resolvedEditor = resolveEditorForFile(settings, tab.path, language);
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
