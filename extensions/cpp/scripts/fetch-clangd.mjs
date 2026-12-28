import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const version = '18.1.3';
const targets = {
  'linux-x64': {
    asset: `clangd-linux-${version}.zip`,
    sha256: '775f6ac798d9c599258e3f4fa14d0af908b1801d38250e72a18fb907b28a1be6',
  },
};
const platformKey = `${process.platform}-${process.arch}`;
const targetInfo = targets[platformKey];
const cacheDir = join(root, '..', '.cache');
const vendorDir = join(root, '..', 'vendor', 'clangd');
const extractedDir = join(vendorDir, `clangd_${version}`);
const binaryName = process.platform === 'win32' ? 'clangd.exe' : 'clangd';
const binaryPath = join(extractedDir, 'bin', binaryName);

if (!existsSync(binaryPath)) {
  let sourceDir = join(cacheDir, `clangd_${version}`);
  if (!existsSync(join(sourceDir, 'bin', binaryName))) {
    if (!targetInfo) {
      throw new Error(
        `No prebuilt clangd ${version} archive is configured for ${platformKey}. Install clangd and set mrcode.cpp.clangdPath.`
      );
    }
    const url = `https://github.com/clangd/clangd/releases/download/${version}/${targetInfo.asset}`;
    const zipPath = join(cacheDir, `clangd-${platformKey}-${version}.zip`);
    mkdirSync(cacheDir, { recursive: true });
    if (!existsSync(zipPath)) {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Failed to download clangd: ${response.status}`);
      const buffer = Buffer.from(await response.arrayBuffer());
      const hash = createHash('sha256').update(buffer).digest('hex');
      if (hash !== targetInfo.sha256) {
        throw new Error(`clangd archive checksum mismatch: ${hash}`);
      }
      writeFileSync(zipPath, buffer);
    }
    const extractDir = join(cacheDir, 'extract');
    rmSync(extractDir, { recursive: true, force: true });
    mkdirSync(extractDir, { recursive: true });
    try {
      execFileSync('unzip', ['-q', '-o', zipPath, '-d', extractDir], { stdio: 'inherit' });
    } catch {
      execFileSync('python3', ['-m', 'zipfile', '-e', zipPath, extractDir], { stdio: 'inherit' });
    }
    sourceDir = join(extractDir, `clangd_${version}`);
    if (!existsSync(join(sourceDir, 'bin', binaryName))) {
      throw new Error('clangd binary was not found in the downloaded archive');
    }
  }
  mkdirSync(vendorDir, { recursive: true });
  rmSync(extractedDir, { recursive: true, force: true });
  execFileSync('cp', ['-R', sourceDir, extractedDir], { stdio: 'inherit' });
}
if (process.platform !== 'win32' && existsSync(binaryPath)) {
  try {
    const args = process.platform === 'darwin' ? ['-x', binaryPath] : ['--strip-all', binaryPath];
    execFileSync('strip', args, { stdio: 'inherit' });
  } catch (error) {
    console.warn(`clangd was not stripped: ${error instanceof Error ? error.message : String(error)}`);
  }
}
console.log(`clangd ${version} is vendored at ${extractedDir}`);
