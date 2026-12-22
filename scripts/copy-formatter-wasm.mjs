import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const destination = path.join(root, 'public', 'formatters');
const assets = [
  ['node_modules/@wasm-fmt/clang-format/clang-format.wasm', 'clang-format.wasm'],
  ['node_modules/@wasm-fmt/ruff_fmt/ruff_fmt_bg.wasm', 'ruff_fmt_bg.wasm'],
];

fs.mkdirSync(destination, { recursive: true });

for (const [sourceRelative, fileName] of assets) {
  const source = path.join(root, sourceRelative);
  const target = path.join(destination, fileName);
  if (!fs.existsSync(source)) {
    console.warn(`[formatter-wasm] Missing ${sourceRelative}; run npm install first`);
    continue;
  }
  const sourceStat = fs.statSync(source);
  const upToDate =
    fs.existsSync(target) &&
    fs.statSync(target).size === sourceStat.size &&
    fs.statSync(target).mtimeMs >= sourceStat.mtimeMs;
  if (!upToDate) {
    fs.copyFileSync(source, target);
    console.log(`[formatter-wasm] Copied ${fileName}`);
  }
}
