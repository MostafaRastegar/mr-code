use git2::{
    BranchType, Config, Cred, CredentialType, DiffOptions, FetchOptions, IndexAddOption, PushOptions,
    RemoteCallbacks, Repository, Signature, Status, StatusOptions,
};
use serde::{Deserialize, Serialize};
use std::cell::RefCell;
use std::path::{Component, Path, PathBuf};
use std::rc::Rc;
use thiserror::Error;

/// Git operation errors with proper context
#[derive(Error, Debug)]
pub enum GitError {
    #[error("Git error: {0}")]
    NotARepository(#[from] git2::Error),

    #[error("Invalid file path: {reason}")]
    InvalidPath { reason: String },

    #[error("Git identity not configured. Please run: git config --global user.name \"Your Name\" && git config --global user.email \"your@email.com\"")]
    IdentityNotConfigured,

    #[error("Task execution failed: {0}")]
    TaskFailed(String),

    #[error("Operation failed: {0}")]
    OperationFailed(String),
}

impl From<GitError> for String {
    fn from(err: GitError) -> Self {
        err.to_string()
    }
}

/// Validates that a file path is safe (relative, no traversal)
fn validate_file_path(file_path: &str) -> Result<(), GitError> {
    let path = Path::new(file_path);

    // Reject absolute paths
    if path.is_absolute() {
        return Err(GitError::InvalidPath { reason: "Absolute paths are not allowed".to_string() });
    }

    // Reject paths with parent directory components (..)
    for component in path.components() {
        match component {
            Component::ParentDir => {
                return Err(GitError::InvalidPath {
                    reason: "Path traversal (..) is not allowed".to_string(),
                });
            }
            Component::Prefix(_) => {
                return Err(GitError::InvalidPath {
                    reason: "Windows path prefixes are not allowed".to_string(),
                });
            }
            _ => {}
        }
    }

    // Reject empty paths
    if file_path.is_empty() {
        return Err(GitError::InvalidPath { reason: "Empty path is not allowed".to_string() });
    }

    Ok(())
}

/// Validates branch name to prevent injection
fn validate_branch_name(name: &str) -> Result<(), GitError> {
    // Git branch names cannot contain: space, ~, ^, :, ?, *, [, \, control chars
    // They also cannot start with - or end with .lock
    let invalid_chars = [' ', '~', '^', ':', '?', '*', '[', '\\', '\x7f'];

    if name.is_empty() {
        return Err(GitError::InvalidPath { reason: "Branch name cannot be empty".to_string() });
    }

    if name.starts_with('-') {
        return Err(GitError::InvalidPath {
            reason: "Branch name cannot start with '-'".to_string(),
        });
    }

    if name.ends_with(".lock") {
        return Err(GitError::InvalidPath {
            reason: "Branch name cannot end with '.lock'".to_string(),
        });
    }

    if name.contains("..") {
        return Err(GitError::InvalidPath {
            reason: "Branch name cannot contain '..'".to_string(),
        });
    }

    for ch in invalid_chars.iter() {
        if name.contains(*ch) {
            return Err(GitError::InvalidPath {
                reason: format!("Branch name cannot contain '{}'", ch),
            });
        }
    }

    // Check for control characters
    if name.chars().any(|c| c.is_control()) {
        return Err(GitError::InvalidPath {
            reason: "Branch name cannot contain control characters".to_string(),
        });
    }

    Ok(())
}

/// Gets the git signature, returning an error if not configured
fn get_signature(repo: &Repository) -> Result<Signature<'static>, GitError> {
    repo.signature().map_err(|_| GitError::IdentityNotConfigured)
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
}

fn remote_callbacks<'a>() -> RemoteCallbacks<'a> {
    let mut callbacks = RemoteCallbacks::new();
    let mut ssh_attempt = 0usize;
    let mut credential_helper_attempted = false;

    callbacks.credentials(move |url, username_from_url, allowed_types| {
        if allowed_types.contains(CredentialType::SSH_KEY) {
            let username = username_from_url.unwrap_or("git");
            while ssh_attempt < 4 {
                let attempt = ssh_attempt;
                ssh_attempt += 1;

                if attempt == 0 {
                    if let Ok(cred) = Cred::ssh_key_from_agent(username) {
                        return Ok(cred);
                    }
                    continue;
                }

                let key_names = ["id_ed25519", "id_ecdsa", "id_rsa"];
                let Some(name) = key_names.get(attempt - 1) else {
                    break;
                };
                let Some(home) = home_dir() else {
                    break;
                };
                let private_key = home.join(".ssh").join(name);
                if !private_key.exists() {
                    continue;
                }
                let public_key = private_key.with_extension("pub");
                let public = public_key.exists().then_some(public_key.as_path());
                if let Ok(cred) = Cred::ssh_key(username, public, &private_key, None) {
                    return Ok(cred);
                }
            }
        }

        if allowed_types.contains(CredentialType::USER_PASS_PLAINTEXT)
            && !credential_helper_attempted
        {
            credential_helper_attempted = true;
            if let Ok(config) = Config::open_default() {
                if let Ok(cred) = Cred::credential_helper(&config, url, username_from_url) {
                    return Ok(cred);
                }
            }
        }

        if allowed_types.contains(CredentialType::USERNAME) {
            return Cred::username(username_from_url.unwrap_or("git"));
        }

        if allowed_types.contains(CredentialType::DEFAULT) {
            return Cred::default();
        }

        Err(git2::Error::from_str(
            "Authentication failed: no supported credentials available for remote",
        ))
    });

    callbacks
}

#[derive(Debug, Serialize, Deserialize)]
pub struct GitStatus {
    pub branch: String,
    pub changes: Vec<GitChange>,
    pub ahead: usize,
    pub behind: usize,
    pub has_upstream: bool,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct GitChange {
    pub path: String,
    pub status: String,
    pub staged: bool,
}

#[tauri::command]
pub async fn git_status(repo_path: String) -> Result<GitStatus, String> {
    tokio::task::spawn_blocking(move || {
        let path = Path::new(&repo_path);
        let repo = Repository::discover(path).map_err(GitError::from)?;

        // Get current branch
        let head = repo.head().map_err(GitError::from)?;
        let branch = head.shorthand().unwrap_or("HEAD").to_string();

        // Get status of files
        let mut opts = StatusOptions::new();
        opts.include_untracked(true);
        opts.recurse_untracked_dirs(true);

        let statuses = repo.statuses(Some(&mut opts)).map_err(GitError::from)?;

        let mut changes = Vec::new();
        for entry in statuses.iter() {
            let status = entry.status();
            let path = entry.path().unwrap_or("").to_string();

            let status_str = get_status_string(status);
            let staged = is_staged(status);

            if !status_str.is_empty() {
                changes.push(GitChange { path, status: status_str, staged });
            }
        }

        // Get ahead/behind count
        let (ahead, behind) = get_ahead_behind(&repo, &branch);
        let has_upstream = branch_has_upstream(&repo, &branch);

        Ok(GitStatus { branch, changes, ahead, behind, has_upstream })
    })
    .await
    .map_err(|e| GitError::TaskFailed(e.to_string()))?
}

fn get_status_string(status: Status) -> String {
    if status.contains(Status::INDEX_NEW) || status.contains(Status::WT_NEW) {
        "added".to_string()
    } else if status.contains(Status::INDEX_MODIFIED) || status.contains(Status::WT_MODIFIED) {
        "modified".to_string()
    } else if status.contains(Status::INDEX_DELETED) || status.contains(Status::WT_DELETED) {
        "deleted".to_string()
    } else if status.contains(Status::INDEX_RENAMED) || status.contains(Status::WT_RENAMED) {
        "renamed".to_string()
    } else if status.contains(Status::CONFLICTED) {
        "conflicted".to_string()
    } else {
        String::new()
    }
}

fn is_staged(status: Status) -> bool {
    status.contains(Status::INDEX_NEW)
        || status.contains(Status::INDEX_MODIFIED)
        || status.contains(Status::INDEX_DELETED)
        || status.contains(Status::INDEX_RENAMED)
        || status.contains(Status::INDEX_TYPECHANGE)
}

fn branch_has_upstream(repo: &Repository, branch_name: &str) -> bool {
    repo.find_branch(branch_name, BranchType::Local)
        .ok()
        .and_then(|branch| branch.upstream().ok())
        .is_some()
}

fn get_ahead_behind(repo: &Repository, branch_name: &str) -> (usize, usize) {
    let local_branch = match repo.find_branch(branch_name, git2::BranchType::Local) {
        Ok(b) => b,
        Err(_) => return (0, 0),
    };

    let upstream = match local_branch.upstream() {
        Ok(u) => u,
        Err(_) => return (0, 0),
    };

    let local_oid = match local_branch.get().target() {
        Some(oid) => oid,
        None => return (0, 0),
    };

    let upstream_oid = match upstream.get().target() {
        Some(oid) => oid,
        None => return (0, 0),
    };

    match repo.graph_ahead_behind(local_oid, upstream_oid) {
        Ok((ahead, behind)) => (ahead, behind),
        Err(_) => (0, 0),
    }
}

// Commit operations
#[tauri::command]
pub async fn git_commit(repo_path: String, message: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let path = Path::new(&repo_path);
        let repo = Repository::discover(path).map_err(GitError::from)?;

        // Get signature - fail if not configured (no silent fallback)
        let sig = get_signature(&repo)?;

        // Get the index and write it as a tree
        let mut index = repo.index().map_err(GitError::from)?;
        let tree_id = index.write_tree().map_err(GitError::from)?;
        let tree = repo.find_tree(tree_id).map_err(GitError::from)?;

        // Get the parent commit
        let parent_commit = match repo.head() {
            Ok(head) => {
                let oid = head
                    .target()
                    .ok_or_else(|| GitError::OperationFailed("HEAD has no target".to_string()))?;
                Some(repo.find_commit(oid).map_err(GitError::from)?)
            }
            Err(_) => None,
        };

        // Create the commit
        let commit_oid = if let Some(parent) = parent_commit {
            repo.commit(Some("HEAD"), &sig, &sig, &message, &tree, &[&parent])
        } else {
            // Initial commit
            repo.commit(Some("HEAD"), &sig, &sig, &message, &tree, &[])
        }
        .map_err(GitError::from)?;

        Ok(commit_oid.to_string())
    })
    .await
    .map_err(|e| GitError::TaskFailed(e.to_string()))?
}

// Stage/Unstage operations
#[tauri::command]
pub async fn git_stage_file(repo_path: String, file_path: String) -> Result<(), String> {
    // Validate file path before any git operations
    validate_file_path(&file_path)?;

    tokio::task::spawn_blocking(move || {
        let path = Path::new(&repo_path);
        let repo = Repository::discover(path).map_err(GitError::from)?;

        let mut index = repo.index().map_err(GitError::from)?;
        let workdir = repo.workdir().map(Path::to_path_buf).unwrap_or(path.to_path_buf());
        let full_path = workdir.join(&file_path);
        let index_path = Path::new(&file_path);
        if full_path.exists() {
            index.add_path(index_path).map_err(GitError::from)?;
        } else if index.get_path(index_path, 0).is_some() {
            index.remove_path(index_path).map_err(GitError::from)?;
        }
        index.write().map_err(GitError::from)?;

        Ok(())
    })
    .await
    .map_err(|e| GitError::TaskFailed(e.to_string()))?
}

#[tauri::command]
pub async fn git_unstage_file(repo_path: String, file_path: String) -> Result<(), String> {
    // Validate file path before any git operations
    validate_file_path(&file_path)?;

    tokio::task::spawn_blocking(move || {
        let path = Path::new(&repo_path);
        let repo = Repository::discover(path).map_err(GitError::from)?;

        let head = repo.head().map_err(GitError::from)?;
        let head_commit = head.peel_to_commit().map_err(GitError::from)?;

        repo.reset_default(Some(&head_commit.into_object()), [Path::new(&file_path)])
            .map_err(GitError::from)?;

        Ok(())
    })
    .await
    .map_err(|e| GitError::TaskFailed(e.to_string()))?
}

#[tauri::command]
pub async fn git_stage_all(repo_path: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || {
        let path = Path::new(&repo_path);
        let repo = Repository::discover(path).map_err(GitError::from)?;

        let mut index = repo.index().map_err(GitError::from)?;
        index.add_all(["*"].iter(), IndexAddOption::DEFAULT, None).map_err(GitError::from)?;
        index.write().map_err(GitError::from)?;

        Ok(())
    })
    .await
    .map_err(|e| GitError::TaskFailed(e.to_string()))?
}

// Diff operations
#[derive(Debug, Serialize, Deserialize)]
pub struct FileDiff {
    pub old_path: String,
    pub new_path: String,
    pub diff_text: String,
    pub additions: usize,
    pub deletions: usize,
}

#[tauri::command]
pub async fn git_get_diff(
    repo_path: String, file_path: String, staged: bool,
) -> Result<FileDiff, String> {
    // Validate file path before any git operations
    validate_file_path(&file_path)?;

    tokio::task::spawn_blocking(move || {
        let path = Path::new(&repo_path);
        let repo = Repository::discover(path).map_err(GitError::from)?;

        let mut diff_opts = DiffOptions::new();
        diff_opts.pathspec(&file_path);

        let diff = if staged {
            // Diff between HEAD and index (staged changes)
            let head = repo.head().map_err(GitError::from)?;
            let head_tree = head.peel_to_tree().map_err(GitError::from)?;
            repo.diff_tree_to_index(Some(&head_tree), None, Some(&mut diff_opts))
        } else {
            // Diff between index and working directory (unstaged changes)
            repo.diff_index_to_workdir(None, Some(&mut diff_opts))
        }
        .map_err(GitError::from)?;

        let stats = diff.stats().map_err(GitError::from)?;

        let mut diff_text = String::new();
        diff.print(git2::DiffFormat::Patch, |_delta, _hunk, line| {
            diff_text.push_str(std::str::from_utf8(line.content()).unwrap_or(""));
            true
        })
        .map_err(GitError::from)?;

        Ok(FileDiff {
            old_path: file_path.clone(),
            new_path: file_path,
            diff_text,
            additions: stats.insertions(),
            deletions: stats.deletions(),
        })
    })
    .await
    .map_err(|e| GitError::TaskFailed(e.to_string()))?
}

// Remote operations
#[tauri::command]
pub async fn git_push(repo_path: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let path = Path::new(&repo_path);
        let repo = Repository::discover(path).map_err(GitError::from)?;

        let head = repo.head().map_err(GitError::from)?;
        let branch_name = head
            .shorthand()
            .ok_or_else(|| GitError::OperationFailed("Failed to get branch name".to_string()))?
            .to_string();

        let mut remote = repo.find_remote("origin").map_err(GitError::from)?;

        let refspec = format!("refs/heads/{0}:refs/heads/{0}", branch_name);
        let push_rejection = Rc::new(RefCell::new(None));
        let rejection_for_callback = Rc::clone(&push_rejection);
        let mut callbacks = remote_callbacks();
        callbacks.push_update_reference(move |refname, status| {
            if let Some(status) = status {
                *rejection_for_callback.borrow_mut() = Some(format!(
                    "Remote rejected {}: {}",
                    refname, status
                ));
            }
            Ok(())
        });
        let mut push_options = PushOptions::new();
        push_options.remote_callbacks(callbacks);
        remote.push(&[&refspec], Some(&mut push_options)).map_err(GitError::from)?;

        if let Some(rejection) = push_rejection.borrow().as_ref() {
            return Err(GitError::OperationFailed(rejection.clone()).into());
        }

        Ok(format!("Pushed to origin/{}", branch_name))
    })
    .await
    .map_err(|e| GitError::TaskFailed(e.to_string()))?
}

#[tauri::command]
pub async fn git_set_upstream(
    repo_path: String, branch_name: Option<String>,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let path = Path::new(&repo_path);
        let repo = Repository::discover(path).map_err(GitError::from)?;
        let branch_name = match branch_name.filter(|name| !name.trim().is_empty()) {
            Some(name) => name,
            None => repo
                .head()
                .map_err(GitError::from)?
                .shorthand()
                .ok_or_else(|| {
                    GitError::OperationFailed("Failed to get branch name".to_string())
                })?
                .to_string(),
        };
        validate_branch_name(&branch_name)?;
        let target_oid = {
            let local_branch =
                repo.find_branch(&branch_name, BranchType::Local).map_err(GitError::from)?;
            local_branch.get().target().ok_or_else(|| {
                GitError::OperationFailed("Branch has no commits to push".to_string())
            })?
        };

        let mut remote = repo.find_remote("origin").map_err(GitError::from)?;
        let refspec = format!("refs/heads/{0}:refs/heads/{0}", branch_name);
        let push_rejection = Rc::new(RefCell::new(None));
        let rejection_for_callback = Rc::clone(&push_rejection);
        let mut callbacks = remote_callbacks();
        callbacks.push_update_reference(move |refname, status| {
            if let Some(status) = status {
                *rejection_for_callback.borrow_mut() = Some(format!(
                    "Remote rejected {}: {}",
                    refname, status
                ));
            }
            Ok(())
        });
        let mut push_options = PushOptions::new();
        push_options.remote_callbacks(callbacks);
        remote.push(&[&refspec], Some(&mut push_options)).map_err(GitError::from)?;

        if let Some(rejection) = push_rejection.borrow().as_ref() {
            return Err(GitError::OperationFailed(rejection.clone()).into());
        }

        let remote_ref = format!("refs/remotes/origin/{}", branch_name);
        repo.reference(
            &remote_ref,
            target_oid,
            true,
            "Update upstream tracking reference",
        )
        .map_err(GitError::from)?;
        let mut local_branch =
            repo.find_branch(&branch_name, BranchType::Local).map_err(GitError::from)?;
        local_branch
            .set_upstream(Some(&format!("origin/{}", branch_name)))
            .map_err(GitError::from)?;

        Ok(format!("Upstream set to origin/{}", branch_name))
    })
    .await
    .map_err(|e| GitError::TaskFailed(e.to_string()))?
}

#[tauri::command]
pub async fn git_pull(repo_path: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let path = Path::new(&repo_path);
        let repo = Repository::discover(path).map_err(GitError::from)?;

        let head = repo.head().map_err(GitError::from)?;
        let branch_name = head
            .shorthand()
            .ok_or_else(|| GitError::OperationFailed("Failed to get branch name".to_string()))?
            .to_string();
        let head_ref_name = head
            .name()
            .ok_or_else(|| GitError::OperationFailed("Failed to get branch ref".to_string()))?
            .to_string();
        let remote_name = repo
            .branch_upstream_remote(&head_ref_name)
            .ok()
            .and_then(|name| name.as_str().map(|value| value.to_string()))
            .unwrap_or_else(|| "origin".to_string());

        // Fetch first
        let mut remote = repo.find_remote(&remote_name).map_err(GitError::from)?;
        let mut fetch_options = FetchOptions::new();
        fetch_options.remote_callbacks(remote_callbacks());
        remote
            .fetch(&[] as &[&str], Some(&mut fetch_options), None)
            .map_err(GitError::from)?;

        // Then merge
        let fetch_commit = {
            let local_branch =
                repo.find_branch(&branch_name, BranchType::Local).map_err(GitError::from)?;
            let upstream_oid = local_branch
                .upstream()
                .ok()
                .and_then(|branch| branch.get().target());
            let target_oid = match upstream_oid {
                Some(oid) => oid,
                None => {
                    let remote_ref = format!("refs/remotes/{}/{}", remote_name, branch_name);
                    if let Ok(reference) = repo.find_reference(&remote_ref) {
                        reference.target().ok_or_else(|| {
                            GitError::OperationFailed(
                                "Remote branch has no target".to_string(),
                            )
                        })?
                    } else {
                        let fetch_head = repo.find_reference("FETCH_HEAD").map_err(GitError::from)?;
                        fetch_head.target().ok_or_else(|| {
                            GitError::OperationFailed("FETCH_HEAD has no target".to_string())
                        })?
                    }
                }
            };
            repo.find_annotated_commit(target_oid).map_err(GitError::from)?
        };

        let analysis = repo.merge_analysis(&[&fetch_commit]).map_err(GitError::from)?;

        if analysis.0.is_up_to_date() {
            Ok("Already up to date".to_string())
        } else if analysis.0.is_fast_forward() {
            // Fast-forward merge
            let refname = format!("refs/heads/{}", branch_name);
            let mut reference = repo.find_reference(&refname).map_err(GitError::from)?;
            reference
                .set_target(fetch_commit.id(), "Fast-forward merge")
                .map_err(GitError::from)?;
            repo.set_head(&refname).map_err(GitError::from)?;
            repo.checkout_head(Some(git2::build::CheckoutBuilder::default().force()))
                .map_err(GitError::from)?;
            Ok("Fast-forwarded".to_string())
        } else if analysis.0.is_normal() {
            let head_commit = repo
                .head()
                .map_err(GitError::from)?
                .peel_to_commit()
                .map_err(GitError::from)?;
            let fetch_commit_obj = repo
                .find_commit(fetch_commit.id())
                .map_err(GitError::from)?;
            let mut index = repo
                .merge_commits(&head_commit, &fetch_commit_obj, None)
                .map_err(GitError::from)?;
            if index.has_conflicts() {
                return Err(GitError::OperationFailed(
                    "Merge conflicts detected - resolve them manually".to_string(),
                )
                .into());
            }
            let tree_oid = index.write_tree_to(&repo).map_err(GitError::from)?;
            let tree = repo.find_tree(tree_oid).map_err(GitError::from)?;
            let sig = get_signature(&repo)?;
            let message = format!(
                "Merge remote-tracking branch '{}/{}'",
                remote_name, branch_name
            );
            repo.commit(
                Some("HEAD"),
                &sig,
                &sig,
                &message,
                &tree,
                &[&head_commit, &fetch_commit_obj],
            )
            .map_err(GitError::from)?;
            index.write().map_err(GitError::from)?;
            repo.checkout_tree(&tree.as_object(), None).map_err(GitError::from)?;
            Ok("Merged".to_string())
        } else {
            Err(GitError::OperationFailed("Unsupported merge state".to_string()).into())
        }
    })
    .await
    .map_err(|e| GitError::TaskFailed(e.to_string()))?
}

#[tauri::command]
pub async fn git_fetch(repo_path: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let path = Path::new(&repo_path);
        let repo = Repository::discover(path).map_err(GitError::from)?;

        let mut remote = repo.find_remote("origin").map_err(GitError::from)?;
        let mut fetch_options = FetchOptions::new();
        fetch_options.remote_callbacks(remote_callbacks());
        remote
            .fetch(&[] as &[&str], Some(&mut fetch_options), None)
            .map_err(GitError::from)?;

        Ok("Fetched from origin".to_string())
    })
    .await
    .map_err(|e| GitError::TaskFailed(e.to_string()))?
}

// Branch operations
#[derive(Debug, Serialize, Deserialize)]
pub struct GitBranch {
    pub name: String,
    pub is_head: bool,
    pub is_remote: bool,
    pub has_upstream: bool,
}

#[tauri::command]
pub async fn git_list_branches(repo_path: String) -> Result<Vec<GitBranch>, String> {
    tokio::task::spawn_blocking(move || {
        let path = Path::new(&repo_path);
        let repo = Repository::discover(path).map_err(GitError::from)?;

        let mut branches = Vec::new();
        let current_branch = repo.head().ok().and_then(|h| h.shorthand().map(String::from));

        for branch in repo.branches(None).map_err(GitError::from)? {
            let (branch, branch_type) = branch.map_err(GitError::from)?;
            let name = branch
                .name()
                .map_err(GitError::from)?
                .ok_or_else(|| GitError::OperationFailed("Branch name is not UTF-8".to_string()))?;

            let is_remote = branch_type == BranchType::Remote;
            branches.push(GitBranch {
                name: name.to_string(),
                is_head: current_branch.as_ref().map(|c| c == name).unwrap_or(false),
                is_remote,
                has_upstream: !is_remote && branch.upstream().is_ok(),
            });
        }

        Ok(branches)
    })
    .await
    .map_err(|e| GitError::TaskFailed(e.to_string()))?
}

#[tauri::command]
pub async fn git_create_branch(
    repo_path: String,
    branch_name: String,
    from_branch: Option<String>,
) -> Result<(), String> {
    // Validate branch name before any git operations
    validate_branch_name(&branch_name)?;

    tokio::task::spawn_blocking(move || {
        let path = Path::new(&repo_path);
        let repo = Repository::discover(path).map_err(GitError::from)?;

        let source_commit = if let Some(from) = &from_branch {
            let (object, _) = repo.revparse_ext(from).map_err(GitError::from)?;
            object.peel_to_commit().map_err(GitError::from)?
        } else {
            let head = repo.head().map_err(GitError::from)?;
            head.peel_to_commit().map_err(GitError::from)?
        };

        repo.branch(&branch_name, &source_commit, false).map_err(GitError::from)?;

        Ok(())
    })
    .await
    .map_err(|e| GitError::TaskFailed(e.to_string()))?
}

#[tauri::command]
pub async fn git_checkout_branch(repo_path: String, branch_name: String) -> Result<(), String> {
    // Validate branch name before any git operations
    validate_branch_name(&branch_name)?;

    tokio::task::spawn_blocking(move || {
        let path = Path::new(&repo_path);
        let repo = Repository::discover(path).map_err(GitError::from)?;

        let (object, reference) = repo.revparse_ext(&branch_name).map_err(GitError::from)?;

        repo.checkout_tree(&object, None).map_err(GitError::from)?;

        match reference {
            Some(gref) => {
                repo.set_head(gref.name().ok_or_else(|| {
                    GitError::OperationFailed("Invalid reference name".to_string())
                })?)
            }
            None => repo.set_head_detached(object.id()),
        }
        .map_err(GitError::from)?;

        Ok(())
    })
    .await
    .map_err(|e| GitError::TaskFailed(e.to_string()))?
}

#[tauri::command]
pub async fn git_delete_branch(repo_path: String, branch_name: String) -> Result<(), String> {
    // Validate branch name before any git operations
    validate_branch_name(&branch_name)?;

    tokio::task::spawn_blocking(move || {
        let path = Path::new(&repo_path);
        let repo = Repository::discover(path).map_err(GitError::from)?;

        let mut branch =
            repo.find_branch(&branch_name, BranchType::Local).map_err(GitError::from)?;

        branch.delete().map_err(GitError::from)?;

        Ok(())
    })
    .await
    .map_err(|e| GitError::TaskFailed(e.to_string()))?
}

// Stash operations
#[tauri::command]
pub async fn git_stash_save(repo_path: String, message: Option<String>) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let path = Path::new(&repo_path);
        let mut repo = Repository::discover(path).map_err(GitError::from)?;

        // Get signature - fail if not configured (no silent fallback)
        let sig = get_signature(&repo)?;

        let stash_id = repo
            .stash_save(
                &sig,
                message.as_deref().unwrap_or("WIP on stash"),
                Some(git2::StashFlags::DEFAULT),
            )
            .map_err(GitError::from)?;

        Ok(stash_id.to_string())
    })
    .await
    .map_err(|e| GitError::TaskFailed(e.to_string()))?
}

#[derive(Debug, Serialize, Deserialize)]
pub struct GitStash {
    pub index: usize,
    pub message: String,
    pub oid: String,
}

#[tauri::command]
pub async fn git_stash_list(repo_path: String) -> Result<Vec<GitStash>, String> {
    tokio::task::spawn_blocking(move || {
        let path = Path::new(&repo_path);
        let mut repo = Repository::discover(path).map_err(GitError::from)?;

        let mut stashes = Vec::new();
        repo.stash_foreach(|index, message, oid| {
            stashes.push(GitStash { index, message: message.to_string(), oid: oid.to_string() });
            true
        })
        .map_err(GitError::from)?;

        Ok(stashes)
    })
    .await
    .map_err(|e| GitError::TaskFailed(e.to_string()))?
}

#[tauri::command]
pub async fn git_stash_pop(repo_path: String, index: usize) -> Result<(), String> {
    tokio::task::spawn_blocking(move || {
        let path = Path::new(&repo_path);
        let mut repo = Repository::discover(path).map_err(GitError::from)?;

        repo.stash_pop(index, None).map_err(GitError::from)?;

        Ok(())
    })
    .await
    .map_err(|e| GitError::TaskFailed(e.to_string()))?
}

#[tauri::command]
pub async fn git_stash_drop(repo_path: String, index: usize) -> Result<(), String> {
    tokio::task::spawn_blocking(move || {
        let path = Path::new(&repo_path);
        let mut repo = Repository::discover(path).map_err(GitError::from)?;

        repo.stash_drop(index).map_err(GitError::from)?;

        Ok(())
    })
    .await
    .map_err(|e| GitError::TaskFailed(e.to_string()))?
}

// Commit history operations
#[derive(Debug, Serialize, Deserialize)]
pub struct GitCommit {
    pub id: String,
    pub author: String,
    pub email: String,
    pub message: String,
    pub timestamp: i64,
    pub parent_ids: Vec<String>,
}

#[tauri::command]
pub async fn git_log(repo_path: String, limit: Option<usize>) -> Result<Vec<GitCommit>, String> {
    tokio::task::spawn_blocking(move || {
        let path = Path::new(&repo_path);
        let repo = Repository::discover(path).map_err(GitError::from)?;

        let mut revwalk = repo.revwalk().map_err(GitError::from)?;
        revwalk.push_head().map_err(GitError::from)?;
        revwalk.set_sorting(git2::Sort::TIME).map_err(GitError::from)?;

        let mut commits = Vec::new();
        let limit = limit.unwrap_or(100);

        for (i, oid) in revwalk.enumerate() {
            if i >= limit {
                break;
            }

            let oid = oid.map_err(GitError::from)?;
            let commit = repo.find_commit(oid).map_err(GitError::from)?;

            let author = commit.author();
            let parent_ids: Vec<String> = commit.parent_ids().map(|id| id.to_string()).collect();

            commits.push(GitCommit {
                id: commit.id().to_string(),
                author: author.name().unwrap_or("Unknown").to_string(),
                email: author.email().unwrap_or("").to_string(),
                message: commit.message().unwrap_or("").to_string(),
                timestamp: commit.time().seconds(),
                parent_ids,
            });
        }

        Ok(commits)
    })
    .await
    .map_err(|e| GitError::TaskFailed(e.to_string()))?
}

// Discard changes
#[tauri::command]
pub async fn git_discard_file(repo_path: String, file_path: String) -> Result<(), String> {
    // Validate file path before any git operations
    validate_file_path(&file_path)?;

    tokio::task::spawn_blocking(move || {
        let path = Path::new(&repo_path);
        let repo = Repository::discover(path).map_err(GitError::from)?;
        let workdir = repo.workdir().ok_or_else(|| {
            GitError::OperationFailed("Cannot discard files in a bare repository".to_string())
        })?;
        let relative_path = Path::new(&file_path);

        let index = repo.index().map_err(GitError::from)?;
        let tracked = index.get_path(relative_path, 0).is_some();

        if tracked {
            let mut checkout_builder = git2::build::CheckoutBuilder::new();
            checkout_builder.path(relative_path);
            checkout_builder.force();
            repo.checkout_index(None, Some(&mut checkout_builder)).map_err(GitError::from)?;
        } else {
            let full_path = workdir.join(relative_path);
            if full_path.is_dir() {
                std::fs::remove_dir_all(&full_path)
                    .map_err(|e| GitError::OperationFailed(e.to_string()))?;
            } else if full_path.exists() {
                std::fs::remove_file(&full_path)
                    .map_err(|e| GitError::OperationFailed(e.to_string()))?;
            }
        }

        Ok(())
    })
    .await
    .map_err(|e| GitError::TaskFailed(e.to_string()))?
}

#[tauri::command]
pub async fn git_discard_all(repo_path: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || {
        let path = Path::new(&repo_path);
        let repo = Repository::discover(path).map_err(GitError::from)?;

        let mut checkout_builder = git2::build::CheckoutBuilder::new();
        checkout_builder.force();
        checkout_builder.remove_untracked(true);

        repo.checkout_head(Some(&mut checkout_builder)).map_err(GitError::from)?;

        Ok(())
    })
    .await
    .map_err(|e| GitError::TaskFailed(e.to_string()))?
}

#[tauri::command]
pub async fn git_get_file_at_head(repo_path: String, file_path: String) -> Result<String, String> {
    validate_file_path(&file_path)?;
    tokio::task::spawn_blocking(move || {
        let repo = git2::Repository::open(&repo_path).map_err(|e| e.to_string())?;
        let head = repo.head().map_err(|e| e.to_string())?;
        let tree = head.peel_to_tree().map_err(|e| e.to_string())?;
        let normalized = file_path.replace('\\', "/");
        let entry = tree
            .get_path(std::path::Path::new(&normalized))
            .map_err(|e| e.to_string())?;
        let object = entry.to_object(&repo).map_err(|e| e.to_string())?;
        let blob = object.as_blob().ok_or_else(|| "Path is not a file".to_string())?;
        String::from_utf8(blob.content().to_vec()).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Task failed: {}", e))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_validate_file_path_valid() {
        assert!(validate_file_path("src/main.rs").is_ok());
        assert!(validate_file_path("file.txt").is_ok());
        assert!(validate_file_path("foo/bar/baz.rs").is_ok());
    }

    #[test]
    fn test_validate_file_path_absolute() {
        assert!(validate_file_path("/etc/passwd").is_err());
        assert!(validate_file_path("/home/user/file.txt").is_err());
    }

    #[test]
    fn test_validate_file_path_traversal() {
        assert!(validate_file_path("../secret.txt").is_err());
        assert!(validate_file_path("foo/../../../etc/passwd").is_err());
        assert!(validate_file_path("foo/bar/../../baz").is_err());
    }

    #[test]
    fn test_validate_file_path_empty() {
        assert!(validate_file_path("").is_err());
    }

    #[test]
    fn test_validate_branch_name_valid() {
        assert!(validate_branch_name("main").is_ok());
        assert!(validate_branch_name("feature/new-thing").is_ok());
        assert!(validate_branch_name("release-1.0").is_ok());
    }

    #[test]
    fn test_validate_branch_name_invalid() {
        assert!(validate_branch_name("").is_err());
        assert!(validate_branch_name("-starts-with-dash").is_err());
        assert!(validate_branch_name("branch.lock").is_err());
        assert!(validate_branch_name("branch..name").is_err());
        assert!(validate_branch_name("branch name").is_err());
        assert!(validate_branch_name("branch~name").is_err());
    }
    #[test]
    fn test_git_set_upstream_pushes_and_configures_tracking() {
        let origin_dir = tempfile::tempdir().unwrap();
        let repo_dir = tempfile::tempdir().unwrap();
        let bare_path = origin_dir.path().join("origin.git");
        Repository::init_bare(&bare_path).unwrap();

        let repo = Repository::init(repo_dir.path()).unwrap();
        {
            let mut config = repo.config().unwrap();
            config.set_str("user.name", "Tester").unwrap();
            config.set_str("user.email", "tester@example.com").unwrap();
        }
        repo.remote("origin", bare_path.to_str().unwrap()).unwrap();

        std::fs::write(repo_dir.path().join("README.md"), "hello\n").unwrap();
        let mut index = repo.index().unwrap();
        index.add_path(Path::new("README.md")).unwrap();
        index.write().unwrap();
        let tree_oid = index.write_tree().unwrap();
        let tree = repo.find_tree(tree_oid).unwrap();
        let sig = repo.signature().unwrap();
        let commit_oid = repo
            .commit(Some("HEAD"), &sig, &sig, "Initial commit", &tree, &[])
            .unwrap();
        let commit = repo.find_commit(commit_oid).unwrap();
        repo.branch("feature/test", &commit, false).unwrap();
        drop(tree);
        drop(commit);
        drop(repo);

        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let result = runtime.block_on(git_set_upstream(
            repo_dir.path().to_string_lossy().to_string(),
            Some("feature/test".to_string()),
        ));
        assert!(result.is_ok(), "git_set_upstream failed: {:?}", result);
        assert!(result.unwrap().contains("origin/feature/test"));

        let origin = Repository::open(&bare_path).unwrap();
        assert!(origin.find_reference("refs/heads/feature/test").is_ok());
        let repo = Repository::open(repo_dir.path()).unwrap();
        let branch = repo.find_branch("feature/test", BranchType::Local).unwrap();
        assert!(branch.upstream().is_ok());
        assert!(branch_has_upstream(&repo, "feature/test"));
    }

}
