use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{Mutex, RwLock};

const LIVE_RELOAD_ENDPOINT: &str = "/__mrcode_live_reload__";

const LIVE_RELOAD_SCRIPT: &str = r#"<script data-mrcode-live-reload="1">(function(){var v=null;function poll(){fetch('/__mrcode_live_reload__?t='+Date.now(),{cache:'no-store'}).then(function(r){return r.text();}).then(function(next){if(v===null){v=next;}else if(next!==v){location.reload();}}).catch(function(){});}poll();setInterval(poll,400);})();</script>"#;

#[derive(Clone)]
struct LiveServerHandle {
    port: u16,
    version: Arc<AtomicU64>,
    overrides: Arc<RwLock<HashMap<String, String>>>,
}

static LIVE_SERVERS: Lazy<Mutex<HashMap<String, LiveServerHandle>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));

#[derive(Debug, Serialize)]
pub struct LiveServerInfo {
    pub url: String,
    pub root: String,
    pub file: String,
    pub port: u16,
}

#[derive(Debug, Deserialize)]
pub struct LiveServerOverride {
    pub path: String,
    pub content: String,
}

fn percent_encode_segment(segment: &str) -> String {
    let mut out = String::new();
    for byte in segment.as_bytes() {
        let ch = *byte as char;
        if ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.' | '~') {
            out.push(ch);
        } else {
            out.push_str(&format!("%{:02X}", byte));
        }
    }
    out
}

fn encode_relative_path(path: &str) -> String {
    path.split('/')
        .filter(|segment| !segment.is_empty())
        .map(percent_encode_segment)
        .collect::<Vec<_>>()
        .join("/")
}

fn hex_value(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            if let (Some(high), Some(low)) = (hex_value(bytes[index + 1]), hex_value(bytes[index + 2]))
            {
                out.push(high * 16 + low);
                index += 3;
                continue;
            }
        }
        out.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn mime_type_for(path: &str) -> &'static str {
    let extension = Path::new(path)
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    match extension.as_str() {
        "html" | "htm" => "text/html; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "js" | "mjs" | "cjs" => "text/javascript; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "ico" => "image/x-icon",
        "bmp" => "image/bmp",
        "avif" => "image/avif",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "wasm" => "application/wasm",
        "xml" => "application/xml; charset=utf-8",
        "txt" => "text/plain; charset=utf-8",
        "md" => "text/markdown; charset=utf-8",
        "map" => "application/json; charset=utf-8",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "pdf" => "application/pdf",
        _ => "application/octet-stream",
    }
}

fn is_html_path(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    lower.ends_with(".html") || lower.ends_with(".htm")
}

fn inject_live_reload(html: &str) -> String {
    let lower = html.to_ascii_lowercase();
    if let Some(index) = lower.rfind("</body") {
        let mut output = String::with_capacity(html.len() + LIVE_RELOAD_SCRIPT.len());
        output.push_str(&html[..index]);
        output.push_str(LIVE_RELOAD_SCRIPT);
        output.push_str(&html[index..]);
        return output;
    }
    if let Some(index) = lower.rfind("</head") {
        let mut output = String::with_capacity(html.len() + LIVE_RELOAD_SCRIPT.len());
        output.push_str(&html[..index]);
        output.push_str(LIVE_RELOAD_SCRIPT);
        output.push_str(&html[index..]);
        return output;
    }
    format!("{html}{LIVE_RELOAD_SCRIPT}")
}

async fn write_response(
    stream: &mut TcpStream, status: &str, content_type: &str, body: &[u8], head_only: bool,
) -> std::io::Result<()> {
    let header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nCache-Control: no-store, no-cache, must-revalidate\r\nPragma: no-cache\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(header.as_bytes()).await?;
    if !head_only {
        stream.write_all(body).await?;
    }
    stream.flush().await
}

async fn serve_connection(
    mut stream: TcpStream, root: PathBuf, version: Arc<AtomicU64>,
    overrides: Arc<RwLock<HashMap<String, String>>>,
) -> std::io::Result<()> {
    let mut buffer = Vec::with_capacity(4096);
    let mut chunk = [0u8; 2048];
    loop {
        let read = stream.read(&mut chunk).await?;
        if read == 0 {
            break;
        }
        buffer.extend_from_slice(&chunk[..read]);
        if buffer.windows(4).any(|window| window == b"\r\n\r\n") || buffer.len() > 64 * 1024 {
            break;
        }
    }
    let request = String::from_utf8_lossy(&buffer);
    let mut request_line = request.lines().next().unwrap_or_default().split_whitespace();
    let method = request_line.next().unwrap_or("GET");
    let target = request_line.next().unwrap_or("/");
    let head_only = method.eq_ignore_ascii_case("HEAD");
    if !method.eq_ignore_ascii_case("GET") && !head_only {
        return write_response(
            &mut stream,
            "405 Method Not Allowed",
            "text/plain; charset=utf-8",
            b"Method Not Allowed",
            false,
        )
        .await;
    }
    let raw_path = target.split('?').next().unwrap_or("/");
    if raw_path == LIVE_RELOAD_ENDPOINT {
        let version_text = version.load(Ordering::Relaxed).to_string();
        return write_response(
            &mut stream,
            "200 OK",
            "text/plain; charset=utf-8",
            version_text.as_bytes(),
            head_only,
        )
        .await;
    }
    let decoded = percent_decode(raw_path);
    if decoded.contains('\0') {
        return write_response(
            &mut stream,
            "400 Bad Request",
            "text/plain; charset=utf-8",
            b"Bad Request",
            head_only,
        )
        .await;
    }
    let mut relative = decoded.trim_start_matches('/').to_string();
    if relative.is_empty() || relative.ends_with('/') {
        relative.push_str("index.html");
    }
    if relative
        .split('/')
        .any(|segment| segment == ".." || segment == "." || segment.starts_with('\\'))
        || relative.starts_with('/')
        || relative.contains('\\')
    {
        return write_response(
            &mut stream,
            "403 Forbidden",
            "text/plain; charset=utf-8",
            b"Forbidden",
            head_only,
        )
        .await;
    }

    let mut content: Option<Vec<u8>> = None;
    let mut resolved_relative = relative.clone();
    {
        let override_map = overrides.read().await;
        if let Some(value) = override_map.get(&resolved_relative) {
            content = Some(value.as_bytes().to_vec());
        }
    }

    if content.is_none() {
        let mut candidate = root.join(&resolved_relative);
        let metadata = match tokio::fs::metadata(&candidate).await {
            Ok(value) => Some(value),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
            Err(_) => None,
        };
        if metadata.as_ref().is_some_and(|value| value.is_dir()) {
            resolved_relative = format!("{}/index.html", resolved_relative.trim_end_matches('/'));
            {
                let override_map = overrides.read().await;
                if let Some(value) = override_map.get(&resolved_relative) {
                    content = Some(value.as_bytes().to_vec());
                }
            }
            if content.is_none() {
                candidate = root.join(&resolved_relative);
            }
        }
        if content.is_none() {
            let canonical = match tokio::fs::canonicalize(&candidate).await {
                Ok(value) => value,
                Err(_) => {
                    return write_response(
                        &mut stream,
                        "404 Not Found",
                        "text/plain; charset=utf-8",
                        b"Not Found",
                        head_only,
                    )
                    .await;
                }
            };
            if !canonical.starts_with(&root) {
                return write_response(
                    &mut stream,
                    "403 Forbidden",
                    "text/plain; charset=utf-8",
                    b"Forbidden",
                    head_only,
                )
                .await;
            }
            match tokio::fs::read(&canonical).await {
                Ok(bytes) => content = Some(bytes),
                Err(_) => {
                    return write_response(
                        &mut stream,
                        "404 Not Found",
                        "text/plain; charset=utf-8",
                        b"Not Found",
                        head_only,
                    )
                    .await;
                }
            }
        }
    }

    let mut body = content.unwrap_or_default();
    let content_type = mime_type_for(&resolved_relative);
    if is_html_path(&resolved_relative) {
        let html = String::from_utf8_lossy(&body);
        body = inject_live_reload(&html).into_bytes();
    }
    write_response(&mut stream, "200 OK", content_type, &body, head_only).await
}

#[tauri::command]
pub async fn start_live_server(root: String, file: String) -> Result<LiveServerInfo, String> {
    let file_path = tokio::fs::canonicalize(&file)
        .await
        .map_err(|error| format!("Failed to resolve HTML file: {error}"))?;
    let requested_root = tokio::fs::canonicalize(&root)
        .await
        .map_err(|error| format!("Failed to resolve workspace root: {error}"))?;
    let root_path = if file_path.starts_with(&requested_root) {
        requested_root
    } else {
        file_path
            .parent()
            .map(Path::to_path_buf)
            .ok_or_else(|| "HTML file has no parent directory".to_string())?
    };
    let root_key = root_path.to_string_lossy().to_string();

    let handle = {
        let mut servers = LIVE_SERVERS.lock().await;
        if let Some(existing) = servers.get(&root_key) {
            existing.clone()
        } else {
            let listener = TcpListener::bind(("127.0.0.1", 0))
                .await
                .map_err(|error| format!("Failed to start live server: {error}"))?;
            let port = listener
                .local_addr()
                .map_err(|error| format!("Failed to read live server port: {error}"))?
                .port();
            let version = Arc::new(AtomicU64::new(1));
            let overrides = Arc::new(RwLock::new(HashMap::new()));
            let serve_root = root_path.clone();
            let serve_version = Arc::clone(&version);
            let serve_overrides = Arc::clone(&overrides);
            tokio::spawn(async move {
                loop {
                    match listener.accept().await {
                        Ok((stream, _)) => {
                            let root = serve_root.clone();
                            let version = Arc::clone(&serve_version);
                            let overrides = Arc::clone(&serve_overrides);
                            tokio::spawn(async move {
                                let _ = serve_connection(stream, root, version, overrides).await;
                            });
                        }
                        Err(_) => break,
                    }
                }
            });
            let created = LiveServerHandle {
                port,
                version,
                overrides,
            };
            servers.insert(root_key.clone(), created.clone());
            created
        }
    };

    let relative = file_path
        .strip_prefix(&root_path)
        .map(|value| value.to_string_lossy().replace('\\', "/"))
        .unwrap_or_else(|_| {
            file_path
                .file_name()
                .map(|value| value.to_string_lossy().to_string())
                .unwrap_or_default()
        });
    let encoded = encode_relative_path(&relative);
    let url = format!("http://127.0.0.1:{}/{}", handle.port, encoded);
    Ok(LiveServerInfo {
        url,
        root: root_key,
        file: file_path.to_string_lossy().to_string(),
        port: handle.port,
    })
}

#[tauri::command]
pub async fn bump_live_server(root: String) -> Result<u64, String> {
    let normalized = tokio::fs::canonicalize(&root)
        .await
        .unwrap_or_else(|_| PathBuf::from(&root))
        .to_string_lossy()
        .to_string();
    let servers = LIVE_SERVERS.lock().await;
    let handle = servers
        .get(&normalized)
        .or_else(|| servers.get(&root))
        .ok_or_else(|| "Live server is not running for this workspace".to_string())?;
    Ok(handle.version.fetch_add(1, Ordering::Relaxed) + 1)
}

#[tauri::command]
pub async fn set_live_server_overrides(
    root: String, files: Vec<LiveServerOverride>,
) -> Result<(), String> {
    let root_path = tokio::fs::canonicalize(&root)
        .await
        .unwrap_or_else(|_| PathBuf::from(&root));
    let normalized = root_path.to_string_lossy().to_string();
    let servers = LIVE_SERVERS.lock().await;
    let handle = servers
        .get(&normalized)
        .or_else(|| servers.get(&root))
        .ok_or_else(|| "Live server is not running for this workspace".to_string())?;
    let mut next = HashMap::new();
    for entry in files {
        let path = PathBuf::from(&entry.path);
        let mut relative = path
            .strip_prefix(&root_path)
            .ok()
            .map(|value| value.to_string_lossy().replace('\\', "/"));
        if relative.is_none() {
            if let Ok(canonical) = tokio::fs::canonicalize(&entry.path).await {
                relative = canonical
                    .strip_prefix(&root_path)
                    .ok()
                    .map(|value| value.to_string_lossy().replace('\\', "/"));
            }
        }
        if let Some(relative) = relative {
            next.insert(relative, entry.content);
        }
    }
    *handle.overrides.write().await = next;
    Ok(())
}
