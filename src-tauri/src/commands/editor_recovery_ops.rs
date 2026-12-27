use mrcode_core::AppDirectories;
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::Write;
use std::path::PathBuf;
use tauri::State;
use uuid::Uuid;

fn recovery_dir(app_dirs: &AppDirectories) -> PathBuf {
    app_dirs.storage_dir.join("editor-recovery")
}

fn recovery_file(app_dirs: &AppDirectories, workspace_key: &str) -> PathBuf {
    let digest = Sha256::digest(workspace_key.as_bytes());
    let name: String = digest.iter().map(|byte| format!("{:02x}", byte)).collect();
    recovery_dir(app_dirs).join(format!("{name}.json"))
}

#[tauri::command]
pub async fn save_editor_recovery(
    workspace_key: String, payload: String, app_dirs: State<'_, AppDirectories>,
) -> Result<(), String> {
    let dir = recovery_dir(&app_dirs);
    let path = recovery_file(&app_dirs, &workspace_key);
    tokio::task::spawn_blocking(move || -> Result<(), String> {
        fs::create_dir_all(&dir)
            .map_err(|error| format!("Failed to create editor recovery directory: {error}"))?;
        let temp_path = dir.join(format!(".recovery-{}.tmp", Uuid::new_v4()));
        let write_result = (|| -> Result<(), String> {
            let mut file = File::create(&temp_path)
                .map_err(|error| format!("Failed to create editor recovery file: {error}"))?;
            file.write_all(payload.as_bytes())
                .map_err(|error| format!("Failed to write editor recovery file: {error}"))?;
            file.sync_all()
                .map_err(|error| format!("Failed to sync editor recovery file: {error}"))?;
            fs::rename(&temp_path, &path)
                .map_err(|error| format!("Failed to replace editor recovery file: {error}"))?;
            if let Ok(parent) = File::open(&dir) {
                let _ = parent.sync_all();
            }
            Ok(())
        })();
        if write_result.is_err() {
            let _ = fs::remove_file(&temp_path);
        }
        write_result
    })
    .await
    .map_err(|error| format!("Editor recovery save task failed: {error}"))?
}

#[tauri::command]
pub async fn load_editor_recovery(
    workspace_key: String, app_dirs: State<'_, AppDirectories>,
) -> Result<Option<String>, String> {
    let path = recovery_file(&app_dirs, &workspace_key);
    tokio::task::spawn_blocking(move || match fs::read_to_string(&path) {
        Ok(content) => Ok(Some(content)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("Failed to read editor recovery file: {error}")),
    })
    .await
    .map_err(|error| format!("Editor recovery load task failed: {error}"))?
}
