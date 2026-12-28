'use client';

import { useEffect, useMemo, useState } from 'react';
import { IconAlertTriangle, IconCheck, IconTool, IconX } from '@tabler/icons-react';
import { respondPermission } from '../../lib/agent/controller';
import { dismissPermission } from '../../lib/agent/controller/state';
import {
  getPermissionFiles,
  getPermissionTargetPaths,
  languageForPath,
  parsePatchToSides,
  permissionSessionId,
} from '../../lib/agent/permissions';
import { useStoreSelector, useStoreValue } from '../../lib/hooks';
import { editorStore, isDocumentDirty } from '../../stores/editor';
import {
  AgentPermission,
  PermissionDecision,
  PermissionResolutionDecision,
} from '../../stores/agent';
import DiffViewer from '../DiffViewer';
import { comparablePath, permissionHeading } from './helpers';

interface PermissionCardProps {
  permission: AgentPermission;
  activeSessionId: string | null;
  resolution?: PermissionResolutionDecision;
  onResolved?: () => void;
  onDismissResolution?: () => void;
}

function resolutionLabel(decision: PermissionResolutionDecision): string {
  if (decision === 'once') return 'Allowed once';
  if (decision === 'always') return 'Allowed always';
  if (decision === 'reject') return 'Rejected';
  return 'Resolved';
}

export function PermissionCard({
  permission,
  activeSessionId,
  resolution,
  onResolved,
  onDismissResolution,
}: PermissionCardProps) {
  const [busy, setBusy] = useState(false);
  const [pendingDecision, setPendingDecision] = useState<PermissionDecision | null>(null);
  const [cardError, setCardError] = useState<string | null>(null);
  const [activeFileIndex, setActiveFileIndex] = useState(0);
  const editorState = useStoreValue(editorStore);
  const sessionId = permissionSessionId(permission) || activeSessionId || '';
  const action = permission.action.toLowerCase();
  const isEdit = action === 'edit';
  const isShell = action === 'shell' || action === 'execute' || action === 'bash';
  const isRead = action === 'read';
  const files = useMemo(() => getPermissionFiles(permission), [permission]);
  const targetPaths = useMemo(
    () => (isEdit ? getPermissionTargetPaths(permission) : []),
    [isEdit, permission]
  );
  const dirtyConflicts = useMemo(() => {
    if (targetPaths.length === 0) return [];
    const dirtyPaths = new Set<string>();
    for (const [path, file] of editorState.openFiles.entries()) {
      if (isDocumentDirty(file.state)) {
        dirtyPaths.add(comparablePath(path));
      }
    }
    return targetPaths.filter((path) => dirtyPaths.has(comparablePath(path)));
  }, [targetPaths, editorState]);
  const selectedFile = files.length > 0 ? files[Math.min(activeFileIndex, files.length - 1)] : null;
  const sides = useMemo(
    () => (selectedFile ? parsePatchToSides(selectedFile.patch) : { original: '', modified: '' }),
    [selectedFile]
  );
  const metadataEntries = useMemo(
    () =>
      Object.entries(permission.metadata ?? {}).filter(
        ([, value]) => value !== undefined && value !== null
      ),
    [permission.metadata]
  );
  const resources = permission.resources ?? [];

  useEffect(() => {
    setActiveFileIndex(0);
  }, [permission.id]);

  async function decide(decision: PermissionDecision) {
    if (busy || resolution) return;
    setBusy(true);
    setPendingDecision(decision);
    setCardError(null);
    let ok = false;
    if (sessionId) {
      ok = await respondPermission(sessionId, permission.id, decision);
    }
    if (ok) {
      onResolved?.();
    } else {
      setCardError('Could not send the response. Try again or dismiss this card.');
    }
    setPendingDecision(null);
    setBusy(false);
  }

  function dismiss() {
    if (resolution) {
      onDismissResolution?.();
      return;
    }
    if (sessionId && !busy) {
      void respondPermission(sessionId, permission.id, 'reject');
    }
    dismissPermission(permission.id);
    onResolved?.();
  }

  return (
    <div
      className={`agent-permission-card action-${action || 'unknown'}${
        resolution ? ` resolved decision-${resolution}` : ''
      }`}
      aria-busy={busy}
    >
      <div className="agent-permission-header">
        {resolution && resolution !== 'reject' ? (
          <IconCheck size={15} />
        ) : (
          <IconAlertTriangle size={15} />
        )}
        <span className="agent-permission-title">{permissionHeading(permission.action)}</span>
        <span className="agent-permission-action">{permission.action}</span>
        {resolution && (
          <span className={`agent-permission-resolution decision-${resolution}`}>
            {resolutionLabel(resolution)}
          </span>
        )}
        {!resolution && (
          <button
            type="button"
            className="agent-permission-close"
            onClick={dismiss}
            title="Dismiss"
            aria-label="Dismiss permission request"
          >
            <IconX size={13} />
          </button>
        )}
      </div>
      {cardError && (
        <div className="agent-error-banner">
          <IconAlertTriangle size={14} />
          <span>{cardError}</span>
        </div>
      )}
      {permission.message && (
        <p className="agent-permission-message" dir="auto">
          {permission.message}
        </p>
      )}

      {!resolution && isRead && (
        <p className="agent-permission-read-note">
          Allow the agent to read these files? Enable Auto Approve in Agent Center → Permissions
          to allow reads automatically.
        </p>
      )}

      {isShell && resources.length > 0 && (
        <div className="agent-permission-command">
          {resources.map((command) => (
            <code key={command}>{command}</code>
          ))}
        </div>
      )}

      {!isShell && (!isEdit || files.length === 0) && resources.length > 0 && (
        <ul className="agent-permission-resources">
          {resources.map((resource) => (
            <li key={resource}>{resource}</li>
          ))}
        </ul>
      )}

      {!resolution && dirtyConflicts.length > 0 && (
        <div className="agent-permission-warning" role="alert">
          <IconAlertTriangle size={13} />
          <span>
            Unsaved local changes in {dirtyConflicts.join(', ')} will not be overwritten. Save or
            discard them before approving.
          </span>
        </div>
      )}

      {isEdit && files.length > 0 && selectedFile && (
        <div className="agent-permission-diff">
          {files.length > 1 && (
            <div className="agent-permission-file-tabs" role="tablist" aria-label="Changed files">
              {files.map((file, index) => (
                <button
                  key={`${file.file}-${index}`}
                  type="button"
                  role="tab"
                  aria-selected={index === Math.min(activeFileIndex, files.length - 1)}
                  className={`agent-permission-file-tab${
                    index === Math.min(activeFileIndex, files.length - 1) ? ' active' : ''
                  }`}
                  onClick={() => setActiveFileIndex(index)}
                  title={file.file}
                >
                  {file.file.split(/[\\/]/).pop() || file.file}
                </button>
              ))}
            </div>
          )}
          {(selectedFile.status || selectedFile.additions !== undefined) && (
            <div className="agent-permission-diff-meta">
              <span>{selectedFile.file}</span>
              {selectedFile.additions !== undefined && (
                <span className="diff-added">+{selectedFile.additions}</span>
              )}
              {selectedFile.deletions !== undefined && (
                <span className="diff-deleted">-{selectedFile.deletions}</span>
              )}
            </div>
          )}
          <DiffViewer
            originalContent={sides.original}
            modifiedContent={sides.modified}
            filePath={selectedFile.file}
            language={languageForPath(selectedFile.file)}
          />
        </div>
      )}

      {metadataEntries.length > 0 && files.length === 0 && (
        <details className="agent-permission-details">
          <summary>Details</summary>
          <pre>{JSON.stringify(permission.metadata ?? {}, null, 2)}</pre>
        </details>
      )}
      {resolution ? (
        <div className="agent-permission-actions">
          <button
            type="button"
            className="agent-btn secondary"
            onClick={() => onDismissResolution?.()}
          >
            Dismiss
          </button>
        </div>
      ) : (
        <div className="agent-permission-actions">
          <button
            className="agent-btn primary"
            disabled={busy}
            onClick={() => void decide('once')}
          >
            <IconCheck size={14} /> {pendingDecision === 'once' ? 'Allowing…' : 'Allow once'}
          </button>
          <button
            className="agent-btn secondary"
            disabled={busy}
            onClick={() => void decide('always')}
            title="Always allow this action for this workspace"
          >
            {pendingDecision === 'always' ? 'Saving…' : 'Always allow'}
          </button>
          <button
            className="agent-btn danger"
            disabled={busy}
            onClick={() => void decide('reject')}
          >
            {pendingDecision === 'reject' ? 'Rejecting…' : 'Reject'}
          </button>
        </div>
      )}
    </div>
  );
}
