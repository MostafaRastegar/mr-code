import type * as monaco from 'monaco-editor';
import { getLoadedMonaco } from '../monaco-loader';
import { MonacoEditingRegistrar } from './registrars/editing-registrar';
import { MonacoFormattingRegistrar } from './registrars/formatting-registrar';
import { MonacoNavigationRegistrar } from './registrars/navigation-registrar';
import { MonacoSymbolRegistrar } from './registrars/symbol-registrar';
import type { MonacoRegistrationContext } from './registrars/shared';
import { LanguageFeatureProviderClient } from './provider-client';
import type { DocumentSelector, SemanticTokensLegend } from './types';

export class LanguageFeatureMonacoRegistrar {
  private readonly disposables: monaco.IDisposable[] = [];
  private readonly providerDisposables = new Map<string, monaco.IDisposable[]>();
  private readonly pendingRegistrations: Array<() => void> = [];
  private readonly providerClient = new LanguageFeatureProviderClient();
  private readonly context: MonacoRegistrationContext = {
    disposables: this.disposables,
    providerDisposables: this.providerDisposables,
    providerClient: this.providerClient,
  };
  private readonly navigationRegistrar = new MonacoNavigationRegistrar(this.context);
  private readonly editingRegistrar = new MonacoEditingRegistrar(this.context);
  private readonly formattingRegistrar = new MonacoFormattingRegistrar(this.context);
  private readonly symbolRegistrar = new MonacoSymbolRegistrar(this.context);

  private schedule(task: () => void) {
    if (!getLoadedMonaco()) {
      this.pendingRegistrations.push(task);
      return;
    }
    task();
  }

  activate() {
    const pending = this.pendingRegistrations.splice(0);
    for (const task of pending) {
      task();
    }
  }

  async registerHoverProvider(selector: DocumentSelector, providerId: string) {
    this.schedule(() => this.navigationRegistrar.registerHoverProvider(selector, providerId));
  }

  async registerDefinitionProvider(selector: DocumentSelector, providerId: string) {
    this.schedule(() => this.navigationRegistrar.registerDefinitionProvider(selector, providerId));
  }

  async registerCompletionProvider(
    selector: DocumentSelector,
    providerId: string,
    triggerCharacters: string[],
  ) {
    this.schedule(() =>
      this.editingRegistrar.registerCompletionProvider(selector, providerId, triggerCharacters),
    );
  }

  async registerSignatureHelpProvider(
    selector: DocumentSelector,
    providerId: string,
    triggerCharacters: string[],
    retriggerCharacters: string[],
  ) {
    this.schedule(() =>
      this.editingRegistrar.registerSignatureHelpProvider(
        selector,
        providerId,
        triggerCharacters,
        retriggerCharacters,
      ),
    );
  }

  async registerReferencesProvider(selector: DocumentSelector, providerId: string) {
    this.schedule(() => this.navigationRegistrar.registerReferencesProvider(selector, providerId));
  }

  async registerCodeLensProvider(selector: DocumentSelector, providerId: string) {
    this.schedule(() => this.symbolRegistrar.registerCodeLensProvider(selector, providerId));
  }

  async registerDocumentHighlightProvider(selector: DocumentSelector, providerId: string) {
    this.schedule(() =>
      this.navigationRegistrar.registerDocumentHighlightProvider(selector, providerId),
    );
  }

  async registerFoldingRangeProvider(selector: DocumentSelector, providerId: string) {
    this.schedule(() => this.navigationRegistrar.registerFoldingRangeProvider(selector, providerId));
  }

  async registerRenameProvider(
    selector: DocumentSelector,
    providerId: string,
    prepareProvider: boolean,
  ) {
    this.schedule(() =>
      this.editingRegistrar.registerRenameProvider(selector, providerId, prepareProvider),
    );
  }

  async registerDocumentSymbolsProvider(selector: DocumentSelector, providerId: string) {
    this.schedule(() => this.symbolRegistrar.registerDocumentSymbolsProvider(selector, providerId));
  }

  async registerDocumentFormattingProvider(selector: DocumentSelector, providerId: string) {
    this.schedule(() =>
      this.formattingRegistrar.registerDocumentFormattingProvider(selector, providerId),
    );
  }

  async registerRangeFormattingProvider(selector: DocumentSelector, providerId: string) {
    this.schedule(() =>
      this.formattingRegistrar.registerRangeFormattingProvider(selector, providerId),
    );
  }

  async registerOnTypeFormattingProvider(
    selector: DocumentSelector,
    providerId: string,
    triggerCharacters: string[],
  ) {
    this.schedule(() =>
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
    this.schedule(() =>
      this.symbolRegistrar.registerSemanticTokensProvider(selector, providerId, legend),
    );
  }

  async registerColorProvider(selector: DocumentSelector, providerId: string) {
    this.schedule(() => this.symbolRegistrar.registerColorProvider(selector, providerId));
  }

  async registerSelectionRangeProvider(selector: DocumentSelector, providerId: string) {
    this.schedule(() =>
      this.navigationRegistrar.registerSelectionRangeProvider(selector, providerId),
    );
  }

  async registerLinkedEditingRangeProvider(selector: DocumentSelector, providerId: string) {
    this.schedule(() =>
      this.navigationRegistrar.registerLinkedEditingRangeProvider(selector, providerId),
    );
  }

  dispose() {
    this.disposables.forEach((disposable) => disposable.dispose());
    this.disposables.length = 0;
    this.providerDisposables.forEach((disposables) => {
      disposables.forEach((disposable) => disposable.dispose());
    });
    this.providerDisposables.clear();
    this.pendingRegistrations.length = 0;
  }
}
