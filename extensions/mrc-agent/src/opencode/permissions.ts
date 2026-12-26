import type { AgentPermission } from './types';
import { asRecord, asString } from './util';

export function parsePermission(value: unknown): AgentPermission | null {
  const record = asRecord(value);
  if (!record || typeof record.id !== 'string') return null;
  const sessionId =
    asString(record.sessionID) ?? asString(record.sessionId) ?? asString(record.session_id) ?? '';
  if (!sessionId) return null;
  const resources = Array.isArray(record.resources)
    ? record.resources.filter((item): item is string => typeof item === 'string')
    : [];
  const save = Array.isArray(record.save)
    ? record.save.filter((item): item is string => typeof item === 'string')
    : null;
  return {
    id: record.id,
    sessionID: sessionId,
    action: asString(record.action) ?? 'permission',
    resources,
    message: asString(record.message) ?? null,
    metadata: asRecord(record.metadata),
    save,
  };
}
