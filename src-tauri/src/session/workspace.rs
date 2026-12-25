use super::{SessionEvent, SessionManager};
use crate::commands::{
    FileDecoration, FileDecorationProvider, FindFilesOptions, TextSearchMatch, TextSearchOptions,
    TextSearchResult, WorkspaceConfiguration, WorkspaceFolder,
};
use grep_matcher::Matcher;
use grep_regex::RegexMatcherBuilder;
use grep_searcher::sinks::UTF8;
use grep_searcher::Searcher;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::Emitter;
use tracing::{error, warn};

const WORKSPACE_STATE_FILE_NAME: &str = "workspace.json";
const MAX_RECENT_PROJECTS: usize = 20;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct WorkspaceStateFile {
    #[serde(default)]
    workspace_folders: Vec<PathBuf>,
    #[serde(default)]
    recent_projects: Vec<PathBuf>,
}

fn load_workspace_state_file(path: &Path) -> WorkspaceStateFile {
    match fs::read_to_string(path) {
        Ok(contents) => serde_json::from_str(&contents).unwrap_or_else(|err| {
            warn!("Failed to parse workspace state {:?}: {}", path, err);
            WorkspaceStateFile::default()
        }),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => WorkspaceStateFile::default(),
        Err(err) => {
            warn!("Failed to read workspace state {:?}: {}", path, err);
            WorkspaceStateFile::default()
        }
    }
}

fn save_workspace_state_file(path: &Path, snapshot: &WorkspaceStateFile) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| {
            format!("Failed to create workspace state directory {:?}: {}", parent, e)
        })?;
    }

    let content = serde_json::to_string_pretty(snapshot)
        .map_err(|e| format!("Failed to serialize workspace state: {}", e))?;

    let parent = path.parent().unwrap_or_else(|| Path::new("."));
    let temp_path = parent.join(format!(".{}.tmp", WORKSPACE_STATE_FILE_NAME));

    let write_result = (|| -> Result<(), String> {
        fs::write(&temp_path, &content).map_err(|e| {
            format!("Failed to write temporary workspace state file {:?}: {}", temp_path, e)
        })?;
        fs::rename(&temp_path, path).map_err(|e| {
            format!("Failed to replace workspace state file {:?}: {}", path, e)
        })
    })();

    if let Err(err) = write_result {
        let _ = fs::remove_file(&temp_path);
        return Err(err);
    }

    Ok(())
}

fn resolve_restored_state(mut data: WorkspaceStateFile) -> WorkspaceStateFile {
    let mut folders = Vec::new();
    for folder in data.workspace_folders.drain(..) {
        if folder.is_dir() && !folders.contains(&folder) {
            folders.push(folder);
        }
    }

    let mut recent = Vec::new();
    for project in data.recent_projects.drain(..) {
        if project.is_dir() && !recent.contains(&project) {
            recent.push(project);
        }
    }

    for folder in &folders {
        if !recent.contains(folder) {
            recent.push(folder.clone());
        }
    }

    recent.truncate(MAX_RECENT_PROJECTS);
    WorkspaceStateFile { workspace_folders: folders, recent_projects: recent }
}

fn record_recent_project(recent: &mut Vec<PathBuf>, path: &Path) {
    recent.retain(|project| project.as_path() != path);
    recent.insert(0, path.to_path_buf());
    recent.truncate(MAX_RECENT_PROJECTS);
}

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
        let path = fs::canonicalize(&path).unwrap_or(path);
        if !path.is_dir() {
            return Err(format!(
                "Workspace folder does not exist or is not a directory: {}",
                path.display()
            ));
        }

        let added = {
            let mut state = self.state.write().await;
            let added = !state.workspace_folders.contains(&path);
            if added {
                state.workspace_folders.push(path.clone());
            }
            record_recent_project(&mut state.recent_projects, &path);
            added
        };

        // Register the workspace folder with the path validator
        {
            let mut validator = self.path_validator.write().await;
            validator.add_workspace_folder(path.clone());
        }

        self.persist_workspace_state().await;
        self.reload_configuration_workspace().await;

        if added {
            self.emit_event(SessionEvent::WorkspaceFolderAdded { path });
            self.notify_extension_host_workspace_folders_changed().await;
        }
        self.notify_configuration_changed(None, None, None).await;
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

        self.persist_workspace_state().await;
        self.reload_configuration_workspace().await;

        self.emit_event(SessionEvent::WorkspaceFolderRemoved { path: path.clone() });
        self.notify_extension_host_workspace_folders_changed().await;
        self.notify_configuration_changed(None, None, None).await;
        let state = self.get_state().await;
        self.emit_event(SessionEvent::StateChanged { state });

        Ok(())
    }

    async fn reload_configuration_workspace(&self) {
        let root = self.state.read().await.workspace_folders.first().cloned();
        let result = {
            let mut store = self.configuration.write().await;
            store.set_workspace_path(root)
        };
        if let Err(err) = result {
            warn!("[SessionManager] Failed to load workspace configuration: {}", err);
        }
    }

    async fn notify_extension_host_workspace_folders_changed(&self) {
        if !self.ipc_manager.is_connected("main").await {
            return;
        }
        if let Err(err) = self
            .ipc_manager
            .request("main", "workspace-folders-changed", serde_json::json!({}))
            .await
        {
            warn!(
                "[SessionManager] Failed to notify extension host of workspace folder change: {}",
                err
            );
        }
    }

    pub async fn remove_recent_project(&self, path: &Path) -> Result<(), String> {
        let canonical = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
        let changed = {
            let mut state = self.state.write().await;
            let before = state.recent_projects.len();
            state
                .recent_projects
                .retain(|project| project.as_path() != path && project != &canonical);
            before != state.recent_projects.len()
        };

        if changed {
            self.persist_workspace_state().await;
            let state = self.get_state().await;
            self.emit_event(SessionEvent::StateChanged { state });
        }

        Ok(())
    }

    pub async fn restore_workspace_state(&self) {
        let path = self.workspace_state_path();
        let loaded = match tokio::task::spawn_blocking(move || load_workspace_state_file(&path)).await
        {
            Ok(data) => data,
            Err(err) => {
                warn!("Workspace state load task failed: {}", err);
                WorkspaceStateFile::default()
            }
        };

        let restored = resolve_restored_state(loaded);

        {
            let mut state = self.state.write().await;
            state.workspace_folders = restored.workspace_folders.clone();
            state.recent_projects = restored.recent_projects;
        }

        {
            let mut validator = self.path_validator.write().await;
            for folder in &restored.workspace_folders {
                validator.add_workspace_folder(folder.clone());
            }
        }

        self.reload_configuration_workspace().await;

        if !restored.workspace_folders.is_empty() {
            self.persist_workspace_state().await;
        }
    }

    fn workspace_state_path(&self) -> PathBuf {
        self.app_dirs.storage_dir.join(WORKSPACE_STATE_FILE_NAME)
    }

    async fn persist_workspace_state(&self) {
        let snapshot = {
            let state = self.state.read().await;
            WorkspaceStateFile {
                workspace_folders: state.workspace_folders.clone(),
                recent_projects: state.recent_projects.clone(),
            }
        };
        let path = self.workspace_state_path();

        match tokio::task::spawn_blocking(move || save_workspace_state_file(&path, &snapshot))
            .await
        {
            Ok(Ok(())) => {}
            Ok(Err(err)) => warn!("Failed to persist workspace state: {}", err),
            Err(err) => warn!("Workspace state persistence task failed: {}", err),
        }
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


#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn workspace_state_file_round_trips() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workspace.json");
        let snapshot = WorkspaceStateFile {
            workspace_folders: vec![PathBuf::from("/project/a"), PathBuf::from("/project/b")],
            recent_projects: vec![PathBuf::from("/project/b"), PathBuf::from("/project/a")],
        };

        save_workspace_state_file(&path, &snapshot).unwrap();
        let loaded = load_workspace_state_file(&path);
        assert_eq!(loaded.workspace_folders, snapshot.workspace_folders);
        assert_eq!(loaded.recent_projects, snapshot.recent_projects);

        let leftovers: Vec<_> = fs::read_dir(dir.path())
            .unwrap()
            .flatten()
            .map(|entry| entry.file_name().to_string_lossy().to_string())
            .filter(|name| name.ends_with(".tmp"))
            .collect();
        assert!(leftovers.is_empty());
    }

    #[test]
    fn workspace_state_file_missing_or_corrupt_falls_back_to_default() {
        let dir = tempfile::tempdir().unwrap();
        let missing = dir.path().join("missing.json");
        let loaded = load_workspace_state_file(&missing);
        assert!(loaded.workspace_folders.is_empty());
        assert!(loaded.recent_projects.is_empty());

        let corrupt = dir.path().join("corrupt.json");
        fs::write(&corrupt, "{not json").unwrap();
        let loaded = load_workspace_state_file(&corrupt);
        assert!(loaded.workspace_folders.is_empty());
        assert!(loaded.recent_projects.is_empty());
    }

    #[test]
    fn resolve_restored_state_filters_missing_and_deduplicates() {
        let dir = tempfile::tempdir().unwrap();
        let existing_a = dir.path().join("a");
        let existing_b = dir.path().join("b");
        fs::create_dir_all(&existing_a).unwrap();
        fs::create_dir_all(&existing_b).unwrap();
        let missing = dir.path().join("missing");

        let data = WorkspaceStateFile {
            workspace_folders: vec![
                existing_a.clone(),
                missing.clone(),
                existing_a.clone(),
            ],
            recent_projects: vec![
                existing_b.clone(),
                existing_b.clone(),
                missing.clone(),
                existing_a.clone(),
            ],
        };

        let restored = resolve_restored_state(data);
        assert_eq!(restored.workspace_folders, vec![existing_a.clone()]);
        assert_eq!(restored.recent_projects, vec![existing_b.clone(), existing_a.clone()]);
    }

    #[test]
    fn restored_workspace_folder_is_added_to_recent() {
        let dir = tempfile::tempdir().unwrap();
        let existing = dir.path().join("project");
        fs::create_dir_all(&existing).unwrap();

        let data = WorkspaceStateFile {
            workspace_folders: vec![existing.clone()],
            recent_projects: Vec::new(),
        };
        let restored = resolve_restored_state(data);
        assert_eq!(restored.recent_projects, vec![existing]);
    }

    #[test]
    fn record_recent_project_moves_to_front_and_caps_list() {
        let mut recent: Vec<PathBuf> = (0..MAX_RECENT_PROJECTS)
            .map(|i| PathBuf::from(format!("/project/{}", i)))
            .collect();
        let existing = recent[5].clone();
        record_recent_project(&mut recent, &existing);
        assert_eq!(recent[0], existing);
        assert_eq!(recent.iter().filter(|p| p.as_path() == existing.as_path()).count(), 1);
        assert_eq!(recent.len(), MAX_RECENT_PROJECTS);

        let new_path = PathBuf::from("/project/new");
        record_recent_project(&mut recent, &new_path);
        assert_eq!(recent[0], new_path);
        assert_eq!(recent.len(), MAX_RECENT_PROJECTS);
    }
}
