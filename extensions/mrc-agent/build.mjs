import { build, context } from 'esbuild';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const outdir = join(root, 'dist');
const watch = process.argv.includes('--watch');

mkdirSync(outdir, { recursive: true });

const extensionOptions = {
  entryPoints: [join(root, 'src', 'extension.ts')],
  outfile: join(outdir, 'extension.js'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  external: ['vscode'],
  sourcemap: false,
  logLevel: 'info',
};

const webviewOptions = {
  entryPoints: [join(root, 'webview', 'src', 'main.tsx')],
  outdir,
  entryNames: 'webview',
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'es2022',
  jsx: 'automatic',
  minify: true,
  sourcemap: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: {
    '.woff': 'dataurl',
    '.woff2': 'dataurl',
    '.ttf': 'dataurl',
  },
  logLevel: 'info',
};

if (watch) {
  const [ext, web] = await Promise.all([
    context(extensionOptions),
    context(webviewOptions),
  ]);
  await Promise.all([ext.watch(), web.watch()]);
  console.log('Watching extension and webview...');
} else {
  await Promise.all([build(extensionOptions), build(webviewOptions)]);
}
