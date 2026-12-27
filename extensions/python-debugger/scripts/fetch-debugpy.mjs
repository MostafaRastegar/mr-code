import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const version = '1.8.23';
const url =
  'https://files.pythonhosted.org/packages/04/90/727107de3bd0293183e511ef2dd89b2997b115593dfb8b0f58307f2ef11c/debugpy-1.8.23-py2.py3-none-any.whl';
const expectedSha256 = '3de923cdca73124a59f380cef34fbfd7c04d1b9640128247551959f85a9c9813';
const cacheDir = join(root, '..', '.cache');
const wheelPath = join(cacheDir, `debugpy-${version}-py2.py3-none-any.whl`);
const vendorDir = join(root, '..', 'vendor');
const target = join(vendorDir, 'debugpy');

if (!existsSync(join(target, '__init__.py'))) {
  mkdirSync(cacheDir, { recursive: true });
  if (!existsSync(wheelPath)) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Failed to download debugpy: ${response.status}`);
    const buffer = Buffer.from(await response.arrayBuffer());
    const hash = createHash('sha256').update(buffer).digest('hex');
    if (hash !== expectedSha256) {
      throw new Error(`debugpy wheel checksum mismatch: ${hash}`);
    }
    writeFileSync(wheelPath, buffer);
  }
  const extractDir = join(cacheDir, 'extract');
  rmSync(extractDir, { recursive: true, force: true });
  mkdirSync(extractDir, { recursive: true });
  let unzipCommand = 'unzip';
  let unzipArgs = ['-q', '-o', wheelPath, '-d', extractDir];
  try {
    execFileSync(unzipCommand, unzipArgs, { stdio: 'inherit' });
  } catch {
    execFileSync('python3', ['-m', 'zipfile', '-e', wheelPath, extractDir], { stdio: 'inherit' });
  }
  const source = join(extractDir, 'debugpy');
  if (!existsSync(join(source, '__init__.py'))) {
    throw new Error('debugpy package was not found in the downloaded wheel');
  }
  mkdirSync(vendorDir, { recursive: true });
  execFileSync('cp', ['-R', source, target], { stdio: 'inherit' });
  const removeCaches = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const child = join(directory, entry.name);
      if (entry.name === '__pycache__') rmSync(child, { recursive: true, force: true });
      else removeCaches(child);
    }
  };
  removeCaches(target);
  const licenseFiles = ['LICENSE', 'ThirdPartyNotices.txt'];
  for (const name of licenseFiles) {
    const candidate = join(extractDir, name);
    if (existsSync(candidate)) {
      execFileSync('cp', [candidate, join(target, name)], { stdio: 'inherit' });
    }
  }
}
console.log(`debugpy ${version} is vendored at ${target}`);
