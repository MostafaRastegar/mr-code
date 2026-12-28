import type { Settings } from './settings-schema';
import { settingsStore } from './settings-store';
import {
  buildExtensionSettingsSections,
  pruneExtensionDefaultValues,
  type ExtensionSettingsSection,
  type ExtensionSettingsSource,
} from './extension-settings';

const CORE_EXTRA_KEYS = new Set([
  'toolbar.hiddenActions',
  'breadcrumbs.enabled',
  'editor.stickyScroll.enabled',
  'editor.tokenColorCustomizations',
]);

let sections: ExtensionSettingsSection[] = [];
let ready = false;
let hasKnownSources = false;
let readyPromise: Promise<void> | null = null;
const exactKeys = new Set<string>();
const prefixKeys: string[] = [];

function rebuildKeys(): void {
  exactKeys.clear();
  prefixKeys.length = 0;
  for (const section of sections) {
    for (const entry of section.entries) {
      exactKeys.add(entry.key);
      prefixKeys.push(`${entry.key}.`);
    }
  }
}

export function syncExtensionSettingsSources(
  sources: ExtensionSettingsSource[] | null | undefined
): void {
  const list = Array.isArray(sources) ? sources : [];
  sections = buildExtensionSettingsSections(list);
  rebuildKeys();
  ready = true;
  if (list.length > 0) hasKnownSources = true;
  if (!hasKnownSources) return;
  const current = settingsStore.getState();
  const next: Settings = {
    ...current,
    extra: { ...current.extra },
  };
  if (pruneUnregisteredExtensionSettings(next)) {
    settingsStore.set(next);
  }
}

export function isExtensionSettingsRegistryReady(): boolean {
  return ready;
}

export function getRegisteredExtensionSettingsSections(): ExtensionSettingsSection[] {
  return sections;
}

export function isRegisteredExtensionSettingKey(key: string): boolean {
  if (exactKeys.has(key)) return true;
  return prefixKeys.some((prefix) => key.startsWith(prefix));
}

export function isSupportedCoreExtraKey(key: string): boolean {
  return CORE_EXTRA_KEYS.has(key);
}

export function isAllowedSettingsExtraKey(key: string): boolean {
  return CORE_EXTRA_KEYS.has(key) || isRegisteredExtensionSettingKey(key);
}

export function pruneRegisteredExtensionDefaults(settings: Settings): boolean {
  return pruneExtensionDefaultValues(settings, sections);
}

export function pruneUnregisteredExtensionSettings(settings: Settings): boolean {
  if (!ready) return false;
  let changed = false;
  for (const key of Object.keys(settings.extra)) {
    if (!isAllowedSettingsExtraKey(key)) {
      delete settings.extra[key];
      changed = true;
    }
  }
  return changed;
}

export async function ensureExtensionSettingsSourcesReady(): Promise<void> {
  if (ready) return;
  if (readyPromise) return readyPromise;
  readyPromise = (async () => {
    try {
      const { extensionCommands } = await import('./contracts/commands');
      const sources = await extensionCommands.list<ExtensionSettingsSource>();
      if (!ready) syncExtensionSettingsSources(Array.isArray(sources) ? sources : []);
    } catch {
      // Keep registry state; imports stay restricted to core keys until sources arrive.
    }
  })().finally(() => {
    readyPromise = null;
  });
  return readyPromise;
}
