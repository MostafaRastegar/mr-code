import type { AgentPermission } from '../../stores/agent';

export interface PermissionFileDiff {
  file: string;
  patch: string;
  status?: string;
  additions?: number;
  deletions?: number;
}

export interface PatchSides {
  original: string;
  modified: string;
}

export function permissionSessionId(permission: AgentPermission): string {
  return permission.sessionID ?? permission.sessionId ?? permission.session_id ?? '';
}

export function normalizeResourcePath(resource: string): string {
  const value = resource.trim();
  if (!value.startsWith('file://')) return value;
  try {
    const url = new URL(value);
    let path = decodeURIComponent(url.pathname);
    if (/^\/[A-Za-z]:\//.test(path)) {
      path = path.slice(1);
    }
    return path;
  } catch {
    return value.replace(/^file:\/\//, '');
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function statusFromPatch(patch: string): string {
  if (/^(?:new file mode|--- \/dev\/null)/m.test(patch)) return 'added';
  if (/^(?:deleted file mode|\+\+\+ \/dev\/null)/m.test(patch)) return 'deleted';
  return 'modified';
}

function splitPatchBundles(diff: string): string[] {
  const parts = diff.split(/(?=^(?:diff --git |Index: ))/m).filter((part) => part.trim());
  return parts.length > 0 ? parts : [diff];
}

export function getPermissionFiles(permission: AgentPermission): PermissionFileDiff[] {
  const metadata = asRecord(permission.metadata) ?? {};
  const resources = (permission.resources ?? []).map(normalizeResourcePath);
  const filepath =
    typeof metadata.filepath === 'string'
      ? metadata.filepath
          .split(/,\s*/)
          .map((item) => normalizeResourcePath(item))
          .filter(Boolean)
      : [];
  const fileHints = [filepath[0], resources[0]].filter((item): item is string => Boolean(item));

  if (Array.isArray(metadata.files)) {
    const files = metadata.files
      .map((entry, index): PermissionFileDiff | null => {
        const record = asRecord(entry);
        if (!record || typeof record.patch !== 'string') return null;
        const file =
          (typeof record.file === 'string' && normalizeResourcePath(record.file)) ||
          filepath[index] ||
          fileHints[index] ||
          `Change ${index + 1}`;
        return {
          file,
          patch: record.patch,
          status:
            typeof record.status === 'string' ? record.status : statusFromPatch(record.patch),
          additions: typeof record.additions === 'number' ? record.additions : undefined,
          deletions: typeof record.deletions === 'number' ? record.deletions : undefined,
        };
      })
      .filter((item): item is PermissionFileDiff => item !== null);
    if (files.length > 0) return files;
  }

  const diff = typeof metadata.diff === 'string' ? metadata.diff : '';
  if (!diff) return [];
  return splitPatchBundles(diff).map((patch, index) => ({
    file: filepath[index] ?? fileHints[index] ?? `Change ${index + 1}`,
    patch,
    status: statusFromPatch(patch),
  }));
}

export function getPermissionTargetPaths(permission: AgentPermission): string[] {
  const metadata = asRecord(permission.metadata) ?? {};
  const paths = new Set<string>();
  for (const file of getPermissionFiles(permission)) {
    if (file.file && !/^Change \d+$/.test(file.file)) paths.add(file.file);
  }
  if (typeof metadata.filepath === 'string') {
    for (const item of metadata.filepath.split(/,\s*/)) {
      const path = normalizeResourcePath(item);
      if (path) paths.add(path);
    }
  }
  for (const resource of permission.resources ?? []) {
    const path = normalizeResourcePath(resource);
    if (path) paths.add(path);
  }
  return Array.from(paths);
}

export function parsePatchToSides(patch: string): PatchSides {
  const original: string[] = [];
  const modified: string[] = [];
  let inHunk = false;

  for (const line of patch.split(/\r?\n/)) {
    if (line.startsWith('@@')) {
      inHunk = true;
      continue;
    }
    if (!inHunk || line.startsWith('\\')) continue;
    if (line.length === 0) continue;
    const prefix = line[0];
    if (prefix === ' ') {
      original.push(line.slice(1));
      modified.push(line.slice(1));
    } else if (prefix === '-') {
      original.push(line.slice(1));
    } else if (prefix === '+') {
      modified.push(line.slice(1));
    }
  }

  return {
    original: original.join('\n'),
    modified: modified.join('\n'),
  };
}

const LANGUAGE_BY_EXTENSION: Record<string, string> = {
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  json: 'json',
  css: 'css',
  scss: 'scss',
  less: 'less',
  html: 'html',
  htm: 'html',
  md: 'markdown',
  rs: 'rust',
  py: 'python',
  go: 'go',
  java: 'java',
  c: 'c',
  h: 'cpp',
  cpp: 'cpp',
  cc: 'cpp',
  cs: 'csharp',
  rb: 'ruby',
  php: 'php',
  swift: 'swift',
  kt: 'kotlin',
  scala: 'scala',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'ini',
  xml: 'xml',
  sql: 'sql',
};

export function languageForPath(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? '';
  const dot = name.lastIndexOf('.');
  if (dot === -1) return 'plaintext';
  return LANGUAGE_BY_EXTENSION[name.slice(dot + 1).toLowerCase()] ?? 'plaintext';
}
