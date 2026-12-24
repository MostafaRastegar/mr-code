#!/usr/bin/env node
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const skillRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const templateDir = join(skillRoot, 'assets', 'template');

function usage() {
  console.error(
    'Usage: node create-extension.mjs <target-dir> [--name <name>] [--publisher <publisher>] ' +
      '[--display-name <title>] [--description <text>]'
  );
  process.exit(1);
}

const args = process.argv.slice(2);
if (args.length === 0) usage();

let targetDir = '';
let name = '';
let publisher = 'mrcode';
let displayName = '';
let description = '';

for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === '--name') name = args[++i] ?? '';
  else if (arg === '--publisher') publisher = args[++i] ?? '';
  else if (arg === '--display-name') displayName = args[++i] ?? '';
  else if (arg === '--description') description = args[++i] ?? '';
  else if (!arg.startsWith('--') && !targetDir) targetDir = arg;
  else usage();
}

if (!targetDir) usage();
targetDir = resolve(targetDir);
name = name || basename(targetDir);
if (!/^[a-z0-9-]+$/.test(name)) {
  console.error('Extension name must be lowercase letters, digits, and hyphens only.');
  process.exit(1);
}
displayName = displayName || name;
description = description || `${displayName} extension for MRCode`;

if (existsSync(targetDir)) {
  console.error(`Target already exists: ${targetDir}`);
  process.exit(1);
}

mkdirSync(targetDir, { recursive: true });
cpSync(templateDir, targetDir, { recursive: true });

const replacements = {
  '{{name}}': name,
  '{{displayName}}': displayName,
  '{{description}}': description,
  '{{publisher}}': publisher,
  '{{year}}': String(new Date().getFullYear()),
};

function walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      walk(full);
      continue;
    }
    if (entry === 'package.json') continue;
    let content = readFileSync(full, 'utf8');
    for (const [key, value] of Object.entries(replacements)) {
      content = content.split(key).join(value);
    }
    writeFileSync(full, content);
  }
}

walk(targetDir);

const manifestPath = join(templateDir, 'package.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
manifest.name = name;
manifest.displayName = displayName;
manifest.description = description;
manifest.publisher = publisher;
manifest.activationEvents = [`onCommand:${name}.helloWorld`];
manifest.contributes.commands[0].command = `${name}.helloWorld`;
manifest.contributes.commands[0].category = displayName;
writeFileSync(join(targetDir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);

console.log(`Created ${displayName} (${publisher}.${name}) at ${targetDir}`);
console.log('Next: cd into the directory, run npm install, edit src/extension.ts, then npm run package.');
