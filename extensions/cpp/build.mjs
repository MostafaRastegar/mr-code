import { build, context } from 'esbuild';
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = dirname(fileURLToPath(import.meta.url));
const outdir = join(root, 'dist');
const watch = process.argv.includes('--watch');

mkdirSync(outdir, { recursive: true });

function vendorClangd() {
  let source = join(root, 'vendor', 'clangd', 'clangd_18.1.3');
  if (!existsSync(join(source, 'bin', process.platform === 'win32' ? 'clangd.exe' : 'clangd'))) {
    try {
      execFileSync(process.execPath, [join(root, 'scripts', 'fetch-clangd.mjs')], {
        stdio: 'inherit',
      });
    } catch (error) {
      console.warn(`clangd was not vendored: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
  }
  source = join(root, 'vendor', 'clangd', 'clangd_18.1.3');
  const target = join(outdir, 'server', 'clangd', 'clangd_18.1.3');
  mkdirSync(dirname(target), { recursive: true });
  cpSync(source, target, { recursive: true });
  stripClangd(join(target, 'bin', process.platform === 'win32' ? 'clangd.exe' : 'clangd'));
}

function stripClangd(binaryPath) {
  if (process.platform === 'win32' || !existsSync(binaryPath)) return;
  const args = process.platform === 'darwin' ? ['-x', binaryPath] : ['--strip-all', binaryPath];
  try {
    execFileSync('strip', args, { stdio: 'inherit' });
  } catch (error) {
    console.warn(`clangd was not stripped: ${error instanceof Error ? error.message : String(error)}`);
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
  console.log('Watching C/C++ extension...');
} else {
  vendorClangd();
  await build(extensionOptions);
}
