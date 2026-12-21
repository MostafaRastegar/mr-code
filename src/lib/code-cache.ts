// Code caching and JIT warmup helpers.

export function enableStableScriptUrls() {}

export async function warmupJIT() {
  const startTime = performance.now();

  const _warmup = Array.from({ length: 10000 }, (_, i) => i)
    .map((x) => x * 2)
    .filter((x) => x % 2 === 0)
    .reduce((a, b) => a + b, 0);

  const text = 'a'.repeat(10000);
  text.split('').reverse().join('');

  const objects = Array.from({ length: 1000 }, (_, i) => ({
    id: i,
    name: `item-${i}`,
    value: Math.random(),
  }));

  objects.sort((a, b) => a.value - b.value);

  console.log(`[CodeCache] JIT warmup completed in ${performance.now() - startTime}ms`);
}

const moduleCache = new Map<string, any>();

export async function cachedImport<T>(modulePath: string, loader: () => Promise<T>): Promise<T> {
  if (moduleCache.has(modulePath)) {
    return moduleCache.get(modulePath);
  }

  const module = await loader();
  moduleCache.set(modulePath, module);
  return module;
}

export function scheduleBackgroundCompilation() {
  const run = async () => {
    await Promise.all([
      import('../components/CommandPalette'),
      import('../components/QuickOpen'),
    ]);
    console.log('[CodeCache] Background compilation complete');
  };

  if ('requestIdleCallback' in window) {
    requestIdleCallback(
      () => {
        void run();
      },
      { timeout: 2000 }
    );
  } else {
    setTimeout(() => {
      void run();
    }, 1000);
  }
}

export async function loadOrCacheModule(
  modulePath: string,
  loader: () => Promise<any>
): Promise<any> {
  return cachedImport(modulePath, loader);
}
