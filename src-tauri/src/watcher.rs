use notify::event::ModifyKind;
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use std::path::Path;
use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use tracing::{error, warn};

#[derive(Debug, Clone, Serialize)]
pub struct FileChangeEvent {
    pub path: String,
    pub event_type: String,
}

pub struct FileWatcherState {
    pub watchers: Arc<Mutex<HashMap<String, RecommendedWatcher>>>,
}

impl FileWatcherState {
    pub fn new() -> Self {
        Self { watchers: Arc::new(Mutex::new(HashMap::new())) }
    }
}

pub fn watch_file(app_handle: AppHandle, file_path: String) -> Result<(), String> {
    let path = PathBuf::from(&file_path);

    let app_handle_clone = app_handle.clone();
    let file_path_clone = file_path.clone();
    let last_emit = Arc::new(Mutex::new(Instant::now() - Duration::from_secs(1)));

    let mut watcher = notify::recommended_watcher(move |res: Result<Event, notify::Error>| {
        match res {
            Ok(event) => {
                if matches!(event.kind, EventKind::Modify(_)) {
                    let should_emit = {
                        let mut last = last_emit.lock().unwrap_or_else(|e| {
                            warn!("watcher debounce lock poisoned, recovering: {}", e);
                            e.into_inner()
                        });
                        if last.elapsed() >= Duration::from_millis(100) {
                            *last = Instant::now();
                            true
                        } else {
                            false
                        }
                    };
                    if should_emit {
                        let change_event = FileChangeEvent {
                            path: file_path_clone.clone(),
                            event_type: "modified".to_string(),
                        };
                        let _ = app_handle_clone.emit("file-changed", change_event);
                    }
                }
            }
            Err(e) => error!("File watch error: {:?}", e),
        }
    })
    .map_err(|e| format!("Failed to create watcher: {}", e))?;

    // Watch the file
    watcher
        .watch(&path, RecursiveMode::NonRecursive)
        .map_err(|e| format!("Failed to watch file: {}", e))?;

    // Store watcher in state
    let state: tauri::State<FileWatcherState> = app_handle.state();
    let mut watchers = state.watchers.lock().unwrap_or_else(|e| {
        warn!("watchers lock poisoned, recovering: {}", e);
        e.into_inner()
    });
    watchers.insert(file_path.clone(), watcher);

    Ok(())
}

pub fn unwatch_file(app_handle: AppHandle, file_path: String) -> Result<(), String> {
    let state: tauri::State<FileWatcherState> = app_handle.state();
    let mut watchers = state.watchers.lock().unwrap_or_else(|e| {
        warn!("watchers lock poisoned, recovering: {}", e);
        e.into_inner()
    });

    if let Some(_watcher) = watchers.remove(&file_path) {
        // Watcher will be dropped automatically, stopping the watch
        Ok(())
    } else {
        Err("File not being watched".to_string())
    }
}

const WORKSPACE_WATCHER_KEY: &str = "__workspace__";

pub fn watch_workspace(app_handle: AppHandle, root_path: String) -> Result<(), String> {
    // A new workspace root replaces any previously watched root.
    {
        let state: tauri::State<FileWatcherState> = app_handle.state();
        let mut watchers = state.watchers.lock().unwrap_or_else(|e| {
            warn!("watchers lock poisoned, recovering: {}", e);
            e.into_inner()
        });
        watchers.remove(WORKSPACE_WATCHER_KEY);
    }

    let app_handle_clone = app_handle.clone();
    let last_emit = Arc::new(Mutex::new(Instant::now() - Duration::from_secs(1)));

    let mut watcher = notify::recommended_watcher(
        move |res: Result<Event, notify::Error>| {
            match res {
                Ok(event) => {
                    let event_type = match event.kind {
                        EventKind::Create(_) => "created",
                        EventKind::Remove(_) => "removed",
                        EventKind::Modify(ModifyKind::Name(_)) => "renamed",
                        EventKind::Modify(_) => "modified",
                        _ => return,
                    };
                    let should_emit = {
                        let mut last = last_emit.lock().unwrap_or_else(|e| {
                            warn!("watcher debounce lock poisoned, recovering: {}", e);
                            e.into_inner()
                        });
                        if last.elapsed() >= Duration::from_millis(200) {
                            *last = Instant::now();
                            true
                        } else {
                            false
                        }
                    };
                    if should_emit {
                        for path in event.paths {
                            let change_event = FileChangeEvent {
                                path: path.to_string_lossy().to_string(),
                                event_type: event_type.to_string(),
                            };
                            let _ = app_handle_clone.emit("file-changed", change_event);
                        }
                    }
                }
                Err(e) => error!("Workspace watch error: {:?}", e),
            }
        },
    )
    .map_err(|e| format!("Failed to create workspace watcher: {}", e))?;

    watcher
        .watch(Path::new(&root_path), RecursiveMode::Recursive)
        .map_err(|e| format!("Failed to watch workspace: {}", e))?;

    let state: tauri::State<FileWatcherState> = app_handle.state();
    let mut watchers = state.watchers.lock().unwrap_or_else(|e| {
        warn!("watchers lock poisoned, recovering: {}", e);
        e.into_inner()
    });
    watchers.insert(WORKSPACE_WATCHER_KEY.to_string(), watcher);

    Ok(())
}
