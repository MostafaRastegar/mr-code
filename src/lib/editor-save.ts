import { get } from './store';
import { saveFileDialog } from './tauri';
import { systemCommands } from './contracts/commands';
import { getMonacoInstance } from './monaco-instance';
import { getLoadedMonaco } from './monaco-loader';
import { editorStore, editorPathToUri } from '../stores/editor';
import { settingsStore } from './settings-store';
import { toastStore } from './error-handler';
import { canFormatLanguage, formatDocumentText } from './formatters';
import { languageFromPath } from './languages';

export { languageFromPath };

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
  if (settings.editor.formatOnSave) {
    const language = file?.language ?? languageFromPath(tab.path);
    if (canFormatLanguage(language)) {
      try {
        const formatted = await formatDocumentText(
          content,
          language,
          { path: tab.path },
          { tabSize: settings.editor.tabSize, insertSpaces: settings.editor.insertSpaces }
        );
        if (formatted !== content) {
          content = formatted;
          editorStore.updateContent(tab.path, formatted);
          const monaco = getLoadedMonaco();
          const uri = monaco?.Uri.parse(editorPathToUri(tab.path));
          const model = uri ? monaco?.editor.getModel(uri) : null;
          if (model && model.getValue() !== formatted) {
            model.pushEditOperations(
              [],
              [{ range: model.getFullModelRange(), text: formatted }],
              () => null
            );
          }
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

  if (tab.path.startsWith('untitled:')) {
    const target = await saveFileDialog({ defaultPath: tab.label });
    if (!target) return false;
    await systemCommands.writeFile(target, content);
    editorStore.closeTab(tab.id, true);
    editorStore.openFile(target, content, languageFromPath(target));
    return true;
  }

  await systemCommands.writeFile(tab.path, content);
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
