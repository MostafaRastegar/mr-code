import type { AgentPermission } from '../../stores/agent';
import { languageFromPath } from '../languages';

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

function patchStats(patch: string): { additions: number; deletions: number } {
  let additions = 0;
  let deletions = 0;
  let inHunk = false;
  for (const line of patch.split(/\r?\n/)) {
    if (line.startsWith('@@')) {
      inHunk = true;
      continue;
    }
    if (!inHunk) continue;
    if (line.startsWith('+')) additions += 1;
    else if (line.startsWith('-')) deletions += 1;
  }
  return { additions, deletions };
}

function fileFromPatch(patch: string): string | null {
  const plus = patch.match(/^\+\+\+ (?:b\/)?(.+)$/m)?.[1]?.trim();
  if (plus && plus !== '/dev/null') return normalizeResourcePath(plus);
  const index = patch.match(/^Index:\s+(.+)$/m)?.[1]?.trim();
  if (index) return normalizeResourcePath(index);
  const minus = patch.match(/^--- (?:a\/)?(.+)$/m)?.[1]?.trim();
  if (minus && minus !== '/dev/null') return normalizeResourcePath(minus);
  return null;
}

export function getFilesFromMetadata(
  metadataValue: unknown,
  fallbackPaths: string[] = []
): PermissionFileDiff[] {
  const metadata = asRecord(metadataValue) ?? {};
  const resources = fallbackPaths.map(normalizeResourcePath).filter(Boolean);
  const filepath =
    typeof metadata.filepath === 'string'
      ? metadata.filepath
          .split(/,\s*/)
          .map((item) => normalizeResourcePath(item))
          .filter(Boolean)
      : [];
  const fileHints = Array.from(new Set([...filepath, ...resources]));

  if (Array.isArray(metadata.files)) {
    const files = metadata.files
      .map((entry, index): PermissionFileDiff | null => {
        const record = asRecord(entry);
        if (!record || typeof record.patch !== 'string') return null;
        const stats = patchStats(record.patch);
        const file =
          (typeof record.file === 'string' && normalizeResourcePath(record.file)) ||
          filepath[index] ||
          fileHints[index] ||
          fileFromPatch(record.patch) ||
          `Change ${index + 1}`;
        return {
          file,
          patch: record.patch,
          status:
            typeof record.status === 'string' ? record.status : statusFromPatch(record.patch),
          additions: typeof record.additions === 'number' ? record.additions : stats.additions,
          deletions: typeof record.deletions === 'number' ? record.deletions : stats.deletions,
        };
      })
      .filter((item): item is PermissionFileDiff => item !== null);
    if (files.length > 0) return files;
  }

  const diff = typeof metadata.diff === 'string' ? metadata.diff : '';
  if (!diff) return [];
  return splitPatchBundles(diff).map((patch, index) => {
    const stats = patchStats(patch);
    return {
      file:
        filepath[index] ??
        fileHints[index] ??
        fileFromPatch(patch) ??
        `Change ${index + 1}`,
      patch,
      status: statusFromPatch(patch),
      additions: stats.additions,
      deletions: stats.deletions,
    };
  });
}

export function getPermissionFiles(permission: AgentPermission): PermissionFileDiff[] {
  return getFilesFromMetadata(permission.metadata, permission.resources ?? []);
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

export function languageForPath(path: string): string {
  return languageFromPath(path);
}
