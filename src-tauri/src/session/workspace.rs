use super::{SessionEvent, SessionManager};
use crate::commands::{
    FileDecoration, FileDecorationProvider, FindFilesOptions, TextSearchMatch, TextSearchOptions,
    TextSearchResult, WorkspaceConfiguration, WorkspaceFolder,
};
use grep_matcher::Matcher;
use grep_regex::{RegexMatcher, RegexMatcherBuilder};
use grep_searcher::sinks::UTF8;
use grep_searcher::Searcher;
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::Emitter;
use tracing::error;

impl SessionManager {
    pub async fn get_workspace_folders_detailed(&self) -> Vec<WorkspaceFolder> {
        self.state
            .read()
            .await
            .workspace_folders
            .iter()
            .enumerate()
            .map(|(index, path)| WorkspaceFolder {
                uri: Self::workspace_uri_from_path(path),
                name: path
                    .file_name()
                    .and_then(|name| name.to_str())
                    .map(|name| name.to_string())
                    .unwrap_or_else(|| path.to_string_lossy().to_string()),
                index,
            })
            .collect()
    }

    pub async fn add_workspace_folder_from_uri(&self, uri: &str) -> Result<(), String> {
        let path = Self::workspace_path_from_uri(uri);
        self.add_workspace_folder(path).await
    }

    pub async fn remove_workspace_folder_by_uri(&self, uri: &str) -> Result<(), String> {
        let path = Self::workspace_path_from_uri(uri);
        self.remove_workspace_folder(&path).await
    }

    pub async fn add_workspace_folder(&self, path: PathBuf) -> Result<(), String> {
        {
            let mut state = self.state.write().await;

            if state.workspace_folders.contains(&path) {
                return Ok(());
            }

            state.workspace_folders.push(path.clone());
        }

        // Register the workspace folder with the path validator
        {
            let mut validator = self.path_validator.write().await;
            validator.add_workspace_folder(path.clone());
        }

        self.emit_event(SessionEvent::WorkspaceFolderAdded { path });
        let state = self.get_state().await;
        self.emit_event(SessionEvent::StateChanged { state });

        Ok(())
    }

    pub async fn remove_workspace_folder(&self, path: &PathBuf) -> Result<(), String> {
        let removed = {
            let state = self.state.read().await;
            state.workspace_folders.contains(path)
        };

        if !removed {
            return Ok(());
        }

        {
            let mut state = self.state.write().await;
            state.workspace_folders.retain(|p| p != path);
        }

        {
            let mut validator = self.path_validator.write().await;
            validator.remove_workspace_folder(path);
        }

        self.emit_event(SessionEvent::WorkspaceFolderRemoved { path: path.clone() });
        let state = self.get_state().await;
        self.emit_event(SessionEvent::StateChanged { state });

        Ok(())
    }

    pub async fn get_workspace_configuration(
        &self, section: &str, scope: Option<&str>,
    ) -> Option<WorkspaceConfiguration> {
        let key = Self::workspace_config_key(section, scope);
        self.workspace_configurations.read().await.get(&key).cloned()
    }

    pub async fn update_workspace_configuration(
        &self, section: String, scope: Option<String>, key: String, value: Value,
    ) -> Result<(), String> {
        {
            let mut configs = self.workspace_configurations.write().await;
            let config_key = Self::workspace_config_key(&section, scope.as_deref());

            let config = configs.entry(config_key).or_insert_with(|| WorkspaceConfiguration {
                section: section.clone(),
                scope: scope.clone(),
                values: HashMap::new(),
            });

            config.values.insert(key.clone(), value);
        }

        self.emit_event(SessionEvent::ConfigurationChanged {
            section: Some(section.clone()),
            key: Some(key.clone()),
        });

        if let Err(err) =
            self.app_handle.emit("configuration-changed", &(section.clone(), scope.clone()))
        {
            error!("[SessionManager] Failed to emit workspace configuration change: {}", err);
        }

        Ok(())
    }

    pub async fn register_file_decoration_provider(
        &self, provider: FileDecorationProvider,
    ) -> Result<String, String> {
        let id = provider.id.clone();
        let mut providers = self.file_decoration_providers.write().await;
        providers.push(provider);
        Ok(id)
    }

    pub async fn update_file_decorations(
        &self, provider_id: String, decorations: Vec<FileDecoration>,
    ) -> Result<(), String> {
        {
            let mut all_decorations = self.file_decorations.write().await;
            all_decorations.insert(provider_id.clone(), decorations.clone());
        }

        {
            let mut index = self.file_decorations_by_uri.write().await;
            for per_provider in index.values_mut() {
                per_provider.remove(&provider_id);
            }
            index.retain(|_, per_provider| !per_provider.is_empty());
            for decoration in &decorations {
                index
                    .entry(decoration.uri.clone())
                    .or_default()
                    .entry(provider_id.clone())
                    .or_default()
                    .push(decoration.clone());
            }
        }

        if let Err(err) = self.app_handle.emit("file-decorations-changed", &provider_id) {
            error!("[SessionManager] Failed to emit file decorations change: {}", err);
        }

        Ok(())
    }

    pub async fn get_file_decorations(&self, uri: &str) -> Vec<FileDecoration> {
        let index = self.file_decorations_by_uri.read().await;
        index
            .get(uri)
            .map(|per_provider| {
                per_provider.values().flat_map(|decorations| decorations.iter().cloned()).collect()
            })
            .unwrap_or_default()
    }

    pub async fn clear_workspace_data(&self, owner: &str) -> Result<(), String> {
        {
            let mut providers = self.file_decoration_providers.write().await;
            providers.retain(|provider| provider.owner != owner);
        }

        {
            let provider_ids: Vec<String> = self
                .file_decoration_providers
                .read()
                .await
                .iter()
                .map(|provider| provider.id.clone())
                .collect();

            let mut decorations = self.file_decorations.write().await;
            decorations.retain(|provider_id, _| provider_ids.contains(provider_id));

            let mut index = self.file_decorations_by_uri.write().await;
            index.clear();
            for (provider_id, provider_decorations) in decorations.iter() {
                for decoration in provider_decorations {
                    index
                        .entry(decoration.uri.clone())
                        .or_default()
                        .entry(provider_id.clone())
                        .or_default()
                        .push(decoration.clone());
                }
            }
        }

        Ok(())
    }

    pub async fn find_workspace_files_with_options(
        &self, options: &FindFilesOptions,
    ) -> Result<Vec<String>, String> {
        let include = options.include.as_deref().unwrap_or("**/*");
        let include_patterns = Self::split_patterns(include, "**/*");
        let exclude_patterns = Self::split_patterns_opt(options.exclude.as_deref());
        let max_results = options.max_results.unwrap_or(10000);

        self.find_workspace_files(&include_patterns, &exclude_patterns, max_results).await.map(
            |paths| {
                paths
                    .into_iter()
                    .map(|path| Self::workspace_uri_from_path(Path::new(&path)))
                    .collect()
            },
        )
    }

    pub async fn find_workspace_text(
        &self, options: &TextSearchOptions,
    ) -> Result<Vec<TextSearchResult>, String> {
        let max_results = options.max_results.unwrap_or(10000);

        let base = if options.is_regex {
            options.pattern.clone()
        } else {
            regex::escape(&options.pattern)
        };
        let pattern = if options.is_word_match { format!(r"\b(?:{})\b", base) } else { base };

        let matcher = RegexMatcherBuilder::new()
            .case_insensitive(!options.is_case_sensitive)
            .build(&pattern)
            .map_err(|e| format!("Invalid regex pattern: {}", e))?;

        let include = options.include.as_deref().unwrap_or("**/*");
        let include_patterns = Self::split_patterns(include, "**/*");
        let exclude_patterns = Self::split_patterns_opt(options.exclude.as_deref());
        let files =
            self.find_workspace_files(&include_patterns, &exclude_patterns, max_results).await?;

        tokio::task::spawn_blocking(move || {
            let mut results = Vec::new();
            let mut match_count = 0;

            for file in files {
                if match_count >= max_results {
                    break;
                }

                let path = Path::new(&file);
                let relative = Self::workspace_uri_from_path(path);
                let mut file_matches = Vec::new();
                let mut searcher = Searcher::new();

                let search_result = searcher.search_path(
                    &matcher,
                    path,
                    UTF8(|lnum, line| {
                        if match_count >= max_results {
                            return Ok(false);
                        }
                        let line_str = line.trim_end_matches(['\r', '\n']);
                        let _ = matcher.find_iter(line_str.as_bytes(), |m| {
                            if match_count >= max_results {
                                return false;
                            }
                            let character = line_str[..m.start()].chars().count();
                            let length = line_str[m.start()..m.end()].chars().count();
                            file_matches.push(TextSearchMatch {
                                line: (lnum as usize).saturating_sub(1),
                                character,
                                length,
                                line_text: line_str.to_string(),
                            });
                            match_count += 1;
                            match_count < max_results
                        });
                        Ok(match_count < max_results)
                    }),
                );

                if search_result.is_err() {
                    continue;
                }

                if !file_matches.is_empty() {
                    results.push(TextSearchResult { uri: relative, matches: file_matches });
                }
            }

            results
        })
        .await
        .map_err(|e| format!("Text search task failed: {}", e))
    }

    fn workspace_config_key(section: &str, scope: Option<&str>) -> String {
        match scope {
            Some(scope) => format!("{}:{}", section, scope),
            None => section.to_string(),
        }
    }

    fn workspace_path_from_uri(uri: &str) -> PathBuf {
        PathBuf::from(uri.trim_start_matches("file://"))
    }

    fn workspace_uri_from_path(path: &Path) -> String {
        format!("file://{}", path.to_string_lossy())
    }
}
