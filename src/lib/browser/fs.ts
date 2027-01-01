import { imageMimeForPath } from '../languages';

export const BROWSER_PREFIX = '/browser/';
export const OPFS_ROOT_ID = 'BrowserWorkspace';
export const OPFS_ROOT_PATH = `${BROWSER_PREFIX}${OPFS_ROOT_ID}`;

const DB_NAME = 'mrcode-browser-db';
const DB_VERSION = 1;
const ROOT_STORE = 'roots';
const ROOTS_META_KEY = 'mrcode-browser-roots-v1';

type AnyHandle = any;

interface StoredRoot {
  id: string;
  name: string;
  kind: 'dir' | 'file';
  handle: AnyHandle;
}

export interface BrowserRoot {
  id: string;
  name: string;
  kind: 'dir' | 'file';
  handle: AnyHandle;
  opfs?: boolean;
}

const roots = new Map<string, BrowserRoot>();
let rootsReady: Promise<void> | null = null;
let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(ROOT_STORE)) {
        db.createObjectStore(ROOT_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
  return dbPromise;
}

async function idbGetAllRoots(): Promise<StoredRoot[]> {
  const db = await openDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(ROOT_STORE, 'readonly');
      const req = tx.objectStore(ROOT_STORE).getAll();
      req.onsuccess = () => resolve((req.result as StoredRoot[]) || []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function idbPutRoot(record: StoredRoot): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(ROOT_STORE, 'readwrite');
      tx.objectStore(ROOT_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbDeleteRoot(id: string): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(ROOT_STORE, 'readwrite');
      tx.objectStore(ROOT_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function sanitizeId(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return cleaned || 'workspace';
}

function randomSuffix(): string {
  return Math.random().toString(36).slice(2, 8);
}

async function queryPermission(handle: AnyHandle, request = false): Promise<boolean> {
  if (!handle) return false;
  if (typeof handle.queryPermission !== 'function') return true;
  try {
    const opts = { mode: 'readwrite' };
    let state = await handle.queryPermission(opts);
    if (state === 'granted') return true;
    if (!request) return false;
    if (typeof handle.requestPermission !== 'function') return false;
    state = await handle.requestPermission(opts);
    return state === 'granted';
  } catch {
    return false;
  }
}

async function getOpfsRootHandle(): Promise<AnyHandle | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) return null;
    const storageRoot = await navigator.storage.getDirectory();
    return await storageRoot.getDirectoryHandle(OPFS_ROOT_ID, { create: true });
  } catch {
    return null;
  }
}

async function ensureRoots(): Promise<void> {
  if (rootsReady) return rootsReady;
  rootsReady = (async () => {
    const stored = await idbGetAllRoots();
    for (const record of stored) {
      roots.set(record.id, {
        id: record.id,
        name: record.name,
        kind: record.kind,
        handle: record.handle,
      });
    }
    const opfs = await getOpfsRootHandle();
    if (opfs) {
      roots.set(OPFS_ROOT_ID, {
        id: OPFS_ROOT_ID,
        name: OPFS_ROOT_ID,
        kind: 'dir',
        handle: opfs,
        opfs: true,
      });
      await idbPutRoot({
        id: OPFS_ROOT_ID,
        name: OPFS_ROOT_ID,
        kind: 'dir',
        handle: opfs,
      });
    }
    loadRootMeta();
  })();
  return rootsReady;
}

interface RootMeta {
  displayName?: string;
  path?: string;
}

function loadRootMeta(): Record<string, RootMeta> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(ROOTS_META_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveRootMetaFor(root: BrowserRoot, displayName: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const meta = loadRootMeta();
    meta[root.id] = { displayName };
    localStorage.setItem(ROOTS_META_KEY, JSON.stringify(meta));
  } catch {
  }
}

function rootDisplayName(root: BrowserRoot): string {
  const meta = loadRootMeta()[root.id];
  return meta?.displayName || root.name;
}

export function rootPathFor(rootId: string): string {
  return `${BROWSER_PREFIX}${rootId}`;
}

function parsePath(path: string): { rootId: string; rel: string[] } {
  if (!path || typeof path !== 'string') throw new Error('Invalid path');
  let normalized = path.replace(/\\/g, '/');
  if (!normalized.startsWith(BROWSER_PREFIX)) {
    if (normalized.startsWith('/browser')) normalized = normalized.replace(/^\/browser\/?/, BROWSER_PREFIX);
    else throw new Error(`Path is not in a browser workspace: ${path}`);
  }
  const rest = normalized.slice(BROWSER_PREFIX.length);
  const parts = rest.split('/').filter((part) => part.length > 0 && part !== '.');
  if (parts.length === 0) throw new Error('Invalid path');
  return { rootId: parts[0], rel: parts.slice(1) };
}

function joinPath(parent: string, name: string): string {
  return parent.endsWith('/') ? `${parent}${name}` : `${parent}/${name}`;
}

async function getRoot(rootId: string): Promise<BrowserRoot> {
  await ensureRoots();
  const root = roots.get(rootId);
  if (!root) throw new Error(`Workspace not available: ${rootId}`);
  if (root.kind === 'dir') {
    const ok = await queryPermission(root.handle, false);
    if (!ok && !root.opfs) throw new Error(`Permission denied for workspace: ${root.name}`);
  }
  return root;
}

async function getDirHandleForPath(path: string, create = false): Promise<AnyHandle> {
  const { rootId, rel } = parsePath(path);
  const root = await getRoot(rootId);
  if (root.kind !== 'dir') throw new Error(`Not a directory: ${path}`);
  let dir = root.handle;
  for (const segment of rel) {
    dir = await dir.getDirectoryHandle(segment, { create });
  }
  return dir;
}

async function getFileHandleForPath(path: string, create = false): Promise<AnyHandle> {
  const { rootId, rel } = parsePath(path);
  const root = await getRoot(rootId);
  if (root.kind === 'file') {
    return root.handle;
  }
  if (rel.length === 0) throw new Error(`Path is a directory: ${path}`);
  const parentSegments = rel.slice(0, -1);
  let dir = root.handle;
  for (const segment of parentSegments) {
    dir = await dir.getDirectoryHandle(segment, { create });
  }
  return dir.getFileHandle(rel[rel.length - 1], { create });
}

async function readFileHandleText(handle: AnyHandle): Promise<string> {
  const file = await handle.getFile();
  return file.text();
}

async function writeFileHandleText(handle: AnyHandle, content: string): Promise<void> {
  const writable = await handle.createWritable();
  await writable.write(content);
  await writable.close();
}

export async function browserReadFile(path: string): Promise<string> {
  if (!path.startsWith(BROWSER_PREFIX)) throw new Error(`Invalid browser path: ${path}`);
  const handle = await getFileHandleForPath(path, false);
  return readFileHandleText(handle);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

export async function browserReadFileDataUrl(path: string): Promise<string> {
  if (!path.startsWith(BROWSER_PREFIX)) throw new Error(`Invalid browser path: ${path}`);
  const handle = await getFileHandleForPath(path, false);
  const file = await handle.getFile();
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = imageMimeForPath(path) || file.type || 'application/octet-stream';
  return `data:${mime};base64,${bytesToBase64(bytes)}`;
}

export async function browserWriteFile(path: string, content: string): Promise<void> {
  if (!path.startsWith(BROWSER_PREFIX)) throw new Error(`Invalid browser path: ${path}`);
  const handle = await getFileHandleForPath(path, true);
  await writeFileHandleText(handle, content);
}

export async function browserCreateFile(path: string): Promise<void> {
  if (!path.startsWith(BROWSER_PREFIX)) throw new Error(`Invalid browser path: ${path}`);
  const { rootId, rel } = parsePath(path);
  const root = await getRoot(rootId);
  if (root.kind === 'file') throw new Error('File already exists');
  if (rel.length === 0) throw new Error('Invalid file path');
  const parentSegments = rel.slice(0, -1);
  let dir = root.handle;
  for (const segment of parentSegments) {
    dir = await dir.getDirectoryHandle(segment, { create: true });
  }
  const name = rel[rel.length - 1];
  const existing = await dir
    .getFileHandle(name, { create: false })
    .then(() => true)
    .catch(() => false);
  if (existing) throw new Error(`File already exists: ${path}`);
  const existingDir = await dir
    .getDirectoryHandle(name, { create: false })
    .then(() => true)
    .catch(() => false);
  if (existingDir) throw new Error(`Folder already exists: ${path}`);
  const handle = await dir.getFileHandle(name, { create: true });
  await writeFileHandleText(handle, '');
}

export async function browserCreateFolder(path: string): Promise<void> {
  if (!path.startsWith(BROWSER_PREFIX)) throw new Error(`Invalid browser path: ${path}`);
  const { rootId, rel } = parsePath(path);
  const root = await getRoot(rootId);
  if (root.kind !== 'dir') throw new Error('Not a directory workspace');
  let dir = root.handle;
  for (const segment of rel) {
    dir = await dir.getDirectoryHandle(segment, { create: true });
  }
}

export async function browserDeletePath(path: string, recursive: boolean): Promise<void> {
  if (!path.startsWith(BROWSER_PREFIX)) throw new Error(`Invalid browser path: ${path}`);
  const { rootId, rel } = parsePath(path);
  const root = await getRoot(rootId);
  if (root.kind === 'file') {
    roots.delete(rootId);
    await idbDeleteRoot(rootId);
    return;
  }
  if (rel.length === 0) throw new Error('Cannot delete workspace root');
  const parent = await getDirHandleForPath(BROWSER_PREFIX + rootId + '/' + rel.slice(0, -1).join('/'), false);
  const name = rel[rel.length - 1];
  try {
    await parent.removeEntry(name, { recursive });
  } catch (error: any) {
    if (error?.name === 'InvalidModificationError') {
      await parent.removeEntry(name, { recursive: true });
      return;
    }
    throw error;
  }
}

async function copyHandleToName(sourceHandle: AnyHandle, destDir: AnyHandle, destName: string): Promise<void> {
  if (sourceHandle.kind === 'file') {
    const file = await sourceHandle.getFile();
    const destFile = await destDir.getFileHandle(destName, { create: true });
    const writable = await destFile.createWritable();
    await writable.write(await file.arrayBuffer());
    await writable.close();
    return;
  }
  const destSubdir = await destDir.getDirectoryHandle(destName, { create: true });
  for await (const [name, child] of sourceHandle.entries()) {
    await copyHandleToName(child, destSubdir, name);
  }
}

export async function browserCopyPath(source: string, destinationDirectory: string): Promise<string> {
  const { rootId, rel } = parsePath(source);
  const root = await getRoot(rootId);
  if (root.kind !== 'dir' || rel.length === 0) throw new Error('Cannot copy workspace root');
  const sourceDir = await getDirHandleForPath(
    BROWSER_PREFIX + rootId + '/' + rel.slice(0, -1).join('/'),
    false
  );
  const sourceName = rel[rel.length - 1];
  const sourceHandle = await sourceDir.getFileHandle(sourceName, { create: false }).catch(() =>
    sourceDir.getDirectoryHandle(sourceName, { create: false })
  );
  const destDir = await getDirHandleForPath(destinationDirectory, true);
  let destName = sourceName;
  let counter = 1;
  while (true) {
    const exists = await destDir
      .getFileHandle(destName, { create: false })
      .then(() => true)
      .catch(() => false);
    const dirExists = exists
      ? true
      : await destDir
          .getDirectoryHandle(destName, { create: false })
          .then(() => true)
          .catch(() => false);
    if (!dirExists) break;
    counter += 1;
    const dot = sourceName.lastIndexOf('.');
    destName =
      dot > 0
        ? `${sourceName.slice(0, dot)}-copy${counter > 1 ? `-${counter}` : ''}${sourceName.slice(dot)}`
        : `${sourceName}-copy${counter > 1 ? `-${counter}` : ''}`;
  }
  await copyHandleToName(sourceHandle, destDir, destName);
  return joinPath(destinationDirectory, destName);
}

export async function browserMovePath(
  source: string,
  destinationDirectory: string,
  overwrite = false
): Promise<string> {
  const sourceParsed = parsePath(source);
  if (sourceParsed.rel.length === 0) throw new Error('Cannot move workspace root');
  const sourceRoot = await getRoot(sourceParsed.rootId);
  if (sourceRoot.kind !== 'dir') throw new Error('Cannot move workspace root');
  const sourceDir = await getDirHandleForPath(
    BROWSER_PREFIX + sourceParsed.rootId + '/' + sourceParsed.rel.slice(0, -1).join('/'),
    false
  );
  const sourceName = sourceParsed.rel[sourceParsed.rel.length - 1];
  const sourceHandle = await sourceDir.getFileHandle(sourceName, { create: false }).catch(() =>
    sourceDir.getDirectoryHandle(sourceName, { create: false })
  );
  const destination = joinPath(destinationDirectory, sourceName);
  if (destination === source) return destination;
  if (
    sourceHandle.kind === 'directory' &&
    (destinationDirectory === source || destinationDirectory.startsWith(`${source}/`))
  ) {
    throw new Error('Cannot move a folder into itself');
  }
  const destDir = await getDirHandleForPath(destinationDirectory, true);
  const exists =
    (await destDir
      .getFileHandle(sourceName, { create: false })
      .then(() => true)
      .catch(() => false)) ||
    (await destDir
      .getDirectoryHandle(sourceName, { create: false })
      .then(() => true)
      .catch(() => false));
  if (exists) {
    if (!overwrite) throw new Error(`Destination already exists: ${destination}`);
    await destDir.removeEntry(sourceName, { recursive: true }).catch(() => {});
  }
  await copyHandleToName(sourceHandle, destDir, sourceName);
  await browserDeletePath(source, true);
  return destination;
}

export async function browserRenamePath(oldPath: string, newPath: string): Promise<void> {
  const oldParsed = parsePath(oldPath);
  const newParsed = parsePath(newPath);
  if (oldParsed.rel.length === 0) throw new Error('Cannot rename workspace root');
  if (newParsed.rel.length === 0) throw new Error('Invalid destination path');
  const oldRoot = await getRoot(oldParsed.rootId);
  if (oldRoot.kind !== 'dir') throw new Error('Cannot rename workspace root');
  const oldDir = await getDirHandleForPath(
    BROWSER_PREFIX + oldParsed.rootId + '/' + oldParsed.rel.slice(0, -1).join('/'),
    false
  );
  const oldName = oldParsed.rel[oldParsed.rel.length - 1];
  const sourceHandle = await oldDir.getFileHandle(oldName, { create: false }).catch(() =>
    oldDir.getDirectoryHandle(oldName, { create: false })
  );
  const newParent = await getDirHandleForPath(
    BROWSER_PREFIX + newParsed.rootId + '/' + newParsed.rel.slice(0, -1).join('/'),
    true
  );
  const newName = newParsed.rel[newParsed.rel.length - 1];
  const exists = await newParent
    .getFileHandle(newName, { create: false })
    .then(() => true)
    .catch(() => false);
  const dirExists = exists
    ? true
    : await newParent
        .getDirectoryHandle(newName, { create: false })
        .then(() => true)
        .catch(() => false);
  if (dirExists) throw new Error(`Destination already exists: ${newPath}`);
  await copyHandleToName(sourceHandle, newParent, newName);
  await browserDeletePath(oldPath, true);
}

export async function browserReadDirectory(path: string): Promise<
  Array<{ name: string; path: string; node_type: 'file' | 'directory' }>
> {
  const dir = await getDirHandleForPath(path, false);
  const nodes: Array<{ name: string; path: string; node_type: 'file' | 'directory' }> = [];
  for await (const [name, handle] of dir.entries()) {
    if (name === 'node_modules' || name === 'target') continue;
    nodes.push({
      name,
      path: joinPath(path, name),
      node_type: handle.kind === 'directory' ? 'directory' : 'file',
    });
  }
  nodes.sort((a, b) => {
    if (a.node_type !== b.node_type) return a.node_type === 'directory' ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });
  return nodes;
}

interface CollectedFile {
  path: string;
  name: string;
  relative: string;
}

async function collectFiles(
  dirHandle: AnyHandle,
  rootPath: string,
  relativeBase: string,
  out: CollectedFile[],
  limit = 5000,
  depth = 0
): Promise<void> {
  if (out.length >= limit || depth > 20) return;
  const entries: Array<[string, AnyHandle]> = [];
  for await (const entry of dirHandle.entries()) {
    entries.push(entry as [string, AnyHandle]);
  }
  entries.sort((a, b) => a[0].localeCompare(b[0]));
  for (const [name, handle] of entries) {
    if (out.length >= limit) return;
    if (name.startsWith('.') || name === 'node_modules' || name === 'target' || name === 'dist' || name === 'out') {
      continue;
    }
    const childRel = relativeBase ? `${relativeBase}/${name}` : name;
    const childPath = joinPath(rootPath, childRel);
    if (handle.kind === 'directory') {
      await collectFiles(handle, rootPath, childRel, out, limit, depth + 1);
    } else {
      out.push({ path: childPath, name, relative: childRel });
    }
  }
}

async function collectWorkspaceFiles(rootPath: string): Promise<CollectedFile[]> {
  let dir: AnyHandle;
  try {
    dir = await getDirHandleForPath(rootPath, false);
  } catch {
    const { rootId, rel } = parsePath(rootPath);
    const root = await getRoot(rootId);
    if (root.kind === 'file') {
      const name = rootDisplayName(root);
      return [{ path: rootPathFor(root.id) + '/' + name, name, relative: name }];
    }
    throw new Error('Workspace not accessible');
  }
  const files: CollectedFile[] = [];
  await collectFiles(dir, rootPath, '', files);
  return files;
}

export async function browserSearchFiles(
  query: string,
  rootPath: string,
  maxResults = 100
): Promise<Array<{ name: string; path: string; node_type: 'file' | 'directory' }>> {
  const files = await collectWorkspaceFiles(rootPath);
  const queryLower = query.toLowerCase();
  return files
    .filter((file) => file.relative.toLowerCase().includes(queryLower) || file.name.toLowerCase().includes(queryLower))
    .slice(0, maxResults)
    .map((file) => ({
      name: file.name,
      path: file.path,
      node_type: 'file' as const,
    }));
}

interface SearchOptions {
  query: string;
  caseSensitive?: boolean;
  useRegex?: boolean;
  wholeWord?: boolean;
  includePattern?: string | null;
  excludePattern?: string | null;
  maxResults?: number;
}

function matchesGlob(relativePath: string, pattern: string | null | undefined): boolean {
  if (!pattern) return true;
  const patterns = pattern
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (patterns.length === 0) return true;
  return patterns.some((item) => {
    const escaped = item
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*\*/g, '§§')
      .replace(/\*/g, '[^/]*')
      .replace(/§§/g, '.*')
      .replace(/\?/g, '.');
    try {
      const regex = new RegExp(`(^|/)${escaped}$`);
      const baseRegex = new RegExp(`^${escaped}$`);
      return regex.test(relativePath) || baseRegex.test(relativePath);
    } catch {
      return relativePath.includes(item);
    }
  });
}

function buildSearchRegex(options: SearchOptions): RegExp {
  const query = options.useRegex ? options.query : options.query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = options.wholeWord ? `\\b(?:${query})\\b` : query;
  return new RegExp(pattern, options.caseSensitive ? 'g' : 'gi');
}

export interface BrowserSearchResult {
  path: string;
  line: number;
  column: number;
  text: string;
  match: string;
}

export async function browserSearchInFiles(
  rootPath: string,
  options: SearchOptions
): Promise<BrowserSearchResult[]> {
  if (!options?.query) return [];
  const regex = buildSearchRegex(options);
  const files = await collectWorkspaceFiles(rootPath);
  const results: BrowserSearchResult[] = [];
  const maxResults = options.maxResults ?? 500;
  for (const file of files) {
    if (results.length >= maxResults) break;
    if (!matchesGlob(file.relative, options.includePattern)) continue;
    if (options.excludePattern && matchesGlob(file.relative, options.excludePattern)) continue;
    if (!file.path.startsWith(BROWSER_PREFIX)) continue;
    let content: string;
    try {
      content = await browserReadFile(file.path);
    } catch {
      continue;
    }
    if (content.includes('\u0000')) continue;
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length && results.length < maxResults; i += 1) {
      const line = lines[i];
      regex.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(line)) !== null && results.length < maxResults) {
        results.push({
          path: file.relative,
          line: i + 1,
          column: match.index + 1,
          text: line,
          match: match[0],
        });
        if (match[0].length === 0) break;
      }
    }
  }
  return results;
}

export async function browserReplaceInFiles(
  rootPath: string,
  searchQuery: string,
  replaceText: string,
  options: SearchOptions
): Promise<{ filesModified: number; matchesReplaced: number }> {
  const query = searchQuery || options?.query || '';
  if (!query) return { filesModified: 0, matchesReplaced: 0 };
  const regex = buildSearchRegex({ ...options, query });
  const files = await collectWorkspaceFiles(rootPath);
  let filesModified = 0;
  let matchesReplaced = 0;
  for (const file of files) {
    if (!matchesGlob(file.relative, options.includePattern)) continue;
    if (options.excludePattern && matchesGlob(file.relative, options.excludePattern)) continue;
    if (!file.path.startsWith(BROWSER_PREFIX)) continue;
    let content: string;
    try {
      content = await browserReadFile(file.path);
    } catch {
      continue;
    }
    if (content.includes('\u0000')) continue;
    regex.lastIndex = 0;
    let count = 0;
    const updated = content.replace(regex, (...args) => {
      count += 1;
      const replacement = replaceText;
      if (!options.useRegex) return replacement;
      let result = replacement;
      for (let i = 1; i < args.length - 2; i += 1) {
        result = result.replace(new RegExp(`\\$${i}`, 'g'), args[i] ?? '');
      }
      return result;
    });
    if (count > 0) {
      await browserWriteFile(file.path, updated);
      filesModified += 1;
      matchesReplaced += count;
    }
  }
  return { filesModified, matchesReplaced };
}

async function registerHandle(id: string, name: string, kind: 'dir' | 'file', handle: AnyHandle): Promise<BrowserRoot> {
  await ensureRoots();
  const root: BrowserRoot = { id, name, kind, handle, opfs: false };
  roots.set(id, root);
  saveRootMetaFor(root, name);
  await idbPutRoot({ id, name, kind, handle });
  return root;
}

function uniqueRootId(name: string, existingHandle: AnyHandle): string {
  const base = sanitizeId(name);
  const existing = roots.get(base);
  if (!existing) return base;
  if (existing.handle === existingHandle) return base;
  return `${base}-${randomSuffix()}`;
}

export async function browserPickDirectory(): Promise<string | null> {
  await ensureRoots();
  const picker = typeof window !== 'undefined' ? (window as any).showDirectoryPicker : undefined;
  if (typeof picker !== 'function') {
    const opfs = await getOpfsRootHandle();
    if (opfs) {
      return OPFS_ROOT_PATH;
    }
    throw new Error('Folder picker requires a Chromium-based browser');
  }
  try {
    const handle = await picker.call(window, { mode: 'readwrite' });
    if (!handle) return null;
    for (const existing of Array.from(roots.values())) {
      if (existing.kind !== 'dir' || existing.opfs) continue;
      try {
        if (typeof existing.handle?.isSameEntry === 'function' && (await existing.handle.isSameEntry(handle))) {
          existing.handle = handle;
          await idbPutRoot({ id: existing.id, name: existing.name, kind: existing.kind, handle });
          return rootPathFor(existing.id);
        }
      } catch {
      }
    }
    const id = uniqueRootId(handle.name || 'workspace', handle);
    const root = await registerHandle(id, handle.name || 'workspace', 'dir', handle);
    saveRootMetaFor(root, handle.name || 'workspace');
    return rootPathFor(root.id);
  } catch (error: any) {
    if (error?.name === 'AbortError') return null;
    throw error;
  }
}

export async function browserPickFile(): Promise<string | null> {
  await ensureRoots();
  const picker = typeof window !== 'undefined' ? (window as any).showOpenFilePicker : undefined;
  if (typeof picker !== 'function') {
    return importFileViaInput();
  }
  try {
    const handles = await picker.call(window, { multiple: false });
    const handle = Array.isArray(handles) ? handles[0] : handles;
    if (!handle) return null;
    const name = handle.name || 'file';
    const id = `file-${randomSuffix()}`;
    const root = await registerHandle(id, name, 'file', handle);
    saveRootMetaFor(root, name);
    return `${rootPathFor(root.id)}/${name}`;
  } catch (error: any) {
    if (error?.name === 'AbortError') return null;
    throw error;
  }
}

async function importFileViaInput(): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.style.display = 'none';
    input.onchange = async () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) {
        resolve(null);
        return;
      }
      try {
        const { rootId } = { rootId: OPFS_ROOT_ID };
        const safeName = file.name || 'imported-file';
        const targetPath = joinPath(joinPath(rootPathFor(rootId), 'imported'), safeName);
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (bytes.some((b) => b === 0) || /\.(png|jpe?g|gif|webp|bmp|ico|avif|apng|tiff?|pdf|zip|gz|tar|wasm)$/i.test(safeName)) {
          const handle = await getFileHandleForPath(targetPath, true);
          const writable = await handle.createWritable();
          await writable.write(bytes);
          await writable.close();
        } else {
          await browserWriteFile(targetPath, await file.text());
        }
        resolve(targetPath);
      } catch (error) {
        reject(error);
      }
    };
    input.oncancel = () => {
      input.remove();
      resolve(null);
    };
    document.body.appendChild(input);
    input.click();
  });
}

export async function browserSaveFileDialog(options?: { defaultPath?: string }): Promise<string | null> {
  await ensureRoots();
  const suggested = (options?.defaultPath || 'Untitled.txt').split(/[\\/]/).pop() || 'Untitled.txt';
  const picker = typeof window !== 'undefined' ? (window as any).showSaveFilePicker : undefined;
  if (typeof picker !== 'function') {
    const target = joinPath(rootPathFor(OPFS_ROOT_ID), suggested);
    await browserWriteFile(target, '');
    return target;
  }
  try {
    const handle = await picker.call(window, {
      suggestedName: suggested,
    });
    if (!handle) return null;
    const name = handle.name || suggested;
    const id = `file-${randomSuffix()}`;
    const root = await registerHandle(id, name, 'file', handle);
    saveRootMetaFor(root, name);
    return `${rootPathFor(root.id)}/${name}`;
  } catch (error: any) {
    if (error?.name === 'AbortError') return null;
    throw error;
  }
}

export async function browserEnsureRootAvailable(path: string, requestPermission = true): Promise<boolean> {
  await ensureRoots();
  try {
    const { rootId } = parsePath(path);
    const root = roots.get(rootId);
    if (!root) return false;
    if (root.opfs) return true;
    if (root.kind === 'file') return true;
    return await queryPermission(root.handle, requestPermission);
  } catch {
    return false;
  }
}

export async function browserRootExists(path: string): Promise<boolean> {
  await ensureRoots();
  try {
    const { rootId } = parsePath(path);
    return roots.has(rootId);
  } catch {
    return false;
  }
}

export async function browserListRoots(): Promise<Array<{ id: string; path: string; name: string; kind: 'dir' | 'file' }>> {
  await ensureRoots();
  const result: Array<{ id: string; path: string; name: string; kind: 'dir' | 'file' }> = [];
  for (const root of roots.values()) {
    if (root.kind === 'dir') {
      result.push({
        id: root.id,
        path: rootPathFor(root.id),
        name: rootDisplayName(root),
        kind: root.kind,
      });
    }
  }
  return result;
}

export async function browserFileExists(path: string): Promise<boolean> {
  try {
    const handle = await getFileHandleForPath(path, false);
    return !!handle;
  } catch {
    return false;
  }
}

export async function browserGetOpfsPath(): Promise<string> {
  await ensureRoots();
  return OPFS_ROOT_PATH;
}
