import { get } from '../store';
import { settingsStore } from '../settings-store';
import { workspaceStore } from '../../stores/workspace';
import { invoke } from '../tauri';
import { formatDockerfile } from './dockerfile';
import { getMonacoInstance } from '../monaco-instance';
import { toastStore } from '../error-handler';

export interface FormatterOptions {
  tabSize: number;
  insertSpaces: boolean;
}

export interface FormatContext {
  path?: string;
}

export const FORMATTABLE_LANGUAGES = [
  'javascript',
  'typescript',
  'json',
  'yaml',
  'markdown',
  'c',
  'cpp',
  'python',
  'dockerfile',
] as const;

const FORMATTABLE_SET = new Set<string>(FORMATTABLE_LANGUAGES);

export function canFormatLanguage(language: string): boolean {
  return FORMATTABLE_SET.has(language);
}

function defaultFormatterOptions(): FormatterOptions {
  const settings = get(settingsStore);
  return {
    tabSize: settings.editor.tabSize,
    insertSpaces: settings.editor.insertSpaces,
  };
}

function currentWorkspacePath(fileName: string): string | null {
  const rootPath = get(workspaceStore).rootPath;
  if (!rootPath) return null;
  const base = rootPath.replace(/[\\/]+$/, '');
  const separator = charIsWindowsPath(base) ? '\\' : '/';
  return `${base}${separator}${fileName}`;
}

function charIsWindowsPath(path: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(path) || (path.includes('\\') && !path.includes('/'));
}

const workspaceFileCache = new Map<string, Promise<string | null>>();

async function readWorkspaceFile(fileName: string): Promise<string | null> {
  const rootPath = get(workspaceStore).rootPath;
  if (!rootPath) return null;
  const path = currentWorkspacePath(fileName);
  if (!path) return null;
  const cacheKey = `${rootPath}::${fileName}`;
  let pending = workspaceFileCache.get(cacheKey);
  if (!pending) {
    pending = invoke<string>('read_file', { path }).catch(() => null);
    workspaceFileCache.set(cacheKey, pending);
  }
  return pending;
}

function clearWorkspaceFileCache(): void {
  workspaceFileCache.clear();
}

const PRETTIER_JSON_KEYS = new Set([
  'printWidth',
  'tabWidth',
  'useTabs',
  'semi',
  'singleQuote',
  'quoteProps',
  'jsxSingleQuote',
  'trailingComma',
  'bracketSpacing',
  'bracketSameLine',
  'arrowParens',
  'proseWrap',
  'htmlWhitespaceSensitivity',
  'endOfLine',
  'embeddedLanguageFormatting',
  'singleAttributePerLine',
]);

const prettierConfigCache = new Map<string, Promise<Record<string, any>>>();

function parsePrettierConfig(text: string | null): Record<string, any> {
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const filtered: Record<string, any> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (PRETTIER_JSON_KEYS.has(key)) filtered[key] = value;
    }
    return filtered;
  } catch {
    return {};
  }
}

async function loadPrettierConfig(): Promise<Record<string, any>> {
  const rootPath = get(workspaceStore).rootPath;
  if (!rootPath) return {};
  let pending = prettierConfigCache.get(rootPath);
  if (!pending) {
    pending = (async () => {
      const rc = parsePrettierConfig(await readWorkspaceFile('.prettierrc'));
      if (Object.keys(rc).length > 0) return rc;
      const rcJson = parsePrettierConfig(await readWorkspaceFile('.prettierrc.json'));
      if (Object.keys(rcJson).length > 0) return rcJson;
      const pkgText = await readWorkspaceFile('package.json');
      if (pkgText) {
        try {
          const pkg = JSON.parse(pkgText);
          if (pkg?.prettier && typeof pkg.prettier === 'object') {
            return parsePrettierConfig(JSON.stringify(pkg.prettier));
          }
        } catch {
        }
      }
      return {};
    })();
    prettierConfigCache.set(rootPath, pending);
  }
  return pending;
}

async function formatWithPrettier(
  content: string,
  language: string,
  options: FormatterOptions,
  path?: string
): Promise<string> {
  const prettier = await import('prettier/standalone');
  const config = await loadPrettierConfig();
  const baseOptions: Record<string, any> = {
    ...config,
    tabWidth: options.tabSize,
    useTabs: !options.insertSpaces,
  };

  if (language === 'javascript' || language === 'typescript') {
    const [estree, babel, typescript] = await Promise.all([
      import('prettier/plugins/estree'),
      import('prettier/plugins/babel'),
      import('prettier/plugins/typescript'),
    ]);
    const parser = language === 'typescript' ? 'typescript' : 'babel';
    return prettier.format(content, {
      ...baseOptions,
      parser,
      plugins: [estree as any, babel as any, typescript as any],
    });
  }

  if (language === 'json') {
    const [estree, babel] = await Promise.all([
      import('prettier/plugins/estree'),
      import('prettier/plugins/babel'),
    ]);
    const parser = path && /\.jsonc$/i.test(path) ? 'jsonc' : 'json';
    return prettier.format(content, {
      ...baseOptions,
      parser,
      plugins: [estree as any, babel as any],
    });
  }

  if (language === 'yaml') {
    const yaml = await import('prettier/plugins/yaml');
    return prettier.format(content, {
      ...baseOptions,
      parser: 'yaml',
      plugins: [yaml as any],
    });
  }

  if (language === 'markdown') {
    const markdown = await import('prettier/plugins/markdown');
    return prettier.format(content, {
      ...baseOptions,
      parser: 'markdown',
      plugins: [markdown as any],
    });
  }

  throw new Error(`No Prettier parser configured for ${language}`);
}

let clangFormatModule: Promise<typeof import('@wasm-fmt/clang-format/web')> | null = null;
const clangConfigCache = new Map<string, Promise<string | null>>();

async function loadClangFormat() {
  if (!clangFormatModule) {
    clangFormatModule = (async () => {
      const mod = await import('@wasm-fmt/clang-format/web');
      await mod.default('/formatters/clang-format.wasm');
      return mod;
    })().catch((error) => {
      clangFormatModule = null;
      throw error;
    });
  }
  return clangFormatModule;
}

async function loadClangFormatConfig(): Promise<string | null> {
  const rootPath = get(workspaceStore).rootPath;
  if (!rootPath) return null;
  let pending = clangConfigCache.get(rootPath);
  if (!pending) {
    pending = readWorkspaceFile('.clang-format').then((text) => (text && text.trim() ? text : null));
    clangConfigCache.set(rootPath, pending);
  }
  return pending;
}

async function formatWithClang(
  content: string,
  language: string,
  options: FormatterOptions,
  path?: string
): Promise<string> {
  const mod = await loadClangFormat();
  const workspaceConfig = await loadClangFormatConfig();
  const indentWidth = options.tabSize;
  const style =
    workspaceConfig ??
    `{BasedOnStyle: LLVM, IndentWidth: ${indentWidth}, TabWidth: ${indentWidth}, UseTab: ${
      options.insertSpaces ? 'Never' : 'Always'
    }}`;
  const fileName = path?.split(/[\\/]/).pop() ?? '';
  const hasSupportedExtension = /\.(c|h|cpp|cc|cxx|hpp|hh|hxx)$/i.test(fileName);
  const filename = hasSupportedExtension ? fileName : language === 'c' ? 'main.c' : 'main.cpp';
  return mod.format(content, filename, style);
}

let ruffFormatModule: Promise<typeof import('@wasm-fmt/ruff_fmt/web')> | null = null;

async function loadRuffFormat() {
  if (!ruffFormatModule) {
    ruffFormatModule = (async () => {
      const mod = await import('@wasm-fmt/ruff_fmt/web');
      await mod.default('/formatters/ruff_fmt_bg.wasm');
      return mod;
    })().catch((error) => {
      ruffFormatModule = null;
      throw error;
    });
  }
  return ruffFormatModule;
}

async function formatWithRuff(
  content: string,
  options: FormatterOptions,
  path?: string
): Promise<string> {
  const mod = await loadRuffFormat();
  const fileName = path?.split(/[\\/]/).pop() ?? 'main.py';
  return mod.format(content, fileName, {
    indent_style: options.insertSpaces ? 'space' : 'tab',
    indent_width: options.tabSize >= 4 ? options.tabSize : 4,
    line_width: 88,
  });
}

export async function formatDocumentText(
  content: string,
  language: string,
  context: FormatContext = {},
  options?: FormatterOptions
): Promise<string> {
  const resolvedOptions = options ?? defaultFormatterOptions();
  switch (language) {
    case 'javascript':
    case 'typescript':
    case 'json':
    case 'yaml':
    case 'markdown':
      return formatWithPrettier(content, language, resolvedOptions, context.path);
    case 'c':
    case 'cpp':
      return formatWithClang(content, language, resolvedOptions, context.path);
    case 'python':
      return formatWithRuff(content, resolvedOptions, context.path);
    case 'dockerfile':
      return formatDockerfile(content);
    default:
      throw new Error(`No formatter available for ${language}`);
  }
}

export function resetFormatterCaches(): void {
  clearWorkspaceFileCache();
  prettierConfigCache.clear();
  clangConfigCache.clear();
}

export async function formatEditorDocument(): Promise<boolean> {
  const editor = getMonacoInstance();
  const model = editor?.getModel();
  if (!editor || !model) return false;
  const language = model.getLanguageId();
  if (!canFormatLanguage(language)) return false;
  try {
    const content = model.getValue();
    const modelOptions = model.getOptions();
    const formatted = await formatDocumentText(
      content,
      language,
      { path: model.uri.fsPath || model.uri.path },
      {
        tabSize: modelOptions.tabSize,
        insertSpaces: modelOptions.insertSpaces,
      }
    );
    if (formatted === content) return true;
    const viewState = editor.saveViewState();
    editor.executeEdits('mrcode.format', [
      {
        range: model.getFullModelRange(),
        text: formatted,
        forceMoveMarkers: true,
      },
    ]);
    editor.pushUndoStop();
    if (viewState) editor.restoreViewState(viewState);
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[Formatter] Failed to format ${language}:`, error);
    toastStore.show({
      type: 'error',
      message: `Format failed (${language}): ${message}`,
      duration: 5000,
    });
    return false;
  }
}
