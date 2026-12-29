'use client';

import { useEffect, useRef, useState } from 'react';
import { IconRefresh, IconShieldCheck, IconTrash } from '@tabler/icons-react';
import { agentApi, type SavedPermission } from '../../lib/agent/api';
import { refreshSavedPermissions } from '../../lib/agent/controller';
import {
  dispatchWindowDetailEvent,
  WindowEventName,
} from '../../lib/contracts/events';
import { useStoreSelector } from '../../lib/hooks';
import {
  applyHostSettings,
  settingsStore,
  type AutoApproveSettings,
} from '../../lib/settings-store';
import { agentStore } from '../../stores/agent';
import { showConfirmPrompt, showLocalInputBox } from '../../stores/windowPrompt';
import { workspaceStore } from '../../stores/workspace';
import { request } from '../../vscode';

const WORKSPACE_ROWS: Array<{
  key: keyof AutoApproveSettings;
  label: string;
  description: string;
  dependsOn?: keyof AutoApproveSettings;
  dependsLabel?: string;
}> = [
  {
    key: 'readProject',
    label: 'Read project files',
    description: 'Read files, list files, and search inside this workspace.',
  },
  {
    key: 'readAll',
    label: 'Read all files',
    description: 'Read files outside this workspace.',
    dependsOn: 'readProject',
    dependsLabel: 'Read project files',
  },
  {
    key: 'editProject',
    label: 'Edit project files',
    description: 'Create and edit files inside this workspace.',
  },
  {
    key: 'editAll',
    label: 'Edit all files',
    description: 'Create and edit files outside this workspace.',
    dependsOn: 'editProject',
    dependsLabel: 'Edit project files',
  },
  {
    key: 'executeSafe',
    label: 'Execute safe commands',
    description: 'Run terminal commands classified as safe.',
  },
  {
    key: 'executeAll',
    label: 'Execute all commands',
    description: 'Run terminal commands that normally require approval.',
    dependsOn: 'executeSafe',
    dependsLabel: 'Execute safe commands',
  },
  {
    key: 'gitCommit',
    label: 'Git commit',
    description: 'Allow git commit commands in this workspace.',
  },
  {
    key: 'gitPush',
    label: 'Git push',
    description: 'Allow git push commands in this workspace. Force pushes and deletes still require approval.',
  },
];

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function WorkspacePermissionsMenu() {
  const autoApprove = useStoreSelector(settingsStore, (state) => state.agent.autoApprove);
  const rootPath = useStoreSelector(workspaceStore, (state) => state.rootPath);
  const statusState = useStoreSelector(agentStore, (state) => state.status.state);
  const [open, setOpen] = useState(false);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [savedPermissions, setSavedPermissions] = useState<SavedPermission[]>([]);
  const [loadingSaved, setLoadingSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const workspaceName = rootPath
    ? rootPath.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || rootPath
    : 'No workspace';
  const hasWorkspaceAccess = WORKSPACE_ROWS.some((row) => autoApprove[row.key]);

  async function loadSavedPermissions() {
    if (statusState !== 'ready') {
      setSavedPermissions([]);
      return;
    }
    setLoadingSaved(true);
    try {
      setSavedPermissions(await refreshSavedPermissions());
      setError(null);
    } catch (loadError) {
      setError(errorMessage(loadError));
    } finally {
      setLoadingSaved(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    void loadSavedPermissions();
  }, [open, statusState]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (!rootRef.current?.contains(target)) setOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    return () => document.removeEventListener('pointerdown', handlePointerDown, true);
  }, [open]);

  async function updateWorkspaceSetting(key: keyof AutoApproveSettings, value: boolean) {
    if (pendingKey) return;
    setPendingKey(key);
    setError(null);
    try {
      const response = await request<Partial<AutoApproveSettings>>('host_update_auto_approve', {
        key,
        value,
        scope: 'workspace',
      });
      if (response && typeof response === 'object') {
        applyHostSettings({ autoApprove: response });
      }
    } catch (updateError) {
      setError(errorMessage(updateError));
    } finally {
      setPendingKey(null);
    }
  }

  async function editSavedPermission(permission: SavedPermission) {
    const action = await showLocalInputBox('Permission action', {
      value: permission.action ?? '',
      placeholder: '*',
    });
    if (action === null) return;
    const resource = await showLocalInputBox('Permission resource', {
      value: permission.resource ?? '',
      placeholder: '*',
    });
    if (resource === null) return;
    try {
      await agentApi.updateSavedPermission(permission.id, { action, resource });
      await loadSavedPermissions();
    } catch (updateError) {
      setError(errorMessage(updateError));
    }
  }

  async function removeSavedPermission(permission: SavedPermission) {
    const confirmed = await showConfirmPrompt(
      `Delete saved permission for ${permission.action ?? '*'} ${permission.resource ?? '*'}?`,
      { confirmLabel: 'Delete', cancelLabel: 'Cancel' }
    );
    if (!confirmed) return;
    try {
      await agentApi.deleteSavedPermission(permission.id);
      await loadSavedPermissions();
    } catch (removeError) {
      setError(errorMessage(removeError));
    }
  }

  return (
    <div className="workspace-permissions" ref={rootRef}>
      <button
        type="button"
        className={`forge-tool-btn${open || hasWorkspaceAccess ? ' active' : ''}`}
        title="Workspace permissions"
        aria-label="Workspace permissions"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <IconShieldCheck size={15} />
      </button>

      {open && (
        <div className="agent-popover workspace-permissions-popover" role="dialog" aria-label="Workspace permissions">
          <div className="workspace-permissions-header">
            <div>
              <strong>Workspace permissions</strong>
              <span>{workspaceName}</span>
            </div>
            <button
              type="button"
              className="agent-mini-btn"
              onClick={() => setOpen(false)}
              aria-label="Close workspace permissions"
            >
              Done
            </button>
          </div>

          <p className="workspace-permissions-note">
            Stored in workspace settings and applied only to this workspace.
          </p>

          {autoApprove.yolo && (
            <div className="workspace-permissions-warning">
              YOLO Mode is enabled in Global permissions and overrides these settings.
            </div>
          )}

          <div className="workspace-permissions-list">
            {WORKSPACE_ROWS.map((row) => {
              const lockedByBase = Boolean(row.dependsOn && !autoApprove[row.dependsOn]);
              const disabled = pendingKey !== null || autoApprove.yolo || lockedByBase;
              const pending = pendingKey === row.key;
              return (
                <div className="workspace-permissions-row" key={row.key}>
                  <div className="workspace-permissions-row-main">
                    <strong>{row.label}</strong>
                    <span>{row.description}</span>
                    {lockedByBase && !autoApprove.yolo && (
                      <p>Requires {row.dependsLabel}.</p>
                    )}
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoApprove[row.key]}
                    aria-label={`${autoApprove[row.key] ? 'Disable' : 'Enable'} ${row.label}`}
                    title={
                      autoApprove.yolo
                        ? 'YOLO Mode overrides workspace permissions'
                        : lockedByBase
                          ? `Enable ${row.dependsLabel} first`
                          : row.description
                    }
                    className={`workspace-permissions-switch${autoApprove[row.key] ? ' on' : ''}`}
                    disabled={disabled}
                    onClick={() => void updateWorkspaceSetting(row.key, !autoApprove[row.key])}
                  >
                    <span />
                  </button>
                  {pending && <span className="workspace-permissions-saving">Saving…</span>}
                </div>
              );
            })}
          </div>

          <div className="workspace-permissions-saved-head">
            <strong>Saved workspace permissions</strong>
            <button
              type="button"
              className="agent-mini-btn"
              title="Refresh saved permissions"
              aria-label="Refresh saved permissions"
              disabled={loadingSaved || statusState !== 'ready'}
              onClick={() => void loadSavedPermissions()}
            >
              <IconRefresh size={11} />
            </button>
          </div>

          {statusState !== 'ready' ? (
            <p className="workspace-permissions-note">
              Start the OpenCode server to load saved permissions.
            </p>
          ) : savedPermissions.length === 0 ? (
            <p className="workspace-permissions-note">
              {loadingSaved ? 'Loading saved permissions…' : 'No saved workspace permissions.'}
            </p>
          ) : (
            <div className="workspace-permissions-saved-list">
              {savedPermissions.map((permission) => (
                <div className="workspace-permissions-saved-row" key={permission.id}>
                  <div className="workspace-permissions-saved-main">
                    <code>
                      {permission.action ?? '*'} · {permission.resource ?? '*'}
                    </code>
                    <span>{permission.id}</span>
                  </div>
                  <button
                    type="button"
                    className="agent-mini-btn"
                    onClick={() => void editSavedPermission(permission)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="agent-mini-btn danger"
                    title="Delete saved permission"
                    aria-label="Delete saved permission"
                    onClick={() => void removeSavedPermission(permission)}
                  >
                    <IconTrash size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {error && <div className="workspace-permissions-error">{error}</div>}

          <div className="workspace-permissions-footer">
            <span>Permissions created by “Always allow” are project-scoped.</span>
            <button
              type="button"
              className="agent-link-btn"
              onClick={() => {
                setOpen(false);
                dispatchWindowDetailEvent(WindowEventName.openOpenCodeCenter, {
                  tab: 'permissions',
                });
              }}
            >
              Global permissions…
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
