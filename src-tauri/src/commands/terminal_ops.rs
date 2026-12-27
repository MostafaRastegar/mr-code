use mrcode_terminal::{
    TerminalError, TerminalInfo, TerminalManager, TerminalOptions, TerminalProfile,
};
use crate::session::SessionManager;
use std::sync::{Arc, Mutex};
use tauri::State;

#[tauri::command]
pub fn create_terminal(
    name: Option<String>, shell: Option<String>, cwd: Option<String>,
    terminal_manager: State<Mutex<TerminalManager>>,
) -> Result<String, String> {
    let manager = terminal_manager
        .lock()
        .map_err(|e| {
            TerminalError::CreationFailed(format!("Terminal manager lock poisoned: {}", e))
        })
        .map_err(|e| e.to_string())?;
    manager.create_terminal(name, shell, cwd)
}

#[tauri::command]
pub fn write_to_terminal(
    terminal_id: String, data: String, terminal_manager: State<Mutex<TerminalManager>>,
) -> Result<(), String> {
    let manager = terminal_manager
        .lock()
        .map_err(|e| {
            TerminalError::CreationFailed(format!("Terminal manager lock poisoned: {}", e))
        })
        .map_err(|e| e.to_string())?;
    manager.write_to_terminal(&terminal_id, &data)
}

#[tauri::command]
pub fn resize_terminal(
    terminal_id: String, cols: u16, rows: u16, terminal_manager: State<Mutex<TerminalManager>>,
) -> Result<(), String> {
    let manager = terminal_manager
        .lock()
        .map_err(|e| {
            TerminalError::CreationFailed(format!("Terminal manager lock poisoned: {}", e))
        })
        .map_err(|e| e.to_string())?;
    manager.resize_terminal(&terminal_id, cols, rows)
}

#[tauri::command]
pub async fn close_terminal(
    terminal_id: String, terminal_manager: State<'_, Mutex<TerminalManager>>,
    session: State<'_, Arc<SessionManager>>,
) -> Result<(), String> {
    let result = {
        let manager = terminal_manager
            .lock()
            .map_err(|e| {
                TerminalError::CreationFailed(format!("Terminal manager lock poisoned: {}", e))
            })
            .map_err(|e| e.to_string())?;
        manager.close_terminal(&terminal_id)
    };
    session.notify_extension_terminal_closed_by_manager(&terminal_id).await;
    result
}

#[tauri::command]
pub async fn extension_terminal_input(
    terminal_id: String, data: String, session: State<'_, Arc<SessionManager>>,
) -> Result<(), String> {
    session.forward_extension_terminal_input(&terminal_id, &data).await
}

#[tauri::command]
pub async fn extension_terminal_ready(
    terminal_id: String, session: State<'_, Arc<SessionManager>>,
) -> Result<(), String> {
    session.forward_extension_terminal_ready(&terminal_id).await
}

#[tauri::command]
pub async fn extension_terminal_resize(
    terminal_id: String, cols: u16, rows: u16, session: State<'_, Arc<SessionManager>>,
) -> Result<(), String> {
    session.forward_extension_terminal_resize(&terminal_id, cols, rows).await
}

#[tauri::command]
pub async fn extension_terminal_close(
    terminal_id: String, session: State<'_, Arc<SessionManager>>,
) -> Result<(), String> {
    session.notify_extension_terminal_closed_by_manager(&terminal_id).await;
    Ok(())
}

#[tauri::command]
pub fn list_terminals(
    terminal_manager: State<Mutex<TerminalManager>>,
) -> Result<Vec<TerminalInfo>, String> {
    let manager = terminal_manager
        .lock()
        .map_err(|e| {
            TerminalError::CreationFailed(format!("Terminal manager lock poisoned: {}", e))
        })
        .map_err(|e| e.to_string())?;
    Ok(manager.list_terminals())
}

#[tauri::command]
pub fn terminal_ready(
    terminal_id: String, terminal_manager: State<Mutex<TerminalManager>>,
) -> Result<(), String> {
    let manager = terminal_manager
        .lock()
        .map_err(|e| {
            TerminalError::CreationFailed(format!("Terminal manager lock poisoned: {}", e))
        })
        .map_err(|e| e.to_string())?;
    manager.start_reading(&terminal_id)
}

// ===== Enhanced Terminal Commands =====

#[tauri::command]
pub fn create_terminal_with_options(
    options: TerminalOptions, terminal_manager: State<Mutex<TerminalManager>>,
) -> Result<String, String> {
    let manager = terminal_manager
        .lock()
        .map_err(|e| {
            TerminalError::CreationFailed(format!("Terminal manager lock poisoned: {}", e))
        })
        .map_err(|e| e.to_string())?;
    manager.create_terminal_with_options(options)
}

// ===== Profile Management Commands =====

#[tauri::command]
pub fn register_terminal_profile(
    profile: TerminalProfile, terminal_manager: State<Mutex<TerminalManager>>,
) -> Result<String, String> {
    let manager = terminal_manager
        .lock()
        .map_err(|e| {
            TerminalError::CreationFailed(format!("Terminal manager lock poisoned: {}", e))
        })
        .map_err(|e| e.to_string())?;
    manager.register_profile(profile)
}

#[tauri::command]
pub fn unregister_terminal_profile(
    profile_id: String, terminal_manager: State<Mutex<TerminalManager>>,
) -> Result<(), String> {
    let manager = terminal_manager
        .lock()
        .map_err(|e| {
            TerminalError::CreationFailed(format!("Terminal manager lock poisoned: {}", e))
        })
        .map_err(|e| e.to_string())?;
    manager.unregister_profile(&profile_id)
}

#[tauri::command]
pub fn get_terminal_profile(
    profile_id: String, terminal_manager: State<Mutex<TerminalManager>>,
) -> Result<TerminalProfile, String> {
    let manager = terminal_manager
        .lock()
        .map_err(|e| {
            TerminalError::CreationFailed(format!("Terminal manager lock poisoned: {}", e))
        })
        .map_err(|e| e.to_string())?;
    manager.get_profile(&profile_id)
}

#[tauri::command]
pub fn list_terminal_profiles(
    terminal_manager: State<Mutex<TerminalManager>>,
) -> Result<Vec<TerminalProfile>, String> {
    let manager = terminal_manager
        .lock()
        .map_err(|e| {
            TerminalError::CreationFailed(format!("Terminal manager lock poisoned: {}", e))
        })
        .map_err(|e| e.to_string())?;
    Ok(manager.list_profiles())
}
