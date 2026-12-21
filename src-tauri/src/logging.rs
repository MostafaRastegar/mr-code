use std::path::PathBuf;
use std::sync::OnceLock;
use tracing_appender::non_blocking::WorkerGuard;
use tracing_subscriber::EnvFilter;

static LOG_GUARD: OnceLock<WorkerGuard> = OnceLock::new();

#[macro_export]
macro_rules! log_debug {
    ($($arg:tt)*) => {
        tracing::debug!($($arg)*);
    };
}

#[macro_export]
macro_rules! log_info {
    ($($arg:tt)*) => {
        tracing::info!($($arg)*);
    };
}

#[macro_export]
macro_rules! log_warn {
    ($($arg:tt)*) => {
        tracing::warn!($($arg)*);
    };
}

#[macro_export]
macro_rules! log_error {
    ($($arg:tt)*) => {
        tracing::error!($($arg)*);
    };
}

/// Returns the log directory path for the application.
///
/// Uses the platform-specific cache directory:
/// - macOS: `~/Library/Caches/mrcode/logs/`
/// - Linux: `~/.cache/mrcode/logs/`
/// - Windows: `C:\Users\<user>\AppData\Local\mrcode\logs\`
fn log_dir() -> Option<PathBuf> {
    dirs::cache_dir().map(|d| d.join("mrcode").join("logs"))
}

pub fn init() {
    let filter =
        EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("mrcode=info"));

    let pid = std::process::id();
    let version = env!("CARGO_PKG_VERSION");
    let os_info = format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH);

    // Set up the layered subscriber with both stdout and file output
    use tracing_subscriber::fmt;
    use tracing_subscriber::layer::SubscriberExt;
    use tracing_subscriber::util::SubscriberInitExt;

    let stdout_layer = fmt::layer().with_writer(std::io::stdout);

    if let Some(log_path) = log_dir() {
        // Ensure the log directory exists
        if let Err(e) = std::fs::create_dir_all(&log_path) {
            eprintln!("Warning: could not create log directory {:?}: {}", log_path, e);
        }

        let file_appender = tracing_appender::rolling::daily(&log_path, "mrcode.log");
        let (non_blocking, guard) = tracing_appender::non_blocking(file_appender);
        let _ = LOG_GUARD.set(guard);

        let file_layer = fmt::layer().with_writer(non_blocking).with_ansi(false);

        tracing_subscriber::registry().with(filter).with(stdout_layer).with(file_layer).init();
    } else {
        // Fallback: stdout only if no cache directory can be determined
        tracing_subscriber::registry().with(filter).with(stdout_layer).init();
    }

    // Log structured fields: version, pid, and OS info
    tracing::info!(
        version = %version,
        pid = pid,
        os = %os_info,
        "MRCode logging initialized"
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_log_dir_returns_some_path() {
        let path = log_dir();
        // On CI or some environments, dirs::cache_dir() may return None,
        // so just verify the function doesn't panic.
        if let Some(p) = path {
            assert!(p.to_string_lossy().contains("mrcode"));
            assert!(p.to_string_lossy().contains("logs"));
        }
    }
}
