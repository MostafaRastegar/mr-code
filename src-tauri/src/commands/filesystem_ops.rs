use super::filesystem_registry::*;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use mrcode_core::CoreError;
use mrcode_extension_host::PathValidator;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::SystemTime;
use tauri::State;
use tokio::sync::RwLock;
use tracing::info;

const FILE_IO_TIMEOUT_SECS: u64 = 30;
const MAX_READ_FILE_SIZE: u64 = 50 * 1024 * 1024;
const MAX_WRITE_FILE_SIZE: usize = 100 * 1024 * 1024;

type SharedPathValidator = Arc<RwLock<PathValidator>>;

async fn run_validated<T, F>(
    path_validator: &SharedPathValidator, uri: String, op: F,
) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce(PathBuf) -> Result<T, String> + Send + 'static,
{
    let validator = path_validator.read().await.clone();
    tokio::time::timeout(
        std::time::Duration::from_secs(FILE_IO_TIMEOUT_SECS),
        tokio::task::spawn_blocking(move || {
            let validated = validator
                .validate_path(&uri)
                .map_err(|e| format!("NoPermissions: {}", PathValidator::sanitize_error(&e)))?;
            op(validated)
        }),
    )
    .await
    .map_err(|_| "Unavailable: File operation timed out".to_string())?
    .map_err(|e| format!("Unavailable: {}", e))?
}

/// Read file as binary
#[tauri::command]
pub async fn fs_read_file(
    uri: String, path_validator: State<'_, SharedPathValidator>,
) -> Result<String, String> {
    run_validated(path_validator.inner(), uri, |path| {
        let metadata = fs::metadata(&path).map_err(|e| CoreError::from(e).to_string())?;
        if metadata.len() > MAX_READ_FILE_SIZE {
            return Err("Unavailable: File too large to read".to_string());
        }
        let bytes = fs::read(&path).map_err(|e| CoreError::from(e).to_string())?;
        Ok(BASE64.encode(bytes))
    })
    .await
}

/// Write file as binary
#[tauri::command]
pub async fn fs_write_file(
    uri: String, content: String, path_validator: State<'_, SharedPathValidator>,
) -> Result<(), String> {
    run_validated(path_validator.inner(), uri, move |path| {
        let bytes = BASE64
            .decode(content)
            .map_err(|e| format!("Unavailable: Invalid base64 content: {}", e))?;
        if bytes.len() > MAX_WRITE_FILE_SIZE {
            return Err("Unavailable: File content exceeds maximum allowed size".to_string());
        }
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| CoreError::from(e).to_string())?;
        }
        fs::write(&path, bytes).map_err(|e| CoreError::from(e).to_string())
    })
    .await
}

/// Get file stat information
#[tauri::command]
pub async fn fs_stat(
    uri: String, path_validator: State<'_, SharedPathValidator>,
) -> Result<FileStat, String> {
    let uri_for_stat = uri.clone();
    run_validated(path_validator.inner(), uri, move |path| {
        let metadata = fs::metadata(&path).map_err(|e| CoreError::from(e).to_string())?;
        let file_type = if metadata.is_dir() {
            FileType::Directory
        } else if metadata.file_type().is_symlink() {
            FileType::SymbolicLink
        } else if metadata.is_file() {
            FileType::File
        } else {
            FileType::Unknown
        };

        let ctime = metadata
            .created()
            .unwrap_or(SystemTime::UNIX_EPOCH)
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();

        let mtime = metadata
            .modified()
            .unwrap_or(SystemTime::UNIX_EPOCH)
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();

        let size = metadata.len();

        #[cfg(unix)]
        let permissions = {
            use std::os::unix::fs::PermissionsExt;
            Some(metadata.permissions().mode())
        };

        #[cfg(not(unix))]
        let permissions = None;

        Ok(FileStat {
            uri: uri_for_stat,
            file_type,
            ctime,
            mtime,
            size,
            permissions,
        })
    })
    .await
}

/// Read directory contents
#[tauri::command]
pub async fn fs_read_directory(
    uri: String, path_validator: State<'_, SharedPathValidator>,
) -> Result<Vec<DirectoryEntry>, String> {
    run_validated(path_validator.inner(), uri, |path| {
        let entries = fs::read_dir(&path).map_err(|e| CoreError::from(e).to_string())?;

        let mut result = Vec::new();

        for entry in entries {
            let entry = entry.map_err(|e| CoreError::from(e).to_string())?;
            let file_type = match entry.file_type() {
                Ok(ft) if ft.is_dir() => FileType::Directory,
                Ok(ft) if ft.is_symlink() => FileType::SymbolicLink,
                Ok(ft) if ft.is_file() => FileType::File,
                _ => FileType::Unknown,
            };

            result.push(DirectoryEntry {
                name: entry.file_name().to_string_lossy().to_string(),
                file_type,
            });
        }

        result.sort_by(|a, b| a.name.cmp(&b.name));

        Ok(result)
    })
    .await
}

/// Create directory
#[tauri::command]
pub async fn fs_create_directory(
    uri: String, path_validator: State<'_, SharedPathValidator>,
) -> Result<(), String> {
    run_validated(path_validator.inner(), uri, |path| {
        fs::create_dir_all(&path).map_err(|e| CoreError::from(e).to_string())
    })
    .await
}

/// Delete file or directory
#[tauri::command]
pub async fn fs_delete(
    uri: String, recursive: bool, path_validator: State<'_, SharedPathValidator>,
) -> Result<(), String> {
    run_validated(path_validator.inner(), uri, move |path| {
        let metadata = fs::metadata(&path).map_err(|e| CoreError::from(e).to_string())?;

        if metadata.is_dir() {
            if recursive {
                fs::remove_dir_all(&path).map_err(|e| CoreError::from(e).to_string())
            } else {
                fs::remove_dir(&path).map_err(|e| CoreError::from(e).to_string())
            }
        } else {
            fs::remove_file(&path).map_err(|e| CoreError::from(e).to_string())
        }
    })
    .await
}

/// Rename file or directory
#[tauri::command]
pub async fn fs_rename(
    old_uri: String, new_uri: String, path_validator: State<'_, SharedPathValidator>,
) -> Result<(), String> {
    let validator = path_validator.read().await.clone();
    tokio::time::timeout(
        std::time::Duration::from_secs(FILE_IO_TIMEOUT_SECS),
        tokio::task::spawn_blocking(move || {
            let old_path = validator
                .validate_path(&old_uri)
                .map_err(|e| format!("NoPermissions: {}", PathValidator::sanitize_error(&e)))?;
            let new_path = validator
                .validate_path(&new_uri)
                .map_err(|e| format!("NoPermissions: {}", PathValidator::sanitize_error(&e)))?;
            if let Some(parent) = new_path.parent() {
                fs::create_dir_all(parent).map_err(|e| CoreError::from(e).to_string())?;
            }
            fs::rename(&old_path, &new_path).map_err(|e| CoreError::from(e).to_string())
        }),
    )
    .await
    .map_err(|_| "Unavailable: File rename timed out".to_string())?
    .map_err(|e| format!("Unavailable: {}", e))?
}

/// Copy file or directory
#[tauri::command]
pub async fn fs_copy(
    source_uri: String, destination_uri: String, path_validator: State<'_, SharedPathValidator>,
) -> Result<(), String> {
    let validator = path_validator.read().await.clone();
    tokio::time::timeout(
        std::time::Duration::from_secs(FILE_IO_TIMEOUT_SECS),
        tokio::task::spawn_blocking(move || {
            let source = validator
                .validate_path(&source_uri)
                .map_err(|e| format!("NoPermissions: {}", PathValidator::sanitize_error(&e)))?;
            let destination = validator
                .validate_path(&destination_uri)
                .map_err(|e| format!("NoPermissions: {}", PathValidator::sanitize_error(&e)))?;

            let metadata = fs::metadata(&source).map_err(|e| CoreError::from(e).to_string())?;

            if metadata.is_dir() {
                copy_dir_recursive(&source, &destination).map_err(|e| e.to_string())
            } else {
                if let Some(parent) = destination.parent() {
                    fs::create_dir_all(parent).map_err(|e| CoreError::from(e).to_string())?;
                }
                fs::copy(&source, &destination).map_err(|e| CoreError::from(e).to_string())?;
                Ok(())
            }
        }),
    )
    .await
    .map_err(|_| "Unavailable: File copy timed out".to_string())?
    .map_err(|e| format!("Unavailable: {}", e))?
}

/// Register file system provider
#[tauri::command]
pub async fn register_file_system_provider(
    provider: FileSystemProvider, registry: State<'_, FileSystemRegistry>,
) -> Result<String, String> {
    registry.register_file_system_provider(provider).map_err(|e| e.to_string())
}

/// Unregister file system provider
#[tauri::command]
pub async fn unregister_file_system_provider(
    scheme: String, registry: State<'_, FileSystemRegistry>,
) -> Result<(), String> {
    registry.unregister_file_system_provider(&scheme).map_err(|e| e.to_string())
}

/// Get file system provider
#[tauri::command]
pub async fn get_file_system_provider(
    scheme: String, registry: State<'_, FileSystemRegistry>,
) -> Result<FileSystemProvider, String> {
    registry.get_file_system_provider(&scheme).map_err(|e| e.to_string())
}

/// Get all file system providers
#[tauri::command]
pub async fn get_all_file_system_providers(
    registry: State<'_, FileSystemRegistry>,
) -> Result<Vec<FileSystemProvider>, String> {
    Ok(registry.get_all_file_system_providers())
}

/// Create file watcher
#[tauri::command]
pub async fn create_file_watcher(
    watcher: FileWatcher, registry: State<'_, FileSystemRegistry>,
) -> Result<String, String> {
    registry.create_file_watcher(watcher).map_err(|e| e.to_string())
}

/// Dispose file watcher
#[tauri::command]
pub async fn dispose_file_watcher(
    watcher_id: String, registry: State<'_, FileSystemRegistry>,
) -> Result<(), String> {
    registry.dispose_file_watcher(&watcher_id).map_err(|e| e.to_string())
}

/// Get file watcher
#[tauri::command]
pub async fn get_file_watcher(
    watcher_id: String, registry: State<'_, FileSystemRegistry>,
) -> Result<FileWatcher, String> {
    registry.get_file_watcher(&watcher_id).map_err(|e| e.to_string())
}

/// Get all file watchers
#[tauri::command]
pub async fn get_all_file_watchers(
    registry: State<'_, FileSystemRegistry>,
) -> Result<Vec<FileWatcher>, String> {
    Ok(registry.get_all_file_watchers())
}

/// Apply workspace edit
#[tauri::command]
pub async fn apply_workspace_edit(
    edit: WorkspaceEdit, registry: State<'_, FileSystemRegistry>,
    path_validator: State<'_, SharedPathValidator>,
) -> Result<(), String> {
    for file_edit in edit.edits {
        match file_edit {
            FileEdit::CreateFile { uri, options } => {
                let uri_for_op = uri.clone();
                run_validated(path_validator.inner(), uri_for_op.clone(), move |path| {
                    if path.exists() {
                        if let Some(opts) = options {
                            if opts.ignore_if_exists {
                                return Ok(());
                            }
                            if !opts.overwrite {
                                return Err(CoreError::Config(format!(
                                    "File already exists: {}",
                                    uri_for_op
                                ))
                                .to_string());
                            }
                        } else {
                            return Err(CoreError::Config(format!(
                                "File already exists: {}",
                                uri_for_op
                            ))
                            .to_string());
                        }
                    }

                    if let Some(parent) = path.parent() {
                        fs::create_dir_all(parent).map_err(|e| CoreError::from(e).to_string())?;
                    }

                    fs::write(&path, b"").map_err(|e| CoreError::from(e).to_string())
                })
                .await?;

                registry
                    .emit_file_change_event(FileChangeEvent {
                        uri,
                        change_type: FileChangeType::Created,
                    })
                    .map_err(|e| e.to_string())?;
            }
            FileEdit::DeleteFile { uri, options } => {
                let uri_for_op = uri.clone();
                let existed = run_validated(path_validator.inner(), uri_for_op.clone(), move |path| {
                    if !path.exists() {
                        if let Some(opts) = &options {
                            if opts.ignore_if_not_exists {
                                return Ok(false);
                            }
                        }
                        return Err(
                            CoreError::PathResolution(format!("File not found: {}", uri_for_op))
                                .to_string(),
                        );
                    }

                    let recursive = options.as_ref().map(|o| o.recursive).unwrap_or(false);
                    let metadata =
                        fs::metadata(&path).map_err(|e| CoreError::from(e).to_string())?;

                    if metadata.is_dir() {
                        if recursive {
                            fs::remove_dir_all(&path).map_err(|e| CoreError::from(e).to_string())?;
                        } else {
                            fs::remove_dir(&path).map_err(|e| CoreError::from(e).to_string())?;
                        }
                    } else {
                        fs::remove_file(&path).map_err(|e| CoreError::from(e).to_string())?;
                    }
                    Ok(true)
                })
                .await?;

                if existed {
                    registry
                        .emit_file_change_event(FileChangeEvent {
                            uri,
                            change_type: FileChangeType::Deleted,
                        })
                        .map_err(|e| e.to_string())?;
                }
            }
            FileEdit::RenameFile { old_uri, new_uri, options } => {
                let validator = path_validator.read().await.clone();
                let old_uri_for_op = old_uri.clone();
                let new_uri_for_op = new_uri.clone();
                tokio::time::timeout(
                    std::time::Duration::from_secs(FILE_IO_TIMEOUT_SECS),
                    tokio::task::spawn_blocking(move || {
                        let old_path = validator
                            .validate_path(&old_uri_for_op)
                            .map_err(|e| format!("NoPermissions: {}", PathValidator::sanitize_error(&e)))?;
                        let new_path = validator
                            .validate_path(&new_uri_for_op)
                            .map_err(|e| format!("NoPermissions: {}", PathValidator::sanitize_error(&e)))?;

                        if new_path.exists() {
                            if let Some(opts) = options {
                                if !opts.overwrite {
                                    return Err(CoreError::Config(format!(
                                        "File already exists: {}",
                                        new_uri_for_op
                                    ))
                                    .to_string());
                                }
                            } else {
                                return Err(CoreError::Config(format!(
                                    "File already exists: {}",
                                    new_uri_for_op
                                ))
                                .to_string());
                            }
                        }

                        if let Some(parent) = new_path.parent() {
                            fs::create_dir_all(parent).map_err(|e| CoreError::from(e).to_string())?;
                        }

                        fs::rename(&old_path, &new_path).map_err(|e| CoreError::from(e).to_string())
                    }),
                )
                .await
                .map_err(|_| "Unavailable: File rename timed out".to_string())?
                .map_err(|e| format!("Unavailable: {}", e))??;

                registry
                    .emit_file_change_event(FileChangeEvent {
                        uri: old_uri,
                        change_type: FileChangeType::Deleted,
                    })
                    .map_err(|e| e.to_string())?;

                registry
                    .emit_file_change_event(FileChangeEvent {
                        uri: new_uri,
                        change_type: FileChangeType::Created,
                    })
                    .map_err(|e| e.to_string())?;
            }
            FileEdit::TextEdit { uri, edits } => {
                info!("Text edit requested for {}: {} edit(s)", uri, edits.len());

                registry
                    .emit_file_change_event(FileChangeEvent {
                        uri,
                        change_type: FileChangeType::Changed,
                    })
                    .map_err(|e| e.to_string())?;
            }
        }
    }

    Ok(())
}

/// Clear file system data for owner
#[tauri::command]
pub async fn clear_filesystem_data(
    owner: String, registry: State<'_, FileSystemRegistry>,
) -> Result<(), String> {
    registry.clear_filesystem_data(&owner);
    Ok(())
}

fn copy_dir_recursive(source: &Path, destination: &Path) -> Result<(), CoreError> {
    fs::create_dir_all(destination).map_err(CoreError::from)?;

    for entry in fs::read_dir(source).map_err(CoreError::from)? {
        let entry = entry.map_err(CoreError::from)?;
        let source_path = entry.path();
        let dest_path = destination.join(entry.file_name());

        let file_type = entry.file_type().map_err(CoreError::from)?;

        if file_type.is_dir() {
            copy_dir_recursive(&source_path, &dest_path)?;
        } else {
            fs::copy(&source_path, &dest_path).map_err(CoreError::from)?;
        }
    }

    Ok(())
}
