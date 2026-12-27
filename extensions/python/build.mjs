import { build, context } from 'esbuild';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const outdir = join(root, 'dist');
const watch = process.argv.includes('--watch');

mkdirSync(outdir, { recursive: true });

function vendorServer() {
  const source = join(root, 'node_modules', 'basedpyright');
  const target = join(outdir, 'server', 'basedpyright');
  if (!existsSync(join(source, 'langserver.index.js'))) {
    throw new Error('basedpyright is not installed. Run npm install in extensions/python.');
  }
  mkdirSync(target, { recursive: true });
  for (const file of ['langserver.index.js', 'package.json', 'LICENSE.txt', 'README.md']) {
    const from = join(source, file);
    if (existsSync(from)) cpSync(from, join(target, file));
  }
  for (const file of ['pyright-langserver.js', 'typeshed-fallback']) {
    const from = join(source, 'dist', file);
    if (existsSync(from)) cpSync(from, join(target, 'dist', file), { recursive: true });
  }
  const ruffSource = join(root, 'node_modules', '@astral-sh', 'ruff-wasm-nodejs');
  const ruffTarget = join(outdir, 'vendor', 'ruff-wasm-nodejs');
  if (existsSync(ruffSource)) {
    mkdirSync(ruffTarget, { recursive: true });
    cpSync(ruffSource, ruffTarget, { recursive: true });
  }
  const manifestPath = join(target, 'package.json');
  if (existsSync(manifestPath)) {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    writeFileSync(
      join(target, 'VENDORED.json'),
      JSON.stringify({ name: manifest.name, version: manifest.version, license: manifest.license }, null, 2)
    );
  }
}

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

if (watch) {
  const ctx = await context(extensionOptions);
  await ctx.watch();
  console.log('Watching extension...');
} else {
  vendorServer();
  await build(extensionOptions);
}
