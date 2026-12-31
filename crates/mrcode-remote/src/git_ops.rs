use git2::{BranchType, DiffOptions, IndexAddOption, Repository, Signature, Status, StatusOptions};
use serde_json::{json, Value};
use std::path::{Component, Path};

fn arg_str(args: &Value, key: &str) -> Result<String, String> {
    args.get(key)
        .and_then(Value::as_str)
        .map(ToString::to_string)
        .ok_or_else(|| format!("Missing argument: {key}"))
}

fn opt_str(args: &Value, key: &str) -> Option<String> {
    args.get(key).and_then(Value::as_str).filter(|v| !v.is_empty()).map(ToString::to_string)
}

fn opt_usize(args: &Value, key: &str) -> Option<usize> {
    args.get(key).and_then(Value::as_u64).map(|v| v as usize)
}

fn validate_file_path(file_path: &str) -> Result<(), String> {
    let path = Path::new(file_path);
    if path.is_absolute() {
        return Err("Invalid file path: Absolute paths are not allowed".to_string());
    }
    for component in path.components() {
        match component {
            Component::ParentDir => {
                return Err("Invalid file path: Path traversal (..) is not allowed".to_string());
            }
            Component::Prefix(_) => {
                return Err("Invalid file path: Windows path prefixes are not allowed".to_string());
            }
            _ => {}
        }
    }
    if file_path.is_empty() {
        return Err("Invalid file path: Empty path is not allowed".to_string());
    }
    Ok(())
}

fn validate_branch_name(name: &str) -> Result<(), String> {
    let invalid_chars = [' ', '~', '^', ':', '?', '*', '[', '\\', '\x7f'];
    if name.is_empty() {
        return Err("Invalid file path: Branch name cannot be empty".to_string());
    }
    if name.starts_with('-') {
        return Err("Invalid file path: Branch name cannot start with '-'".to_string());
    }
    if name.ends_with(".lock") {
        return Err("Invalid file path: Branch name cannot end with '.lock'".to_string());
    }
    if name.contains("..") {
        return Err("Invalid file path: Branch name cannot contain '..'".to_string());
    }
    for ch in invalid_chars {
        if name.contains(ch) {
            return Err(format!("Invalid file path: Branch name cannot contain '{}'", ch));
        }
    }
    if name.chars().any(|c| c.is_control()) {
        return Err("Invalid file path: Branch name cannot contain control characters".to_string());
    }
    Ok(())
}

fn get_signature(repo: &Repository) -> Result<Signature<'static>, String> {
    repo.signature().map_err(|_| {
        "Git identity not configured. Please run: git config --global user.name \"Your Name\" && git config --global user.email \"your@email.com\"".to_string()
    })
}

fn status_string(status: Status) -> String {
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

fn ahead_behind(repo: &Repository, branch_name: &str) -> (usize, usize) {
    let Ok(local_branch) = repo.find_branch(branch_name, BranchType::Local) else {
        return (0, 0);
    };
    let Ok(upstream) = local_branch.upstream() else {
        return (0, 0);
    };
    let Some(local_oid) = local_branch.get().target() else {
        return (0, 0);
    };
    let Some(upstream_oid) = upstream.get().target() else {
        return (0, 0);
    };
    repo.graph_ahead_behind(local_oid, upstream_oid).unwrap_or((0, 0))
}

fn git_status(args: &Value) -> Result<Value, String> {
    let repo_path = arg_str(args, "repoPath")?;
    let repo = Repository::discover(Path::new(&repo_path)).map_err(|e| e.to_string())?;
    let head = repo.head().map_err(|e| e.to_string())?;
    let branch = head.shorthand().unwrap_or("HEAD").to_string();
    let mut opts = StatusOptions::new();
    opts.include_untracked(true).recurse_untracked_dirs(true);
    let statuses = repo.statuses(Some(&mut opts)).map_err(|e| e.to_string())?;
    let mut changes = Vec::new();
    for entry in statuses.iter() {
        let status = entry.status();
        let status_str = status_string(status);
        if status_str.is_empty() {
            continue;
        }
        changes.push(json!({
            "path": entry.path().unwrap_or(""),
            "status": status_str,
            "staged": is_staged(status),
        }));
    }
    let (ahead, behind) = ahead_behind(&repo, &branch);
    let has_upstream = repo
        .find_branch(&branch, BranchType::Local)
        .ok()
        .and_then(|local| local.upstream().ok())
        .is_some();
    Ok(json!({
        "branch": branch,
        "changes": changes,
        "ahead": ahead,
        "behind": behind,
        "has_upstream": has_upstream,
    }))
}

fn git_commit(args: &Value) -> Result<Value, String> {
    let repo_path = arg_str(args, "repoPath")?;
    let message = arg_str(args, "message")?;
    let repo = Repository::discover(Path::new(&repo_path)).map_err(|e| e.to_string())?;
    let sig = get_signature(&repo)?;
    let mut index = repo.index().map_err(|e| e.to_string())?;
    let tree_id = index.write_tree().map_err(|e| e.to_string())?;
    let tree = repo.find_tree(tree_id).map_err(|e| e.to_string())?;
    let parent = match repo.head() {
        Ok(head) => {
            let oid = head.target().ok_or_else(|| "HEAD has no target".to_string())?;
            Some(repo.find_commit(oid).map_err(|e| e.to_string())?)
        }
        Err(_) => None,
    };
    let oid = match parent {
        Some(parent) => repo.commit(Some("HEAD"), &sig, &sig, &message, &tree, &[&parent]),
        None => repo.commit(Some("HEAD"), &sig, &sig, &message, &tree, &[]),
    }
    .map_err(|e| e.to_string())?;
    Ok(Value::String(oid.to_string()))
}

fn git_stage_file(args: &Value, unstage: bool) -> Result<Value, String> {
    let repo_path = arg_str(args, "repoPath")?;
    let file_path = arg_str(args, "filePath")?;
    validate_file_path(&file_path)?;
    let repo = Repository::discover(Path::new(&repo_path)).map_err(|e| e.to_string())?;
    if unstage {
        let head = repo.head().map_err(|e| e.to_string())?;
        let head_commit = head.peel_to_commit().map_err(|e| e.to_string())?;
        repo.reset_default(Some(&head_commit.into_object()), [Path::new(&file_path)])
            .map_err(|e| e.to_string())?;
    } else {
        let mut index = repo.index().map_err(|e| e.to_string())?;
        let workdir = repo.workdir().map(Path::to_path_buf).unwrap_or_else(|| Path::new(&repo_path).to_path_buf());
        let full_path = workdir.join(&file_path);
        let index_path = Path::new(&file_path);
        if full_path.exists() {
            index.add_path(index_path).map_err(|e| e.to_string())?;
        } else if index.get_path(index_path, 0).is_some() {
            index.remove_path(index_path).map_err(|e| e.to_string())?;
        }
        index.write().map_err(|e| e.to_string())?;
    }
    Ok(Value::Null)
}

fn git_stage_all(args: &Value) -> Result<Value, String> {
    let repo_path = arg_str(args, "repoPath")?;
    let repo = Repository::discover(Path::new(&repo_path)).map_err(|e| e.to_string())?;
    let mut index = repo.index().map_err(|e| e.to_string())?;
    index.add_all(["*"].iter(), IndexAddOption::DEFAULT, None).map_err(|e| e.to_string())?;
    index.write().map_err(|e| e.to_string())?;
    Ok(Value::Null)
}

fn git_get_diff(args: &Value) -> Result<Value, String> {
    let repo_path = arg_str(args, "repoPath")?;
    let file_path = arg_str(args, "filePath")?;
    let staged = args.get("staged").and_then(Value::as_bool).unwrap_or(false);
    validate_file_path(&file_path)?;
    let repo = Repository::discover(Path::new(&repo_path)).map_err(|e| e.to_string())?;
    let mut diff_opts = DiffOptions::new();
    diff_opts.pathspec(&file_path);
    let diff = if staged {
        let head = repo.head().map_err(|e| e.to_string())?;
        let head_tree = head.peel_to_tree().map_err(|e| e.to_string())?;
        repo.diff_tree_to_index(Some(&head_tree), None, Some(&mut diff_opts))
    } else {
        repo.diff_index_to_workdir(None, Some(&mut diff_opts))
    }
    .map_err(|e| e.to_string())?;
    let stats = diff.stats().map_err(|e| e.to_string())?;
    let mut diff_text = String::new();
    diff.print(git2::DiffFormat::Patch, |_delta, _hunk, line| {
        diff_text.push_str(std::str::from_utf8(line.content()).unwrap_or(""));
        true
    })
    .map_err(|e| e.to_string())?;
    Ok(json!({
        "old_path": file_path,
        "new_path": file_path,
        "diff_text": diff_text,
        "additions": stats.insertions(),
        "deletions": stats.deletions(),
    }))
}

fn git_get_file_at_head(args: &Value) -> Result<Value, String> {
    let repo_path = arg_str(args, "repoPath")?;
    let file_path = arg_str(args, "filePath")?;
    validate_file_path(&file_path)?;
    let repo = Repository::discover(Path::new(&repo_path)).map_err(|e| e.to_string())?;
    let head = repo.head().map_err(|e| e.to_string())?;
    let tree = head.peel_to_tree().map_err(|e| e.to_string())?;
    let entry = tree.get_path(Path::new(&file_path)).map_err(|e| e.to_string())?;
    let object = entry.to_object(&repo).map_err(|e| e.to_string())?;
    let blob = object.as_blob().ok_or_else(|| "Path is not a file".to_string())?;
    Ok(Value::String(String::from_utf8_lossy(blob.content()).to_string()))
}

fn git_push(args: &Value) -> Result<Value, String> {
    let repo_path = arg_str(args, "repoPath")?;
    let repo = Repository::discover(Path::new(&repo_path)).map_err(|e| e.to_string())?;
    let head = repo.head().map_err(|e| e.to_string())?;
    let branch_name = head
        .shorthand()
        .ok_or_else(|| "Failed to get branch name".to_string())?
        .to_string();
    let mut remote = repo.find_remote("origin").map_err(|e| e.to_string())?;
    let refspec = format!("refs/heads/{}", branch_name);
    remote.push(&[&refspec], None).map_err(|e| e.to_string())?;
    Ok(Value::String(format!("Pushed to origin/{}", branch_name)))
}

fn git_set_upstream(args: &Value) -> Result<Value, String> {
    let repo_path = arg_str(args, "repoPath")?;
    let repo = Repository::discover(Path::new(&repo_path)).map_err(|e| e.to_string())?;
    let branch_name = match opt_str(args, "branchName") {
        Some(name) => name,
        None => repo
            .head()
            .map_err(|e| e.to_string())?
            .shorthand()
            .ok_or_else(|| "Failed to get branch name".to_string())?
            .to_string(),
    };
    validate_branch_name(&branch_name)?;
    let target_oid = {
        let local = repo.find_branch(&branch_name, BranchType::Local).map_err(|e| e.to_string())?;
        local
            .get()
            .target()
            .ok_or_else(|| "Branch has no commits to push".to_string())?
    };
    let mut remote = repo.find_remote("origin").map_err(|e| e.to_string())?;
    let refspec = format!("refs/heads/{0}:refs/heads/{0}", branch_name);
    remote.push(&[&refspec], None).map_err(|e| e.to_string())?;
    let remote_ref = format!("refs/remotes/origin/{}", branch_name);
    repo.reference(&remote_ref, target_oid, true, "Update upstream tracking reference")
        .map_err(|e| e.to_string())?;
    let mut local = repo.find_branch(&branch_name, BranchType::Local).map_err(|e| e.to_string())?;
    local
        .set_upstream(Some(&format!("origin/{}", branch_name)))
        .map_err(|e| e.to_string())?;
    Ok(Value::String(format!("Upstream set to origin/{}", branch_name)))
}

fn git_pull(args: &Value) -> Result<Value, String> {
    let repo_path = arg_str(args, "repoPath")?;
    let repo = Repository::discover(Path::new(&repo_path)).map_err(|e| e.to_string())?;
    let mut remote = repo.find_remote("origin").map_err(|e| e.to_string())?;
    remote.fetch(&[] as &[&str], None, None).map_err(|e| e.to_string())?;
    let fetch_head = repo.find_reference("FETCH_HEAD").map_err(|e| e.to_string())?;
    let fetch_commit = repo.reference_to_annotated_commit(&fetch_head).map_err(|e| e.to_string())?;
    let analysis = repo.merge_analysis(&[&fetch_commit]).map_err(|e| e.to_string())?;
    if analysis.0.is_up_to_date() {
        Ok(Value::String("Already up to date".to_string()))
    } else if analysis.0.is_fast_forward() {
        let refname = format!(
            "refs/heads/{}",
            repo.head().map_err(|e| e.to_string())?.shorthand().unwrap_or("master")
        );
        let mut reference = repo.find_reference(&refname).map_err(|e| e.to_string())?;
        reference.set_target(fetch_commit.id(), "Fast-forward merge").map_err(|e| e.to_string())?;
        repo.set_head(&refname).map_err(|e| e.to_string())?;
        repo.checkout_head(Some(git2::build::CheckoutBuilder::default().force()))
            .map_err(|e| e.to_string())?;
        Ok(Value::String("Fast-forwarded".to_string()))
    } else {
        Err("Merge required - not yet implemented".to_string())
    }
}

fn git_fetch(args: &Value) -> Result<Value, String> {
    let repo_path = arg_str(args, "repoPath")?;
    let repo = Repository::discover(Path::new(&repo_path)).map_err(|e| e.to_string())?;
    let mut remote = repo.find_remote("origin").map_err(|e| e.to_string())?;
    remote.fetch(&[] as &[&str], None, None).map_err(|e| e.to_string())?;
    Ok(Value::String("Fetched from origin".to_string()))
}

fn git_list_branches(args: &Value) -> Result<Value, String> {
    let repo_path = arg_str(args, "repoPath")?;
    let repo = Repository::discover(Path::new(&repo_path)).map_err(|e| e.to_string())?;
    let current_branch = repo.head().ok().and_then(|h| h.shorthand().map(String::from));
    let mut branches = Vec::new();
    for branch in repo.branches(None).map_err(|e| e.to_string())? {
        let (branch, branch_type) = branch.map_err(|e| e.to_string())?;
        let name = branch
            .name()
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "Branch name is not UTF-8".to_string())?;
        let is_remote = branch_type == BranchType::Remote;
        branches.push(json!({
            "name": name,
            "is_head": current_branch.as_ref().map(|c| c == name).unwrap_or(false),
            "is_remote": is_remote,
            "has_upstream": !is_remote && branch.upstream().is_ok(),
        }));
    }
    Ok(Value::Array(branches))
}

fn git_create_branch(args: &Value) -> Result<Value, String> {
    let repo_path = arg_str(args, "repoPath")?;
    let branch_name = arg_str(args, "branchName")?;
    validate_branch_name(&branch_name)?;
    let repo = Repository::discover(Path::new(&repo_path)).map_err(|e| e.to_string())?;
    let source_commit = if let Some(from) = args.get("fromBranch").and_then(|v| v.as_str()) {
        let (object, _) = repo.revparse_ext(from).map_err(|e| e.to_string())?;
        object.peel_to_commit().map_err(|e| e.to_string())?
    } else {
        let head = repo.head().map_err(|e| e.to_string())?;
        head.peel_to_commit().map_err(|e| e.to_string())?
    };
    repo.branch(&branch_name, &source_commit, false).map_err(|e| e.to_string())?;
    Ok(Value::Null)
}

fn git_checkout_branch(args: &Value) -> Result<Value, String> {
    let repo_path = arg_str(args, "repoPath")?;
    let branch_name = arg_str(args, "branchName")?;
    validate_branch_name(&branch_name)?;
    let repo = Repository::discover(Path::new(&repo_path)).map_err(|e| e.to_string())?;
    let (object, reference) = repo.revparse_ext(&branch_name).map_err(|e| e.to_string())?;
    repo.checkout_tree(&object, None).map_err(|e| e.to_string())?;
    match reference {
        Some(gref) => {
            repo.set_head(gref.name().ok_or_else(|| "Invalid reference name".to_string())?)
                .map_err(|e| e.to_string())?;
        }
        None => {
            repo.set_head_detached(object.id()).map_err(|e| e.to_string())?;
        }
    }
    Ok(Value::Null)
}

fn git_delete_branch(args: &Value) -> Result<Value, String> {
    let repo_path = arg_str(args, "repoPath")?;
    let branch_name = arg_str(args, "branchName")?;
    validate_branch_name(&branch_name)?;
    let repo = Repository::discover(Path::new(&repo_path)).map_err(|e| e.to_string())?;
    let mut branch = repo.find_branch(&branch_name, BranchType::Local).map_err(|e| e.to_string())?;
    branch.delete().map_err(|e| e.to_string())?;
    Ok(Value::Null)
}

fn git_log(args: &Value) -> Result<Value, String> {
    let repo_path = arg_str(args, "repoPath")?;
    let limit = opt_usize(args, "limit").unwrap_or(100);
    let repo = Repository::discover(Path::new(&repo_path)).map_err(|e| e.to_string())?;
    let mut revwalk = repo.revwalk().map_err(|e| e.to_string())?;
    revwalk.push_head().map_err(|e| e.to_string())?;
    revwalk.set_sorting(git2::Sort::TIME).map_err(|e| e.to_string())?;
    let mut commits = Vec::new();
    for (index, oid) in revwalk.enumerate() {
        if index >= limit {
            break;
        }
        let oid = oid.map_err(|e| e.to_string())?;
        let commit = repo.find_commit(oid).map_err(|e| e.to_string())?;
        let author = commit.author();
        let parent_ids: Vec<String> = commit.parent_ids().map(|id| id.to_string()).collect();
        commits.push(json!({
            "id": commit.id().to_string(),
            "author": author.name().unwrap_or("Unknown"),
            "email": author.email().unwrap_or(""),
            "message": commit.message().unwrap_or(""),
            "timestamp": commit.time().seconds(),
            "parent_ids": parent_ids,
        }));
    }
    Ok(Value::Array(commits))
}

fn git_discard_file(args: &Value) -> Result<Value, String> {
    let repo_path = arg_str(args, "repoPath")?;
    let file_path = arg_str(args, "filePath")?;
    validate_file_path(&file_path)?;
    let repo = Repository::discover(Path::new(&repo_path)).map_err(|e| e.to_string())?;
    let workdir = repo
        .workdir()
        .ok_or_else(|| "Cannot discard files in a bare repository".to_string())?;
    let relative_path = Path::new(&file_path);
    let index = repo.index().map_err(|e| e.to_string())?;
    let tracked = index.get_path(relative_path, 0).is_some();
    if tracked {
        let mut builder = git2::build::CheckoutBuilder::new();
        builder.path(relative_path);
        builder.force();
        repo.checkout_index(None, Some(&mut builder)).map_err(|e| e.to_string())?;
    } else {
        let full_path = workdir.join(relative_path);
        if full_path.is_dir() {
            std::fs::remove_dir_all(&full_path).map_err(|e| e.to_string())?;
        } else if full_path.exists() {
            std::fs::remove_file(&full_path).map_err(|e| e.to_string())?;
        }
    }
    Ok(Value::Null)
}

fn git_discard_all(args: &Value) -> Result<Value, String> {
    let repo_path = arg_str(args, "repoPath")?;
    let repo = Repository::discover(Path::new(&repo_path)).map_err(|e| e.to_string())?;
    let mut builder = git2::build::CheckoutBuilder::new();
    builder.force().remove_untracked(true);
    repo.checkout_head(Some(&mut builder)).map_err(|e| e.to_string())?;
    Ok(Value::Null)
}

fn git_stash_save(args: &Value) -> Result<Value, String> {
    let repo_path = arg_str(args, "repoPath")?;
    let message = opt_str(args, "message").unwrap_or_else(|| "WIP on stash".to_string());
    let mut repo = Repository::discover(Path::new(&repo_path)).map_err(|e| e.to_string())?;
    let sig = get_signature(&repo)?;
    let oid = repo
        .stash_save(&sig, &message, Some(git2::StashFlags::DEFAULT))
        .map_err(|e| e.to_string())?;
    Ok(Value::String(oid.to_string()))
}

fn git_stash_list(args: &Value) -> Result<Value, String> {
    let repo_path = arg_str(args, "repoPath")?;
    let mut repo = Repository::discover(Path::new(&repo_path)).map_err(|e| e.to_string())?;
    let mut stashes = Vec::new();
    repo.stash_foreach(|index, message, oid| {
        stashes.push(json!({ "index": index, "message": message, "oid": oid.to_string() }));
        true
    })
    .map_err(|e| e.to_string())?;
    Ok(Value::Array(stashes))
}

fn git_stash_pop(args: &Value) -> Result<Value, String> {
    let repo_path = arg_str(args, "repoPath")?;
    let index = opt_usize(args, "index").unwrap_or(0);
    let mut repo = Repository::discover(Path::new(&repo_path)).map_err(|e| e.to_string())?;
    repo.stash_pop(index, None).map_err(|e| e.to_string())?;
    Ok(Value::Null)
}

fn git_stash_drop(args: &Value) -> Result<Value, String> {
    let repo_path = arg_str(args, "repoPath")?;
    let index = opt_usize(args, "index").unwrap_or(0);
    let mut repo = Repository::discover(Path::new(&repo_path)).map_err(|e| e.to_string())?;
    repo.stash_drop(index).map_err(|e| e.to_string())?;
    Ok(Value::Null)
}

pub fn dispatch(command: &str, args: &Value) -> Result<Value, String> {
    match command {
        "git_status" => git_status(args),
        "git_commit" => git_commit(args),
        "git_stage_file" => git_stage_file(args, false),
        "git_unstage_file" => git_stage_file(args, true),
        "git_stage_all" => git_stage_all(args),
        "git_get_diff" => git_get_diff(args),
        "git_get_file_at_head" => git_get_file_at_head(args),
        "git_push" => git_push(args),
        "git_set_upstream" => git_set_upstream(args),
        "git_pull" => git_pull(args),
        "git_fetch" => git_fetch(args),
        "git_list_branches" => git_list_branches(args),
        "git_create_branch" => git_create_branch(args),
        "git_checkout_branch" => git_checkout_branch(args),
        "git_delete_branch" => git_delete_branch(args),
        "git_log" => git_log(args),
        "git_discard_file" => git_discard_file(args),
        "git_discard_all" => git_discard_all(args),
        "git_stash_save" => git_stash_save(args),
        "git_stash_list" => git_stash_list(args),
        "git_stash_pop" => git_stash_pop(args),
        "git_stash_drop" => git_stash_drop(args),
        _ => Err(format!("Unknown git command: {command}")),
    }
}
