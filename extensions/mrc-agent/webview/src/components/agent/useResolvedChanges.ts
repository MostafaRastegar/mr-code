import { useEffect, useState } from 'react';
import { RESOLVED_CHANGES_STORAGE_KEY } from './viewHelpers';

export function useResolvedChanges(activeSessionId: string | null) {
  const [resolvedChangeKeys, setResolvedChangeKeys] = useState<Record<string, string[]>>(() => {
    if (typeof window === 'undefined') return {};
    try {
      const raw = window.localStorage.getItem(RESOLVED_CHANGES_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      const result: Record<string, string[]> = {};
      for (const [sessionId, keys] of Object.entries(parsed as Record<string, unknown>)) {
        if (!Array.isArray(keys)) continue;
        const clean = keys.filter((key): key is string => typeof key === 'string' && key.length > 0);
        if (clean.length > 0) result[sessionId] = Array.from(new Set(clean));
      }
      return result;
    } catch {
      return {};
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        RESOLVED_CHANGES_STORAGE_KEY,
        JSON.stringify(resolvedChangeKeys)
      );
    } catch {
      return;
    }
  }, [resolvedChangeKeys]);

  function markChangeKeysResolved(keys: string[]) {
    if (!activeSessionId || keys.length === 0) return;
    setResolvedChangeKeys((current) => {
      const existing = current[activeSessionId] ?? [];
      const next = Array.from(new Set([...existing, ...keys]));
      return { ...current, [activeSessionId]: next };
    });
  }

  return { resolvedChangeKeys, markChangeKeysResolved };
}
