use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

const DEFAULT_FILE_NAME: &str = "settings.json";
const WORKSPACE_SETTINGS_RELATIVE: &str = ".vscode/settings.json";

pub struct ConfigurationStore {
    path: PathBuf,
    global: Map<String, Value>,
    workspace_path: Option<PathBuf>,
    workspace: Map<String, Value>,
    defaults_by_owner: BTreeMap<String, Map<String, Value>>,
}

impl ConfigurationStore {
    pub fn new(path: PathBuf) -> Result<Self, String> {
        let global = load_flat(&path)?;
        Ok(Self {
            path,
            global,
            workspace_path: None,
            workspace: Map::new(),
            defaults_by_owner: BTreeMap::new(),
        })
    }

    pub fn empty(path: PathBuf) -> Self {
        Self {
            path,
            global: Map::new(),
            workspace_path: None,
            workspace: Map::new(),
            defaults_by_owner: BTreeMap::new(),
        }
    }

    pub fn set_extension_defaults(&mut self, owner: &str, defaults: Map<String, Value>) {
        for (key, default) in &defaults {
            if default.is_string() {
                reconcile_string_leaf(&mut self.global, key);
                reconcile_string_leaf(&mut self.workspace, key);
            }
        }
        self.prune_global_defaults(&defaults);
        self.defaults_by_owner.insert(owner.to_string(), defaults);
    }

    pub fn prune_global_defaults(&mut self, defaults: &Map<String, Value>) -> bool {
        let mut removed = false;
        for (key, default) in defaults {
            if self.global.get(key) == Some(default) {
                self.global.remove(key);
                removed = true;
            }
            if default.is_object() {
                let mut flat_defaults = Map::new();
                flatten_into(key, default, &mut flat_defaults, false);
                for (flat_key, flat_value) in flat_defaults {
                    if self.global.get(&flat_key) == Some(&flat_value) {
                        self.global.remove(&flat_key);
                        removed = true;
                    }
                }
            }
        }
        if removed {
            let _ = self.save_global();
        }
        removed
    }

    pub fn set_core_defaults(&mut self, data: Value) -> Result<(), String> {
        let defaults = value_to_flat(&data);
        self.prune_global_defaults(&defaults);
        self.defaults_by_owner
            .insert("__mrcode_core__".to_string(), defaults);
        Ok(())
    }

    pub fn remove_extension_defaults(&mut self, owner: &str) {
        self.defaults_by_owner.remove(owner);
    }

    fn defaults_flat_map(&self) -> Map<String, Value> {
        let mut merged = Map::new();
        for defaults in self.defaults_by_owner.values() {
            for (key, value) in defaults {
                merged.entry(key.clone()).or_insert_with(|| value.clone());
            }
        }
        merged
    }

    pub fn default_in_dir(dir: &Path) -> Result<Self, String> {
        let path = dir.join(DEFAULT_FILE_NAME);
        Self::new(path)
    }

    pub fn set_workspace_path(&mut self, workspace_root: Option<PathBuf>) -> Result<(), String> {
        let next_path = workspace_root.map(|root| root.join(WORKSPACE_SETTINGS_RELATIVE));
        match next_path {
            Some(path) => {
                let workspace = load_flat(&path)?;
                self.workspace_path = Some(path);
                self.workspace = workspace;
            }
            None => {
                self.workspace_path = None;
                self.workspace = Map::new();
            }
        }
        Ok(())
    }

    fn effective_flat_map(&self) -> Map<String, Value> {
        let mut merged = Map::new();
        merge_layer(&mut merged, &self.defaults_flat_map());
        merge_layer(&mut merged, &self.global);
        merge_layer(&mut merged, &self.workspace);
        merged
    }

    fn user_flat_map(&self) -> Map<String, Value> {
        let mut merged = Map::new();
        merge_layer(&mut merged, &self.global);
        merge_layer(&mut merged, &self.workspace);
        merged
    }

    pub fn user_flat(&self) -> Value {
        Value::Object(self.user_flat_map())
    }

    pub fn flat_layers(&self) -> Value {
        json!({
            "defaults": Value::Object(self.defaults_flat_map()),
            "global": Value::Object(self.global.clone()),
            "workspace": Value::Object(self.workspace.clone()),
            "effective": Value::Object(self.effective_flat_map()),
        })
    }

    pub fn snapshot(&self, section: Option<&str>) -> Value {
        let effective = self.effective_flat_map();
        let Some(section_path) = section.filter(|value| !value.is_empty()) else {
            return flat_to_nested(&effective);
        };

        if let Some(value) = effective.get(section_path) {
            return value.clone();
        }

        let prefix = format!("{}.", section_path);
        let mut section_map = Map::new();
        for (key, value) in effective {
            if let Some(rest) = key.strip_prefix(&prefix) {
                insert_nested(&mut section_map, rest, value);
            }
        }
        Value::Object(section_map)
    }

    pub fn update_scoped(
        &mut self, section: Option<&str>, key: &str, value: Value, target: Option<&str>,
    ) -> Result<bool, String> {
        let full_key = join_config_key(section, key);
        let use_workspace = target_is_workspace(target, self.workspace_path.is_some());

        if use_workspace {
            let changed = if value.is_null() {
                self.workspace.remove(&full_key).is_some()
            } else if has_leaf_ancestor(&self.workspace, &full_key) {
                false
            } else {
                let changed = self.workspace.get(&full_key) != Some(&value);
                if changed {
                    remove_descendant_keys(&mut self.workspace, &full_key);
                    self.workspace.insert(full_key, value);
                }
                changed
            };
            if changed {
                self.save_workspace()?;
            }
            return Ok(changed);
        }

        let previous = self.global.clone();
        let changed = if value.is_null() {
            self.global.remove(&full_key).is_some()
        } else if has_leaf_ancestor(&self.global, &full_key) {
            false
        } else {
            let changed = self.global.get(&full_key) != Some(&value);
            if changed {
                remove_descendant_keys(&mut self.global, &full_key);
                self.global.insert(full_key, value);
            }
            changed
        };

        if changed {
            if let Err(err) = self.save_global() {
                self.global = previous;
                return Err(err);
            }
        }

        Ok(changed)
    }

    pub fn merge_global(&mut self, data: Value) -> Result<Vec<String>, String> {
        let previous = self.global.clone();
        let mut changed = Vec::new();
        for (key, value) in value_to_flat_with_nulls(&data) {
            if value.is_null() {
                if self.global.remove(&key).is_some() {
                    changed.push(key);
                }
            } else if has_leaf_ancestor(&self.global, &key) {
                continue;
            } else if self.global.get(&key) != Some(&value) {
                remove_descendant_keys(&mut self.global, &key);
                self.global.insert(key.clone(), value);
                changed.push(key);
            }
        }
        if changed.is_empty() {
            return Ok(changed);
        }
        if let Err(err) = self.save_global() {
            self.global = previous;
            return Err(err);
        }
        Ok(changed)
    }

    fn save_global(&self) -> Result<(), String> {
        let nested = flat_to_nested(&self.global);
        let content = serde_json::to_string_pretty(&nested)
            .map_err(|e| format!("Failed to serialize configuration: {}", e))?;
        atomic_write(&self.path, &content)
    }

    fn save_workspace(&self) -> Result<(), String> {
        let Some(path) = self.workspace_path.as_ref() else {
            return Ok(());
        };
        let content = serde_json::to_string_pretty(&Value::Object(self.workspace.clone()))
            .map_err(|e| format!("Failed to serialize workspace configuration: {}", e))?;
        atomic_write(path, &content)
    }
}

fn load_flat(path: &Path) -> Result<Map<String, Value>, String> {
    if !path.exists() {
        return Ok(Map::new());
    }
    let content = fs::read_to_string(path)
        .map_err(|e| format!("Failed to read configuration file {:?}: {}", path, e))?;
    if content.trim().is_empty() {
        return Ok(Map::new());
    }
    let value = super::parse_jsonc(&content)
        .map_err(|e| format!("Failed to parse configuration file {:?}: {}", path, e))?;
    Ok(value_to_flat(&value))
}

fn target_is_workspace(target: Option<&str>, has_workspace: bool) -> bool {
    let normalized = target.map(|value| value.trim().to_ascii_lowercase());
    match normalized.as_deref() {
        Some("1") | Some("global") | Some("user") => false,
        Some("2") | Some("workspace") | Some("3") | Some("workspacefolder")
        | Some("workspace_folder") => has_workspace,
        Some("") | None | Some("null") => has_workspace,
        Some(_) => false,
    }
}

fn join_config_key(section: Option<&str>, key: &str) -> String {
    match section.filter(|value| !value.is_empty()) {
        Some(section) if key.starts_with(&format!("{}.", section)) => key.to_string(),
        Some(section) if !key.is_empty() => format!("{}.{}", section, key),
        _ => key.to_string(),
    }
}

fn merge_layer(target: &mut Map<String, Value>, layer: &Map<String, Value>) {
    for (key, value) in layer {
        match (target.get_mut(key), value) {
            (Some(existing), Value::Object(incoming)) if existing.is_object() => {
                merge_json_object(existing.as_object_mut().expect("object"), incoming);
            }
            _ => {
                target.insert(key.clone(), value.clone());
            }
        }
    }
}

fn merge_json_object(target: &mut Map<String, Value>, incoming: &Map<String, Value>) {
    for (key, value) in incoming {
        match (target.get_mut(key), value) {
            (Some(existing), Value::Object(next)) if existing.is_object() => {
                merge_json_object(existing.as_object_mut().expect("object"), next);
            }
            _ => {
                target.insert(key.clone(), value.clone());
            }
        }
    }
}

fn value_to_flat(value: &Value) -> Map<String, Value> {
    value_to_flat_inner(value, false)
}

fn value_to_flat_with_nulls(value: &Value) -> Map<String, Value> {
    value_to_flat_inner(value, true)
}

fn value_to_flat_inner(value: &Value, include_nulls: bool) -> Map<String, Value> {
    let mut result = Map::new();
    let Some(object) = value.as_object() else {
        return result;
    };
    for (key, entry) in object {
        if entry.is_null() && !include_nulls {
            continue;
        }
        if key.contains('.') || key.starts_with('[') {
            result.insert(key.clone(), entry.clone());
        } else {
            flatten_into(key, entry, &mut result, include_nulls);
        }
    }
    result
}

fn flatten_into(prefix: &str, value: &Value, out: &mut Map<String, Value>, include_nulls: bool) {
    match value {
        Value::Object(object)
            if !object.is_empty()
                && !object
                    .keys()
                    .any(|key| key.contains('.') || key.starts_with('[')) =>
        {
            for (key, entry) in object {
                flatten_into(&format!("{}.{}", prefix, key), entry, out, include_nulls);
            }
        }
        Value::Null if !include_nulls => {}
        _ => {
            out.insert(prefix.to_string(), value.clone());
        }
    }
}

fn has_leaf_ancestor(flat: &Map<String, Value>, key: &str) -> bool {
    key.match_indices('.')
        .any(|(index, _)| flat.get(&key[..index]).is_some_and(|value| !value.is_object()))
}

fn remove_descendant_keys(flat: &mut Map<String, Value>, key: &str) {
    let prefix = format!("{}.", key);
    flat.retain(|existing, _| !existing.starts_with(&prefix));
}

fn reconcile_string_leaf(flat: &mut Map<String, Value>, key: &str) {
    let prefix = format!("{}.", key);
    let mut descendants = Map::new();
    for (existing, value) in flat.iter() {
        let Some(rest) = existing.strip_prefix(&prefix) else {
            continue;
        };
        if !rest.is_empty() {
            descendants.insert(rest.to_string(), value.clone());
        }
    }
    if descendants.is_empty() {
        return;
    }
    let parent_exists = flat.contains_key(key);
    remove_descendant_keys(flat, key);
    if parent_exists {
        return;
    }
    let nested = flat_to_nested(&descendants);
    if let Ok(serialized) = serde_json::to_string(&nested) {
        flat.insert(key.to_string(), Value::String(serialized));
    }
}

fn flat_to_nested(flat: &Map<String, Value>) -> Value {
    let mut root = Map::new();
    for (key, value) in flat {
        insert_nested(&mut root, key, value.clone());
    }
    Value::Object(root)
}

fn insert_nested(root: &mut Map<String, Value>, key: &str, value: Value) {
    let segments: Vec<&str> = key.split('.').filter(|segment| !segment.is_empty()).collect();
    if segments.is_empty() {
        return;
    }

    let mut current = root;
    for segment in &segments[..segments.len() - 1] {
        let entry = current
            .entry((*segment).to_string())
            .or_insert_with(|| Value::Object(Map::new()));
        if !entry.is_object() {
            return;
        }
        current = entry.as_object_mut().expect("nested configuration segment must be an object");
    }
    current.insert(segments[segments.len() - 1].to_string(), value);
}

fn atomic_write(path: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create configuration directory {:?}: {}", parent, e))?;
    }

    let parent = path.parent().unwrap_or_else(|| Path::new("."));
    let temp_path = parent.join(format!(
        ".{}.tmp",
        path.file_name().and_then(|name| name.to_str()).unwrap_or(DEFAULT_FILE_NAME)
    ));

    let write_result = (|| -> Result<(), String> {
        fs::write(&temp_path, content).map_err(|e| {
            format!("Failed to write temporary configuration file {:?}: {}", temp_path, e)
        })?;
        fs::rename(&temp_path, path)
            .map_err(|e| format!("Failed to replace configuration file {:?}: {}", path, e))
    })();

    if let Err(err) = write_result {
        let _ = fs::remove_file(&temp_path);
        return Err(err);
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn user_settings_are_stored_and_read_back() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        fs::write(&path, r#"{ "mrcode.python.languageServer": "none" }"#).unwrap();
        let store = ConfigurationStore::new(path).unwrap();
        assert_eq!(
            store
                .snapshot(Some("mrcode.python"))
                .get("languageServer")
                .and_then(|value| value.as_str()),
            Some("none")
        );

        let mut fresh = ConfigurationStore::empty(dir.path().join("fresh.json"));
        fresh
            .update_scoped(Some("mrcode.python"), "languageServer", serde_json::json!("none"), Some("global"))
            .unwrap();
        assert_eq!(
            fresh
                .snapshot(Some("mrcode.python"))
                .get("languageServer")
                .and_then(|value| value.as_str()),
            Some("none")
        );
    }

    #[test]
    fn update_rolls_back_memory_when_save_fails() {
        let dir = tempfile::tempdir().unwrap();
        let blocking_file = dir.path().join("not-a-directory");
        fs::write(&blocking_file, "x").unwrap();
        let path = blocking_file.join("settings.json");

        let mut store = ConfigurationStore::empty(path);
        let result = store.update_scoped(Some("editor"), "fontSize", serde_json::json!(16), Some("global"));
        assert!(result.is_err());
        assert_eq!(store.snapshot(Some("editor")), serde_json::json!({}));
    }

    #[test]
    fn update_writes_atomically_without_leaving_temp_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let mut store = ConfigurationStore::new(path.clone()).unwrap();

        assert!(store.update_scoped(Some("editor"), "fontSize", serde_json::json!(18), Some("global")).unwrap());
        let saved: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(saved["editor"]["fontSize"], 18);

        let leftovers: Vec<_> = fs::read_dir(dir.path())
            .unwrap()
            .flatten()
            .map(|entry| entry.file_name().to_string_lossy().to_string())
            .filter(|name| name.ends_with(".tmp"))
            .collect();
        assert!(leftovers.is_empty());
    }

    #[test]
    fn leaf_setting_wins_over_stale_flattened_descendants() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        fs::write(
            &path,
            r#"{
                "mrc-agent.agentProfiles": "{\"build\":{\"providerID\":\"opencode-go\",\"id\":\"deepseek-v4.1-flash\",\"variant\":\"low\"}}",
                "mrc-agent.agentProfiles.build.id": "deepseek-v4.1-flash",
                "mrc-agent.agentProfiles.build.providerID": "opencode-go",
                "mrc-agent.agentProfiles.build.variant": "old"
            }"#,
        )
        .unwrap();

        let mut store = ConfigurationStore::new(path.clone()).unwrap();
        assert_eq!(
            store
                .snapshot(Some("mrc-agent"))
                .get("agentProfiles")
                .and_then(|value| value.as_str()),
            Some(r#"{"build":{"providerID":"opencode-go","id":"deepseek-v4.1-flash","variant":"low"}}"#)
        );

        store
            .update_scoped(Some("mrc-agent"), "isolateAgentProfiles", serde_json::json!(true), Some("global"))
            .unwrap();
        let saved: Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(
            saved["mrc-agent"]["agentProfiles"].as_str(),
            Some(r#"{"build":{"providerID":"opencode-go","id":"deepseek-v4.1-flash","variant":"low"}}"#)
        );
        assert!(saved.pointer("/mrc-agent/agentProfiles/build").is_none());

        let reloaded = ConfigurationStore::new(path).unwrap();
        assert_eq!(
            reloaded
                .snapshot(Some("mrc-agent"))
                .get("agentProfiles")
                .and_then(|value| value.as_str()),
            Some(r#"{"build":{"providerID":"opencode-go","id":"deepseek-v4.1-flash","variant":"low"}}"#)
        );
    }

    #[test]
    fn legacy_flattened_object_is_recovered_for_string_default() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        fs::write(
            &path,
            r#"{
                "mrc-agent": {
                    "agentProfiles": {
                        "build": {
                            "id": "deepseek-v4.1-flash",
                            "providerID": "opencode-go",
                            "variant": "low"
                        }
                    }
                }
            }"#,
        )
        .unwrap();
        let mut store = ConfigurationStore::new(path).unwrap();
        let mut defaults = Map::new();
        defaults.insert("mrc-agent.agentProfiles".to_string(), Value::String(String::new()));
        store.set_extension_defaults("mrc-agent", defaults);

        let snapshot = store.snapshot(Some("mrc-agent"));
        let raw = snapshot.get("agentProfiles").and_then(Value::as_str).unwrap();
        let parsed: Value = serde_json::from_str(raw).unwrap();
        assert_eq!(parsed["build"]["id"], "deepseek-v4.1-flash");
        assert_eq!(parsed["build"]["variant"], "low");
    }

    #[test]
    fn descendant_updates_do_not_override_leaf_setting() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        fs::write(
            &path,
            r#"{ "mrc-agent.agentProfiles": "{\"build\":{\"id\":\"m1\",\"providerID\":\"p\"}}" }"#,
        )
        .unwrap();
        let mut store = ConfigurationStore::new(path).unwrap();
        let changed = store
            .update_scoped(
                Some("mrc-agent"),
                "agentProfiles.build",
                serde_json::json!({ "id": "m2", "providerID": "p" }),
                Some("global"),
            )
            .unwrap();
        assert!(!changed);
        assert_eq!(
            store
                .snapshot(Some("mrc-agent"))
                .get("agentProfiles")
                .and_then(|value| value.as_str()),
            Some(r#"{"build":{"id":"m1","providerID":"p"}}"#)
        );
    }

    #[test]
    fn workspace_updates_are_scoped_and_preserved() {
        let dir = tempfile::tempdir().unwrap();
        let workspace = dir.path().join("project");
        fs::create_dir_all(workspace.join(".vscode")).unwrap();
        fs::write(
            workspace.join(".vscode/settings.json"),
            r##"{ "workbench.colorCustomizations": { "titleBar.activeBackground": "#112233" } }"##,
        )
        .unwrap();
        let mut store = ConfigurationStore::empty(dir.path().join("settings.json"));
        store.set_workspace_path(Some(workspace.clone())).unwrap();

        assert_eq!(
            store
                .snapshot(Some("workbench"))
                .get("colorCustomizations")
                .and_then(|value| value.get("titleBar.activeBackground"))
                .and_then(|value| value.as_str()),
            Some("#112233")
        );

        store
            .update_scoped(
                None,
                "peacock.color",
                serde_json::json!("#445566"),
                Some("2"),
            )
            .unwrap();

        let saved_workspace: Value = serde_json::from_str(
            &fs::read_to_string(workspace.join(".vscode/settings.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(saved_workspace["peacock.color"], "#445566");
        let saved_global = fs::read_to_string(dir.path().join("settings.json")).unwrap_or_default();
        assert!(!saved_global.contains("peacock.color"));
    }

    #[test]
    fn user_layer_excludes_defaults_and_prunes_leaked_default_values() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        fs::write(
            &path,
            r#"{
                "mrc-agent": {
                    "some": { "flag": true },
                    "keep": "custom"
                },
                "editor": { "fontSize": 15 }
            }"#,
        )
        .unwrap();

        let mut store = ConfigurationStore::new(path.clone()).unwrap();
        let mut defaults = Map::new();
        defaults.insert("mrc-agent.some.flag".to_string(), json!(true));
        defaults.insert("mrc-agent.keep".to_string(), json!("default"));
        store.set_extension_defaults("mrc-agent", defaults);

        let user = store.user_flat();
        assert!(user.get("mrc-agent.some.flag").is_none());
        assert_eq!(user.get("mrc-agent.keep").and_then(Value::as_str), Some("custom"));
        assert_eq!(user.get("editor.fontSize").and_then(Value::as_i64), Some(15));

        let saved: Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        assert!(saved.pointer("/mrc-agent/some/flag").is_none());
        assert_eq!(saved.pointer("/mrc-agent/keep").and_then(Value::as_str), Some("custom"));

        let effective = store.snapshot(Some("mrc-agent"));
        assert_eq!(effective.pointer("/some/flag").and_then(Value::as_bool), Some(true));
    }

    #[test]
    fn core_defaults_prune_global_and_nested_defaults_are_isolated() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        fs::write(
            &path,
            r#"{
                "editor": { "fontSize": 14, "tabSize": 4 },
                "mrc-agent": {
                    "autoApprove": {
                        "readAll": false,
                        "executeAll": true
                    }
                }
            }"#,
        )
        .unwrap();

        let mut store = ConfigurationStore::new(path.clone()).unwrap();
        store
            .set_core_defaults(json!({ "editor": { "fontSize": 14, "tabSize": 2 } }))
            .unwrap();
        let mut defaults = Map::new();
        defaults.insert(
            "mrc-agent.autoApprove".to_string(),
            json!({ "readAll": false, "executeAll": false }),
        );
        store.set_extension_defaults("mrc-agent", defaults);

        let user = store.user_flat();
        assert!(user.get("editor.fontSize").is_none());
        assert_eq!(user.get("editor.tabSize").and_then(Value::as_i64), Some(4));
        assert!(user.get("mrc-agent.autoApprove.readAll").is_none());
        assert_eq!(
            user.get("mrc-agent.autoApprove.executeAll").and_then(Value::as_bool),
            Some(true)
        );

        let saved: Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        assert!(saved.pointer("/editor/fontSize").is_none());
        assert_eq!(saved.pointer("/editor/tabSize").and_then(Value::as_i64), Some(4));
        assert!(saved.pointer("/mrc-agent/autoApprove/readAll").is_none());
        assert_eq!(
            saved.pointer("/mrc-agent/autoApprove/executeAll").and_then(Value::as_bool),
            Some(true)
        );

        assert_eq!(
            store
                .snapshot(Some("editor"))
                .get("fontSize")
                .and_then(Value::as_i64),
            Some(14)
        );
    }
}
