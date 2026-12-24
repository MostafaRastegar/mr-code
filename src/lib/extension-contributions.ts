import { invoke, isTauriRuntime } from './tauri';
import {
  registerExtensionLanguages,
  type ExtensionLanguageContribution,
} from './languages';

export const EXTENSION_CONTRIBUTIONS_CHANGED_EVENT = 'mrcode-extension-contributions-changed';

export interface ExtensionViewContainerContribution {
  id: string;
  title?: string;
  icon?: string | { light?: string; dark?: string };
}

export interface ExtensionViewContribution {
  id: string;
  name?: string;
  type?: string;
  when?: string;
  icon?: string;
  contextualTitle?: string;
}

export interface ExtensionContributionInfo {
  extension_id: string;
  extension_name: string;
  extension_path?: string;
  contributes?: {
    languages?: ExtensionLanguageContribution[];
    viewsContainers?: Record<string, ExtensionViewContainerContribution[]>;
    views?: Record<string, ExtensionViewContribution[]>;
    [key: string]: unknown;
  } | null;
}

export interface ExtensionViewInstance {
  id: string;
  title: string;
  type: 'tree' | 'webview';
  extensionId: string;
  extensionPath: string;
}

export interface ExtensionViewContainerInstance {
  key: string;
  containerId: string;
  title: string;
  iconPath?: string;
  priority: number;
  extensionId: string;
  extensionPath: string;
  views: ExtensionViewInstance[];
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
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(EXTENSION_CONTRIBUTIONS_CHANGED_EVENT));
  }
}

function base64UrlEncode(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function isWindowsPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /win/i.test(`${navigator.platform || ''} ${navigator.userAgent || ''}`);
}

export function extensionResourceUrl(
  extensionPath: string | undefined,
  relativePath: string | undefined
): string | undefined {
  if (!extensionPath || !relativePath) return undefined;
  if (/^(https?:|data:|mrcode-ext:)/i.test(relativePath)) return relativePath;
  const root = extensionPath.replace(/[\\/]+$/, '');
  const rel = relativePath.replace(/^[\\/]+/, '');
  const separator = root.includes('\\') ? '\\' : '/';
  const fullPath = `${root}${separator}${rel.replace(/[\\/]+/g, separator)}`;
  const base = isWindowsPlatform()
    ? 'http://mrcode-ext.localhost'
    : 'mrcode-ext://localhost';
  return `${base}/file/${base64UrlEncode(fullPath)}`;
}

export function extensionActivityId(extensionId: string, containerId: string): string {
  return `ext:${extensionId}:${containerId}`;
}

export interface ExtensionViewLayout {
  containers: ExtensionViewContainerInstance[];
  views: ExtensionViewInstance[];
}

export async function loadExtensionViewLayout(): Promise<ExtensionViewLayout> {
  if (!isTauriRuntime()) {
    return { containers: [], views: [] };
  }
  const contributions = await loadExtensionContributions();
  const containers: ExtensionViewContainerInstance[] = [];
  const allViews: ExtensionViewInstance[] = [];

  for (const contribution of contributions) {
    const contributes = contribution.contributes;
    if (!contributes) continue;
    const extensionPath = contribution.extension_path ?? '';
    const viewMap = contributes.views ?? {};
    const containerMap = contributes.viewsContainers ?? {};

    for (const [location, declaredContainers] of Object.entries(containerMap)) {
      if (location !== 'activitybar' || !Array.isArray(declaredContainers)) continue;
      for (const container of declaredContainers) {
        if (!container?.id) continue;
        const declaredViews = Array.isArray(viewMap[container.id]) ? viewMap[container.id] : [];
        const views: ExtensionViewInstance[] = declaredViews
          .filter((view) => Boolean(view?.id))
          .map((view) => ({
            id: view.id,
            title: view.name || view.contextualTitle || container.title || contribution.extension_name,
            type: view.type === 'webview' ? 'webview' : 'tree',
            extensionId: contribution.extension_id,
            extensionPath,
          }));
        const icon =
          typeof container.icon === 'string'
            ? container.icon
            : container.icon?.light || container.icon?.dark;
        containers.push({
          key: extensionActivityId(contribution.extension_id, container.id),
          containerId: container.id,
          title: container.title || contribution.extension_name,
          iconPath: extensionResourceUrl(extensionPath, icon),
          priority: 940,
          extensionId: contribution.extension_id,
          extensionPath,
          views,
        });
        allViews.push(...views);
      }
    }

    for (const declaredViews of Object.values(viewMap)) {
      if (!Array.isArray(declaredViews)) continue;
      for (const view of declaredViews) {
        if (!view?.id || allViews.some((item) => item.id === view.id)) continue;
        allViews.push({
          id: view.id,
          title: view.name || view.contextualTitle || contribution.extension_name,
          type: view.type === 'webview' ? 'webview' : 'tree',
          extensionId: contribution.extension_id,
          extensionPath,
        });
      }
    }
  }

  return { containers, views: allViews };
}
