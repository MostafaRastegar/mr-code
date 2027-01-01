import { invoke } from './tauri';
import { editorStore } from '../stores/editor';
import { isImageFile } from './languages';
import { resolveLanguageForFile } from './language-resolver';

export interface LoadedEditorFile {
  content: string;
  language: string;
}

export async function loadFileForEditor(path: string): Promise<LoadedEditorFile> {
  if (isImageFile(path)) {
    const content = await invoke<string>('read_file_data_url', { path });
    return { content, language: 'image' };
  }
  const content = await invoke<string>('read_file', { path });
  let detected = 'plaintext';
  try {
    detected = await invoke<string>('get_file_language', { path });
  } catch {
    detected = 'plaintext';
  }
  return { content, language: resolveLanguageForFile(path, detected) };
}

export async function openFileForEditor(
  path: string,
  options?: { groupId?: string; preview?: boolean; languageAuto?: boolean }
): Promise<LoadedEditorFile> {
  const loaded = await loadFileForEditor(path);
  editorStore.openFile(path, loaded.content, loaded.language, options?.groupId, {
    preview: options?.preview,
    languageAuto: options?.languageAuto,
  });
  return loaded;
}
