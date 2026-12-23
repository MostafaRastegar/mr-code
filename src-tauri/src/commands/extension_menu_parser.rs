use crate::commands::{MenuItem, MenuRegistry};
use serde_json::Value;
use tauri::State;

pub fn register_extension_menus(
    extension_id: &str, package_json: &Value, menu_registry: &MenuRegistry,
) -> Result<usize, String> {
    let Some(contributes) = package_json.get("contributes") else {
        return Ok(0);
    };

    let Some(menus) = contributes.get("menus") else {
        return Ok(0);
    };

    let Some(menus_obj) = menus.as_object() else {
        return Ok(0);
    };

    let mut count = 0;

    for (location, items) in menus_obj {
        let Some(items_array) = items.as_array() else {
            continue;
        };

        for item_value in items_array {
            let Some(item_obj) = item_value.as_object() else {
                continue;
            };

            let Some(command) = item_obj.get("command").and_then(|v| v.as_str()) else {
                continue;
            };

            let when = item_obj.get("when").and_then(|v| v.as_str()).map(|s| s.to_string());

            let group = item_obj.get("group").and_then(|v| v.as_str()).map(|s| s.to_string());

            let title = item_obj.get("title").and_then(|v| v.as_str()).map(|s| s.to_string());

            let icon = item_obj.get("icon").and_then(|v| {
                if let Some(s) = v.as_str() {
                    Some(s.to_string())
                } else if let Some(obj) = v.as_object() {
                    obj.get("dark")
                        .or_else(|| obj.get("light"))
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string())
                } else {
                    None
                }
            });

            let alt = item_obj.get("alt").and_then(|v| v.as_str()).map(|s| s.to_string());

            let menu_item = MenuItem {
                command: command.to_string(),
                location: Some(location.clone()),
                when,
                group,
                title,
                icon,
                owner: extension_id.to_string(),
                alt,
            };

            menu_registry.register_menu_item(menu_item)?;
            count += 1;
        }
    }

    Ok(count)
}

/// Parse menu contributions from extension package.json and register them
#[tauri::command]
pub async fn parse_and_register_extension_menus(
    extension_id: String, package_json: Value, menu_registry: State<'_, MenuRegistry>,
) -> Result<usize, String> {
    register_extension_menus(&extension_id, &package_json, &menu_registry)
}

/// Parse command contributions and extract titles for commands
/// This helps us get better labels for commands in menus
#[tauri::command]
pub async fn parse_command_contributions(
    package_json: Value,
) -> Result<Vec<CommandContribution>, String> {
    let contributes =
        package_json.get("contributes").ok_or("No contributes section in package.json")?;

    let commands = contributes.get("commands");
    if commands.is_none() {
        return Ok(Vec::new());
    }

    let commands_array =
        commands.ok_or("Commands value is null")?.as_array().ok_or("Commands must be an array")?;

    let mut contributions = Vec::new();

    for cmd_value in commands_array {
        let cmd_obj = cmd_value.as_object().ok_or("Command must be an object")?;

        let command_id = cmd_obj
            .get("command")
            .and_then(|v| v.as_str())
            .ok_or("Command must have a command field")?
            .to_string();

        let title = cmd_obj
            .get("title")
            .and_then(|v| v.as_str())
            .ok_or("Command must have a title")?
            .to_string();

        let category = cmd_obj.get("category").and_then(|v| v.as_str()).map(|s| s.to_string());

        let icon = cmd_obj.get("icon").and_then(|v| {
            if let Some(s) = v.as_str() {
                Some(s.to_string())
            } else if let Some(obj) = v.as_object() {
                obj.get("dark")
                    .or_else(|| obj.get("light"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string())
            } else {
                None
            }
        });

        contributions.push(CommandContribution { command: command_id, title, category, icon });
    }

    Ok(contributions)
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct CommandContribution {
    pub command: String,
    pub title: String,
    pub category: Option<String>,
    pub icon: Option<String>,
}
