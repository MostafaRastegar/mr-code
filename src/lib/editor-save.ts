import { get } from './store';
import { saveFileDialog } from './tauri';
import { systemCommands } from './contracts/commands';
import { getMonacoInstance } from './monaco-instance';
import { editorStore } from '../stores/editor';

const EXTENSION_LANGUAGES: Record<string, string> = {
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  json: 'json',
  rs: 'rust',
  md: 'markdown',
  css: 'css',
  scss: 'scss',
  html: 'html',
  htm: 'html',
  py: 'python',
  go: 'go',
  java: 'java',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  toml: 'ini',
  yml: 'yaml',
  yaml: 'yaml',
  sh: 'shell',
  xml: 'xml',
  sql: 'sql',
  txt: 'plaintext',
};

export function languageFromPath(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? path;
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
  return EXTENSION_LANGUAGES[ext] ?? 'plaintext';
}

export async function saveTabFile(tabId?: string, contentOverride?: string): Promise<boolean> {
  const state = get(editorStore);
  const id = tabId ?? state.activeTabId;
  if (!id) return false;
  const tab = state.tabs.find((item) => item.id === id);
  if (!tab) return false;
  const file = state.openFiles.get(tab.path);
  const editor = getMonacoInstance();
  let content = contentOverride ?? file?.content ?? '';
  if (contentOverride === undefined && file && editor) {
    const model = editor.getModel();
    if (model && model.uri.toString() === (tab.path.startsWith('untitled:') ? tab.path : `file://${tab.path}`)) {
      content = editor.getValue();
    }
  }

  if (tab.path.startsWith('untitled:')) {
    const target = await saveFileDialog({ defaultPath: tab.label });
    if (!target) return false;
    await systemCommands.writeFile(target, content);
    editorStore.closeTab(tab.id, true);
    editorStore.openFile(target, content, languageFromPath(target));
    return true;
  }

  await systemCommands.writeFile(tab.path, content);
  editorStore.markClean(tab.path);
  return true;
}
