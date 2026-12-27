import type * as monaco from 'monaco-editor';
import { getLoadedMonaco } from '../../monaco-loader';
import { LanguageFeatureProviderClient } from '../provider-client';
import type { DocumentSelector } from '../types';

export interface MonacoRegistrationContext {
  disposables: monaco.IDisposable[];
  providerDisposables: Map<string, monaco.IDisposable[]>;
  providerClient: LanguageFeatureProviderClient;
}

function globToRegExp(pattern: string): RegExp {
  const normalized = pattern.replace(/\\/g, '/');
  let regex = '^';
  for (let index = 0; index < normalized.length; index += 1) {
    const character = normalized[index];
    if (character === '*') {
      if (normalized[index + 1] === '*') {
        index += 1;
        if (normalized[index + 1] === '/') {
          index += 1;
          regex += '(?:.*/)?';
        } else {
          regex += '.*';
        }
      } else {
        regex += '[^/]*';
      }
    } else if (character === '?') {
      regex += '[^/]';
    } else if (character === '{') {
      const end = normalized.indexOf('}', index);
      if (end > index) {
        const options = normalized
          .slice(index + 1, end)
          .split(',')
          .map((option) => option.replace(/[.+^${}()|[\]\\]/g, '\\$&'));
        regex += `(?:${options.join('|')})`;
        index = end;
      } else {
        regex += '\\{';
      }
    } else {
      regex += character.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  regex += '$';
  return new RegExp(regex);
}

export function selectorMatchesDocument(
  selector: DocumentSelector,
  languageId: string,
  uriString: string,
  fsPath: string,
): boolean {
  return selector.filters.some((filter) => {
    if (filter.language && filter.language !== '*' && filter.language !== languageId) {
      return false;
    }
    if (filter.scheme && filter.scheme !== '*' && !uriString.startsWith(`${filter.scheme}:`)) {
      return false;
    }
    if (filter.pattern && filter.pattern !== '*' && !globToRegExp(filter.pattern).test(fsPath || uriString)) {
      return false;
    }
    return true;
  });
}

function selectorLanguages(
  selector: DocumentSelector,
  monaco: NonNullable<ReturnType<typeof getLoadedMonaco>>,
): string[] {
  const languages = new Set<string>();
  const allLanguages = monaco.languages.getLanguages().map((language) => language.id);
  for (const filter of selector.filters) {
    const scheme = filter.scheme?.trim();
    if (scheme && scheme !== '*' && scheme !== 'file' && scheme !== 'untitled') {
      continue;
    }
    if (!filter.language || filter.language === '*') {
      for (const language of allLanguages) languages.add(language);
    } else {
      languages.add(filter.language);
    }
  }
  return Array.from(languages);
}

export function registerForSelectorLanguages(
  context: MonacoRegistrationContext,
  selector: DocumentSelector,
  register: (language: string) => monaco.IDisposable,
  registrationKey?: string
) {
  const monaco = getLoadedMonaco();
  if (!monaco) return;
  const next: monaco.IDisposable[] = [];
  for (const language of selectorLanguages(selector, monaco)) {
    next.push(register(language));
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
