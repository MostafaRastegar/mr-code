import { getLoadedMonaco } from './monaco-loader';
import { editorPathToUri, editorStore } from '../stores/editor';
import { flushPendingDiagnostics } from './language-features/monaco-conversions';

function openModelUris(): Set<string> {
  return new Set(editorStore.getState().tabs.map((tab) => editorPathToUri(tab.path)));
}

function isAttachedToEditor(monaco: any, model: any): boolean {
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

export function getOrCreateEditorModel(path: string, content: string, language: string): any | null {
  const monaco = getLoadedMonaco();
  if (!monaco) return null;

  const uri = monaco.Uri.parse(editorPathToUri(path));
  let model = monaco.editor.getModel(uri);
  if (!model || model.isDisposed?.()) {
    model = monaco.editor.createModel(content, language, uri);
    flushPendingDiagnostics();
    return model;
  }

  if (model.getLanguageId() !== language) {
    monaco.editor.setModelLanguage(model, language);
  }
  if (model.getValue() !== content) {
    model.setValue(content);
  }
  flushPendingDiagnostics();
  return model;
}

export function disposeModelIfOrphaned(model: any): void {
  if (!model || model.isDisposed?.()) return;
  const monaco = getLoadedMonaco();
  if (!monaco) return;

  const uri = model.uri.toString();
  if (openModelUris().has(uri)) return;
  if (isAttachedToEditor(monaco, model)) return;

  model.dispose();
}

export function disposeStaleEditorModels(protectedModel?: any): void {
  const monaco = getLoadedMonaco();
  if (!monaco) return;

  const openUris = openModelUris();
  for (const model of monaco.editor.getModels()) {
    if (!model || model.isDisposed?.()) continue;
    const uri = model.uri.toString();
    const isEditorModel = model.uri.scheme !== 'inmemory' && model.uri.scheme !== 'webview';
    if (!isEditorModel) continue;
    if (openUris.has(uri)) continue;
    if (protectedModel && model === protectedModel) continue;
    if (isAttachedToEditor(monaco, model)) continue;
    model.dispose();
  }
}
