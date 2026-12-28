import { invoke } from './tauri';
import type { Settings } from './settings-schema';
import { flattenVscodeJson, vscodeJsonToSettings, type ThemeReference } from './vscode-settings';
import {
  ensureExtensionSettingsSourcesReady,
  isAllowedSettingsExtraKey,
} from './extension-settings-registry';

export interface VscodeSettingsImport {
  raw: Record<string, unknown>;
  settings: Settings;
  skippedKeys: string[];
}

export function filterVscodeSettingsImport(
  raw: Record<string, unknown>,
  themes: ThemeReference[] = []
): VscodeSettingsImport {
  const flat = flattenVscodeJson(raw);
  const settings = vscodeJsonToSettings(flat, themes);
  const skippedKeys = Object.keys(settings.extra).filter(
    (key) => !isAllowedSettingsExtraKey(key)
  );
  for (const key of skippedKeys) {
    delete settings.extra[key];
  }
  const filteredRaw: Record<string, unknown> = { ...flat };
  for (const key of skippedKeys) {
    delete filteredRaw[key];
  }
  return { raw: filteredRaw, settings, skippedKeys };
}

export async function importVscodeSettings(themes: ThemeReference[] = []): Promise<VscodeSettingsImport> {
  await ensureExtensionSettingsSourcesReady();
  const raw = await invoke<Record<string, unknown>>('import_vscode_settings');
  return filterVscodeSettingsImport(raw ?? {}, themes);
}
