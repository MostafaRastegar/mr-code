import type * as monaco from 'monaco-editor';
import { getLoadedMonaco } from '../monaco-loader';
import { MonacoEditingRegistrar } from './registrars/editing-registrar';
import { MonacoFormattingRegistrar } from './registrars/formatting-registrar';
import { MonacoInlineValuesRenderer } from './registrars/inline-values-renderer';
import { MonacoNavigationRegistrar } from './registrars/navigation-registrar';
import { MonacoSymbolRegistrar } from './registrars/symbol-registrar';
import type { MonacoRegistrationContext } from './registrars/shared';
import { registerForSelectorLanguages } from './registrars/shared';
import { LanguageFeatureProviderClient } from './provider-client';
import type { DocumentSelector, SemanticTokensLegend } from './types';

interface PendingRegistration {
  key: string;
  task: () => void;
}

export class LanguageFeatureMonacoRegistrar {
  private readonly disposables: monaco.IDisposable[] = [];
  private readonly providerDisposables = new Map<string, monaco.IDisposable[]>();
  private readonly pendingRegistrations: PendingRegistration[] = [];
  private readonly cancelledKeys = new Set<string>();
  private readonly providerClient = new LanguageFeatureProviderClient();
  private readonly inlineValuesRenderer = new MonacoInlineValuesRenderer(this.providerClient);
  private readonly context: MonacoRegistrationContext = {
    disposables: this.disposables,
    providerDisposables: this.providerDisposables,
    providerClient: this.providerClient,
  };
  private readonly navigationRegistrar = new MonacoNavigationRegistrar(this.context);
  private readonly editingRegistrar = new MonacoEditingRegistrar(this.context);
  private readonly formattingRegistrar = new MonacoFormattingRegistrar(this.context);
  private readonly symbolRegistrar = new MonacoSymbolRegistrar(this.context);

  private schedule(key: string, task: () => void) {
    this.cancelledKeys.delete(key);
    if (!getLoadedMonaco()) {
      this.pendingRegistrations.push({ key, task });
      return;
    }
    task();
  }

  activate() {
    const pending = this.pendingRegistrations.splice(0);
    for (const entry of pending) {
      if (this.cancelledKeys.has(entry.key)) continue;
      entry.task();
    }
  }

  attachEditor(editor: monaco.editor.IStandaloneCodeEditor) {
    this.inlineValuesRenderer.attachEditor(editor);
  }

  async registerHoverProvider(selector: DocumentSelector, providerId: string) {
    this.schedule(`hover:${providerId}`, () =>
      this.navigationRegistrar.registerHoverProvider(selector, providerId),
    );
  }

  async registerDefinitionProvider(selector: DocumentSelector, providerId: string) {
    this.schedule(`definition:${providerId}`, () =>
      this.navigationRegistrar.registerDefinitionProvider(selector, providerId),
    );
  }

  async registerCompletionProvider(
    selector: DocumentSelector,
    providerId: string,
    triggerCharacters: string[],
  ) {
    this.schedule(`completion:${providerId}`, () =>
      this.editingRegistrar.registerCompletionProvider(selector, providerId, triggerCharacters),
    );
  }

  async registerSignatureHelpProvider(
    selector: DocumentSelector,
    providerId: string,
    triggerCharacters: string[],
    retriggerCharacters: string[],
  ) {
    this.schedule(`signatureHelp:${providerId}`, () =>
      this.editingRegistrar.registerSignatureHelpProvider(
        selector,
        providerId,
        triggerCharacters,
        retriggerCharacters,
      ),
    );
  }

  async registerReferencesProvider(selector: DocumentSelector, providerId: string) {
    this.schedule(`references:${providerId}`, () =>
      this.navigationRegistrar.registerReferencesProvider(selector, providerId),
    );
  }

  async registerCodeLensProvider(selector: DocumentSelector, providerId: string) {
    this.schedule(`codeLens:${providerId}`, () =>
      this.symbolRegistrar.registerCodeLensProvider(selector, providerId),
    );
  }

  async registerDocumentHighlightProvider(selector: DocumentSelector, providerId: string) {
    this.schedule(`documentHighlight:${providerId}`, () =>
      this.navigationRegistrar.registerDocumentHighlightProvider(selector, providerId),
    );
  }

  async registerFoldingRangeProvider(selector: DocumentSelector, providerId: string) {
    this.schedule(`foldingRange:${providerId}`, () =>
      this.navigationRegistrar.registerFoldingRangeProvider(selector, providerId),
    );
  }

  async registerRenameProvider(
    selector: DocumentSelector,
    providerId: string,
    prepareProvider: boolean,
  ) {
    this.schedule(`rename:${providerId}`, () =>
      this.editingRegistrar.registerRenameProvider(selector, providerId, prepareProvider),
    );
  }

  async registerDocumentSymbolsProvider(selector: DocumentSelector, providerId: string) {
    this.schedule(`documentSymbol:${providerId}`, () =>
      this.symbolRegistrar.registerDocumentSymbolsProvider(selector, providerId),
    );
  }

  async registerDocumentFormattingProvider(selector: DocumentSelector, providerId: string) {
    this.schedule(`formatting:${providerId}`, () =>
      this.formattingRegistrar.registerDocumentFormattingProvider(selector, providerId),
    );
  }

  async registerRangeFormattingProvider(selector: DocumentSelector, providerId: string) {
    this.schedule(`rangeFormatting:${providerId}`, () =>
      this.formattingRegistrar.registerRangeFormattingProvider(selector, providerId),
    );
  }

  async registerOnTypeFormattingProvider(
    selector: DocumentSelector,
    providerId: string,
    triggerCharacters: string[],
  ) {
    this.schedule(`onTypeFormatting:${providerId}`, () =>
      this.formattingRegistrar.registerOnTypeFormattingProvider(
        selector,
        providerId,
        triggerCharacters,
      ),
    );
  }

  async registerSemanticTokensProvider(
    selector: DocumentSelector,
    providerId: string,
    legend: SemanticTokensLegend,
  ) {
    this.schedule(`semanticTokens:${providerId}`, () =>
      this.symbolRegistrar.registerSemanticTokensProvider(selector, providerId, legend),
    );
  }

  async registerRangeSemanticTokensProvider(
    selector: DocumentSelector,
    providerId: string,
    legend: SemanticTokensLegend,
  ) {
    this.schedule(`rangeSemanticTokens:${providerId}`, () =>
      this.symbolRegistrar.registerRangeSemanticTokensProvider(selector, providerId, legend),
    );
  }

  async registerColorProvider(selector: DocumentSelector, providerId: string) {
    this.schedule(`color:${providerId}`, () =>
      this.symbolRegistrar.registerColorProvider(selector, providerId),
    );
  }

  async registerSelectionRangeProvider(selector: DocumentSelector, providerId: string) {
    this.schedule(`selectionRange:${providerId}`, () =>
      this.navigationRegistrar.registerSelectionRangeProvider(selector, providerId),
    );
  }

  async registerLinkedEditingRangeProvider(selector: DocumentSelector, providerId: string) {
    this.schedule(`linkedEditingRange:${providerId}`, () =>
      this.navigationRegistrar.registerLinkedEditingRangeProvider(selector, providerId),
    );
  }

  async registerCodeActionsProvider(
    selector: DocumentSelector,
    providerId: string,
    metadata?: { providedCodeActionKinds?: string[] },
  ) {
    this.schedule(`codeAction:${providerId}`, () =>
      registerForSelectorLanguages(
        this.context,
        selector,
        (language) =>
          metadata
            ? (getLoadedMonaco()!.languages.registerCodeActionProvider(
                language,
                {
                  provideCodeActions: async (model, range, context) => {
                    const actions = await this.providerClient.provideCodeActions(
                      model.uri.toString(),
                      range,
                      context,
                      providerId,
                    );
                    return { actions: actions ?? [], dispose: () => {} };
                  },
                  resolveCodeAction: async (action) => {
                    const uri = (action as any).__uri || '';
                    return (
                      (await this.providerClient.resolveCodeAction(uri, action, providerId)) ??
                      action
                    );
                  },
                },
                metadata as any,
              ) as monaco.IDisposable)
            : (getLoadedMonaco()!.languages.registerCodeActionProvider(language, {
                provideCodeActions: async (model, range, context) => {
                  const actions = await this.providerClient.provideCodeActions(
                    model.uri.toString(),
                    range,
                    context,
                    providerId,
                  );
                  return { actions: actions ?? [], dispose: () => {} };
                },
                resolveCodeAction: async (action) => {
                  const uri = (action as any).__uri || '';
                  return (
                    (await this.providerClient.resolveCodeAction(uri, action, providerId)) ??
                    action
                  );
                },
              }) as monaco.IDisposable),
        `codeAction:${providerId}`,
      ),
    );
  }

  async registerDocumentLinkProvider(selector: DocumentSelector, providerId: string) {
    this.schedule(`documentLink:${providerId}`, () =>
      registerForSelectorLanguages(
        this.context,
        selector,
        (language) =>
          getLoadedMonaco()!.languages.registerLinkProvider(language, {
            provideLinks: async (model) => {
              const links = await this.providerClient.provideDocumentLinks(
                model.uri.toString(),
                providerId,
              );
              return { links: links ?? [] };
            },
            resolveLink: async (link) => {
              const uri = (link as any).__uri || '';
              return (
                (await this.providerClient.resolveDocumentLink(uri, link, providerId)) ?? link
              );
            },
          }) as monaco.IDisposable,
        `documentLink:${providerId}`,
      ),
    );
  }

  async registerInlayHintsProvider(selector: DocumentSelector, providerId: string) {
    this.schedule(`inlayHints:${providerId}`, () =>
      registerForSelectorLanguages(
        this.context,
        selector,
        (language) =>
          getLoadedMonaco()!.languages.registerInlayHintsProvider(language, {
            provideInlayHints: async (model, range) => {
              const hints = await this.providerClient.provideInlayHints(
                model.uri.toString(),
                range,
                providerId,
              );
              return { hints: hints ?? [], dispose: () => {} };
            },
          }) as monaco.IDisposable,
        `inlayHints:${providerId}`,
      ),
    );
  }

  async registerInlineValuesProvider(selector: DocumentSelector, providerId: string) {
    this.schedule(`inlineValues:${providerId}`, () => {
      this.inlineValuesRenderer.registerProvider(providerId, selector);
    });
  }

  unregisterProvider(providerId: string): void {
    const suffix = `:${providerId}`;
    for (const [key, disposables] of Array.from(this.providerDisposables.entries())) {
      if (!key.endsWith(suffix)) continue;
      for (const disposable of disposables) {
        try {
          disposable.dispose();
        } catch {}
      }
      this.providerDisposables.delete(key);
      this.cancelledKeys.add(key);
    }
    for (let index = this.pendingRegistrations.length - 1; index >= 0; index -= 1) {
      const entry = this.pendingRegistrations[index];
      if (entry.key.endsWith(suffix)) {
        this.cancelledKeys.add(entry.key);
        this.pendingRegistrations.splice(index, 1);
      }
    }
    this.inlineValuesRenderer.unregisterProvider(providerId);
  }

  dispose() {
    this.inlineValuesRenderer.dispose();
    this.disposables.forEach((disposable) => disposable.dispose());
    this.disposables.length = 0;
    this.providerDisposables.forEach((disposables) => {
      disposables.forEach((disposable) => disposable.dispose());
    });
    this.providerDisposables.clear();
    this.pendingRegistrations.length = 0;
    this.cancelledKeys.clear();
  }
}
