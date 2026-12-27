import { build, context } from 'esbuild';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = dirname(fileURLToPath(import.meta.url));
const outdir = join(root, 'dist');
const watch = process.argv.includes('--watch');

mkdirSync(outdir, { recursive: true });

function vendorDebugpy() {
  const source = join(root, 'vendor', 'debugpy');
  if (!existsSync(source)) {
    execFileSync(process.execPath, [join(root, 'scripts', 'fetch-debugpy.mjs')], {
      stdio: 'inherit',
    });
  }
  const target = join(outdir, 'vendor', 'debugpy');
  mkdirSync(dirname(target), { recursive: true });
  if (existsSync(source)) cpSync(source, target, { recursive: true });
  const stripCaches = (directory) => {
    if (!existsSync(directory)) return;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const child = join(directory, entry.name);
      if (entry.name === '__pycache__') rmSync(child, { recursive: true, force: true });
      else stripCaches(child);
    }
  };
  stripCaches(target);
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
  console.log('Watching Python debugger extension...');
} else {
  vendorDebugpy();
  await build(extensionOptions);
}
