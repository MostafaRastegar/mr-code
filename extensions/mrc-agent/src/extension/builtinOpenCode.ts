import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';

const MANIFEST_FILE = '.mrc-agent-builtins.json';

interface BuiltinManifest {
  version: 1;
  files: Record<string, string>;
}

export interface BuiltinInstallResult {
  configDir: string;
  written: string[];
  updated: string[];
  removed: string[];
  skipped: string[];
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function hashContent(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

function toPosix(value: string): string {
  return value.split(sep).join('/');
}

export function globalOpenCodeConfigDir(env: NodeJS.ProcessEnv = process.env): string {
  const configHome = env.XDG_CONFIG_HOME?.trim();
  if (configHome) return join(configHome, 'opencode');
  const home = env.HOME || homedir();
  return join(home, '.config', 'opencode');
}

async function readTextIfExists(path: string): Promise<string | null> {
  try {
    return await fs.readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

async function listRelativeFiles(dir: string, base = dir): Promise<string[]> {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listRelativeFiles(fullPath, base)));
    } else if (entry.isFile()) {
      files.push(toPosix(relative(base, fullPath)));
    }
  }
  return files.sort();
}

async function readManifest(path: string): Promise<BuiltinManifest> {
  const content = await readTextIfExists(path);
  if (!content) return { version: 1, files: {} };
  try {
    const parsed = JSON.parse(content) as Partial<BuiltinManifest>;
    const files =
      parsed.files && typeof parsed.files === 'object' && !Array.isArray(parsed.files)
        ? Object.fromEntries(
            Object.entries(parsed.files).filter(
              (entry): entry is [string, string] => typeof entry[1] === 'string'
            )
          )
        : {};
    return { version: 1, files };
  } catch {
    return { version: 1, files: {} };
  }
}

export async function installBuiltinOpenCodeAssets(
  sourceDir: string,
  configDir: string = globalOpenCodeConfigDir()
): Promise<BuiltinInstallResult> {
  const result: BuiltinInstallResult = {
    configDir,
    written: [],
    updated: [],
    removed: [],
    skipped: [],
  };
  const sourceFiles = await listRelativeFiles(sourceDir);
  if (sourceFiles.length === 0) return result;

  const manifestPath = join(configDir, MANIFEST_FILE);
  const manifest = await readManifest(manifestPath);
  const originalManifest = JSON.stringify(manifest);
  const sourceSet = new Set(sourceFiles);
  let manifestChanged = false;

  for (const relPath of sourceFiles) {
    const sourcePath = join(sourceDir, ...relPath.split('/'));
    const targetPath = join(configDir, ...relPath.split('/'));
    const sourceContent = await fs.readFile(sourcePath, 'utf8');
    const sourceHash = hashContent(sourceContent);
    const existing = await readTextIfExists(targetPath);
    if (existing === null) {
      await fs.mkdir(dirname(targetPath), { recursive: true });
      await fs.writeFile(targetPath, sourceContent, 'utf8');
      manifest.files[relPath] = sourceHash;
      result.written.push(relPath);
      manifestChanged = true;
      continue;
    }
    if (existing === sourceContent) {
      if (manifest.files[relPath] !== sourceHash) {
        manifest.files[relPath] = sourceHash;
        manifestChanged = true;
      }
      continue;
    }
    const existingHash = hashContent(existing);
    if (manifest.files[relPath] === existingHash) {
      await fs.mkdir(dirname(targetPath), { recursive: true });
      await fs.writeFile(targetPath, sourceContent, 'utf8');
      manifest.files[relPath] = sourceHash;
      result.updated.push(relPath);
      manifestChanged = true;
      continue;
    }
    if (relPath in manifest.files) {
      delete manifest.files[relPath];
      manifestChanged = true;
    }
    result.skipped.push(relPath);
  }

  for (const relPath of Object.keys(manifest.files)) {
    if (sourceSet.has(relPath)) continue;
    const targetPath = join(configDir, ...relPath.split('/'));
    const existing = await readTextIfExists(targetPath);
    if (existing !== null && hashContent(existing) === manifest.files[relPath]) {
      await fs.rm(targetPath, { force: true });
      result.removed.push(relPath);
    }
    delete manifest.files[relPath];
    manifestChanged = true;
  }

  if (manifestChanged || originalManifest !== JSON.stringify(manifest)) {
    try {
      await fs.mkdir(configDir, { recursive: true });
      await fs.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    } catch (error) {
      console.warn(`[mrc-agent] Failed to write builtin manifest: ${errorMessage(error)}`);
    }
  }

  return result;
}
