import type * as monaco from 'monaco-editor';
import type { LanguageFeatureProviderClient } from '../provider-client';
import type { DocumentSelector } from '../types';
import { selectorMatchesDocument } from './shared';

interface EditorEntry {
  disposables: monaco.IDisposable[];
  collection?: monaco.editor.IEditorDecorationsCollection;
  legacyIds?: string[];
  timer?: ReturnType<typeof setTimeout>;
}

export class MonacoInlineValuesRenderer {
  private readonly providers = new Map<string, DocumentSelector>();
  private readonly editors = new Map<monaco.editor.IStandaloneCodeEditor, EditorEntry>();

  constructor(private readonly providerClient: LanguageFeatureProviderClient) {}

  registerProvider(providerId: string, selector: DocumentSelector): void {
    this.providers.set(providerId, selector);
    this.refreshAll();
  }

  unregisterProvider(providerId: string): void {
    if (!this.providers.delete(providerId)) return;
    this.refreshAll();
  }

  attachEditor(editor: monaco.editor.IStandaloneCodeEditor): void {
    if (this.editors.has(editor)) return;
    const entry: EditorEntry = { disposables: [] };
    entry.disposables.push(
      editor.onDidChangeModelContent(() => this.scheduleRefresh(editor)),
      editor.onDidChangeModelLanguage(() => this.scheduleRefresh(editor)),
      editor.onDidChangeModel(() => this.scheduleRefresh(editor)),
      editor.onDidFocusEditorWidget(() => this.scheduleRefresh(editor)),
    );
    this.editors.set(editor, entry);
    this.scheduleRefresh(editor);
  }

  private scheduleRefresh(editor: monaco.editor.IStandaloneCodeEditor): void {
    const entry = this.editors.get(editor);
    if (!entry) return;
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
      entry.timer = undefined;
      void this.refreshEditor(editor);
    }, 120);
  }

  private refreshAll(): void {
    for (const editor of this.editors.keys()) {
      this.scheduleRefresh(editor);
    }
  }

  private async refreshEditor(editor: monaco.editor.IStandaloneCodeEditor): Promise<void> {
    const entry = this.editors.get(editor);
    const model = editor.getModel();
    if (!entry) return;
    if (!model || this.providers.size === 0) {
      this.applyDecorations(entry, []);
      return;
    }

    const languageId = model.getLanguageId();
    const uriString = model.uri.toString();
    const fsPath = model.uri.path || uriString;
    const matching = Array.from(this.providers.entries()).filter(([, selector]) =>
      selectorMatchesDocument(selector, languageId, uriString, fsPath),
    );
    if (matching.length === 0) {
      this.applyDecorations(entry, []);
      return;
    }

    const fullRange = model.getFullModelRange();
    const results = await Promise.all(
      matching.map(async ([providerId]) => {
        try {
          return await this.providerClient.provideInlineValues(
            uriString,
            fullRange,
            undefined,
            providerId,
          );
        } catch (error) {
          console.error('[LanguageFeatures] Inline values render failed:', error);
          return [];
        }
      }),
    );
    const currentModel = editor.getModel();
    if (!currentModel || currentModel !== model) return;
    const decorations: monaco.editor.IModelDeltaDecoration[] = [];
    for (const value of results.flat()) {
      if (!value?.text) continue;
      decorations.push({
        range: value.range,
        options: {
          after: {
            content: ` ${value.text}`,
            inlineClassName: 'mrcode-inline-value',
          },
          showIfCollapsed: true,
        },
      });
    }
    this.applyDecorations(entry, decorations);
  }

  private applyDecorations(
    entry: EditorEntry,
    decorations: monaco.editor.IModelDeltaDecoration[],
  ): void {
    if (entry.collection) {
      entry.collection.set(decorations);
      return;
    }
    const editor = Array.from(this.editors.entries()).find(([, value]) => value === entry)?.[0];
    if (!editor) return;
    if (typeof (editor as any).createDecorationsCollection === 'function') {
      entry.collection = (editor as any).createDecorationsCollection(decorations);
    } else {
      entry.legacyIds = editor.deltaDecorations(entry.legacyIds ?? [], decorations);
    }
  }

  dispose(): void {
    for (const entry of this.editors.values()) {
      if (entry.timer) clearTimeout(entry.timer);
      entry.collection?.clear?.();
      if (entry.legacyIds?.length) {
        // legacy decorations are cleared when the editor is disposed
      }
      for (const disposable of entry.disposables) {
        try {
          disposable.dispose();
        } catch {}
      }
    }
    this.editors.clear();
    this.providers.clear();
  }
}
