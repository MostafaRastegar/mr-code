#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const debDir = path.join(root, 'target', 'release', 'bundle', 'deb');
const args = process.argv.slice(2);
const all = args.includes('--all');
const explicit = args.filter((arg) => !arg.startsWith('--'));

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, {
    encoding: 'utf8',
    ...options,
  });
  if (result.error) {
    throw result.error;
  }
  return result;
}

function dataEntryName(filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const header = Buffer.alloc(8);
    if (fs.readSync(fd, header, 0, 8, 0) !== 8 || header.toString('latin1') !== '!<arch>\n') {
      return null;
    }
    const size = fs.fstatSync(fd).size;
    const entryHeader = Buffer.alloc(60);
    let offset = 8;
    while (offset + 60 <= size) {
      if (fs.readSync(fd, entryHeader, 0, 60, offset) !== 60) {
        return null;
      }
      const name = entryHeader.subarray(0, 16).toString('latin1').trim().replace(/\/$/, '');
      const entrySize = Number.parseInt(entryHeader.subarray(48, 58).toString('latin1').trim(), 10);
      if (name.startsWith('data.tar')) {
        return name;
      }
      if (!Number.isFinite(entrySize)) {
        return null;
      }
      offset += 60 + entrySize + (entrySize % 2);
    }
    return null;
  } finally {
    fs.closeSync(fd);
  }
}

function formatSize(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function normalizeContents(output) {
  return output
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const match = line.match(/^(\S+)\s+\S+\s+(\d+)\s+\S+\s+\S+\s+\S+\s+(.+)$/);
      if (!match) {
        return null;
      }
      const entryPath = match[3].replace(/^\.\//, '').replace(/\/$/, '');
      return entryPath ? `${match[1]} ${match[2]} ${entryPath}` : null;
    })
    .filter(Boolean)
    .sort()
    .join('\n');
}

function findDebFiles() {
  if (explicit.length > 0) {
    return explicit.map((file) => path.resolve(file));
  }
  if (!fs.existsSync(debDir)) {
    return [];
  }
  const files = fs
    .readdirSync(debDir)
    .filter((name) => name.endsWith('.deb'))
    .map((name) => {
      const fullPath = path.join(debDir, name);
      return { fullPath, mtimeMs: fs.statSync(fullPath).mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
    .map((entry) => entry.fullPath);
  return all ? files : files.slice(0, 1);
}

function repackDeb(filePath) {
  const beforeSize = fs.statSync(filePath).size;
  const currentEntry = dataEntryName(filePath);
  if (currentEntry === 'data.tar.xz') {
    console.log(`[deb-xz] Already XZ compressed: ${path.basename(filePath)}`);
    return;
  }

  const originalContents = run('dpkg-deb', ['--contents', filePath]);
  if (originalContents.status !== 0) {
    throw new Error(originalContents.stderr.trim() || `Failed to read ${filePath}`);
  }

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mrcode-deb-xz-'));
  const extractDir = path.join(tempRoot, 'root');
  const outputPath = path.join(path.dirname(filePath), `.${path.basename(filePath)}.xz.tmp`);
  try {
    fs.mkdirSync(extractDir);
    fs.rmSync(outputPath, { force: true });

    const extract = run('dpkg-deb', ['-R', filePath, extractDir], { stdio: 'inherit' });
    if (extract.status !== 0) {
      throw new Error(`Failed to extract ${filePath}`);
    }

    const build = run(
      'dpkg-deb',
      ['--root-owner-group', '-Zxz', '-z6', '--threads-max=0', '--build', extractDir, outputPath],
      { stdio: 'inherit' }
    );
    if (build.status !== 0) {
      throw new Error(`Failed to build XZ package for ${filePath}`);
    }

    if (dataEntryName(outputPath) !== 'data.tar.xz') {
      throw new Error('Repacked package does not contain data.tar.xz');
    }

    const repackedContents = run('dpkg-deb', ['--contents', outputPath]);
    if (repackedContents.status !== 0) {
      throw new Error(repackedContents.stderr.trim() || 'Failed to verify repacked package');
    }
    if (normalizeContents(repackedContents.stdout) !== normalizeContents(originalContents.stdout)) {
      throw new Error('Repacked package file list differs from the original package');
    }

    fs.renameSync(outputPath, filePath);
    const afterSize = fs.statSync(filePath).size;
    const saved = beforeSize - afterSize;
    const percent = beforeSize > 0 ? ((saved / beforeSize) * 100).toFixed(1) : '0.0';
    console.log(
      `[deb-xz] ${path.basename(filePath)}: ${formatSize(beforeSize)} -> ${formatSize(afterSize)} (-${formatSize(saved)}, ${percent}%)`
    );
  } finally {
    fs.rmSync(outputPath, { force: true });
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

if (process.platform !== 'linux') {
  console.log('[deb-xz] Skipping: not a Linux build');
  process.exit(0);
}

const probe = run('dpkg-deb', ['--version']);
if (probe.status !== 0) {
  console.warn('[deb-xz] Skipping: dpkg-deb is not available');
  process.exit(explicit.length > 0 ? 1 : 0);
}

const files = findDebFiles();
if (files.length === 0) {
  console.log('[deb-xz] No .deb artifact found to compress');
  process.exit(0);
}

for (const file of files) {
  if (!fs.existsSync(file)) {
    console.error(`[deb-xz] File not found: ${file}`);
    process.exit(1);
  }
  repackDeb(file);
}
