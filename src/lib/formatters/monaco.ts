import type * as monaco from 'monaco-editor';
import { getLoadedMonaco } from '../monaco-loader';
import { toastStore } from '../error-handler';
import { FORMATTABLE_LANGUAGES, formatDocumentText } from './index';

let registered = false;
let builtInFormatterDisposables: Array<{ dispose(): void }> = [];

export function registerBuiltInFormatters(): void {
  const monaco = getLoadedMonaco();
  if (!monaco || registered) return;
  registered = true;

  for (const language of FORMATTABLE_LANGUAGES) {
    const disposable = monaco.languages.registerDocumentFormattingEditProvider(language, {
      displayName: 'MRCode Built-in Formatter',
      provideDocumentFormattingEdits: async (model, options) => {
        try {
          const content = model.getValue();
          const formatted = await formatDocumentText(
            content,
            language,
            { path: model.uri.fsPath || model.uri.path },
            { tabSize: options.tabSize, insertSpaces: options.insertSpaces }
          );
          if (formatted === content) return [];
          return [{ range: model.getFullModelRange(), text: formatted }];
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.error(`[Formatter] Failed to format ${language}:`, error);
          toastStore.show({
            type: 'error',
            message: `Format failed (${language}): ${message}`,
            duration: 5000,
          });
          return [];
        }
      },
    } as monaco.languages.DocumentFormattingEditProvider);
    builtInFormatterDisposables.push(disposable);
  }
}

export function disposeBuiltInFormatters(): void {
  for (const disposable of builtInFormatterDisposables.splice(0)) {
    try {
      disposable.dispose();
    } catch {
    }
  }
  registered = false;
}
