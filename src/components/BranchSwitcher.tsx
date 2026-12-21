'use client';
import { invoke } from '../lib/tauri';

import { useEffect, useRef, useState } from 'react';

import { workspaceStore } from '../stores/workspace';
import { get } from '../lib/store';
import { showConfirmPrompt } from '../stores/windowPrompt';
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
}

export default function BranchSwitcher({ visible, onClose, onVisibleChange }: BranchSwitcherProps) {
  const [branches, setBranches] = useState<GitBranch[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [newBranchName, setNewBranchName] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const branchNameInputRef = useRef<HTMLInputElement | null>(null);
  const showCreateFormRef = useRef(showCreateForm);
  showCreateFormRef.current = showCreateForm;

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
          <button className="close-btn" onClick={close}>
            ×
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
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                    <path d="M8 2a.75.75 0 0 1 .75.75v4.5h4.5a.75.75 0 0 1 0 1.5h-4.5v4.5a.75.75 0 0 1-1.5 0v-4.5h-4.5a.75.75 0 0 1 0-1.5h4.5v-4.5A.75.75 0 0 1 8 2z" />
                  </svg>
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
                              <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                                <path d="M11.75 2.5a.75.75 0 100 1.5.75.75 0 000-1.5zm-2.25.75a2.25 2.25 0 113 2.122V6A2.5 2.5 0 0110 8.5H6a1 1 0 00-1 1v1.128a2.251 2.251 0 11-1.5 0V5.372a2.25 2.25 0 111.5 0v1.836A2.492 2.492 0 016 7h4a1 1 0 001-1v-.628A2.25 2.25 0 019.5 3.25zM4.25 12a.75.75 0 100 1.5.75.75 0 000-1.5zM3.5 3.25a.75.75 0 111.5 0 .75.75 0 01-1.5 0z" />
                              </svg>
                              <span className="branch-name">{branch.name}</span>
                              {branch.is_head && <span className="current-badge">Current</span>}
                            </button>
                            {!branch.is_head && (
                              <button
                                className="delete-btn"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  deleteBranch(branch.name);
                                }}
                                title="Delete branch"
                              >
                                <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
                                  <path d="M11 1.75V3h2.25a.75.75 0 0 1 0 1.5H2.75a.75.75 0 0 1 0-1.5H5V1.75C5 .784 5.784 0 6.75 0h2.5C10.216 0 11 .784 11 1.75zM4.496 6.675l.66 6.6a.25.25 0 0 0 .249.225h5.19a.25.25 0 0 0 .249-.225l.66-6.6a.75.75 0 0 1 1.492.149l-.66 6.6A1.748 1.748 0 0 1 10.595 15h-5.19a1.75 1.75 0 0 1-1.741-1.575l-.66-6.6a.75.75 0 1 1 1.492-.15zM6.5 1.75V3h3V1.75a.25.25 0 0 0-.25-.25h-2.5a.25.25 0 0 0-.25.25z" />
                                </svg>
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
                              <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                                <path d="M2 2.5A2.5 2.5 0 0 1 4.5 0h8.75a.75.75 0 0 1 .75.75v12.5a.75.75 0 0 1-.75.75h-2.5a.75.75 0 0 1 0-1.5h1.75v-2h-8a1 1 0 0 0-.714 1.7.75.75 0 1 1-1.072 1.05A2.495 2.495 0 0 1 2 11.5Zm10.5-1h-8a1 1 0 0 0-1 1v6.708A2.486 2.486 0 0 1 4.5 9h8ZM5 12.25a.25.25 0 0 1 .25-.25h3.5a.25.25 0 0 1 .25.25v3.25a.25.25 0 0 1-.4.2l-1.45-1.087a.249.249 0 0 0-.3 0L5.4 15.7a.25.25 0 0 1-.4-.2Z" />
                              </svg>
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
