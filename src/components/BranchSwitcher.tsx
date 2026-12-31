'use client';
import { invoke } from '../lib/tauri';

import { useEffect, useRef, useState } from 'react';

import { workspaceStore } from '../stores/workspace';
import { get } from '../lib/store';
import { showConfirmPrompt } from '../stores/windowPrompt';
import { pushEscapeLayer } from '../lib/escape-stack';
import { refreshGitStatus } from '../stores/git';
import { IconCloud, IconCloudUpload, IconGitBranch, IconLoader2, IconPlus, IconTrash, IconX } from '@tabler/icons-react';
import './BranchSwitcher.css';

export interface BranchSwitcherProps {
  visible: boolean;
  onClose?: () => void;
  onVisibleChange?: (visible: boolean) => void;
}

interface GitBranch {
  name: string;
  is_head: boolean;
  is_remote: boolean;
  has_upstream: boolean;
}

export default function BranchSwitcher({ visible, onClose, onVisibleChange }: BranchSwitcherProps) {
  const [branches, setBranches] = useState<GitBranch[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [upstreamingBranch, setUpstreamingBranch] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [newBranchName, setNewBranchName] = useState('');
  const [createFromBranch, setCreateFromBranch] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const branchNameInputRef = useRef<HTMLInputElement | null>(null);
  const showCreateFormRef = useRef(showCreateForm);
  showCreateFormRef.current = showCreateForm;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onVisibleChangeRef = useRef(onVisibleChange);
  onVisibleChangeRef.current = onVisibleChange;

  const filteredBranches = branches.filter((b) =>
    b.name.toLowerCase().includes(searchQuery.toLowerCase())
  );
  const localBranches = filteredBranches.filter((b) => !b.is_remote);
  const remoteBranches = filteredBranches.filter((b) => b.is_remote);

  async function loadBranches() {
    const rootPath = get(workspaceStore).rootPath;
    if (!rootPath) return;

    try {
      setLoading(true);
      setError(null);
      setBranches(
        await invoke<GitBranch[]>('git_list_branches', {
          repoPath: rootPath,
        })
      );
    } catch (e) {
      setError(e as string);
      setBranches([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!visible) return;

    void loadBranches();
    const timer = window.setTimeout(() => {
      if (showCreateFormRef.current) {
        branchNameInputRef.current?.focus();
      } else {
        searchInputRef.current?.focus();
      }
    }, 0);

    return () => window.clearTimeout(timer);
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const head = branches.find((b) => b.is_head);
    if (head) setCreateFromBranch(head.name);
  }, [visible, branches]);

  useEffect(() => {
    if (!visible) return;
    return pushEscapeLayer(() => {
      onVisibleChangeRef.current?.(false);
      onCloseRef.current?.();
      setSearchQuery('');
      setShowCreateForm(false);
      setNewBranchName('');
    });
  }, [visible]);

  async function switchBranch(branchName: string) {
    const rootPath = get(workspaceStore).rootPath;
    if (!rootPath) return;

    try {
      await invoke('git_checkout_branch', {
        repoPath: rootPath,
        branchName,
      });
      await loadBranches();
      close();
    } catch (e) {
      setError(`Failed to switch branch: ${e}`);
    }
  }

  async function createBranch() {
    if (!newBranchName.trim()) return;

    const rootPath = get(workspaceStore).rootPath;
    if (!rootPath) return;

    try {
      await invoke('git_create_branch', {
        repoPath: rootPath,
        branchName: newBranchName.trim(),
        ...(createFromBranch ? { fromBranch: createFromBranch } : {}),
      });
      await invoke('git_checkout_branch', {
        repoPath: rootPath,
        branchName: newBranchName.trim(),
      });
      setNewBranchName('');
      setShowCreateForm(false);
      await loadBranches();
      close();
    } catch (e) {
      setError(`Failed to create branch: ${e}`);
    }
  }

  async function deleteBranch(branchName: string) {
    const confirmed = await showConfirmPrompt(`Delete branch '${branchName}'?`, {
      level: 'warning',
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
    });
    if (!confirmed) return;

    const rootPath = get(workspaceStore).rootPath;
    if (!rootPath) return;

    try {
      await invoke('git_delete_branch', {
        repoPath: rootPath,
        branchName,
      });
      await loadBranches();
    } catch (e) {
      setError(`Failed to delete branch: ${e}`);
    }
  }

  async function setUpstream(branchName: string) {
    const rootPath = get(workspaceStore).rootPath;
    if (!rootPath || upstreamingBranch) return;

    try {
      setUpstreamingBranch(branchName);
      setError(null);
      await invoke('git_set_upstream', {
        repoPath: rootPath,
        branchName,
      });
      await loadBranches();
      void refreshGitStatus(rootPath);
    } catch (e) {
      setError(`Failed to set upstream: ${e}`);
    } finally {
      setUpstreamingBranch(null);
    }
  }

  function close() {
    onVisibleChange?.(false);
    onClose?.();
    setSearchQuery('');
    setShowCreateForm(false);
    setNewBranchName('');
  }

  function handleKeydown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      close();
    }
  }

  function handleOverlayClick(event: React.MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) {
      close();
    }
  }

  if (!visible) return null;

  return (
    <div
      className="modal-overlay"
      onClick={handleOverlayClick}
      onKeyDown={handleKeydown}
      role="presentation"
      tabIndex={-1}
    >
      <div
        className="modal-content"
        role="dialog"
        aria-modal="true"
        aria-label="Switch branch dialog"
      >
        <div className="modal-header">
          <h2>Switch Branch</h2>
          <button className="close-btn" onClick={close} aria-label="Close">
            <IconX size={17} />
          </button>
        </div>

        <div className="modal-body">
          {!showCreateForm && (
            <div className="search-box">
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search branches..."
                className="search-input"
              />
            </div>
          )}

          {error && <div className="error-message">{error}</div>}

          {showCreateForm ? (
            <div className="create-branch-form">
              <input
                ref={branchNameInputRef}
                type="text"
                value={newBranchName}
                onChange={(e) => setNewBranchName(e.target.value)}
                placeholder="New branch name..."
                className="branch-name-input"
                onKeyDown={(e) => e.key === 'Enter' && createBranch()}
              />
              <div className="form-row">
                <label className="form-label">Create from branch</label>
                <select
                  value={createFromBranch}
                  onChange={(e) => setCreateFromBranch(e.target.value)}
                  className="branch-select"
                >
                  {branches.map((b) => (
                    <option key={b.name} value={b.name}>
                      {b.name} {b.is_head && ' (current)'}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-actions">
                <button className="btn btn-primary" onClick={createBranch}>
                  Create
                </button>
                <button className="btn btn-secondary" onClick={() => setShowCreateForm(false)}>
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="create-branch-action">
                <button className="btn btn-create" onClick={() => setShowCreateForm(true)}>
                  <IconPlus size={14} />
                  Create New Branch
                </button>
              </div>

              {loading ? (
                <div className="loading">Loading branches...</div>
              ) : (
                <div className="branches-container">
                  {localBranches.length > 0 && (
                    <div className="branch-section">
                      <h3 className="section-title">Local Branches</h3>
                      <div className="branch-list">
                        {localBranches.map((branch) => (
                          <div
                            key={branch.name}
                            className={`branch-item${branch.is_head ? ' current' : ''}`}
                          >
                            <button
                              className="branch-button"
                              onClick={() => switchBranch(branch.name)}
                              disabled={branch.is_head}
                            >
                              <IconGitBranch size={14} />
                              <span className="branch-name">{branch.name}</span>
                              {branch.is_head && <span className="current-badge">Current</span>}
                            </button>
                            {!branch.has_upstream && (
                              <button
                                className="upstream-btn"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void setUpstream(branch.name);
                                }}
                                disabled={upstreamingBranch !== null}
                                title="Set upstream (push to origin)"
                                aria-label={`Set upstream for ${branch.name}`}
                              >
                                {upstreamingBranch === branch.name ? (
                                  <IconLoader2 size={13} className="upstream-spinner" />
                                ) : (
                                  <IconCloudUpload size={13} />
                                )}
                              </button>
                            )}
                            {!branch.is_head && (
                              <button
                                className="delete-btn"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  deleteBranch(branch.name);
                                }}
                                title="Delete branch"
                              >
                                <IconTrash size={13} />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {remoteBranches.length > 0 && (
                    <div className="branch-section">
                      <h3 className="section-title">Remote Branches</h3>
                      <div className="branch-list">
                        {remoteBranches.map((branch) => (
                          <div key={branch.name} className="branch-item remote">
                            <button
                              className="branch-button"
                              onClick={() => switchBranch(branch.name)}
                            >
                              <IconCloud size={14} />
                              <span className="branch-name">{branch.name}</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {branches.length === 0 && !loading && (
                    <div className="empty-state">No branches found</div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
