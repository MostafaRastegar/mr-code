import { get } from './store';
import { settingsStore } from './settings-store';
import { workspaceStore } from '../stores/workspace';
import { AVAILABLE_LANGUAGES, languageFromPath } from './languages';
import { matchesGlob } from './glob';

const LANGUAGE_ALIASES: Record<string, string> = {
  typescriptreact: 'typescript',
  javascriptreact: 'javascript',
  tailwindcss: 'css',
  jsonc: 'json',
  shellscript: 'shell',
};

function isKnownLanguage(id: string): boolean {
  return AVAILABLE_LANGUAGES.some((language) => language.id === id);
}

function relativeToWorkspace(path: string): string {
  const normalizedPath = path.replace(/\\/g, '/');
  const root = get(workspaceStore).rootPath;
  if (!root) return normalizedPath;
  const normalizedRoot = root.replace(/\\/g, '/').replace(/\/+$/, '');
  if (normalizedPath === normalizedRoot) return '';
  if (normalizedPath.startsWith(`${normalizedRoot}/`)) {
    return normalizedPath.slice(normalizedRoot.length + 1);
  }
  return normalizedPath;
}

export function resolveLanguageForFile(path: string, detected?: string): string {
  let language = detected ?? languageFromPath(path);
  const associations = get(settingsStore).files.associations;
  if (!associations || Object.keys(associations).length === 0) return language;

  const normalizedPath = path.replace(/\\/g, '/');
  const relativePath = relativeToWorkspace(path);
  const basename = normalizedPath.split('/').pop() ?? normalizedPath;

  let matched: string | undefined;
  for (const [pattern, target] of Object.entries(associations)) {
    if (typeof target !== 'string' || !target.trim()) continue;
    const normalizedPattern = pattern.replace(/\\/g, '/');
    const isMatch = normalizedPattern.includes('/')
      ? matchesGlob(relativePath, normalizedPattern) ||
        matchesGlob(normalizedPath, normalizedPattern)
      : matchesGlob(basename, normalizedPattern);
    if (isMatch) matched = target.trim();
  }

  if (!matched) return language;
  const normalizedTarget = matched.toLowerCase();
  if (isKnownLanguage(normalizedTarget)) {
    language = normalizedTarget;
  } else if (LANGUAGE_ALIASES[normalizedTarget]) {
    language = LANGUAGE_ALIASES[normalizedTarget];
  } else {
    language = normalizedTarget;
  }
  return language;
}
