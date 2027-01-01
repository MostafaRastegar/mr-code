use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;
use std::collections::HashMap;

fn deserialize_configuration_contribution<'de, D>(
    deserializer: D,
) -> Result<Option<ConfigurationContribution>, D::Error>
where
    D: Deserializer<'de>,
{
    let value = Option::<Value>::deserialize(deserializer)?;
    let Some(value) = value else {
        return Ok(None);
    };
    match value {
        Value::Null => Ok(None),
        Value::Array(items) => {
            let mut merged = ConfigurationContribution::default();
            for item in items {
                if let Ok(contribution) =
                    serde_json::from_value::<ConfigurationContribution>(item)
                {
                    if merged.title.is_empty() && !contribution.title.is_empty() {
                        merged.title = contribution.title;
                    }
                    merged.properties.extend(contribution.properties);
                }
            }
            Ok(Some(merged))
        }
        other => Ok(serde_json::from_value(other).ok()),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionContributes {
    #[serde(default)]
    pub commands: Vec<CommandContribution>,
    #[serde(default)]
    pub languages: Vec<LanguageContribution>,
    #[serde(default)]
    pub grammars: Vec<GrammarContribution>,
    #[serde(default)]
    pub themes: Vec<ThemeContribution>,
    #[serde(default)]
    pub icon_themes: Vec<IconThemeContribution>,
    #[serde(default)]
    pub keybindings: Vec<KeybindingContribution>,
    #[serde(default)]
    pub menus: HashMap<String, Vec<MenuItemContribution>>,
    #[serde(default)]
    pub snippets: Vec<SnippetContribution>,
    #[serde(default, deserialize_with = "deserialize_configuration_contribution")]
    pub configuration: Option<ConfigurationContribution>,
    #[serde(default)]
    pub configuration_defaults: Option<Value>,
    #[serde(default)]
    pub debuggers: Vec<DebuggerContribution>,
    #[serde(default)]
    pub breakpoints: Vec<BreakpointContribution>,
    #[serde(default)]
    pub views: HashMap<String, Vec<ViewContribution>>,
    #[serde(default)]
    pub views_containers: HashMap<String, Vec<ViewContainerContribution>>,
    #[serde(default)]
    pub views_welcome: Vec<ViewsWelcomeContribution>,
    #[serde(default)]
    pub terminal_profiles: Vec<TerminalProfileContribution>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandContribution {
    pub command: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub category: Option<String>,
    #[serde(default)]
    pub icon: Option<IconDefinition>,
    #[serde(default)]
    pub enablement: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanguageContribution {
    pub id: String,
    #[serde(default)]
    pub extensions: Vec<String>,
    #[serde(default)]
    pub filenames: Vec<String>,
    #[serde(default)]
    pub filename_patterns: Vec<String>,
    #[serde(default)]
    pub first_line: Option<String>,
    #[serde(default)]
    pub aliases: Vec<String>,
    #[serde(default)]
    pub configuration: Option<String>,
    #[serde(default)]
    pub icon: Option<IconDefinition>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GrammarContribution {
    pub language: String,
    pub scope_name: String,
    pub path: String,
    #[serde(default)]
    pub embedded_languages: HashMap<String, String>,
    #[serde(default)]
    pub token_types: HashMap<String, String>,
    #[serde(default)]
    pub token_modifiers: HashMap<String, String>,
    #[serde(default)]
    pub inject_to: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemeContribution {
    pub label: String,
    pub ui_theme: Option<String>,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IconThemeContribution {
    pub id: String,
    pub label: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeybindingContribution {
    pub key: String,
    #[serde(default)]
    pub command: String,
    #[serde(default)]
    pub when: Option<String>,
    #[serde(default)]
    pub args: Option<Value>,
    #[serde(default)]
    pub mac: Option<String>,
    #[serde(default)]
    pub linux: Option<String>,
    #[serde(default)]
    pub win: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuItemContribution {
    pub command: String,
    #[serde(default)]
    pub when: Option<String>,
    #[serde(default)]
    pub group: Option<String>,
    #[serde(default)]
    pub alt: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnippetContribution {
    pub language: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ConfigurationContribution {
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub properties: HashMap<String, ConfigurationProperty>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigurationProperty {
    #[serde(rename = "type", default)]
    pub prop_type: Option<Value>,
    #[serde(default)]
    pub default: Option<Value>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default, rename = "enum")]
    pub enum_values: Option<Vec<Value>>,
    #[serde(default)]
    pub enum_descriptions: Option<Vec<String>>,
    #[serde(default)]
    pub markdown_description: Option<String>,
    #[serde(default)]
    pub minimum: Option<f64>,
    #[serde(default)]
    pub maximum: Option<f64>,
    #[serde(default)]
    pub items: Option<Value>,
    #[serde(default)]
    pub scope: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DebuggerContribution {
    #[serde(default)]
    pub r#type: String,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub program: Option<String>,
    #[serde(default)]
    pub runtime: Option<String>,
    #[serde(default)]
    pub runtime_args: Option<Vec<String>>,
    #[serde(default)]
    pub languages: Option<Vec<String>>,
    #[serde(default)]
    pub configuration_attributes: Option<Value>,
    #[serde(default)]
    pub initial_configurations: Option<Value>,
    #[serde(default)]
    pub configuration_snippets: Option<Value>,
    #[serde(default)]
    pub variables: Option<HashMap<String, String>>,
    #[serde(default)]
    pub adapter_executable_command: Option<String>,
    #[serde(default)]
    pub start_session_command: Option<String>,
    #[serde(default)]
    pub terminate_command: Option<String>,
    #[serde(default)]
    pub kill_command: Option<String>,
    #[serde(default)]
    pub restart_command: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BreakpointContribution {
    #[serde(default)]
    pub language: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ViewContainerContribution {
    pub id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub icon: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ViewContribution {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub r#type: Option<String>,
    #[serde(default)]
    pub when: Option<String>,
    #[serde(default)]
    pub icon: Option<String>,
    #[serde(default)]
    pub contextual_title: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ViewsWelcomeContribution {
    #[serde(default)]
    pub view: String,
    #[serde(default)]
    pub contents: String,
    #[serde(default)]
    pub when: Option<String>,
    #[serde(default)]
    pub group: Option<String>,
    #[serde(default)]
    pub enablement: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalProfileContribution {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub icon: Option<String>,
    #[serde(default)]
    pub when: Option<String>,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct IconDefinition {
    #[serde(default)]
    pub light: Option<String>,
    #[serde(default)]
    pub dark: Option<String>,
}

impl<'de> Deserialize<'de> for IconDefinition {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        let value = Value::deserialize(deserializer)?;
        match value {
            Value::String(path) => Ok(Self {
                light: Some(path.clone()),
                dark: Some(path),
            }),
            Value::Object(map) => Ok(Self {
                light: map.get("light").and_then(Value::as_str).map(ToString::to_string),
                dark: map.get("dark").and_then(Value::as_str).map(ToString::to_string),
            }),
            _ => Ok(Self::default()),
        }
    }
}

impl ExtensionContributes {
    pub fn from_json(value: &Value) -> Self {
        let Some(object) = value.as_object() else {
            return Self::default();
        };
        let mut result = Self::default();

        macro_rules! parse_field {
            ($key:literal, $field:ident) => {
                if let Some(field_value) = object.get($key) {
                    if let Ok(parsed) = serde_json::from_value(field_value.clone()) {
                        result.$field = parsed;
                    }
                }
            };
        }

        parse_field!("commands", commands);
        parse_field!("languages", languages);
        parse_field!("grammars", grammars);
        parse_field!("themes", themes);
        parse_field!("iconThemes", icon_themes);
        parse_field!("keybindings", keybindings);
        parse_field!("menus", menus);
        parse_field!("snippets", snippets);
        parse_field!("configurationDefaults", configuration_defaults);
        parse_field!("debuggers", debuggers);
        parse_field!("breakpoints", breakpoints);
        parse_field!("views", views);
        parse_field!("viewsContainers", views_containers);
        parse_field!("viewsWelcome", views_welcome);
        parse_field!("terminalProfiles", terminal_profiles);

        if let Some(configuration) = object.get("configuration") {
            result.configuration = match configuration {
                Value::Null => None,
                Value::Array(items) => {
                    let mut merged = ConfigurationContribution::default();
                    for item in items {
                        if let Ok(contribution) =
                            serde_json::from_value::<ConfigurationContribution>(item.clone())
                        {
                            if merged.title.is_empty() && !contribution.title.is_empty() {
                                merged.title = contribution.title;
                            }
                            merged.properties.extend(contribution.properties);
                        }
                    }
                    Some(merged)
                }
                other => serde_json::from_value(other.clone()).ok(),
            };
        }

        result
    }

    #[allow(dead_code)]
    pub fn all_command_ids(&self) -> Vec<String> {
        self.commands.iter().map(|c| c.command.clone()).collect()
    }

    #[allow(dead_code)]
    pub fn language_ids_for_extension(&self, file_ext: &str) -> Vec<String> {
        let ext =
            if file_ext.starts_with('.') { file_ext.to_string() } else { format!(".{}", file_ext) };
        self.languages
            .iter()
            .filter(|l| {
                l.extensions.iter().any(|e| {
                    format!(".{}", e.trim_start_matches('.')) == ext
                        || e == file_ext.trim_start_matches('.')
                })
            })
            .map(|l| l.id.clone())
            .collect()
    }

    #[allow(dead_code)]
    pub fn activation_events(&self) -> Vec<String> {
        let mut events = Vec::new();

        for cmd in &self.commands {
            events.push(format!("onCommand:{}", cmd.command));
        }

        for lang in &self.languages {
            events.push(format!("onLanguage:{}", lang.id));
        }

        for view_welcome in &self.views_welcome {
            if let Some(ref _when) = view_welcome.when {
                events.push(format!("onView:{}", view_welcome.view));
            }
        }

        events
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn configuration_property_keeps_ui_schema_fields() {
        let contributes = ExtensionContributes::from_json(&json!({
            "configuration": {
                "title": "Example",
                "properties": {
                    "example.mode": {
                        "type": "string",
                        "enum": ["off", "strict"],
                        "enumDescriptions": ["Disabled", "Strict checks"],
                        "default": "off",
                        "description": "Mode",
                        "markdownDescription": "**Mode**",
                        "minimum": 1,
                        "maximum": 4,
                        "items": { "type": "string" }
                    }
                }
            }
        }));
        let configuration = contributes.configuration.expect("configuration");
        let property = configuration.properties.get("example.mode").expect("property");
        assert_eq!(property.prop_type, Some(json!("string")));
        assert_eq!(property.enum_values, Some(vec![json!("off"), json!("strict")]));
        assert_eq!(
            property.enum_descriptions,
            Some(vec!["Disabled".to_string(), "Strict checks".to_string()])
        );
        assert_eq!(property.markdown_description.as_deref(), Some("**Mode**"));
        assert_eq!(property.minimum, Some(1.0));
        assert_eq!(property.maximum, Some(4.0));
        assert_eq!(property.items, Some(json!({ "type": "string" })));

        let serialized = serde_json::to_value(property).expect("serialize");
        assert!(serialized.get("enum").is_some());
        assert!(serialized.get("enumValues").is_none());
        assert_eq!(serialized["enumDescriptions"], json!(["Disabled", "Strict checks"]));
    }
}
