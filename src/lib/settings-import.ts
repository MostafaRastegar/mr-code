import { invoke } from './tauri';
import type { Settings } from './settings-schema';
import { vscodeJsonToSettings, type ThemeReference } from './vscode-settings';

export async function importVscodeSettings(themes: ThemeReference[] = []): Promise<{
  raw: Record<string, unknown>;
  settings: Settings;
}> {
  const raw = await invoke<Record<string, unknown>>('import_vscode_settings');
  const settings = vscodeJsonToSettings(raw ?? {}, themes);
  return { raw: raw ?? {}, settings };
}
