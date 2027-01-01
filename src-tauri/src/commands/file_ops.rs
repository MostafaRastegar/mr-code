use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use ignore::WalkBuilder;
use mrcode_core::CoreError;
use mrcode_extension_host::PathValidator;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use std::sync::Arc;
use tokio::sync::RwLock;

#[derive(Debug, Serialize, Deserialize)]
pub struct FileNode {
    pub name: String,
    pub path: String,
    pub node_type: String,
    pub children: Option<Vec<FileNode>>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct FileSearchResult {
    pub name: String,
    pub path: String,
    pub node_type: String,
}

fn validate_path_sync(
    path: &str, validator: &PathValidator,
) -> Result<std::path::PathBuf, CoreError> {
    validator.validate_file_path(path).map_err(CoreError::PathResolution)
}

#[tauri::command]
pub async fn read_file(
    path: String, path_validator: tauri::State<'_, Arc<RwLock<PathValidator>>>,
) -> Result<String, String> {
    let validator = path_validator.read().await;
    let validated = validate_path_sync(&path, &validator).map_err(|e| e.to_string())?;
    let path_str = validated.to_string_lossy().to_string();
    drop(validator);
    tokio::task::spawn_blocking(move || {
        fs::read_to_string(&path_str).map_err(|e| PathValidator::sanitize_error(&format!("{}", e)))
    })
    .await
    .map_err(|e| format!("Task failed: {}", e))?
}

fn image_mime_for_path(path: &str) -> &'static str {
    let extension = Path::new(path)
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    match extension.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" | "jfif" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "avif" => "image/avif",
        "apng" => "image/apng",
        "tif" | "tiff" => "image/tiff",
        "svg" => "image/svg+xml",
        _ => "application/octet-stream",
    }
}

#[tauri::command]
pub async fn read_file_data_url(
    path: String, path_validator: tauri::State<'_, Arc<RwLock<PathValidator>>>,
) -> Result<String, String> {
    let validator = path_validator.read().await;
    let validated = validate_path_sync(&path, &validator).map_err(|e| e.to_string())?;
    let path_str = validated.to_string_lossy().to_string();
    drop(validator);
    let mime = image_mime_for_path(&path_str);
    tokio::task::spawn_blocking(move || {
        let bytes = fs::read(&path_str)
            .map_err(|e| PathValidator::sanitize_error(&format!("{}", e)))?;
        Ok(format!("data:{};base64,{}", mime, BASE64.encode(bytes)))
    })
    .await
    .map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn write_file(
    path: String, content: String, path_validator: tauri::State<'_, Arc<RwLock<PathValidator>>>,
) -> Result<(), String> {
    let validator = path_validator.read().await;
    let validated = validate_path_sync(&path, &validator).map_err(|e| e.to_string())?;
    let path_str = validated.to_string_lossy().to_string();
    drop(validator);
    tokio::task::spawn_blocking(move || {
        fs::write(&path_str, content).map_err(|e| PathValidator::sanitize_error(&format!("{}", e)))
    })
    .await
    .map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn list_directory(
    path: String, path_validator: tauri::State<'_, Arc<RwLock<PathValidator>>>,
) -> Result<Vec<String>, String> {
    let validator = path_validator.read().await;
    let validated = validate_path_sync(&path, &validator).map_err(|e| e.to_string())?;
    let path_str = validated.to_string_lossy().to_string();
    drop(validator);
    tokio::task::spawn_blocking(move || {
        let entries = fs::read_dir(&path_str)
            .map_err(|e| PathValidator::sanitize_error(&format!("{}", e)))?;
        let mut files = Vec::new();
        for entry in entries.flatten() {
            if let Some(name) = entry.file_name().to_str() {
                files.push(name.to_string());
            }
        }
        Ok(files)
    })
    .await
    .map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn read_directory_tree(
    path: String, max_depth: Option<u32>,
    path_validator: tauri::State<'_, Arc<RwLock<PathValidator>>>,
) -> Result<Vec<FileNode>, String> {
    let validator = path_validator.read().await;
    let validated = validate_path_sync(&path, &validator).map_err(|e| e.to_string())?;
    let path_str = validated.to_string_lossy().to_string();
    drop(validator);
    tokio::task::spawn_blocking(move || {
        let max_depth = max_depth.unwrap_or(3);
        read_dir_recursive(&path_str, 0, max_depth).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn read_directory(
    path: String, path_validator: tauri::State<'_, Arc<RwLock<PathValidator>>>,
) -> Result<Vec<FileNode>, String> {
    let validator = path_validator.read().await;
    let validated = validate_path_sync(&path, &validator).map_err(|e| e.to_string())?;
    let path_str = validated.to_string_lossy().to_string();
    drop(validator);
    tokio::task::spawn_blocking(move || {
        let entries = fs::read_dir(&path_str)
            .map_err(|e| PathValidator::sanitize_error(&format!("{}", e)))?;
        let mut nodes = Vec::new();
        for entry in entries.flatten() {
            let entry_path = entry.path();
            let path_str_inner = entry_path.to_string_lossy().to_string();
            if let Some(name) = entry.file_name().to_str() {
                if name == "node_modules" || name == "target" {
                    continue;
                }
                let is_dir = entry_path.is_dir();
                let node = FileNode {
                    name: name.to_string(),
                    path: path_str_inner,
                    node_type: if is_dir { "directory".to_string() } else { "file".to_string() },
                    children: None,
                };
                nodes.push(node);
            }
        }
        nodes.sort_by(|a, b| match (a.node_type.as_str(), b.node_type.as_str()) {
            ("directory", "file") => std::cmp::Ordering::Less,
            ("file", "directory") => std::cmp::Ordering::Greater,
            _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
        });
        Ok(nodes)
    })
    .await
    .map_err(|e| format!("Task failed: {}", e))?
}

fn read_dir_recursive(
    path: &str, current_depth: u32, max_depth: u32,
) -> Result<Vec<FileNode>, CoreError> {
    if current_depth >= max_depth {
        return Ok(Vec::new());
    }

    let entries = fs::read_dir(path).map_err(CoreError::from)?;

    let mut nodes = Vec::new();

    for entry in entries.flatten() {
        let entry_path = entry.path();
        let path_str = entry_path.to_string_lossy().to_string();

        if let Some(name) = entry.file_name().to_str() {
            if name == "node_modules" || name == "target" {
                continue;
            }

            let is_dir = entry.file_type().map(|ft| ft.is_dir()).unwrap_or(false);
            let node = FileNode {
                name: name.to_string(),
                path: path_str.clone(),
                node_type: if is_dir { "directory".to_string() } else { "file".to_string() },
                children: if is_dir {
                    Some(
                        read_dir_recursive(&path_str, current_depth + 1, max_depth)
                            .unwrap_or_default(),
                    )
                } else {
                    None
                },
            };

            nodes.push(node);
        }
    }

    nodes.sort_by(|a, b| match (a.node_type.as_str(), b.node_type.as_str()) {
        ("directory", "file") => std::cmp::Ordering::Less,
        ("file", "directory") => std::cmp::Ordering::Greater,
        _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
    });

    Ok(nodes)
}

#[tauri::command]
pub async fn get_file_language(path: String) -> Result<String, String> {
    let file_name = Path::new(&path)
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("")
        .to_lowercase();

    if file_name == "dockerfile"
        || file_name == "containerfile"
        || file_name.starts_with("dockerfile.")
        || file_name.starts_with("containerfile.")
        || file_name.ends_with(".dockerfile")
    {
        return Ok("dockerfile".to_string());
    }

    let extension = Path::new(&path)
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("")
        .to_lowercase();

    let language = match extension.as_str() {
        "rs" => "rust",
        "js" | "mjs" | "cjs" => "javascript",
        "jsx" => "javascriptreact",
        "ts" | "mts" | "cts" => "typescript",
        "tsx" => "typescriptreact",
        "py" | "pyw" => "python",
        "go" => "go",
        "java" => "java",
        "c" | "h" => "c",
        "cpp" | "cc" | "cxx" | "hpp" | "hh" | "hxx" => "cpp",
        "cs" => "csharp",
        "rb" => "ruby",
        "php" => "php",
        "swift" => "swift",
        "kt" => "kotlin",
        "scala" => "scala",
        "sh" | "bash" | "zsh" => "shell",
        "json" | "jsonc" => "json",
        "xml" => "xml",
        "svg" => "xml",
        "csv" | "tsv" => "csv",
        "html" | "htm" => "html",
        "css" => "css",
        "scss" | "sass" => "scss",
        "less" => "less",
        "md" | "markdown" => "markdown",
        "yaml" | "yml" => "yaml",
        "toml" => "ini",
        "sql" => "sql",
        _ => "plaintext",
    };

    Ok(language.to_string())
}

#[tauri::command]
pub async fn start_watching_file(app_handle: tauri::AppHandle, path: String) -> Result<(), String> {
    crate::watcher::watch_file(app_handle, path)
}

#[tauri::command]
pub async fn stop_watching_file(app_handle: tauri::AppHandle, path: String) -> Result<(), String> {
    crate::watcher::unwatch_file(app_handle, path)
}

#[tauri::command]
pub async fn watch_workspace_directory(
    app_handle: tauri::AppHandle,
    path: String,
) -> Result<(), String> {
    crate::watcher::watch_workspace(app_handle, path)
}

#[tauri::command]
pub async fn create_file(
    path: String, path_validator: tauri::State<'_, Arc<RwLock<PathValidator>>>,
) -> Result<(), String> {
    let validator = path_validator.read().await;
    let validated = validate_path_sync(&path, &validator).map_err(|e| e.to_string())?;
    let path_str = validated.to_string_lossy().to_string();
    drop(validator);
    tokio::task::spawn_blocking(move || {
        if Path::new(&path_str).exists() {
            return Err("File already exists".to_string());
        }
        if let Some(parent) = Path::new(&path_str).parent() {
            fs::create_dir_all(parent)
                .map_err(|e| PathValidator::sanitize_error(&format!("{}", e)))?;
        }
        fs::write(&path_str, "").map_err(|e| PathValidator::sanitize_error(&format!("{}", e)))
    })
    .await
    .map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn create_folder(
    path: String, path_validator: tauri::State<'_, Arc<RwLock<PathValidator>>>,
) -> Result<(), String> {
    let validator = path_validator.read().await;
    let validated = validate_path_sync(&path, &validator).map_err(|e| e.to_string())?;
    let path_str = validated.to_string_lossy().to_string();
    drop(validator);
    tokio::task::spawn_blocking(move || {
        if Path::new(&path_str).exists() {
            return Err("Folder already exists".to_string());
        }
        fs::create_dir_all(&path_str).map_err(|e| PathValidator::sanitize_error(&format!("{}", e)))
    })
    .await
    .map_err(|e| format!("Task failed: {}", e))?
}


fn copy_dir_recursive(source: &Path, destination: &Path) -> std::io::Result<()> {
    fs::create_dir_all(destination)?;
    for entry in fs::read_dir(source)? {
        let entry = entry?;
        let entry_type = entry.file_type()?;
        let target = destination.join(entry.file_name());
        if entry_type.is_dir() {
            copy_dir_recursive(&entry.path(), &target)?;
        } else {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

fn unique_copy_destination(directory: &Path, source: &Path) -> std::path::PathBuf {
    let name = source
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .unwrap_or_else(|| "copy".to_string());
    let initial = directory.join(&name);
    if !initial.exists() {
        return initial;
    }
    let path = Path::new(&name);
    let stem = path
        .file_stem()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_else(|| name.clone());
    let extension = path
        .extension()
        .map(|value| format!(".{}", value.to_string_lossy()))
        .unwrap_or_default();
    for index in 1..10_000 {
        let suffix = if index == 1 {
            " copy".to_string()
        } else {
            format!(" copy {index}")
        };
        let candidate = directory.join(format!("{stem}{suffix}{extension}"));
        if !candidate.exists() {
            return candidate;
        }
    }
    directory.join(format!("{stem} copy{extension}"))
}

#[tauri::command]
pub async fn copy_path(
    source: String, destination_directory: String,
    path_validator: tauri::State<'_, Arc<RwLock<PathValidator>>>,
) -> Result<String, String> {
    let validator = path_validator.read().await;
    let validated_source = validate_path_sync(&source, &validator).map_err(|e| e.to_string())?;
    let validated_destination =
        validate_path_sync(&destination_directory, &validator).map_err(|e| e.to_string())?;
    let source_str = validated_source.to_string_lossy().to_string();
    let destination_str = validated_destination.to_string_lossy().to_string();
    drop(validator);
    tokio::task::spawn_blocking(move || {
        let source_path = Path::new(&source_str);
        if !source_path.exists() {
            return Err("Source path does not exist".to_string());
        }
        let destination_dir = Path::new(&destination_str);
        if !destination_dir.is_dir() {
            return Err("Destination is not a directory".to_string());
        }
        if source_path.is_dir() && destination_dir.starts_with(source_path) {
            return Err("Cannot copy a folder into itself".to_string());
        }
        let destination = unique_copy_destination(destination_dir, source_path);
        if source_path.is_dir() {
            copy_dir_recursive(source_path, &destination)
                .map_err(|e| PathValidator::sanitize_error(&format!("{}", e)))?;
        } else {
            fs::copy(source_path, &destination)
                .map_err(|e| PathValidator::sanitize_error(&format!("{}", e)))?;
        }
        Ok(destination.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("Task failed: {}", e))?
}

fn move_entry(source_path: &Path, destination: &Path, overwrite: bool) -> Result<(), String> {
    if destination.exists() {
        if overwrite {
            if destination.is_dir() {
                fs::remove_dir_all(destination)
                    .map_err(|e| PathValidator::sanitize_error(&format!("{}", e)))?;
            } else {
                fs::remove_file(destination)
                    .map_err(|e| PathValidator::sanitize_error(&format!("{}", e)))?;
            }
        } else {
            return Err("Destination path already exists".to_string());
        }
    }
    match fs::rename(source_path, destination) {
        Ok(()) => Ok(()),
        Err(error) if error.raw_os_error() == Some(libc::EXDEV) => {
            if source_path.is_dir() {
                copy_dir_recursive(source_path, destination)
                    .map_err(|e| PathValidator::sanitize_error(&format!("{}", e)))?;
                fs::remove_dir_all(source_path)
                    .map_err(|e| PathValidator::sanitize_error(&format!("{}", e)))
            } else {
                fs::copy(source_path, destination)
                    .map_err(|e| PathValidator::sanitize_error(&format!("{}", e)))?;
                fs::remove_file(source_path)
                    .map_err(|e| PathValidator::sanitize_error(&format!("{}", e)))
            }
        }
        Err(error) => Err(PathValidator::sanitize_error(&format!("{}", error))),
    }
}

#[tauri::command]
pub async fn move_path(
    source: String, destination_directory: String, overwrite: Option<bool>,
    path_validator: tauri::State<'_, Arc<RwLock<PathValidator>>>,
) -> Result<String, String> {
    let validator = path_validator.read().await;
    let validated_source = validate_path_sync(&source, &validator).map_err(|e| e.to_string())?;
    let validated_destination =
        validate_path_sync(&destination_directory, &validator).map_err(|e| e.to_string())?;
    let source_str = validated_source.to_string_lossy().to_string();
    let destination_str = validated_destination.to_string_lossy().to_string();
    drop(validator);
    tokio::task::spawn_blocking(move || {
        let source_path = Path::new(&source_str);
        if !source_path.exists() {
            return Err("Source path does not exist".to_string());
        }
        let destination_dir = Path::new(&destination_str);
        if !destination_dir.is_dir() {
            return Err("Destination is not a directory".to_string());
        }
        let file_name = source_path
            .file_name()
            .ok_or_else(|| "Invalid source path".to_string())?;
        if source_path.is_dir() && destination_dir.starts_with(source_path) {
            return Err("Cannot move a folder into itself".to_string());
        }
        let destination = destination_dir.join(file_name);
        if source_path == destination {
            return Ok(destination.to_string_lossy().to_string());
        }
        move_entry(source_path, &destination, overwrite.unwrap_or(false))?;
        Ok(destination.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn trash_path(
    path: String, path_validator: tauri::State<'_, Arc<RwLock<PathValidator>>>,
) -> Result<String, String> {
    let validator = path_validator.read().await;
    let validated_source = validate_path_sync(&path, &validator).map_err(|e| e.to_string())?;
    let backup_dir = std::env::temp_dir().join("mrcode-trash");
    let backup_path = backup_dir.join(format!("item-{}", uuid::Uuid::new_v4()));
    let validated_backup =
        validate_path_sync(&backup_path.to_string_lossy(), &validator).map_err(|e| e.to_string())?;
    let source_str = validated_source.to_string_lossy().to_string();
    let backup_str = validated_backup.to_string_lossy().to_string();
    drop(validator);
    tokio::task::spawn_blocking(move || {
        let source_path = Path::new(&source_str);
        if !source_path.exists() {
            return Err("Path does not exist".to_string());
        }
        let backup_path = Path::new(&backup_str);
        if let Some(parent) = backup_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| PathValidator::sanitize_error(&format!("{}", e)))?;
        }
        move_entry(source_path, backup_path, false)?;
        Ok(backup_str)
    })
    .await
    .map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn restore_trash(
    backup_path: String, original_path: String,
    path_validator: tauri::State<'_, Arc<RwLock<PathValidator>>>,
) -> Result<(), String> {
    let validator = path_validator.read().await;
    let validated_backup =
        validate_path_sync(&backup_path, &validator).map_err(|e| e.to_string())?;
    let validated_original =
        validate_path_sync(&original_path, &validator).map_err(|e| e.to_string())?;
    let backup_str = validated_backup.to_string_lossy().to_string();
    let original_str = validated_original.to_string_lossy().to_string();
    drop(validator);
    tokio::task::spawn_blocking(move || {
        let backup_path = Path::new(&backup_str);
        if !backup_path.exists() {
            return Err("Backup does not exist".to_string());
        }
        let original_path = Path::new(&original_str);
        if original_path.exists() {
            return Err("Destination path already exists".to_string());
        }
        if let Some(parent) = original_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| PathValidator::sanitize_error(&format!("{}", e)))?;
        }
        move_entry(backup_path, original_path, false)
    })
    .await
    .map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn delete_file(
    path: String, path_validator: tauri::State<'_, Arc<RwLock<PathValidator>>>,
) -> Result<(), String> {
    let validator = path_validator.read().await;
    let validated = validate_path_sync(&path, &validator).map_err(|e| e.to_string())?;
    let path_str = validated.to_string_lossy().to_string();
    drop(validator);
    tokio::task::spawn_blocking(move || {
        if !Path::new(&path_str).exists() {
            return Err("File does not exist".to_string());
        }
        if Path::new(&path_str).is_dir() {
            return Err("Path is a directory, not a file".to_string());
        }
        fs::remove_file(&path_str).map_err(|e| PathValidator::sanitize_error(&format!("{}", e)))
    })
    .await
    .map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn delete_folder(
    path: String, path_validator: tauri::State<'_, Arc<RwLock<PathValidator>>>,
) -> Result<(), String> {
    let validator = path_validator.read().await;
    let validated = validate_path_sync(&path, &validator).map_err(|e| e.to_string())?;
    let path_str = validated.to_string_lossy().to_string();
    drop(validator);
    tokio::task::spawn_blocking(move || {
        if !Path::new(&path_str).exists() {
            return Err("Folder does not exist".to_string());
        }
        if !Path::new(&path_str).is_dir() {
            return Err("Path is not a directory".to_string());
        }
        fs::remove_dir_all(&path_str).map_err(|e| PathValidator::sanitize_error(&format!("{}", e)))
    })
    .await
    .map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn rename_path(
    old_path: String, new_path: String,
    path_validator: tauri::State<'_, Arc<RwLock<PathValidator>>>,
) -> Result<(), String> {
    let validator = path_validator.read().await;
    let validated_old = validate_path_sync(&old_path, &validator).map_err(|e| e.to_string())?;
    let validated_new = validate_path_sync(&new_path, &validator).map_err(|e| e.to_string())?;
    let old_str = validated_old.to_string_lossy().to_string();
    let new_str = validated_new.to_string_lossy().to_string();
    drop(validator);
    tokio::task::spawn_blocking(move || {
        if !Path::new(&old_str).exists() {
            return Err("Path does not exist".to_string());
        }
        if Path::new(&new_str).exists() {
            return Err("Destination path already exists".to_string());
        }
        fs::rename(&old_str, &new_str).map_err(|e| PathValidator::sanitize_error(&format!("{}", e)))
    })
    .await
    .map_err(|e| format!("Task failed: {}", e))?
}

fn reveal_path_in_file_manager(path: &Path) -> Result<(), String> {
    let directory = if path.is_dir() {
        path.to_path_buf()
    } else {
        path.parent()
            .map(Path::to_path_buf)
            .ok_or_else(|| "Unable to resolve containing folder".to_string())?
    };

    #[cfg(target_os = "linux")]
    let mut command = {
        let mut command = std::process::Command::new("xdg-open");
        command.arg(&directory);
        command
    };
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut command = std::process::Command::new("open");
        if path.is_dir() {
            command.arg(&directory);
        } else {
            command.arg("-R").arg(path);
        }
        command
    };
    #[cfg(target_os = "windows")]
    let mut command = {
        let mut command = std::process::Command::new("explorer");
        if path.is_dir() {
            command.arg(&directory);
        } else {
            command.arg(format!("/select,{}", path.to_string_lossy()));
        }
        command
    };
    #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
    {
        let _ = directory;
        return Err("Opening the file manager is not supported on this platform".to_string());
    }

    command
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Failed to open file manager: {}", e))
}

#[tauri::command]
pub async fn reveal_in_file_manager(
    path: String, path_validator: tauri::State<'_, Arc<RwLock<PathValidator>>>,
) -> Result<(), String> {
    let validator = path_validator.read().await;
    let validated = validate_path_sync(&path, &validator).map_err(|e| e.to_string())?;
    let path_str = validated.to_string_lossy().to_string();
    drop(validator);
    tokio::task::spawn_blocking(move || {
        let target = Path::new(&path_str);
        if !target.exists() {
            return Err("Path does not exist".to_string());
        }
        reveal_path_in_file_manager(target)
    })
    .await
    .map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn search_files(
    query: String, root_path: String, max_results: Option<usize>,
    path_validator: tauri::State<'_, Arc<RwLock<PathValidator>>>,
) -> Result<Vec<FileSearchResult>, String> {
    let validator = path_validator.read().await;
    let root = validate_path_sync(&root_path, &validator).map_err(|e| e.to_string())?;
    drop(validator);
    let root_str = root.to_string_lossy().to_string();
    let max = max_results.unwrap_or(100);
    let query_lower = query.to_lowercase();
    tokio::task::spawn_blocking(move || {
        let mut results = Vec::new();
        let walker = WalkBuilder::new(&root_str)
            .hidden(true)
            .git_ignore(true)
            .git_global(true)
            .git_exclude(true)
            .parents(true)
            .ignore(true)
            .filter_entry(|entry| {
                let name = entry.file_name().to_string_lossy();
                name != "node_modules" && name != "target"
            })
            .build();

        for entry in walker.flatten() {
            if results.len() >= max {
                break;
            }
            if entry.path() == Path::new(&root_str) {
                continue;
            }

            let name = entry.file_name().to_string_lossy().to_string();
            if !name.to_lowercase().contains(&query_lower) {
                continue;
            }

            let file_type = match entry.file_type() {
                Some(ft) => ft,
                None => continue,
            };

            results.push(FileSearchResult {
                name,
                path: entry.path().to_string_lossy().to_string(),
                node_type: if file_type.is_dir() {
                    "directory".to_string()
                } else {
                    "file".to_string()
                },
            });
        }

        Ok::<_, String>(results)
    })
    .await
    .map_err(|e| format!("Task failed: {}", e))?
}
