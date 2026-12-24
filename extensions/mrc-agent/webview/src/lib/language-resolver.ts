import { languageFromPath } from './languages';

export function resolveLanguageForFile(path: string, detected?: string): string {
  return detected || languageFromPath(path) || 'plaintext';
}
