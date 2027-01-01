let monacoPromise: Promise<typeof import('monaco-editor')> | null = null;
let monacoRuntime: typeof import('monaco-editor') | null = null;
let initializationPromise: Promise<typeof import('monaco-editor')> | null = null;

type MonacoModule = typeof import('monaco-editor');

export function getLoadedMonaco(): MonacoModule | null {
  return monacoRuntime;
}

export function requireMonaco(): MonacoModule {
  if (!monacoRuntime) {
    throw new Error('Monaco Editor is not loaded');
  }
  return monacoRuntime;
}

function patchClipboardItemPromiseHandling(): void {
  if (typeof window === 'undefined') return;
  const win = window as any;
  const OriginalClipboardItem = win.ClipboardItem;
  if (typeof OriginalClipboardItem !== 'function') return;
  if (OriginalClipboardItem.__mrcodePatched) return;

  const PatchedClipboardItem = function (items: any, options?: any) {
    if (items && typeof items === 'object') {
      for (const value of Object.values(items)) {
        if (value && typeof (value as any).then === 'function') {
          (value as Promise<unknown>).catch(() => {});
        }
      }
    }
    return new OriginalClipboardItem(items, options);
  };
  PatchedClipboardItem.prototype = OriginalClipboardItem.prototype;
  Object.setPrototypeOf(PatchedClipboardItem, OriginalClipboardItem);
  (PatchedClipboardItem as any).__mrcodePatched = true;
  win.ClipboardItem = PatchedClipboardItem;
}

export function loadMonaco(): Promise<MonacoModule> {
  if (!monacoPromise) {
    patchClipboardItemPromiseHandling();
    monacoPromise = import('monaco-editor')
      .then((module) => {
        monacoRuntime = module;
        return module;
      })
      .catch((error) => {
        monacoPromise = null;
        throw error;
      });
  }
  return monacoPromise;
}

async function initializeMonacoInternal(): Promise<MonacoModule> {
  if (typeof self !== 'undefined') {
    (self as any).MonacoEnvironment = {
      getWorker(_moduleId: string, label: string) {
        if (label === 'json') {
          return new Worker(
            new URL('monaco-editor/esm/vs/language/json/json.worker.js', import.meta.url),
            { type: 'module' }
          );
        }
        if (label === 'css' || label === 'scss' || label === 'less') {
          return new Worker(
            new URL('monaco-editor/esm/vs/language/css/css.worker.js', import.meta.url),
            { type: 'module' }
          );
        }
        if (label === 'html' || label === 'handlebars' || label === 'razor') {
          return new Worker(
            new URL('monaco-editor/esm/vs/language/html/html.worker.js', import.meta.url),
            { type: 'module' }
          );
        }
        if (
          label === 'typescript' ||
          label === 'javascript' ||
          label === 'typescriptreact' ||
          label === 'javascriptreact'
        ) {
          return new Worker(
            new URL('monaco-editor/esm/vs/language/typescript/ts.worker.js', import.meta.url),
            { type: 'module' }
          );
        }
        return new Worker(
          new URL('monaco-editor/esm/vs/editor/editor.worker.js', import.meta.url),
          { type: 'module' }
        );
      },
    };
  }

  await import('monaco-editor/min/vs/editor/editor.main.css');

  const { initializeWasmTokenizer, isWasmTokenizerReady } = await import('./wasm-tokenizer');
  const wasmReady = await initializeWasmTokenizer();
  if (wasmReady && isWasmTokenizerReady()) {
    try {
      const { registerCommonWasmTokenizers } = await import('./monaco-wasm-provider');
      registerCommonWasmTokenizers();
    } catch (error) {
      console.warn('[WASM] Could not register WASM tokenizers, using default:', error);
    }
  }

  const monaco = await loadMonaco();
  const { registerReactLanguageSupport } = await import('./monaco-react');
  registerReactLanguageSupport(monaco);
  const { registerCsvLanguageSupport } = await import('./monaco-csv');
  registerCsvLanguageSupport(monaco);
  const { registerBuiltInFormatters } = await import('./formatters/monaco');
  registerBuiltInFormatters();
  return monaco;
}

export function initializeMonaco(): Promise<MonacoModule> {
  if (!initializationPromise) {
    initializationPromise = initializeMonacoInternal().catch((error) => {
      initializationPromise = null;
      throw error;
    });
  }
  return initializationPromise;
}
