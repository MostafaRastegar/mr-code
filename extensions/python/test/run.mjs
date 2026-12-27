import { mkdirSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';

const root = dirname(fileURLToPath(import.meta.url));
const outdir = '/tmp/opencode/mrcode-python-tests';
mkdirSync(outdir, { recursive: true });
const files = readdirSync(root).filter((file) => file.endsWith('.test.ts'));
for (const file of files) {
  await build({
    entryPoints: [join(root, file)],
    outfile: join(outdir, file.replace(/\.ts$/, '.mjs')),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    logLevel: 'silent',
  });
}
const outputs = files.map((file) => join(outdir, file.replace(/\.ts$/, '.mjs')));
if (outputs.length > 0) {
  execFileSync(process.execPath, ['--test', ...outputs], { stdio: 'inherit' });
}
