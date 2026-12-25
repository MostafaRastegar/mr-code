use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{BufRead, BufReader};
use std::net::TcpListener;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::State;

#[derive(Debug, Clone, Serialize)]
pub struct SshTunnelInfo {
    pub id: String,
    pub local_port: u16,
    pub local_url: String,
    pub target: String,
    pub remote_port: u16,
    pub status: String,
}

struct TunnelEntry {
    info: SshTunnelInfo,
    child: Child,
}

#[derive(Default)]
pub struct RemoteTunnelManager {
    tunnels: Arc<Mutex<HashMap<String, TunnelEntry>>>,
}

impl RemoteTunnelManager {
    pub fn new() -> Self {
        Self {
            tunnels: Arc::new(Mutex::new(HashMap::new())),
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshConnectOptions {
    pub host: String,
    pub user: Option<String>,
    pub ssh_port: Option<u16>,
    pub identity_file: Option<String>,
    pub remote_port: Option<u16>,
    pub local_port: Option<u16>,
    pub extra_args: Option<Vec<String>>,
    pub server_command: Option<String>,
}

fn pick_free_port() -> Result<u16, String> {
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| format!("Failed to pick local port: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Failed to read local port: {e}"))?
        .port();
    drop(listener);
    Ok(port)
}

fn build_ssh_target(user: &Option<String>, host: &str) -> String {
    match user.as_ref().map(|u| u.trim()).filter(|u| !u.is_empty()) {
        Some(u) => format!("{u}@{host}"),
        None => host.to_string(),
    }
}

fn wait_for_port(port: u16, timeout: Duration) -> bool {
    let deadline = Instant::now() + timeout;
    while Instant::now() < deadline {
        if std::net::TcpStream::connect_timeout(
            &std::net::SocketAddr::from(([127, 0, 0, 1], port)),
            Duration::from_millis(250),
        )
        .is_ok()
        {
            return true;
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    false
}

#[tauri::command]
pub async fn remote_start_ssh_tunnel(
    options: SshConnectOptions,
    manager: State<'_, Arc<RemoteTunnelManager>>,
) -> Result<SshTunnelInfo, String> {
    let host = options.host.trim().to_string();
    if host.is_empty() {
        return Err("SSH host is required".to_string());
    }
    let remote_port = options.remote_port.unwrap_or(7331);
    let local_port = match options.local_port {
        Some(p) if p > 0 => p,
        _ => pick_free_port()?,
    };
    let target = build_ssh_target(&options.user, &host);
    let id = format!("ssh-{}-{}", local_port, std::process::id());

    let tunnels = Arc::clone(&manager.tunnels);
    let info = tokio::task::spawn_blocking(move || -> Result<SshTunnelInfo, String> {
        if let Some(cmd) = options.server_command.as_ref().map(|s| s.trim()).filter(|s| !s.is_empty()) {
            let mut launcher = Command::new("ssh");
            if let Some(port) = options.ssh_port {
                launcher.arg("-p").arg(port.to_string());
            }
            if let Some(identity) = options.identity_file.as_ref().map(|s| s.trim()).filter(|s| !s.is_empty()) {
                launcher.arg("-i").arg(identity);
            }
            launcher
                .arg("-o").arg("BatchMode=no")
                .arg("-o").arg("StrictHostKeyChecking=accept-new")
                .arg(&target)
                .arg(format!("nohup {} >/tmp/mrcode-server.log 2>&1 & echo started", cmd));
            let out = launcher.output().map_err(|e| format!("Failed to start remote server over SSH: {e}"))?;
            if !out.status.success() {
                let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
                let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
                let msg = if !stderr.is_empty() { stderr } else { stdout };
                return Err(format!("Failed to start remote server: {msg}"));
            }
            std::thread::sleep(Duration::from_millis(700));
        }

        let mut command = Command::new("ssh");
        if let Some(port) = options.ssh_port {
            command.arg("-p").arg(port.to_string());
        }
        if let Some(identity) = options.identity_file.as_ref().map(|s| s.trim()).filter(|s| !s.is_empty()) {
            command.arg("-i").arg(identity);
        }
        if let Some(extra) = options.extra_args.as_ref() {
            for arg in extra {
                if !arg.trim().is_empty() {
                    command.arg(arg);
                }
            }
        }
        command
            .arg("-o").arg("ExitOnForwardFailure=yes")
            .arg("-o").arg("StrictHostKeyChecking=accept-new")
            .arg("-o").arg("ServerAliveInterval=30")
            .arg("-o").arg("ServerAliveCountMax=3")
            .arg("-N")
            .arg("-L")
            .arg(format!("{local_port}:127.0.0.1:{remote_port}"))
            .arg(&target)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped());

        let mut child = command.spawn().map_err(|e| format!("Failed to start ssh tunnel: {e}"))?;

        if !wait_for_port(local_port, Duration::from_secs(10)) {
            let mut err_msg = String::new();
            if let Some(stderr) = child.stderr.take() {
                let reader = BufReader::new(stderr);
                for line in reader.lines().take(6).flatten() {
                    if !err_msg.is_empty() {
                        err_msg.push_str(" | ");
                    }
                    err_msg.push_str(&line);
                }
            }
            let _ = child.kill();
            let _ = child.wait();
            if err_msg.is_empty() {
                err_msg = "Tunnel did not become ready. Make sure mrcode-server is running on the remote host and SSH access works.".to_string();
            }
            return Err(err_msg);
        }

        let info = SshTunnelInfo {
            id: id.clone(),
            local_port,
            local_url: format!("http://127.0.0.1:{local_port}"),
            target: target.clone(),
            remote_port,
            status: "connected".to_string(),
        };

        let mut map = tunnels.lock().unwrap_or_else(|e| e.into_inner());
        map.insert(id.clone(), TunnelEntry { info: info.clone(), child });
        Ok(info)
    })
    .await
    .map_err(|e| format!("Tunnel task failed: {e}"))??;

    Ok(info)
}

#[tauri::command]
pub async fn remote_stop_ssh_tunnel(
    tunnel_id: String,
    manager: State<'_, Arc<RemoteTunnelManager>>,
) -> Result<(), String> {
    let tunnels = Arc::clone(&manager.tunnels);
    tokio::task::spawn_blocking(move || {
        let mut map = tunnels.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(mut entry) = map.remove(&tunnel_id) {
            let _ = entry.child.kill();
            let _ = entry.child.wait();
        }
        Ok::<(), String>(())
    })
    .await
    .map_err(|e| format!("Tunnel task failed: {e}"))??;
    Ok(())
}

#[tauri::command]
pub async fn remote_list_ssh_tunnels(
    manager: State<'_, Arc<RemoteTunnelManager>>,
) -> Result<Vec<SshTunnelInfo>, String> {
    let tunnels = Arc::clone(&manager.tunnels);
    let list = tokio::task::spawn_blocking(move || {
        let mut map = tunnels.lock().unwrap_or_else(|e| e.into_inner());
        let mut out = Vec::new();
        let mut dead = Vec::new();
        for (id, entry) in map.iter_mut() {
            match entry.child.try_wait() {
                Ok(Some(_)) => {
                    dead.push(id.clone());
                }
                Ok(None) => {
                    entry.info.status = "connected".to_string();
                    out.push(entry.info.clone());
                }
                Err(_) => {
                    entry.info.status = "unknown".to_string();
                    out.push(entry.info.clone());
                }
            }
        }
        for id in dead {
            map.remove(&id);
        }
        out
    })
    .await
    .map_err(|e| format!("Tunnel task failed: {e}"))?;
    Ok(list)
}
