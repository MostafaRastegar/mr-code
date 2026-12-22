> **Historical planning notes:** This Persian planning document predates the implemented Agent and browser remote backend. Current implementation docs: [`crates/mrcode-agent/README.md`](../crates/mrcode-agent/README.md), [`crates/mrcode-remote/README.md`](../crates/mrcode-remote/README.md), and [Browser and Remote Backend](architecture/remote-development.md).

بر اساس استک فعلی شما (Monaco + Tauri + Next.js) و هدف «محیط Agent مشابه Cursor»، نتیجه‌گیری اصلی این است: **OpenCode SDK یک کیت توسعه نرم‌افزار Rust آماده به نام `opencode-sdk` دارد که می‌تواند مستقیماً در لایه Tauri استفاده شود، اما در حال حاضر فقط از Linux/macOS پشتیبانی می‌کند و Windows را پشتیبانی نمی‌کند.** اگر نیاز به پشتیبانی از Windows دارید، باید از SDK سمت JS در فرانت‌اند Next.js استفاده کنید یا خودتان یک لایه نازک HTTP encapsulation در Rust بنویسید.

در زیر یک برنامه اجرایی کامل بر اساس بخش‌بندی ماژول‌های Rust آمده است.

---

## یک. تعریف مرزهای معماری

```
┌─────────────────────────────────────────────────────────────┐
│  Next.js Frontend (Monaco Editor + Agent UI + Chat Panel)   │
│  - Monaco: ویرایشگر کد، نمایش Diff                          │
│  - Agent UI: جریان پیام، کارت تأیید مجوز، خط زمان ابزار      │
│  - از IPC Tauri یا HTTP مستقیم برای ارتباط استفاده می‌کند     │
├─────────────────────────────────────────────────────────────┤
│  Tauri Rust Core (src-tauri/)                               │
│  ┌─────────────────────────────────────────────────────┐    │
│  │ opencode/  ماژول یکپارچه‌سازی OpenCode               │    │
│  │  - detect.rs   تشخیص باینری OpenCode                 │    │
│  │  - process.rs  مدیریت چرخه حیات فرآیند (start/stop)  │    │
│  │  - client.rs   کلاینت SDK (Rust opencode-sdk)        │    │
│  │  - sse.rs      پردازش جریان رویداد SSE               │    │
│  │  - permissions.rs  مدیریت درخواست‌های مجوز            │    │
│  ├─────────────────────────────────────────────────────┤    │
│  │ workspace/  مدیریت Workspace                         │    │
│  │  - fs.rs       عملیات فایل (خواندن/نوشتن/فهرست)      │    │
│  │  - git.rs      وضعیت Git / Diff                      │    │
│  ├─────────────────────────────────────────────────────┤    │
│  │ terminal/  ترمینال یکپارچه                           │    │
│  │  - pty.rs      مدیریت شبه ترمینال                    │    │
│  └─────────────────────────────────────────────────────┘    │
│  IPC Commands: invoke handlers                               │
│  Events: emit به فرانت‌اند (جریان SSE، تغییر وضعیت)          │
└─────────────────────────────────────────────────────────────┘
```

---

## دو. فازبندی و تقسیم کار ماژول‌های Rust

### فاز 0: آماده‌سازی زیرساخت (1-2 روز)

**`src-tauri/Cargo.toml`**

```toml
[dependencies]
tauri = { version = "2", features = ["api-all"] }
tauri-plugin-shell = "2"
tauri-plugin-dialog = "2"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
tokio = { version = "1", features = ["full"] }
opencode-sdk = { version = "0.1", features = ["full"] }  # Linux/macOS
# اگر Windows نیاز است، به جای آن از reqwest + eventsource_stream استفاده کنید
```

**`src-tauri/capabilities/default.json`** — کلید حل مشکل «invoke هیچ کاری نمی‌کند»: Tauri v2 به صورت پیش‌فرض deny است و هر command باید در capabilities ثبت شود.

```json
{
  "identifier": "default",
  "windows": ["main"],
  "permissions": ["core:default", "shell:allow-execute", "dialog:allow-open", "dialog:allow-save"]
}
```

---

### فاز 1: ماژول یکپارچه‌سازی OpenCode (هسته، 3-5 روز)

این بزرگ‌ترین و حیاتی‌ترین بخش است. با مراجعه به پیاده‌سازی Cortex IDE، لایه یکپارچه‌سازی OpenCode آن شامل: تشخیص خودکار باینری، مدیریت چرخه حیات فرآیند، تجزیه جریان SSE، پیکربندی compaction، بررسی سلامت.

#### 1.1 `opencode/detect.rs` — تشخیص باینری

```rust
use std::process::Command;

/// تشخیص مسیر باینری opencode از PATH سیستم
pub fn detect_opencode_binary() -> Option<String> {
    // اولویت: متغیر محیطی > PATH > مسیر رایج
    if let Ok(path) = std::env::var("OPENCODE_BINARY") {
        if std::path::Path::new(&path).exists() {
            return Some(path);
        }
    }

    #[cfg(unix)]
    {
        let output = Command::new("which")
            .arg("opencode")
            .output()
            .ok()?;
        if output.status.success() {
            let path = String::from_utf8_lossy(&output.stdout).trim().to_string();
            if !path.is_empty() {
                return Some(path);
            }
        }
    }

    None
}

/// بررسی وجود باینری و برگرداندن نسخه
pub fn check_opencode_version(binary: &str) -> Result<String, String> {
    let output = Command::new(binary)
        .arg("--version")
        .output()
        .map_err(|e| format!("failed to execute: {}", e))?;

    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).to_string())
    }
}
```

#### 1.2 `opencode/process.rs` — مدیریت چرخه حیات فرآیند

مسئولیت: شروع `opencode serve`، نظارت بر سلامت، توقف/راه‌اندازی مجدد.

```rust
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;

pub struct OpenCodeProcess {
    child: Mutex<Option<Child>>,
    port: u16,
    binary: String,
}

impl OpenCodeProcess {
    pub fn new(binary: String, port: u16) -> Self {
        Self { child: Mutex::new(None), port, binary }
    }

    /// شروع سرور OpenCode
    pub fn start(&self) -> Result<(), String> {
        let mut guard = self.child.lock().unwrap();
        if guard.is_some() {
            return Ok(()); // قبلاً شروع شده
        }

        let child = Command::new(&self.binary)
            .args(["serve", "--port", &self.port.to_string()])
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("failed to spawn opencode: {}", e))?;

        *guard = Some(child);
        Ok(())
    }

    /// توقف سرور
    pub fn stop(&self) -> Result<(), String> {
        let mut guard = self.child.lock().unwrap();
        if let Some(mut child) = guard.take() {
            child.kill().map_err(|e| format!("failed to kill: {}", e))?;
            child.wait().ok();
        }
        Ok(())
    }

    /// بررسی سلامت (polling http://127.0.0.1:port/health)
    pub async fn health_check(&self) -> bool {
        let url = format!("http://127.0.0.1:{}/health", self.port);
        match reqwest::get(&url).await {
            Ok(resp) => resp.status().is_success(),
            Err(_) => false,
        }
    }
}
```

**نکته کلیدی**: در Tauri v2، ایجاد پنجره به صورت همزمان در command ممکن است در Windows باعث deadlock شود. شروع فرآیند باید در `async fn` یا `thread::spawn` انجام شود.

#### 1.3 `opencode/client.rs` — کلاینت SDK

در اینجا از کیت `opencode-sdk` Rust استفاده می‌شود:

```rust
use opencode_sdk::Client;
use opencode_sdk::types::Event;
use std::time::Duration;

pub struct OpenCodeClient {
    client: Client,
}

impl OpenCodeClient {
    pub fn new(port: u16) -> Result<Self, String> {
        let client = Client::builder()
            .base_url(&format!("http://127.0.0.1:{}", port))
            .timeout_secs(300)
            .build()
            .map_err(|e| format!("client build failed: {}", e))?;
        Ok(Self { client })
    }

    /// ایجاد نشست
    pub async fn create_session(&self, title: Option<&str>) -> Result<String, String> {
        let session = self.client
            .sessions()
            .create_with(
                opencode_sdk::types::session::SessionCreateOptions::new()
                    .with_title(title.unwrap_or("Untitled"))
            )
            .await
            .map_err(|e| format!("create session failed: {}", e))?;
        Ok(session.id)
    }

    /// ارسال prompt به صورت ناهمزمان (با SSE برای دریافت پاسخ)
    pub async fn send_prompt_async(&self, session_id: &str, text: &str) -> Result<(), String> {
        self.client
            .messages()
            .send_text_async(session_id, text, None)
            .await
            .map_err(|e| format!("send prompt failed: {}", e))
    }

    /// لغو نشست
    pub async fn abort_session(&self, session_id: &str) -> Result<(), String> {
        self.client
            .sessions()
            .abort(session_id)
            .await
            .map_err(|e| format!("abort failed: {}", e))
    }
}
```

#### 1.4 `opencode/sse.rs` — پردازش جریان رویداد SSE

**اصل کلیدی**: ابتدا مشترک شوید، سپس prompt را ارسال کنید، در غیر این صورت ممکن است رویدادهای اولیه از دست بروند.

```rust
use opencode_sdk::types::Event;
use tauri::{AppHandle, Emitter};

/// پردازش جریان رویداد، ارسال به فرانت‌اند از طریق Tauri event
pub async fn stream_events(
    client: &opencode_sdk::Client,
    session_id: &str,
    app: AppHandle,
) -> Result<(), String> {
    // ابتدا مشترک شوید
    let mut subscription = client
        .subscribe_session(session_id)
        .await
        .map_err(|e| format!("subscribe failed: {}", e))?;

    while let Some(event) = subscription.recv().await {
        match event {
            Event::MessagePartUpdated { properties } => {
                // جریان متن: ارسال delta به فرانت‌اند
                if let Some(delta) = properties.delta {
                    let _ = app.emit("opencode://text-delta", serde_json::json!({
                        "sessionId": session_id,
                        "delta": delta,
                    }));
                }
            }
            Event::ToolCallCreated { properties } => {
                // ابزار فراخوانی شده: نمایش در رابط کاربری
                let _ = app.emit("opencode://tool-call", serde_json::json!({
                    "sessionId": session_id,
                    "tool": properties.tool,
                    "input": properties.input,
                }));
            }
            Event::SessionIdle { .. } => {
                // نشست به حالت idle رسید: پایان
                let _ = app.emit("opencode://session-idle", serde_json::json!({
                    "sessionId": session_id,
                }));
                break;
            }
            Event::SessionError { properties } => {
                let _ = app.emit("opencode://error", serde_json::json!({
                    "sessionId": session_id,
                    "error": format!("{:?}", properties.error),
                }));
                break;
            }
            _ => {}
        }
    }
    Ok(())
}
```

#### 1.5 `opencode/permissions.rs` — مدیریت مجوزها

این بخش کلید تجربه «مشابه Cursor» است: کاربر باید بتواند تأیید/رد ویرایش فایل، اجرای دستور و غیره را انجام دهد.

```rust
use tauri::{AppHandle, Emitter, State};
use std::sync::Mutex;
use std::collections::HashMap;

/// وضعیت مجوزهای در انتظار
pub struct PendingPermissions {
    pending: Mutex<HashMap<String, PermissionRequest>>,
}

#[derive(Clone, serde::Serialize)]
pub struct PermissionRequest {
    pub id: String,
    pub session_id: String,
    pub action: String,      // "edit" | "execute" | "read" | ...
    pub resources: Vec<String>,
    pub description: String,
}

/// فرانت‌اند این command را برای دریافت مجوزهای در انتظار فراخوانی می‌کند
#[tauri::command]
pub fn get_pending_permissions(state: State<'_, PendingPermissions>) -> Vec<PermissionRequest> {
    state.pending.lock().unwrap().values().cloned().collect()
}

/// فرانت‌اند تصمیم کاربر را از طریق این command برمی‌گرداند
#[tauri::command]
pub async fn respond_permission(
    request_id: String,
    decision: String,  // "once" | "always" | "reject"
    state: State<'_, PendingPermissions>,
    app: AppHandle,
) -> Result<(), String> {
    let mut pending = state.pending.lock().unwrap();
    if let Some(req) = pending.remove(&request_id) {
        // ارسال تصمیم به OpenCode SDK
        // client.permission.reply(...)
        let _ = app.emit("opencode://permission-resolved", serde_json::json!({
            "requestId": request_id,
            "decision": decision,
        }));
    }
    Ok(())
}
```

در فرانت‌اند، هنگام دریافت رویداد `permission.asked`، یک کارت تأیید نمایش دهید (شامل Diff فایل، دستور و غیره)، منتظر کلیک کاربر بمانید، سپس `respond_permission` را فراخوانی کنید. رویداد `permission.asked` شامل `action`، `resources` و سایر فیلدها است.

---

### فاز 2: یکپارچه‌سازی Monaco و همگام‌سازی فایل (2-3 روز)

#### 2.1 سمت Rust: `workspace/fs.rs`

```rust
use std::fs;
use std::path::PathBuf;

#[tauri::command]
pub fn read_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("read failed: {}", e))
}

#[tauri::command]
pub fn write_file(path: String, content: String) -> Result<(), String> {
    fs::write(&path, content).map_err(|e| format!("write failed: {}", e))
}

#[tauri::command]
pub fn list_directory(path: String) -> Result<Vec<FileEntry>, String> {
    let entries = fs::read_dir(&path)
        .map_err(|e| format!("read dir failed: {}", e))?
        .filter_map(|e| e.ok())
        .map(|e| FileEntry {
            name: e.file_name().to_string_lossy().to_string(),
            path: e.path().to_string_lossy().to_string(),
            is_dir: e.file_type().map(|t| t.is_dir()).unwrap_or(false),
        })
        .collect();
    Ok(entries)
}

#[derive(serde::Serialize)]
pub struct FileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
}
```

#### 2.2 سمت فرانت‌اند: یکپارچه‌سازی Monaco

بر اساس تجربه VibeCode و MDX Notes، Monaco در Next.js نیاز به پیکربندی سفارشی webpack دارد تا workerها را به درستی bundle کند:

```javascript
// next.config.mjs
const nextConfig = {
  webpack: (config) => {
    config.module.rules.push({
      test: /\.ttf$/,
      type: 'asset/resource',
    });
    return config;
  },
  output: 'export', // برای Tauri static export
};
```

**الگوی همگام‌سازی کلیدی**: محتوای Monaco منبع حقیقت (source of truth) است. هنگام ذخیره، `editor.getValue()` را بگیرید؛ هنگام بارگذاری فایل، `editor.setValue()` را فراخوانی کنید و از پرچم `suppressSync` برای جلوگیری از حلقه بازگشتی استفاده کنید.

```typescript
// همگام‌سازی رویدادهای Tauri با Monaco
window.addEventListener('desktop:open-file', (event: CustomEvent) => {
  const { path, content } = event.detail;
  suppressSync = true;
  editorInstance.setValue(content);
  suppressSync = false;
});

// هنگام ذخیره، محتوای Monaco را به Rust برگردانید
async function saveFile() {
  const content = editorInstance.getValue();
  await invoke('write_file', { path: currentPath, content });
}
```

---

### فاز 3: نمایش Diff و جریان تأیید (2-3 روز)

این بخش مستقیماً تجربه «مشابه Cursor» را تعیین می‌کند.

#### 3.1 سمت Rust: `workspace/git.rs`

```rust
use std::process::Command;

#[tauri::command]
pub fn get_git_diff(project_path: String) -> Result<String, String> {
    let output = Command::new("git")
        .current_dir(&project_path)
        .args(["diff", "--no-color"])
        .output()
        .map_err(|e| format!("git diff failed: {}", e))?;

    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

/// دریافت Diff یک فایل خاص (برای نمایش ویرایش‌های Agent)
#[tauri::command]
pub fn get_file_diff(project_path: String, file_path: String) -> Result<String, String> {
    let output = Command::new("git")
        .current_dir(&project_path)
        .args(["diff", "--no-color", "--", &file_path])
        .output()
        .map_err(|e| format!("git diff failed: {}", e))?;

    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}
```

#### 3.2 سمت فرانت‌اند: کارت تأیید

هنگام دریافت رویداد `permission.asked`، یک کارت نمایش دهید:

```typescript
// شبیه‌سازی ساختار رویداد
interface PermissionAskedEvent {
  id: string;
  sessionID: string;
  action: 'edit' | 'execute' | 'read';
  resources: string[];
  // برای action=edit، شامل محتوای قدیم و جدید فایل
}
```

منطق نمایش کارت:

- **action = "edit"**: نمایش Diff فایل (استفاده از `react-diff-viewer-continued` یا کامپوننت سفارشی)، دکمه‌های «تأیید یک‌باره»، «همیشه تأیید»، «رد».
- **action = "execute"**: نمایش دستور، دکمه‌های «اجرا»، «رد».
- **action = "read"**: می‌توان به صورت خودکار تأیید کرد یا یک اعلان ساده نمایش داد.

پس از کلیک کاربر، `invoke('respond_permission', { requestId, decision })` را فراخوانی کنید.

---

### فاز 4: ترمینال یکپارچه (2-3 روز)

#### `terminal/pty.rs`

```rust
use portable_pty::{CommandBuilder, NativePtySystem, PtySize, PtySystem};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter};

pub struct TerminalState {
    pty: Mutex<Option<Box<dyn portable_pty::MasterPty + Send>>>,
}

#[tauri::command]
pub fn start_terminal(
    cwd: String,
    app: AppHandle,
    state: tauri::State<'_, TerminalState>,
) -> Result<(), String> {
    let pty_system = NativePtySystem::default();
    let pair = pty_system
        .openpty(PtySize::default())
        .map_err(|e| format!("openpty failed: {}", e))?;

    let mut cmd = CommandBuilder::new("bash");
    cmd.cwd(cwd);

    let mut child = pair.slave.spawn_command(cmd)
        .map_err(|e| format!("spawn failed: {}", e))?;

    let mut reader = pair.master.try_clone_reader()
        .map_err(|e| format!("clone reader failed: {}", e))?;

    // خواندن خروجی ترمینال در thread پس‌زمینه و ارسال به فرانت‌اند
    std::thread::spawn(move || {
        let mut buf = [0u8; 1024];
        loop {
            match reader.read(&mut buf) {
                Ok(n) if n > 0 => {
                    let _ = app.emit("terminal://output", String::from_utf8_lossy(&buf[..n]).to_string());
                }
                _ => break,
            }
        }
    });

    *state.pty.lock().unwrap() = Some(pair.master);
    Ok(())
}
```

فرانت‌اند می‌تواند از `xterm.js` برای نمایش خروجی ترمینال استفاده کند و از طریق `invoke('write_terminal', { data })` ورودی کاربر را به PTY ارسال کند.

---

### فاز 5: مدیریت نشست و حالت Plan/Build (2-3 روز)

#### 5.1 سمت Rust: `opencode/session.rs`

```rust
use std::collections::HashMap;
use std::sync::Mutex;

pub struct SessionManager {
    sessions: Mutex<HashMap<String, SessionMeta>>,
    active_session: Mutex<Option<String>>,
}

#[derive(Clone, serde::Serialize)]
pub struct SessionMeta {
    pub id: String,
    pub title: String,
    pub mode: String,  // "plan" | "build"
    pub created_at: u64,
}

#[tauri::command]
pub fn list_sessions(state: tauri::State<'_, SessionManager>) -> Vec<SessionMeta> {
    state.sessions.lock().unwrap().values().cloned().collect()
}

#[tauri::command]
pub fn switch_session(session_id: String, state: tauri::State<'_, SessionManager>) {
    *state.active_session.lock().unwrap() = Some(session_id);
}
```

#### 5.2 سمت فرانت‌اند: سوییچ حالت Plan/Build

مفهوم حالت Plan/Build در OpenCode: حالت Plan اجازه ویرایش فایل را نمی‌دهد و فقط پیشنهاد ارائه می‌دهد. در رابط کاربری، یک دکمه سوییچ در نوار ابزار بالای Agent قرار دهید:

```typescript
const [mode, setMode] = useState<'plan' | 'build'>('build');

// هنگام ارسال prompt، حالت را به عنوان پارامتر همراه کنید
await invoke('send_prompt', {
  sessionId,
  text,
  mode, // Rust این را به OpenCode SDK منتقل می‌کند
});
```

---

## سه. جدول زمانی و اولویت‌بندی

| فاز | ماژول                                         | زمان تخمینی | اولویت | وابستگی  |
| --- | --------------------------------------------- | ----------- | ------ | -------- |
| 0   | زیرساخت Tauri + capabilities                  | 1-2 روز     | P0     | —        |
| 1   | یکپارچه‌سازی OpenCode (تشخیص/فرآیند/SSE/مجوز) | 3-5 روز     | P0     | فاز 0    |
| 2   | Monaco + همگام‌سازی فایل                      | 2-3 روز     | P0     | فاز 1    |
| 3   | Diff + جریان تأیید                            | 2-3 روز     | P0     | فاز 1، 2 |
| 4   | ترمینال یکپارچه                               | 2-3 روز     | P1     | فاز 0    |
| 5   | مدیریت نشست + Plan/Build                      | 2-3 روز     | P1     | فاز 1    |
| 6   | Git یکپارچه                                   | 2 روز       | P2     | فاز 2    |
| 7   | بسته‌بندی/امضا/به‌روزرسانی                    | 2-3 روز     | P2     | همه      |

**حداقل محصول قابل استفاده (MVP)**: فاز 0 + 1 + 2 + 3، حدود **8-13 روز کاری**.

---

## چهار. نکات کلیدی که باید به آن‌ها توجه کنید

**1. پشتیبانی از Windows**: کیت `opencode-sdk` Rust در حال حاضر فقط Linux/macOS را پشتیبانی می‌کند و Windows با `compile_error!` شکست می‌خورد. اگر نیاز به پشتیبانی از Windows دارید، دو انتخاب دارید:

- در لایه Next.js از SDK سمت JS استفاده کنید (از طریق `fetch`/`EventSource` با `http://127.0.0.1:4096` ارتباط برقرار کنید) و Rust فقط مسئول مدیریت فرآیند و تشخیص باشد.
- خودتان در Rust یک لایه نازک encapsulation با `reqwest` + `eventsource-stream` بنویسید.

**2. دام‌های Tauri v2**:

- هر command باید در `capabilities/*.json` ثبت شود، در غیر این صورت invoke در زمان اجرا شکست می‌خورد (نه در زمان کامپایل).
- `app.manage(x)` به صورت خودکار state را wrap می‌کند، نیازی به `Arc` اضافی نیست، اما داده‌های داخلی باید `Mutex`/`RwLock` باشند.
- ایجاد پنجره به صورت همزمان در command ممکن است در Windows باعث deadlock شود، باید در `async fn` یا thread انجام شود.

**3. ترتیب SSE**: ابتدا `subscribe_session` را فراخوانی کنید، سپس prompt را ارسال کنید. اگر برعکس عمل کنید، رویدادهای اولیه (مانند `session.text.delta`) از دست می‌روند.

**4. `session.prompt()` به صورت همزمان برنمی‌گردد**: `session.prompt()` بلافاصله برمی‌گردد و منتظر تولید AI نمی‌ماند. باید از `event.subscribe()` برای نظارت بر رویدادهای پایانی (مانند `session.execution.succeeded` / `session.idle`) استفاده کنید یا `experimental.session.wait()` را فراخوانی کنید.

**5. الگوی همگام‌سازی Monaco**: هنگام به‌روزرسانی برنامه‌نویسی‌شده (بارگذاری فایل، hot reload)، از `suppressSync` استفاده کنید تا از حلقه بازگشتی `onDidChangeModelContent` جلوگیری کنید. هنگام ذخیره، محتوای Monaco منبع حقیقت است.
