let initialized = false;
let monacoPromise: Promise<typeof import('monaco-editor')> | null = null;
let monacoRuntime: typeof import('monaco-editor') | null = null;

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

export function loadMonaco(): Promise<MonacoModule> {
  if (!monacoPromise) {
    monacoPromise = import('monaco-editor').then((module) => {
      monacoRuntime = module;
      return module;
    });
  }
  return monacoPromise;
}

export async function initializeMonaco() {
  if (initialized) {
    return loadMonaco();
  }
  initialized = true;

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
        if (label === 'typescript' || label === 'javascript') {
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
  const { registerBuiltInFormatters } = await import('./formatters/monaco');
  registerBuiltInFormatters();
  return monaco;
}
