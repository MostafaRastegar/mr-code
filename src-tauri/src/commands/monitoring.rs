use crate::monitoring::{ResourceMetrics, ResourceMonitor};
use tauri::State;
use tracing::debug;

#[tauri::command]
pub async fn get_resource_metrics(
    monitor: State<'_, ResourceMonitor>,
) -> Result<ResourceMetrics, String> {
    debug!("[Metrics] Command called");
    let monitor = monitor.inner().clone();
    let metrics = tokio::task::spawn_blocking(move || monitor.get_metrics())
        .await
        .map_err(|e| format!("Metrics task failed: {}", e))?;
    debug!("[Metrics] Metrics retrieved successfully");
    Ok(metrics)
}
