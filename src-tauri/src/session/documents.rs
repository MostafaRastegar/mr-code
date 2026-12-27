use super::ipc::FILE_IO_TIMEOUT_SECS;
use super::{PositionPayload, RangePayload, SessionEvent, SessionManager, TextEditPayload};
use crate::commands::TextDocumentContentChange;
use mrcode_extension_host::PathValidator;
use once_cell::sync::Lazy;
use regex::Regex;
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::fs;
use std::path::Path;
use tokio::time::Duration;
use tracing::warn;

static SNIPPET_PLACEHOLDER_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"\$\{(\d+):([^}]*)\}").expect("snippet placeholder regex is valid"));
static SNIPPET_TABSTOP_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"\$(\d+)").expect("snippet tabstop regex is valid"));

impl SessionManager {
    pub(super) async fn read_document_content(&self, path: &str) -> Result<String, String> {
        let validator = self.path_validator.read().await.clone();
        let path_owned = path.to_string();
        tokio::time::timeout(
            Duration::from_secs(FILE_IO_TIMEOUT_SECS),
            tokio::task::spawn_blocking(move || {
                let validated = validator
                    .validate_path(&path_owned)
                    .map_err(|e| format!("NoPermissions: {}", PathValidator::sanitize_error(&e)))?;
                fs::read_to_string(&validated)
                    .map_err(|e| format!("Failed to read document {}: {}", path_owned, e))
            }),
        )
        .await
        .map_err(|_| format!("Failed to read document {}: read timed out", path))?
        .map_err(|e| format!("Task failed: {}", e))?
    }

    pub(super) async fn open_text_document(&self, path: &str) -> Result<Value, String> {
        if let Some(snapshot) = self.open_documents.read().await.get(path).cloned() {
            return Ok(snapshot);
        }
        let content = self.read_document_content(path).await?;
        let eol = if content.contains("\r\n") { 2 } else { 1 };
        let version = self.get_document_version(path).await;

        Ok(json!({
            "uri": path,
            "text": content,
            "languageId": Self::detect_language_id(path),
            "version": version,
            "isDirty": false,
            "eol": eol,
        }))
    }

    pub(super) async fn update_open_document_snapshot(
        &self, path: &str, content: &str, version: i32, is_dirty: bool,
    ) {
        let mut documents = self.open_documents.write().await;
        if let Some(snapshot) = documents.get_mut(path) {
            snapshot["text"] = json!(content);
            snapshot["version"] = json!(version);
            snapshot["isDirty"] = json!(is_dirty);
            snapshot["eol"] = json!(if content.contains("\r\n") { 2 } else { 1 });
        }
    }

    pub(super) async fn open_document_text(&self, path: &str) -> Option<String> {
        self.open_documents
            .read()
            .await
            .get(path)
            .and_then(|snapshot| snapshot.get("text").and_then(|value| value.as_str()))
            .map(|value| value.to_string())
    }

    pub(super) async fn persist_document(&self, path: &str, content: &str) -> Result<i32, String> {
        let validator = self.path_validator.read().await.clone();
        let path_owned = path.to_string();
        let content_owned = content.to_string();
        tokio::time::timeout(
            Duration::from_secs(FILE_IO_TIMEOUT_SECS),
            tokio::task::spawn_blocking(move || {
                let validated = validator
                    .validate_path(&path_owned)
                    .map_err(|e| format!("NoPermissions: {}", PathValidator::sanitize_error(&e)))?;
                if let Some(parent) = validated.parent() {
                    fs::create_dir_all(parent).map_err(|err| {
                        format!("Failed to prepare document directory {:?}: {}", parent, err)
                    })?;
                }
                fs::write(&validated, content_owned)
                    .map_err(|e| format!("Failed to save document {}: {}", path_owned, e))
            }),
        )
        .await
        .map_err(|_| format!("Failed to save document {}: write timed out", path))?
        .map_err(|e| format!("Task failed: {}", e))??;

        let version = self.bump_document_version(path).await;
        self.update_open_document_snapshot(path, content, version, false).await;
        self.emit_event(SessionEvent::DocumentChanged {
            path: path.to_string(),
            version,
            content: Some(content.to_string()),
            is_dirty: Some(false),
        });

        Ok(version)
    }

    pub(super) async fn apply_document_edits(
        &self, path: &str, base_content: Option<&str>, edits: &mut [TextEditPayload],
        end_of_line: Option<i32>, in_memory: bool,
    ) -> Result<(String, i32), String> {
        let original = if let Some(base) = base_content {
            base.to_string()
        } else if let Some(text) = self.open_document_text(path).await {
            text
        } else {
            self.read_document_content(path).await?
        };
        let updated = Self::apply_text_edits(&original, edits, end_of_line)?;
        let has_open_document = self.open_documents.read().await.contains_key(path);
        if in_memory || has_open_document {
            let version = self.bump_document_version(path).await;
            self.emit_in_memory_document_change(path, &updated, version, true).await;
            Ok((updated, version))
        } else {
            let version = self.persist_document(path, &updated).await?;
            Ok((updated, version))
        }
    }

    pub(super) async fn emit_in_memory_document_change(
        &self, path: &str, content: &str, version: i32, is_dirty: bool,
    ) {
        self.update_open_document_snapshot(path, content, version, is_dirty).await;
        self.emit_event(SessionEvent::DocumentChanged {
            path: path.to_string(),
            version,
            content: Some(content.to_string()),
            is_dirty: Some(is_dirty),
        });
    }

    async fn get_document_version(&self, path: &str) -> i32 {
        let mut map = self.document_versions.write().await;
        let entry = map.entry(path.to_string()).or_insert(1);
        *entry
    }

    pub(super) async fn bump_document_version(&self, path: &str) -> i32 {
        let mut map = self.document_versions.write().await;
        let entry = map.entry(path.to_string()).or_insert(1);
        *entry += 1;
        *entry
    }

    pub(super) fn detect_language_id(path: &str) -> &'static str {
        match Path::new(path)
            .extension()
            .and_then(|ext| ext.to_str())
            .unwrap_or_default()
            .to_ascii_lowercase()
            .as_str()
        {
            "rs" => "rust",
            "ts" => "typescript",
            "tsx" => "typescriptreact",
            "js" => "javascript",
            "jsx" => "javascriptreact",
            "py" => "python",
            "java" => "java",
            "cs" => "csharp",
            "cpp" | "cxx" | "cc" | "h" | "hpp" => "cpp",
            "go" => "go",
            "rb" => "ruby",
            "swift" => "swift",
            "kt" => "kotlin",
            "php" => "php",
            "json" => "json",
            "yaml" | "yml" => "yaml",
            "toml" => "toml",
            "md" => "markdown",
            "html" | "htm" => "html",
            "css" | "scss" | "less" => "css",
            _ => "plaintext",
        }
    }

    pub(super) fn snippet_to_plain(snippet: &str) -> String {
        let mut result = SNIPPET_PLACEHOLDER_RE.replace_all(snippet, "$2").into_owned();
        result = SNIPPET_TABSTOP_RE.replace_all(&result, "").into_owned();
        result.replace("\\$", "$")
    }

    pub(super) fn parse_snippet_locations(location: Option<&Value>) -> Vec<RangePayload> {
        fn push_location(target: &mut Vec<RangePayload>, value: &Value) {
            if let Ok(range) = serde_json::from_value::<RangePayload>(value.clone()) {
                target.push(range);
                return;
            }

            if let Ok(position) = serde_json::from_value::<PositionPayload>(value.clone()) {
                target.push(RangePayload::from_position(position));
            }
        }

        let mut ranges = Vec::new();
        match location {
            Some(Value::Array(items)) => {
                for item in items {
                    push_location(&mut ranges, item);
                }
            }
            Some(value) => push_location(&mut ranges, value),
            None => {}
        }

        if ranges.is_empty() {
            ranges.push(RangePayload::from_position(PositionPayload { line: 0, character: 0 }));
        }

        ranges
    }

    pub(super) fn apply_text_edits(
        original: &str, edits: &mut [TextEditPayload], end_of_line: Option<i32>,
    ) -> Result<String, String> {
        let original_crlf = original.contains("\r\n");
        let mut normalized =
            if original_crlf { original.replace("\r\n", "\n") } else { original.to_string() };

        let line_offsets = Self::build_line_offsets(&normalized);
        let mut resolved: Vec<(usize, usize, String)> = Vec::with_capacity(edits.len());

        for edit in edits.iter() {
            let start = Self::offset_for_position(&normalized, &line_offsets, &edit.range.start)?;
            let end = Self::offset_for_position(&normalized, &line_offsets, &edit.range.end)?;
            let end = end.max(start);
            resolved.push((start, end, edit.new_text.replace("\r\n", "\n")));
        }

        resolved.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));

        for (start, end, replacement) in resolved {
            if end > normalized.len() || start > end {
                return Err("Text edit range is out of bounds".to_string());
            }
            normalized.replace_range(start..end, &replacement);
        }

        let newline = match end_of_line {
            Some(2) => "\r\n",
            Some(1) => "\n",
            _ => {
                if original_crlf {
                    "\r\n"
                } else {
                    "\n"
                }
            }
        };

        let result = if newline == "\n" { normalized } else { normalized.replace("\n", newline) };

        Ok(result)
    }

    fn build_line_offsets(text: &str) -> Vec<usize> {
        let mut offsets = vec![0];
        for (idx, ch) in text.char_indices() {
            if ch == '\n' {
                offsets.push(idx + 1);
            }
        }
        offsets
    }

    fn offset_for_position(
        text: &str, offsets: &[usize], position: &PositionPayload,
    ) -> Result<usize, String> {
        if offsets.is_empty() {
            return Ok(0);
        }

        let line_index = position.line.min(offsets.len() - 1);
        let line_start = offsets[line_index];
        let line_end = if line_index + 1 < offsets.len() {
            offsets[line_index + 1].saturating_sub(1)
        } else {
            text.len()
        };

        let line_text = &text[line_start..line_end];
        let total_chars = line_text.chars().count();
        let target_chars = position.character.min(total_chars);

        let mut byte_offset = line_start;
        for (consumed, (idx, ch)) in line_text.char_indices().enumerate() {
            if consumed == target_chars {
                byte_offset = line_start + idx;
                break;
            }
            byte_offset = line_start + idx + ch.len_utf8();
        }

        if target_chars == total_chars {
            byte_offset = line_end;
        }

        Ok(byte_offset)
    }

    pub(super) async fn update_decorations(
        &self, uri: &str, key: &str, decorations: Value,
    ) -> Result<(), String> {
        let normalized = self.normalize_decorations(key, decorations).await?;

        {
            let mut map = self.editor_decorations.write().await;
            let entry = map.entry(uri.to_string()).or_insert_with(HashMap::new);
            if normalized.is_empty() {
                entry.remove(key);
                if entry.is_empty() {
                    map.remove(uri);
                }
            } else {
                entry.insert(key.to_string(), Value::Array(normalized.clone()));
            }
        }

        self.emit_event(SessionEvent::EditorDecorations {
            uri: uri.to_string(),
            key: key.to_string(),
            decorations: Value::Array(normalized),
        });

        Ok(())
    }

    pub(super) async fn dispose_decorations(&self, key: &str) -> Result<(), String> {
        let mut affected = Vec::new();
        {
            let mut map = self.editor_decorations.write().await;
            for (uri, decorations) in map.iter_mut() {
                if decorations.remove(key).is_some() {
                    affected.push(uri.clone());
                }
            }
            map.retain(|_, decorations| !decorations.is_empty());
        }
        {
            let mut types = self.decoration_types.write().await;
            types.remove(key);
        }

        for uri in affected {
            self.emit_event(SessionEvent::EditorDecorations {
                uri: uri.clone(),
                key: key.to_string(),
                decorations: Value::Array(Vec::new()),
            });
        }

        Ok(())
    }

    async fn normalize_decorations(
        &self, key: &str, decorations: Value,
    ) -> Result<Vec<Value>, String> {
        let base_options = {
            let map = self.decoration_types.read().await;
            map.get(key).cloned().unwrap_or(Value::Object(Map::new()))
        };

        let mut normalized = Vec::new();
        let entries = match decorations {
            Value::Array(arr) => arr,
            Value::Null => Vec::new(),
            other => vec![other],
        };

        for entry in entries {
            let (range, hover, specific_options) = if let Ok(range) =
                serde_json::from_value::<RangePayload>(entry.clone())
            {
                (range, None, None)
            } else if let Some(range_value) = entry.get("range") {
                let range = serde_json::from_value::<RangePayload>(range_value.clone())
                    .map_err(|e| format!("Invalid decoration range payload: {}", e))?;
                let hover = entry.get("hoverMessage").cloned();
                let specific = entry.get("renderOptions").or_else(|| entry.get("options")).cloned();
                (range, hover, specific)
            } else {
                continue;
            };

            let merged_options =
                Self::merge_decoration_options(&base_options, specific_options.as_ref());
            let mut map = Map::new();
            map.insert("range".into(), serde_json::to_value(&range).unwrap_or(Value::Null));
            map.insert("options".into(), merged_options);
            if let Some(hover_msg) = hover {
                map.insert("hoverMessage".into(), hover_msg);
            }
            normalized.push(Value::Object(map));
        }

        Ok(normalized)
    }

    fn merge_decoration_options(base: &Value, specific: Option<&Value>) -> Value {
        let mut merged = match base {
            Value::Object(obj) => obj.clone(),
            _ => Map::new(),
        };

        if let Some(Value::Object(spec)) = specific {
            for (key, value) in spec {
                merged.insert(key.clone(), value.clone());
            }
        }

        Value::Object(merged)
    }

    pub async fn notify_editor_selection(
        &self, uri: &str, selection: Value, selections: Value,
    ) -> Result<(), String> {
        let payload = json!({
            "uri": uri,
            "selection": selection,
            "selections": selections,
        });
        if !self.is_extension_host_running().await {
            return Ok(());
        }
        self.ipc_manager.request("main", "selectionChanged", payload).await?;
        Ok(())
    }

    pub async fn notify_editor_visible_ranges(
        &self, uri: &str, ranges: Value,
    ) -> Result<(), String> {
        let payload = json!({
            "uri": uri,
            "ranges": ranges,
        });
        if !self.is_extension_host_running().await {
            return Ok(());
        }
        self.ipc_manager.request("main", "visibleRangesChanged", payload).await?;
        Ok(())
    }

    pub async fn notify_editor_diagnostics(
        &self, uri: &str, diagnostics: Value,
    ) -> Result<(), String> {
        let payload = json!({
            "uri": uri,
            "diagnostics": diagnostics,
        });
        if !self.is_extension_host_running().await {
            return Ok(());
        }
        self.ipc_manager
            .request("main", "workspaceDiagnosticsChanged", payload)
            .await?;
        Ok(())
    }

    fn open_document_snapshot(
        path: &str, content: &str, language_id: &str, version: u64, is_dirty: bool,
    ) -> Value {
        let eol = if content.contains("\r\n") { 2 } else { 1 };
        json!({
            "uri": path,
            "text": content,
            "languageId": language_id,
            "version": version,
            "isDirty": is_dirty,
            "eol": eol,
        })
    }

    async fn send_to_extension_host(&self, message_type: &str, payload: Value) {
        if !self.is_extension_host_running().await {
            return;
        }
        if let Err(err) = self.ipc_manager.request("main", message_type, payload).await {
            warn!("[Documents] Failed to send {} to extension host: {}", message_type, err);
        }
    }

    pub async fn notify_editor_document_opened(
        &self, path: &str, content: &str, language_id: &str, version: u64, is_dirty: bool,
    ) -> Result<(), String> {
        let snapshot = Self::open_document_snapshot(path, content, language_id, version, is_dirty);
        self.open_documents.write().await.insert(path.to_string(), snapshot.clone());
        self.send_to_extension_host("textDocumentOpened", snapshot).await;
        Ok(())
    }

    pub async fn notify_editor_document_changed(
        &self, path: &str, content: &str, language_id: &str, version: u64, is_dirty: bool,
    ) -> Result<(), String> {
        let previous_content = self
            .open_documents
            .read()
            .await
            .get(path)
            .and_then(|snapshot| snapshot.get("text").and_then(|value| value.as_str()))
            .map(|value| value.to_string());
        let snapshot = Self::open_document_snapshot(path, content, language_id, version, is_dirty);
        self.open_documents.write().await.insert(path.to_string(), snapshot);
        let content_changes = previous_content
            .as_deref()
            .filter(|previous| *previous != content)
            .and_then(|previous| compute_content_change(previous, content))
            .map(|change| vec![change])
            .unwrap_or_default();
        let payload = json!({
            "uri": path,
            "text": content,
            "languageId": language_id,
            "version": version,
            "isDirty": is_dirty,
            "contentChanges": content_changes,
        });
        self.send_to_extension_host("textDocumentChanged", payload).await;
        Ok(())
    }

    pub async fn notify_editor_document_saved(
        &self, path: &str, content: &str, language_id: &str, version: u64,
    ) -> Result<(), String> {
        let snapshot = Self::open_document_snapshot(path, content, language_id, version, false);
        self.open_documents.write().await.insert(path.to_string(), snapshot.clone());
        self.send_to_extension_host("textDocumentSaved", snapshot).await;
        Ok(())
    }

    pub async fn notify_editor_document_closed(&self, path: &str) -> Result<(), String> {
        self.open_documents.write().await.remove(path);
        let mut active = self.active_editor.write().await;
        if active.as_deref() == Some(path) {
            *active = None;
        }
        drop(active);
        self.send_to_extension_host("textDocumentClosed", json!({ "uri": path })).await;
        Ok(())
    }

    pub async fn notify_editor_active_changed(&self, path: Option<&str>) -> Result<(), String> {
        *self.active_editor.write().await = path.map(|value| value.to_string());
        self.send_to_extension_host("activeEditorChanged", json!({ "uri": path })).await;
        Ok(())
    }

    pub async fn get_open_documents_snapshot(&self) -> Value {
        let documents = self.open_documents.read().await;
        let mut values: Vec<Value> = documents.values().cloned().collect();
        values.sort_by(|left, right| {
            let left_uri = left.get("uri").and_then(|value| value.as_str()).unwrap_or("");
            let right_uri = right.get("uri").and_then(|value| value.as_str()).unwrap_or("");
            left_uri.cmp(right_uri)
        });
        let active = self.active_editor.read().await.clone();
        json!({
            "documents": values,
            "activeEditor": active,
        })
    }

    pub async fn forward_document_change(
        &self, uri: &str, version: u64, changes: &[TextDocumentContentChange],
    ) -> Result<(), String> {
        let content_changes: Vec<Value> = changes
            .iter()
            .map(|change| {
                let range = change.range.as_ref().map(|r| {
                    json!({
                        "startLineNumber": r.start.line + 1,
                        "startColumn": r.start.character + 1,
                        "endLineNumber": r.end.line + 1,
                        "endColumn": r.end.character + 1,
                    })
                });
                json!({
                    "range": range,
                    "rangeOffset": change.range_offset,
                    "rangeLength": change.range_length,
                    "text": change.text,
                })
            })
            .collect();

        let payload = json!({
            "uri": uri,
            "version": version,
            "contentChanges": content_changes,
        });

        if self.is_extension_host_running().await {
            let _ = self.ipc_manager.request("main", "textDocumentChanged", payload).await;
        }

        Ok(())
    }
}

fn position_for_char_index(text: &str, target: usize) -> PositionPayload {
    let mut line = 0usize;
    let mut character = 0usize;
    for (index, ch) in text.chars().enumerate() {
        if index >= target {
            break;
        }
        if ch == '\n' {
            line += 1;
            character = 0;
        } else {
            character += 1;
        }
    }
    PositionPayload { line, character }
}

fn compute_content_change(previous: &str, next: &str) -> Option<Value> {
    let previous_chars: Vec<char> = previous.chars().collect();
    let next_chars: Vec<char> = next.chars().collect();
    let mut start = 0usize;
    let max_prefix = previous_chars.len().min(next_chars.len());
    while start < max_prefix && previous_chars[start] == next_chars[start] {
        start += 1;
    }
    let mut previous_end = previous_chars.len();
    let mut next_end = next_chars.len();
    while previous_end > start
        && next_end > start
        && previous_chars[previous_end - 1] == next_chars[next_end - 1]
    {
        previous_end -= 1;
        next_end -= 1;
    }
    let replacement: String = next_chars[start..next_end].iter().collect();
    let start_position = position_for_char_index(previous, start);
    let end_position = position_for_char_index(previous, previous_end);
    Some(json!({
        "range": {
            "start": start_position,
            "end": end_position,
        },
        "rangeOffset": start,
        "rangeLength": previous_end - start,
        "text": replacement,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn edit(line: usize, character: usize, end_line: usize, end_character: usize, text: &str) -> TextEditPayload {
        TextEditPayload {
            range: RangePayload {
                start: PositionPayload { line, character },
                end: PositionPayload { line: end_line, character: end_character },
            },
            new_text: text.to_string(),
        }
    }

    #[test]
    fn apply_text_edits_handles_multiple_edits_and_unicode() {
        let original = "héllo wörld\nsecond línea\n";
        let mut edits = vec![
            edit(0, 0, 0, 5, "hi"),
            edit(1, 7, 1, 12, "line"),
            edit(0, 6, 0, 11, "there"),
        ];
        let result = SessionManager::apply_text_edits(original, &mut edits, None).unwrap();
        assert_eq!(result, "hi there\nsecond line\n");
    }

    #[test]
    fn apply_text_edits_preserves_crlf_when_requested() {
        let original = "one\r\ntwo\r\n";
        let mut edits = vec![edit(1, 0, 1, 3, "three")];
        let result = SessionManager::apply_text_edits(original, &mut edits, None).unwrap();
        assert_eq!(result, "one\r\nthree\r\n");

        let mut edits = vec![edit(0, 0, 0, 3, "uno")];
        let result = SessionManager::apply_text_edits(original, &mut edits, Some(1)).unwrap();
        assert_eq!(result, "uno\ntwo\n");
    }

    #[test]
    fn compute_content_change_finds_minimal_range() {
        let change = compute_content_change("one\ntwo\n", "one\nTWO\n").unwrap();
        assert_eq!(change["range"]["start"]["line"], 1);
        assert_eq!(change["range"]["start"]["character"], 0);
        assert_eq!(change["range"]["end"]["line"], 1);
        assert_eq!(change["range"]["end"]["character"], 3);
        assert_eq!(change["text"], "TWO");
        assert_eq!(change["rangeLength"], 3);
    }

    #[test]
    fn snippet_to_plain_replaces_placeholders_and_tabstops() {
        assert_eq!(SessionManager::snippet_to_plain("fn ${1:name}() { $0 }"), "fn name() {  }");
    }
}
