use crate::commands::{Keybinding, KeybindingRegistry};
use serde_json::Value;
use tauri::State;

pub fn register_extension_keybindings(
    extension_id: &str, package_json: &Value, keybinding_registry: &KeybindingRegistry,
) -> Result<usize, String> {
    let contributes =
        package_json.get("contributes").ok_or("No contributes section in package.json")?;

    let keybindings = contributes.get("keybindings");
    if keybindings.is_none() {
        return Ok(0);
    }

    let keybindings_array =
        keybindings.unwrap().as_array().ok_or("Keybindings must be an array")?;

    let mut count = 0;

    for kb_value in keybindings_array {
        let kb_obj = kb_value.as_object().ok_or("Keybinding must be an object")?;

        let command = kb_obj
            .get("command")
            .and_then(|v| v.as_str())
            .ok_or("Keybinding must have a command")?
            .to_string();

        if command.starts_with('-') {
            continue;
        }

        let key = kb_obj
            .get("key")
            .and_then(|v| v.as_str())
            .ok_or("Keybinding must have a key")?
            .to_string();

        let when = kb_obj.get("when").and_then(|v| v.as_str()).map(|s| s.to_string());

        let mut platform = None;
        let mut platform_key = key.clone();

        #[allow(unused_variables)]
        if let Some(mac_key) = kb_obj.get("mac").and_then(|v| v.as_str()) {
            #[cfg(target_os = "macos")]
            {
                platform_key = mac_key.to_string();
                platform = Some("macos".to_string());
            }
        }

        #[allow(unused_variables)]
        if let Some(win_key) = kb_obj.get("win").and_then(|v| v.as_str()) {
            #[cfg(target_os = "windows")]
            {
                platform_key = win_key.to_string();
                platform = Some("windows".to_string());
            }
        }

        #[allow(unused_variables)]
        if let Some(linux_key) = kb_obj.get("linux").and_then(|v| v.as_str()) {
            #[cfg(target_os = "linux")]
            {
                platform_key = linux_key.to_string();
                platform = Some("linux".to_string());
            }
        }

        let args = kb_obj.get("args").cloned();

        let keybinding = Keybinding {
            command,
            key: platform_key,
            when,
            platform,
            owner: extension_id.to_string(),
            args,
        };

        keybinding_registry.register_keybinding(keybinding)?;
        count += 1;
    }

    Ok(count)
}

/// Parse keybinding contributions from extension package.json and register them
#[tauri::command]
pub async fn parse_and_register_extension_keybindings(
    extension_id: String, package_json: Value, keybinding_registry: State<'_, KeybindingRegistry>,
) -> Result<usize, String> {
    register_extension_keybindings(&extension_id, &package_json, &keybinding_registry)
}
