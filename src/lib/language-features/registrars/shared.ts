import type * as monaco from 'monaco-editor';
import { LanguageFeatureProviderClient } from '../provider-client';
import type { DocumentSelector } from '../types';

export interface MonacoRegistrationContext {
  disposables: monaco.IDisposable[];
  providerDisposables: Map<string, monaco.IDisposable[]>;
  providerClient: LanguageFeatureProviderClient;
}

export function registerForSelectorLanguages(
  context: MonacoRegistrationContext,
  selector: DocumentSelector,
  register: (language: string) => monaco.IDisposable,
  registrationKey?: string
) {
  const next: monaco.IDisposable[] = [];
  for (const filter of selector.filters) {
    if (!filter.language) {
      continue;
    }
    next.push(register(filter.language));
  }

  if (registrationKey) {
    const previous = context.providerDisposables.get(registrationKey) ?? [];
    for (const disposable of previous) {
      try {
        disposable.dispose();
      } catch {
      }
    }
    context.providerDisposables.set(registrationKey, next);
    return;
  }

  context.disposables.push(...next);
}
