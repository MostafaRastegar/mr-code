#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const roots = ['src', 'extension-host/src', 'src-tauri/src'];
const forbidden = [
  'ritwickdey.LiveServer',
  'bradlc.vscode-tailwindcss',
  'ms-python.python',
  'ms-python.vscode-pylance',
  'ms-python.debugpy',
  'ms-python.black-formatter',
  'ms-vscode.cpptools',
  'ms-vscode.cpptools-extension-pack',
  'ms-vscode.cpptools-themes',
  'vscode-tailwindcss',
];

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'target' || entry.name === '__tests__') {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx|rs)$/.test(entry.name) && !/\.test\./.test(entry.name)) out.push(full);
  }
  return out;
}

const violations = [];
for (const relativeRoot of roots) {
  for (const file of walk(path.join(root, relativeRoot))) {
    const text = fs.readFileSync(file, 'utf8');
    for (const marker of forbidden) {
      if (text.includes(marker)) {
        violations.push(`${path.relative(root, file)} contains extension-specific branch: ${marker}`);
      }
    }
  }
}

if (violations.length > 0) {
  console.error('Extension compatibility guard failed:');
  for (const violation of violations) console.error(`- ${violation}`);
  process.exit(1);
}

console.log('Extension compatibility guard passed: no per-extension branches found.');
