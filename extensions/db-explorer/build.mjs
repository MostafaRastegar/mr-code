import { build, context } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const outdir = join(root, 'dist');
const watch = process.argv.includes('--watch');

mkdirSync(join(outdir, 'drivers'), { recursive: true });

function copyWasm() {
  const source = join(root, 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm');
  copyFileSync(source, join(outdir, 'drivers', 'sql-wasm.wasm'));
}

copyWasm();

const extensionOptions = {
  entryPoints: {
    extension: join(root, 'src', 'extension.ts'),
    'drivers/postgres': join(root, 'src', 'drivers', 'postgres.ts'),
    'drivers/sqlite': join(root, 'src', 'drivers', 'sqlite.ts'),
    'drivers/sqlite-worker': join(root, 'src', 'drivers', 'sqlite-worker.ts'),
    'drivers/redis': join(root, 'src', 'drivers', 'redis.ts'),
    'drivers/clickhouse': join(root, 'src', 'drivers', 'clickhouse.ts'),
  },
  outdir,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  external: ['vscode'],
  sourcemap: false,
  logLevel: 'info',
};

const sidebarOptions = {
  entryPoints: [join(root, 'webview', 'src', 'sidebar.tsx')],
  outfile: join(outdir, 'sidebar.js'),
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'es2022',
  jsx: 'automatic',
  minify: true,
  sourcemap: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.svg': 'dataurl', '.css': 'css' },
  logLevel: 'info',
};

const workbenchOptions = {
  entryPoints: [join(root, 'webview', 'src', 'workbench.tsx')],
  outfile: join(outdir, 'workbench.js'),
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'es2022',
  jsx: 'automatic',
  minify: true,
  sourcemap: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.svg': 'dataurl', '.css': 'css' },
  logLevel: 'info',
};

if (watch) {
  const [ext, sidebar, workbench] = await Promise.all([
    context(extensionOptions),
    context(sidebarOptions),
    context(workbenchOptions),
  ]);
  await Promise.all([ext.watch(), sidebar.watch(), workbench.watch()]);
  console.log('Watching extension and webviews...');
} else {
  await Promise.all([build(extensionOptions), build(sidebarOptions), build(workbenchOptions)]);
}
