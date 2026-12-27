import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const source = join(root, '..', 'node_modules', 'basedpyright');
const target = join(root, '..', 'dist', 'server', 'basedpyright');
if (!existsSync(source)) {
  console.error('basedpyright is not installed. Run npm install first.');
  process.exit(1);
}
mkdirSync(target, { recursive: true });
cpSync(source, target, { recursive: true });
console.log(`Vendored basedpyright to ${target}`);
