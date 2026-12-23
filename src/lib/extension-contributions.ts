import { invoke } from './tauri';
import {
  registerExtensionLanguages,
  type ExtensionLanguageContribution,
} from './languages';

export interface ExtensionContributionInfo {
  extension_id: string;
  extension_name: string;
  contributes?: {
    languages?: ExtensionLanguageContribution[];
    [key: string]: unknown;
  } | null;
}

let contributionsPromise: Promise<ExtensionContributionInfo[]> | null = null;
let languagesInitialized = false;

export function loadExtensionContributions(): Promise<ExtensionContributionInfo[]> {
  if (!contributionsPromise) {
    contributionsPromise = invoke<ExtensionContributionInfo[]>('get_extension_contributions').catch(
      (error) => {
        console.error('[ExtensionContributions] Failed to load contributions:', error);
        return [];
      }
    );
  }
  return contributionsPromise;
}

export async function initializeExtensionLanguages(): Promise<void> {
  if (languagesInitialized) return;
  languagesInitialized = true;
  const contributions = await loadExtensionContributions();
  const languages: ExtensionLanguageContribution[] = [];
  for (const contribution of contributions) {
    const declared = contribution.contributes?.languages;
    if (Array.isArray(declared)) {
      languages.push(...declared);
    }
  }
  if (languages.length > 0) {
    registerExtensionLanguages(languages);
  }
}

export function invalidateExtensionContributions(): void {
  contributionsPromise = null;
  languagesInitialized = false;
}
