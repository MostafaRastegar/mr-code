use mrcode_dap::{DebugAdapter, DebugSession, DebugState};
use std::collections::HashMap;
use std::process::Command;
use std::time::Duration;

#[tokio::test]
async fn gdb_dap_launch_set_breakpoint_and_events() {
    if Command::new("gcc").arg("--version").output().is_err() {
        return;
    }
    let gdb_version = Command::new("gdb").arg("--version").output();
    let Ok(gdb_version) = gdb_version else {
        return;
    };
    if !gdb_version.status.success() {
        return;
    }
    let temp = std::env::temp_dir().join(format!("mrcode-gdb-dap-test-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&temp);
    std::fs::create_dir_all(&temp).unwrap();
    let source = temp.join("main.c");
    let program = temp.join("main");
    std::fs::write(
        &source,
        "#include <stdio.h>\nint add(int a, int b) {\n    int total = a + b;\n    return total;\n}\nint main(void) {\n    int value = add(2, 3);\n    printf(\"value=%d\\n\", value);\n    return 0;\n}\n",
    )
    .unwrap();
    let compiled = Command::new("gcc")
        .args(["-g", "-O0"])
        .arg(&source)
        .arg("-o")
        .arg(&program)
        .status()
        .expect("failed to run gcc");
    if !compiled.success() {
        return;
    }

    let session = DebugSession {
        id: "gdb-test-session".to_string(),
        name: "C Test".to_string(),
        state: DebugState::Stopped,
        adapter_type: "cppdbg".to_string(),
    };
    let adapter = std::sync::Arc::new(DebugAdapter::new_with_options(
        session,
        "gdb".to_string(),
        vec!["-q".to_string(), "-i=dap".to_string()],
        Some(temp.to_string_lossy().to_string()),
        HashMap::new(),
    ));
    let mut events = adapter.subscribe_events();
    adapter.start().await.unwrap();
    adapter.initialize().await.unwrap();
    let config = serde_json::json!({
        "program": program.to_string_lossy(),
        "args": [],
        "cwd": temp.to_string_lossy(),
        "stopAtEntry": false,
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
    assert!(initialized.is_ok(), "gdb adapter did not send initialized event");
    let breakpoints = adapter
        .set_breakpoints(
            serde_json::json!({"name": "main.c", "path": source.to_string_lossy()}),
            vec![mrcode_dap::SourceBreakpoint {
                line: 8,
                column: None,
                condition: None,
                hit_condition: None,
                log_message: None,
            }],
        )
        .await
        .unwrap();
    assert!(!breakpoints.is_empty());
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
    assert!(stopped.is_ok(), "gdb adapter did not emit stopped event");
    let threads = adapter.request("threads", Some(serde_json::json!({}))).await.unwrap();
    let thread_id = threads["threads"][0]["id"].as_i64().unwrap();
    let stack = adapter
        .request("stackTrace", Some(serde_json::json!({"threadId": thread_id})))
        .await
        .unwrap();
    assert!(!stack["stackFrames"].as_array().unwrap().is_empty());
    let frame_id = stack["stackFrames"][0]["id"].as_i64().unwrap();
    let scopes = adapter
        .request("scopes", Some(serde_json::json!({"frameId": frame_id})))
        .await
        .unwrap();
    let locals = scopes["scopes"][0]["variablesReference"].as_i64().unwrap();
    let variables = adapter
        .request("variables", Some(serde_json::json!({"variablesReference": locals})))
        .await
        .unwrap();
    assert!(variables["variables"]
        .as_array()
        .unwrap()
        .iter()
        .any(|variable| variable["name"] == "value"));
    let evaluated = adapter
        .request(
            "evaluate",
            Some(serde_json::json!({
                "expression": "value",
                "frameId": frame_id,
                "context": "watch"
            })),
        )
        .await
        .unwrap();
    assert_eq!(evaluated["result"].as_str().unwrap_or_default(), "5");
    let result = adapter
        .request("continue", Some(serde_json::json!({"threadId": thread_id})))
        .await
        .unwrap();
    assert!(result.is_null() || result.is_object());
    let _ = adapter.request("disconnect", Some(serde_json::json!({}))).await;
    let _ = adapter.stop().await;
    let _ = std::fs::remove_dir_all(&temp);
}
