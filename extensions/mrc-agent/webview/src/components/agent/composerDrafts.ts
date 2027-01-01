import type { OpenCodeSkill } from '../../lib/agent/api';
import type { ComposerAttachment } from './helpers';

export const COMPOSER_DRAFTS_STORAGE_PREFIX = 'forge-agent-composer-drafts';

export interface ComposerDraft {
  text: string;
  shellMode: boolean;
  attachFiles: ComposerAttachment[];
  attachAgents: string[];
  attachSkills: OpenCodeSkill[];
}

function normalizedRoot(rootPath: string | null): string {
  return (rootPath ?? '').replace(/\\/g, '/').replace(/\/+$/, '') || 'global';
}

export function composerDraftsStorageKey(rootPath: string | null): string {
  return `${COMPOSER_DRAFTS_STORAGE_PREFIX}:${normalizedRoot(rootPath)}`;
}

function normalizeDraft(value: unknown): ComposerDraft | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const text = typeof record.text === 'string' ? record.text : '';
  const shellMode = record.shellMode === true;
  const attachFiles = Array.isArray(record.attachFiles)
    ? record.attachFiles
        .map((item) => {
          if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
          const file = item as Record<string, unknown>;
          if (typeof file.uri !== 'string' || !file.uri) return null;
          return {
            uri: file.uri,
            name: typeof file.name === 'string' ? file.name : file.uri,
            ...(file.directory === true ? { directory: true } : {}),
          };
        })
        .filter((item): item is ComposerAttachment => Boolean(item))
    : [];
  const attachAgents = Array.isArray(record.attachAgents)
    ? record.attachAgents.filter((item): item is string => typeof item === 'string' && !!item)
    : [];
  const attachSkills = Array.isArray(record.attachSkills)
    ? record.attachSkills
        .map((item) => {
          if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
          const skill = item as Record<string, unknown>;
          if (typeof skill.name !== 'string' || !skill.name) return null;
          const normalized: OpenCodeSkill = {
            name: skill.name,
            ...(typeof skill.id === 'string' ? { id: skill.id } : {}),
            ...(typeof skill.description === 'string' ? { description: skill.description } : {}),
            ...(typeof skill.path === 'string' ? { path: skill.path } : {}),
          };
          return normalized;
        })
        .filter((item): item is OpenCodeSkill => Boolean(item))
    : [];
  const draft: ComposerDraft = { text, shellMode, attachFiles, attachAgents, attachSkills };
  return isComposerDraftEmpty(draft) ? null : draft;
}

export function isComposerDraftEmpty(draft: ComposerDraft): boolean {
  return (
    draft.text.length === 0 &&
    !draft.shellMode &&
    draft.attachFiles.length === 0 &&
    draft.attachAgents.length === 0 &&
    draft.attachSkills.length === 0
  );
}

function readDraftMap(rootPath: string | null): Record<string, unknown> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(composerDraftsStorageKey(rootPath));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function writeDraftMap(rootPath: string | null, drafts: Record<string, unknown>): void {
  if (typeof localStorage === 'undefined') return;
  const key = composerDraftsStorageKey(rootPath);
  try {
    if (Object.keys(drafts).length === 0) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(drafts));
    }
  } catch {
    // Storage unavailable.
  }
}

export function readComposerDraft(
  rootPath: string | null,
  sessionKey: string
): ComposerDraft | null {
  const drafts = readDraftMap(rootPath);
  return normalizeDraft(drafts[sessionKey]);
}

export function writeComposerDraft(
  rootPath: string | null,
  sessionKey: string,
  draft: ComposerDraft
): void {
  const drafts = readDraftMap(rootPath);
  const normalized = normalizeDraft(draft);
  if (normalized) {
    drafts[sessionKey] = normalized;
  } else {
    delete drafts[sessionKey];
  }
  writeDraftMap(rootPath, drafts);
}

export function removeComposerDraft(rootPath: string | null, sessionKey: string): void {
  const drafts = readDraftMap(rootPath);
  if (!(sessionKey in drafts)) return;
  delete drafts[sessionKey];
  writeDraftMap(rootPath, drafts);
}
