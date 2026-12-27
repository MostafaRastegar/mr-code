import * as languageFeaturesTransport from '../transport';
import { logProviderRegistered } from './shared';
import type { LanguageFeatureRegistrationContext } from './shared';
import type {
  DefinitionProvider,
  DocumentHighlightProvider,
  DocumentSelector,
  FoldingRangeProvider,
  HoverProvider,
  InlineValuesProvider,
  InlayHintsProvider,
  LinkedEditingRangeProvider,
  ReferencesProvider,
  SelectionRangeProvider,
} from '../types';

export class LanguageFeatureNavigationRegistration {
  constructor(private readonly context: LanguageFeatureRegistrationContext) {}

  async registerHoverProvider(
    selector: DocumentSelector,
    providerId: string,
    owner: string,
  ): Promise<string> {
    const provider: HoverProvider = {
      id: providerId,
      owner,
      selector,
    };

    const id = await languageFeaturesTransport.registerHoverProvider(provider);

    await this.context.monacoRegistrar.registerHoverProvider(selector, providerId);

    logProviderRegistered('hover', id);
    return id;
  }

  async registerDefinitionProvider(
    selector: DocumentSelector,
    providerId: string,
    owner: string,
  ): Promise<string> {
    const provider: DefinitionProvider = {
      id: providerId,
      owner,
      selector,
    };

    const id = await languageFeaturesTransport.registerDefinitionProvider(provider);

    await this.context.monacoRegistrar.registerDefinitionProvider(selector, providerId);

    logProviderRegistered('definition', id);
    return id;
  }

  async registerReferencesProvider(
    selector: DocumentSelector,
    providerId: string,
    owner: string,
  ): Promise<string> {
    const provider: ReferencesProvider = {
      id: providerId,
      owner,
      selector,
    };

    const id = await languageFeaturesTransport.registerReferencesProvider(provider);

    await this.context.monacoRegistrar.registerReferencesProvider(selector, providerId);

    logProviderRegistered('references', id);
    return id;
  }

  async registerDocumentHighlightProvider(
    selector: DocumentSelector,
    providerId: string,
    owner: string,
  ): Promise<string> {
    const provider: DocumentHighlightProvider = {
      id: providerId,
      owner,
      selector,
    };

    const id = await languageFeaturesTransport.registerDocumentHighlightProvider(provider);

    await this.context.monacoRegistrar.registerDocumentHighlightProvider(selector, providerId);

    logProviderRegistered('document highlight', id);
    return id;
  }

  async registerFoldingRangeProvider(
    selector: DocumentSelector,
    providerId: string,
    owner: string,
  ): Promise<string> {
    const provider: FoldingRangeProvider = {
      id: providerId,
      owner,
      selector,
    };

    const id = await languageFeaturesTransport.registerFoldingRangeProvider(provider);

    await this.context.monacoRegistrar.registerFoldingRangeProvider(selector, providerId);

    logProviderRegistered('folding range', id);
    return id;
  }

  async registerSelectionRangeProvider(
    selector: DocumentSelector,
    providerId: string,
    owner: string,
  ): Promise<string> {
    const provider: SelectionRangeProvider = {
      id: providerId,
      owner,
      selector,
    };

    const id = await languageFeaturesTransport.registerSelectionRangeProvider(provider);

    await this.context.monacoRegistrar.registerSelectionRangeProvider(selector, providerId);

    logProviderRegistered('selection range', id);
    return id;
  }

  async registerLinkedEditingRangeProvider(
    selector: DocumentSelector,
    providerId: string,
    owner: string,
  ): Promise<string> {
    const provider: LinkedEditingRangeProvider = {
      id: providerId,
      owner,
      selector,
    };

    const id = await languageFeaturesTransport.registerLinkedEditingRangeProvider(provider);

    await this.context.monacoRegistrar.registerLinkedEditingRangeProvider(selector, providerId);

    logProviderRegistered('linked editing range', id);
    return id;
  }

  async registerInlayHintsProvider(
    selector: DocumentSelector,
    providerId: string,
    owner: string,
  ): Promise<string> {
    const provider: InlayHintsProvider = {
      id: providerId,
      owner,
      selector,
    };

    const id = await languageFeaturesTransport.registerInlayHintsProvider(provider);

    await this.context.monacoRegistrar.registerInlayHintsProvider(selector, providerId);

    logProviderRegistered('inlay hints', id);
    return id;
  }

  async registerInlineValuesProvider(
    selector: DocumentSelector,
    providerId: string,
    owner: string,
  ): Promise<string> {
    const provider: InlineValuesProvider = {
      id: providerId,
      owner,
      selector,
    };

    const id = await languageFeaturesTransport.registerInlineValuesProvider(provider);

    await this.context.monacoRegistrar.registerInlineValuesProvider(selector, providerId);

    logProviderRegistered('inline values', id);
    return id;
  }
}
