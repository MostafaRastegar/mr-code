use std::sync::Once;
use tracing::{info, warn};

#[cfg(target_os = "linux")]
use gtk::prelude::WidgetExt;
#[cfg(target_os = "linux")]
use tauri::{Runtime, WebviewWindow};
#[cfg(target_os = "linux")]
use webkit2gtk::{
    CacheModel, MemoryPressureSettings, SettingsExt, WebContextExt, WebViewExt, WebsiteDataManager,
};

static MEMORY_PRESSURE_INIT: Once = Once::new();

#[cfg(target_os = "linux")]
pub fn configure_memory_pressure_settings() {
    if !gtk::is_initialized_main_thread() {
        return;
    }

    MEMORY_PRESSURE_INIT.call_once(|| {
        let mut settings = MemoryPressureSettings::new();
        settings.set_memory_limit(512);
        settings.set_conservative_threshold(0.5);
        settings.set_strict_threshold(0.7);
        settings.set_poll_interval(10.0);
        WebsiteDataManager::set_memory_pressure_settings(&mut settings);
        info!(
            "[WebKit] Memory pressure settings applied: limit=512MB, conservative=0.5, strict=0.7, poll=10s"
        );
    });
}

#[cfg(not(target_os = "linux"))]
pub fn configure_memory_pressure_settings() {}

#[cfg(target_os = "linux")]
fn trim_process_memory() {
    #[cfg(target_env = "gnu")]
    unsafe {
        libc::malloc_trim(0);
    }
}

#[cfg(not(target_os = "linux"))]
fn trim_process_memory() {}

#[cfg(target_os = "linux")]
pub fn configure_webview<R: Runtime>(window: &WebviewWindow<R>) {
    let result = window.with_webview(|platform| {
        let webview = platform.inner();

        if let Some(settings) = WebViewExt::settings(&webview) {
            settings.set_enable_page_cache(false);
        }

        if let Some(context) = webview.context() {
            context.set_cache_model(CacheModel::DocumentViewer);
            context.clear_cache();
        }
    });

    if let Err(error) = result {
        warn!("[WebKit] Failed to configure webview memory settings: {error}");
    }
}

#[cfg(not(target_os = "linux"))]
pub fn configure_webview<R: Runtime>(_window: &WebviewWindow<R>) {}

#[cfg(target_os = "linux")]
pub fn clear_webkit_caches<R: Runtime>(window: &WebviewWindow<R>) {
    let result = window.with_webview(|platform| {
        let webview = platform.inner();
        if let Some(context) = webview.context() {
            context.clear_cache();
        }
        trim_process_memory();
    });

    if result.is_err() {
        trim_process_memory();
    }
}

#[cfg(not(target_os = "linux"))]
pub fn clear_webkit_caches<R: Runtime>(_window: &WebviewWindow<R>) {
    trim_process_memory();
}

#[cfg(target_os = "linux")]
pub fn attach_window_handlers<R: Runtime>(window: &WebviewWindow<R>) {
    if !gtk::is_initialized_main_thread() {
        return;
    }

    let window_for_events = window.clone();
    window.on_window_event(move |event| match event {
        tauri::WindowEvent::Focused(false) => {
            if window_for_events.is_minimized().unwrap_or(false) {
                clear_webkit_caches(&window_for_events);
            }
        }
        tauri::WindowEvent::Resized(size) if size.width == 0 || size.height == 0 => {
            clear_webkit_caches(&window_for_events);
        }
        _ => {}
    });

    if let Ok(gtk_window) = window.gtk_window() {
        let window_for_state = window.clone();
        gtk_window.connect_window_state_event(move |_, event| {
            let hidden_states = gtk::gdk::WindowState::ICONIFIED | gtk::gdk::WindowState::WITHDRAWN;
            let changed = event.changed_mask();
            let state = event.new_window_state();
            if changed.intersects(hidden_states) && state.intersects(hidden_states) {
                clear_webkit_caches(&window_for_state);
            }
            gtk::glib::Propagation::Proceed
        });
    }
}

#[cfg(not(target_os = "linux"))]
pub fn attach_window_handlers<R: Runtime>(_window: &WebviewWindow<R>) {}

pub fn configure_and_attach_window<R: Runtime>(window: &WebviewWindow<R>) {
    configure_memory_pressure_settings();
    configure_webview(window);
    attach_window_handlers(window);
}
