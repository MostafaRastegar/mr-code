import { useState } from 'react';
import type { AgentPermission } from '../../stores/agent';
import { respondPermission } from '../../lib/agent/controller';
import { permissionSessionId } from '../../lib/agent/permissions';
import type { ChangeItem } from './projections';

export function useChangeActions(options: {
  activeSessionId: string | null;
  changeItems: ChangeItem[];
  sessionPermissions: AgentPermission[];
  markChangeKeysResolved: (keys: string[]) => void;
}) {
  const { activeSessionId, changeItems, sessionPermissions, markChangeKeysResolved } = options;
  const [resolvingChangeIds, setResolvingChangeIds] = useState<string[]>([]);
  const [bulkResolving, setBulkResolving] = useState(false);

  function markPermissionChangesResolved(permissionId: string) {
    const keys = changeItems
      .filter(
        (item) =>
          item.permissionId === permissionId || item.sourceKeys.includes(`perm:${permissionId}`)
      )
      .flatMap((item) => item.sourceKeys);
    markChangeKeysResolved(keys);
  }

  async function handleAcceptChange(item: ChangeItem) {
    if (resolvingChangeIds.includes(item.id)) return;
    setResolvingChangeIds((current) => [...current, item.id]);
    try {
      if (item.permissionId && item.sessionId) {
        const ok = await respondPermission(item.sessionId, item.permissionId, 'once');
        if (!ok) return;
      }
      markChangeKeysResolved(item.sourceKeys);
    } finally {
      setResolvingChangeIds((current) => current.filter((id) => id !== item.id));
    }
  }

  async function handleRejectChange(item: ChangeItem) {
    if (!item.permissionId || !item.sessionId || resolvingChangeIds.includes(item.id)) return;
    setResolvingChangeIds((current) => [...current, item.id]);
    try {
      const ok = await respondPermission(item.sessionId, item.permissionId, 'reject');
      if (ok) markChangeKeysResolved(item.sourceKeys);
    } finally {
      setResolvingChangeIds((current) => current.filter((id) => id !== item.id));
    }
  }

  async function handleAcceptAllChanges() {
    if (bulkResolving) return;
    const items = changeItems;
    if (items.length === 0 && sessionPermissions.length === 0) return;
    setBulkResolving(true);
    try {
      const succeeded = new Set<string>();
      for (const permission of sessionPermissions) {
        const sessionId = permissionSessionId(permission) || activeSessionId;
        if (!sessionId) continue;
        if (await respondPermission(sessionId, permission.id, 'once')) {
          succeeded.add(permission.id);
        }
      }
      const keys: string[] = [];
      for (const item of items) {
        if (item.permissionId && !succeeded.has(item.permissionId)) continue;
        keys.push(...item.sourceKeys);
      }
      markChangeKeysResolved(keys);
    } finally {
      setBulkResolving(false);
    }
  }

  async function handleRejectAllChanges() {
    if (bulkResolving) return;
    const items = changeItems;
    if (sessionPermissions.length === 0) return;
    setBulkResolving(true);
    try {
      const succeeded = new Set<string>();
      for (const permission of sessionPermissions) {
        const sessionId = permissionSessionId(permission) || activeSessionId;
        if (!sessionId) continue;
        if (await respondPermission(sessionId, permission.id, 'reject')) {
          succeeded.add(permission.id);
        }
      }
      const keys = items
        .filter((item) => item.permissionId && succeeded.has(item.permissionId))
        .flatMap((item) => item.sourceKeys);
      markChangeKeysResolved(keys);
    } finally {
      setBulkResolving(false);
    }
  }

  return {
    resolvingChangeIds,
    bulkResolving,
    markPermissionChangesResolved,
    handleAcceptChange,
    handleRejectChange,
    handleAcceptAllChanges,
    handleRejectAllChanges,
  };
}
