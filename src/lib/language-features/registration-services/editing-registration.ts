import * as languageFeaturesTransport from '../transport';
import { logProviderRegistered } from './shared';
import type { LanguageFeatureRegistrationContext } from './shared';
import type {
  CodeActionProvider,
  CompletionProvider,
  DocumentLinkProvider,
  DocumentSelector,
  RenameProvider,
  SignatureHelpProvider,
} from '../types';

function normalizeCodeActionKinds(value: unknown): string[] {
  const entries = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
  const kinds: string[] = [];
  for (const entry of entries) {
    if (typeof entry === 'string') {
      if (entry) kinds.push(entry);
      continue;
    }
    if (entry && typeof entry === 'object') {
      const kindValue = (entry as { value?: unknown }).value;
      if (typeof kindValue === 'string' && kindValue) {
        kinds.push(kindValue);
      }
    }
  }
  return kinds;
}

export class LanguageFeatureEditingRegistration {
  constructor(private readonly context: LanguageFeatureRegistrationContext) {}

  async registerCompletionProvider(
    selector: DocumentSelector,
    providerId: string,
    owner: string,
    triggerCharacters: string[],
  ): Promise<string> {
    const provider: CompletionProvider = {
      id: providerId,
      owner,
      selector,
      trigger_characters: triggerCharacters,
    };

    const id = await languageFeaturesTransport.registerCompletionProvider(provider);

    await this.context.monacoRegistrar.registerCompletionProvider(
      selector,
      providerId,
      triggerCharacters,
    );

    logProviderRegistered('completion', id);
    return id;
  }

  async registerSignatureHelpProvider(
    selector: DocumentSelector,
    providerId: string,
    owner: string,
    triggerCharacters: string[],
    retriggerCharacters: string[] = [],
  ): Promise<string> {
    const provider: SignatureHelpProvider = {
      id: providerId,
      owner,
      selector,
      trigger_characters: triggerCharacters,
      retrigger_characters: retriggerCharacters,
    };

    const id = await languageFeaturesTransport.registerSignatureHelpProvider(provider);

    await this.context.monacoRegistrar.registerSignatureHelpProvider(
      selector,
      providerId,
      triggerCharacters,
      retriggerCharacters,
    );

    logProviderRegistered('signature help', id);
    return id;
  }

  async registerRenameProvider(
    selector: DocumentSelector,
    providerId: string,
    owner: string,
    prepareProvider: boolean = false,
  ): Promise<string> {
    const provider: RenameProvider = {
      id: providerId,
      owner,
      selector,
      prepare_provider: prepareProvider,
    };

    const id = await languageFeaturesTransport.registerRenameProvider(provider);

    await this.context.monacoRegistrar.registerRenameProvider(selector, providerId, prepareProvider);

    logProviderRegistered('rename', id);
    return id;
  }

  async registerCodeActionsProvider(
    selector: DocumentSelector,
    providerId: string,
    owner: string,
    metadata?: { providedCodeActionKinds?: unknown },
  ): Promise<string> {
    const normalizedKinds = normalizeCodeActionKinds(metadata?.providedCodeActionKinds);
    const normalizedMetadata = metadata
      ? { ...metadata, providedCodeActionKinds: normalizedKinds }
      : undefined;
    const provider: CodeActionProvider = {
      id: providerId,
      owner,
      selector,
      code_action_kinds: normalizedKinds,
    };

    const id = await languageFeaturesTransport.registerCodeActionsProvider(provider);

    await this.context.monacoRegistrar.registerCodeActionsProvider(
      selector,
      providerId,
      normalizedMetadata as { providedCodeActionKinds?: string[] } | undefined,
    );

    logProviderRegistered('code action', id);
    return id;
  }

  async registerDocumentLinkProvider(
    selector: DocumentSelector,
    providerId: string,
    owner: string,
  ): Promise<string> {
    const provider: DocumentLinkProvider = {
      id: providerId,
      owner,
      selector,
    };

    const id = await languageFeaturesTransport.registerDocumentLinkProvider(provider);

    await this.context.monacoRegistrar.registerDocumentLinkProvider(selector, providerId);

    logProviderRegistered('document link', id);
    return id;
  }
}
