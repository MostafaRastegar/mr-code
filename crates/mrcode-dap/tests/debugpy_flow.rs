use mrcode_dap::{DebugAdapter, DebugSession, DebugState};
use std::collections::HashMap;
use std::path::PathBuf;
use std::time::Duration;

#[tokio::test]
async fn debugpy_launch_set_breakpoint_and_events() {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let vendor = manifest_dir.join("../../extensions/python-debugger/vendor");
    if !vendor.join("debugpy").exists() {
        return;
    }
    let python = if std::path::Path::new("/usr/bin/python3").exists() {
        "/usr/bin/python3"
    } else {
        return;
    };
    let temp = std::env::temp_dir().join(format!("mrcode-dap-test-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&temp);
    std::fs::create_dir_all(&temp).unwrap();
    let program = temp.join("main.py");
    std::fs::write(&program, "def add(a, b):\n    total = a + b\n    return total\n\nx = add(2, 3)\nprint('result', x)\n").unwrap();
    let mut env = HashMap::new();
    env.insert("PYTHONPATH".to_string(), vendor.to_string_lossy().to_string());
    let session = DebugSession {
        id: "test-session".to_string(),
        name: "Python Test".to_string(),
        state: DebugState::Stopped,
        adapter_type: "python".to_string(),
    };
    let adapter = std::sync::Arc::new(DebugAdapter::new_with_options(
        session,
        python.to_string(),
        vec!["-m".to_string(), "debugpy.adapter".to_string()],
        Some(temp.to_string_lossy().to_string()),
        env,
    ));
    let mut events = adapter.subscribe_events();
    adapter.start().await.unwrap();
    adapter.initialize().await.unwrap();
    let config = serde_json::json!({
        "python": [python],
        "program": program.to_string_lossy(),
        "cwd": temp.to_string_lossy(),
        "console": "internalConsole",
        "justMyCode": true,
        "stopOnEntry": true,
    });
    let adapter_launch = adapter.clone();
    let launch_task = tokio::spawn(async move { adapter_launch.launch(config).await });
    let initialized = tokio::time::timeout(Duration::from_secs(10), async {
        loop {
            let event = events.recv().await.unwrap();
            if event.get("event").and_then(|v| v.as_str()) == Some("initialized") {
                return;
            }
        }
    })
    .await;
    assert!(initialized.is_ok(), "adapter did not send initialized event");
    let bps = adapter
        .set_breakpoints(
            serde_json::json!({"name": "main.py", "path": program.to_string_lossy()}),
            vec![mrcode_dap::SourceBreakpoint {
                line: 2,
                column: None,
                condition: None,
                hit_condition: None,
                log_message: None,
            }],
        )
        .await
        .unwrap();
    assert!(!bps.is_empty());
    adapter.configuration_done().await.unwrap();
    tokio::time::timeout(Duration::from_secs(10), launch_task)
        .await
        .unwrap()
        .unwrap()
        .unwrap();
    let stopped = tokio::time::timeout(Duration::from_secs(10), async {
        loop {
            let event = events.recv().await.unwrap();
            if event.get("event").and_then(|v| v.as_str()) == Some("stopped") {
                return true;
            }
        }
    })
    .await;
    assert!(stopped.is_ok(), "adapter did not emit stopped event");
    let threads = adapter.request("threads", Some(serde_json::json!({}))).await.unwrap();
    let thread_id = threads["threads"][0]["id"].as_i64().unwrap();
    let stack = adapter
        .request("stackTrace", Some(serde_json::json!({"threadId": thread_id})))
        .await
        .unwrap();
    let frame_id = stack["stackFrames"][0]["id"].as_i64().unwrap();
    let scopes = adapter
        .request("scopes", Some(serde_json::json!({"frameId": frame_id})))
        .await
        .unwrap();
    assert!(scopes["scopes"].as_array().unwrap().len() >= 1);
    let result = adapter
        .request(
            "continue",
            Some(serde_json::json!({"threadId": thread_id})),
        )
        .await
        .unwrap();
    assert!(result.is_null() || result.is_object());
    let _ = adapter.request("disconnect", Some(serde_json::json!({}))).await;
    let _ = adapter.stop().await;
    let _ = std::fs::remove_dir_all(&temp);
}
